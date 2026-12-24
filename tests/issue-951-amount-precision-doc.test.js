'use strict';

/**
 * Issue #951 — precision rules for multi-currency amounts.
 *
 * Storage units, API serialization, display rounding and rejection codes for
 * amounts are defined once, in docs/amount-precision.md. Every other document
 * that used to restate fragments of those rules now links to it instead.
 *
 * This test guards both halves of that contract:
 *   1. the authoritative document keeps the required sections (storage units,
 *      serialization, display rounding, boundaries, end-to-end walkthrough,
 *      edge cases) and the concrete values the implementation is pinned to;
 *   2. the documents that previously restated precision fragments now contain
 *      the link and no longer carry their own copies of those fragments.
 *
 * It also cross-checks the constants the document cites against the code, so a
 * change to the stroop scale without a doc update fails CI.
 */

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const docsDir = path.join(repoRoot, 'docs');
const authoritativePath = path.join(docsDir, 'amount-precision.md');

function readDoc(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

const REQUIRED_SECTIONS = [
  '# Amount Precision and Rounding Reference',
  '## 1. Units and layers',
  '## 2. Storage units and precision per asset type',
  '## 3. API serialization',
  '## 4. Display rounding',
  '## 5. Rounding boundaries and rejection codes',
  '## 6. End-to-end amount walkthrough',
  '## 7. Edge cases',
  '## 8. Enforcement map',
];

const REQUIRED_TOKENS = [
  // Unit scale and asset precision.
  '10,000,000',
  '7 decimal places',
  'CURRENCY_DECIMALS',
  'CURRENCY_RULES',
  'amountStroops',
  'toStroops',
  'fromStroops',
  // Serialization and rounding rules.
  'ROUND_HALF_UP',
  'MAX_DISPLAY_DECIMALS',
  'ISO 4217',
  // Rejection codes across layers.
  'AMOUNT_TOO_PRECISE',
  'DECIMAL_PRECISION_EXCEEDED',
  'AMOUNT_UNDERFLOW',
  'AMOUNT_OVERFLOW',
  'TOO_PRECISE',
  'BELOW_MIN_STROOP',
  // Edge cases.
  '9223372036854775807',
  '922337203685.4775807',
  '0.0000001',
  '0.00000005',
  // End-to-end walkthrough value (250.5 XLM).
  '2505000000',
  '250.5',
];

const LINKING_DOCS = [
  'docs/multi-currency-support.md',
  'docs/contract-asset-validation.md',
  'docs/contract-events.md',
  'docs/on-chain-payment-settlement.md',
  'docs/architecture.md',
  'docs/architecture/stellar-integration.md',
  'docs/runbooks/asset-whitelist-upgrade.md',
  'docs/on-chain-settlement.md',
];

// Fragments each linking document must NOT restate — they belong in the
// authoritative document only.
const RETIRED_FRAGMENTS = {
  'docs/multi-currency-support.md': ['1 XLM = 10,000,000 stroops'],
  'docs/contract-asset-validation.md': ['1 XLM = 10,000,000 stroops', '922337,203,685.4775807', '922337203685.4775807'],
  'docs/contract-events.md': ['decimalToStroops(decimal) = decimal * 10_000_000', '1 XLM = 10,000,000'],
  'docs/runbooks/asset-whitelist-upgrade.md': ['0.0000001 XLM (1 stroop)', 'AMOUNT_EXCEEDS_PRECISION'],
};

describe('#951 — authoritative amount precision document', () => {
  test('docs/amount-precision.md exists', () => {
    expect(fs.existsSync(authoritativePath)).toBe(true);
  });

  test('contains every required section heading', () => {
    const doc = readDoc('docs/amount-precision.md');
    for (const section of REQUIRED_SECTIONS) {
      expect(doc).toContain(section);
    }
  });

  test('contains the concrete rules and values integrators need', () => {
    const doc = readDoc('docs/amount-precision.md');
    for (const token of REQUIRED_TOKENS) {
      expect(doc).toContain(token);
    }
  });

  test('cites the tests that enforce each precision layer', () => {
    const doc = readDoc('docs/amount-precision.md');
    for (const testFile of [
      'tests/stellarAmountStroops.test.js',
      'tests/issue-1123-amount-precision-parity.test.js',
      'tests/decimalPrecisionAPI.test.js',
      'tests/issue-306-asset-type-decimal-precision.test.js',
    ]) {
      expect(doc).toContain(testFile);
    }
  });

  test('keeps its unit scale in step with the canonical stroop utility', () => {
    const stellarAmountSource = readDoc('backend/src/utils/stellarAmount.js');
    expect(stellarAmountSource).toContain('const DECIMALS = 7;');
    expect(stellarAmountSource).toContain('STROOPS_PER_UNIT = 10000000n');

    const doc = readDoc('docs/amount-precision.md');
    expect(doc).toContain('10,000,000 stroops');
    expect(doc).toContain('7 decimal places');
  });

  test('keeps its asset decimal rule in step with the API validator', () => {
    const precisionSource = readDoc('backend/src/utils/decimalPrecision.js');
    expect(precisionSource).toContain("XLM:  { maxDecimalPlaces: 7");
    expect(precisionSource).toContain("USDC: { maxDecimalPlaces: 7");

    const doc = readDoc('docs/amount-precision.md');
    expect(doc).toContain('CURRENCY_RULES');
  });
});

describe('#951 — related docs link instead of restating', () => {
  test.each(LINKING_DOCS)('%s links to the authoritative document', (relativePath) => {
    const doc = readDoc(relativePath);
    expect(doc).toContain('amount-precision.md');
  });

  test.each(Object.entries(RETIRED_FRAGMENTS))(
    '%s no longer restates precision fragments',
    (relativePath, fragments) => {
      const doc = readDoc(relativePath);
      for (const fragment of fragments) {
        expect(doc).not.toContain(fragment);
      }
    }
  );
});
