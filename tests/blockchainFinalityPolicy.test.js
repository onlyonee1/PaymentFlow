'use strict';

/**
 * Tests for the Stellar finality policy (issue #910).
 *
 * Verifies that confirmation depth and timeout thresholds are derived from
 * policy configuration (CONFIRMATION_THRESHOLD / FINALIZATION_THRESHOLD) and
 * that insufficient finality marks a settlement as `pending`, not `failed`.
 */

const {
  CONFIRMATION_STATES,
  computeTargetState,
  resolveNextState,
  deriveLegacyConfirmationStatus,
} = require('../backend/src/services/paymentConfirmationStateMachine');

// Read the thresholds from config — same path the production code uses.
// Tests therefore fail fast if the config changes in a breaking way.
let CONFIRMATION_THRESHOLD;
let FINALIZATION_THRESHOLD;

beforeAll(() => {
  // Minimal env to satisfy config loader
  process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost/test';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long!!';

  const config = require('../backend/src/config');
  CONFIRMATION_THRESHOLD = config.CONFIRMATION_THRESHOLD;
  FINALIZATION_THRESHOLD = config.FINALIZATION_THRESHOLD;
});

describe('Finality policy — threshold values come from config', () => {
  test('CONFIRMATION_THRESHOLD is a positive integer', () => {
    expect(Number.isInteger(CONFIRMATION_THRESHOLD)).toBe(true);
    expect(CONFIRMATION_THRESHOLD).toBeGreaterThan(0);
  });

  test('FINALIZATION_THRESHOLD is >= CONFIRMATION_THRESHOLD', () => {
    expect(FINALIZATION_THRESHOLD).toBeGreaterThanOrEqual(CONFIRMATION_THRESHOLD);
  });

  test('computeTargetState uses the config threshold to reach confirmed', () => {
    const state = computeTargetState({
      txLedger: 100,
      latestLedgerSequence: 100 + CONFIRMATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.CONFIRMED);
  });

  test('computeTargetState uses the config threshold to reach finalized', () => {
    const state = computeTargetState({
      txLedger: 100,
      latestLedgerSequence: 100 + FINALIZATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
  });
});

describe('Finality policy — insufficient depth is pending, not failed', () => {
  test('depth 0 → detected', () => {
    const state = computeTargetState({
      txLedger: 200,
      latestLedgerSequence: 200,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.DETECTED);
    expect(state).not.toBe(CONFIRMATION_STATES.FAILED);
  });

  test('depth 1 (below threshold) → pending', () => {
    // Only meaningful when CONFIRMATION_THRESHOLD > 1
    if (CONFIRMATION_THRESHOLD <= 1) return;

    const state = computeTargetState({
      txLedger: 200,
      latestLedgerSequence: 201,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.PENDING);
    expect(state).not.toBe(CONFIRMATION_STATES.FAILED);
  });

  test('depth one below CONFIRMATION_THRESHOLD → pending', () => {
    if (CONFIRMATION_THRESHOLD <= 1) return;

    const state = computeTargetState({
      txLedger: 300,
      latestLedgerSequence: 300 + CONFIRMATION_THRESHOLD - 1,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.PENDING);
    expect(state).not.toBe(CONFIRMATION_STATES.FAILED);
  });

  test('pending legacy confirmationStatus maps to pending_confirmation', () => {
    const legacyStatus = deriveLegacyConfirmationStatus(CONFIRMATION_STATES.PENDING);
    expect(legacyStatus).toBe('pending_confirmation');
  });

  test('detected legacy confirmationStatus maps to pending_confirmation', () => {
    const legacyStatus = deriveLegacyConfirmationStatus(CONFIRMATION_STATES.DETECTED);
    expect(legacyStatus).toBe('pending_confirmation');
  });
});

describe('Finality policy — suspicious flag forces failed immediately', () => {
  test('suspicious payment → failed regardless of depth', () => {
    const state = computeTargetState({
      txLedger: 100,
      latestLedgerSequence: 100 + FINALIZATION_THRESHOLD + 100,
      isSuspicious: true,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.FAILED);
  });

  test('suspicious flag at depth 0 → failed, not detected', () => {
    const state = computeTargetState({
      txLedger: 500,
      latestLedgerSequence: 500,
      isSuspicious: true,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(state).toBe(CONFIRMATION_STATES.FAILED);
  });
});

describe('Finality policy — confirmation boundary transitions', () => {
  test('state advances from detected to pending at depth 1', () => {
    if (CONFIRMATION_THRESHOLD <= 1) return;

    const target = computeTargetState({
      txLedger: 400,
      latestLedgerSequence: 401,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    const { state, changed } = resolveNextState(CONFIRMATION_STATES.DETECTED, target);
    expect(state).toBe(CONFIRMATION_STATES.PENDING);
    expect(changed).toBe(true);
  });

  test('state advances from pending to confirmed at CONFIRMATION_THRESHOLD', () => {
    const target = computeTargetState({
      txLedger: 400,
      latestLedgerSequence: 400 + CONFIRMATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    const { state, changed } = resolveNextState(CONFIRMATION_STATES.PENDING, target);
    expect(state).toBe(CONFIRMATION_STATES.CONFIRMED);
    expect(changed).toBe(true);
  });

  test('state advances from confirmed to finalized at FINALIZATION_THRESHOLD', () => {
    const target = computeTargetState({
      txLedger: 400,
      latestLedgerSequence: 400 + FINALIZATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    const { state, changed } = resolveNextState(CONFIRMATION_STATES.CONFIRMED, target);
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
    expect(changed).toBe(true);
  });

  test('re-polling same ledger does not regress state (idempotent)', () => {
    const target = computeTargetState({
      txLedger: 400,
      latestLedgerSequence: 400 + CONFIRMATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    // First evaluation
    const first = resolveNextState(CONFIRMATION_STATES.DETECTED, target);
    expect(first.state).toBe(CONFIRMATION_STATES.CONFIRMED);

    // Re-evaluate with the same target — must not regress
    const second = resolveNextState(first.state, target);
    expect(second.state).toBe(CONFIRMATION_STATES.CONFIRMED);
    expect(second.changed).toBe(false);
  });

  test('finalized is terminal — no further transitions', () => {
    const target = computeTargetState({
      txLedger: 400,
      latestLedgerSequence: 400 + FINALIZATION_THRESHOLD + 50,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    const { state, changed } = resolveNextState(CONFIRMATION_STATES.FINALIZED, target);
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
    expect(changed).toBe(false);
  });

  test('failed is terminal — no further transitions', () => {
    const { state, changed } = resolveNextState(
      CONFIRMATION_STATES.FAILED,
      CONFIRMATION_STATES.CONFIRMED,
    );
    expect(state).toBe(CONFIRMATION_STATES.FAILED);
    expect(changed).toBe(false);
  });

  test('fast-forward: detected → finalized when first observed deep in ledger', () => {
    const target = computeTargetState({
      txLedger: 100,
      latestLedgerSequence: 100 + FINALIZATION_THRESHOLD + 10,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: FINALIZATION_THRESHOLD,
    });
    expect(target).toBe(CONFIRMATION_STATES.FINALIZED);

    const { state, changed } = resolveNextState(CONFIRMATION_STATES.DETECTED, target);
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
    expect(changed).toBe(true);
  });
});

describe('Finality policy — policy changes require only config, not code', () => {
  test('doubling CONFIRMATION_THRESHOLD keeps payment pending at original threshold', () => {
    const doubledThreshold = CONFIRMATION_THRESHOLD * 2;

    // With the doubled threshold, depth == original CONFIRMATION_THRESHOLD is now pending
    const state = computeTargetState({
      txLedger: 1000,
      latestLedgerSequence: 1000 + CONFIRMATION_THRESHOLD,
      isSuspicious: false,
      confirmationThreshold: doubledThreshold,
      finalizationThreshold: doubledThreshold * 5,
    });
    // depth < doubledThreshold, so still pending
    expect([CONFIRMATION_STATES.DETECTED, CONFIRMATION_STATES.PENDING]).toContain(state);
    expect(state).not.toBe(CONFIRMATION_STATES.CONFIRMED);
  });

  test('reducing FINALIZATION_THRESHOLD finalizes sooner', () => {
    const reducedFinalization = CONFIRMATION_THRESHOLD + 1;

    const state = computeTargetState({
      txLedger: 1000,
      latestLedgerSequence: 1000 + reducedFinalization,
      isSuspicious: false,
      confirmationThreshold: CONFIRMATION_THRESHOLD,
      finalizationThreshold: reducedFinalization,
    });
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
  });
});
