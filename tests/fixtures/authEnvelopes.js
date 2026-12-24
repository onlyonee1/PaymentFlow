'use strict';

/**
 * fixtures/authEnvelopes.js
 *
 * Deterministic test vectors for authorization replay protection (#904).
 *
 * Each vector describes an auth envelope and its expected contract outcome so
 * that replay-protection regressions are reproducible across toolchain
 * versions.  Vectors run in CI against the deployed testnet build via
 * tests/contractAuthorizationProperty.test.js.
 *
 * Envelope shape (mirrors the inbound webhook / payment-registry auth scheme):
 *   {
 *     deliveryId : string   – unique per transmission
 *     nonce      : string   – single-use token
 *     issuedAt   : number   – Unix epoch seconds (UTC)
 *     expiresAt  : number   – Unix epoch seconds (UTC)
 *     payload    : object   – arbitrary event data
 *     signature  : string   – 'sha256=<hex>' HMAC over canonical bytes
 *   }
 *
 * Expected outcomes (err.code values the contract must return):
 *   VALID              – accepted without error
 *   TIMESTAMP_EXPIRED  – issuedAt/expiresAt indicates the token is stale
 *   NONCE_REUSED       – the nonce was already consumed
 *   SIGNATURE_INVALID  – HMAC verification fails
 *   ENVELOPE_MALFORMED – required field missing or structurally invalid
 */

const crypto = require('crypto');

// Shared secret used for all HMAC signatures in these fixtures.
const FIXTURE_SECRET = 'fixture-secret-do-not-use-in-production';

// Stable epoch anchor so fixtures remain deterministic regardless of when
// they are run.  Tests that need to simulate "now" freeze time to this value.
const ANCHOR_EPOCH = 1_700_000_000; // 2023-11-14T22:13:20Z (UTC)
const TTL_SECONDS = 300;            // 5-minute validity window

/** Compute HMAC-SHA256 over a canonical string representation of the envelope. */
function sign(envelope, secret = FIXTURE_SECRET) {
  const canonical = [
    envelope.deliveryId,
    envelope.nonce,
    envelope.issuedAt,
    envelope.expiresAt,
    JSON.stringify(envelope.payload),
  ].join('|');
  return `sha256=${crypto.createHmac('sha256', secret).update(canonical).digest('hex')}`;
}

/** Build a minimal valid envelope, then apply overrides. */
function makeEnvelope(overrides = {}) {
  const base = {
    deliveryId: `delivery-${ANCHOR_EPOCH}-valid`,
    nonce: `nonce-${ANCHOR_EPOCH}-valid`,
    issuedAt: ANCHOR_EPOCH,
    expiresAt: ANCHOR_EPOCH + TTL_SECONDS,
    payload: { event: 'payment.confirmed', amount: 250 },
  };
  const merged = { ...base, ...overrides };
  merged.signature = sign(merged);
  return merged;
}

// ── Valid vector ──────────────────────────────────────────────────────────────

/**
 * A well-formed envelope issued at ANCHOR_EPOCH and not yet expired.
 * Verifying this envelope against ANCHOR_EPOCH (as "now") must succeed.
 */
const VALID = makeEnvelope();

// ── Expired vectors ───────────────────────────────────────────────────────────

/**
 * Envelope whose expiresAt is exactly one second before ANCHOR_EPOCH.
 * Any evaluator that uses ANCHOR_EPOCH as "now" must reject with TIMESTAMP_EXPIRED.
 */
const EXPIRED_BY_ONE_SECOND = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-expired-1s`,
  nonce: `nonce-${ANCHOR_EPOCH}-expired-1s`,
  issuedAt: ANCHOR_EPOCH - TTL_SECONDS - 1,
  expiresAt: ANCHOR_EPOCH - 1,
});

/**
 * Envelope from far in the past (issued and expired 24 hours before the anchor).
 */
const EXPIRED_FAR_PAST = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-expired-far`,
  nonce: `nonce-${ANCHOR_EPOCH}-expired-far`,
  issuedAt: ANCHOR_EPOCH - 86_400,
  expiresAt: ANCHOR_EPOCH - 86_400 + TTL_SECONDS,
});

/**
 * Envelope with issuedAt in the future (clock skew / pre-issued token).
 * Must also be rejected with TIMESTAMP_EXPIRED because it is not yet valid.
 */
const ISSUED_IN_FUTURE = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-future`,
  nonce: `nonce-${ANCHOR_EPOCH}-future`,
  issuedAt: ANCHOR_EPOCH + 600,
  expiresAt: ANCHOR_EPOCH + 600 + TTL_SECONDS,
});

// ── Nonce-reuse vectors ───────────────────────────────────────────────────────

/**
 * Two envelopes that share a nonce.  Submitting the first must succeed;
 * submitting the second (or any subsequent envelope with the same nonce)
 * must fail with NONCE_REUSED.
 *
 * The deliveryId differs — nonce reuse is detected independently of
 * delivery-ID deduplication.
 */
const NONCE_FIRST_USE = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-nonce-first`,
  nonce: `shared-nonce-${ANCHOR_EPOCH}`,
});

