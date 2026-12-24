'use strict';

/**
 * #915 — Decimal precision parity between contract and backend arithmetic.
 *
 * Runs the shared precision corpus (tests/fixtures/decimal-precision-corpus.json)
 * against both sides:
 *
 *   Contract side  — stellarAmount.js  (toStroops / fromStroops)
 *   Backend side   — money.js          (toMoney / roundMoney / classifyFeePayment)
 *
 * Any divergence between the two sides fails the test with a diff of the
 * operation traces showing which corpus entry diverged and by how many stroops.
 *
 * Boundary values covered: max stroops (INT64_MAX), sub-unit remainders,
 * classic IEEE-754 float traps, and multi-fee allocation remainders.
 */

const path = require('path');

const {
  toStroops,
  fromStroops,
  compareAmounts,
  amountsEqual,
  STROOPS_PER_UNIT,
} = require('../backend/src/utils/stellarAmount');

const {
  toMoney,
  roundMoney,
  moneyEquals,
  compareMoney,
  classifyFeePayment,
  MONEY_DECIMALS,
} = require('../backend/src/utils/money');

const corpus = require('./fixtures/decimal-precision-corpus.json');

// ── Corpus integrity ─────────────────────────────────────────────────────────

describe('decimal-precision-corpus.json — corpus integrity', () => {
  it('is a non-empty array', () => {
    expect(Array.isArray(corpus)).toBe(true);
    expect(corpus.length).toBeGreaterThan(0);
  });

  it('every entry has id, category, decimalString, stroops, and description', () => {
    corpus.forEach((entry, i) => {
      expect(typeof entry.id).toBe('string');
      expect(entry.id.length).toBeGreaterThan(0);
      expect(['boundary', 'sub-unit', 'float-trap', 'allocation']).toContain(entry.category);
      expect(typeof entry.decimalString).toBe('string');
      expect(typeof entry.stroops).toBe('string');
      expect(typeof entry.description).toBe('string');
    });
  });

  it('all ids are unique', () => {
    const ids = corpus.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers all required categories', () => {
    const categories = new Set(corpus.map((e) => e.category));
    expect(categories.has('boundary')).toBe(true);
    expect(categories.has('sub-unit')).toBe(true);
    expect(categories.has('float-trap')).toBe(true);
    expect(categories.has('allocation')).toBe(true);
  });
});

// ── Contract side — stellarAmount.js ────────────────────────────────────────

describe('contract side (stellarAmount) — corpus round-trips', () => {
  corpus.forEach(({ id, decimalString, stroops, description }) => {
    it(`[${id}] toStroops("${decimalString}") === ${stroops}n — ${description}`, () => {
      const expected = BigInt(stroops);
      const actual = toStroops(decimalString);
      if (actual !== expected) {
        throw new Error(
          `Corpus entry "${id}" failed on contract side.\n` +
            `  Input:    "${decimalString}"\n` +
            `  Expected: ${expected} stroops\n` +
            `  Got:      ${actual} stroops\n` +
            `  Delta:    ${actual - expected} stroops`
        );
      }
      expect(actual).toBe(expected);
    });
  });
});

describe('contract side (stellarAmount) — fromStroops round-trips', () => {
  corpus.forEach(({ id, decimalString, stroops, description }) => {
    it(`[${id}] fromStroops(${stroops}n) === "${decimalString}" — ${description}`, () => {
      const result = fromStroops(BigInt(stroops));
      if (result !== decimalString) {
        throw new Error(
          `Corpus entry "${id}" failed round-trip on contract side.\n` +
            `  Stroops:  ${stroops}\n` +
            `  Expected: "${decimalString}"\n` +
            `  Got:      "${result}"`
        );
      }
      expect(result).toBe(decimalString);
    });
  });
});

// ── Backend side — money.js ──────────────────────────────────────────────────

describe('backend side (money.js) — corpus round-trips', () => {
  corpus.forEach(({ id, decimalString, stroops, description }) => {
    it(`[${id}] toMoney("${decimalString}") round-trips at 7dp — ${description}`, () => {
      const money = roundMoney(decimalString);
      const moneyStr = money.toFixed(MONEY_DECIMALS);

      // The backend Decimal representation must match the corpus decimalString exactly.
      if (moneyStr !== decimalString) {
        throw new Error(
          `Corpus entry "${id}" failed on backend side.\n` +
            `  Input:    "${decimalString}"\n` +
            `  Expected: "${decimalString}"\n` +
            `  Got:      "${moneyStr}"`
        );
      }
      expect(moneyStr).toBe(decimalString);
    });
  });
});

// ── Parity: contract vs backend must agree ───────────────────────────────────

