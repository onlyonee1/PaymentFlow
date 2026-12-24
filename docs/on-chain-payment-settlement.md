# On-Chain Payment Settlement

This document describes the on-chain settlement flow for PaymentFlow escrow payments built on Stellar Soroban, complementing the existing Horizon-based direct-payment flow described in [docs/stellar-integration.md](./stellar-integration.md).

---

## When Escrow Is Used

Escrow is appropriate when:
- The school requires proof-of-receipt before releasing funds (e.g. large payments, first-time payers).
- Regulatory or audit requirements mandate a cooling-off period.
- The payer wants a refund path without relying on school goodwill.

For routine fee payments the existing direct-payment flow (payer sends to school wallet, backend reconciles via memo) remains the default. Escrow adds overhead and should only be enabled per school when needed.

---

## Settlement Flow

```
Payer                     Escrow Contract              School Backend
  │                              │                          │
  │── fund(escrowId, amount) ───►│                          │
  │                              │ state: OPEN              │
  │                              │◄─── confirm(escrowId) ───│
  │                              │ state: CONFIRMED         │
  │                              │──── release to school ──►│
```

If the school does not confirm within the timeout (default 72 hours):

```
Escrow Contract              Payer
       │                       │
       │ state: EXPIRED        │
       │◄── claimRefund() ─────│
       │ state: REFUNDED       │
       │──── return funds ────►│
```

---

## Escrow States

See [docs/soroban-escrow-requirements.md](./soroban-escrow-requirements.md) for the full state table and valid transitions.

---

## Timeout Handling

The backend sweeps for `OPEN` escrows past their confirmation deadline and marks them `EXPIRED`. Payers are notified by the reminder service when their escrow is approaching expiry. The sweep interval is controlled by `ESCROW_EXPIRY_SWEEP_INTERVAL_MS` (default: 10 minutes).

---

## Refund Path

A payer whose escrow has reached `EXPIRED` calls `claimRefund()`. The service:
1. Validates state is `EXPIRED`.
2. Returns the escrowed funds to the payer's wallet.
3. Transitions state to `REFUNDED`.
4. Emits `escrow.refunded` audit event.

---

## Dispute Path

Either party may call `dispute()` while the escrow is `OPEN`. An admin resolves the dispute via `resolveDispute(escrowId, outcome)` where `outcome` is `SCHOOL` (release to school) or `PAYER` (refund to payer).

---

## Traceability Matrix

The traceability matrix mapping each requirement from [docs/soroban-escrow-requirements.md](./soroban-escrow-requirements.md) to its implementation is maintained in that document and cross-referenced below.

| Requirement | Implementation | Test |
|-------------|---------------|------|
| ESC-S1 — ESC-S6 (states) | `escrowService.js` state constants | `sorobanEscrowGaps.test.js` |
| ESC-T1 (confirmation timeout) | `escrowService.createEscrow()` | `sorobanEscrowGaps.test.js` — timeout expiry |
| ESC-T2 (configurable timeout) | `escrowService.createEscrow(timeoutMs)` | `sorobanEscrowGaps.test.js` — custom timeout |
| ESC-T3 (reclaim window flag) | `escrowService.sweepExpired()` | `sorobanEscrowGaps.test.js` — stale expired |
| ESC-T4 (no dispute after expiry) | `escrowService.dispute()` | `sorobanEscrowGaps.test.js` — dispute rejected post-expiry |
| ESC-C1 (school confirm) | `escrowService.confirm()` | `sorobanEscrowGaps.test.js` — confirm |
| ESC-C2 (payer refund) | `escrowService.claimRefund()` | `sorobanEscrowGaps.test.js` — refund |
| ESC-C3 (dispute) | `escrowService.dispute()` | `sorobanEscrowGaps.test.js` — dispute |
| ESC-C4 (admin resolve) | `escrowService.resolveDispute()` | `sorobanEscrowGaps.test.js` — resolve |
| ESC-C5 (mutual cancel) | `escrowService.cancel()` | `sorobanEscrowGaps.test.js` — cancel |
| ESC-I1 — ESC-I4 (idempotency) | `escrowService.js` guard checks | `sorobanEscrowGaps.test.js` — idempotency |
| ESC-A1 — ESC-A3 (audit) | `escrowEvents` EventEmitter | `sorobanEscrowGaps.test.js` — audit events |

---

## References

- [docs/soroban-escrow-requirements.md](./soroban-escrow-requirements.md) — full requirements specification
- `backend/src/services/escrowService.js` — implementation
- `tests/sorobanEscrowGaps.test.js` — contract-level tests
- [docs/stellar-integration.md](./stellar-integration.md) — existing direct-payment flow
