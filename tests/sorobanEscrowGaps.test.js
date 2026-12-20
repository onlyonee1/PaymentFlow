'use strict';

/**
 * Contract-level tests for backend/src/services/escrowService.js
 * Issue #908 — Close Soroban escrow requirement gaps
 *
 * Each describe block maps to one or more requirement IDs from
 * docs/soroban-escrow-requirements.md, providing the traceability
 * called for in the acceptance criteria.
 *
 * Acceptance criteria verified:
 *   ✓ Traceability: every requirement ID is referenced in a test.
 *   ✓ Timeout and refund paths implemented and tested.
 *   ✓ Each implemented requirement has a contract-level test.
 */

const {
  STATE_OPEN,
  STATE_CONFIRMED,
  STATE_EXPIRED,
  STATE_REFUNDED,
  STATE_DISPUTED,
  STATE_CANCELLED,
  DEFAULT_TIMEOUT_MS,
  RECLAIM_WINDOW_MS,
  escrowEvents,
  createEscrow,
  confirm,
  expireEscrow,
  claimRefund,
  dispute,
  resolveDispute,
  cancel,
  getEscrow,
  sweepExpired,
  _resetForTesting,
} = require('../backend/src/services/escrowService');

// ── Helpers ───────────────────────────────────────────────────────────────────

let _seq = 0;
function nextId() {
  return `ESC-TEST-${++_seq}`;
}

function makeEscrow(overrides = {}) {
  const id = nextId();
  return createEscrow({
    escrowId:  id,
    schoolId:  'SCH-001',
    studentId: 'STU-001',
    payerId:   'payer-1',
    amount:    '100.0000000',
    asset:     'XLM',
    ...overrides,
    escrowId: overrides.escrowId || id,
  });
}

beforeEach(() => {
  _resetForTesting();
});

// ── ESC-S1 — ESC-S6: State constants ─────────────────────────────────────────

describe('state constants (ESC-S1 – ESC-S6)', () => {
  it('exports all six state values', () => {
    expect(STATE_OPEN).toBe('OPEN');
    expect(STATE_CONFIRMED).toBe('CONFIRMED');
    expect(STATE_EXPIRED).toBe('EXPIRED');
    expect(STATE_REFUNDED).toBe('REFUNDED');
    expect(STATE_DISPUTED).toBe('DISPUTED');
    expect(STATE_CANCELLED).toBe('CANCELLED');
  });
});

// ── ESC-T1 & ESC-T2: Confirmation timeout ────────────────────────────────────

describe('confirmation timeout (ESC-T1, ESC-T2)', () => {
  it('ESC-T1: new escrow has an expiresAt 72h from creation by default', () => {
    const now = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now });
    const expected = new Date(now.getTime() + DEFAULT_TIMEOUT_MS).toISOString();
    expect(escrow.expiresAt).toBe(expected);
  });

  it('ESC-T2: timeout is configurable per escrow', () => {
    const now = new Date('2026-07-28T10:00:00.000Z');
    const customTimeout = 2 * 60 * 60 * 1000; // 2 hours
    const escrow = makeEscrow({ timeoutMs: customTimeout, now });
    const expected = new Date(now.getTime() + customTimeout).toISOString();
    expect(escrow.expiresAt).toBe(expected);
  });

  it('ESC-T1: expireEscrow() transitions OPEN → EXPIRED after timeout', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    const updated = expireEscrow(escrow.escrowId, afterTimeout);
    expect(updated.state).toBe(STATE_EXPIRED);
  });

  it('ESC-T1: expireEscrow() throws TIMEOUT_NOT_ELAPSED before timeout', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const tooSoon = new Date(created.getTime() + 1000);
    expect(() => expireEscrow(escrow.escrowId, tooSoon)).toThrow('TIMEOUT_NOT_ELAPSED');
    expect(getEscrow(escrow.escrowId).state).toBe(STATE_OPEN); // still OPEN
  });
});

// ── ESC-T3: Stale expired flag ────────────────────────────────────────────────

describe('stale expired escrow flag (ESC-T3)', () => {
  it('ESC-T3: sweepExpired() flags EXPIRED escrows past the reclaim window', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);

    const staleEvents = [];
    escrowEvents.on('escrow.stale', (e) => staleEvents.push(e));

    const afterReclaim = new Date(afterTimeout.getTime() + RECLAIM_WINDOW_MS + 1000);
    const { flagged } = sweepExpired(afterReclaim);

    expect(flagged).toContain(escrow.escrowId);
    expect(staleEvents).toHaveLength(1);
    expect(staleEvents[0].escrowId).toBe(escrow.escrowId);
  });

  it('ESC-T3: does not flag EXPIRED escrow within the reclaim window', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);

    const staleEvents = [];
    escrowEvents.on('escrow.stale', (e) => staleEvents.push(e));

    const withinWindow = new Date(afterTimeout.getTime() + 1000);
    const { flagged } = sweepExpired(withinWindow);

    expect(flagged).not.toContain(escrow.escrowId);
    expect(staleEvents).toHaveLength(0);
  });
});

// ── ESC-T4: No dispute after expiry ──────────────────────────────────────────

