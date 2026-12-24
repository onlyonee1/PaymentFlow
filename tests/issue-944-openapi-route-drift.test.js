'use strict';

/**
 * Tests for issue #944 — OpenAPI drift detection between api-spec and backend
 * routes.
 *
 * Covers two layers:
 *   1. Pure helper behaviour of scripts/check-openapi-route-drift.js: Express
 *      path → spec template conversion, route registration parsing (single
 *      and double quotes, multiline registrations, dynamic-path failure),
 *      exclusion prefix matching, and the drift computation rules — phantom
 *      spec entries fail, undocumented routes fail without an exclusion,
 *      exclusions must stay current (stale entries fail), and exclusions may
 *      not mask documented spec paths unless they declare partial-prefix
 *      coverage.
 *   2. The live repository inventory: the backend route enumeration and the
 *      published spec currently agree within the reviewed exclusion set, so
 *      the CI gate passes on a clean tree and fails the moment a route is
 *      added without a spec entry (or a reviewed exclusion annotation).
 */

const fs = require('fs');
const path = require('path');

const {
  ROUTE_EXCLUSIONS,
  expressPathToSpecPath,
  parseRouteRegistrations,
  specEndpointsFromSpec,
  computeDrift,
  exclusionMatches,
  collectBackendRoutes,
  loadSpec,
  APP_SOURCES,
} = require('../scripts/check-openapi-route-drift');

const repoRoot = path.resolve(__dirname, '..');

function appSources() {
  return APP_SOURCES.map((rel) =>
    fs.readFileSync(path.join(repoRoot, 'backend', 'src', rel), 'utf8')
  );
}

