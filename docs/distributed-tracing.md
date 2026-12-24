# Distributed Tracing

PaymentFlow uses [Grafana Tempo](https://grafana.com/oss/tempo/) as its trace
backend, fed by [OpenTelemetry](https://opentelemetry.io/) SDK instrumentation
in the Node.js backend. This document covers the architecture, sampling strategy,
configuration, and operational guidance for the tracing pipeline.

## Table of Contents

1. [Architecture](#1-architecture)
2. [Sampling Strategy](#2-sampling-strategy)
3. [Configuration](#3-configuration)
4. [Sampling Drop Metrics](#4-sampling-drop-metrics)
5. [Adding Instrumentation](#5-adding-instrumentation)
6. [Querying Traces](#6-querying-traces)
7. [Operational Guidance](#7-operational-guidance)

---

## 1. Architecture

```
PaymentFlow Backend (Node.js)
  │
  │  OpenTelemetry SDK
  │  (auto-instrumented: HTTP, MongoDB, Redis)
  │
  ▼
OpenTelemetry Collector
  │  Head sampling: 20% of routine traces
  │  (payment-path, error, slow spans → bypassed to Tempo)
  ▼
Grafana Tempo (distributor → ingester)
  │  Tail-based sampling:
  │    1. All error traces (100%)
  │    2. All slow traces > 2 s (100%)
  │    3. All /api/payments/* traces (100%)
  │    4. Baseline probabilistic: 20%
  ▼
Tempo Storage (local dev / object store in production)
  │
  ▼
Grafana (trace viewer, Explore, dashboard panels)
  │
  └── Tempo metrics generator → Prometheus
        (sampling drop metrics, RED signals)
```

---

## 2. Sampling Strategy

### Why tail-based sampling?

Head sampling (deciding at span creation) cannot see the full trace outcome —
a payment that starts fast may end with a Stellar Horizon timeout. Tail-based
sampling runs **after** all spans for a trace have arrived (up to a 30-second
decision window) and can keep or drop based on the actual outcome.

### Sampling policies (in priority order)

| Priority | Policy | Rule | Retention |
|----------|--------|------|-----------|
| 1 | `errors-policy` | Any span with `status.code = ERROR` | 100% |
| 2 | `slow-traces-policy` | Any span duration > 2 000 ms | 100% |
| 3 | `payment-path-policy` | `http.route` matches `/api/payments*` | 100% |
| 4 | `baseline-probabilistic` | All other traces | 20% |

**Cost impact:** With a 20% baseline and 100% retention of error/slow/payment
traces, expected storage is roughly 20–25% of full-volume retention for a
typical production workload.

### Head sampling (at the collector)

The OpenTelemetry Collector applies a 20% probabilistic head sample **before**
traces reach Tempo. Error spans and spans on the payment path bypass head
sampling entirely via the `always_on` sampler on those routes.

Configure the head sampler in `deploy/k8s/otel-collector-config.yml` (not yet
committed; see §3 for the reference configuration).

### Decision window

Tail sampling holds traces in memory for up to **30 seconds**
(`decision_wait: 30s`) before making a keep/drop decision. This covers
Stellar Horizon polling latency (p99 ~18 s under normal conditions).

---

## 3. Configuration

The Tempo configuration is expressed as code in `monitoring/tempo.yml` and
reviewed through the standard PR process. Changes to sampling thresholds,
retention windows, or storage backends require a PR that:

1. Updates `monitoring/tempo.yml`.
2. Updates this document to reflect the new behaviour.
3. References the ticket or ADR motivating the change.

### Key configuration values

| Setting | Location | Current value | Notes |
|---------|----------|---------------|-------|
| Tail sampling decision window | `monitoring/tempo.yml` → `pipeline.tail_sampling.decision_wait` | `30s` | Cover Horizon p99 latency |
| Slow trace threshold | `monitoring/tempo.yml` → `slow-traces-policy.latency.threshold_ms` | `2000` | Matches SLO-2 (p99 < 2 s) |
| Baseline sampling rate | `monitoring/tempo.yml` → `baseline-probabilistic.sampling_percentage` | `20` | ~20% of non-error, non-slow traces |
| Block retention | `monitoring/tempo.yml` → `compactor.compaction.block_retention` | `72h` | Adjust per storage budget |
| Storage backend | `monitoring/tempo.yml` → `storage.trace.backend` | `local` (dev) | Use `gcs`/`s3` in production |

---

## 4. Sampling Drop Metrics

The Tempo metrics generator exposes the following Prometheus metrics that
power the sampling transparency dashboard in Grafana:

| Metric | Description |
|--------|-------------|
| `tempo_distributor_spans_received_total` | Total spans arriving at Tempo (post head-sampling) |
| `tempo_ingester_traces_created_total` | Traces accepted after tail sampling |
| `tempo_sampler_traces_sampled_total{policy}` | Traces kept, broken down by policy |
| `tempo_sampler_traces_dropped_total` | Traces dropped by all policies combined |
| `tempo_discarded_spans_total` | Spans discarded (buffer overflow or malformed) |

### Sampling drop ratio

```promql
# Fraction of traces dropped by tail sampling
1 - (
  rate(tempo_ingester_traces_created_total[5m])
  /
  clamp_min(rate(tempo_distributor_spans_received_total[5m]), 0.001)
)
```

### Policy breakdown

```promql
# Traces kept per sampling policy
sum by (policy) (
  rate(tempo_sampler_traces_sampled_total[5m])
)
```

A Grafana dashboard panel for these metrics is provisioned at
`monitoring/grafana/dashboards/tracing.json` (see §6).

---

## 5. Adding Instrumentation

The backend uses the OpenTelemetry Node.js SDK. To instrument a new service or
function:

```javascript
const { trace } = require('@opentelemetry/api');

const tracer = trace.getTracer('paymentflow-backend');

async function processPayment(txHash, schoolId) {
  const span = tracer.startSpan('payment.process', {
    attributes: {
      'payment.tx_hash': txHash,   // safe — not PII
      'payment.school_id': schoolId,
      'service.name': 'paymentflow-backend',
    },
  });

  try {
    // ... payment logic ...
    span.setStatus({ code: SpanStatusCode.OK });
  } catch (err) {
    span.recordException(err);
    span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
    throw err;
  } finally {
    span.end();
  }
}
```

**PII guidance:** Do not add `studentId`, `parentEmail`, `parentPhone`, or
`senderAddress` as span attributes. These fields are classified as High risk
in `docs/data-classification.md`. Use `schoolId` and `txHash` for correlation.

---

## 6. Querying Traces

### In Grafana

1. Open Grafana → Explore → select the **Tempo** datasource.
2. Use TraceQL to find traces:

```traceql
{ .http.route =~ "/api/payments.*" && duration > 2s }
```

```traceql
{ status = error && .service.name = "paymentflow-backend" }
```

3. Click a trace ID to open the full trace waterfall.

### Via the Tempo HTTP API

```bash
# Search for recent error traces on the payment path
curl -G http://localhost:3200/api/search \
  --data-urlencode 'q={ .http.route =~ "/api/payments.*" && status = error }' \
  --data-urlencode 'start=1700000000' \
  --data-urlencode 'end=1700003600'

# Fetch a specific trace by ID
curl http://localhost:3200/api/traces/<trace-id>
```

---

## 7. Operational Guidance

### Sampling drop ratio is high (> 90%)

A drop ratio above 90% means very few traces are being retained. Check:

1. The baseline sampling percentage in `monitoring/tempo.yml`.
2. That the error and slow policies are correctly evaluating spans (verify
   `tempo_sampler_traces_sampled_total{policy="errors-policy"}` is non-zero
   during known error events).
3. That the OpenTelemetry collector is forwarding spans to Tempo's gRPC endpoint
   (`localhost:4317` or the configured `OTEL_EXPORTER_OTLP_ENDPOINT`).

### Tempo is not receiving spans

```bash
# Check the distributor is accepting spans
curl http://localhost:3200/metrics | grep tempo_distributor_spans_received_total
```

If the counter is zero, verify:
- The OpenTelemetry collector is running and configured to export to Tempo.
- The backend `OTEL_EXPORTER_OTLP_ENDPOINT` env var points to the collector.
- No network policy blocks port 4317 or 4318.

### Increasing slow trace threshold

If the `slow-traces-policy` is retaining too many traces (storage cost too high),
raise `threshold_ms` in `monitoring/tempo.yml` via a PR. The threshold should
remain at or below the SLO-2 target (currently 2 000 ms p99).

### Storage backend for production

Change `storage.trace.backend: local` to `gcs`, `s3`, or `azure` in production.
Provide bucket credentials via environment variables or Kubernetes Secret mounts.
See the [Tempo storage documentation](https://grafana.com/docs/tempo/latest/configuration/#storage).

---

*Last reviewed: 2026-12-19. Update this document whenever the sampling
strategy, retention policy, or Tempo configuration changes.*