describe('dispute rejected after expiry (ESC-T4)', () => {
  it('ESC-T4: dispute() throws DISPUTE_AFTER_EXPIRY on an EXPIRED escrow', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);

    expect(() => dispute(escrow.escrowId, 'payer-1', 'wrong amount'))
      .toThrow('DISPUTE_AFTER_EXPIRY');
  });
});

// ── ESC-C1: School confirm ────────────────────────────────────────────────────

describe('school confirms escrow (ESC-C1)', () => {
  it('ESC-C1: confirm() transitions OPEN → CONFIRMED', () => {
    const escrow = makeEscrow();
    const updated = confirm(escrow.escrowId, 'school-key-1');
    expect(updated.state).toBe(STATE_CONFIRMED);
  });

  it('ESC-C1: confirm() rejects a non-OPEN escrow', () => {
    const escrow = makeEscrow();
    cancel(escrow.escrowId, 'payer-1');
    expect(() => confirm(escrow.escrowId, 'school-key-1')).toThrow('INVALID_STATE');
  });
});

// ── ESC-C2: Payer claim refund ────────────────────────────────────────────────

describe('payer claims refund (ESC-C2)', () => {
  it('ESC-C2: claimRefund() transitions EXPIRED → REFUNDED', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);

    const updated = claimRefund(escrow.escrowId, 'payer-1');
    expect(updated.state).toBe(STATE_REFUNDED);
  });

  it('ESC-C2 / ESC-I3: claimRefund() on a non-EXPIRED escrow throws INVALID_STATE', () => {
    const escrow = makeEscrow();
    expect(() => claimRefund(escrow.escrowId, 'payer-1')).toThrow('INVALID_STATE');
  });
});

// ── ESC-C3: Dispute ───────────────────────────────────────────────────────────

describe('raise dispute (ESC-C3)', () => {
  it('ESC-C3: dispute() transitions OPEN → DISPUTED', () => {
    const escrow = makeEscrow();
    const updated = dispute(escrow.escrowId, 'payer-1', 'amount mismatch');
    expect(updated.state).toBe(STATE_DISPUTED);
    expect(updated.disputeReason).toBe('amount mismatch');
  });
});

// ── ESC-C4: Admin resolve dispute ────────────────────────────────────────────

describe('admin resolves dispute (ESC-C4)', () => {
  it('ESC-C4: resolveDispute(SCHOOL) transitions DISPUTED → CONFIRMED', () => {
    const escrow = makeEscrow();
    dispute(escrow.escrowId, 'payer-1', 'reason');
    const updated = resolveDispute(escrow.escrowId, 'admin-1', 'SCHOOL');
    expect(updated.state).toBe(STATE_CONFIRMED);
  });

  it('ESC-C4: resolveDispute(PAYER) transitions DISPUTED → REFUNDED', () => {
    const escrow = makeEscrow();
    dispute(escrow.escrowId, 'payer-1', 'reason');
    const updated = resolveDispute(escrow.escrowId, 'admin-1', 'PAYER');
    expect(updated.state).toBe(STATE_REFUNDED);
  });

  it('ESC-C4: resolveDispute() rejects an invalid outcome', () => {
    const escrow = makeEscrow();
    dispute(escrow.escrowId, 'payer-1', 'reason');
    expect(() => resolveDispute(escrow.escrowId, 'admin-1', 'UNKNOWN')).toThrow('INVALID_OUTCOME');
  });
});

// ── ESC-C5: Mutual cancel ─────────────────────────────────────────────────────

describe('mutual cancellation (ESC-C5)', () => {
  it('ESC-C5: cancel() transitions OPEN → CANCELLED', () => {
    const escrow = makeEscrow();
    const updated = cancel(escrow.escrowId, 'payer-1');
    expect(updated.state).toBe(STATE_CANCELLED);
  });

  it('ESC-C5: cancel() rejects a non-OPEN escrow', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);
    expect(() => cancel(escrow.escrowId, 'payer-1')).toThrow('INVALID_STATE');
  });
});

// ── ESC-I1 – ESC-I4: Idempotency and safety ──────────────────────────────────

describe('idempotency and safety (ESC-I1 – ESC-I4)', () => {
  it('ESC-I1: duplicate escrowId is rejected with DUPLICATE_ESCROW', () => {
    const escrow = makeEscrow({ escrowId: 'esc-dup-001' });
    expect(() => makeEscrow({ escrowId: 'esc-dup-001' })).toThrow('DUPLICATE_ESCROW');
  });

  it('ESC-I2: re-confirming an already CONFIRMED escrow is a no-op', () => {
    const escrow = makeEscrow();
    confirm(escrow.escrowId, 'school-key-1');
    const second = confirm(escrow.escrowId, 'school-key-1');
    expect(second.state).toBe(STATE_CONFIRMED);
  });

  it('ESC-I3: claimRefund on OPEN escrow throws INVALID_STATE', () => {
    const escrow = makeEscrow();
    expect(() => claimRefund(escrow.escrowId, 'payer-1')).toThrow('INVALID_STATE');
  });

  it('ESC-I4: no action is permitted after CONFIRMED (terminal)', () => {
    const escrow = makeEscrow();
    confirm(escrow.escrowId, 'school-key-1');
    expect(() => cancel(escrow.escrowId, 'payer-1')).toThrow('ESCROW_TERMINAL');
    expect(() => dispute(escrow.escrowId, 'payer-1', 'late')).toThrow('ESCROW_TERMINAL');
  });

  it('ESC-I4: no action is permitted after REFUNDED (terminal)', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const afterTimeout = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, afterTimeout);
    claimRefund(escrow.escrowId, 'payer-1');
    expect(() => cancel(escrow.escrowId, 'payer-1')).toThrow('INVALID_STATE');
  });
});

