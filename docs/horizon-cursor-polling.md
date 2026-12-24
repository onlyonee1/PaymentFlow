# Horizon Cursor Polling — Backpressure and Lag Behavior

Status: implemented (#920). Companion to `docs/horizon-rate-limits.md`, which
covers the cross-school request budget. This document covers what happens when
the consumer falls behind ledger close rate — the cursor checkpoint model,
how lag is defined and measured, the catch-up batching strategy, and what
the system guarantees under sustained load.

## What "falling behind" means

Each school's Horizon cursor (`school.syncCursor`) is a Stellar `paging_token`.
The poller advances it over every examined transaction in ascending order.
Between the moment a transaction closes on-chain and the moment the poller
reaches its `paging_token`, the school is _behind_.

Lag has two components:

| Component | Definition |
|---|---|
| **Cursor lag** | Number of transactions that have closed on-chain but have not yet been examined by the poller cursor for that school |
| **Processing lag (seconds)** | Wall-clock difference between the most recent on-chain `created_at` for a school's wallet and the last time the poller issued a page fetch for that school |

Processing lag is the operationally relevant metric: it determines how long a
parent waits between sending a Stellar payment and seeing it reflected in the
UI.

## Why the consumer can fall behind

There are four independent causes:

1. **Budget binding.** The cross-school Horizon request budget (see
   `docs/horizon-rate-limits.md`) may defer a school to the next cycle because
   higher-priority schools consumed the available tokens first. This is expected
   behavior under a large active fleet — it is exactly what prevents the poller
   from issuing 429'd requests.

2. **Per-page catch-up limit.** Each school is capped at `SYNC_MAX_PAGES_PER_POLL`
   pages per cycle (default 50). A fresh school that has never been polled, or
   one that was deferred for many consecutive cycles, may need more pages than
   this to reach the ledger tip. It catches up over multiple cycles.

3. **Backpressure from the payment processor queue.** When the internal
   payment processing queue depth exceeds `QUEUE_BACKPRESSURE_HIGH_WATER`, the
   poller pauses that school's poll entirely for that cycle. This prevents the
   poller from flooding the queue faster than it can be drained. Batch size also
   scales down continuously as the queue fills between `QUEUE_BACKPRESSURE_LOW_WATER`
   and `QUEUE_BACKPRESSURE_HIGH_WATER`.

4. **Horizon 429 or network error.** A rate-limit or connection failure causes
   the cycle-level exponential backoff to fire, slowing all subsequent cycles.
   The budget's AIMD ceiling also drops multiplicatively on each observed 429,
   further reducing the per-cycle token count until a clean run restores it.

## Cursor checkpoints are atomic with processed events

Cursor advancement is designed to never skip a transaction and never
double-process one, even under a mid-cycle crash.

**How it works:**

1. The poller fetches a page of transactions in ascending cursor order.
2. For each transaction, it attempts to record a `Payment` document inside a
   MongoDB session-level transaction (`session.withTransaction`). The unique
   index on `{ schoolId, txHash }` makes a concurrent duplicate insert fail
   with error code 11000, which is treated as a benign deduplicate-and-skip.
3. After successfully processing each page, the poller writes the last
   `paging_token` from that page to `school.syncCursor` via `School.updateOne`.
4. If the process crashes between steps 2 and 3, the cursor is not advanced —
   the next cycle re-fetches the same page and re-processes it. The unique
   index on the Payment collection makes the re-attempt idempotent.

**What this guarantees:**

- No transaction is permanently skipped (cursor advances only after the page
  succeeds).
- No transaction is double-counted (unique index on `txHash` per school).
- The cursor persisted in MongoDB always reflects a state consistent with the
  `Payment` collection — there is no window where the cursor claims "done" but
  the payment record is absent.

**What it does NOT guarantee:**

- Sub-page atomicity. The cursor is updated _per page_, not _per transaction_.
  A crash mid-page leaves the cursor at the last page boundary; the page is
  re-fetched and re-tried on the next cycle. The unique index still provides
  idempotency for the re-processed transactions.

## Catch-up batching respects Horizon rate limits

When a school is behind, the catch-up path is bounded by two independent
mechanisms:

### Per-school page cap (`SYNC_MAX_PAGES_PER_POLL`)

Each school drains at most `SYNC_MAX_PAGES_PER_POLL` pages (default 50) in a
single cycle, regardless of how far behind it is. At `BASE_TRANSACTIONS_PER_POLL`
transactions per page (default 20), this bounds each school's per-cycle work
at 1,000 transactions. A heavily-backlogged school catches up across multiple
cycles rather than monopolising the budget in one.

### Shared cross-school budget

Before every Horizon page fetch, the poller draws a token from the shared
per-cycle budget. If the budget is exhausted before a school finishes draining,
that school's remaining pages are deferred to the next cycle. Deferral
increments the school's aging counter, raising its priority in subsequent
cycles. See `docs/horizon-rate-limits.md` for the full token-bucket
specification.

The combined effect: catch-up is bounded, ordered by priority (schools with
pending unconfirmed payments catch up before quiescent schools), and never
triggers Horizon 429s.

## Lag measurement and alerting

### Metrics exported

| Metric | Type | Description |
|---|---|---|
| `horizon_poll_consumer_lag_seconds` | gauge | Seconds between the most recent on-chain transaction `created_at` for a school and the last time its cursor advanced — per-school label |
| `horizon_poll_max_consumer_lag_seconds` | gauge | Maximum `consumer_lag_seconds` across all active schools in the current cycle |
| `horizon_poll_deferred_schools` | gauge | Number of schools that did not get polled this cycle due to budget exhaustion |
| `horizon_poll_max_deferral_cycles` | gauge | Worst-case consecutive deferral count across active schools |
| `horizon_poll_budget_remaining` | gauge | Budget tokens remaining at end of cycle |
| `horizon_rate_limited_total` | counter | Cumulative 429 responses observed |

`horizon_poll_consumer_lag_seconds` requires the `school.lastTransactionAt`
field (updated by the poller to `max(tx.created_at)` for each examined
transaction) and `school.lastSyncAt` (updated at the end of each successful
cycle). The lag for a school is `lastTransactionAt - lastSyncAt` when both are
set, otherwise 0.

### Recommended alert rules

```yaml
# Consumer lag SLA breach — a school has not had its cursor advanced
# in proportion to the number of deferred cycles.
- alert: HorizonConsumerLagHigh
  expr: horizon_poll_max_consumer_lag_seconds > 300
  for: 5m
  labels:
    severity: warning
  annotations:
    summary: "Horizon consumer lag above 5 minutes"
    description: >
      At least one school's cursor is more than 5 minutes behind the
      most recent on-chain transaction. Check budget configuration and
      active school count.

# Sustained lag breach — SLA degraded
- alert: HorizonConsumerLagCritical
  expr: horizon_poll_max_consumer_lag_seconds > 1200
  for: 10m
  labels:
    severity: critical
  annotations:
    summary: "Horizon consumer lag above 20 minutes for 10 minutes"

# Budget exhausted — fleet has outgrown the configured allowance
- alert: HorizonPollBudgetExhausted
  expr: horizon_poll_deferred_schools > 0
  for: 15m
  labels:
    severity: warning
  annotations:
    summary: "Horizon poll budget consistently exhausted"
    description: >
      Schools are being deferred every cycle. Consider raising
      HORIZON_RATE_LIMIT_PER_HOUR, reducing HORIZON_POLL_REPLICA_COUNT,
      or increasing the poll interval.

# 429 activity — configured limit exceeds real Horizon allowance
- alert: HorizonRateLimitActive
  expr: rate(horizon_rate_limited_total[15m]) > 0
  for: 5m
  labels:
    severity: warning
  annotations:
    summary: "Horizon 429 responses observed"
```

## Catch-up simulation

The lag and recovery path is verified by
`tests/transactionPollingLagRecovery.test.js`, which:

1. Simulates a school falling `N` pages behind (more than
   `SYNC_MAX_PAGES_PER_POLL` transactions queued in Horizon).
2. Runs multiple poll cycles, asserting that:
   - No transaction is skipped (cursor advances monotonically, never backwards).
   - Catch-up respects the page cap per cycle.
   - Recovery completes within the expected number of cycles.
3. Simulates a mid-cycle process crash (cursor persisted mid-page), then
   verifies that re-running the cycle from the persisted cursor is idempotent
   (no duplicates, no gaps).
4. Simulates sustained budget pressure (budget set to 1 token/cycle), verifying
   that the aging mechanism eventually rotates every school through at least
   once.

## Operational guidance

When `horizon_poll_max_consumer_lag_seconds` or `horizon_poll_deferred_schools`
are persistently elevated, the fleet has outgrown its polling capacity.
Resolution options in order of preference:

1. **Raise `HORIZON_RATE_LIMIT_PER_HOUR`** if the actual Horizon instance
   allows more than the 3600 default (paid tier or self-hosted).
2. **Increase the poll interval** (`SYNC_INTERVAL_MS`). Counter-intuitive, but
   a longer interval produces a proportionally larger per-cycle budget; if the
   fleet is budget-bound, the deferral queue shrinks.
3. **Shard schools across replicas** with `HORIZON_POLL_REPLICA_COUNT` set to
   the actual replica count.
4. **Run a dedicated Horizon instance** — removes the shared-limit problem
   entirely.

## Related

- `backend/src/services/transactionPollingService.js` — the poll loop, cursor
  advancement, and backpressure logic
- `backend/src/services/horizonPollBudget.js` — the cross-school token bucket
- `docs/horizon-rate-limits.md` — the rate-limit budget, SLA table, and
  observability metrics
- `tests/transactionPollingCursor.test.js` — existing cursor management tests
- `tests/transactionPollingLagRecovery.test.js` — lag and recovery simulation tests
