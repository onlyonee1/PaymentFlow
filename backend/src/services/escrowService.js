'use strict';

/**
 * Escrow Service — Issue #908
 *
 * Implements the Soroban escrow state machine described in
 * docs/soroban-escrow-requirements.md. Covers the highest-risk gaps
 * identified in the gap analysis: timeout/expiry and refund paths.
 *
 * States:  OPEN → CONFIRMED | EXPIRED | DISPUTED | CANCELLED
 *          EXPIRED → REFUNDED
 *          DISPUTED → CONFIRMED | REFUNDED
 *
 * All state transitions emit auditable events on `escrowEvents`.
 *
 * See docs/on-chain-payment-settlement.md for the settlement flow narrative.
 */

const { EventEmitter } = require('events');

// ── State constants (ESC-S1 – ESC-S6) ─────────────────────────────────────────

const STATE_OPEN      = 'OPEN';
const STATE_CONFIRMED = 'CONFIRMED';
const STATE_EXPIRED   = 'EXPIRED';
const STATE_REFUNDED  = 'REFUNDED';
const STATE_DISPUTED  = 'DISPUTED';
const STATE_CANCELLED = 'CANCELLED';

/** Terminal states — no further transitions are permitted. */
const TERMINAL_STATES = new Set([STATE_CONFIRMED, STATE_REFUNDED]);

/** Default confirmation timeout: 72 hours in milliseconds (ESC-T1). */
const DEFAULT_TIMEOUT_MS = 72 * 60 * 60 * 1000;

/** Stale-expired flag window: 30 days in milliseconds (ESC-T3). */
const RECLAIM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

// ── Event bus ─────────────────────────────────────────────────────────────────

/**
 * Shared event bus for all escrow lifecycle events (ESC-A1).
 *
 * Events: escrow.created, escrow.confirmed, escrow.expired,
 *         escrow.refunded, escrow.disputed, escrow.resolved, escrow.cancelled
 */
const escrowEvents = new EventEmitter();
escrowEvents.setMaxListeners(20);

// ── In-memory registry (replace with DB persistence in production) ────────────

const _registry = new Map();

// ── Helpers ───────────────────────────────────────────────────────────────────

function getOrThrow(escrowId) {
  const escrow = _registry.get(escrowId);
  if (!escrow) {
    const err = new Error(`ESCROW_NOT_FOUND: No escrow with id "${escrowId}".`);
    err.code = 'ESCROW_NOT_FOUND';
    throw err;
  }
  return escrow;
}

function assertState(escrow, ...allowed) {
  if (!allowed.includes(escrow.state)) {
    const err = new Error(
      `INVALID_STATE: Escrow "${escrow.escrowId}" is in state "${escrow.state}". ` +
      `Expected one of: ${allowed.join(', ')}.`,
    );
    err.code = 'INVALID_STATE';
    throw err;
  }
}

function assertNotTerminal(escrow) {
  if (TERMINAL_STATES.has(escrow.state)) {
    const err = new Error(
      `ESCROW_TERMINAL: Escrow "${escrow.escrowId}" has reached terminal state "${escrow.state}".`,
    );
    err.code = 'ESCROW_TERMINAL';
    throw err;
  }
}

function emitAudit(eventName, escrowId, fromState, toState, performedBy, extra = {}) {
  escrowEvents.emit(eventName, {
    event:       eventName,
    escrowId,
    fromState,
    toState,
    performedBy,
    timestamp:   new Date().toISOString(),
    ...extra,
  });
}

