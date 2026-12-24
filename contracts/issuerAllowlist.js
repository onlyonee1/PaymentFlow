'use strict';

/**
 * contracts/issuerAllowlist.js
 *
 * Governed, upgradeable issuer allowlist for asset validation (#903).
 *
 * Trusted asset issuer addresses are stored in this module's internal state
 * rather than being baked into deployment config.  An authorized admin can
 * add or remove issuers at runtime; every mutation emits an event that records
 * the previous state, the new state, and the actor who made the change.
 *
 * Removal is protected: if any payment is currently in-flight for an issuer,
 * the removal is rejected unless the caller passes { force: true }.
 */

// ── Event emitter ─────────────────────────────────────────────────────────────

const EventEmitter = require('events');

class IssuerAllowlistEvents extends EventEmitter {}

const events = new IssuerAllowlistEvents();

// ── Internal state ────────────────────────────────────────────────────────────

/**
 * Map<assetCode, Set<issuerAddress>>
 * e.g. { USDC: Set { 'G...AAA', 'G...BBB' } }
 */
const _allowlists = new Map();

/**
 * Map<issuerAddress, number>
 * Tracks in-flight payment counts per issuer so removal can be blocked when
 * payments are pending settlement.
 */
const _inFlightCounts = new Map();

/** Set of admin IDs that are authorised to mutate the allowlist. */
const _admins = new Set();

// ── Helpers ───────────────────────────────────────────────────────────────────

function _requireAdmin(actorId) {
  if (!_admins.has(actorId)) {
    const err = new Error(`Unauthorized: actor "${actorId}" is not an allowlist admin`);
    err.code = 'UNAUTHORIZED';
    throw err;
  }
}

function _ensureAsset(assetCode) {
  if (!_allowlists.has(assetCode)) {
    _allowlists.set(assetCode, new Set());
  }
  return _allowlists.get(assetCode);
}

// ── Admin management ──────────────────────────────────────────────────────────

/**
 * Register an admin. Intended for use during initialisation or in tests.
 * Returns the updated admin set for assertion convenience.
 */
function registerAdmin(actorId) {
  _admins.add(actorId);
  return new Set(_admins);
}

/**
 * Revoke admin access.
 */
function revokeAdmin(actorId) {
  _admins.delete(actorId);
}

// ── Allowlist mutations ───────────────────────────────────────────────────────

/**
 * Add an issuer address to the allowlist for the given asset code.
 *
 * @param {string} assetCode   - e.g. 'USDC'
 * @param {string} issuer      - Stellar public key of the issuer
 * @param {string} actorId     - ID of the admin making the change
 * @returns {{ assetCode, issuer, wasAlreadyPresent }}
 * @emits 'issuer:added' with { assetCode, issuer, previousIssuers, currentIssuers, actorId, timestamp }
 */
function addIssuer(assetCode, issuer, actorId) {
  _requireAdmin(actorId);

  if (!assetCode || typeof assetCode !== 'string') {
    throw new TypeError('assetCode must be a non-empty string');
  }
  if (!issuer || typeof issuer !== 'string') {
    throw new TypeError('issuer must be a non-empty string');
  }

  const list = _ensureAsset(assetCode);
  const previousIssuers = Array.from(list);
  const wasAlreadyPresent = list.has(issuer);

  list.add(issuer);
  const currentIssuers = Array.from(list);

  events.emit('issuer:added', {
    assetCode,
    issuer,
    previousIssuers,
    currentIssuers,
    wasAlreadyPresent,
    actorId,
    timestamp: new Date().toISOString(),
  });

  return { assetCode, issuer, wasAlreadyPresent };
}

/**
 * Remove an issuer address from the allowlist for the given asset code.
 *
 * Rejects with INFLIGHT_PAYMENTS if the issuer has in-flight payments, unless
 * options.force === true is passed.
 *
 * @param {string} assetCode
 * @param {string} issuer
 * @param {string} actorId
 * @param {{ force?: boolean }} [options]
 * @returns {{ assetCode, issuer, wasPresent }}
 * @emits 'issuer:removed' with { assetCode, issuer, previousIssuers, currentIssuers, actorId, forced, timestamp }
 */
function removeIssuer(assetCode, issuer, actorId, options = {}) {
  _requireAdmin(actorId);

  if (!assetCode || typeof assetCode !== 'string') {
    throw new TypeError('assetCode must be a non-empty string');
  }
  if (!issuer || typeof issuer !== 'string') {
    throw new TypeError('issuer must be a non-empty string');
  }

  const inFlight = _inFlightCounts.get(issuer) || 0;
  if (inFlight > 0 && !options.force) {
    const err = new Error(
      `Cannot remove issuer "${issuer}": ${inFlight} in-flight payment(s) pending. ` +
      'Pass { force: true } to override.'
    );
    err.code = 'INFLIGHT_PAYMENTS';
    err.inFlightCount = inFlight;
    throw err;
  }

  const list = _ensureAsset(assetCode);
  const previousIssuers = Array.from(list);
  const wasPresent = list.has(issuer);

  list.delete(issuer);
  const currentIssuers = Array.from(list);

  events.emit('issuer:removed', {
    assetCode,
    issuer,
    previousIssuers,
    currentIssuers,
    wasPresent,
    forced: !!options.force,
    actorId,
    timestamp: new Date().toISOString(),
  });

  return { assetCode, issuer, wasPresent };
}

// ── In-flight tracking ────────────────────────────────────────────────────────

/**
 * Record that a payment using this issuer has entered the in-flight state.
 * Called by the payment submission path before broadcasting to Stellar.
 */
function markInFlight(issuer) {
  _inFlightCounts.set(issuer, (_inFlightCounts.get(issuer) || 0) + 1);
}

/**
 * Record that an in-flight payment for this issuer has settled (success or
 * failure).  Called by the confirmation/reconciliation path.
 */
function markSettled(issuer) {
  const current = _inFlightCounts.get(issuer) || 0;
  _inFlightCounts.set(issuer, Math.max(0, current - 1));
}

// ── Query ─────────────────────────────────────────────────────────────────────

/**
 * Check whether an issuer is on the allowlist for a given asset code.
 *
 * @param {string} assetCode
 * @param {string} issuer
 * @returns {boolean}
 */
function isAllowed(assetCode, issuer) {
  const list = _allowlists.get(assetCode);
  if (!list) return false;
  return list.has(issuer);
}

/**
 * Return a copy of the current allowlist for an asset code.
 *
 * @param {string} assetCode
 * @returns {string[]}
 */
function getAllowlist(assetCode) {
  const list = _allowlists.get(assetCode);
  return list ? Array.from(list) : [];
}

// ── Reset (test helper) ───────────────────────────────────────────────────────

/**
 * Clear all state.  Only for use in test teardown.
 */
function _reset() {
  _allowlists.clear();
  _inFlightCounts.clear();
  _admins.clear();
  events.removeAllListeners();
}

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = {
  events,
  registerAdmin,
  revokeAdmin,
  addIssuer,
  removeIssuer,
  markInFlight,
  markSettled,
  isAllowed,
  getAllowlist,
  _reset,
};
