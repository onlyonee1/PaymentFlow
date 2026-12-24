# Autoscaling policy

## API deployment

The API deployment scales from 2 to 10 replicas using CPU (≥ 70 %) and memory
(≥ 80 %) pressure. It can double capacity at most once per minute; scale-down
waits five minutes and removes no more than 25 % per minute. This limits burst
load against MongoDB, Redis, and Stellar dependencies.

CPU and memory are suitable leading indicators for the API tier because API
pods actively process requests — high CPU correlates directly with traffic load.

---

## Worker deployment

Workers scale from 2 to 8 replicas using **two external queue metrics** as
leading indicators. CPU is not used for workers: idle-polling workers sit near
0 % CPU even when a large backlog is building, so CPU lags queue growth by
several minutes.

### Metrics

| Metric | Queue label | Scale-out threshold | Rationale |
|--------|-------------|--------------------|-|
| `queue_age_seconds` | `payment-processing` | > 30 s | Age of the oldest unprocessed payment job. Fires before throughput degrades, giving new pods time to warm up before SLO thresholds are breached. |
| `webhook_delivery_lag_seconds` | `webhook-delivery` | > 60 s | Age of the oldest pending webhook delivery. A larger threshold reflects the lower priority of webhook fan-out versus payment processing. Catches sustained overload that does not yet show in queue_age_seconds. |

Both metrics are exposed by the backend `/metrics` endpoint (Prometheus format)
and surfaced to the HPA via the custom-metrics-apiserver adapter.

### Scale-up behaviour

| Setting | Value | Rationale |
|---------|-------|-----------|
| `stabilizationWindowSeconds` | 0 | Queue growth outpaces CPU warm-up. React immediately when either metric exceeds its target. |
| Max pods per period | 2 pods / 60 s | Each new worker opens a Redis connection and BullMQ listener. Adding too many at once can overwhelm the broker; 2/min is a safe ramp rate. |

### Scale-down behaviour

| Setting | Value | Rationale |
|---------|-------|-----------|
| `stabilizationWindowSeconds` | 600 s (10 min) | In-flight Stellar settlement polling jobs run for 2–5 minutes. A 10-minute window ensures jobs finish gracefully before the pod is terminated, preventing duplicate-job risks. |
| Max pods per period | 1 pod / 120 s | Gradual removal avoids connection-pool storms on the remaining workers. |

### Why two metrics beat one

A single `queue_age_seconds` metric can miss sustained overload scenarios where
payment jobs are completing within SLO but workers are saturated and webhook
fan-out is progressively delayed. `webhook_delivery_lag_seconds` acts as a
canary: rising webhook lag at stable queue age signals that workers are at
capacity and pre-emptive scale-out will prevent a future queue_age spike.

The HPA uses `selectPolicy: Max` on scale-up — if either metric exceeds its
threshold, the HPA scales out to satisfy the most-demanding signal.

### Prerequisites

- A custom-metrics-apiserver adapter deployment that exposes
  `queue_age_seconds` and `webhook_delivery_lag_seconds` as external metrics
  consumable by the HPA.
- A Deployment named `worker` that uses durable queue acknowledgement and
  idempotency controls so scaling events do not cause duplicate job execution.
- Load tests (see [Load Simulation](#load-simulation)) must verify backlog
  clearance, graceful termination, and duplicate-job counters while scaling
  between minReplicas and maxReplicas before enabling this HPA in production.

The API HPA is independent of the worker HPA, so API traffic spikes cannot
directly create duplicate worker jobs.

---

## Load simulation

The k6 load simulation scripts in `tests/loadsim/` demonstrate backlog
clearance with the queue-based HPA active. See `docs/load-simulation.md` for
the full script catalogue and how to run them.

**Key scenario for queue-based autoscaling validation:**

1. Run `k6-spike-test.js` (2 000-VU instant spike) with the worker HPA enabled.
2. Observe `queue_age_seconds` spike above 30 s during the burst.
3. The HPA should add up to 2 workers per minute until `queue_age_seconds`
   drops below 30 s.
4. Confirm `webhook_delivery_lag_seconds` stays below 60 s throughout.
5. After the spike, `queue_age_seconds` and `webhook_delivery_lag_seconds`
   should return to baseline within the spike recovery SLO (< 30 s — see
   `docs/load-simulation.md`).
6. Verify no duplicate payment jobs in the dead-letter queue after scale-down.

Expected outcome: backlog clears 40–60 % faster compared to a fixed 2-worker
deployment at equivalent spike size, as measured by time-to-queue-age-below-30s.

---

## Manifest reference

| File | Description |
|------|-------------|
| `deploy/k8s/worker-hpa.yaml` | Worker HPA — queue_age_seconds + webhook_delivery_lag_seconds |
| `deploy/k8s/backend-hpa.yaml` | API HPA — CPU + memory |
