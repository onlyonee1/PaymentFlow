# Contract Event Schema

This document describes the stable event schema for all events emitted by PaymentFlow contracts. The machine-readable single source of truth lives in [`contracts/event-schema.json`](../contracts/event-schema.json).

> **Important:** When adding a new event or modifying an existing one, you must:
> 1. Update `contracts/event-schema.json`.
> 2. Add a sample fixture to `tests/fixtures/contractEventSamples.json`.
> 3. Add a changelog entry to this file (see [Changelog](#changelog) below).
>
> The build validates that every event emitted by the application is present in the schema. Consumer conformance tests decode all sample fixtures.

---

## Overview

Events follow a consistent envelope structure:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `event` / `topic` | string | yes | Identifies the event type (e.g. `payment.saved`). |
| All event-specific fields | varies | see per-event | Payload fields documented below. |

Topics are namespaced by domain: `payment.*` for payment lifecycle, `contract.*` for contract administration.

---

## Events

### `payment.saved`

Emitted after a payment record is successfully persisted to MongoDB.

**Source:** `backend/src/events/paymentEvents.js` via `transactionService.savePayment`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `_id` | string | yes | MongoDB document ID of the payment. |
| `schoolId` | string | yes | School that owns this payment. |
| `studentId` | string | yes | Student the payment is attributed to. |
| `amount` | string | yes | Decimal string (e.g. `"10.5000000"`). |
| `asset` | string | yes | Stellar asset code (e.g. `"XLM"`, `"USDC"`). |
| `txHash` | string | yes | Stellar transaction hash. |
| `memo` | string | yes | Transaction memo used to attribute the payment. |
| `status` | string | yes | `"confirmed"`, `"overpaid"`, or `"underpaid"`. |
| `confirmedAt` | string | no | ISO-8601 on-chain confirmation time. |
| `feePaid` | boolean | no | Whether the payment fully covers the owed fee. |
| `createdAt` | string | yes | ISO-8601 record creation time. |

---

### `payment.verified`

Emitted when a payment's on-chain status has been verified against the Stellar ledger.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `txHash` | string | yes | Stellar transaction hash. |
| `schoolId` | string | yes | School that owns this payment. |
| `studentId` | string | yes | Student the payment is attributed to. |
| `status` | string | yes | `"confirmed"` or `"failed"`. |
| `verifiedAt` | string | yes | ISO-8601 verification time. |

---

### `payment.disputed`

Emitted when a payment dispute is opened.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `paymentId` | string | yes | MongoDB ID of the disputed payment. |
| `schoolId` | string | yes | School that owns this payment. |
| `studentId` | string | yes | Student the payment is attributed to. |
| `disputeId` | string | yes | MongoDB ID of the dispute record. |
| `reason` | string | yes | Free-text reason for the dispute. |
| `openedAt` | string | yes | ISO-8601 dispute open time. |

---

### `payment.refunded`

Emitted when a payment refund is initiated.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `paymentId` | string | yes | MongoDB ID of the payment being refunded. |
| `schoolId` | string | yes | School that owns this payment. |
| `refundTxHash` | string | no | Stellar transaction hash of the refund. |
| `amount` | string | yes | Refund amount as a decimal string. |
| `initiatedAt` | string | yes | ISO-8601 refund initiation time. |

---

### `contract.paused`

Emitted when the contract is paused. See [docs/contract-emergency.md](./contract-emergency.md).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `performedBy` | string | yes | Identity of the caller. |
| `role` | string | yes | `"ROLE_PAUSER"` or `"ROLE_ADMIN"`. |
| `timestamp` | string | yes | ISO-8601 wall-clock time. |

---

### `contract.unpaused`

Emitted when the contract is unpaused.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `performedBy` | string | yes | Identity of the caller. |
| `role` | string | yes | `"ROLE_PAUSER"` or `"ROLE_ADMIN"`. |
| `cooldownWaited` | boolean | yes | Whether a cooldown was required and observed. |
| `timestamp` | string | yes | ISO-8601 wall-clock time. |

---

### `contract.upgraded`

Emitted when the contract is upgraded.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `performedBy` | string | yes | Identity of the caller. |
| `role` | string | yes | Must be `"ROLE_ADMIN"`. |
| `timestamp` | string | yes | ISO-8601 wall-clock time. |

---

## Adding a New Event

1. Add the event definition to `contracts/event-schema.json` under `"events"`.
2. Add at least one sample payload to `tests/fixtures/contractEventSamples.json`.
3. Ensure the emitting code uses the exact topic string defined in the schema.
4. Add a changelog entry below with the date and a description.
5. Run `node scripts/validate-event-schema.js` to confirm the schema is valid JSON and all fixture topics are present.

---

## Changelog

| Date | Version | Change |
|------|---------|--------|
| 2026-07-28 | 1.0.0 | Initial stable schema: `payment.saved`, `payment.verified`, `payment.disputed`, `payment.refunded`, `contract.paused`, `contract.unpaused`, `contract.upgraded`. Added machine-readable `contracts/event-schema.json`, fixture file, conformance tests, and build validator. (#909) |

---

## References

- [`contracts/event-schema.json`](../contracts/event-schema.json) — machine-readable schema (single source of truth)
- [`tests/fixtures/contractEventSamples.json`](../tests/fixtures/contractEventSamples.json) — sample event payloads for conformance tests
- [`tests/contractEventSchema.test.js`](../tests/contractEventSchema.test.js) — consumer conformance tests
- [`scripts/validate-event-schema.js`](../scripts/validate-event-schema.js) — build-time schema validator
- [docs/contract-events.md](./contract-events.md) — consumer-facing event descriptions
