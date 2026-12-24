# SLO Definitions — PaymentFlow

**Issue:** #122  
**Owner:** Platform / Payments team  
**Review cadence:** Quarterly or after any SLO breach  

---

## Overview

Service Level Objectives define the reliability targets that PaymentFlow commits to for its users (school admins and parents). Each SLO is expressed as a ratio measured over a rolling window, with an error budget that allows teams to prioritise reliability work. Alerts fire on fast-burn and slow-burn patterns so that breaches are caught both immediately (acute outages) and gradually (quiet erosion).

All SLOs use **30-day rolling windows** unless stated otherwise.

---

## SLO Catalogue

### SLO-1 — API Availability

| Field | Value |
|-------|-------|
| **What** | Fraction of HTTP requests that return a non-5xx response |
| **Target** | ≥ 99.9 % |
| **Error budget** | 0.1 % → 43.2 minutes per 30 days of fully-down equivalent |
| **Window** | 30-day rolling |
| **Owner** | Platform |
| **Metric** | `http_request_duration_seconds_count{status!~"5.."}` / `http_request_duration_seconds_count` |

**Alert policy**

| Alert name | Burn rate | Window | Severity | Action |
|------------|-----------|--------|----------|--------|
| `SLOApiAvailabilityFastBurn` | > 14.4× | 5 m and 1 h | critical | Page on-call immediately |
| `SLOApiAvailabilitySlowBurn` | > 6× | 30 m and 6 h | warning | Investigate within 30 min |

Runbook: [`docs/runbooks/slo-api-availability.md`](runbooks/slo-api-availability.md)

**Dashboard panel:** "API Availability" panel in the SLO Grafana dashboard. The panel renders rolling error-budget remaining (via `slo:api_error_budget:remaining`) and the 5-minute, 30-minute, and 30-day burn rates (via `slo:api_availability:ratio_rate5m`, `slo:api_availability:ratio_rate30m`, and `slo:api_availability:ratio_rate30d`).

**SLI queries:**
- `slo:api_availability:ratio_rate5m` — 1 minus the 5-minute error ratio; used for fast-burn alerting and the real-time availability sparkline.
- `slo:api_availability:ratio_rate30m` — 1 minus the 30-minute error ratio; used for the slow-burn alert condition.
- `slo:api_availability:ratio_rate30d` — 1 minus the 30-day error ratio; feeds the budget-remaining stat panel.

**Error budget:** `slo:api_error_budget:remaining` = `1 - slo:api_error_ratio:rate30d / 0.001`. A value of 1.0 means no budget consumed; 0.0 means the 0.1 % error allowance is fully exhausted.

**Burn-rate thresholds:**
- **14.4×** (`slo:api_error_ratio:rate1h > 0.0144` and `slo:api_error_ratio:rate5m > 0.0144`): at this rate the entire 30-day error budget is exhausted in approximately 2 hours. Triggers `SLOApiAvailabilityFastBurn` (critical).
- **6×** (`slo:api_error_ratio:rate6h > 0.006` and `slo:api_error_ratio:rate30m > 0.006`): budget exhausted in approximately 5 hours. Triggers `SLOApiAvailabilitySlowBurn` (warning).
- **1×** (`slo:api_error_ratio:rate5m >= 0.001`): error rate exactly at the SLO threshold, flagged as an early warning by `SLOApiFiveMinuteErrorRate`.

**Alert rule cross-reference:**

| Alert rule | Labels | Severity |
|------------|--------|----------|
| `SLOApiAvailabilityFastBurn` | `slo: api_availability`, `category: slo` | critical |
| `SLOApiAvailabilitySlowBurn` | `slo: api_availability`, `category: slo` | warning |
| `SLOApiFiveMinuteErrorRate` | `slo: api_availability`, `category: slo` | warning |

---

### SLO-2 — Payment Confirmation Latency

