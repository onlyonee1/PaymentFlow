#!/usr/bin/env node
'use strict';

/**
 * Bundle-budget enforcer for the PaymentFlow frontend (Issue #866).
 *
 * Reads the Next.js build manifest produced by `next build` and checks that
 * each route's initial JavaScript payload (First Load JS) and each individual
 * asset stay within the budgets configured in frontend/bundle-budget.json.
 * Exits non-zero with actionable output when any budget is exceeded so CI can
 * fail the build.
 *
 * Usage (CI):
 *   node scripts/bundle-budget.js [--manifest path/to/build-manifest.json]
 *
 * The build manifest is written to frontend/.next/build-manifest.json by
 * `next build`. The script measures every referenced chunk from disk
 * (uncompressed and gzipped) out of `.next/static/chunks`.
 *
 * Budgets (kB) come from reviewed config only — frontend/bundle-budget.json:
 *   - defaults.routeInitialKB     : per-route initial JS fallback budget
 *   - defaults.routeInitialGzipKB: per-route initial gzipped JS fallback budget
 *   - defaults.sharedKB           : shared /_app + framework bundle budget
 *   - defaults.chunkKB            : any single JS chunk file budget
 *   - routes["<route>"].budgetKB  : explicit per-route budget
 *   - headroomPercent             : planned slack for every route; a route whose
 *                                   measured size exceeds
 *                                   budget * (1 - headroom/100) is flagged in
 *                                   the CI summary before it hard-fails.
 * Environment-variable overrides are intentionally NOT honoured so budgets can
 * only be adjusted through reviewed config changes.
 *
 * Lazy-loaded routes are distinguished from the shared framework bundle.
 * Only the route-specific JS is counted against the per-route budget; the
 * shared `/_app`, `/_error`, and framework polyfills are measured separately
 * against the shared-bundle budget. Oversized routes list their top
 * contributing chunk modules in the report and as GitHub CI annotations.
 *
 * Exit codes:
 *   0  — all budgets met
 *   1  — one or more budgets exceeded
 */

const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

// ── Budget thresholds ─────────────────────────────────────────────────────────
// Numeric literals below are defensive defaults used only when the reviewed
// config file is missing a value; the effective budgets are read from
// frontend/bundle-budget.json immediately after.

/** Maximum size (kB, uncompressed) for any single JS chunk file. */
const MAX_CHUNK_KB = 512;

/**
 * Maximum initial JS loaded on first navigation to any single route (kB).
 * This is the sum of all chunk files listed under that route in the manifest,
 * excluding the shared framework bundle which is already cached after the
 * first page visit.
 */
const MAX_ROUTE_INITIAL_KB = 350;

/**
 * Maximum initial gzipped JS loaded on first navigation (kB).
 * Hard budget for the gzipped route payload.
 */
const MAX_INITIAL_GZIP_KB = 200;

/**
 * Maximum combined size (kB) of the shared chunks loaded on every route
 * (/_app, runtime, framework, etc.).
 */
const MAX_SHARED_KB = 300;

// ── Config loading ────────────────────────────────────────────────────────────

const REPO_ROOT     = path.resolve(__dirname, '..');
const NEXT_DIR      = path.join(REPO_ROOT, 'frontend', '.next');
const CONFIG_PATH   = path.join(REPO_ROOT, 'frontend', 'bundle-budget.json');
const MANIFEST_PATH = process.argv.includes('--manifest')
  ? process.argv[process.argv.indexOf('--manifest') + 1]
  : path.join(NEXT_DIR, 'build-manifest.json');
const CHUNKS_DIR    = path.join(NEXT_DIR, 'static', 'chunks');

/** How many contributing modules to list for an oversized route. */
const TOP_MODULES_TO_LIST = 3;

/**
 * Loads and validates the reviewed budget config.
 * Exits with an actionable error when the config is missing or malformed —
 * budgets must never silently fall back because a JSON file drifted.
 */
function loadBudgetConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`\n✗  Budget config not found: ${CONFIG_PATH}`);
    console.error('   Per-route budgets are reviewed config (frontend/bundle-budget.json).\n');
    process.exit(1);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (err) {
    console.error(`\n✗  Budget config is not valid JSON: ${err.message}\n`);
    process.exit(1);
  }

  const routes = raw.routes;
  const defaults = raw.defaults;
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) {
    console.error('\n✗  Budget config is missing the per-route "routes" map.\n');
    process.exit(1);
  }
  if (!defaults || typeof defaults !== 'object') {
    console.error('\n✗  Budget config is missing the "defaults" object.\n');
    process.exit(1);
  }

  for (const field of ['routeInitialKB', 'routeInitialGzipKB', 'sharedKB', 'chunkKB']) {
    if (typeof defaults[field] !== 'number' || defaults[field] <= 0) {
      console.error(`\n✗  Budget config defaults.${field} must be a positive number.\n`);
      process.exit(1);
    }
  }

  const globalHeadroom = typeof raw.headroomPercent === 'number'
    ? raw.headroomPercent
    : 10;

  for (const [route, entry] of Object.entries(routes)) {
    if (!entry || typeof entry !== 'object') {
      console.error(`\n✗  Budget config entry for route ${route} must be an object.\n`);
      process.exit(1);
    }
    if (typeof entry.budgetKB !== 'number' || entry.budgetKB <= 0) {
      console.error(`\n✗  Budget config entry for route ${route} needs a positive numeric budgetKB.\n`);
      process.exit(1);
    }
    const headroom = entry.headroomPercent ?? globalHeadroom;
    if (typeof headroom !== 'number' || headroom < 0 || headroom > 100) {
      console.error(`\n✗  Budget config entry for route ${route} has an invalid headroomPercent.\n`);
      process.exit(1);
    }
  }

  return { raw, globalHeadroom };
}

const { raw: budgetConfig, globalHeadroom: CONFIG_HEADROOM_PERCENT } = loadBudgetConfig();

// Effective budgets: reviewed config first, defensive literals only as fallback.
const MAX_CHUNK_KB_CFG        = budgetConfig.defaults.chunkKB            || MAX_CHUNK_KB;
const MAX_ROUTE_INITIAL_KB_CFG = budgetConfig.defaults.routeInitialKB      || MAX_ROUTE_INITIAL_KB;
const MAX_INITIAL_GZIP_KB_CFG = budgetConfig.defaults.routeInitialGzipKB  || MAX_INITIAL_GZIP_KB;
const MAX_SHARED_KB_CFG       = budgetConfig.defaults.sharedKB            || MAX_SHARED_KB;

/**
 * Resolves the per-route budget entries for a route, falling back to the
 * config defaults for routes without an explicit entry.
 *
 * @returns {{ budgetKB: number, gzipBudgetKB: number, headroomPercent: number }}
 */
