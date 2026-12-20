# Soroban Escrow Requirements

This document enumerates the escrow states, timeouts, and participant-claim rules for the PaymentFlow on-chain escrow component built on Stellar Soroban.

---

## Overview

The escrow component holds a payer's funds on-chain until the school confirms receipt or a timeout expires. It is distinct from the existing Horizon-based payment flow: escrow introduces explicit state management and dispute/refund paths enforced by the contract rather than by the backend.

---

## Escrow States

| State ID | Name | Description |
|----------|------|-------------|
| `ESC-S1` | `OPEN` | Escrow has been funded by the payer. Awaiting confirmation. |
| `ESC-S2` | `CONFIRMED` | School confirmed receipt. Funds released to school wallet. |
| `ESC-S3` | `EXPIRED` | Confirmation timeout elapsed without school confirmation. Refund path opens. |
| `ESC-S4` | `REFUNDED` | Payer has successfully claimed their refund after expiry. |
| `ESC-S5` | `DISPUTED` | A dispute was raised before timeout or confirmation. Admin review required. |
| `ESC-S6` | `CANCELLED` | Escrow cancelled by mutual agreement (payer + school) before confirmation. |

### Valid state transitions

```
OPEN → CONFIRMED  (school calls confirm())
OPEN → EXPIRED    (timeout elapses, triggered on-chain or by backend sweep)
OPEN → DISPUTED   (payer or school raises dispute())
OPEN → CANCELLED  (both parties agree to cancel())
EXPIRED → REFUNDED (payer calls claimRefund())
DISPUTED → CONFIRMED (admin resolves in school's favour)
DISPUTED → REFUNDED  (admin resolves in payer's favour)
```

---

## Timeouts

| Requirement ID | Rule | Default Value |
|----------------|------|---------------|
| `ESC-T1` | A confirmation timeout is set at escrow creation. After it elapses the state moves to `EXPIRED`. | 72 hours |
| `ESC-T2` | The timeout value must be configurable per-school at creation time. | 72 hours |
| `ESC-T3` | An expired escrow that has not been refunded within the reclaim window is flagged for operator review. | 30 days |
| `ESC-T4` | A dispute raised after expiry is rejected; payer must use the refund path instead. | — |

---

## Participant Claims

| Requirement ID | Participant | Precondition | Action |
|----------------|-------------|--------------|--------|
| `ESC-C1` | School | State is `OPEN` | Call `confirm(escrowId)` to release funds and move to `CONFIRMED`. |
| `ESC-C2` | Payer | State is `EXPIRED` | Call `claimRefund(escrowId)` to receive their funds back and move to `REFUNDED`. |
| `ESC-C3` | Either party | State is `OPEN` | Call `dispute(escrowId, reason)` to freeze funds and move to `DISPUTED`. |
| `ESC-C4` | Admin | State is `DISPUTED` | Call `resolveDispute(escrowId, outcome)` where outcome is `SCHOOL` or `PAYER`. |
| `ESC-C5` | Payer + School | State is `OPEN` | Call `cancel(escrowId)` — both signatures required — to return funds to payer. |

---

## Idempotency and Safety Requirements

| Requirement ID | Rule |
|----------------|------|
| `ESC-I1` | Each escrow has a globally unique `escrowId` derived from `schoolId + studentId + amount + nonce`. |
| `ESC-I2` | Re-confirming an already-`CONFIRMED` escrow is a no-op (idempotent). |
| `ESC-I3` | Calling `claimRefund` on a non-`EXPIRED` escrow is rejected with `INVALID_STATE`. |
| `ESC-I4` | No participant may call `confirm`, `claimRefund`, or `cancel` after the escrow reaches a terminal state (`CONFIRMED`, `REFUNDED`). |

---

## Audit and Observability Requirements

| Requirement ID | Rule |
|----------------|------|
| `ESC-A1` | Every state transition emits a structured audit event. |
| `ESC-A2` | Audit events include: `escrowId`, `fromState`, `toState`, `performedBy`, `timestamp`. |
| `ESC-A3` | The escrow registry exposes a `getEscrow(escrowId)` query returning current state, participants, amounts, and timestamps. |

---

## References

- [docs/on-chain-payment-settlement.md](./on-chain-payment-settlement.md) — settlement flow narrative
- `backend/src/services/escrowService.js` — service implementation
- `tests/sorobanEscrowGaps.test.js` — contract-level tests
- [Traceability matrix](#) — see `docs/soroban-escrow-requirements.md` itself; each requirement row links to implementation
