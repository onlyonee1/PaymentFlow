'use strict';

/**
 * contracts/upgradeControls.js
 *
 * Timelock-protected contract upgrade controls (#906).
 *
 * Contract upgrades previously executed immediately after admin approval,
 * giving integration partners no advance notice.  This module enforces a
 * mandatory notice period between scheduling and executing an upgrade.
 * Scheduled upgrades can be cancelled by the scheduling admin at any point
 * within the notice window; execution is refused before the window elapses.
 *
 * Every action (schedule, cancel, execute) emits a timestamped event so the
 * audit trail is complete.
 *
 * State machine:
 *
 *   (none) ──schedule──▶ PENDING ──execute (after window)──▶ EXECUTED
 *                           │
 *                           └──cancel (within window)──▶ CANCELLED
 *
 * Only one upgrade may be in PENDING state at a time.  Scheduling a new
 * upgrade while one is pending is rejected.
 */

const EventEmitter = require('events');

// ── Constants ─────────────────────────────────────────────────────────────────

/** Minimum notice period in seconds before a scheduled upgrade may execute. */
const DEFAULT_NOTICE_PERIOD_SECONDS = 48 * 60 * 60; // 48 hours

// ── Event emitter ─────────────────────────────────────────────────────────────

class UpgradeControlEvents extends EventEmitter {}

// ── State ─────────────────────────────────────────────────────────────────────

const STATES = {
  PENDING: 'PENDING',
  EXECUTED: 'EXECUTED',
  CANCELLED: 'CANCELLED',
};

// ── Upgrade record factory ────────────────────────────────────────────────────

function makeUpgradeRecord({ upgradeId, description, scheduledBy, scheduledAt, executeAfter }) {
  return {
    upgradeId,
    description,
    scheduledBy,
    scheduledAt,
    executeAfter,
    state: STATES.PENDING,
    cancelledAt: null,
    cancelledBy: null,
    executedAt: null,
    executedBy: null,
  };
}

// ── Factory ───────────────────────────────────────────────────────────────────

/**
 * Create an upgrade controller.
 *
 * @param {object} [options]
 * @param {number} [options.noticePeriodSeconds=172800]  Mandatory notice window.
 * @param {Set}    [options.admins]                      Pre-registered admin IDs.
 * @returns UpgradeController
 */
