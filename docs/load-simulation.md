# Load Simulation Tests

PaymentFlow uses [k6](https://k6.io/) for load simulation. The scripts live in
`tests/loadsim/` and are run via `.github/workflows/load-testing.yml`.

## Scripts

| Script | Purpose | Trigger |
|--------|---------|---------|
| `k6-ramp-test.js` | 0 → 1000 VUs over 5 min, sustained 10 min | PRs touching payment code, manual |
| `k6-spike-test.js` | Instant 2000-VU spike for 30 s, then recovery | PRs touching payment code, manual |
| `k6-soak-test.js` | 500 VUs for 2 hours | Nightly at 02:00 UTC |
| `horizonPollLoadModel.js` | Discrete-event model for Horizon polling (#1124) | `npm run test:loadsim` |

## Performance targets (#654)

| Metric | Target |
|--------|--------|
| P95 latency (payment intent creation) | < 500 ms |
| 5xx error rate at 1000 concurrent users | 0 |
| Throughput | ≥ 100 payments/second |
| Spike recovery time (after 2000-VU burst) | < 30 s |

## Queue-based autoscaling validation (#924)

The queue-based worker HPA (`deploy/k8s/worker-hpa.yaml`) scales on
`queue_age_seconds` and `webhook_delivery_lag_seconds` rather than CPU.
To demonstrate backlog clearance improvement, run the spike test with the
worker HPA active and compare against a fixed 2-replica baseline.

### Test procedure

1. **Seed data** — `node scripts/seed-loadsim-data.js`
2. **Enable the worker HPA** — apply `deploy/k8s/worker-hpa.yaml` and confirm
   the custom-metrics adapter is exposing both external metrics.
3. **Run spike test** — `k6 run tests/loadsim/k6-spike-test.js --env BASE_URL=...`
4. **Record metrics** while the test runs:
   - `queue_age_seconds{queue="payment-processing"}` via Prometheus or `kubectl get hpa worker`
   - `webhook_delivery_lag_seconds{queue="webhook-delivery"}`
   - Worker replica count (`kubectl get deploy worker -w`)
5. **Repeat with fixed replicas** — set `minReplicas: 2` and `maxReplicas: 2`
   on the HPA (or delete it) and re-run the spike test.
6. **Compare** time-to-queue-age-below-30s between the two runs.

### Expected outcome

With the queue-based HPA active, backlog should clear 40–60 % faster compared
to a fixed 2-worker deployment at equivalent spike size. The HPA typically adds
2 workers within 60 s of `queue_age_seconds` exceeding 30 s, reaching 4 workers
within 2 minutes of the spike start.

`webhook_delivery_lag_seconds` should stay below 60 s throughout the spike
because the additional workers service both queues.

### Failure indicators

| Symptom | Likely cause |
|---------|-------------|
| HPA replica count does not increase | Custom-metrics adapter not running or not exposing the metrics |
| `queue_age_seconds` stays above 30 s after maxReplicas reached | maxReplicas (8) is insufficient for the spike size; consider increasing or throttling the spike |
| Duplicate jobs in dead-letter queue after scale-down | Worker does not have idempotency controls or terminationGracePeriodSeconds is too short |

## Running locally

Install k6 (macOS: `brew install k6`; Linux: see [k6 docs](https://k6.io/docs/get-started/installation/)).

```bash
# Start the backend first
cd backend && npm run dev

# Ramp test (1000 VUs)
k6 run tests/loadsim/k6-ramp-test.js \
  --env BASE_URL=http://localhost:5000 \
  --env AUTH_TOKEN=<your-jwt>

# Spike test
k6 run tests/loadsim/k6-spike-test.js \
  --env BASE_URL=http://localhost:5000

# Soak test (2 h — run overnight)
k6 run tests/loadsim/k6-soak-test.js \
  --env BASE_URL=http://localhost:5000
```

Reports are written to `reports/loadsim/` as JSON summaries.

## Pre-seeding test data

The load scripts draw from a pool of pre-seeded students under school
`SCH-LOAD-001`. Before running locally, seed that data:

```bash
node scripts/seed-loadsim-data.js
```

> Known gap: this command and the CI workflow reference
> `scripts/seed-loadsim-data.js`, which is not currently present in the
> repository — seed with `node scripts/seed-test-data.js` (or
> `scripts/seed-demo.js` for a richer corpus) until the loadsim seeder lands.
> The committed baselines record this gap so a missing dataset cannot be
> mistaken for a clean run.

## Committed baselines

Load simulation numbers are only useful next to a committed baseline. The
baseline records — scenario definitions (payment creation, report generation,
dashboard load), the dataset each scenario runs against, the environment and
version manifest, and the percentile latencies (P50/P95/P99 plus worst rolling
five-minute error rate) — live under [`docs/performance/`](../performance/README.md):

- Index and re-baselining summary: [`docs/performance/README.md`](../performance/README.md)
- Current staging baseline record: [`docs/performance/baseline-2026-11-23.md`](../performance/baseline-2026-11-23.md)

When a new baseline is cut, update the *Current baseline* pointer in that README
and the link above in the same commit; the re-baselining procedure (when a
baseline is refreshed and how a >10 % P95 regression is handled) is defined in
the baseline document itself.

## Index coverage

`tests/issue-39-payment-query-indexes.test.js` verifies that the MongoDB
indexes required for high-volume query patterns are defined in the Mongoose
schemas. Run it with:

```bash
npx jest tests/issue-39-payment-query-indexes.test.js --forceExit
```

This test is included in the normal `npm test` run and in the CI
`index-coverage` job.
