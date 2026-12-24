'use strict';

/**
 * contracts/authEnvelopeValidator.js
 *
 * Contract-layer authorization envelope validator (#904).
 *
 * Validates an auth envelope against:
 *   1. Structural completeness (all required fields present).
 *   2. Timestamp window (not expired, not issued in the future).
 *   3. Nonce uniqueness (single-use; prevents replay across nonces).
 *   4. HMAC-SHA256 signature (over canonical bytes).
 *
 * Checks are applied in the order above so that callers receive the most
 * actionable error first (malformed > expired > nonce-reused > bad sig).
 *
 * This module is intentionally stateless with respect to persistence.  Nonce
 * tracking is delegated to an injected store so the validator can be used in
 * unit tests without a real database.
 */

const crypto = require('crypto');

// ── Error codes ───────────────────────────────────────────────────────────────

const CODES = {
  VALID: 'VALID',
  ENVELOPE_MALFORMED: 'ENVELOPE_MALFORMED',
  TIMESTAMP_EXPIRED: 'TIMESTAMP_EXPIRED',
  NONCE_REUSED: 'NONCE_REUSED',
  SIGNATURE_INVALID: 'SIGNATURE_INVALID',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function contractError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Recompute the expected HMAC-SHA256 signature for an envelope.
 *
 * Canonical format: deliveryId|nonce|issuedAt|expiresAt|<json-payload>
 */
function computeSignature(envelope, secret) {
  const canonical = [
    envelope.deliveryId,
    envelope.nonce,
    envelope.issuedAt,
    envelope.expiresAt,
    JSON.stringify(envelope.payload),
  ].join('|');
  return `sha256=${crypto.createHmac('sha256', secret).update(canonical).digest('hex')}`;
}

/**
 * Constant-time comparison of two sha256=<hex> signature strings.
 * Returns false (not an error) when lengths differ.
 */
function sigsEqual(a, b) {
  try {
    const bufA = Buffer.from(a.replace(/^sha256=/, ''), 'hex');
    const bufB = Buffer.from(b.replace(/^sha256=/, ''), 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

// ── In-memory nonce store (default, test-safe) ────────────────────────────────

class InMemoryNonceStore {
  constructor() {
    this._seen = new Set();
  }

  /** Returns true if the nonce was consumed for the first time. */
  consume(nonce) {
    if (this._seen.has(nonce)) return false;
    this._seen.add(nonce);
    return true;
  }

  reset() {
    this._seen.clear();
  }
}

// ── Validator factory ─────────────────────────────────────────────────────────

/**
 * Create a validator bound to the given secret and nonce store.
 *
 * @param {string} secret       - HMAC-SHA256 signing secret.
 * @param {object} [nonceStore] - Object with `consume(nonce): boolean` method.
 *                                Defaults to an in-memory store.
 * @returns {{ validate, nonceStore }}
 */
function createValidator(secret, nonceStore) {
  const store = nonceStore || new InMemoryNonceStore();

  /**
   * Validate an auth envelope.
   *
   * @param {object}  envelope  - The auth envelope to validate.
   * @param {number} [nowEpoch] - Current time (Unix epoch seconds). Defaults
   *                              to Date.now()/1000. Injected in tests.
   * @returns {{ code: 'VALID' }} on success, never on failure.
   * @throws {Error}  with `.code` set to one of the CODES constants.
   */
  function validate(envelope, nowEpoch) {
    const now = nowEpoch != null ? nowEpoch : Math.floor(Date.now() / 1000);

    // ── 1. Structural check ───────────────────────────────────────────────────
    const required = ['deliveryId', 'nonce', 'issuedAt', 'expiresAt', 'signature'];
    for (const field of required) {
      if (envelope == null || !(field in envelope) || envelope[field] == null) {
        throw contractError(
          CODES.ENVELOPE_MALFORMED,
          `Auth envelope is missing required field: "${field}"`
        );
      }
    }

    // ── 2. Timestamp window ───────────────────────────────────────────────────
    const { issuedAt, expiresAt } = envelope;
    if (typeof issuedAt !== 'number' || typeof expiresAt !== 'number') {
      throw contractError(CODES.ENVELOPE_MALFORMED, 'issuedAt and expiresAt must be numbers');
    }
    if (now < issuedAt) {
      throw contractError(
        CODES.TIMESTAMP_EXPIRED,
        `Auth envelope is not yet valid: issuedAt=${issuedAt} is in the future (now=${now})`
      );
    }
    if (now > expiresAt) {
      throw contractError(
        CODES.TIMESTAMP_EXPIRED,
        `Auth envelope has expired: expiresAt=${expiresAt} < now=${now}`
      );
    }

    // ── 3. Nonce uniqueness ───────────────────────────────────────────────────
    if (!store.consume(envelope.nonce)) {
      throw contractError(
        CODES.NONCE_REUSED,
        `Nonce "${envelope.nonce}" has already been consumed`
      );
    }

    // ── 4. Signature verification ─────────────────────────────────────────────
    const expected = computeSignature(envelope, secret);
    if (!sigsEqual(expected, envelope.signature)) {
      throw contractError(
        CODES.SIGNATURE_INVALID,
        'Auth envelope signature does not match'
      );
    }

    return { code: CODES.VALID };
  }

  return { validate, nonceStore: store };
}

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = {
  CODES,
  createValidator,
  InMemoryNonceStore,
  computeSignature,
};