| Field | Value |
|-------|-------|
| **What** | Fraction of payments confirmed within 60 seconds of blockchain detection |
| **Target** | ≥ 95 % |
| **Error budget** | 5 % of payments may exceed 60 s |
| **Window** | 30-day rolling |
| **Owner** | Payments |
| **Metric** | `payment_processing_duration_seconds_bucket{le="60"}` / `payment_processing_duration_seconds_count` |

**Alert policy**

| Alert name | Condition | Severity | Action |
|------------|-----------|----------|--------|
| `SLOPaymentLatencyFastBurn` | p95 > 30 s for 5 m | critical | Page on-call |
| `SLOPaymentLatencySlowBurn` | p95 > 10 s for 30 m | warning | Investigate |

Runbook: [`docs/runbooks/slo-payment-latency.md`](runbooks/slo-payment-latency.md)

**Dashboard panel:** "Payment Latency" panel in the SLO Grafana dashboard. The panel shows the p95 confirmation latency time series (`slo:payment_processing_p95:rate5m` and `slo:payment_processing_p95:rate30m`) alongside the fraction of payments completing within the 60-second SLO bucket (`slo:payment_within_slo:ratio_rate5m`). Per-endpoint p95 gauges for `/api/payments/intent` and `GET /api/payments` are shown as separate stat panels.

**SLI queries:**
- `slo:payment_processing_p95:rate5m` — `histogram_quantile(0.95, sum(rate(payment_processing_duration_seconds_bucket[5m])) by (le))`; primary fast-burn signal.
- `slo:payment_processing_p95:rate30m` — same quantile over 30 minutes; used for slow-burn alerting.
- `slo:payment_within_slo:ratio_rate5m` — `sum(rate(payment_processing_duration_seconds_bucket{le="60"}[5m])) / clamp_min(sum(rate(payment_processing_duration_seconds_count[5m])), 0.001)`; fraction of payments completing within the SLO target, the direct SLI ratio.
- `slo:payment_intent_p95:rate5m` — `histogram_quantile(0.95, …, {method="POST", route=~"/api/payments/intent"})` over 5 minutes; feeds the `SLOPaymentIntentP95` alert and the intent-endpoint panel.
- `slo:payment_list_p95:rate5m` — `histogram_quantile(0.95, …, {method="GET", route=~"/api/payments/?"})` over 5 minutes; feeds the `SLOPaymentListP95` alert and the list-endpoint panel.

**Error budget:** No separate 30-day recording rule exists for payment latency. The budget is approximated from `slo:payment_within_slo:ratio_rate5m`: when the ratio falls below 0.95 the error budget is being consumed. A sustained ratio of 0.90 represents 2× the allowed failure rate.

**Burn-rate thresholds:**
- **Fast burn** (`slo:payment_processing_p95:rate5m > 30` for 5 m): p95 at 30 s is half the SLO threshold; sustained for 5 minutes indicates acute degradation. Triggers `SLOPaymentLatencyFastBurn` (critical).
- **Slow burn** (`slo:payment_processing_p95:rate30m > 10` for 30 m): p95 above the operational warning level for half an hour; not yet a breach but trending toward one. Triggers `SLOPaymentLatencySlowBurn` (warning).
- **Endpoint targets:** `slo:payment_intent_p95:rate5m >= 0.5` (500 ms, `SLOPaymentIntentP95`); `slo:payment_list_p95:rate5m >= 0.3` (300 ms, `SLOPaymentListP95`).

**Alert rule cross-reference:**

| Alert rule | Labels | Severity |
|------------|--------|----------|
| `SLOPaymentLatencyFastBurn` | `slo: payment_latency`, `category: slo` | critical |
| `SLOPaymentLatencySlowBurn` | `slo: payment_latency`, `category: slo` | warning |
| `SLOPaymentIntentP95` | `slo: payment_latency`, `category: slo` | warning |
| `SLOPaymentListP95` | `slo: payment_latency`, `category: slo` | warning |

---

