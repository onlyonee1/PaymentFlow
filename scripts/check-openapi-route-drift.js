#!/usr/bin/env node
'use strict';

/**
 * OpenAPI ↔ backend route drift gate (issue #944).
 *
 * Enumerates every route registered by the Express backend (route mounts in
 * `backend/src/app.js`, `backend/src/config/retryQueueSetup.js`, and
 * `backend/src/workerHealthServer.js`, plus the route registrations inside
 * each mounted `backend/src/routes/*.js` file) and diffs the resulting path
 * inventory against the paths published in `docs/openapi.yaml`.
 *
 * CI fails when either side drifts:
 *   - an implemented route path that is neither documented in the spec nor
 *     covered by a reviewed exclusion below, or
 *   - a spec path with no matching implemented route ("phantom" entry).
 *
 * Exclusions are the inline annotations immediately below. Every entry must
 * carry a reason and a review reference, must match at least one currently
 * undocumented route (stale exclusions fail the gate), and — unless it
 * explicitly declares `coversDocumentedPrefix` — must not match any path that
 * the spec already documents (so an exclusion can never mask phantom drift).
 *
 * The script also (re)writes the drift report at
 * `docs/reports/openapi-route-drift.md`, which `docs/api-spec.md` links as the
 * published location of the inventory.
 *
 * Usage: node scripts/check-openapi-route-drift.js [--write-report]
 *        (the report is always written when the tree is clean; CI runs the
 *        plain form and fails on any drift)
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_SRC = path.join(REPO_ROOT, 'backend', 'src');
const SPEC_PATH = path.join(REPO_ROOT, 'docs', 'openapi.yaml');
const REPORT_PATH = path.join(REPO_ROOT, 'docs', 'reports', 'openapi-route-drift.md');

// Files whose `app.use(...)` / `app.METHOD(...)` registrations define the HTTP
// surface. Adding a new mount host file here is part of any PR that introduces
// one.
const APP_SOURCES = [
  'app.js',
  path.join('config', 'retryQueueSetup.js'),
  'workerHealthServer.js',
];

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

/**
 * Reviewed exclusions (issue #944). Each entry documents why a route group is
 * intentionally absent from docs/openapi.yaml. Removing coverage requires
 * deleting or narrowing the entry here in a reviewed PR.
 */
