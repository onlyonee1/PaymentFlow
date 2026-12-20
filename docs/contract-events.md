# Contract Events

This document gives a consumer-focused description of events emitted by PaymentFlow. For the machine-readable schema and field-level detail, see [`docs/contract-event-schema.md`](./contract-event-schema.md) and [`contracts/event-schema.json`](../contracts/event-schema.json).

---

## Payment Lifecycle Events

### `payment.saved`

**When:** A payment record was successfully written to the database after a Stellar transaction was matched to a student.

**Who cares:** Webhook dispatchers, receipt generators, reminder cancellers.

**Key fields:** `schoolId`, `studentId`, `txHash`, `amount`, `asset`, `status`, `feePaid`.

---

### `payment.verified`

**When:** A pending payment was polled against the Stellar Horizon API and its final status was determined.

**Who cares:** Dashboard live-update consumers, audit log pipelines.

**Key fields:** `txHash`, `status`, `verifiedAt`.

---

### `payment.disputed`

**When:** An admin or finance user opens a dispute on a payment.

**Who cares:** Dispute SLA trackers, finance dashboards, escalation services.

**Key fields:** `paymentId`, `disputeId`, `reason`, `openedAt`.

---

### `payment.refunded`

**When:** A refund is initiated for an overpaid or disputed payment.

**Who cares:** Reconciliation pipelines, audit log consumers.

**Key fields:** `paymentId`, `amount`, `refundTxHash`, `initiatedAt`.

---

## Contract Administration Events

These events are emitted by `backend/src/services/emergencyPauseService.js`. See [`docs/contract-emergency.md`](./contract-emergency.md) for the operational context.

### `contract.paused`

Emitted when an authorised role (pauser or admin) halts contract operations.

### `contract.unpaused`

Emitted when operations resume. The `cooldownWaited` field indicates whether a 5-minute cooldown was enforced (pauser-led) or waived (admin-led).

### `contract.upgraded`

Emitted when the admin deploys a new contract version.

---

## Consumer Guidance

- **Do not hardcode topic strings.** Import them from `contracts/event-schema.json` or reference the constants exported by the relevant service module.
- **Validate payloads.** Use the JSON schema in `contracts/event-schema.json` with a validator (e.g. `ajv`) to catch decoder drift early. The conformance tests in `tests/contractEventSchema.test.js` show how.
- **Handle unknown fields gracefully.** The schema may gain optional fields in minor versions. Decoders should ignore unknown keys rather than rejecting the event.
- **Report schema changes.** Any change to `contracts/event-schema.json` requires a changelog entry in `docs/contract-event-schema.md`.