### SLO-3 — Webhook Delivery Success

| Field | Value |
|-------|-------|
| **What** | Fraction of webhook delivery attempts that succeed (HTTP 2xx from recipient) |
| **Target** | ≥ 99 % |
| **Error budget** | 1 % — roughly 1 in 100 webhook events may fail after all retries |
| **Window** | 30-day rolling |
| **Owner** | Payments / Integrations |
| **Metric** | `webhook_delivery_total{outcome="success"}` / `webhook_delivery_total` |

**Alert policy**

| Alert name | Burn rate | Window | Severity | Action |
|------------|-----------|--------|----------|--------|
| `SLOWebhookSuccessFastBurn` | > 14× | 5 m | critical | Page on-call |
| `SLOWebhookSuccessSlowBurn` | > 3× | 1 h | warning | Investigate within 1 h |

Runbook: [`docs/runbooks/slo-webhook-delivery.md`](runbooks/slo-webhook-delivery.md)

**Dashboard panel:** "Webhook Delivery" panel in the SLO Grafana dashboard. The panel renders success ratio time series (`slo:webhook_success:ratio_rate5m`, `slo:webhook_success:ratio_rate1h`) and error ratio overlays (`slo:webhook_error_ratio:rate5m`, `slo:webhook_error_ratio:rate1h`). A stat panel shows the running 30-day error-budget remaining via `slo:webhook_error_budget_remaining:ratio_rate30d`.

**SLI queries:**
- `slo:webhook_success:ratio_rate5m` — `sum(rate(webhook_delivery_total{outcome="success"}[5m])) / clamp_min(sum(rate(webhook_delivery_total[5m])), 0.001)`; used for fast-burn detection.
- `slo:webhook_success:ratio_rate1h` — same ratio over 1 hour; used for slow-burn detection and the budget-remaining approximation.
- `slo:webhook_error_ratio:rate5m` — `1 - slo:webhook_success:ratio_rate5m`; used directly in the fast-burn alert expression.
- `slo:webhook_error_ratio:rate1h` — `1 - slo:webhook_success:ratio_rate1h`; used in the slow-burn alert expression.
- `slo:webhook_error_budget_remaining:ratio_rate30d` — `1 - ((1 - slo:webhook_success:ratio_rate1h) / 0.01)`; approximates the fraction of the monthly 1 % error budget still available. Displayed as a stat in the Grafana dashboard.

**Error budget:** `slo:webhook_error_budget_remaining:ratio_rate30d` = `1 - (error_ratio_1h / 0.01)`. A value of 1.0 means full budget; 0.0 means the 1 % allowance is exhausted. Note this uses the 1-hour window as a proxy for the full 30-day ratio, which provides a reactive signal without the memory cost of a true 30-day lookback.

**Burn-rate thresholds:**
- **14×** (`slo:webhook_error_ratio:rate5m > 0.14` for 2 m): 14 % of webhooks failing; at this rate the monthly 1 % budget is exhausted in approximately 2 hours. Triggers `SLOWebhookSuccessFastBurn` (critical).
- **3×** (`slo:webhook_error_ratio:rate1h > 0.03` for 30 m): 3 % failing; budget exhausted in approximately 10 hours. Triggers `SLOWebhookSuccessSlowBurn` (warning).

**Alert rule cross-reference:**

| Alert rule | Labels | Severity |
|------------|--------|----------|
| `SLOWebhookSuccessFastBurn` | `slo: webhook_delivery`, `category: slo` | critical |
| `SLOWebhookSuccessSlowBurn` | `slo: webhook_delivery`, `category: slo` | warning |

---

### SLO-4 — Blockchain Reconciliation Lag

| Field | Value |
|-------|-------|
| **What** | Maximum age of the most-recently-polled Horizon transaction per school |
| **Target** | 95 % of schools reconciled within 5 minutes at all times |
| **Error budget** | Up to 5 % of schools may lag > 5 min at any given moment |
| **Window** | Continuous (point-in-time) |
| **Owner** | Payments / Infrastructure |
| **Metric** | `horizon_poll_max_deferral_cycles` (proxy: deferral_cycles × poll_interval ≈ lag) |

