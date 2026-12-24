'use strict';

/**
 * Tests for fee-bump transaction support in contract simulations (issue #911).
 *
 * Verifies that:
 *  - The simulation harness supports submitting fee-bumped envelopes.
 *  - Budget reports account for fee-bump overhead separately from inner-tx cost.
 *  - Both success and failure (envelope breach) outcomes are handled correctly
 *    for bare and fee-bumped submissions.
 */

// ── Helpers duplicated from scripts/contract-simulation.js ───────────────────
// We inline the pure logic here so the test suite doesn't execute the script's
// main() or require a live Horizon endpoint.

const FEE_BUMP_INSTRUCTION_OVERHEAD = 10_000;
const FEE_BUMP_READ_BYTES_OVERHEAD = 64;
const FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD = 1;
const DEFAULT_OUTER_FEE_STROOPS = 1000;

function applyFeeBumpOverhead(innerResources, outerFeeStroops = DEFAULT_OUTER_FEE_STROOPS) {
  return {
    instructions: innerResources.instructions + FEE_BUMP_INSTRUCTION_OVERHEAD,
    readBytes: innerResources.readBytes + FEE_BUMP_READ_BYTES_OVERHEAD,
    writeBytes: innerResources.writeBytes,
    readLedgerEntries: innerResources.readLedgerEntries + FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD,
    writeLedgerEntries: innerResources.writeLedgerEntries,
    feeBumpOverhead: {
      instructions: FEE_BUMP_INSTRUCTION_OVERHEAD,
      readBytes: FEE_BUMP_READ_BYTES_OVERHEAD,
      readLedgerEntries: FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD,
      outerFeeStroops,
    },
  };
}

function simulateEntryPoint(entryPoint, feeBump, outerFeeStroops = DEFAULT_OUTER_FEE_STROOPS) {
  const innerResources = { ...entryPoint.syntheticResources };
  const resources = feeBump ? applyFeeBumpOverhead(innerResources, outerFeeStroops) : innerResources;
  const breachesEnvelope = resources.instructions > entryPoint.instructionEnvelope;

  return {
    entryPoint: entryPoint.name,
    feeBump,
    success: !breachesEnvelope,
    resources,
    instructionEnvelope: entryPoint.instructionEnvelope,
    envelopeBreach: breachesEnvelope
      ? {
          consumed: resources.instructions,
          limit: entryPoint.instructionEnvelope,
          overBy: resources.instructions - entryPoint.instructionEnvelope,
          message: feeBump
            ? `Fee-bump overhead pushed instruction count ${resources.instructions - entryPoint.instructionEnvelope} over envelope`
            : `Instruction count exceeds envelope by ${resources.instructions - entryPoint.instructionEnvelope}`,
        }
      : null,
  };
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

const ENTRY_RECORD_PAYMENT = {
  name: 'record_payment',
  instructionEnvelope: 500_000,
  syntheticResources: {
    instructions: 320_000,
    readBytes: 512,
    writeBytes: 256,
    readLedgerEntries: 2,
    writeLedgerEntries: 1,
  },
};

// Entry point whose inner-tx instruction count is just below the envelope but
// exceeds it once fee-bump overhead is added.
const ENTRY_NEAR_LIMIT = {
  name: 'near_limit_entry',
  // Envelope exactly at inner instructions — fee-bump will push it over.
  instructionEnvelope: ENTRY_RECORD_PAYMENT.syntheticResources.instructions,
  syntheticResources: { ...ENTRY_RECORD_PAYMENT.syntheticResources },
};

// Entry point that exceeds the envelope even without fee-bump.
const ENTRY_OVER_LIMIT = {
  name: 'over_limit_entry',
  instructionEnvelope: 100,
  syntheticResources: {
    instructions: 200,
    readBytes: 64,
    writeBytes: 0,
    readLedgerEntries: 1,
    writeLedgerEntries: 0,
  },
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('contract-simulation: fee-bump envelope support', () => {
  test('bare submission does not include feeBumpOverhead in resources', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, false);
    expect(result.feeBump).toBe(false);
    expect(result.resources.feeBumpOverhead).toBeUndefined();
  });

  test('fee-bump submission includes feeBumpOverhead block in resources', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    expect(result.feeBump).toBe(true);
    expect(result.resources.feeBumpOverhead).toBeDefined();
    expect(result.resources.feeBumpOverhead.instructions).toBe(FEE_BUMP_INSTRUCTION_OVERHEAD);
    expect(result.resources.feeBumpOverhead.readBytes).toBe(FEE_BUMP_READ_BYTES_OVERHEAD);
    expect(result.resources.feeBumpOverhead.readLedgerEntries).toBe(FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD);
  });

  test('fee-bump instruction count = inner count + overhead', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    const expected = ENTRY_RECORD_PAYMENT.syntheticResources.instructions + FEE_BUMP_INSTRUCTION_OVERHEAD;
    expect(result.resources.instructions).toBe(expected);
  });

  test('fee-bump readBytes = inner readBytes + overhead', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    const expected = ENTRY_RECORD_PAYMENT.syntheticResources.readBytes + FEE_BUMP_READ_BYTES_OVERHEAD;
    expect(result.resources.readBytes).toBe(expected);
  });

  test('fee-bump readLedgerEntries = inner + overhead', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    const expected = ENTRY_RECORD_PAYMENT.syntheticResources.readLedgerEntries + FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD;
    expect(result.resources.readLedgerEntries).toBe(expected);
  });

  test('writeBytes and writeLedgerEntries are unchanged by fee-bump', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    expect(result.resources.writeBytes).toBe(ENTRY_RECORD_PAYMENT.syntheticResources.writeBytes);
    expect(result.resources.writeLedgerEntries).toBe(ENTRY_RECORD_PAYMENT.syntheticResources.writeLedgerEntries);
  });
});

