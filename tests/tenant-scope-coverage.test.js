'use strict';

/**
 * Tenant Scope Coverage — Issue #901
 *
 * Asserts that every data-reading route file registered in app.js is either:
 *   (a) tenant-scoped — uses resolveSchool or @jwt-tenant-scoped, OR
 *   (b) explicitly marked global — has a @global-route SECURITY_REVIEWED
 *       annotation in the file and a matching entry in KNOWN_GLOBAL_ROUTES.
 *
 * Acceptance criteria:
 *   1. Every route file is classified; unclassified files cause CI to fail.
 *   2. All global route files must carry a @global-route SECURITY_REVIEWED
 *      annotation — the annotation is the in-code security review record.
 *   3. No new route file can be added without being classified here.
 *   4. Violations fail CI.
 *
 * To add a new global route:
 *   1. Add @global-route SECURITY_REVIEWED JSDoc in the route file with a
 *      Reason: explaining why no tenant scope is needed.
 *   2. Add the filename to KNOWN_GLOBAL_ROUTES below with justification.
 *   3. Get a security review on the PR.
 */

const fs   = require('fs');
const path = require('path');

const ROUTES_DIR = path.resolve(__dirname, '../backend/src/routes');
const APP_JS     = path.resolve(__dirname, '../backend/src/app.js');

// ── Classification tables ─────────────────────────────────────────────────────

/**
 * Routes that are intentionally global (no school tenant scope).
 * Each entry must have a @global-route SECURITY_REVIEWED annotation in the
 * corresponding route file.
 *
 * Adding a file here without that annotation fails the annotation check below.
 */
const KNOWN_GLOBAL_ROUTES = new Set([
  'adminRoutes.js',               // Platform-admin ops; requireAdminAuth; no per-school data reads
  'authRoutes.js',                // Authentication endpoints; no school-scoped data
  'schoolRoutes.js',              // School CRUD; public GET returns non-sensitive metadata
  'superAdminRoutes.js',          // Super-admin platform metrics; requireAdminAuth + super_admin role
  'metricsRoute.js',              // Prometheus metrics; metricsAuth bearer-token; no PII
  'internalRoutes.js',            // Backup heartbeat POSTs; no data reads; trusted network only
  'emailRoutes.js',               // Email suppression list; requireAdminAuth; platform-wide
  'emailProviderWebhookRoutes.js', // Inbound provider webhooks; HMAC-authenticated; no tenant data
  'cspReportRoutes.js',           // CSP violation reports; write-only log; no tenant data
]);

/**
 * Routes that scope by schoolId extracted from a JWT (not via resolveSchool).
 * These are still correctly tenant-scoped — the controller enforces schoolId
 * from req.user.schoolId / req.admin.schoolId.
 */
const JWT_TENANT_SCOPED = new Set([
  'webhookEndpointRoutes.js',   // requireSchoolAuth(); controller filters by JWT schoolId
  'webhookDeliveryRoutes.js',   // requireSchoolAuth(); controller filters by JWT schoolId
]);

/**
 * Routes mounted conditionally at runtime (not via a top-level require in app.js).
 * These are excluded from the coverage scan.
 */
