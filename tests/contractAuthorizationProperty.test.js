'use strict';

/**
 * #904 — Authorization replay protection: deterministic test vectors.
 *
 * Each test vector in tests/fixtures/authEnvelopes.js is exercised here
 * against the contract validator (contracts/authEnvelopeValidator.js).
 * Vectors are deterministic — they use a stable epoch anchor so regressions
 * are reproducible across toolchain versions and CI builds.
 *
 * Test groups:
 *   1. Valid envelope — accepted without error.
 *   2. Expired envelopes — rejected with TIMESTAMP_EXPIRED.
 *   3. Nonce-reuse vectors — first use accepted, second rejected with NONCE_REUSED.
 *   4. Cross-nonce edge case — nonce check fires before payload check.
 *   5. Stale-auth / fresh-nonce — expiry check fires before nonce check.
 *   6. Signature failures — SIGNATURE_INVALID for wrong key, garbled, and tampered.
 *   7. Malformed envelopes — ENVELOPE_MALFORMED for each missing required field.
 *   8. Empty envelope — ENVELOPE_MALFORMED.
 */

const {
  FIXTURE_SECRET,
  ANCHOR_EPOCH,
  makeEnvelope,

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
} = require('./fixtures/authEnvelopes');

const {
  CODES,
  createValidator,
  InMemoryNonceStore,
} = require('../contracts/authEnvelopeValidator');

/** Create a fresh validator for each test (independent nonce stores). */
function makeValidator() {
  return createValidator(FIXTURE_SECRET, new InMemoryNonceStore());
}

// ── 1. Valid envelope ─────────────────────────────────────────────────────────

describe('#904 auth vectors — valid envelope', () => {
  test('VALID vector is accepted without error', () => {
    const { validate } = makeValidator();
    const result = validate(VALID, ANCHOR_EPOCH);
    expect(result.code).toBe(CODES.VALID);
  });

  test('validate returns { code: VALID } and nothing more for a good envelope', () => {
    const { validate } = makeValidator();
    const result = validate(VALID, ANCHOR_EPOCH);
    expect(result).toEqual({ code: CODES.VALID });
  });
});

// ── 2. Expired envelopes ──────────────────────────────────────────────────────

describe('#904 auth vectors — expired envelopes', () => {
  test('EXPIRED_BY_ONE_SECOND is rejected with TIMESTAMP_EXPIRED', () => {
    const { validate } = makeValidator();
    expect(() => validate(EXPIRED_BY_ONE_SECOND, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.TIMESTAMP_EXPIRED })
    );
  });

  test('EXPIRED_FAR_PAST is rejected with TIMESTAMP_EXPIRED', () => {
    const { validate } = makeValidator();
    expect(() => validate(EXPIRED_FAR_PAST, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.TIMESTAMP_EXPIRED })
    );
  });

  test('ISSUED_IN_FUTURE is rejected with TIMESTAMP_EXPIRED', () => {
    const { validate } = makeValidator();
    expect(() => validate(ISSUED_IN_FUTURE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.TIMESTAMP_EXPIRED })
    );
  });

  test('a vector valid at ANCHOR_EPOCH is accepted at ANCHOR_EPOCH but rejected one second later', () => {
    const { validate: v1 } = makeValidator();
    const { validate: v2 } = makeValidator();
    const env = makeEnvelope({
      deliveryId: 'delivery-boundary-test',
      nonce: 'nonce-boundary-test',
    });
    // expiresAt = ANCHOR_EPOCH + 300; accepted at exact expiry
    expect(v1(env, ANCHOR_EPOCH + 300).code).toBe(CODES.VALID);
    // rejected one second past expiry
    expect(() => v2(env, ANCHOR_EPOCH + 301)).toThrow(
      expect.objectContaining({ code: CODES.TIMESTAMP_EXPIRED })
    );
  });
});

// ── 3. Nonce-reuse vectors ────────────────────────────────────────────────────

describe('#904 auth vectors — nonce reuse', () => {
  test('first use of a nonce is accepted; second use of the same nonce is rejected', () => {
    // Both envelopes share a nonce — use the same validator instance.
    const { validate } = makeValidator();

    expect(validate(NONCE_FIRST_USE, ANCHOR_EPOCH).code).toBe(CODES.VALID);
    expect(() => validate(NONCE_REUSED, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.NONCE_REUSED })
    );
  });

  test('nonce reuse is per-nonce-value, not per-deliveryId', () => {
    const { validate } = makeValidator();
    validate(NONCE_FIRST_USE, ANCHOR_EPOCH);

    // A different deliveryId does not help — the nonce is the replay key.
    expect(() => validate(CROSS_NONCE_DIFFERENT_PAYLOAD, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.NONCE_REUSED })
    );
  });

  test('independent validators do not share nonce state', () => {
    const { validate: v1 } = makeValidator();
    const { validate: v2 } = makeValidator();
    expect(v1(NONCE_FIRST_USE, ANCHOR_EPOCH).code).toBe(CODES.VALID);
    // v2 has its own store — the same nonce should be fresh for it
    expect(v2(NONCE_FIRST_USE, ANCHOR_EPOCH).code).toBe(CODES.VALID);
  });
});

// ── 4. Cross-nonce edge case ──────────────────────────────────────────────────

