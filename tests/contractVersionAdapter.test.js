'use strict';

/**
 * #915 — Contract version adapter: precision parity CI gate.
 *
 * This test acts as the CI gate between the contract simulation layer and the
 * backend arithmetic layer. It runs every entry in the precision corpus through
 * both sides and fails with a structured diff of operation traces if any entry
 * diverges.
 *
 * "Mismatches fail CI with a diff of operation traces" — acceptance criterion.
 */

const path = require('path');

const {
  toStroops,
  fromStroops,
  compareAmounts,
} = require('../backend/src/utils/stellarAmount');

const {
  toMoney,
  roundMoney,
  compareMoney,
  MONEY_DECIMALS,
} = require('../backend/src/utils/money');

const corpus = require('./fixtures/decimal-precision-corpus.json');

// ── Operation trace helpers ──────────────────────────────────────────────────

/**
 * Run a corpus entry through the contract (stellarAmount) layer and return a
 * structured trace of every operation.
 */
function traceContractSide(entry) {
  const { decimalString, stroops: expectedStroops } = entry;
  const computedStroops = toStroops(decimalString);
  const roundTrip = fromStroops(computedStroops);
  const expectedBigInt = BigInt(expectedStroops);

  return {
    side: 'contract',
    entryId: entry.id,
    input: decimalString,
    toStroops: computedStroops.toString(),
    fromStroops: roundTrip,
    expectedStroops: expectedStroops,
    stropsDeltaFromExpected: (computedStroops - expectedBigInt).toString(),
    roundTripMatchesInput: roundTrip === decimalString,
  };
}

/**
 * Run a corpus entry through the backend (money.js) layer and return a
 * structured trace.
 */
function traceBackendSide(entry) {
  const { decimalString } = entry;
  const moneyDecimal = roundMoney(decimalString);
  const moneyStr = moneyDecimal.toFixed(MONEY_DECIMALS);
  const moneyStroops = toStroops(moneyStr); // convert back via contract side for comparison

  return {
    side: 'backend',
    entryId: entry.id,
    input: decimalString,
    roundedDecimal: moneyStr,
    stroopsEquivalent: moneyStroops.toString(),
    roundTripMatchesInput: moneyStr === decimalString,
  };
}

// ── Parity gate ──────────────────────────────────────────────────────────────

describe('contractVersionAdapter — precision parity CI gate', () => {
  it('every corpus entry produces identical results on both sides', () => {
    const divergences = [];

    for (const entry of corpus) {
      const contractTrace = traceContractSide(entry);
      const backendTrace = traceBackendSide(entry);

      if (contractTrace.fromStroops !== backendTrace.roundedDecimal) {
        divergences.push({ entry, contractTrace, backendTrace });
      }
    }

    if (divergences.length === 0) {
      expect(divergences).toHaveLength(0);
      return;
    }

    // Build a human-readable diff of operation traces for the CI log.
    const diffLines = divergences.map(({ entry, contractTrace, backendTrace }) => {
      return (
        `\n  [${ entry.id }] ${ entry.category } — ${ entry.description }\n` +
        `    contract.fromStroops : "${ contractTrace.fromStroops }"\n` +
        `    backend.roundedDecimal: "${ backendTrace.roundedDecimal }"\n` +
        `    contract.stroops     : ${ contractTrace.toStroops }\n` +
        `    backend.stroops      : ${ backendTrace.stroopsEquivalent }\n` +
        `    delta (stroops)      : ${ BigInt(contractTrace.toStroops) - BigInt(backendTrace.stroopsEquivalent) }`
      );
    });

    throw new Error(
      `Precision parity CI FAIL: ${ divergences.length } corpus entry/entries diverge between contract and backend layers:\n` +
        diffLines.join('\n') +
        '\n\nFix: ensure both layers use the same rounding rule (half-up at 7 decimal places). ' +
        'See docs/decimalPrecisionAPI.md.'
    );
  });
});

// ── Operation traces are well-formed ────────────────────────────────────────

describe('operation traces — structural checks', () => {
  corpus.forEach((entry) => {
    describe(`[${entry.id}]`, () => {
      it('contract trace has all required fields', () => {
        const trace = traceContractSide(entry);
        expect(trace.side).toBe('contract');
        expect(typeof trace.toStroops).toBe('string');
        expect(typeof trace.fromStroops).toBe('string');
        expect(typeof trace.stropsDeltaFromExpected).toBe('string');
        expect(typeof trace.roundTripMatchesInput).toBe('boolean');
      });

      it('backend trace has all required fields', () => {
        const trace = traceBackendSide(entry);
        expect(trace.side).toBe('backend');
        expect(typeof trace.roundedDecimal).toBe('string');
        expect(typeof trace.stroopsEquivalent).toBe('string');
        expect(typeof trace.roundTripMatchesInput).toBe('boolean');
      });

      it('contract round-trip matches the corpus decimalString', () => {
        const trace = traceContractSide(entry);
        if (!trace.roundTripMatchesInput) {
          throw new Error(
            `Contract round-trip mismatch for "${entry.id}":\n` +
              `  Input:     "${entry.decimalString}"\n` +
              `  Got back:  "${trace.fromStroops}"\n` +
              `  Stroops delta from expected: ${trace.stropsDeltaFromExpected}`
          );
        }
        expect(trace.roundTripMatchesInput).toBe(true);
      });

      it('backend round-trip matches the corpus decimalString', () => {
        const trace = traceBackendSide(entry);
        if (!trace.roundTripMatchesInput) {
          throw new Error(
            `Backend round-trip mismatch for "${entry.id}":\n` +
              `  Input:     "${entry.decimalString}"\n` +
              `  Got back:  "${trace.roundedDecimal}"`
          );
        }
        expect(trace.roundTripMatchesInput).toBe(true);
      });
    });
  });
});

// ── compareAmounts vs compareMoney agreement ────────────────────────────────

describe('compareAmounts (contract) vs compareMoney (backend) — ordering agreement', () => {
  const pairs = [
    ['0.0000000', '0.0000001'],
    ['1.0000000', '1.0000000'],
    ['250.0000000', '250.0000001'],
    ['922337203685.4775807', '922337203685.4775806'],
  ];

  pairs.forEach(([a, b]) => {
    it(`both sides agree on ordering of "${a}" vs "${b}"`, () => {
      const contractCmp = compareAmounts(a, b);
      const backendCmp = compareMoney(a, b);
      if (contractCmp !== backendCmp) {
        throw new Error(
          `Ordering divergence for ("${a}", "${b}"):\n` +
            `  contract compareAmounts: ${contractCmp}\n` +
            `  backend  compareMoney:   ${backendCmp}`
        );
      }
      expect(contractCmp).toBe(backendCmp);
    });
  });
});
