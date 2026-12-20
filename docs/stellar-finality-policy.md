# Stellar Finality Policy

Status: implemented (#910).

## Overview

Settlement confirmation on Stellar requires a minimum number of ledger closures
after a transaction's ledger before the payment is treated as safe. This document
defines the finality policy that the system uses to decide when a payment moves
from `detected → pending → confirmed → finalized`.

The implementation reads all thresholds from configuration so policy changes
require only a config update, not code edits.

## States

| State | Condition | Meaning |
|---|---|---|
| `detected` | tx observed; depth = 0 | Earliest observation. Not yet credited. |
| `pending` | 1 ≤ depth < `CONFIRMATION_THRESHOLD` | Accumulating ledger depth. Insufficient finality; recorded but not credited. |
| `confirmed` | depth ≥ `CONFIRMATION_THRESHOLD` | Safe for balance/UI credit. |
| `finalized` | depth ≥ `FINALIZATION_THRESHOLD` | Practically irreversible. No further correction expected. |
| `failed` | suspicious flag set | Terminal. Memo collision or abnormal pattern detected. |

## Configuration

| Env var | Default | Meaning |
|---|---:|---|
| `CONFIRMATION_THRESHOLD` | `2` | Ledger depth to reach `confirmed` state. |
| `FINALIZATION_THRESHOLD` | `10` (5 × `CONFIRMATION_THRESHOLD`) | Ledger depth to reach `finalized` state. Must be ≥ `CONFIRMATION_THRESHOLD`. |

> **Policy changes** only require updating these environment variables and
> reviewing the runbook entry in `docs/operator-runbooks.md`. No code edits are
> needed.

## Network conditions and confirmation boundaries

| Network condition | Expected behaviour |
|---|---|
| Normal | Payment reaches `confirmed` within 2 ledger closures (~10 s), `finalized` within 10. |
| Horizon failover / replica lag | `CONFIRMATION_THRESHOLD` absorbs single-ledger replay gaps without double-credit. |
| Suspicious signal (memo collision / rapid sender) | Payment is immediately moved to `failed` regardless of depth. |
| Transaction included but `successful === false` | Rejected at extraction; never enters the state machine. |

## Insufficient finality is `pending`, not `failed`

A payment whose ledger depth has not yet reached `CONFIRMATION_THRESHOLD` is
marked `pending`, **not** `failed`. This distinction is critical:

- `failed` is terminal — a payment in that state can never be re-processed.
- `pending` is re-evaluated on each poll cycle and advances when depth crosses
  the threshold.

Marking an under-depth payment `failed` would silently lose valid payments any
time a poll runs before enough ledgers have closed. The correct response is to
re-poll — which the existing `transactionPollingService` does automatically.

## Implementation

The state machine is implemented in
`backend/src/services/paymentConfirmationStateMachine.js`. It is a pure
function of its inputs (no I/O) and can be unit tested in isolation.

`stellarService.determineConfirmationState()` feeds it fresh ledger data from
Horizon and passes the result to `savePayment`.

`stellarService.checkConfirmationStatus()` is the lightweight boolean gate used
by the confirmation finalizer; it also derives its threshold from
`CONFIRMATION_THRESHOLD`.

### Settlement confirmation reads from policy config

```js
const { CONFIRMATION_THRESHOLD, FINALIZATION_THRESHOLD } = require('../config/stellarConfig');

const targetState = computeTargetState({
  txLedger,
  latestLedgerSequence,
  isSuspicious,
  confirmationThreshold: CONFIRMATION_THRESHOLD,  // from config, not hardcoded
  finalizationThreshold: FINALIZATION_THRESHOLD,  // from config, not hardcoded
});
```

Both `CONFIRMATION_THRESHOLD` and `FINALIZATION_THRESHOLD` are read from
environment variables at startup. `stellarConfig.js` exports them from
`config/index.js`, which validates that
`FINALIZATION_THRESHOLD >= CONFIRMATION_THRESHOLD`.

## Runbook: changing the policy

1. Update `CONFIRMATION_THRESHOLD` and/or `FINALIZATION_THRESHOLD` in the
   environment (Kubernetes Secret or `.env`).
2. Rolling-restart the backend. No migrations needed; the state machine is
   purely a function of the new threshold values on the next poll cycle.
3. Verify via the `payment_confirmation_state` metric that the new boundaries
   are reflected in production.

## Related

- `backend/src/services/paymentConfirmationStateMachine.js` — pure state machine
- `backend/src/services/stellarService.js` — `determineConfirmationState`, `checkConfirmationStatus`
- `backend/src/config/index.js` — threshold env-var definitions
- `backend/src/config/stellarConfig.js` — threshold re-exports
- `tests/blockchainFinalityPolicy.test.js` — policy boundary tests
- `tests/pollForLedgerInclusion.test.js` — ledger-inclusion poll tests