const ROUTE_EXCLUSIONS = [
  // ── Operator / infrastructure surface (not part of the public API) ──────────
  { pathPrefix: '/api/admin', reason: 'Authenticated operator/admin console surface; authorization semantics are governed by docs/authorization-matrix.md rather than the public API spec.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/superadmin', reason: 'Cross-tenant super-admin operations; deliberately excluded from the school-facing published API.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/retry-queue', reason: 'Queue observability endpoints mounted by retryQueueSetup for operators.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/consistency', reason: 'Ad-hoc consistency check trigger used by operators during incident response.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/metrics', reason: 'Prometheus scrape endpoint (bearer-token protected); machine telemetry, not an API resource.', review: 'issue #944 review — Observability owners' },
  { pathPrefix: '/health', reason: 'Kubernetes probes (liveness/readiness) — infrastructure, not API surface.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/worker/health', reason: 'Background worker liveness endpoint consumed by orchestration only.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/unsubscribe', reason: 'Token-authenticated reminder unsubscribe deep link rendered outside the /api namespace.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/docs.json', reason: 'Published OpenAPI snapshot served as JSON for spec tooling; documentation artifact, not an API resource.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/csp-report', reason: 'Browser CSP violation collector (report-uri target); inbound telemetry sink, not an API resource.', review: 'issue #944 review — Security Team' },

  // ── Integration / notification surfaces documented narratively ─────────────
  { pathPrefix: '/api/webhook-endpoints', reason: 'School webhook endpoint management surface; documented in docs/webhooks.md and docs/WEBHOOK_INTEGRATION.md.', review: 'issue #944 review — Integrations owners' },
  { pathPrefix: '/api/webhook-deliveries', reason: 'Webhook delivery inspection/replay surface; documented with the webhook integration guide.', review: 'issue #944 review — Integrations owners' },
  { pathPrefix: '/api/email', reason: 'Transactional email + suppression management; internal integration surface.', review: 'issue #944 review — Integrations owners' },
  { pathPrefix: '/api/email-deliveries', reason: 'Email delivery audit surface; internal integration surface.', review: 'issue #944 review — Integrations owners' },
  { pathPrefix: '/api/email-provider-webhook', reason: 'Inbound provider webhook receiver (signature-verified); documented with email delivery docs.', review: 'issue #944 review — Integrations owners' },
  { pathPrefix: '/api/notifications', reason: 'In-app notification center surface; UI-consumed, not part of the published payment API.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/reminders', reason: 'Fee reminder triggering; documented in docs/payment-plan-scheduling.md narrative.', review: 'issue #944 review — Payments Platform Team' },

  // ── Resource surfaces awaiting spec publication ──────────────────────────────
  { pathPrefix: '/api/receipts', reason: 'Receipt retrieval surface; spec publication tracked as follow-up to issue #944.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/fee-adjustments', reason: 'Fee adjustment rule engine surface; behaviour documented in docs/architecture.md, spec entry pending.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/payment-plans', reason: 'Payment plan scheduling surface; spec entry pending (see docs/payment-plan-scheduling.md).', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/source-rules', reason: 'Source validation rule management; spec entry pending.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/payments/orphaned', reason: 'Orphaned payment reconciliation surface; spec entry pending (docs/payment-plans-underpaid-reconciliation.md).', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/parent-pay', reason: 'Parent-facing payment submission surface; spec entry pending.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/analytics', reason: 'Analytics query surface; spec entry pending (docs/analytics-events.md).', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/sse', reason: 'SSE event stream transport; auth scheme recorded in docs/adr/007-sse-stream-authentication.md, spec entry pending.', review: 'issue #944 review — Security Team' },

  // ── Partially documented prefixes ──────────────────────────────────────────
  // These prefixes have entries in docs/openapi.yaml, but only a subset of
  // their implemented paths. `coversDocumentedPrefix: true` records that the
  // exclusion intentionally also spans the documented subset of the prefix so
  // the remaining implemented-but-undocumented sibling paths can be excluded
  // without masking phantom detection for the documented ones.
  { pathPrefix: '/api/students', coversDocumentedPrefix: true, reason: 'Spec documents the core student CRUD paths; remaining student subresources (class history, exports, quota/credit operations) await spec entries.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/schools', coversDocumentedPrefix: true, reason: 'Spec documents core school CRUD/settings; remaining school subresources (wallet + webhook secret rotation) await spec entries.', review: 'issue #944 review — API Platform Team' },
  { pathPrefix: '/api/payments', coversDocumentedPrefix: true, reason: 'Spec documents verification/sync/instructions paths; remaining payment subresources (refunds, disputes hooks, queue introspection) await spec entries.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/reports', coversDocumentedPrefix: true, reason: 'Spec documents the report + dashboard + async job paths; remaining report subresources await spec entries.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/disputes', coversDocumentedPrefix: true, reason: 'Spec documents dispute lifecycle paths; remaining dispute subresources await spec entries.', review: 'issue #944 review — Payments Platform Team' },
  { pathPrefix: '/api/auth', coversDocumentedPrefix: true, reason: 'Spec documents session/JWT/MFA paths; remaining auth subresources (step-up, token rotation) await spec entries.', review: 'issue #944 review — Security Team' },
];

function normalizeSlashes(p) {
  return `/${p.split('/').filter(Boolean).join('/')}`;
}

/**
 * Converts an Express path (`/students/:studentId`) to the OpenAPI path
 * template form (`/students/{studentId}`).
 */
function expressPathToSpecPath(p) {
  return normalizeSlashes(p).replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function joinPaths(prefix, subPath) {
  return expressPathToSpecPath(`${prefix}/${subPath || ''}`);
}

/**
 * Extracts `const name = require('./routes/file')` (and `../routes/...`)
 * mappings from a source file, so mount statements can be resolved to the
 * route module they mount.
 */
function extractRouteModuleBindings(source) {
  const bindings = new Map();
  const requireRe = /require\((['"])(\.\.?\/routes\/[^'"]+)\1\)/g;
  let match;
  while ((match = requireRe.exec(source)) !== null) {
    const requirePath = match[2];
    // Find the const declaration that consumes this require call.
    const declRe = new RegExp(`const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*[^;]*${escapeRegExp(match[0])}`, 'g');
    const decl = declRe.exec(source);
    if (decl) bindings.set(decl[1], requirePath);
    // Inline require mounts resolve by path too.
    bindings.set(requirePath, requirePath);
  }
  return bindings;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveRouteModulePath(requirePath) {
  const candidates = [
    path.join(BACKEND_SRC, requirePath),
    `${path.join(BACKEND_SRC, requirePath)}.js`,
    path.join(path.join(BACKEND_SRC, 'routes'), path.basename(requirePath)),
    `${path.join(path.join(BACKEND_SRC, 'routes'), path.basename(requirePath))}.js`,
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/**
 * Parses `router.METHOD('/path', ...)` registrations out of a route module.
 * Returns { endpoints, unparsed } — unparsed counts registrations whose first
 * argument is not a string literal, which the gate treats as a hard failure
 * so dynamic route paths can never slip past the inventory.
 */
function parseRouteRegistrations(source) {
  const endpoints = [];
  let unparsed = 0;
  const re = new RegExp(`router\\.(${HTTP_METHODS.join('|')})\\(\\s*(['"])((?:\\\\.|(?!\\2).)*)\\2`, 'g');
  let match;
  while ((match = re.exec(source)) !== null) {
    endpoints.push({ method: match[1].toUpperCase(), subPath: match[3] });
  }
  const anyMethodRe = new RegExp(`router\\.(${HTTP_METHODS.join('|')})\\(\\s*([^\\s'\`"])`, 'g');
  while ((anyMethodRe.exec(source)) !== null) unparsed += 1;
  return { endpoints, unparsed };
}

/**
 * Builds the backend route inventory: one entry per (method, path) pair that
 * Express can serve, plus the set of mounted route files it came from.
 */
function collectBackendRoutes(appSources) {
  const endpoints = [];
  const mountedFiles = [];
  let unparsedRegistrations = 0;

  for (const source of appSources) {
    const bindings = extractRouteModuleBindings(source);
    // Direct registrations: app.get('/health', ...) etc.
    const directRe = new RegExp(`app\\.(${HTTP_METHODS.join('|')})\\(\\s*(['"])((?:\\\\.|(?!\\2).)*)\\2`, 'g');
    let match;
    while ((match = directRe.exec(source)) !== null) {
      const specPath = expressPathToSpecPath(match[3]);
      if (specPath.includes('*')) continue; // wildcard catch-alls are not inventory entries
      endpoints.push({ method: match[1].toUpperCase(), path: specPath, file: '(app)' });
    }

    // Mounts: app.use('<prefix>', <route module reference>).
    const mountRe = /app\.use\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*((?:[^()]|\([^()]*\))*)\)/g;
    while ((match = mountRe.exec(source)) !== null) {
      const prefix = match[2];
      const args = match[3];
      const tokens = [...args.matchAll(/require\(\s*(['"])(\.\.?\/routes\/[^'"]+)\1\s*\)|([A-Za-z_$][\w$]*)/g)]
        .map((t) => t[2] || bindings.get(t[3]))
        .filter(Boolean);
      const uniqueTokens = [...new Set(tokens)];
      let mounted = false;
      for (const token of uniqueTokens) {
        const resolved = token.startsWith('.') ? resolveRouteModulePath(token) : null;
        if (!resolved) continue;
        mounted = true;
        mountedFiles.push(resolved);
        const body = fs.readFileSync(resolved, 'utf8');
        const parsed = parseRouteRegistrations(body);
        unparsedRegistrations += parsed.unparsed;
        for (const endpoint of parsed.endpoints) {
          const specPath = joinPaths(prefix, endpoint.subPath);
          if (specPath.includes('*')) continue;
          endpoints.push({
            method: endpoint.method,
            path: specPath,
            file: path.relative(REPO_ROOT, resolved),
          });
        }
      }
      if (!mounted && prefix !== '/api') {
        // Mounts of middleware-only routers (e.g. validateQuery) are expected;
        // anything else that resolves no route module is recorded for the
        // report but does not fail the gate by itself.
        mountedFiles.push(`(unresolved mount) ${prefix}`);
      }
    }
  }

  const seen = new Set();
  const unique = endpoints.filter((e) => {
    const key = `${e.method} ${e.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort((a, b) => (a.path === b.path ? a.method.localeCompare(b.method) : a.path.localeCompare(b.path)));
  return { endpoints: unique, mountedFiles, unparsedRegistrations };
}

/**
 * Extracts (method, path) pairs from a parsed OpenAPI document.
 */
function specEndpointsFromSpec(spec) {
  const endpoints = [];
  for (const [routePath, pathObj] of Object.entries(spec.paths || {})) {
    for (const [method, operation] of Object.entries(pathObj)) {
      if (method === 'parameters' || !operation || typeof operation !== 'object') continue;
      if (HTTP_METHODS.includes(method.toLowerCase())) {
        endpoints.push({ method: method.toUpperCase(), path: normalizeSlashes(routePath) });
      }
    }
  }
  return endpoints;
}

function exclusionMatches(exclusion, specPath) {
  return specPath === exclusion.pathPrefix || specPath.startsWith(`${exclusion.pathPrefix}/`);
}

/**
 * Core drift computation, exported for unit tests.
 *
 * @param {Array} backendEndpoints [{ method, path }]
 * @param {Array} specEndpoints [{ method, path }]
 * @returns {object} drift report structure
 */
function computeDrift(backendEndpoints, specEndpoints, exclusions = ROUTE_EXCLUSIONS) {
  const backendPaths = new Set(backendEndpoints.map((e) => e.path));
  const specPaths = new Set(specEndpoints.map((e) => e.path));

  const undocumented = [...backendPaths]
    .filter((p) => !specPaths.has(p))
    .sort();

  const phantom = [...specPaths]
    .filter((p) => !backendPaths.has(p))
    .sort();

  const unexcluded = undocumented.filter(
    (p) => !exclusions.some((exclusion) => exclusionMatches(exclusion, p))
  );

  const staleExclusions = exclusions.filter(
    (exclusion) => !undocumented.some((p) => exclusionMatches(exclusion, p))
  );

  const maskingExclusions = exclusions.filter(
    (exclusion) =>
      !exclusion.coversDocumentedPrefix &&
      [...specPaths].some((p) => exclusionMatches(exclusion, p))
  );

  const methodsByPath = {};
  for (const endpoint of backendEndpoints) {
    methodsByPath[endpoint.path] = methodsByPath[endpoint.path] || new Set();
    methodsByPath[endpoint.path].add(endpoint.method);
  }
  const specMethodsByPath = {};
  for (const endpoint of specEndpoints) {
    specMethodsByPath[endpoint.path] = specMethodsByPath[endpoint.path] || new Set();
    specMethodsByPath[endpoint.path].add(endpoint.method);
  }

  const methodDrift = [];
  for (const specPath of specPaths) {
    const implemented = methodsByPath[specPath] || new Set();
    const documented = specMethodsByPath[specPath] || new Set();
    const missing = [...documented].filter((m) => !implemented.has(m));
    if (missing.length) methodDrift.push({ path: specPath, missingMethods: missing });
  }

  const excludedPathPrefixes = exclusions.filter(
    (exclusion) => undocumented.some((p) => exclusionMatches(exclusion, p))
  );

  return {
    backendPathCount: backendPaths.size,
    specPathCount: specPaths.size,
    specPaths: [...specPaths].sort(),
    undocumented,
    phantom,
    unexcluded,
    staleExclusions,
    maskingExclusions,
    methodDrift,
    activeExclusions: excludedPathPrefixes,
    methodsByPath,
    specMethodsByPath,
  };
}

function renderReport(drift) {
  const lines = [];
  lines.push('# OpenAPI ↔ Backend Route Drift Report');
  lines.push('');
  lines.push('Generated by `scripts/check-openapi-route-drift.js` (issue #944). The script');
  lines.push('enumerates every route registered by the Express backend and diffs the path');
  lines.push('inventory against `docs/openapi.yaml`. CI fails on any undocumented route');
  lines.push('without a reviewed exclusion, and on any phantom spec entry.');
  lines.push('');
  lines.push('## Totals');
  lines.push('');
  lines.push('| Measure | Count |');
  lines.push('|---|---|');
  lines.push(`| Implemented route paths (backend) | ${drift.backendPathCount} |`);
  lines.push(`| Published spec paths (docs/openapi.yaml) | ${drift.specPathCount} |`);
  lines.push(`| Implemented but undocumented paths | ${drift.undocumented.length} |`);
  lines.push(`| Undocumented paths failing the gate (no reviewed exclusion) | ${drift.unexcluded.length} |`);
  lines.push(`| Phantom spec paths with no implemented route | ${drift.phantom.length} |`);
  lines.push('');
  lines.push('## Gate failures');
  lines.push('');
  if (drift.unexcluded.length === 0 && drift.phantom.length === 0 && drift.methodDrift.length === 0) {
    lines.push('None — the implemented route inventory and the published spec agree within the');
    lines.push('reviewed exclusion set below.');
  } else {
    if (drift.unexcluded.length) {
      lines.push('### Undocumented routes (add a spec entry or a reviewed exclusion)');
      for (const p of drift.unexcluded) lines.push(`- \`${p}\``);
    }
    if (drift.phantom.length) {
      lines.push('### Phantom spec entries (implemented route missing)');
      for (const p of drift.phantom) lines.push(`- \`${p}\``);
    }
    if (drift.methodDrift.length) {
      lines.push('### Documented methods not implemented');
      for (const entry of drift.methodDrift) lines.push(`- \`${entry.path}\`: ${entry.missingMethods.join(', ')}`);
    }
  }
  lines.push('');
  lines.push('## Intentionally undocumented route groups (reviewed exclusions)');
  lines.push('');
  lines.push('Each entry below is an inline annotation in `scripts/check-openapi-route-drift.js`');
  lines.push('with a reason and review reference. Exclusions that stop matching any route fail');
  lines.push('the gate as stale, and exclusions that would mask a documented spec path fail the');
  lines.push('gate unless they explicitly declare partial-prefix coverage.');
  lines.push('');
  lines.push('| Path prefix | Reason | Review |');
  lines.push('|---|---|---|');
  for (const exclusion of drift.activeExclusions) {
    lines.push(`| \`${exclusion.pathPrefix}\` | ${exclusion.reason} | ${exclusion.review} |`);
  }
  lines.push('');
  lines.push('## Method coverage per documented spec path');
  lines.push('');
  lines.push('| Spec path | Methods implemented (backend) | Methods documented (spec) |');
  lines.push('|---|---|---|');
  for (const specPath of drift.specPaths) {
    const implemented = [...(drift.methodsByPath[specPath] || [])].sort().join(', ') || '—';
    const documented = [...(drift.specMethodsByPath[specPath] || [])].sort().join(', ') || '—';
    lines.push(`| \`${specPath}\` | ${implemented} | ${documented} |`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function loadSpec() {
  let yaml;
  try {
    // js-yaml is a root devDependency; require it lazily so unit tests of the
    // pure helpers do not need it installed.
    yaml = require('js-yaml');
  } catch (err) {
    throw new Error('js-yaml is required to read docs/openapi.yaml — run `npm ci` at the repo root');
  }
  return yaml.load(fs.readFileSync(SPEC_PATH, 'utf8'));
}

function main() {
  const appSources = APP_SOURCES.map((rel) =>
    fs.readFileSync(path.join(BACKEND_SRC, rel), 'utf8')
  );
  const backend = collectBackendRoutes(appSources);
  const spec = loadSpec();
  const specEndpoints = specEndpointsFromSpec(spec);
  const drift = computeDrift(backend.endpoints, specEndpoints);
  drift.unparsedRegistrations = backend.unparsedRegistrations;
  drift.mountedFiles = backend.mountedFiles;

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, renderReport(drift));

  const failures = [];
  if (drift.unparsedRegistrations > 0) {
    failures.push(`${drift.unparsedRegistrations} route registration(s) could not be parsed (non-literal path argument)`);
  }
  if (drift.unexcluded.length > 0) {
    failures.push(`undocumented route path(s) without a reviewed exclusion: ${drift.unexcluded.join(', ')}`);
  }
  if (drift.phantom.length > 0) {
    failures.push(`phantom spec path(s) with no implemented route: ${drift.phantom.join(', ')}`);
  }
  if (drift.methodDrift.length > 0) {
    failures.push(`documented method(s) not implemented: ${drift.methodDrift.map((d) => `${d.path} [${d.missingMethods.join('/')}]`).join(', ')}`);
  }
  if (drift.staleExclusions.length > 0) {
    failures.push(`stale exclusion(s) matching no current route: ${drift.staleExclusions.map((e) => e.pathPrefix).join(', ')}`);
  }
  if (drift.maskingExclusions.length > 0) {
    failures.push(`exclusion(s) that would mask documented spec paths: ${drift.maskingExclusions.map((e) => e.pathPrefix).join(', ')}`);
  }

  if (failures.length > 0) {
    console.error(`OpenAPI route drift detected:\n  - ${failures.join('\n  - ')}\n`);
    console.error('Fix by adding the path to docs/openapi.yaml, or by adding/adjusting a reviewed');
    console.error('exclusion annotation in scripts/check-openapi-route-drift.js. The regenerated');
    console.error(`report is at ${path.relative(REPO_ROOT, REPORT_PATH)}.`);
    process.exit(1);
  }

  console.log(
    `OpenAPI route drift check OK: ${drift.backendPathCount} implemented paths, ` +
    `${drift.specPathCount} spec paths, ${drift.undocumented.length} excluded-as-intentional paths, 0 drift.`
  );
  console.log(`Report written to ${path.relative(REPO_ROOT, REPORT_PATH)}.`);
}

if (require.main === module) {
  main();
}

module.exports = {
  ROUTE_EXCLUSIONS,
  expressPathToSpecPath,
  joinPaths,
  parseRouteRegistrations,
  extractRouteModuleBindings,
  specEndpointsFromSpec,
  computeDrift,
  exclusionMatches,
  collectBackendRoutes,
  loadSpec,
  APP_SOURCES,
};
