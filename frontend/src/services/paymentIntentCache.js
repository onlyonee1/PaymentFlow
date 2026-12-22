/**
 * paymentIntentCache.js — Issue #870
 *
 * Client-side cache for payment intent payloads.
 *
 * Problem
 * ───────
 * PaymentForm called createPaymentIntent on every mount, so navigating back
 * to the page always triggered a fresh network round-trip even when the
 * previous intent was still live. More critically, the QR code was rendered
 * before the payload (amount, asset, memo) was validated, which meant a scan
 * during the gap between mount and resolution could produce a malformed URI.
 *
 * Solution
 * ────────
 * 1. PAYLOAD VALIDATION — validateIntentPayload() checks that destination,
 *    amount, and memo are all present and non-empty before a QR code is
 *    allowed to render. generateStellarPaymentUri() already validates amount
 *    in stroop space; this layer catches missing / null fields before that.
 *
 * 2. TTL CACHE — intents are stored keyed by studentId and considered fresh
 *    until their `expiresAt` timestamp (returned by the API). A cache hit
 *    skips the network request entirely.
 *
 * 3. EXPIRY EVICTION — getOrFetch() evicts an entry the moment it detects
 *    expiry, so the next call always issues a fresh request.  An explicit
 *    invalidateIntent(studentId) call allows callers (e.g. the "Regenerate"
 *    button) to force a fresh fetch.
 *
 * Usage
 * ─────
 *   import { getOrFetchIntent, invalidateIntent, validateIntentPayload } from './paymentIntentCache';
 *
 *   // On student lookup:
 *   const { data, fromCache } = await getOrFetchIntent(studentId, signal);
 *
 *   // Before rendering QR:
 *   const validation = validateIntentPayload(intent, instructions);
 *   if (!validation.valid) { // show error / skeleton, do not render QR }
 *
 *   // On "Regenerate" button click:
 *   invalidateIntent(studentId);
 *   const { data } = await getOrFetchIntent(studentId, signal);
 */

import { createPaymentIntent } from './api';

/**
 * @typedef {Object} IntentCacheEntry
 * @property {object}  intent      - raw API response payload
 * @property {number}  expiresAtMs - epoch ms when the intent expires (from intent.expiresAt)
 * @property {number}  storedAt    - epoch ms when this entry was created
 */

/** @type {Map<string, IntentCacheEntry>} */
const _intentCache = new Map();

/**
 * Returns true when a cache entry exists AND has not yet expired.
 *
 * Checks are done against `intent.expiresAt` from the server payload, not a
 * local TTL, so the cache stays correct even when the backend TTL changes.
 *
 * @param {string} studentId
 * @returns {boolean}
 */
function _isFresh(studentId) {
  const entry = _intentCache.get(studentId);
  if (!entry) return false;
  return Date.now() < entry.expiresAtMs;
}

/**
 * Retrieve a fresh intent from cache, or fetch a new one from the API.
 *
 * Returns `{ data, fromCache }` where `fromCache` is true when no network
 * request was made.  On a live fetch the new intent is stored in cache
 * immediately.  Stale entries are evicted before the fetch so they cannot be
 * observed by other concurrent callers.
 *
 * @param {string}      studentId
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ data: object, fromCache: boolean }>}
 */
export async function getOrFetchIntent(studentId, signal) {
  if (!studentId) throw new Error('studentId is required');

  // Cache hit — return without hitting the network.
  if (_isFresh(studentId)) {
    return { data: _intentCache.get(studentId).intent, fromCache: true };
  }

  // Evict the stale entry before fetching so concurrent callers do not read it.
  _intentCache.delete(studentId);

  const response = await createPaymentIntent(studentId, { signal });
  const intent   = response.data;

  // Parse expiresAt into a stable epoch number. Fall back to 0 (immediately
  // stale) so an intent without an expiry is never cached.
  const expiresAtMs = intent?.expiresAt ? Date.parse(intent.expiresAt) : 0;

  if (expiresAtMs > Date.now()) {
    _intentCache.set(studentId, {
      intent,
      expiresAtMs,
      storedAt: Date.now(),
    });
  }

  return { data: intent, fromCache: false };
}

/**
 * Explicitly evict the cached intent for a student.
 *
 * Call this when the user clicks "Regenerate" after expiry, or after any
 * action that changes the student's fee amount.
 *
 * @param {string} studentId
 */
export function invalidateIntent(studentId) {
  _intentCache.delete(studentId);
}

/**
 * Evict all entries whose `expiresAt` has passed.
 *
 * Not required for correctness (getOrFetchIntent evicts lazily on each call)
 * but useful to call periodically when many students are looked up in a
 * session so the cache does not grow unboundedly.
 */
export function evictExpiredIntents() {
  const now = Date.now();
  for (const [key, entry] of _intentCache.entries()) {
    if (now >= entry.expiresAtMs) _intentCache.delete(key);
  }
}

/**
 * Validate that an intent + instructions payload is complete enough to render
 * a QR code safely.  Rendering a QR from a partially-loaded or stale payload
 * produces scan failures at the till.
 *
 * Rules checked
 * ─────────────
 *   • `destination` (walletAddress on instructions) — non-empty string
 *   • `amount`      (feeAmount on instructions or amount on intent) — positive number
 *   • `memo`        (memo on intent or instructions) — non-empty string
 *   • `expiresAt`   (on intent) — in the future (not expired)
 *
 * @param {object|null} intent       - createPaymentIntent API response payload
 * @param {object|null} instructions - getPaymentInstructions API response payload
 * @returns {{ valid: boolean, reason: string|null }}
 */
export function validateIntentPayload(intent, instructions) {
  if (!intent || !instructions) {
    return { valid: false, reason: 'payload_missing' };
  }

  const destination = instructions.walletAddress;
  if (!destination || typeof destination !== 'string' || !destination.trim()) {
    return { valid: false, reason: 'missing_destination' };
  }

  const amount = intent.amount ?? instructions.feeAmount;
  if (amount === undefined || amount === null) {
    return { valid: false, reason: 'missing_amount' };
  }
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { valid: false, reason: 'invalid_amount' };
  }

  const memo = intent.memo ?? instructions.memo;
  if (!memo || typeof memo !== 'string' || !memo.trim()) {
    return { valid: false, reason: 'missing_memo' };
  }

  const expiresAtMs = intent.expiresAt ? Date.parse(intent.expiresAt) : 0;
  if (expiresAtMs <= Date.now()) {
    return { valid: false, reason: 'intent_expired' };
  }

  return { valid: true, reason: null };
}

/**
 * Returns true when the given intent has passed its `expiresAt` timestamp.
 *
 * Convenience wrapper used by UI components to decide whether to show the
 * "Regenerate" action instead of a live QR code.
 *
 * @param {object|null} intent
 * @returns {boolean}
 */
export function isIntentExpired(intent) {
  if (!intent?.expiresAt) return true;
  return Date.parse(intent.expiresAt) <= Date.now();
}

// ── Test-only exports ────────────────────────────────────────────────────────
// Not exported from the public surface; tests import these directly to inspect
// and reset state without touching module-level side effects.

/** @internal */
export function _resetIntentCache() {
  _intentCache.clear();
}

/** @internal */
export function _getCacheSnapshot() {
  const snap = {};
  for (const [key, entry] of _intentCache.entries()) {
    snap[key] = { ...entry };
  }
  return snap;
}