function routeBudget(route) {
  const entry = budgetConfig.routes[route] || {};
  return {
    budgetKB:      entry.budgetKB     ?? MAX_ROUTE_INITIAL_KB_CFG,
    gzipBudgetKB:  entry.gzipBudgetKB ?? MAX_INITIAL_GZIP_KB_CFG,
    headroomPercent: entry.headroomPercent ?? CONFIG_HEADROOM_PERCENT,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Return the on-disk size in kibibytes of a static asset path from the manifest. */
function chunkSizeKB(relativePath) {
  const full = path.join(NEXT_DIR, relativePath);
  try {
    return fs.statSync(full).size / 1024;
  } catch {
    return 0; // file not present (e.g. inlined source map)
  }
}

/** Return the gzipped size in kibibytes of a static asset path from the manifest. */
function chunkGzipSizeKB(relativePath) {
  const full = path.join(NEXT_DIR, relativePath);
  try {
    const content = fs.readFileSync(full);
    return zlib.gzipSync(content).length / 1024;
  } catch {
    return 0;
  }
}

/** Group manifest chunks into shared vs per-route buckets. */
function analyseManifest(manifest) {
  const pages  = manifest.pages  || {};
  const sortedRoutes = Object.keys(pages).sort();

  // Chunks referenced by every route (appear in /_app) are "shared"
  const sharedChunks = new Set(pages['/_app'] || []);

  const results = [];

  for (const route of sortedRoutes) {
    const chunks = pages[route] || [];
    // Route-specific = chunks not in the shared set
    const routeSpecific = chunks.filter(c => !sharedChunks.has(c));
    const routeKB       = routeSpecific.reduce((sum, c) => sum + chunkSizeKB(c), 0);
    const routeGzipKB   = routeSpecific.reduce((sum, c) => sum + chunkGzipSizeKB(c), 0);
    const allChunkSizes = chunks.map(c => ({
      path: c,
      kb: chunkSizeKB(c),
      gzipKb: chunkGzipSizeKB(c),
    }));

    results.push({ route, chunks, routeSpecific, routeKB, routeGzipKB, allChunkSizes });
  }

  const sharedKB = [...sharedChunks].reduce((sum, c) => sum + chunkSizeKB(c), 0);
  const sharedGzipKB = [...sharedChunks].reduce((sum, c) => sum + chunkGzipSizeKB(c), 0);

  return { results, sharedKB, sharedGzipKB, sharedChunks };
}

/** Emit a GitHub CI annotation so violations surface in the check summary. */
function annotate(message) {
  console.log(`::error title=Bundle budget exceeded::${message.replace(/\n/g, ' ')}`);
}

/** Emit a near-headroom warning annotation into the CI summary. */
function annotateHeadroom(route, routeKB, budgetKB, headroomPercent) {
  const utilisation = budgetKB > 0 ? Math.round((routeKB / budgetKB) * 100) : 0;
  console.log(
    `::warning title=Bundle budget headroom::Route ${route} is at ${utilisation}% of its ${budgetKB} kB budget ` +
    `(headroom ${headroomPercent}%). Trim contributing modules before it exceeds the budget.`
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`\n✗  Build manifest not found: ${MANIFEST_PATH}`);
    console.error('   Run `cd frontend && npm run build` first.\n');
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const { results, sharedKB, sharedGzipKB } = analyseManifest(manifest);

  const violations = [];
  const rows       = [];

  // ── Shared bundle budget ──────────────────────────────────────────────────
  const sharedStatus = sharedKB > MAX_SHARED_KB_CFG ? 'OVER' : 'ok';
  if (sharedStatus === 'OVER') {
    violations.push(
      `Shared bundle: ${sharedKB.toFixed(1)} kB > ${MAX_SHARED_KB_CFG} kB limit`
    );
    annotate(`Shared bundle ${sharedKB.toFixed(1)} kB exceeds the ${MAX_SHARED_KB_CFG} kB limit`);
  }
  rows.push({
    route: '(shared / /_app)',
    routeKB: sharedKB.toFixed(1),
    gzipKB: sharedGzipKB.toFixed(1),
    limit: MAX_SHARED_KB_CFG,
    status: sharedStatus,
  });

  // ── Per-route budgets ─────────────────────────────────────────────────────
  for (const { route, allChunkSizes, routeSpecific, routeKB, routeGzipKB } of results) {
    if (route === '/_app' || route === '/_error' || route === '/_document') continue;

    const { budgetKB, gzipBudgetKB, headroomPercent } = routeBudget(route);
    const nearHeadroom = routeKB > budgetKB * (1 - headroomPercent / 100);

    const routeStatus = (routeKB > budgetKB || routeGzipKB > gzipBudgetKB) ? 'OVER' : 'ok';
    if (routeKB > budgetKB) {
      violations.push(
        `Route ${route}: initial JS ${routeKB.toFixed(1)} kB > ${budgetKB} kB limit`
      );
      annotate(`Route ${route} initial JS ${routeKB.toFixed(1)} kB exceeds its ${budgetKB} kB budget`);
    }
    if (routeGzipKB > gzipBudgetKB) {
      violations.push(
        `Route ${route}: initial gzipped JS ${routeGzipKB.toFixed(1)} kB > ${gzipBudgetKB} kB gzip limit`
      );
      annotate(`Route ${route} gzipped JS ${routeGzipKB.toFixed(1)} kB exceeds its ${gzipBudgetKB} kB budget`);
    }
    if (nearHeadroom && routeStatus === 'ok') {
      annotateHeadroom(route, routeKB, budgetKB, headroomPercent);
    }
    rows.push({
      route,
      routeKB: routeKB.toFixed(1),
      gzipKB: routeGzipKB.toFixed(1),
      limit: budgetKB,
      status: routeStatus,
    });

    // ── Oversized route: list the top contributing modules ────────────────
    if (routeStatus === 'OVER') {
      const top = routeSpecific
        .map((c) => ({ path: c, kb: chunkSizeKB(c) }))
        .sort((a, b) => b.kb - a.kb)
        .slice(0, TOP_MODULES_TO_LIST);
      console.log(`  Top contributing modules for ${route} (route-specific chunks):`);
      for (const mod of top) {
        console.log(`    • ${mod.path} — ${mod.kb.toFixed(1)} kB`);
      }
      annotate(
        `Route ${route} top contributors: ${top.map((m) => `${m.path} (${m.kb.toFixed(1)} kB)`).join(', ')}`
      );
    }

    // ── Per-chunk budget ──────────────────────────────────────────────────
    for (const { path: chunkPath, kb } of allChunkSizes) {
      if (kb > MAX_CHUNK_KB_CFG) {
        violations.push(
          `Chunk ${chunkPath}: ${kb.toFixed(1)} kB > ${MAX_CHUNK_KB_CFG} kB per-asset limit`
        );
        annotate(`Chunk ${chunkPath} ${kb.toFixed(1)} kB exceeds the ${MAX_CHUNK_KB_CFG} kB per-asset limit`);
      }
    }
  }

  // ── Report ────────────────────────────────────────────────────────────────
  console.log('\n── Bundle Budget Report ────────────────────────────────────────────────────────');
  console.log(
    `${'Route'.padEnd(40)} ${'JS (kB)'.padStart(9)} ${'Gzip (kB)'.padStart(11)}  Status`
  );
  console.log('─'.repeat(74));

  for (const row of rows) {
    const indicator = row.status === 'OVER' ? '✗ OVER  ' : '✓ ok    ';
    console.log(
      `${row.route.padEnd(40)} ${String(row.routeKB).padStart(9)} ${String(row.gzipKB).padStart(11)}  ${indicator}`
    );
  }

  console.log('─'.repeat(74));
  console.log(
    `Budgets (from frontend/bundle-budget.json): per-route JS ≤ config routes[].budgetKB ` +
    `(defaults.routeInitialKB ${MAX_ROUTE_INITIAL_KB_CFG} kB) | per-route gzip ≤ ${MAX_INITIAL_GZIP_KB_CFG} kB | ` +
    `shared ≤ ${MAX_SHARED_KB_CFG} kB | chunk ≤ ${MAX_CHUNK_KB_CFG} kB | headroom ${CONFIG_HEADROOM_PERCENT}%`
  );

  if (violations.length === 0) {
    console.log('\n✓  All per-route bundle budgets met.\n');
    process.exit(0);
  } else {
    console.error(`\n✗  ${violations.length} budget violation(s):\n`);
    for (const v of violations) {
      console.error(`   • ${v}`);
    }
    console.error('\n  Reduce chunk sizes or raise the per-route budget in frontend/bundle-budget.json (reviewed config change).\n');
    process.exit(1);
  }
}

main();