function transition(escrow, newState, eventName, performedBy, extra = {}) {
  const fromState = escrow.state;
  escrow.state = newState;
  escrow.updatedAt = new Date().toISOString();
  emitAudit(eventName, escrow.escrowId, fromState, newState, performedBy, extra);
  return escrow;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Create a new escrow in OPEN state.
 *
 * @param {object} params
 * @param {string} params.escrowId   - Unique ID (ESC-I1: schoolId+studentId+amount+nonce).
 * @param {string} params.schoolId
 * @param {string} params.studentId
 * @param {string} params.payerId    - Identity of the payer.
 * @param {string} params.amount     - Decimal string.
 * @param {string} params.asset      - Stellar asset code.
 * @param {number} [params.timeoutMs] - Confirmation timeout in ms (ESC-T2). Defaults to 72h.
 * @param {Date}   [params.now]       - Clock override for testing.
 * @returns {object} The new escrow record.
 */
function createEscrow({ escrowId, schoolId, studentId, payerId, amount, asset, timeoutMs, now = new Date() }) {
  if (_registry.has(escrowId)) {
    const err = new Error(`DUPLICATE_ESCROW: Escrow "${escrowId}" already exists.`);
    err.code = 'DUPLICATE_ESCROW';
    throw err;
  }

  const timeout = typeof timeoutMs === 'number' ? timeoutMs : DEFAULT_TIMEOUT_MS;

  const escrow = {
    escrowId,
    schoolId,
    studentId,
    payerId,
    amount,
    asset,
    state:     STATE_OPEN,
    timeoutMs: timeout,
    expiresAt: new Date(now.getTime() + timeout).toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    flaggedStale: false,
  };

  _registry.set(escrowId, escrow);
  emitAudit('escrow.created', escrowId, null, STATE_OPEN, payerId, { amount, asset });
  return { ...escrow };
}

/**
 * School confirms receipt and releases funds (ESC-C1).
 * Idempotent if already CONFIRMED (ESC-I2).
 *
 * @param {string} escrowId
 * @param {string} performedBy - School identity.
 * @returns {object} Updated escrow record.
 */
function confirm(escrowId, performedBy) {
  const escrow = getOrThrow(escrowId);

  // Idempotent — already confirmed (ESC-I2)
  if (escrow.state === STATE_CONFIRMED) {
    return { ...escrow };
  }

  assertNotTerminal(escrow);
  assertState(escrow, STATE_OPEN);

  transition(escrow, STATE_CONFIRMED, 'escrow.confirmed', performedBy);
  return { ...escrow };
}

/**
 * Mark an escrow EXPIRED when its confirmation timeout has elapsed (ESC-T1).
 * Called by the backend expiry sweep or directly in tests.
 *
 * @param {string} escrowId
 * @param {Date}   [now] - Clock override for testing.
 * @returns {object} Updated escrow record.
 */
function expireEscrow(escrowId, now = new Date()) {
  const escrow = getOrThrow(escrowId);
  assertState(escrow, STATE_OPEN);

  if (new Date(escrow.expiresAt) > now) {
    const err = new Error(
      `TIMEOUT_NOT_ELAPSED: Escrow "${escrowId}" confirmation timeout has not elapsed yet.`,
    );
    err.code = 'TIMEOUT_NOT_ELAPSED';
    throw err;
  }

  transition(escrow, STATE_EXPIRED, 'escrow.expired', 'system');
  return { ...escrow };
}

/**
 * Payer claims a refund on an EXPIRED escrow (ESC-C2).
 *
 * @param {string} escrowId
 * @param {string} performedBy - Payer identity.
 * @returns {object} Updated escrow record.
 */
function claimRefund(escrowId, performedBy) {
  const escrow = getOrThrow(escrowId);
  assertState(escrow, STATE_EXPIRED); // ESC-I3: only EXPIRED escrows can be refunded

  transition(escrow, STATE_REFUNDED, 'escrow.refunded', performedBy);
  return { ...escrow };
}

/**
 * Either party raises a dispute while the escrow is OPEN (ESC-C3).
 * Disputes raised after expiry are rejected (ESC-T4).
 *
 * @param {string} escrowId
 * @param {string} performedBy
 * @param {string} reason
 * @returns {object} Updated escrow record.
 */
function dispute(escrowId, performedBy, reason) {
  const escrow = getOrThrow(escrowId);

  // ESC-T4: dispute rejected if escrow has already expired
  if (escrow.state === STATE_EXPIRED) {
    const err = new Error(
      `DISPUTE_AFTER_EXPIRY: Escrow "${escrowId}" has expired. Use claimRefund() instead.`,
    );
    err.code = 'DISPUTE_AFTER_EXPIRY';
    throw err;
  }

  assertNotTerminal(escrow);
  assertState(escrow, STATE_OPEN);

  escrow.disputeReason = reason;
  transition(escrow, STATE_DISPUTED, 'escrow.disputed', performedBy, { reason });
  return { ...escrow };
}

/**
 * Admin resolves a disputed escrow (ESC-C4).
 *
 * @param {string} escrowId
 * @param {string} performedBy - Admin identity.
 * @param {'SCHOOL'|'PAYER'} outcome
 * @returns {object} Updated escrow record.
 */
function resolveDispute(escrowId, performedBy, outcome) {
  const escrow = getOrThrow(escrowId);
  assertState(escrow, STATE_DISPUTED);

  if (outcome !== 'SCHOOL' && outcome !== 'PAYER') {
    const err = new Error(`INVALID_OUTCOME: outcome must be "SCHOOL" or "PAYER", got "${outcome}".`);
    err.code = 'INVALID_OUTCOME';
    throw err;
  }

  const newState = outcome === 'SCHOOL' ? STATE_CONFIRMED : STATE_REFUNDED;
  transition(escrow, newState, 'escrow.resolved', performedBy, { outcome });
  return { ...escrow };
}

/**
 * Both parties cancel an OPEN escrow by mutual agreement (ESC-C5).
 *
 * @param {string} escrowId
 * @param {string} performedBy
 * @returns {object} Updated escrow record.
 */
function cancel(escrowId, performedBy) {
  const escrow = getOrThrow(escrowId);
  assertNotTerminal(escrow);
  assertState(escrow, STATE_OPEN);

  transition(escrow, STATE_CANCELLED, 'escrow.cancelled', performedBy);
  return { ...escrow };
}

/**
 * Retrieve current escrow state (ESC-A3).
 *
 * @param {string} escrowId
 * @returns {object} A copy of the escrow record.
 */
function getEscrow(escrowId) {
  const escrow = getOrThrow(escrowId);
  return { ...escrow };
}

/**
 * Sweep OPEN escrows past their expiry deadline and mark them EXPIRED.
 * Also flags EXPIRED escrows past the reclaim window (ESC-T3).
 *
 * @param {Date} [now] - Clock override for testing.
 * @returns {{ expired: string[], flagged: string[] }} IDs of newly expired and flagged escrows.
 */
function sweepExpired(now = new Date()) {
  const expired = [];
  const flagged = [];

  for (const escrow of _registry.values()) {
    if (escrow.state === STATE_OPEN && new Date(escrow.expiresAt) <= now) {
      transition(escrow, STATE_EXPIRED, 'escrow.expired', 'system');
      expired.push(escrow.escrowId);
    }

    if (escrow.state === STATE_EXPIRED && !escrow.flaggedStale) {
      const expiredAt = new Date(escrow.updatedAt);
      if (now.getTime() - expiredAt.getTime() >= RECLAIM_WINDOW_MS) {
        escrow.flaggedStale = true;
        escrowEvents.emit('escrow.stale', {
          event:     'escrow.stale',
          escrowId:  escrow.escrowId,
          expiredAt: escrow.updatedAt,
          timestamp: now.toISOString(),
        });
        flagged.push(escrow.escrowId);
      }
    }
  }

  return { expired, flagged };
}

/**
 * Reset internal state. Intended for use in tests only.
 */
function _resetForTesting() {
  _registry.clear();
  escrowEvents.removeAllListeners();
}

module.exports = {
  // State constants
  STATE_OPEN,
  STATE_CONFIRMED,
  STATE_EXPIRED,
  STATE_REFUNDED,
  STATE_DISPUTED,
  STATE_CANCELLED,
  // Timeout constants
  DEFAULT_TIMEOUT_MS,
  RECLAIM_WINDOW_MS,
  // Event bus
  escrowEvents,
  // Operations
  createEscrow,
  confirm,
  expireEscrow,
  claimRefund,
  dispute,
  resolveDispute,
  cancel,
  getEscrow,
  sweepExpired,
  // Test helper
  _resetForTesting,
};