const NONCE_REUSED = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-nonce-second`,
  nonce: `shared-nonce-${ANCHOR_EPOCH}`,  // same nonce as above
});

/**
 * Cross-nonce vector: a valid envelope followed by another that reuses the
 * nonce but also carries a different payload.  The contract must reject on
 * the nonce check before it reaches payload validation.
 */
const CROSS_NONCE_DIFFERENT_PAYLOAD = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-cross-nonce`,
  nonce: `shared-nonce-${ANCHOR_EPOCH}`,  // same nonce as NONCE_FIRST_USE
  payload: { event: 'payment.failed', amount: 0 },
});

// ── Stale-auth vectors (nonce still fresh, but envelope is expired) ───────────

/**
 * An envelope whose timestamp window is stale but whose nonce has not been
 * seen.  The contract must reject with TIMESTAMP_EXPIRED before it reaches
 * nonce validation, ensuring expiry is checked first.
 */
const STALE_AUTH_FRESH_NONCE = makeEnvelope({
  deliveryId: `delivery-${ANCHOR_EPOCH}-stale-fresh-nonce`,
  nonce: `nonce-never-seen-${ANCHOR_EPOCH}`,
  issuedAt: ANCHOR_EPOCH - TTL_SECONDS - 1,
  expiresAt: ANCHOR_EPOCH - 1,
});

// ── Invalid signature vectors ─────────────────────────────────────────────────

/**
 * Valid envelope structure, but the signature was computed with the wrong key.
 */
const WRONG_KEY_SIGNATURE = (() => {
  const env = makeEnvelope({
    deliveryId: `delivery-${ANCHOR_EPOCH}-wrong-key`,
    nonce: `nonce-${ANCHOR_EPOCH}-wrong-key`,
  });
  // Overwrite the signature with one produced by a different key.
  env.signature = sign(env, 'wrong-secret-not-the-real-one');
  return env;
})();

/**
 * Valid envelope structure, but the signature field is completely garbled.
 */
const GARBLED_SIGNATURE = (() => {
  const env = makeEnvelope({
    deliveryId: `delivery-${ANCHOR_EPOCH}-garbled-sig`,
    nonce: `nonce-${ANCHOR_EPOCH}-garbled-sig`,
  });
  env.signature = 'sha256=not-valid-hex-at-all';
  return env;
})();

/**
 * Valid envelope where the payload was modified after signing.
 * The stored signature no longer matches the tampered payload.
 */
const TAMPERED_PAYLOAD = (() => {
  const env = makeEnvelope({
    deliveryId: `delivery-${ANCHOR_EPOCH}-tampered`,
    nonce: `nonce-${ANCHOR_EPOCH}-tampered`,
    payload: { event: 'payment.confirmed', amount: 250 },
  });
  // Tamper with the payload WITHOUT re-signing
  env.payload = { event: 'payment.confirmed', amount: 999_999 };
  return env;
})();

// ── Malformed vectors ─────────────────────────────────────────────────────────

/** Missing deliveryId field. */
const MISSING_DELIVERY_ID = (() => {
  const env = makeEnvelope({ deliveryId: `delivery-${ANCHOR_EPOCH}-no-id`, nonce: `nonce-${ANCHOR_EPOCH}-no-id` });
  delete env.deliveryId;
  return env;
})();

/** Missing nonce field. */
const MISSING_NONCE = (() => {
  const env = makeEnvelope({ deliveryId: `delivery-${ANCHOR_EPOCH}-no-nonce`, nonce: `nonce-${ANCHOR_EPOCH}-no-nonce` });
  delete env.nonce;
  return env;
})();

/** Missing issuedAt field. */
const MISSING_ISSUED_AT = (() => {
  const env = makeEnvelope({ deliveryId: `delivery-${ANCHOR_EPOCH}-no-iat`, nonce: `nonce-${ANCHOR_EPOCH}-no-iat` });
  delete env.issuedAt;
  return env;
})();

/** Missing signature field. */
const MISSING_SIGNATURE = (() => {
  const env = makeEnvelope({ deliveryId: `delivery-${ANCHOR_EPOCH}-no-sig`, nonce: `nonce-${ANCHOR_EPOCH}-no-sig` });
  delete env.signature;
  return env;
})();

/** Entirely empty object. */
const EMPTY_ENVELOPE = {};

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = {
  FIXTURE_SECRET,
  ANCHOR_EPOCH,
  TTL_SECONDS,
  sign,
  makeEnvelope,

  // Vectors
  VALID,
  EXPIRED_BY_ONE_SECOND,
  EXPIRED_FAR_PAST,
  ISSUED_IN_FUTURE,
  NONCE_FIRST_USE,
  NONCE_REUSED,
  CROSS_NONCE_DIFFERENT_PAYLOAD,
  STALE_AUTH_FRESH_NONCE,
  WRONG_KEY_SIGNATURE,
  GARBLED_SIGNATURE,
  TAMPERED_PAYLOAD,
  MISSING_DELIVERY_ID,
  MISSING_NONCE,
  MISSING_ISSUED_AT,
  MISSING_SIGNATURE,
  EMPTY_ENVELOPE,
};
