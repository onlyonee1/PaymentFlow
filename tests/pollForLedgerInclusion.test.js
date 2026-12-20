'use strict';

/**
 * Tests for ledger-inclusion polling behaviour (issue #910).
 *
 * Verifies that the settlement confirmation logic correctly derives
 * confirmation state from live ledger depth rather than hardcoded wait
 * constants, and that the pending state is used for insufficient depth.
 */

const {
  CONFIRMATION_STATES,
  computeTargetState,
  resolveNextState,
  deriveLegacyConfirmationStatus,
} = require('../backend/src/services/paymentConfirmationStateMachine');

beforeAll(() => {
  process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost/test';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long!!';
});

describe('pollForLedgerInclusion — confirmation derived from live ledger depth', () => {
  const TX_LEDGER = 1000;

  /**
   * Simulate what determineConfirmationState() does:
   * fetch latest ledger sequence, then run the state machine.
   */
  function simulatePoll({ latestLedger, currentState = CONFIRMATION_STATES.DETECTED, isSuspicious = false, confirmationThreshold = 2, finalizationThreshold = 10 }) {
    const target = computeTargetState({
      txLedger: TX_LEDGER,
      latestLedgerSequence: latestLedger,
      isSuspicious,
      confirmationThreshold,
      finalizationThreshold,
    });
    return resolveNextState(currentState, target);
  }

  test('poll before any ledger closes → detected (depth 0)', () => {
    const { state } = simulatePoll({ latestLedger: TX_LEDGER });
    expect(state).toBe(CONFIRMATION_STATES.DETECTED);
  });

  test('poll after 1 ledger closes (threshold=2) → pending', () => {
    const { state } = simulatePoll({ latestLedger: TX_LEDGER + 1, confirmationThreshold: 2, finalizationThreshold: 10 });
    expect(state).toBe(CONFIRMATION_STATES.PENDING);
  });

  test('poll at exact CONFIRMATION_THRESHOLD → confirmed', () => {
    const confirmationThreshold = 2;
    const { state } = simulatePoll({ latestLedger: TX_LEDGER + confirmationThreshold, confirmationThreshold, finalizationThreshold: 10 });
    expect(state).toBe(CONFIRMATION_STATES.CONFIRMED);
  });

  test('poll at exact FINALIZATION_THRESHOLD → finalized', () => {
    const confirmationThreshold = 2;
    const finalizationThreshold = 10;
    const { state } = simulatePoll({ latestLedger: TX_LEDGER + finalizationThreshold, confirmationThreshold, finalizationThreshold });
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
  });

  test('poll well past FINALIZATION_THRESHOLD → finalized', () => {
    const { state } = simulatePoll({ latestLedger: TX_LEDGER + 500, confirmationThreshold: 2, finalizationThreshold: 10 });
    expect(state).toBe(CONFIRMATION_STATES.FINALIZED);
  });

  test('pending does not regress when re-polled at same ledger depth', () => {
    const confirmationThreshold = 3;
    const finalizationThreshold = 15;
    // First poll: depth 1, state becomes pending
    const first = simulatePoll({ latestLedger: TX_LEDGER + 1, confirmationThreshold, finalizationThreshold });
    expect(first.state).toBe(CONFIRMATION_STATES.PENDING);

    // Re-poll with same depth (stale Horizon replica scenario)
    const second = simulatePoll({ latestLedger: TX_LEDGER + 1, currentState: first.state, confirmationThreshold, finalizationThreshold });
    expect(second.state).toBe(CONFIRMATION_STATES.PENDING);
    expect(second.changed).toBe(false);
  });

  test('confirmed does not regress to pending on stale ledger', () => {
    const confirmationThreshold = 2;
    const finalizationThreshold = 10;
    // Payment is already confirmed
    const second = simulatePoll({ latestLedger: TX_LEDGER + 1, currentState: CONFIRMATION_STATES.CONFIRMED, confirmationThreshold, finalizationThreshold });
    // Despite depth < confirmationThreshold, should stay confirmed
    expect(second.state).toBe(CONFIRMATION_STATES.CONFIRMED);
    expect(second.changed).toBe(false);
  });
});

describe('pollForLedgerInclusion — legacy confirmationStatus mapping', () => {
  test('detected maps to pending_confirmation', () => {
    expect(deriveLegacyConfirmationStatus(CONFIRMATION_STATES.DETECTED)).toBe('pending_confirmation');
  });

  test('pending maps to pending_confirmation', () => {
    expect(deriveLegacyConfirmationStatus(CONFIRMATION_STATES.PENDING)).toBe('pending_confirmation');
  });

  test('confirmed maps to confirmed', () => {
    expect(deriveLegacyConfirmationStatus(CONFIRMATION_STATES.CONFIRMED)).toBe('confirmed');
  });

  test('finalized maps to confirmed', () => {
    expect(deriveLegacyConfirmationStatus(CONFIRMATION_STATES.FINALIZED)).toBe('confirmed');
  });

  test('failed maps to failed', () => {
    expect(deriveLegacyConfirmationStatus(CONFIRMATION_STATES.FAILED)).toBe('failed');
  });
});

describe('pollForLedgerInclusion — missing ledger data', () => {
  test('null txLedger → detected (cannot compute depth)', () => {
    const state = computeTargetState({
      txLedger: null,
      latestLedgerSequence: 1000,
      isSuspicious: false,
      confirmationThreshold: 2,
      finalizationThreshold: 10,
    });
    expect(state).toBe(CONFIRMATION_STATES.DETECTED);
  });

  test('null latestLedgerSequence → detected (cannot compute depth)', () => {
    const state = computeTargetState({
      txLedger: 1000,
      latestLedgerSequence: null,
      isSuspicious: false,
      confirmationThreshold: 2,
      finalizationThreshold: 10,
    });
    expect(state).toBe(CONFIRMATION_STATES.DETECTED);
  });
});

describe('pollForLedgerInclusion — incremental polling sequence', () => {
  test('full lifecycle from detection to finalization across poll cycles', () => {
    const confirmationThreshold = 2;
    const finalizationThreshold = 10;
    const TX_LEDGER = 5000;

    const pollResults = [];
    let currentState = CONFIRMATION_STATES.DETECTED;

    for (let depth = 0; depth <= finalizationThreshold + 2; depth++) {
      const target = computeTargetState({
        txLedger: TX_LEDGER,
        latestLedgerSequence: TX_LEDGER + depth,
        isSuspicious: false,
        confirmationThreshold,
        finalizationThreshold,
      });
      const { state, changed } = resolveNextState(currentState, target);
      pollResults.push({ depth, state, changed });
      currentState = state;
    }

    // Depth 0 → detected
    expect(pollResults[0].state).toBe(CONFIRMATION_STATES.DETECTED);

    // Depth 1 → pending
    expect(pollResults[1].state).toBe(CONFIRMATION_STATES.PENDING);

    // Depth at confirmationThreshold → confirmed
    expect(pollResults[confirmationThreshold].state).toBe(CONFIRMATION_STATES.CONFIRMED);

    // Depth at finalizationThreshold → finalized
    expect(pollResults[finalizationThreshold].state).toBe(CONFIRMATION_STATES.FINALIZED);

    // After finalization, state stays finalized (terminal)
    expect(pollResults[finalizationThreshold + 1].state).toBe(CONFIRMATION_STATES.FINALIZED);
    expect(pollResults[finalizationThreshold + 1].changed).toBe(false);
  });
});
