# Contract Interface Versioning

## Overview

This document covers how the payment-registry contract interface versioning
works, with a focus on authorization envelope replay protection and how test
vectors track that scheme across toolchain versions.

## Authorization Envelope Schema

Every privileged action submitted to the payment-registry must be wrapped in
a signed authorization envelope.  The envelope schema is:

```
{
  deliveryId : string   // unique per transmission (UUID v4 recommended)
  nonce      : string   // single-use token; prevents replay of the same auth
  issuedAt   : number   // Unix epoch seconds (UTC)
  expiresAt  : number   // Unix epoch seconds (UTC)
  payload    : object   // arbitrary event/action data
  signature  : string   // 'sha256=<hex>' HMAC-SHA256 over canonical bytes
}
```

### Canonical Signing Input

The HMAC-SHA256 is computed over the pipe-delimited concatenation:

```
deliveryId|nonce|issuedAt|expiresAt|<JSON.stringify(payload)>
```

Payload is always serialised with `JSON.stringify` (no extra whitespace).

### Validation Order

The validator (`contracts/authEnvelopeValidator.js`) applies checks in this
order so callers receive the most actionable error first:

| Step | Check | Error Code |
| --- | --- | --- |
| 1 | All required fields present | `ENVELOPE_MALFORMED` |
| 2 | `issuedAt ≤ now ≤ expiresAt` | `TIMESTAMP_EXPIRED` |
| 3 | Nonce not previously consumed | `NONCE_REUSED` |
| 4 | HMAC-SHA256 signature matches | `SIGNATURE_INVALID` |

If all checks pass, `validate()` returns `{ code: 'VALID' }`.

## Replay Protection Test Vectors

Deterministic test vectors live in `tests/fixtures/authEnvelopes.js`.  Each
vector is a fully-formed envelope (or intentionally broken one) paired with
the expected error code.

| Vector Constant | Expected Outcome | Description |
| --- | --- | --- |
| `VALID` | `VALID` | Well-formed, within window, unseen nonce, correct signature |
| `EXPIRED_BY_ONE_SECOND` | `TIMESTAMP_EXPIRED` | expiresAt = now−1 |
| `EXPIRED_FAR_PAST` | `TIMESTAMP_EXPIRED` | Issued 24 hours before anchor |
| `ISSUED_IN_FUTURE` | `TIMESTAMP_EXPIRED` | issuedAt 10 minutes ahead of anchor |
| `NONCE_FIRST_USE` | `VALID` (first) | First use of a shared nonce |
| `NONCE_REUSED` | `NONCE_REUSED` (second) | Same nonce as `NONCE_FIRST_USE` |
| `CROSS_NONCE_DIFFERENT_PAYLOAD` | `NONCE_REUSED` | Different payload, same nonce |
| `STALE_AUTH_FRESH_NONCE` | `TIMESTAMP_EXPIRED` | Stale window; nonce is fresh |
| `WRONG_KEY_SIGNATURE` | `SIGNATURE_INVALID` | Signed with a different key |
| `GARBLED_SIGNATURE` | `SIGNATURE_INVALID` | Signature field is not valid hex |
| `TAMPERED_PAYLOAD` | `SIGNATURE_INVALID` | Payload modified after signing |
| `MISSING_DELIVERY_ID` | `ENVELOPE_MALFORMED` | Required field absent |
| `MISSING_NONCE` | `ENVELOPE_MALFORMED` | Required field absent |
| `MISSING_ISSUED_AT` | `ENVELOPE_MALFORMED` | Required field absent |
| `MISSING_SIGNATURE` | `ENVELOPE_MALFORMED` | Required field absent |
| `EMPTY_ENVELOPE` | `ENVELOPE_MALFORMED` | Empty object `{}` |

All vectors use a stable `ANCHOR_EPOCH` (Unix epoch `1700000000`) so results
are identical regardless of when the tests run.

## Running Vectors in CI

The vectors are exercised by `tests/contractAuthorizationProperty.test.js`,
which is included in the standard Jest test run:

```bash
npx jest tests/contractAuthorizationProperty.test.js
```

No network access or database connection is required; all state is in-memory.

## Adding Vectors for a New Auth Scheme

When the authorization scheme changes (e.g. switching from HMAC-SHA256 to
asymmetric signatures):

1. Add new vector constants to `tests/fixtures/authEnvelopes.js` using the
   new signing function.
2. Add corresponding test cases in `tests/contractAuthorizationProperty.test.js`
   asserting the expected error code.
3. Update the **Validation Order** table and **Authorization Envelope Schema**
   section above to reflect the new scheme.
4. The `'vector catalogue completeness'` test at the bottom of the property
   test file lists all known vector names; add new names there to keep it
   current.

## Nonce Store

The validator accepts an injected nonce store implementing `consume(nonce):
boolean`.  The default `InMemoryNonceStore` is suitable for unit tests.
Production deployments should substitute a Redis-backed or MongoDB-backed store
to share nonce state across replicas (see `InboundWebhookNonce` model for the
existing pattern).