**Alert policy**

| Alert name | Condition | Severity | Action |
|------------|-----------|----------|--------|
| `SLOReconciliationLagWarning` | `horizon_poll_max_deferral_cycles > 3` for 10 m | warning | Check Horizon budget |
| `SLOReconciliationLagCritical` | `horizon_poll_max_deferral_cycles > 9` for 5 m | critical | Page on-call |

Runbook: [`docs/runbooks/slo-reconciliation-lag.md`](runbooks/slo-reconciliation-lag.md)

**Dashboard panel:** "Reconciliation Lag" panel in the SLO Grafana dashboard. The panel shows max deferral cycles as a time series (`slo:reconciliation_max_lag_cycles:current`) with threshold lines at 3 (warning) and 9 (critical), and a secondary axis rendering approximate lag in minutes (`slo:reconciliation_max_lag_minutes:approx`).

**SLI queries:**
- `slo:reconciliation_max_lag_cycles:current` — `horizon_poll_max_deferral_cycles`; direct alias of the raw gauge, representing the worst-case deferred poll count across all schools.
- `slo:reconciliation_max_lag_minutes:approx` — `horizon_poll_max_deferral_cycles * 0.5`; converts cycles to minutes assuming the default 30-second poll interval (1 cycle = 0.5 min). Used for human-readable display on the dashboard.

**Error budget:** This SLO uses a point-in-time threshold rather than a ratio, so there is no rolling error-budget recording rule. The SLO is considered breached whenever `slo:reconciliation_max_lag_cycles:current > 9` persists for more than 5 minutes (≈ lag > 4.5 minutes, approaching the 5-minute SLO boundary). The fraction of time the system spends above this threshold can be computed manually from metric history.

**Burn-rate thresholds:**
- **> 3 cycles** (≈ 1.5 min lag) for 10 min: early warning that one or more schools are being deferred repeatedly, likely due to Horizon API rate-limit pressure. Triggers `SLOReconciliationLagWarning` (warning).
- **> 9 cycles** (≈ 4.5 min lag) for 5 min: at or approaching the 5-minute SLO boundary. Triggers `SLOReconciliationLagCritical` (critical). 10 cycles × 30 s = 300 s = 5 min is the exact SLO limit; the threshold fires at 9 to give a brief lead time.

**Alert rule cross-reference:**

| Alert rule | Labels | Severity |
|------------|--------|----------|
| `SLOReconciliationLagWarning` | `slo: reconciliation_lag`, `category: slo` | warning |
| `SLOReconciliationLagCritical` | `slo: reconciliation_lag`, `category: slo` | critical |

---

### SLO-5 — Retry Queue Age (Error Budget)

| Field | Value |
|-------|-------|
| **What** | Depth of the pending-verification backlog (payments awaiting retry) |
| **Target** | `pending_verification_backlog{status="pending"}` < 100 at all times |
| **Error budget** | Queue should drain to < 10 within 30 min of a spike |
| **Window** | Continuous |
| **Owner** | Payments |
| **Metric** | `pending_verification_backlog{status="pending"}` |

**Alert policy**

| Alert name | Condition | Severity | Action |
|------------|-----------|----------|--------|
| `SLORetryQueueDepthWarning` | depth > 50 for 5 m | warning | Investigate backlog |
| `SLORetryQueueDepthCritical` | depth > 200 for 5 m | critical | Page on-call |
| `SLODeadLetterGrowing` | `pending_verification_backlog{status="dead_letter"} > 0` for 10 m | critical | Manual intervention |

Runbook: [`docs/runbooks/slo-retry-queue.md`](runbooks/slo-retry-queue.md)

