# Runbook: SLO burn rate

**Owner:** Platform / SRE Team  
**Last Reviewed:** 2026-09-25  
**Review Cadence:** 90 days  
**Runbook Index:** [`docs/runbooks/README.md`](README.md)

## Scope

Covers multi-window SLO error-budget burn triage across all five PaymentFlow SLOs and routing operators to the specific per-SLO runbook (`slo-api-availability.md`, `slo-payment-latency.md`, `slo-webhook-delivery.md`, `slo-reconciliation-lag.md`, `slo-retry-queue.md`).

## Prerequisites

- Access to the Grafana SLO dashboard (`monitoring/grafana/dashboards/slo.json`) and Prometheus alert manager.
- Familiarity with the error budget freeze policy in [`docs/slo-definitions.md`](../slo-definitions.md).

## Success Criteria

- Affected SLO is identified, its dedicated per-SLO runbook is engaged, and short-window burn rate drops below the warning threshold.
- Remaining 30-day error budget is documented and release-freeze rules are applied if budget is exhausted.

The SLO dashboard is `paymentflow-slos` in Grafana. Every SLO has a 30-day
rolling window, an owner, and an alert in `monitoring/alerts/slo.yml`.

## Targets

| SLO | Target | Signal | Owner |
| --- | --- | --- | --- |
| API availability | 99.9% | HTTP requests without 5xx | API |
| API latency | 95% under 1s | `http_request_duration_seconds` | API |
| Queue age | 99% under 60s | `transaction_queue_oldest_age_seconds` | Payments |
| Webhook success | 99.5% | Delivered webhook attempts | Integrations |
| Reconciliation lag | 99% under 15m | `reconciliation_lag_seconds` | Finance |
| Payment availability | 99.9% | Payment route requests without 5xx | Payments |

## Response

1. Open the dashboard and select the affected SLO and 30-day window.
2. Follow the linked service runbook and compare the short-window burn with
   the error-budget panel before taking a risky deployment action.
3. Page the owner in the alert labels. Protect the error budget by pausing
   nonessential work or rolling back the triggering change.
4. Record the incident, affected SLO, customer impact, and recovery time.

`transaction_queue_oldest_age_seconds` and `reconciliation_lag_seconds` are
required instrumentation contracts. Alerts remain inactive until the matching
exporters are deployed; adding a dashboard panel makes missing instrumentation
visible instead of presenting a false green signal.