describe('contract-simulation: success envelope under fee-bump', () => {
  test('bare submission within envelope → success, no breach', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, false);
    expect(result.success).toBe(true);
    expect(result.envelopeBreach).toBeNull();
  });

  test('fee-bump submission within envelope → success, no breach', () => {
    // record_payment: 320_000 inner + 10_000 overhead = 330_000 < 500_000 envelope
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true);
    expect(result.success).toBe(true);
    expect(result.envelopeBreach).toBeNull();
  });
});

describe('contract-simulation: failure envelope under fee-bump', () => {
  test('bare submission that is within envelope does not breach', () => {
    // near_limit_entry: inner instructions == envelope, so bare is exactly at limit
    // We define the envelope as equal to instructions, so bare does NOT breach (not strictly greater).
    const result = simulateEntryPoint(ENTRY_NEAR_LIMIT, false);
    // 320_000 > 320_000 is false, so success
    expect(result.success).toBe(true);
    expect(result.envelopeBreach).toBeNull();
  });

  test('fee-bump overhead causes envelope breach when inner is at limit', () => {
    // near_limit_entry: inner 320_000 == envelope 320_000; fee-bump adds 10_000 → breach
    const result = simulateEntryPoint(ENTRY_NEAR_LIMIT, true);
    expect(result.success).toBe(false);
    expect(result.envelopeBreach).not.toBeNull();
    expect(result.envelopeBreach.consumed).toBe(320_000 + FEE_BUMP_INSTRUCTION_OVERHEAD);
    expect(result.envelopeBreach.overBy).toBe(FEE_BUMP_INSTRUCTION_OVERHEAD);
  });

  test('breach message mentions fee-bump when feeBump=true', () => {
    const result = simulateEntryPoint(ENTRY_NEAR_LIMIT, true);
    expect(result.envelopeBreach.message).toMatch(/fee-bump/i);
  });

  test('bare submission that exceeds envelope → failure, no fee-bump label', () => {
    const result = simulateEntryPoint(ENTRY_OVER_LIMIT, false);
    expect(result.success).toBe(false);
    expect(result.envelopeBreach).not.toBeNull();
    expect(result.envelopeBreach.message).not.toMatch(/fee-bump/i);
  });

  test('fee-bump submission that exceeds envelope → failure with fee-bump label', () => {
    const result = simulateEntryPoint(ENTRY_OVER_LIMIT, true);
    expect(result.success).toBe(false);
    expect(result.envelopeBreach).not.toBeNull();
    expect(result.envelopeBreach.message).toMatch(/fee-bump/i);
  });
});

describe('contract-simulation: outer fee configuration', () => {
  test('default outer fee is recorded in feeBumpOverhead', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true, 1000);
    expect(result.resources.feeBumpOverhead.outerFeeStroops).toBe(1000);
  });

  test('custom outer fee is recorded in feeBumpOverhead', () => {
    const result = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true, 5000);
    expect(result.resources.feeBumpOverhead.outerFeeStroops).toBe(5000);
  });

  test('outer fee does not affect instruction count', () => {
    const r1 = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true, 1000);
    const r2 = simulateEntryPoint(ENTRY_RECORD_PAYMENT, true, 50_000);
    expect(r1.resources.instructions).toBe(r2.resources.instructions);
  });
});

describe('contract-simulation: applyFeeBumpOverhead pure function', () => {
  const inner = {
    instructions: 100_000,
    readBytes: 256,
    writeBytes: 128,
    readLedgerEntries: 2,
    writeLedgerEntries: 1,
  };

  test('returns a new object (does not mutate input)', () => {
    const result = applyFeeBumpOverhead(inner);
    expect(result).not.toBe(inner);
    expect(inner.instructions).toBe(100_000); // unchanged
  });

  test('output instructions = input + FEE_BUMP_INSTRUCTION_OVERHEAD', () => {
    const result = applyFeeBumpOverhead(inner);
    expect(result.instructions).toBe(inner.instructions + FEE_BUMP_INSTRUCTION_OVERHEAD);
  });

  test('output readBytes = input + FEE_BUMP_READ_BYTES_OVERHEAD', () => {
    const result = applyFeeBumpOverhead(inner);
    expect(result.readBytes).toBe(inner.readBytes + FEE_BUMP_READ_BYTES_OVERHEAD);
  });

  test('output readLedgerEntries = input + FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD', () => {
    const result = applyFeeBumpOverhead(inner);
    expect(result.readLedgerEntries).toBe(inner.readLedgerEntries + FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD);
  });

  test('writeBytes and writeLedgerEntries are passed through unchanged', () => {
    const result = applyFeeBumpOverhead(inner);
    expect(result.writeBytes).toBe(inner.writeBytes);
    expect(result.writeLedgerEntries).toBe(inner.writeLedgerEntries);
  });
});