describe('precision parity — contract and backend agree on every corpus entry', () => {
  const divergences = [];

  afterAll(() => {
    if (divergences.length > 0) {
      const report = divergences
        .map(
          (d) =>
            `\n  [${d.id}] category=${d.category}\n` +
            `    contract: ${d.contractResult}\n` +
            `    backend:  ${d.backendResult}\n` +
            `    delta:    ${d.delta} stroops\n` +
            `    description: ${d.description}`
        )
        .join('');
      throw new Error(
        `${divergences.length} corpus entry/entries show precision divergence between contract and backend:${report}`
      );
    }
  });

  corpus.forEach(({ id, category, decimalString, stroops, description }) => {
    it(`[${id}] contract and backend agree on "${decimalString}"`, () => {
      // Contract side: convert to stroops, back to decimal string.
      const contractStroops = toStroops(decimalString);
      const contractDecimal = fromStroops(contractStroops);

      // Backend side: parse through Decimal, round to 7dp, convert to string.
      const backendDecimal = roundMoney(decimalString).toFixed(MONEY_DECIMALS);

      if (contractDecimal !== backendDecimal) {
        const delta = contractStroops - toStroops(backendDecimal);
        divergences.push({
          id,
          category,
          description,
          contractResult: contractDecimal,
          backendResult: backendDecimal,
          delta: delta.toString(),
        });
        throw new Error(
          `Precision divergence on corpus entry "${id}":\n` +
            `  contract produced: "${contractDecimal}"\n` +
            `  backend produced:  "${backendDecimal}"\n` +
            `  delta: ${delta} stroops`
        );
      }

      expect(contractDecimal).toBe(backendDecimal);
    });
  });
});

// ── Boundary values ──────────────────────────────────────────────────────────

describe('boundary values — explicit spot checks', () => {
  test('zero is not positive on either side', () => {
    expect(toStroops('0.0000000')).toBe(0n);
    expect(toMoney('0.0000000').isZero()).toBe(true);
  });

  test('one stroop is the minimum non-zero amount', () => {
    expect(toStroops('0.0000001')).toBe(1n);
    expect(roundMoney('0.0000001').toFixed(7)).toBe('0.0000001');
  });

  test('max stroops is exactly INT64_MAX', () => {
    const INT64_MAX = 9223372036854775807n;
    expect(toStroops('922337203685.4775807')).toBe(INT64_MAX);
    // JS float cannot represent this exactly — BigInt is required.
    expect(Number('922337203685.4775807').toFixed(7)).not.toBe('922337203685.4775807');
    expect(fromStroops(INT64_MAX)).toBe('922337203685.4775807');
  });

  test('sub-unit remainder: 0.00000004 rounds down to 0', () => {
    expect(toStroops('0.00000004')).toBe(0n);
  });

  test('sub-unit remainder: 0.00000005 rounds up to 1 stroop (half-up)', () => {
    expect(toStroops('0.00000005')).toBe(1n);
  });
});

// ── Float-trap boundary values ───────────────────────────────────────────────

describe('float-trap values — IEEE-754 cases that must be exact in both layers', () => {
  test('0.1 + 0.2 equals 0.3 in both layers', () => {
    // Demonstrates that the float value 0.1 + 0.2 = 0.30000000000000004
    // is correctly resolved to exactly 3,000,000 stroops.
    expect(amountsEqual(0.1 + 0.2, '0.3')).toBe(true);
    expect(compareAmounts(0.1 + 0.2, 0.3)).toBe(0);
    expect(moneyEquals(0.1 + 0.2, 0.3)).toBe(true);
  });

  test('a payment exactly equal to its fee is never mis-classified', () => {
    const fee = '250.0000000';
    const payment = '250.0000000';

    // Contract side.
    expect(compareAmounts(payment, fee)).toBe(0);
    expect(amountsEqual(payment, fee)).toBe(true);

    // Backend side.
    const { status } = classifyFeePayment(payment, fee);
    expect(status).toBe('valid');
  });

  test('one stroop short is classified as partial', () => {
    const feeStroops = 2500000000n; // 250.0000000
    const paidStroops = feeStroops - 1n;
    const paid = fromStroops(paidStroops);
    const fee = fromStroops(feeStroops);

    expect(compareAmounts(paid, fee)).toBe(-1);
    const { status } = classifyFeePayment(paid, fee);
    expect(status).toBe('partial');
  });

  test('one stroop over is classified as overpaid', () => {
    const feeStroops = 2500000000n;
    const paidStroops = feeStroops + 1n;
    const paid = fromStroops(paidStroops);
    const fee = fromStroops(feeStroops);

    expect(compareAmounts(paid, fee)).toBe(1);
    const { status } = classifyFeePayment(paid, fee);
    expect(status).toBe('overpaid');
  });
});

// ── Allocation remainder ─────────────────────────────────────────────────────

describe('allocation remainder — multi-fee splits produce no phantom remainder', () => {
  test('three one-third allocations of 100 XLM leave exactly 1 stroop remainder', () => {
    const totalStroops = toStroops('100.0000000');
    const thirdStroops = toStroops('33.3333333');

    const sumOfThirds = thirdStroops * 3n;
    const remainder = totalStroops - sumOfThirds;

    // 33.3333333 × 3 = 99.9999999 — remainder is exactly 1 stroop.
    expect(remainder).toBe(1n);
  });

  test('allocating the 1-stroop remainder to one bucket restores the total', () => {
    const totalStroops = toStroops('100.0000000');
    const thirdStroops = toStroops('33.3333333');
    const sumOfThirds = thirdStroops * 3n;
    const remainder = totalStroops - sumOfThirds;

    // Assign the remainder to the first bucket.
    const bucket0 = thirdStroops + remainder;
    const bucket1 = thirdStroops;
    const bucket2 = thirdStroops;

    expect(bucket0 + bucket1 + bucket2).toBe(totalStroops);
  });
});
