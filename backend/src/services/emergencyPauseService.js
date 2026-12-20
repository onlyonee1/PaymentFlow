'use strict';

/**
 * Emergency Pause Service — Issue #907
 *
 * Separates the emergency pause role (ROLE_PAUSER) from the upgrade-admin
 * role (ROLE_ADMIN), satisfying the principle of least privilege:
 *
 *   ROLE_PAUSER  — may pause and unpause (after cooldown). Cannot upgrade.
 *   ROLE_ADMIN   — may pause, unpause (at any time), and upgrade.
 *
 * All pause transitions emit auditable events on `pauseEvents`.
 *
 * See docs/contract-emergency.md for operational procedures.
 */

const { EventEmitter } = require('events');

// ── Role constants ─────────────────────────────────────────────────────────────

const ROLE_PAUSER = 'ROLE_PAUSER';
const ROLE_ADMIN  = 'ROLE_ADMIN';

/** Minimum milliseconds a ROLE_PAUSER must wait before unpausing. */
const PAUSE_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

// ── Event bus ─────────────────────────────────────────────────────────────────

/**
 * Shared event bus for all pause lifecycle events.
 *
 * Events:
 *   'contract.paused'   — emitted on a successful pause()
 *   'contract.unpaused' — emitted on a successful unpause()
 *   'contract.upgraded' — emitted on a successful upgrade()
 */
const pauseEvents = new EventEmitter();
pauseEvents.setMaxListeners(20);

// ── Internal state ────────────────────────────────────────────────────────────

let _paused   = false;
let _pausedAt = null; // Date when the contract was last paused

// ── Helpers ───────────────────────────────────────────────────────────────────

function assertRole(performedBy, role, allowed) {
  if (!allowed.includes(role)) {
    const err = new Error(
      `UNAUTHORIZED_ROLE: '${role}' held by '${performedBy}' is not permitted for this operation. ` +
      `Allowed: ${allowed.join(', ')}.`,
    );
    err.code = 'UNAUTHORIZED_ROLE';
    throw err;
  }
}

function emitAuditEvent(eventName, payload) {
  pauseEvents.emit(eventName, {
    event:     eventName,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Pause the contract.
 *
 * Both ROLE_PAUSER and ROLE_ADMIN may pause. Emits `contract.paused`.
 *
 * @param {string} performedBy - Identifier of the caller (address / user id).
 * @param {string} role        - ROLE_PAUSER or ROLE_ADMIN.
 * @returns {{ paused: true, pausedAt: string }}
 * @throws If the role is not authorised or the contract is already paused.
 */
function pause(performedBy, role) {
  assertRole(performedBy, role, [ROLE_PAUSER, ROLE_ADMIN]);

  if (_paused) {
    const err = new Error('CONTRACT_ALREADY_PAUSED: The contract is already in a paused state.');
    err.code = 'CONTRACT_ALREADY_PAUSED';
    throw err;
  }

  _paused   = true;
  _pausedAt = new Date();

  emitAuditEvent('contract.paused', { performedBy, role });

  return { paused: true, pausedAt: _pausedAt.toISOString() };
}

/**
 * Unpause the contract.
 *
 * - ROLE_PAUSER may unpause only after the PAUSE_COOLDOWN_MS has elapsed.
 * - ROLE_ADMIN may unpause at any time (no cooldown).
 *
 * Emits `contract.unpaused`.
 *
 * @param {string} performedBy - Identifier of the caller.
 * @param {string} role        - ROLE_PAUSER or ROLE_ADMIN.
 * @param {Date}   [now]       - Optional override for "current time" (testing).
 * @returns {{ paused: false, unpausedAt: string, cooldownWaited: boolean }}
 * @throws If the role is not authorised, contract is not paused, or cooldown not met.
 */
function unpause(performedBy, role, now = new Date()) {
  assertRole(performedBy, role, [ROLE_PAUSER, ROLE_ADMIN]);

  if (!_paused) {
    const err = new Error('CONTRACT_NOT_PAUSED: The contract is not currently paused.');
    err.code = 'CONTRACT_NOT_PAUSED';
    throw err;
  }

  let cooldownWaited = false;

  if (role === ROLE_PAUSER) {
    const elapsed = now.getTime() - _pausedAt.getTime();
    if (elapsed < PAUSE_COOLDOWN_MS) {
      const remainingMs = PAUSE_COOLDOWN_MS - elapsed;
      const err = new Error(
        `COOLDOWN_NOT_MET: ROLE_PAUSER must wait ${PAUSE_COOLDOWN_MS / 1000}s after pausing before unpausing. ` +
        `${Math.ceil(remainingMs / 1000)}s remaining.`,
      );
      err.code = 'COOLDOWN_NOT_MET';
      throw err;
    }
    cooldownWaited = true;
  }

  _paused   = false;
  _pausedAt = null;

  emitAuditEvent('contract.unpaused', { performedBy, role, cooldownWaited });

  return { paused: false, unpausedAt: now.toISOString(), cooldownWaited };
}

/**
 * Upgrade the contract.
 *
 * Only ROLE_ADMIN may upgrade. ROLE_PAUSER is explicitly excluded.
 * Emits `contract.upgraded`.
 *
 * @param {string} performedBy - Identifier of the caller.
 * @param {string} role        - Must be ROLE_ADMIN.
 * @returns {{ upgraded: true, upgradedAt: string }}
 * @throws If the role is not ROLE_ADMIN.
 */
function upgrade(performedBy, role) {
  assertRole(performedBy, role, [ROLE_ADMIN]);

  emitAuditEvent('contract.upgraded', { performedBy, role });

  return { upgraded: true, upgradedAt: new Date().toISOString() };
}

/**
 * Returns the current pause state. Useful for health checks.
 *
 * @returns {{ paused: boolean, pausedAt: string|null }}
 */
function getState() {
  return {
    paused:   _paused,
    pausedAt: _pausedAt ? _pausedAt.toISOString() : null,
  };
}

/**
 * Reset internal state. Intended for use in tests only.
 */
function _resetForTesting() {
  _paused   = false;
  _pausedAt = null;
}

module.exports = {
  ROLE_PAUSER,
  ROLE_ADMIN,
  PAUSE_COOLDOWN_MS,
  pauseEvents,
  pause,
  unpause,
  upgrade,
  getState,
  _resetForTesting,
};
