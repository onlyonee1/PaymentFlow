# Payment Lifecycle State Machine

> **Related documents**: [Webhook Integration Guide](webhooks.md) · [Idempotency](idempotency-payment-verification.md) · [Authorization Matrix](authorization-matrix.md)
>
> **OpenAPI reference**: `GET /api/docs.json` — all payment endpoints include `status` in their response schemas.

This document is the integration contract for payment lifecycle states. PaymentFlow exposes two related state machines on a payment record:

1. `status` is the business and administrative status returned by payment APIs.
2. `confirmationState` is the on-chain finality state used by polling and reconciliation. `confirmationStatus` is its legacy three-value projection.

They are intentionally separate. A payment can have `status: SUCCESS` while its confirmation state is still `detected`, `pending`, `confirmed`, or `finalized`; a suspicious payment can retain `status: SUCCESS` while its confirmation state becomes `failed` and its legacy confirmation status becomes `failed`. Integrators should use the field that matches their decision.

The canonical definitions are implemented in [`backend/src/constants/paymentStatus.js`](../backend/src/constants/paymentStatus.js), [`backend/src/services/paymentTransitionService.js`](../backend/src/services/paymentTransitionService.js), [`backend/src/services/paymentConfirmationStateMachine.js`](../backend/src/services/paymentConfirmationStateMachine.js), [`backend/src/controllers/dispute.controller.js`](../backend/src/controllers/dispute.controller.js), and [`backend/src/services/underpaidReconciliationService.js`](../backend/src/services/underpaidReconciliationService.js). All diagrams below are maintained in-repo as plain-text Mermaid (`stateDiagram-v2`) source — never as opaque image binaries — so diffs remain reviewable in pull requests. See the [Test Coverage Appendix](#appendix-test-coverage-matrix) for the full state-to-test mapping.

## State Diagrams

### 1. Business status (`payment.status`)

```mermaid
stateDiagram-v2
    [*] --> PENDING: Payment detected or intent matched (stellarService / paymentController)
    [*] --> SUCCESS: Direct verified sync (stellarService)
    [*] --> INVALID: Structural validation failure (stellarService)

    PENDING --> SUBMITTED: XDR submission begins (stellarService / paymentController)
    PENDING --> FAILED: Admin failure or permanent error (paymentTransitionService)

    SUBMITTED --> SUCCESS: Ledger finality confirmed (stellarService.pollForLedgerInclusion)
    SUBMITTED --> FAILED: FINALITY_TIMEOUT or TX_FAILED_ON_CHAIN (stellarService / paymentTransitionService)

    SUCCESS --> DISPUTED: Dispute opened or admin status update (dispute.controller / paymentTransitionService)
    SUCCESS --> REFUNDED: Admin refund completed (paymentAdminController / paymentTransitionService)
    SUCCESS --> FAILED: Invalidation or reconciliation failure (paymentTransitionService)

    DISPUTED --> REFUNDED: Dispute upheld / admin refund (dispute.controller / paymentTransitionService)
    DISPUTED --> SUCCESS: Dispute rejected / balance restored (dispute.controller._syncPaymentStatus)
    DISPUTED --> FAILED: Admin override failure (paymentTransitionService)

    FAILED --> SUCCESS: Audited admin correction (paymentTransitionService, adminOverride)
    FAILED --> DISPUTED: Audited admin escalation (paymentTransitionService, adminOverride)

    INVALID --> [*]
    REFUNDED --> [*]
```

The poller and verification path may create a valid on-chain payment directly as `SUCCESS`; they do not have to persist the `PENDING -> SUBMITTED -> SUCCESS` submission path first.

### 2. Dispute & student hold lifecycle (`Dispute.status` + `Student.disputeHold`)

Opening a dispute sets `Student.disputeHold = true` (which suppresses automated fee reminders in `reminderService.js`), moves the linked payment to `DISPUTED`, and excludes the payment from `student.totalPaid`. Transitioning between `open` and `under_review` is an idempotent no-op on `payment.status` because both map to `DISPUTED`.

```mermaid
stateDiagram-v2
    [*] --> open: POST /api/disputes sets disputeHold=true and syncs payment to DISPUTED (dispute.controller.flagDispute)

    open --> under_review: Admin starts review / payment sync no-op (dispute.controller.resolveDispute)
    under_review --> open: Admin returns to open / payment sync no-op (dispute.controller.resolveDispute)

    open --> resolved: Dispute upheld / payment synced to REFUNDED & hold lifted (dispute.controller.resolveDispute)
    under_review --> resolved: Dispute upheld / payment synced to REFUNDED & hold lifted (dispute.controller.resolveDispute)

    open --> rejected: Dispute denied / payment synced to SUCCESS & balance + reminders restored (dispute.controller.resolveDispute)
    under_review --> rejected: Dispute denied / payment synced to SUCCESS & balance + reminders restored (dispute.controller.resolveDispute)

    resolved --> open: Audited re-open / payment synced to DISPUTED & disputeHold=true (dispute.controller.resolveDispute)
    rejected --> open: Audited re-open / payment synced to DISPUTED & disputeHold=true (dispute.controller.resolveDispute)
```

> **Hold suppression rule:** While `Student.disputeHold === true`, `reminderService.processReminders` skips the student (no email or SMS sent). When the last active dispute reaches a terminal state (`resolved` or `rejected`), `dispute.controller.js` lifts `disputeHold` (`holdLifted: true` in SSE/webhook payloads) and recalculates the student's balance via `studentBalanceUpdater.js`.

### 3. Partial payment & underpaid reconciliation (`feeValidationStatus` + `underpaidReconciliation.status`)

When a confirmed on-chain payment is less than the expected fee (or cumulative payments toward a student/plan remain below the fee), `stellarService.js` classifies `feeValidationStatus` as `partial` or `underpaid` while keeping `payment.status = SUCCESS`. Downstream partial-credit or refund resolution is tracked separately on `payment.underpaidReconciliation.status`.

```mermaid
stateDiagram-v2
    [*] --> fee_evaluated: Cumulative payment vs fee checked (stellarService.syncPaymentsForSchool)

    fee_evaluated --> valid: Cumulative amount equals expected fee (stellarService)
    fee_evaluated --> overpaid: Cumulative amount exceeds fee / excessAmount recorded (stellarService)
    fee_evaluated --> partial: Cumulative amount < fee / underpaidReconciliation=pending (stellarService)
    fee_evaluated --> underpaid: Single payment < expected fee / underpaidReconciliation=pending (stellarService)

    state "Underpaid Reconciliation (underpaidReconciliation.status)" as recon {
        [*] --> pending: Awaiting admin or payment-plan decision (stellarService)
        pending --> partial_credited: Admin applies partial credit to student balance (underpaidReconciliationService.applyPartialCredit)
        pending --> refund_initiated: Admin initiates return of underpaid funds (underpaidReconciliationService.initiateUnderpaidRefund)
        refund_initiated --> refund_completed: On-chain refund txHash recorded (underpaidReconciliationService.completeUnderpaidRefund)
        partial_credited --> [*]
        refund_completed --> [*]
    }

    partial --> recon
    underpaid --> recon
```

### 4. Payment intent & expired intent branch (`PaymentIntent.status`)

Payment intents capture expected student fee memos before on-chain settlement. Expiry is bookkeeping only — if a parent submits a valid Stellar transaction after `expiresAt`, `stellarService.js` still matches the memo and credits the student's balance instead of dropping funds.

```mermaid
stateDiagram-v2
    [*] --> pending: POST /api/payments/intent creates memo & expiresAt (paymentController.createPaymentIntent)

    pending --> completed: Matching payment confirmed & recorded (paymentTransitionService / stellarService)
    pending --> expired: Clock passes expiresAt or scheduled sweep (paymentIntentModel / paymentController)
    expired --> late_settlement: Valid on-chain tx arrives after expiry / payment still credited as SUCCESS (stellarService)
    pending --> purged: MongoDB TTL index removes abandoned intent after PAYMENT_INTENT_TTL_SECONDS (MongoDB TTL / migration 006)
    expired --> purged: MongoDB TTL index removes expired intent after PAYMENT_INTENT_TTL_SECONDS (MongoDB TTL / migration 006)

    completed --> [*]
    late_settlement --> [*]
    purged --> [*]
```

### 5. On-chain confirmation and finality (`confirmationState`)

With the configured `CONFIRMATION_THRESHOLD` and `FINALIZATION_THRESHOLD` (owned by `paymentConfirmationStateMachine.js` and driven by `stellarService.js` / `transactionPollingService.js`):

```mermaid
stateDiagram-v2
    [*] --> detected: Transaction observed or ledger unknown (stellarService)
    detected --> pending: Ledger depth >= 1 (paymentConfirmationStateMachine)
    pending --> confirmed: Ledger depth >= CONFIRMATION_THRESHOLD (paymentConfirmationStateMachine)
    confirmed --> finalized: Ledger depth >= FINALIZATION_THRESHOLD (paymentConfirmationStateMachine)
    detected --> confirmed: First observation already >= CONFIRMATION_THRESHOLD (paymentConfirmationStateMachine)
    detected --> finalized: First observation already >= FINALIZATION_THRESHOLD (paymentConfirmationStateMachine)
    pending --> finalized: Poll skips intermediate depth (paymentConfirmationStateMachine)
    detected --> failed: Suspicious or invalid signal (paymentConfirmationStateMachine)
    pending --> failed: Suspicious or invalid signal (paymentConfirmationStateMachine)
    confirmed --> failed: Suspicious signal after confirmation (paymentConfirmationStateMachine)
    finalized --> [*]
    failed --> [*]
```

`detected`, `pending`, and `confirmed` are non-terminal. `finalized` and `failed` are terminal in this state machine. Re-polling is idempotent and cannot regress a state or move a terminal state.

## API-Visible Statuses

### `payment.status`

These are the canonical uppercase values in payment API responses and the `Payment` model enum.

| Status | Meaning | Typical entry | Allowed next states |
| --- | --- | --- | --- |
| `PENDING` | Payment record exists but submission or processing has not begun. | New payment record or payment intent matching. | `FAILED` by an admin path; `SUBMITTED` when an XDR submission begins. |
| `SUBMITTED` | An XDR submission or processing attempt has started. | `submitTransaction`. | `SUCCESS` after successful submission; `FAILED` after a failed submission or admin action. |
| `SUCCESS` | Payment was accepted/recorded as a valid payment. | Successful submission, verification, or Stellar sync. | `DISPUTED` or `REFUNDED` through an audited admin transition. |
| `FAILED` | Payment processing failed or a permanent failure was recorded. | Failed XDR submission, permanent verification error, or admin action. | No normal transition. An audited admin override may move it to `SUCCESS` or `DISPUTED`; it cannot move directly to `PENDING` or `REFUNDED`. |
| `DISPUTED` | Payment is under an administrative or parent dispute workflow. | Admin status update or dispute resolution workflow. | `REFUNDED` through an audited admin transition. |
| `REFUNDED` | Payment has been refunded. | Admin/refund workflow. | None. This is terminal for `payment.status`. |
| `INVALID` | Payment is structurally invalid and must not be credited. | Invalid payment handling or legacy data. | None. Treat as terminal. |

The admin status endpoint uses the wider transition table and requires a reason. Successful transitions are audited. A request for an unlisted edge returns `400 INVALID_TRANSITION`; missing status/reason returns `400 VALIDATION_ERROR`; unknown payments return `404 NOT_FOUND`.

### Confirmation fields

| Field | API values | Meaning |
| --- | --- | --- |
| `confirmationState` | `detected`, `pending`, `confirmed`, `finalized`, `failed` | Fine-grained finality state. New records default to `detected`. |
| `confirmationStatus` | `pending_confirmation`, `confirmed`, `failed` | Legacy projection: `detected`/`pending` map to `pending_confirmation`; `confirmed`/`finalized` map to `confirmed`; `failed` maps to `failed`. |

The balance, receipt, and finality paths treat `confirmed` and `finalized` as confirmed-or-above. A suspicious signal can force `confirmationState: failed` from any non-terminal confirmation state, including `confirmed`; it does not automatically rewrite the separate business `status` field.

### Related payment API statuses

These fields are returned by payment-related endpoints but are not transitions of `payment.status`.

| Field | Values | Lifecycle meaning |
| --- | --- | --- |
| Payment intent `status` | `pending`, `completed`, `expired` | `pending` is usable for submission; `completed` is matched to a recorded payment; `expired` is bookkeeping and does not block crediting when a valid transaction arrives. |
| `feeValidationStatus` | `valid`, `underpaid`, `overpaid`, `partial`, `unknown` | Financial classification of the payment or cumulative student payments, not a payment lifecycle state. |
| `underpaidReconciliation.status` | `pending`, `partial_credited`, `refund_initiated`, `refund_completed` | Nested workflow for an underpaid payment. It does not replace `payment.status` or `confirmationState`. |

## Transition Rules

### Canonical business status table

The normal table is used by model saves without an admin override. The admin table is used by the authenticated admin status endpoint and by audited workflows that set `$locals.adminOverride = true`.

| From | Normal path | Admin path | Notes |
| --- | --- | --- | --- |
| `PENDING` | `SUBMITTED`, `FAILED` | `SUBMITTED`, `FAILED` | There is no reset to `PENDING`. |
| `SUBMITTED` | `SUCCESS`, `FAILED` | `SUCCESS`, `FAILED` | Ledger-finality polling advances `SUBMITTED` to `SUCCESS` or `FAILED`; stuck submissions are re-queued without changing status. |
| `SUCCESS` | `DISPUTED`, `REFUNDED`, `FAILED` | `DISPUTED`, `REFUNDED`, `FAILED` | Success is not terminal in the backend business state machine. |
| `FAILED` | none | `SUCCESS`, `DISPUTED` | Corrections require explicit audit context (`adminOverride: true`). No direct refund or reset. |
| `DISPUTED` | none | `SUCCESS`, `REFUNDED`, `FAILED` | Dispute upheld -> `REFUNDED`; dispute rejected -> `SUCCESS` (restores student balance); all require `adminOverride: true`. |
| `REFUNDED` | none | none | Terminal for normal payment status transitions (re-opening a resolved dispute updates payment status via `dispute.controller._syncPaymentStatus`). |
| `INVALID` | none | none | Terminal; no recovery edge is defined. |

A same-status save is a no-op. Any edge absent from the applicable table is invalid, even if the target value is a valid status. The model pre-save hook is the persistence backstop, so bypassing the controller does not make an unlisted edge valid.

### Confirmation state table

| From | Allowed next states | Rule |
| --- | --- | --- |
| `detected` | `pending`, `confirmed`, `finalized`, `failed` | First observation may skip ahead when ledger depth is already sufficient. |
| `pending` | `confirmed`, `finalized`, `failed` | A poll may skip `confirmed` if it observes finality directly. |
| `confirmed` | `finalized`, `failed` | A suspicious signal can invalidate a previously confirmed observation. |
| `finalized` | none | Terminal and never regresses. |
| `failed` | none | Terminal and never re-enters confirmation. |

The resolver rejects unknown target states, treats a missing current state as `detected`, and returns an unchanged result for same-state or lower-ranked targets. The only exception to the rank rule is the `failed` escape from a non-terminal state.

## Retry Behavior

Retries operate on processing jobs and do not create extra payment records or loosen status-transition rules.

1. **Transient verification failure:** `verifyPayment` returns `202` with `status: queued_for_retry` and persists a retry job. The payment may not yet exist, or an existing payment remains unchanged.
2. **Durability first:** a `PendingVerification` record is written to MongoDB before the Redis/BullMQ enqueue. If Redis is unavailable, MongoDB recovery re-queues `pending` or `processing` jobs later.
3. **Backoff:** the BullMQ retry queue uses exponential backoff with configured maximum attempts, delay, multiplier, and jitter. The MongoDB fallback uses the same transient/permanent error classification contract.
4. **Permanent failure:** errors such as failed on-chain transactions, missing memo, invalid destination/asset, duplicate transaction, invalid hash, and transaction-not-found are not retried. The job is marked dead or moved to the dead-letter queue, and verification may persist a `FAILED` payment record.
5. **Interrupted work:** graceful-shutdown interruption resets the processing job to `pending`; it is not a payment failure and is eligible for startup recovery.
6. **Stuck submitted payments:** payments remaining `SUBMITTED` longer than the reconciliation threshold are re-queued. Re-queuing does not change their business status.
7. **Idempotency:** duplicate transaction hashes are rejected as `DUPLICATE_TX` and handled as an already-processed result. Retries must not double-credit a student or create a second payment.

Retrying a job is not the same as changing `FAILED` to `SUCCESS`. Only an authenticated, audited admin correction can make that business-status transition.

## Reconciliation Guidance

- Use `payment.status` for business workflow, disputes, refunds, and administrative actions.
- Use `confirmationState` for on-chain depth and finality. Re-poll until `confirmed` for balance/receipt decisions and until `finalized` when practical irreversibility is required.
- Use `confirmationStatus` only when integrating with legacy consumers; do not infer `finalized` from it because both `confirmed` and `finalized` map to `confirmed`.
- Treat `finalized`, `REFUNDED`, and `INVALID` as terminal in their respective state machines. Do not write an ad hoc reset transition.
- A `FAILED` business status requires manual investigation. An admin may correct it only to `SUCCESS` or `DISPUTED`, with an audit reason. A confirmation-state `failed` value is terminal and cannot be manually advanced by the confirmation resolver.
- For suspected missing or delayed payments, inspect the transaction hash, `PendingVerification` job state, retry/dead-letter state, `confirmationState`, and reconciliation logs before creating a manual record.
- For underpaid payments, follow the separate credit/refund workflow. Do not use `payment.status` or `confirmationState` to represent partial credit progress.

## Implementation References

- Canonical business statuses and transitions: [`backend/src/constants/paymentStatus.js`](../backend/src/constants/paymentStatus.js)
- Confirmation state machine: [`backend/src/services/paymentConfirmationStateMachine.js`](../backend/src/services/paymentConfirmationStateMachine.js)
- Payment model validation: [`backend/src/models/paymentModel.js`](../backend/src/models/paymentModel.js)
- Verification and sync paths: [`backend/src/controllers/paymentController.js`](../backend/src/controllers/paymentController.js) and [`backend/src/services/stellarService.js`](../backend/src/services/stellarService.js)
- Retry classification: [`backend/src/services/retryContract.js`](../backend/src/services/retryContract.js)
- Stuck-payment reconciliation: [`backend/src/services/stuckPaymentReconciliation.js`](../backend/src/services/stuckPaymentReconciliation.js)
- Confirmation state tests: [`backend/tests/paymentConfirmationStateMachine.test.js`](../backend/tests/paymentConfirmationStateMachine.test.js)
- Business transition tests: [`tests/paymentModelTransition.test.js`](../tests/paymentModelTransition.test.js), [`tests/updatePaymentStatus.test.js`](../tests/updatePaymentStatus.test.js), and [`backend/tests/issue1029-failedStatusRecovery.test.js`](../backend/tests/issue1029-failedStatusRecovery.test.js)

---

## State Descriptions

### Business Status States (`payment.status`)

#### `PENDING`

| Property | Value |
|----------|-------|
| **Meaning** | Payment record exists but processing has not started |
| **Typical duration** | Milliseconds to minutes (until polling/sync picks up the transaction) |
| **Possible next states** | `SUBMITTED`, `FAILED` |
| **Entry events** | New payment record created; payment intent matched to an on-chain transaction |
| **Side effects** | None; no webhook fired until a transition out of PENDING |

#### `SUBMITTED`

| Property | Value |
|----------|-------|
| **Meaning** | An XDR submission or processing attempt has started |
| **Typical duration** | Seconds to minutes (Stellar confirms within 3–5 seconds on average) |
| **Possible next states** | `SUCCESS`, `FAILED` |
| **Entry events** | `submitTransaction` called for the payment's XDR |
| **Side effects** | `payment.pending` webhook fired to registered endpoints |

#### `SUCCESS`

| Property | Value |
|----------|-------|
| **Meaning** | Payment confirmed and credited to the student's balance |
| **Typical duration** | Terminal for most payments; may transition via admin action |
| **Possible next states** | `DISPUTED`, `REFUNDED` |
| **Entry events** | Successful XDR submission; Stellar sync verification; manual admin correction from `FAILED` |
| **Side effects** | Student balance updated; `payment.confirmed` webhook fired; receipt generated; SSE event emitted; audit log entry written |

#### `FAILED`

| Property | Value |
|----------|-------|
| **Meaning** | Payment processing failed — permanent error recorded |
| **Typical duration** | Terminal unless corrected by an admin |
| **Possible next states** | `SUCCESS` (admin correction), `DISPUTED` (admin escalation) |
| **Entry events** | Failed XDR submission; bad destination/asset/memo; admin manual failure; verification exhausted retries |
| **Side effects** | `payment.failed` webhook fired; retry job moved to dead-letter queue; audit log entry written |

> Transient failures go to the retry queue — the payment status stays `SUBMITTED` or `PENDING` until retries are exhausted or a permanent error is identified.

#### `DISPUTED`

| Property | Value |
|----------|-------|
| **Meaning** | Payment is under an administrative or parent dispute workflow |
| **Typical duration** | Hours to days (72-hour SLA default before auto-escalation) |
| **Possible next states** | `REFUNDED` |
| **Entry events** | Admin marks payment as disputed; dispute form submitted |
| **Side effects** | Dispute record created; `payment.suspicious` webhook may fire; audit log entry written; SLA timer starts |

#### `REFUNDED`

| Property | Value |
|----------|-------|
| **Meaning** | Payment has been refunded to the payer |
| **Typical duration** | Terminal |
| **Possible next states** | None (terminal) |
| **Entry events** | Admin processes refund; dispute resolved via refund |
| **Side effects** | `payment.refunded` webhook fired; student balance adjusted; refund record created; audit log entry written |

#### `INVALID`

| Property | Value |
|----------|-------|
| **Meaning** | Payment is structurally invalid (missing memo, wrong destination, etc.) |
| **Typical duration** | Terminal |
| **Possible next states** | None (terminal) |
| **Entry events** | Missing student memo; invalid Stellar destination; unknown asset |
| **Side effects** | No balance update; no webhook fired; audit log entry written |

---

## Transition Event & Condition Reference

Every state transition below lists its exact trigger, **owning service**, preconditions, and side effects across all five lifecycle state machines.

### Business status transitions (`payment.status`)

| From | To | Triggering Event | Owning Service | Conditions | Side Effects |
| --- | --- | --- | --- | --- | --- |
| *(new record)* | `PENDING` | Payment intent matched or transaction detected on-chain | `stellarService.js` / `paymentController.js` | Valid transaction hash; school wallet match | None |
| `PENDING` | `SUBMITTED` | XDR submission initiated | `stellarService.js` / `paymentController.js` | Valid signed XDR available | `payment.pending` webhook |
| `PENDING` | `FAILED` | Admin manually fails stuck payment or permanent error | `paymentTransitionService.js` | Admin auth + audit reason (or permanent error code) | `payment.failed` webhook; DLQ entry; audit log |
| `SUBMITTED` | `SUCCESS` | Ledger finality polling confirms inclusion | `stellarService.js` (`pollForLedgerInclusion`) / `paymentTransitionService.js` | Transaction confirmed on-chain within `FINALITY_POLL_TIMEOUT_MS` | Balance updated; `payment.confirmed` webhook; receipt created; SSE event; intent marked `completed` |
| `SUBMITTED` | `FAILED` | Submission permanently fails or finality times out | `stellarService.js` / `paymentTransitionService.js` | `TX_FAILED_ON_CHAIN`, `FINALITY_TIMEOUT`, or `STELLAR_NETWORK_ERROR` | `payment.failed` webhook; `suspicionReason` recorded; audit log |
| `SUCCESS` | `DISPUTED` | Dispute opened or admin marks payment disputed | `dispute.controller.js` / `paymentTransitionService.js` | Active payment in school; no duplicate active dispute | Dispute record created; `Student.disputeHold = true`; balance recalculated; audit log |
| `SUCCESS` | `REFUNDED` | Admin processes refund | `paymentAdminController.js` / `paymentTransitionService.js` | Admin auth + two-operator review + refund reason | Refund record; balance adjusted; `payment.refunded` webhook; audit log |
| `DISPUTED` | `REFUNDED` | Dispute resolved (`resolved`) or admin refunds | `dispute.controller.js` (`_syncPaymentStatus`) / `paymentTransitionService.js` | `adminOverride: true` + resolution notes | Hold lifted if no other open disputes; refund record; `payment.refunded` + `dispute.*` webhook |
| `DISPUTED` | `SUCCESS` | Dispute denied (`rejected`) | `dispute.controller.js` (`_syncPaymentStatus`) | `adminOverride: true` + resolution notes | `Student.disputeHold` lifted; student `totalPaid`/`feePaid` restored via `studentBalanceUpdater.js` |
| `DISPUTED` | `FAILED` | Admin invalidates disputed payment | `paymentTransitionService.js` | `adminOverride: true` + audit reason | Audit log; balance remains excluded |
| `FAILED` | `SUCCESS` | Admin corrects wrongly-failed payment | `paymentTransitionService.js` | Admin auth + audit reason + `adminOverride: true` | Balance updated; audit log (correction noted) |
| `FAILED` | `DISPUTED` | Admin escalates failed payment for investigation | `paymentTransitionService.js` | Admin auth + audit reason + `adminOverride: true` | Dispute record; audit log |

### Dispute & hold transitions (`Dispute.status` & `Student.disputeHold`)

| From | To | Triggering Event | Owning Service | Conditions | Side Effects |
| --- | --- | --- | --- | --- | --- |
| *(none)* | `open` | `POST /api/disputes` | `dispute.controller.js` (`flagDispute`) | Payment exists; no active `open`/`under_review` dispute | Sets `Student.disputeHold = true` (blocks `reminderService.js`); syncs payment to `DISPUTED`; emits `dispute.created` SSE/webhook |
| `open` | `under_review` | Admin moves dispute into active review | `dispute.controller.js` (`resolveDispute`) | Authenticated admin + note | Idempotent no-op on `payment.status` (remains `DISPUTED`); `disputeHold` stays `true`; audit log |
| `under_review` | `open` | Admin returns dispute to `open` | `dispute.controller.js` (`resolveDispute`) | Authenticated admin + note | Idempotent no-op on `payment.status` (remains `DISPUTED`); audit log |
| `open` / `under_review` | `resolved` | Admin upholds dispute | `dispute.controller.js` (`resolveDispute`) | Authenticated admin + resolution note | Syncs payment to `REFUNDED`; lifts `Student.disputeHold`; recalculates balance; emits `dispute.resolved` (`holdLifted: true`) |
| `open` / `under_review` | `rejected` | Admin rejects dispute | `dispute.controller.js` (`resolveDispute`) | Authenticated admin + resolution note | Syncs payment to `SUCCESS`; lifts `Student.disputeHold`; restores student balance & reminder eligibility |
| `resolved` / `rejected` | `open` | Admin re-opens closed dispute with new evidence | `dispute.controller.js` (`resolveDispute`) | Authenticated admin + reason | Syncs payment to `DISPUTED`; re-enables `Student.disputeHold = true`; recalculates balance |

### Partial payment & underpaid reconciliation transitions (`underpaidReconciliation.status`)

| From | To | Triggering Event | Owning Service | Conditions | Side Effects |
| --- | --- | --- | --- | --- | --- |
| *(confirmed payment)* | `pending` (`feeValidationStatus: partial` or `underpaid`) | Cumulative or single payment below expected fee | `stellarService.js` (`validatePaymentAgainstFee` / `syncPaymentsForSchool`) | Payment confirmed on-chain with amount < fee (or active payment plan shortfall) | Records `feeValidationStatus` and initializes `underpaidReconciliation.status = 'pending'` |
| `pending` | `partial_credited` | Admin applies partial credit | `underpaidReconciliationService.js` (`applyPartialCredit`) | Acquires `distributedLock` (`studentBalanceLockKey`); payment not already credited/refunded | Updates `appliedCredit`, `creditAppliedAt`, `creditAppliedBy`; credits student balance / payment plan instalment |
| `pending` | `refund_initiated` | Admin initiates refund of underpaid transfer | `underpaidReconciliationService.js` (`initiateUnderpaidRefund`) | Payment in `pending` reconciliation state | Sets `refundInitiatedAt` and `refundNote` |
| `refund_initiated` | `refund_completed` | On-chain refund confirmed | `underpaidReconciliationService.js` (`completeUnderpaidRefund`) | Valid `refundTxHash` recorded | Sets `refundTxHash` and `refundCompletedAt`; closes reconciliation branch |

### Payment intent & expiry transitions (`PaymentIntent.status`)

| From | To | Triggering Event | Owning Service | Conditions | Side Effects |
| --- | --- | --- | --- | --- | --- |
| *(none)* | `pending` | `POST /api/payments/intent` or `POST /api/payments/batch-intent` | `paymentController.js` | Valid student, amount within limits, unique school memo | Persists `PaymentIntent` with `expiresAt = now + PAYMENT_INTENT_TTL_MS` |
| `pending` | `completed` | Matching payment confirmed on-chain | `paymentTransitionService.js` / `stellarService.js` | Transaction memo matches intent; payment transitions to `SUCCESS` | Marks intent `completed` atomically inside the payment transition transaction |
| `pending` | `expired` | `expiresAt` elapsed without match | `paymentController.js` / `paymentIntentModel.js` | `now > expiresAt` | Bookkeeping only — late on-chain transactions matching the memo are still credited by `stellarService.js` |
| `pending` / `expired` | *(purged)* | MongoDB TTL expiry (`createdAt` index) | MongoDB TTL monitor (`backend/migrations/006_add_payment_intent_ttl_index.js`) | Age exceeds `PAYMENT_INTENT_TTL_SECONDS` (default `86400`s) | Document automatically deleted to bound collection size |

### On-chain confirmation & finality transitions (`confirmationState`)

| From | To | Triggering Event | Owning Service | Conditions | Side Effects |
| --- | --- | --- | --- | --- | --- |
| *(none)* | `detected` | Transaction first observed on Horizon | `stellarService.js` / `paymentConfirmationStateMachine.js` | Transaction hash discovered | Sets `confirmationStatus = 'pending_confirmation'` |
| `detected` | `pending` | Ledger depth reaches `>= 1` | `paymentConfirmationStateMachine.js` (via `transactionPollingService.js`) | `depth >= 1` and `< CONFIRMATION_THRESHOLD` | Retains `confirmationStatus = 'pending_confirmation'` |
| `detected` / `pending` | `confirmed` | Ledger depth reaches `CONFIRMATION_THRESHOLD` | `paymentConfirmationStateMachine.js` | `depth >= CONFIRMATION_THRESHOLD` (default `2`) | Sets `confirmationStatus = 'confirmed'`; enables balance/receipt finality |
| `detected` / `pending` / `confirmed` | `finalized` | Ledger depth reaches `FINALIZATION_THRESHOLD` | `paymentConfirmationStateMachine.js` | `depth >= FINALIZATION_THRESHOLD` (default `10`) | Terminal confirmation state; idempotent on re-poll |
| `detected` / `pending` / `confirmed` | `failed` | Suspicious or invalid ledger signal | `paymentConfirmationStateMachine.js` | Reorg/invalid asset/suspicious multiplier flagged | Sets `confirmationStatus = 'failed'` (terminal); does not automatically overwrite `payment.status` |

---

## On-Chain Confirmation State Descriptions

### `detected`

Transaction seen on-chain; ledger depth unknown or depth < 1. Entry state for all new on-chain payments.

### `pending`

Transaction depth ≥ 1. Waiting for the configured `CONFIRMATION_THRESHOLD` (default: 2 ledgers).

### `confirmed`

Transaction depth ≥ `CONFIRMATION_THRESHOLD`. Safe for balance decisions and receipt generation.

### `finalized`

Transaction depth ≥ `FINALIZATION_THRESHOLD` (default: 5× `CONFIRMATION_THRESHOLD`). Practically irreversible. Used for compliance-grade finality.

### `failed` (confirmation)

Suspicious or invalid signal received. Terminal. Cannot re-enter the confirmation state machine. Does not automatically rewrite the business `status` field.

---

## Happy Path (End-to-End)

```
Parent wallet ──► Stellar network ──► Horizon API
                                          │
                                    Background polling
                                          │
                                    PENDING (detected)
                                          │
                                    SUBMITTED (pending confirmation)
                                          │ Stellar confirms ~5s
                                    SUCCESS (confirmed)
                                          │
                              ┌───────────┴──────────────┐
                         Webhook fired              Receipt generated
                     payment.confirmed             student balance updated
```

---

## Error & Recovery Paths

```
PENDING ──► SUBMITTED ──► [transient error] ──► retry queue
                                                    │
                                             [max retries]
                                                    │
                                                 FAILED ──► admin review
                                                              │
                                                    ┌─────────┴──────────┐
                                              FAILED→SUCCESS        FAILED→DISPUTED
                                              (correction)          (escalation)
```

---

## Webhook Events by Transition

| Business Status Transition | Webhook Event |
|---------------------------|--------------|
| `PENDING` → `SUBMITTED` | `payment.pending` |
| `SUBMITTED` → `SUCCESS` | `payment.confirmed` |
| Any → `FAILED` | `payment.failed` |
| `SUCCESS` → `DISPUTED` | `payment.suspicious` |
| Any → `REFUNDED` | `payment.refunded` |

See [`docs/webhooks.md`](webhooks.md) for the full event catalog and payload schema.

---

## Integration Checklist

For integrators building on the webhook API:

- [ ] Subscribe to `payment.confirmed` for balance/enrollment updates.
- [ ] Subscribe to `payment.failed` for operator alerting.
- [ ] Handle `payment.suspicious` / `payment.refunded` to reverse any downstream actions.
- [ ] Treat `REFUNDED` and `INVALID` as terminal — no further transitions are possible.
- [ ] Do not assume `confirmationStatus: "confirmed"` implies `finalized`; use `confirmationState: "finalized"` for irreversibility decisions.
- [ ] Use `X-StellarEduPay-Delivery-ID` for idempotency — the same event may be delivered more than once (at-least-once delivery).

---

## Appendix: Test Coverage Matrix

Every state machine branch and guard documented above is exercised by automated Jest suites in the repository:

| State / Branch | Transitions & Invariants Covered | Test File(s) |
| --- | --- | --- |
| Business status model guard (`PENDING`, `SUBMITTED`, `SUCCESS`, `FAILED`, `DISPUTED`, `REFUNDED`) | Pre-save hook validation, allowed vs rejected transitions (`INVALID_TRANSITION`), no-op saves, `$locals.adminOverride` gate | [`tests/paymentModelTransition.test.js`](../tests/paymentModelTransition.test.js) |
| `SUBMITTED` & ledger finality transitions | `SUBMITTED -> SUCCESS`, `SUBMITTED -> FAILED`, `PAYMENT_FAILURE_REASONS` (`FINALITY_TIMEOUT`, `TX_FAILED_ON_CHAIN`, `STELLAR_NETWORK_ERROR`), rejecting `SUBMITTED -> PENDING` / `DISPUTED` | [`tests/submittedStatusTransitions.test.js`](../tests/submittedStatusTransitions.test.js) |
| Explicit payment transition service & admin updates | Transactional status transitions, audit logging on success/failure, `transitionByHash`, `PATCH` status updates, outbox `payment.saved` emission | [`tests/paymentTransitionService.test.js`](../tests/paymentTransitionService.test.js), [`tests/updatePaymentStatus.test.js`](../tests/updatePaymentStatus.test.js), [`tests/paymentSavedEvent.test.js`](../tests/paymentSavedEvent.test.js) |
| `FAILED` admin recovery (`FAILED -> SUCCESS` / `DISPUTED`) | Audited admin override recovery from `FAILED` and rejection without override | [`backend/tests/issue1029-failedStatusRecovery.test.js`](../backend/tests/issue1029-failedStatusRecovery.test.js), [`backend/tests/issue1029-updatePaymentStatusFailedRecovery.test.js`](../backend/tests/issue1029-updatePaymentStatusFailedRecovery.test.js) |
| Dispute lifecycle & payment status sync (`open`, `under_review`, `resolved`, `rejected`) | Dispute creation, valid/invalid transitions, `open <-> under_review` idempotent `_syncPaymentStatus` no-op, `resolved -> REFUNDED`, `rejected -> SUCCESS`, re-open -> `DISPUTED`, student balance sync, dispute metrics | [`tests/dispute.test.js`](../tests/dispute.test.js), [`tests/dispute-sync-noop.test.js`](../tests/dispute-sync-noop.test.js), [`backend/tests/issue1353-disputeStudentBalanceSync.test.js`](../backend/tests/issue1353-disputeStudentBalanceSync.test.js), [`tests/disputeMetrics.test.js`](../tests/disputeMetrics.test.js) |
| Student dispute hold (`Student.disputeHold`) | Automated reminder suppression while `disputeHold: true`, eligibility when `false` or absent on legacy records | [`tests/disputeHold.test.js`](../tests/disputeHold.test.js) |
| Partial payments & underpaid reconciliation (`partial`, `underpaid`, `partial_credited`, `refund_initiated`, `refund_completed`) | Cumulative fee evaluation (`partial` / `valid` / `overpaid`), partial credit consistency, txHash/ObjectId lookup in `underpaidReconciliationService`, payment-plan instalment credit | [`tests/partialPaymentStatus.test.js`](../tests/partialPaymentStatus.test.js), [`tests/partialCreditConsistency.test.js`](../tests/partialCreditConsistency.test.js), [`backend/tests/underpaidReconciliationService.test.js`](../backend/tests/underpaidReconciliationService.test.js), [`tests/underpaidReconciliationPaymentPlans.test.js`](../tests/underpaidReconciliationPaymentPlans.test.js) |
| Overpayments & refund guards (`REFUNDED`, `overpaid`) | Overpayment classification, refund status transitions, double-spend refund prevention | [`tests/issues-903-overpayment.test.js`](../tests/issues-903-overpayment.test.js), [`backend/tests/issue1212-refundDoubleSpendGuard.test.js`](../backend/tests/issue1212-refundDoubleSpendGuard.test.js), [`backend/tests/issues-1429-1469-1470-1471-updateRefundStatus.test.js`](../backend/tests/issues-1429-1469-1470-1471-updateRefundStatus.test.js) |
| Payment intent & expired intent TTL (`pending`, `completed`, `expired`) | `PaymentIntent` TTL index (`PAYMENT_INTENT_TTL_SECONDS`), migration `006` up/down, idempotency | [`tests/paymentIntentTTL.test.js`](../tests/paymentIntentTTL.test.js), [`tests/payment-idempotency.test.js`](../tests/payment-idempotency.test.js) |
| On-chain confirmation & finality (`detected`, `pending`, `confirmed`, `finalized`, `failed`) | Monotonic progression, threshold skipping, idempotent re-poll, suspicious failure escape, cross-school collision safety | [`backend/tests/paymentConfirmationStateMachine.test.js`](../backend/tests/paymentConfirmationStateMachine.test.js), [`backend/tests/confirmationStateRepollAndCrossSchoolCollision.test.js`](../backend/tests/confirmationStateRepollAndCrossSchoolCollision.test.js), [`backend/tests/suspiciousPaymentMultiplier.test.js`](../backend/tests/suspiciousPaymentMultiplier.test.js) |
| End-to-end payment lifecycle | Full verification, receipt generation, and payment-plan lifecycle flows | [`tests/e2e-payment-flow.test.js`](../tests/e2e-payment-flow.test.js), [`tests/issue-1174-payment-plan-lifecycle.test.js`](../tests/issue-1174-payment-plan-lifecycle.test.js), [`tests/issue-669-payment-receipts.test.js`](../tests/issue-669-payment-receipts.test.js) |