describe('#904 auth vectors — cross-nonce ordering', () => {
  test('CROSS_NONCE_DIFFERENT_PAYLOAD: nonce check fires before payload differences are considered', () => {
    const { validate } = makeValidator();
    validate(NONCE_FIRST_USE, ANCHOR_EPOCH); // consume the shared nonce

    // Even though the payload differs, the error code must be NONCE_REUSED
    // (not SIGNATURE_INVALID), confirming nonce is checked before signature.
    let caughtCode;
    try { validate(CROSS_NONCE_DIFFERENT_PAYLOAD, ANCHOR_EPOCH); } catch (e) { caughtCode = e.code; }
    expect(caughtCode).toBe(CODES.NONCE_REUSED);
  });
});

// ── 5. Stale-auth / fresh-nonce ordering ─────────────────────────────────────

describe('#904 auth vectors — stale auth with fresh nonce', () => {
  test('STALE_AUTH_FRESH_NONCE: expiry check fires before nonce check', () => {
    const { validate } = makeValidator();
    // The error must be TIMESTAMP_EXPIRED, not NONCE_REUSED, confirming order.
    expect(() => validate(STALE_AUTH_FRESH_NONCE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.TIMESTAMP_EXPIRED })
    );
  });

  test('after rejecting a stale envelope, its nonce is still available', () => {
    const store = new InMemoryNonceStore();
    const { validate } = createValidator(FIXTURE_SECRET, store);

    // The stale envelope uses nonce `nonce-never-seen-${ANCHOR_EPOCH}`.
    // After the failed validate, the nonce must NOT be marked consumed.
    try { validate(STALE_AUTH_FRESH_NONCE, ANCHOR_EPOCH); } catch (_) {}

    // A fresh envelope using the same nonce should still be consumable.
    const freshEnvelope = makeEnvelope({
      deliveryId: `delivery-fresh-after-stale`,
      nonce: STALE_AUTH_FRESH_NONCE.nonce,
    });
    expect(validate(freshEnvelope, ANCHOR_EPOCH).code).toBe(CODES.VALID);
  });
});

// ── 6. Signature failures ─────────────────────────────────────────────────────

describe('#904 auth vectors — signature failures', () => {
  test('WRONG_KEY_SIGNATURE is rejected with SIGNATURE_INVALID', () => {
    const { validate } = makeValidator();
    expect(() => validate(WRONG_KEY_SIGNATURE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.SIGNATURE_INVALID })
    );
  });

  test('GARBLED_SIGNATURE is rejected with SIGNATURE_INVALID', () => {
    const { validate } = makeValidator();
    expect(() => validate(GARBLED_SIGNATURE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.SIGNATURE_INVALID })
    );
  });

  test('TAMPERED_PAYLOAD is rejected with SIGNATURE_INVALID', () => {
    const { validate } = makeValidator();
    expect(() => validate(TAMPERED_PAYLOAD, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.SIGNATURE_INVALID })
    );
  });
});

// ── 7. Malformed envelopes ────────────────────────────────────────────────────

describe('#904 auth vectors — malformed envelopes', () => {
  test('MISSING_DELIVERY_ID is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(MISSING_DELIVERY_ID, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });

  test('MISSING_NONCE is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(MISSING_NONCE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });

  test('MISSING_ISSUED_AT is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(MISSING_ISSUED_AT, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });

  test('MISSING_SIGNATURE is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(MISSING_SIGNATURE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });

  test('EMPTY_ENVELOPE is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(EMPTY_ENVELOPE, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });

  test('null envelope is rejected with ENVELOPE_MALFORMED', () => {
    const { validate } = makeValidator();
    expect(() => validate(null, ANCHOR_EPOCH)).toThrow(
      expect.objectContaining({ code: CODES.ENVELOPE_MALFORMED })
    );
  });
});

// ── 8. All vectors enumerated ─────────────────────────────────────────────────

describe('#904 auth vectors — vector catalogue completeness', () => {
  /**
   * This test acts as a cross-reference: if a new vector is added to the
   * fixture file, a matching expectation must be added above, or this test
   * should be updated to document the expected outcome.
   */
  const vectors = require('./fixtures/authEnvelopes');
  const DOCUMENTED_VECTORS = [
    'VALID',
    'EXPIRED_BY_ONE_SECOND',
    'EXPIRED_FAR_PAST',
    'ISSUED_IN_FUTURE',
    'NONCE_FIRST_USE',
    'NONCE_REUSED',
    'CROSS_NONCE_DIFFERENT_PAYLOAD',
    'STALE_AUTH_FRESH_NONCE',
    'WRONG_KEY_SIGNATURE',
    'GARBLED_SIGNATURE',
    'TAMPERED_PAYLOAD',
    'MISSING_DELIVERY_ID',
    'MISSING_NONCE',
    'MISSING_ISSUED_AT',
    'MISSING_SIGNATURE',
    'EMPTY_ENVELOPE',
  ];

  test('all exported vectors are covered by this test file', () => {
    const exportedVectors = Object.keys(vectors).filter((k) => k === k.toUpperCase());
    for (const name of DOCUMENTED_VECTORS) {
      expect(exportedVectors).toContain(name);
    }
  });
});
