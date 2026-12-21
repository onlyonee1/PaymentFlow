# Architecture Decision Records

This directory contains Architecture Decision Records (ADRs) for PaymentFlow.
Each ADR captures the context, decision, alternatives considered, and
consequences for a significant architectural or design choice.

## Format

Each ADR follows this structure:

| Section | Content |
|---------|---------|
| **Status** | Proposed / Accepted / Deprecated / Superseded |
| **Date** | Date the decision was accepted |
| **Review date** | When the decision should be re-evaluated |
| **Deciders / Authors** | Team or individuals responsible for the decision |
| **Code references** | Source files that implement or depend on this decision |
| **Context** | Why the decision was needed |
| **Alternatives considered** | What was evaluated and why it was rejected |
| **Decision** | What was decided |
| **Consequences** | Positive and negative outcomes |
| **Review criteria** | Conditions that would trigger revisiting the decision |

## Decision index

Every record in this directory is listed below with its status and deciders.
The index is cross-checked by `tests/issue-947-adr-backlog.test.js`: a new ADR
that is missing from the index, or an entry missing context, alternatives,
consequences, status, or deciders, fails CI.

### Sequential series (`0NN-*.md`)

| ADR | Title | Status | Deciders | Review date |
|-----|-------|--------|----------|-------------|
| [ADR-001](./001-stellar-for-settlement.md) | Use Stellar Network for payment settlement | Accepted | PaymentFlow Core Team | 2027-01-15 |
| [ADR-002](./002-idempotency-strategy.md) | Idempotency strategy for payment verification | Accepted | PaymentFlow Core Team | 2027-02-10 |
| [ADR-003](./003-webhook-delivery-model.md) | Webhook delivery model | Accepted | PaymentFlow Core Team | 2027-03-05 |
| [ADR-004](./004-multi-tenancy-isolation.md) | Multi-tenancy isolation approach | Superseded by [ADR-001 multi-tenancy](./ADR-001-multi-tenancy.md) | PaymentFlow Core Team | 2027-04-01 |
| [ADR-005](./005-transaction-queue-and-retry-backend.md) | Transaction queue and retry backend selection | Accepted | PaymentFlow Core Team | 2027-05-08 |
| [ADR-006](./006-async-report-generation.md) | Async report generation model | Accepted | Payments & Reporting Team | 2026-08-14 |
| [ADR-007](./007-sse-stream-authentication.md) | Server-Sent Events stream authentication scheme | Accepted | Security Team + Payments Platform Team | 2026-09-02 |

### Topic-numbered series (`ADR-0NN-*.md`)

| ADR | Title | Status | Deciders | Review date |
|-----|-------|--------|----------|-------------|
| [ADR-001](./ADR-001-payment-provider-selection.md) | Payment Provider Selection — Stellar Network | Accepted | Payment Platform Team | 2027-01-15 |
| [ADR-001](./ADR-001-multi-tenancy.md) | Shared-schema multi-tenancy | Accepted | Payments Platform Team | 2027-01-20 |
| [ADR-002](./ADR-002-timeout-retry-semantics.md) | Timeout and Retry Semantics for Payment Verification | Accepted | Payment Platform Team | 2027-03-01 |
| [ADR-003](./ADR-003-webhook-ownership-hmac-signing.md) | Webhook Ownership and HMAC Signing | Accepted | Payment Platform Team | 2027-05-10 |
| [ADR-004](./ADR-004-failover-boundaries.md) | Failover Boundaries for the Stellar Horizon Integration | Accepted | Payment Platform Team | 2027-07-20 |

## Open decision backlog

Decisions that are recorded but not yet accepted, or known architectural
questions that still need a record. Each entry names its current status and the
deciders who own moving it forward. A decision moves off this list when its ADR
reaches **Accepted** (or is rejected with rationale recorded in the ADR).

| Pending decision | Status | Deciders / owners | Tracked in |
|------------------|--------|------------------|------------|
| Dependency audit gate severity thresholds and override expiry policy | Proposed (policy drafted, gate wiring in review) | Security Team + Release Engineering | issue #943, `docs/dependency-update-policy.md` |
| OpenAPI route inventory drift detection and exclusion review process | Proposed | API Platform Team | issue #944, `docs/api-spec.md` |
| Error code catalog completeness and remediation contract | Proposed | API Platform Team + Support rotation | issue #945, `docs/error-codes.md` |
| Money-representation unification beyond the payment-verification path | Proposed (verification path settled on `decimal.js`) | Payments Platform Team | `docs/architecture.md` — "Money Representation on the Payment-Verification Path" |
| Durable export artifact storage for async reports | Proposed (6 h TTL artifacts accepted for now) | Payments & Reporting Team | [ADR-006](./006-async-report-generation.md) review criteria |
| Queue substrate fallback parity (MongoDB fallback for the report queue) | Proposed (transaction retries have a fallback; reports do not) | PaymentFlow Core Team | [ADR-005](./005-transaction-queue-and-retry-backend.md), [ADR-006](./006-async-report-generation.md) |

Retroactive records were added for decisions that had already shipped through
merged PRs without an ADR: retry backend selection ([ADR-005]), async report
generation ([ADR-006]), and SSE stream authentication ([ADR-007]). When you
discover such a gap, record the decision here with the merged PR or issue
referenced in the ADR's **Date** field, as these entries do.

## How to propose a new ADR

1. Copy an existing ADR as a template.
2. Assign the next sequential number (`0NN`), matching the sequential series above.
3. Fill in all sections; set **Status** to `Proposed` and list the **Deciders**.
4. Add the record to the decision index and, while it is not yet accepted, to
   the open decision backlog above.
5. Open a pull request. The PR description should link to any related issues.
6. After team review and approval, change **Status** to `Accepted`, remove it
   from the open backlog, and merge.

## Superseding an ADR

If a decision changes:
1. Create a new ADR documenting the new decision.
2. Add a note at the top of the old ADR: `Superseded by [ADR-0NN](./0NN-...)`.
3. Change the old ADR's **Status** to `Superseded`.
4. Update the decision index row for both records.
