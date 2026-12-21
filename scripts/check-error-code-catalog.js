#!/usr/bin/env node
'use strict';

/**
 * Error-code catalog coverage gate (issue #945).
 *
 * Cross-references the error codes the backend can actually emit against the
 * published catalog in docs/error-codes.md:
 *
 *   emitted := TAXONOMY keys (backend/src/errors/paymentErrorTaxonomy.js)
 *              ∪ ERROR_STATUS_MAP keys (backend/src/middleware/errorHandler.js)
 *              ∪ every UPPER_SNAKE literal used as an error `code:` value, an
 *                `errorResponse(..., 'CODE')` argument, or a
 *                `new PaymentError('CODE')` code argument across backend/src.
 *
 * The gate fails when an emitted code is missing from the catalog, or when a
 * catalog row does not document meaning, typical cause, and caller
 * remediation. NON_ERROR_CODES below holds the reviewed annotations for
 * uppercase literals that are not error codes (category names, asset codes,
 * environment identifiers) — adding an entry there requires a reason string.
 *
 * The same coverage rules are enforced on every `npm test` run by
 * tests/issue-945-error-code-catalog.test.js, so a new error code cannot merge
 * without a catalog entry. This script additionally writes the coverage report
 * at docs/reports/error-code-catalog-coverage.md.
 *
 * Usage: node scripts/check-error-code-catalog.js
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_SRC = path.join(REPO_ROOT, 'backend', 'src');
const CATALOG_PATH = path.join(REPO_ROOT, 'docs', 'error-codes.md');
const REPORT_PATH = path.join(REPO_ROOT, 'docs', 'reports', 'error-code-catalog-coverage.md');

/**
 * Reviewed exclusions (issue #945): uppercase literals that surface in the
 * extraction contexts but are not error codes emitted to API callers.
 */
const NON_ERROR_CODES = [
  { code: 'AUTHORIZATION', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'VALIDATION', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'CONFLICT', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'PROVIDER', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'TRANSIENT', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'INTERNAL', reason: 'Error taxonomy category name, not an emitted code.' },
  { code: 'NODE_ENV', reason: 'Environment variable identifier.' },
  { code: 'USDC', reason: 'Stellar asset code, not an error code.' },
];