function createUpgradeController(options = {}) {
  const noticePeriodSeconds = options.noticePeriodSeconds != null
    ? options.noticePeriodSeconds
    : DEFAULT_NOTICE_PERIOD_SECONDS;

  const events = new UpgradeControlEvents();
  const admins = new Set(options.admins || []);

  /** Map<upgradeId, upgradeRecord> */
  const upgrades = new Map();

  /** upgradeId of the currently PENDING upgrade, or null. */
  let pendingId = null;

  // ── Helpers ─────────────────────────────────────────────────────────────────

  function requireAdmin(actorId) {
    if (!admins.has(actorId)) {
      const err = new Error(`Unauthorized: actor "${actorId}" is not an upgrade admin`);
      err.code = 'UNAUTHORIZED';
      throw err;
    }
  }

  function contractError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function nowEpoch() {
    return Math.floor(Date.now() / 1000);
  }

  // ── Admin management ─────────────────────────────────────────────────────────

  function registerAdmin(actorId) {
    admins.add(actorId);
    return new Set(admins);
  }

  function revokeAdmin(actorId) {
    admins.delete(actorId);
  }

  // ── Core operations ──────────────────────────────────────────────────────────

  /**
   * Schedule an upgrade.  The upgrade will not be executable until at least
   * `noticePeriodSeconds` have elapsed from `scheduledAt`.
   *
   * @param {string} upgradeId    - Unique identifier for this upgrade.
   * @param {string} description  - Human-readable description of the change.
   * @param {string} actorId      - Admin scheduling the upgrade.
   * @param {number} [nowTs]      - Current epoch seconds (injected in tests).
   * @returns {object} The created upgrade record.
   * @emits 'upgrade:scheduled'
   */
  function schedule(upgradeId, description, actorId, nowTs) {
    requireAdmin(actorId);

    if (!upgradeId || typeof upgradeId !== 'string') {
      throw new TypeError('upgradeId must be a non-empty string');
    }
    if (upgrades.has(upgradeId)) {
      throw contractError('UPGRADE_ALREADY_EXISTS', `Upgrade "${upgradeId}" already exists`);
    }
    if (pendingId !== null) {
      throw contractError(
        'UPGRADE_ALREADY_PENDING',
        `Upgrade "${pendingId}" is already pending. Cancel it before scheduling a new one.`
      );
    }

    const scheduledAt = nowTs != null ? nowTs : nowEpoch();
    const executeAfter = scheduledAt + noticePeriodSeconds;

    const record = makeUpgradeRecord({ upgradeId, description, scheduledBy: actorId, scheduledAt, executeAfter });
    upgrades.set(upgradeId, record);
    pendingId = upgradeId;

    events.emit('upgrade:scheduled', {
      upgradeId,
      description,
      scheduledBy: actorId,
      scheduledAt,
      executeAfter,
      noticePeriodSeconds,
      timestamp: new Date(scheduledAt * 1000).toISOString(),
    });

    return { ...record };
  }

  /**
   * Cancel a pending upgrade.  Can only be called by the admin who scheduled
   * it, and only while the upgrade is still in PENDING state.
   *
   * @param {string} upgradeId
   * @param {string} actorId
   * @param {number} [nowTs]
   * @returns {object} The updated upgrade record.
   * @emits 'upgrade:cancelled'
   */
  function cancel(upgradeId, actorId, nowTs) {
    requireAdmin(actorId);

    const record = upgrades.get(upgradeId);
    if (!record) {
      throw contractError('UPGRADE_NOT_FOUND', `Upgrade "${upgradeId}" not found`);
    }
    if (record.state !== STATES.PENDING) {
      throw contractError(
        'UPGRADE_NOT_CANCELLABLE',
        `Upgrade "${upgradeId}" is in state "${record.state}" and cannot be cancelled`
      );
    }
    if (record.scheduledBy !== actorId) {
      throw contractError(
        'UNAUTHORIZED',
        `Only the scheduling admin ("${record.scheduledBy}") may cancel upgrade "${upgradeId}"`
      );
    }

    const cancelledAt = nowTs != null ? nowTs : nowEpoch();
    record.state = STATES.CANCELLED;
    record.cancelledAt = cancelledAt;
    record.cancelledBy = actorId;
    pendingId = null;

    events.emit('upgrade:cancelled', {
      upgradeId,
      cancelledBy: actorId,
      cancelledAt,
      timestamp: new Date(cancelledAt * 1000).toISOString(),
    });

    return { ...record };
  }

  /**
   * Execute a scheduled upgrade.  Requires that:
   *   - The upgrade exists and is in PENDING state.
   *   - The mandatory notice period has elapsed (now >= executeAfter).
   *
   * @param {string} upgradeId
   * @param {string} actorId
   * @param {number} [nowTs]
   * @returns {object} The updated upgrade record.
   * @emits 'upgrade:executed'
   */
  function execute(upgradeId, actorId, nowTs) {
    requireAdmin(actorId);

    const record = upgrades.get(upgradeId);
    if (!record) {
      throw contractError('UPGRADE_NOT_FOUND', `Upgrade "${upgradeId}" not found`);
    }
    if (record.state !== STATES.PENDING) {
      throw contractError(
        'UPGRADE_NOT_EXECUTABLE',
        `Upgrade "${upgradeId}" is in state "${record.state}" and cannot be executed`
      );
    }

    const now = nowTs != null ? nowTs : nowEpoch();
    if (now < record.executeAfter) {
      const remaining = record.executeAfter - now;
      throw contractError(
        'NOTICE_PERIOD_NOT_ELAPSED',
        `Upgrade "${upgradeId}" cannot execute yet. ${remaining}s remaining in the notice period.`
      );
    }

    record.state = STATES.EXECUTED;
    record.executedAt = now;
    record.executedBy = actorId;
    pendingId = null;

    events.emit('upgrade:executed', {
      upgradeId,
      executedBy: actorId,
      executedAt: now,
      scheduledAt: record.scheduledAt,
      timestamp: new Date(now * 1000).toISOString(),
    });

    return { ...record };
  }

  // ── Query ────────────────────────────────────────────────────────────────────

  function getUpgrade(upgradeId) {
    const record = upgrades.get(upgradeId);
    return record ? { ...record } : null;
  }

  function getPendingUpgrade() {
    if (!pendingId) return null;
    return getUpgrade(pendingId);
  }

  // ── Reset (test helper) ──────────────────────────────────────────────────────

  function _reset() {
    upgrades.clear();
    pendingId = null;
    admins.clear();
    events.removeAllListeners();
  }

  return {
    events,
    registerAdmin,
    revokeAdmin,
    schedule,
    cancel,
    execute,
    getUpgrade,
    getPendingUpgrade,
    noticePeriodSeconds,
    STATES,
    _reset,
  };
}

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = {
  createUpgradeController,
  DEFAULT_NOTICE_PERIOD_SECONDS,
  STATES,
};
