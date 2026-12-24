'use strict';

/**
 * Tests for issue #945 — error code catalog completeness with remediation
 * guidance.
 *
 * Enforces the catalog contract:
 *   1. Every emitted error code appears in docs/error-codes.md.
 *   2. Every catalog entry documents meaning, typical cause, and caller
 *      remediation.
 *   3. The emitted-code inventory is cross-referenced against the backend
 *      error constants (payment error taxonomy + the global status map) and
 *      the emitted literals, so a new code without a catalog entry fails here
 *      — and therefore fails `npm test` — before merge.
 *   4. The policy docs state the merge requirement and reference the coverage
 *      report location.
 */

// Set required env vars before config-backed modules load.
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/test';
process.env.SCHOOL_WALLET_ADDRESS =
  process.env.SCHOOL_WALLET_ADDRESS || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';

const fs = require('fs');
const path = require('path');

const { TAXONOMY } = require('../backend/src/errors/paymentErrorTaxonomy');
const { ERROR_STATUS_MAP } = require('../backend/src/middleware/errorHandler');

const {
  NON_ERROR_CODES,
  extractLiteralCodes,
  extractTaxonomyCodes,
  extractStatusMapCodes,
  parseCatalogRows,
  catalogRowIsComplete,
  computeCoverage,
} = require('../scripts/check-error-code-catalog');

const repoRoot = path.resolve(__dirname, '..');
const backendSrc = path.join(repoRoot, 'backend', 'src');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files = walk(full, files);
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

function read(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

describe('Issue #945 — error code catalog completeness', () => {
  const taxonomySource = read(path.join('backend', 'src', 'errors', 'paymentErrorTaxonomy.js'));
  const errorHandlerSource = read(path.join('backend', 'src', 'middleware', 'errorHandler.js'));
  const backendSources = walk(backendSrc).map((file) => fs.readFileSync(file, 'utf8'));

  const taxonomyCodes = extractTaxonomyCodes(taxonomySource);
  const statusMapCodes = extractStatusMapCodes(errorHandlerSource);
  const literalCodes = extractLiteralCodes(backendSources);
  const catalogRows = parseCatalogRows(read(path.join('docs', 'error-codes.md')));
  const coverage = computeCoverage({
    taxonomyCodes,
    statusMapCodes,
    literalCodes,
    catalogCodes: catalogRows.map((row) => row.code),
    nonErrorCodes: NON_ERROR_CODES.map((entry) => entry.code),
  });

  describe('emitted-code inventory', () => {
    it('derives taxonomy codes from the backend error constants module', () => {
      expect(taxonomyCodes.sort()).toEqual(Object.keys(TAXONOMY).sort());
      expect(taxonomyCodes).toContain('AMOUNT_TOO_LOW');
      expect(taxonomyCodes).toContain('TRANSIENT_FAILURE');
    });

    it('derives status-map codes from the global error handler', () => {
      expect(statusMapCodes.sort()).toEqual(Object.keys(ERROR_STATUS_MAP).sort());
      expect(statusMapCodes).toContain('SCHOOL_NOT_FOUND');
      expect(statusMapCodes).toContain('DUPLICATE_STUDENT');
    });

    it('collects emitted literals from code fields, errorResponse calls, and PaymentError codes', () => {
      const sources = [
        "res.status(400).json({ error: 'x', code: 'CSV_TOO_MANY_ROWS' });",
        "return res.status(409).json(errorResponse('Duplicate webhook', 'DUPLICATE_DELIVERY'));",
        "throw new PaymentError('INTENT_EXPIRED');",
        "const asset = 'USDC';",
      ];
      const codes = extractLiteralCodes(sources);
      expect(codes).toContain('CSV_TOO_MANY_ROWS');
      expect(codes).toContain('DUPLICATE_DELIVERY');
      expect(codes).toContain('INTENT_EXPIRED');
      expect(codes).not.toContain('USDC');
    });

    it('annotates every non-error literal exclusion with a reviewed reason', () => {
      expect(NON_ERROR_CODES.length).toBeGreaterThan(0);
      for (const entry of NON_ERROR_CODES) {
        expect(entry.code).toMatch(/^[A-Z][A-Z0-9_]+$/);
        expect(entry.reason.length).toBeGreaterThan(10);
      }
    });
  });

  describe('catalog coverage', () => {
    it('catalogues every emitted code', () => {
      expect(coverage.emittedCount).toBeGreaterThan(150);
      expect(coverage.missingFromCatalog).toEqual([]);
    });

    it('documents meaning, typical cause, and caller remediation for every catalog entry', () => {
      expect(catalogRows.length).toBeGreaterThanOrEqual(coverage.emittedCount);
      const incomplete = catalogRows
        .map((row) => ({ code: row.code, check: catalogRowIsComplete(row) }))
        .filter((entry) => !entry.check.ok);
      expect(incomplete).toEqual([]);
    });

    it('keeps representative remediation guidance for payment and webhook codes', () => {
      const byCode = new Map(catalogRows.map((row) => [row.code, row]));
      for (const code of ['AMOUNT_TOO_LOW', 'UNDERPAID', 'DUPLICATE_TX', 'QUEUE_UNAVAILABLE', 'WEBHOOK_ERROR', 'INVALID_SIGNATURE']) {
        const row = byCode.get(code);
        expect(row).toBeDefined();
        const remediation = row.cells[row.cells.length - 2];
        expect(remediation.trim().length).toBeGreaterThan(15);
      }
    });

    it('rejects a catalog row that lacks caller remediation', () => {
      const badRow = { code: 'X', cells: ['', '`X`', '400', 'meaning', 'cause', ''].map((c) => c) };
      badRow.cells = ['', '`X`', '400', 'meaning', 'cause', 'TBD', ''];
      expect(catalogRowIsComplete(badRow).ok).toBe(false);
      expect(catalogRowIsComplete(badRow).reason).toMatch(/remediation/);
    });

    it('flags an emitted code that is missing from the catalog', () => {
      const drifted = computeCoverage({
        taxonomyCodes,
        statusMapCodes,
        literalCodes: [...literalCodes, 'BRAND_NEW_CODE'],
        catalogCodes: catalogRows.map((row) => row.code),
        nonErrorCodes: NON_ERROR_CODES.map((entry) => entry.code),
      });
      expect(drifted.missingFromCatalog).toEqual(['BRAND_NEW_CODE']);
    });
  });

  describe('policy wiring', () => {
    it('states the merge requirement and report location in error-handling.md', () => {
      const policy = read(path.join('docs', 'error-handling.md'));
      expect(policy).toMatch(/Error Code Catalog Contract/);
      expect(policy).toMatch(/cannot merge without a catalog entry/);
      expect(policy).toContain('docs/reports/error-code-catalog-coverage.md');
      expect(policy).toContain('docs/error-codes.md');
    });

    it('keeps the taxonomy doc aligned with the full catalog', () => {
      const taxonomyDoc = read(path.join('docs', 'payment-error-taxonomy.md'));
      expect(taxonomyDoc).toMatch(/Complete Code Registry/);
      for (const code of coverage.catalogCodes) {
        expect(taxonomyDoc).toContain(`\`${code}\``);
      }
    });

    it('publishes the coverage report generated by the gate script', () => {
      const report = read(path.join('docs', 'reports', 'error-code-catalog-coverage.md'));
      expect(report).toContain('# Error Code Catalog Coverage Report');
      expect(report).toMatch(/0 gaps|Emitted codes missing from the catalog \(gate failures\) \| 0/);
    });
  });
});