function walkSources(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files = walkSources(full, files);
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

/**
 * Extracts UPPER_SNAKE error-code literals from backend source text using the
 * emission contexts documented at the top of this file.
 */
function extractLiteralCodes(sources) {
  const codes = new Set();
  const quotedUpper = /(['"])([A-Z][A-Z0-9_]{3,})\1/g;

  for (const source of sources) {
    // 1. `code: 'CODE'` response bodies and thrown error shapes.
    let match;
    const codeField = /\bcode:\s*(['"])([A-Z][A-Z0-9_]{3,})\1/g;
    while ((match = codeField.exec(source)) !== null) codes.add(match[2]);

    // 2. `errorResponse(message, 'CODE', ...)` helper calls.
    const helper = /errorResponse\(([^;]{0,400}?)\);/g;
    while ((match = helper.exec(source)) !== null) {
      const args = match[1];
      let inner;
      quotedUpper.lastIndex = 0;
      while ((inner = quotedUpper.exec(args)) !== null) codes.add(inner[2]);
    }

    // 3. `new PaymentError('CODE', ...)`.
    const paymentError = /new PaymentError\(\s*(['"])([A-Z][A-Z0-9_]{3,})\1/g;
    while ((match = paymentError.exec(source)) !== null) codes.add(match[2]);

    // 4. Handler-shape literals emitted by the global error middleware.
    if (/\bPAYLOAD_TOO_LARGE\b/.test(source) && /entity\.too\.large/.test(source)) codes.add('PAYLOAD_TOO_LARGE');
    if (/\bROUTE_NOT_FOUND\b/.test(source) && /notFoundHandler/.test(source)) codes.add('ROUTE_NOT_FOUND');
  }
  return [...codes];
}

/** Parses the TAXONOMY keys out of the taxonomy module source. */
function extractTaxonomyCodes(source) {
  const codes = new Set();
  const re = /^\s{2}([A-Z][A-Z0-9_]{3,}):\s*\{/gm;
  let match;
  while ((match = re.exec(source)) !== null) codes.add(match[1]);
  return [...codes];
}

/** Parses the ERROR_STATUS_MAP keys out of the error middleware source. */
function extractStatusMapCodes(source) {
  const block = source.split('const ERROR_STATUS_MAP = {')[1];
  if (!block) return [];
  const body = block.split('};')[0];
  const codes = new Set();
  const re = /\b([A-Z][A-Z0-9_]{3,}):\s*\d{3}/g;
  let match;
  while ((match = re.exec(body)) !== null) codes.add(match[1]);
  return [...codes];
}

/**
 * Parses catalog table rows from docs/error-codes.md. Returns one entry per
 * row keyed by the first `CODE` cell, with the remaining cells.
 */
function parseCatalogRows(markdown) {
  const rows = [];
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('| `')) continue;
    const cells = line.split('|').map((cell) => cell.trim());
    const codeMatch = /^`([A-Z][A-Z0-9_]{3,})`$/.exec(cells[1] || '');
    if (!codeMatch) continue;
    rows.push({ code: codeMatch[1], cells });
  }
  return rows;
}

const REMEDIATION_PLACEHOLDERS = new Set(['', '—', '-', 'tbd', 'todo', 'pending', 'n/a']);

/** True when a catalog row documents meaning, cause, and caller remediation. */
function catalogRowIsComplete(row) {
  // Rows always start with the `CODE` cell and end with the caller
  // remediation cell; core taxonomy tables carry an extra retryable column.
  //   core:   | `CODE` | http | retryable | meaning | typical cause | caller remediation |
  //   domain: | `CODE` | http | meaning | typical cause | caller remediation |
  const content = row.cells.slice(1, -1).map((cell) => cell.replace(/`/g, '').trim());
  if (content.length < 5) return { ok: false, reason: 'row is missing required columns' };
  const http = content[1];
  const meaning = content[2];
  const cause = content[3];
  const remediation = content[content.length - 1];
  if (!http) return { ok: false, reason: 'missing HTTP status' };
  if (!meaning) return { ok: false, reason: 'missing meaning' };
  if (!cause) return { ok: false, reason: 'missing typical cause' };
  if (REMEDIATION_PLACEHOLDERS.has(remediation.toLowerCase())) {
    return { ok: false, reason: 'missing caller remediation' };
  }
  return { ok: true };
}

/**
 * Computes catalog coverage. Pure — exported for unit tests.
 *
 * @param {object} input { taxonomyCodes, statusMapCodes, literalCodes, catalogCodes, nonErrorCodes }
 */
function computeCoverage(input) {
  const nonError = new Set(
    (input.nonErrorCodes || NON_ERROR_CODES.map((entry) => entry.code))
  );
  const emitted = new Set([
    ...input.taxonomyCodes,
    ...input.statusMapCodes,
    ...input.literalCodes,
  ].filter((code) => !nonError.has(code)));
  const catalog = new Set(input.catalogCodes);
  return {
    emittedCount: emitted.size,
    catalogCount: catalog.size,
    emittedCodes: [...emitted].sort(),
    catalogCodes: [...catalog].sort(),
    missingFromCatalog: [...emitted].filter((code) => !catalog.has(code)).sort(),
    catalogWithoutEmission: [...catalog].filter((code) => !emitted.has(code)).sort(),
  };
}

function main() {
  const taxonomySource = fs.readFileSync(
    path.join(BACKEND_SRC, 'errors', 'paymentErrorTaxonomy.js'),
    'utf8'
  );
  const errorHandlerSource = fs.readFileSync(
    path.join(BACKEND_SRC, 'middleware', 'errorHandler.js'),
    'utf8'
  );
  const sources = walkSources(BACKEND_SRC).map((file) => fs.readFileSync(file, 'utf8'));

  const taxonomyCodes = extractTaxonomyCodes(taxonomySource);
  const statusMapCodes = extractStatusMapCodes(errorHandlerSource);
  const literalCodes = extractLiteralCodes(sources);

  const catalogMarkdown = fs.readFileSync(CATALOG_PATH, 'utf8');
  const catalogRows = parseCatalogRows(catalogMarkdown);
  const coverage = computeCoverage({
    taxonomyCodes,
    statusMapCodes,
    literalCodes,
    catalogCodes: catalogRows.map((row) => row.code),
  });

  const incompleteRows = catalogRows
    .map((row) => ({ row, check: catalogRowIsComplete(row) }))
    .filter((entry) => !entry.check.ok);

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  const report = [
    '# Error Code Catalog Coverage Report',
    '',
    'Generated by `scripts/check-error-code-catalog.js` (issue #945). Every error code the backend can emit must appear in [`docs/error-codes.md`](../error-codes.md) with meaning, typical cause, and caller remediation; the coverage rules also run in `npm test` via `tests/issue-945-error-code-catalog.test.js`.',
    '',
    '| Measure | Count |',
    '|---|---|',
    `| Codes emitted by the backend (taxonomy + status map + emitted literals) | ${coverage.emittedCount} |`,
    `| Codes catalogued in docs/error-codes.md | ${coverage.catalogCount} |`,
    `| Emitted codes missing from the catalog (gate failures) | ${coverage.missingFromCatalog.length} |`,
    `| Catalog rows missing meaning/cause/remediation (gate failures) | ${incompleteRows.length} |`,
    '',
    '## Gate failures',
    '',
  ];
  if (coverage.missingFromCatalog.length === 0 && incompleteRows.length === 0) {
    report.push('None — every emitted code is catalogued with caller remediation guidance.');
  } else {
    for (const code of coverage.missingFromCatalog) report.push(`- Emitted but not catalogued: \`${code}\``);
    for (const entry of incompleteRows) {
      report.push(`- Catalog row for \`${entry.row.code}\` is incomplete: ${entry.check.reason}`);
    }
  }
  report.push('');
  fs.writeFileSync(REPORT_PATH, `${report.join('\n')}\n`);

  const failures = [];
  if (coverage.missingFromCatalog.length) {
    failures.push(`${coverage.missingFromCatalog.length} emitted code(s) missing from docs/error-codes.md: ${coverage.missingFromCatalog.join(', ')}`);
  }
  if (incompleteRows.length) {
    failures.push(`${incompleteRows.length} catalog row(s) missing meaning/cause/remediation: ${incompleteRows.map((e) => e.row.code).join(', ')}`);
  }
  if (failures.length) {
    console.error(`Error code catalog coverage failed:\n  - ${failures.join('\n  - ')}\n`);
    console.error('Add a catalog entry (meaning, typical cause, caller remediation) to docs/error-codes.md,');
    console.error('or annotate the literal in scripts/check-error-code-catalog.js NON_ERROR_CODES with a reviewed reason.');
    process.exit(1);
  }
  console.log(`Error code catalog coverage OK: ${coverage.emittedCount} emitted codes, ${coverage.catalogCount} catalogued, 0 gaps.`);
}

if (require.main === module) {
  main();
}

module.exports = {
  NON_ERROR_CODES,
  extractLiteralCodes,
  extractTaxonomyCodes,
  extractStatusMapCodes,
  parseCatalogRows,
  catalogRowIsComplete,
  computeCoverage,
};