// ── ESC-A1 – ESC-A3: Audit and observability ─────────────────────────────────

describe('audit events (ESC-A1, ESC-A2)', () => {
  it('ESC-A1 & ESC-A2: createEscrow emits escrow.created with required fields', () => {
    const events = [];
    escrowEvents.on('escrow.created', (e) => events.push(e));
    const escrow = makeEscrow();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event:     'escrow.created',
      escrowId:  escrow.escrowId,
      fromState: null,
      toState:   STATE_OPEN,
    });
    expect(events[0].timestamp).toBeDefined();
    expect(events[0].performedBy).toBe('payer-1');
  });

  it('ESC-A1: confirm() emits escrow.confirmed', () => {
    const events = [];
    escrowEvents.on('escrow.confirmed', (e) => events.push(e));
    const escrow = makeEscrow();
    confirm(escrow.escrowId, 'school-key-1');
    expect(events[0]).toMatchObject({ event: 'escrow.confirmed', toState: STATE_CONFIRMED });
  });

  it('ESC-A1: claimRefund() emits escrow.refunded', () => {
    const events = [];
    escrowEvents.on('escrow.refunded', (e) => events.push(e));
    const created = new Date('2026-07-28T10:00:00.000Z');
    const escrow = makeEscrow({ now: created });
    const after = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    expireEscrow(escrow.escrowId, after);
    claimRefund(escrow.escrowId, 'payer-1');
    expect(events[0]).toMatchObject({ event: 'escrow.refunded', toState: STATE_REFUNDED });
  });

  it('ESC-A1: dispute() emits escrow.disputed', () => {
    const events = [];
    escrowEvents.on('escrow.disputed', (e) => events.push(e));
    const escrow = makeEscrow();
    dispute(escrow.escrowId, 'payer-1', 'wrong amount');
    expect(events[0]).toMatchObject({ event: 'escrow.disputed', toState: STATE_DISPUTED });
  });

  it('ESC-A1: cancel() emits escrow.cancelled', () => {
    const events = [];
    escrowEvents.on('escrow.cancelled', (e) => events.push(e));
    const escrow = makeEscrow();
    cancel(escrow.escrowId, 'payer-1');
    expect(events[0]).toMatchObject({ event: 'escrow.cancelled', toState: STATE_CANCELLED });
  });
});

describe('getEscrow query (ESC-A3)', () => {
  it('ESC-A3: getEscrow returns current state and participant info', () => {
    const escrow = makeEscrow();
    const record = getEscrow(escrow.escrowId);
    expect(record.escrowId).toBe(escrow.escrowId);
    expect(record.state).toBe(STATE_OPEN);
    expect(record.schoolId).toBe('SCH-001');
    expect(record.payerId).toBe('payer-1');
    expect(record.amount).toBe('100.0000000');
    expect(record.expiresAt).toBeDefined();
  });

  it('ESC-A3: getEscrow throws ESCROW_NOT_FOUND for unknown id', () => {
    expect(() => getEscrow('nonexistent')).toThrow('ESCROW_NOT_FOUND');
  });
});

// ── sweepExpired: batch expiry ────────────────────────────────────────────────

describe('sweepExpired() batch timeout (ESC-T1)', () => {
  it('sweeps multiple OPEN escrows past their timeout in one call', () => {
    const created = new Date('2026-07-28T10:00:00.000Z');
    const a = makeEscrow({ now: created });
    const b = makeEscrow({ now: created });
    const c = makeEscrow({ now: created }); // will not expire yet

    const afterAB = new Date(created.getTime() + DEFAULT_TIMEOUT_MS + 1000);
    // Give c a longer timeout so it doesn't expire in this sweep
    const longTimeout = DEFAULT_TIMEOUT_MS * 2;
    const cEscrow = getEscrow(c.escrowId);
    // Directly adjust expiresAt by recreating — reset and use custom timeout
    _resetForTesting();
    const a2 = makeEscrow({ escrowId: 'sweep-a', now: created });
    const b2 = makeEscrow({ escrowId: 'sweep-b', now: created });
    const c2 = makeEscrow({ escrowId: 'sweep-c', timeoutMs: longTimeout, now: created });

    const { expired } = sweepExpired(afterAB);
    expect(expired).toContain('sweep-a');
    expect(expired).toContain('sweep-b');
    expect(expired).not.toContain('sweep-c');
    expect(getEscrow('sweep-c').state).toBe(STATE_OPEN);
  });
});