**Dashboard panel:** "Retry Queue" panel in the SLO Grafana dashboard. The panel shows two time series: pending queue depth (`slo:retry_queue_pending:current`) with threshold lines at 50 (warning) and 200 (critical), and dead-letter count (`slo:retry_queue_dead_letter:current`) as a separate overlay. A non-zero dead-letter value is highlighted in red to draw immediate attention.

**SLI queries:**
- `slo:retry_queue_pending:current` — `pending_verification_backlog{status="pending"}`; alias of the raw gauge tracking payments queued for retry. This is the primary SLI for queue depth.
- `slo:retry_queue_dead_letter:current` — `pending_verification_backlog{status="dead_letter"}`; alias tracking payments that have exhausted all automatic retries and require manual intervention.

**Error budget:** This SLO uses an absolute threshold rather than a ratio. The error budget is considered intact as long as `slo:retry_queue_pending:current < 100`. There is no rolling-window ratio recording rule; budget consumption is tracked qualitatively by the fraction of time spent above the warning threshold (50) and the critical threshold (200).

**Burn-rate thresholds:**
- **> 50 pending for 5 m** (`SLORetryQueueDepthWarning`, warning): queue is at half the SLO limit and growing; investigation is needed before the threshold is breached.
- **> 200 pending for 5 m** (`SLORetryQueueDepthCritical`, critical): well above the 100-item SLO target; payments are stuck and users are experiencing confirmation delays.
- **> 0 dead-letter for 10 m** (`SLODeadLetterGrowing`, critical): any dead-lettered payment has exhausted all automatic retries and requires manual operator action to resolve.

**Alert rule cross-reference:**

| Alert rule | Labels | Severity |
|------------|--------|----------|
| `SLORetryQueueDepthWarning` | `slo: retry_queue`, `category: slo` | warning |
| `SLORetryQueueDepthCritical` | `slo: retry_queue`, `category: slo` | critical |
| `SLODeadLetterGrowing` | `slo: retry_queue`, `category: slo` | critical |

---

## Error Budget Policy

1. **> 50 % budget consumed** in the first two weeks: schedule a reliability sprint for the following iteration.
2. **> 75 % budget consumed**: freeze non-essential feature work; reliability improvements take priority.
3. **Budget exhausted (100 %)**: all non-critical feature releases are blocked until the budget recovers, unless explicitly waived by the engineering lead.
4. **SLO breach in production**: a blameless post-mortem is required within 5 business days.

---

## Measurement Notes

- All ratios use 5-minute `rate()` windows inside the Prometheus recording rules.
- Burn rates are multiples of the baseline error rate consistent with Google SRE workbook formulas.
- Planned maintenance windows are excluded via Alertmanager inhibition rules when `maintenance_mode` label is present.
- SLO targets reflect the **testnet** baseline; production targets should be reviewed after 90 days of data.

---

## Unmeasured SLOs / Gaps

The following areas are **not** currently covered by any recording rule, alert, or Grafana panel. They are listed here explicitly so that gaps are visible during quarterly review.

| Area | Status | Notes |
|------|--------|-------|
| **Frontend performance** (page load times, Core Web Vitals) | Not measured | No RUM (Real User Monitoring) instrumentation; Lighthouse CI runs in CI but results are not fed into Prometheus or Grafana. |
| **Email delivery SLO** | Not measured | The email service (password reset, payment receipt) is fire-and-forget; delivery outcomes are not tracked as a ratio and there is no error budget for email failures. |
| **MFA enrollment flow latency** | Not measured | The TOTP/WebAuthn enrollment path has no dedicated latency histogram; it is covered only by the aggregate API availability SLO (SLO-1), which does not distinguish enrollment-specific degradation. |
| **Testnet vs. production targets** | Baseline pending | All SLO targets above reflect the testnet baseline. Production targets should be reviewed and adjusted after 90 days of production traffic data, as load patterns, Horizon API behaviour, and webhook recipient reliability will differ materially. |