describe('Issue #944 — OpenAPI route drift detection', () => {
  describe('Express → OpenAPI path conversion', () => {
    it('converts :param segments to {param} templates', () => {
      expect(expressPathToSpecPath('/students/:studentId/export')).toBe('/students/{studentId}/export');
      expect(expressPathToSpecPath('/fees/:className')).toBe('/fees/{className}');
    });

    it('collapses duplicate slashes and trailing slashes', () => {
      expect(expressPathToSpecPath('/api/students//')).toBe('/api/students');
      expect(expressPathToSpecPath('/api/sse//stream/')).toBe('/api/sse/stream');
    });
  });

  describe('route registration parsing', () => {
    it('parses single-quoted, double-quoted, and multiline registrations', () => {
      const source = [
        "router.get('/recent', handler);",
        'router.post("/intent", handler);',
        'router.patch(',
        "  '/:id/settings',",
        '  handler,',
        ');',
      ].join('\n');
      const parsed = parseRouteRegistrations(source);
      expect(parsed.endpoints).toEqual([
        { method: 'GET', subPath: '/recent' },
        { method: 'POST', subPath: '/intent' },
        { method: 'PATCH', subPath: '/:id/settings' },
      ]);
      expect(parsed.unparsed).toBe(0);
    });

    it('fails closed on dynamic (non-literal) route paths', () => {
      const parsed = parseRouteRegistrations('router.get(routeName, handler);');
      expect(parsed.endpoints).toEqual([]);
      expect(parsed.unparsed).toBe(1);
    });
  });

  describe('exclusion matching', () => {
    it('matches the prefix and its subpaths only', () => {
      const exclusion = { pathPrefix: '/api/admin' };
      expect(exclusionMatches(exclusion, '/api/admin')).toBe(true);
      expect(exclusionMatches(exclusion, '/api/admin/emergency/reset')).toBe(true);
      expect(exclusionMatches(exclusion, '/api/administration')).toBe(false);
      expect(exclusionMatches(exclusion, '/api/audit')).toBe(false);
    });
  });

  describe('drift computation rules', () => {
    const backend = [
      { method: 'GET', path: '/api/things' },
      { method: 'POST', path: '/api/things' },
      { method: 'GET', path: '/ops/ping' },
      { method: 'GET', path: '/ops/health/live' },
    ];
    const spec = [
      { method: 'GET', path: '/api/things' },
      { method: 'GET', path: '/api/ghosts' },
    ];
    const exclusions = [
      { pathPrefix: '/ops', reason: 'operator surface', review: 'issue #944 review' },
    ];

    it('fails undocumented routes that carry no reviewed exclusion', () => {
      const drift = computeDrift(backend, spec, exclusions);
      expect(drift.unexcluded).toEqual([]);
      expect(drift.undocumented).toEqual(['/ops/health/live', '/ops/ping']);
    });

    it('flags phantom spec entries with no implemented route', () => {
      const drift = computeDrift(backend, spec, exclusions);
      expect(drift.phantom).toEqual(['/api/ghosts']);
    });

    it('flags documented methods that no route implements', () => {
      const drift = computeDrift(backend, spec, exclusions);
      expect(drift.methodDrift).toEqual([]);
      const withExtraSpecMethod = computeDrift(
        backend,
        [...spec, { method: 'DELETE', path: '/api/things' }],
        exclusions
      );
      expect(withExtraSpecMethod.methodDrift).toEqual([
        { path: '/api/things', missingMethods: ['DELETE'] },
      ]);
    });

    it('flags stale exclusions that match no current route', () => {
      const stale = [...exclusions, { pathPrefix: '/api/retired', reason: 'gone', review: 'x' }];
      const drift = computeDrift(backend, spec, stale);
      expect(drift.staleExclusions.map((e) => e.pathPrefix)).toEqual(['/api/retired']);
    });

    it('flags exclusions that would mask documented spec paths unless prefix coverage is declared', () => {
      const masking = [...exclusions, { pathPrefix: '/api/things', reason: 'masks spec path', review: 'x' }];
      const drift = computeDrift(backend, spec, masking);
      expect(drift.maskingExclusions.map((e) => e.pathPrefix)).toEqual(['/api/things']);

      const declared = [
        ...exclusions,
        { pathPrefix: '/api/things', coversDocumentedPrefix: true, reason: 'partial prefix', review: 'x' },
      ];
      const declaredDrift = computeDrift(backend, spec, declared);
      expect(declaredDrift.maskingExclusions).toEqual([]);
      expect(declaredDrift.unexcluded).toEqual([]);
    });

    it('fails an undocumented route when the exclusion list is empty', () => {
      const drift = computeDrift(backend, spec, []);
      expect(drift.unexcluded).toEqual(['/ops/health/live', '/ops/ping']);
    });
  });

  describe('reviewed exclusion annotations', () => {
    it('gives every exclusion a reason and review reference', () => {
      expect(ROUTE_EXCLUSIONS.length).toBeGreaterThan(10);
      for (const exclusion of ROUTE_EXCLUSIONS) {
        expect(exclusion.pathPrefix).toMatch(/^\//);
        expect(exclusion.reason.length).toBeGreaterThan(10);
        expect(exclusion.review).toMatch(/review/);
      }
    });
  });

  describe('repository inventory', () => {
    const backend = collectBackendRoutes(appSources());
    const specEndpoints = specEndpointsFromSpec(loadSpec());
    const drift = computeDrift(backend.endpoints, specEndpoints);

    it('enumerates the mounted route files and their registrations', () => {
      expect(backend.mountedFiles.filter((f) => !f.startsWith('(unresolved')).length).toBeGreaterThan(20);
      expect(backend.endpoints.length).toBeGreaterThan(150);
      expect(backend.unparsedRegistrations).toBe(0);
    });

    it('recognises representative documented paths', () => {
      const paths = new Set(backend.endpoints.map((e) => e.path));
      expect(paths.has('/api/students')).toBe(true);
      expect(paths.has('/api/audit')).toBe(true);
      expect(paths.has('/api/schools/{schoolSlug}')).toBe(true);
      expect(paths.has('/api/schools/{schoolSlug}/settings')).toBe(true);
      expect(paths.has('/api/reports/jobs/{jobId}/download')).toBe(true);
    });

    it('reports no unexcluded undocumented routes and no phantom spec entries', () => {
      expect(drift.unexcluded).toEqual([]);
      expect(drift.phantom).toEqual([]);
      expect(drift.methodDrift).toEqual([]);
    });

    it('keeps every exclusion current and non-masking', () => {
      expect(drift.staleExclusions).toEqual([]);
      expect(drift.maskingExclusions).toEqual([]);
    });

    it('publishes the drift report that api-spec references', () => {
      const reportPath = path.join(repoRoot, 'docs', 'reports', 'openapi-route-drift.md');
      const report = fs.readFileSync(reportPath, 'utf8');
      expect(report).toContain('# OpenAPI ↔ Backend Route Drift Report');
      expect(report).toContain('## Intentionally undocumented route groups (reviewed exclusions)');
      expect(report).toContain('| `/api/admin` |');
      expect(report).toContain('| `/api/schools/{schoolSlug}` | DELETE, GET, PATCH | DELETE, GET, PATCH |');

      const apiSpec = fs.readFileSync(path.join(repoRoot, 'docs', 'api-spec.md'), 'utf8');
      expect(apiSpec).toContain('reports/openapi-route-drift.md');
      expect(apiSpec).toContain('scripts/check-openapi-route-drift.js');
    });
  });
});