const RUNTIME_MOUNTED = new Set([
  'retryQueueRoutes.js', // Mounted by config/retryQueueSetup.js when Redis is available
]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function readRouteFiles() {
  return fs
    .readdirSync(ROUTES_DIR)
    .filter(f => f.endsWith('.js') && !RUNTIME_MOUNTED.has(f))
    .map(f => ({
      filename: f,
      fullPath: path.join(ROUTES_DIR, f),
      content:  fs.readFileSync(path.join(ROUTES_DIR, f), 'utf8'),
    }));
}

function usesResolveSchool(content) {
  return content.includes('resolveSchool');
}

function hasGlobalAnnotation(content) {
  return /@global-route\s+SECURITY_REVIEWED/.test(content);
}

function hasJwtTenantAnnotation(content) {
  return /@jwt-tenant-scoped/.test(content);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('#901 — tenant scope plugin coverage across every read path', () => {
  const routeFiles = readRouteFiles();
  const appContent = fs.readFileSync(APP_JS, 'utf8');

  // Sanity: at least one route file exists
  test('route scanner found route files', () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  // ── 1. Every route file is classified ────────────────────────────────────

  describe('every route file is classified as tenant-scoped, JWT-tenant-scoped, or global', () => {
    routeFiles.forEach(({ filename, content }) => {
      test(`${filename}`, () => {
        const isTenantScoped  = usesResolveSchool(content);
        const isJwtScoped     = JWT_TENANT_SCOPED.has(filename) || hasJwtTenantAnnotation(content);
        const isKnownGlobal   = KNOWN_GLOBAL_ROUTES.has(filename);

        const classified = isTenantScoped || isJwtScoped || isKnownGlobal;

        if (!classified) {
          throw new Error(
            `Route file "${filename}" is not classified.\n` +
            `  It neither uses resolveSchool (tenant-scoped), carries @jwt-tenant-scoped,\n` +
            `  nor appears in KNOWN_GLOBAL_ROUTES.\n\n` +
            `  To fix:\n` +
            `    • Add resolveSchool middleware if this is a tenant-scoped route, OR\n` +
            `    • Add @jwt-tenant-scoped JSDoc comment if scoping via JWT, OR\n` +
            `    • Add a @global-route SECURITY_REVIEWED annotation AND add the filename\n` +
            `      to KNOWN_GLOBAL_ROUTES in tests/tenant-scope-coverage.test.js with\n` +
            `      a security review justification.`
          );
        }
      });
    });
  });

  // ── 2. All global routes carry the in-code annotation ────────────────────

  describe('all global route files carry @global-route SECURITY_REVIEWED annotation', () => {
    KNOWN_GLOBAL_ROUTES.forEach(filename => {
      test(`${filename} has @global-route SECURITY_REVIEWED annotation`, () => {
        const routeFile = routeFiles.find(r => r.filename === filename);

        // The file must exist in the routes directory
        expect(routeFile).toBeDefined();

        // The file must carry the annotation — this is the in-code security review record
        expect(hasGlobalAnnotation(routeFile.content)).toBe(true);
      });
    });
  });

  // ── 3. JWT-tenant-scoped routes carry the annotation ────────────────────

  describe('JWT-tenant-scoped route files carry @jwt-tenant-scoped annotation', () => {
    JWT_TENANT_SCOPED.forEach(filename => {
      test(`${filename} has @jwt-tenant-scoped annotation`, () => {
        const routeFile = routeFiles.find(r => r.filename === filename);
        expect(routeFile).toBeDefined();
        expect(hasJwtTenantAnnotation(routeFile.content)).toBe(true);
      });
    });
  });

  // ── 4. Aggregate fail: all unclassified files in one message ─────────────

  test('no route files are unclassified (aggregate CI check)', () => {
    const unclassified = routeFiles.filter(({ filename, content }) => {
      const isTenantScoped = usesResolveSchool(content);
      const isJwtScoped    = JWT_TENANT_SCOPED.has(filename) || hasJwtTenantAnnotation(content);
      const isKnownGlobal  = KNOWN_GLOBAL_ROUTES.has(filename);
      return !(isTenantScoped || isJwtScoped || isKnownGlobal);
    });

    if (unclassified.length > 0) {
      const list = unclassified.map(r => `  • ${r.filename}`).join('\n');
      throw new Error(
        `The following route files are not classified for tenant scoping:\n${list}\n\n` +
        `Add resolveSchool, @jwt-tenant-scoped, or @global-route SECURITY_REVIEWED + ` +
        `KNOWN_GLOBAL_ROUTES entry.`
      );
    }
  });

  // ── 5. KNOWN_GLOBAL_ROUTES entries must actually exist on disk ───────────

  test('all KNOWN_GLOBAL_ROUTES entries correspond to real route files', () => {
    const filenames = new Set(routeFiles.map(r => r.filename));
    KNOWN_GLOBAL_ROUTES.forEach(filename => {
      if (!filenames.has(filename)) {
        throw new Error(
          `KNOWN_GLOBAL_ROUTES references "${filename}" which does not exist in routes/.\n` +
          `Remove it from the list or restore the file.`
        );
      }
    });
  });
});
