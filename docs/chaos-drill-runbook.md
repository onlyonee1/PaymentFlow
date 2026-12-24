# Chaos Drill Runbook

**Issue:** #941  
**Owner:** Platform / Payments on-call team  
**Workflow:** [`.github/workflows/chaos-drills.yml`](../.github/workflows/chaos-drills.yml)  
**Test file:** [`tests/chaos-dependency-outages.test.js`](../tests/chaos-dependency-outages.test.js)  
**Related docs:** [`docs/incident-response-checklist.md`](incident-response-checklist.md) · [`docs/slo-definitions.md`](slo-definitions.md)

---

## Overview

Quarterly chaos drills exercise the three external dependency failure modes that PaymentFlow must survive: Redis unavailability, MongoDB outage, and Stellar/Horizon unreachability. Each drill runs the full suite in `tests/chaos-dependency-outages.test.js`, captures structured Jest JSON output as a 90-day artifact, writes a step summary to the workflow run, and automatically opens a tracked GitHub issue if any scenario fails.

---

## Schedule

The workflow runs automatically at **02:00 UTC on the 15th of January, April, July, and October** each year.

```
cron: '0 2 15 1,4,7,10 *'
```

A `workflow_dispatch` trigger is also available for ad-hoc runs (see [Manual trigger](#manual-trigger) below).

---

## Scenarios covered

### Redis degradation

Covered tests (in `describe('Chaos: Redis outage', …)`):

| Test | Expected behaviour |
|------|--------------------|
| Health reports degraded (not unhealthy) when Redis is down | `GET /health` returns HTTP 200 with `status` matching `degraded\|healthy` — Redis alone must not make the system unhealthy |
| API endpoints remain accessible when Redis is down | Middleware falls back to in-process rate-limit counters; endpoints remain reachable |
| Recovers cleanly after Redis reconnects | Health returns 200 immediately after Redis reconnects; stale degraded state does not persist |

**SLO impact:** Redis outage degrades but does not break SLO-1 (API Availability). Rate-limit fallback may allow slightly higher throughput during the window. Record any anomalous traffic in the drill artifact and compare against the 99.9 % availability target in [`docs/slo-definitions.md § SLO-1`](slo-definitions.md#slo-1--api-availability).

---

### MongoDB outage

Covered tests (in `describe('Chaos: MongoDB outage', …)`):

| Test | Expected behaviour |
|------|--------------------|
| Health returns 503 unhealthy when MongoDB is disconnected | `GET /health` returns HTTP 503 with `status: "unhealthy"` |
| Payment sync returns structured error when MongoDB is down | `POST /api/payments/sync` returns a structured JSON error body (≥ HTTP 400), not an unhandled crash |
| Recovers cleanly after MongoDB reconnects | Health returns 200 once MongoDB is reachable again |

**SLO impact:** MongoDB outage directly breaches SLO-1 (API Availability, 503 responses) and stalls SLO-2 (Payment Confirmation Latency) and SLO-5 (Retry Queue Age). Check the error budget burn rate in [`docs/slo-definitions.md § SLO-1`](slo-definitions.md#slo-1--api-availability) for the equivalent downtime budget used.

---

### Horizon (Stellar) outage

Covered tests (in `describe('Chaos: Stellar / Horizon outage', …)`):

| Test | Expected behaviour |
|------|--------------------|
| Health reports degraded (not unhealthy) when Horizon is unreachable | `GET /health` returns HTTP 200 with `status` matching `degraded\|healthy` |
| Health body exposes circuit-breaker state | Response body contains `horizon`, `stellar`, or `circuit` to allow operators to distinguish open-circuit from transient failures |
| Payment verify returns structured error when Horizon is unreachable | `POST /api/payments/verify` returns a structured JSON error (≥ HTTP 400), not a crash |
| Recovers cleanly after Horizon reconnects | Health returns 200 once Horizon is reachable again |
| Payment sync succeeds after Horizon recovers | `POST /api/payments/sync` returns a non-5xx status code after Horizon reconnects |

**SLO impact:** Horizon outage degrades SLO-4 (Blockchain Reconciliation Lag) immediately — reconciliation halts until Horizon recovers. It also stalls SLO-2 (Payment Confirmation Latency) and grows SLO-5 (Retry Queue Age). Refer to [`docs/slo-definitions.md § SLO-4`](slo-definitions.md#slo-4--blockchain-reconciliation-lag) for the `horizon_poll_max_deferral_cycles` alert thresholds.

---

## SLO impact recording

After each drill, record which SLOs were stressed in the quarterly review log entry at the bottom of this document. Cross-reference [`docs/slo-definitions.md`](slo-definitions.md) for the exact targets and error budget thresholds.

| Scenario | SLOs stressed |
|----------|--------------|
| Redis degradation | SLO-1 (partial — 200 degraded, not 503) |
| MongoDB outage | SLO-1, SLO-2, SLO-5 |
| Horizon outage | SLO-2, SLO-4, SLO-5 |
| Redis + Horizon combined | SLO-1 (degraded), SLO-2, SLO-4, SLO-5 |
| MongoDB + Redis combined | SLO-1 (503 — critical), SLO-2, SLO-5 |

---

## Recovery time measurement

The Jest JSON output uploaded as the `chaos-drill-results-<run_id>` artifact contains per-test timing. To extract recovery times:

1. Download `chaos-results.json` from the workflow run artifact.
2. Each test suite entry has a `duration` field (milliseconds). Tests named `recovers cleanly…` measure the round-trip time from simulated outage to restored-healthy assertion.
3. For finer-grained timings, check `chaos-output.log` — the Jest `--verbose` output logs each test's elapsed time.

```sh
# Quick summary from the JSON artifact
node -e "
  const r = require('./chaos-results.json');
  r.testResults.forEach(suite =>
    suite.testResults
      .filter(t => t.fullName.includes('recovers'))
      .forEach(t => console.log(t.fullName, t.duration + 'ms'))
  );
"
```

These times are mock-based (no real network calls) and reflect application-layer recovery logic rather than actual network reconnect latency. Use them to verify that the health endpoint reconverges within a single request cycle after state is restored.

---

## Drill failure process

When any test fails, the workflow:

1. Sets `exit_code` output to a non-zero value.
2. Uploads `chaos-results.json` and `chaos-output.log` as a 90-day artifact.
3. Writes a step summary to the workflow run page.
4. Automatically opens a GitHub issue titled `Chaos drill failure — <YYYY-MM-DD>` labelled `chaos-drill` and `incident-response`, with a direct link to the run artifacts.

**On-call engineer steps after a failure:**

1. Open the auto-created GitHub issue linked in `#incidents` or found via the `chaos-drill` label.
2. Download the `chaos-drill-results-<run_id>` artifact from the linked workflow run.
3. Identify which describe block failed (`Redis outage` / `MongoDB outage` / `Stellar / Horizon outage` / combined) and the specific assertion.
4. Follow the relevant section of [`docs/incident-response-checklist.md`](incident-response-checklist.md) for the failing scenario.
5. Update [`docs/incident-response-checklist.md`](incident-response-checklist.md) if the failure reveals a gap in the response procedure.
6. Review [`docs/slo-definitions.md`](slo-definitions.md) for related impact thresholds.
7. Close the GitHub issue once the root cause is addressed and the fix is merged.

---

## Manual trigger

Run all scenarios against the current branch:

```sh
gh workflow run chaos-drills.yml
```

Run a specific scenario:

```sh
gh workflow run chaos-drills.yml -f scenario=redis
gh workflow run chaos-drills.yml -f scenario=mongodb
gh workflow run chaos-drills.yml -f scenario=horizon
```

Valid values for `scenario`: `all` (default), `redis`, `mongodb`, `horizon`.

> **Note:** The `scenario` input is recorded in the step summary and the auto-opened failure issue, but the workflow currently runs the full test file regardless of the value. Filtering by scenario requires Jest `--testNamePattern` support — add it if individual scenario targeting is needed.

---

## Quarterly review log

Record each drill run here. Add a new row after every scheduled or manual drill.

| Date (UTC) | Trigger | Passed | Failed | SLOs stressed | Notes | Engineer |
|------------|---------|--------|--------|---------------|-------|----------|
| _(first run pending)_ | | | | | | |

---

*Last reviewed: add date after first run. Update after each quarterly drill.*
