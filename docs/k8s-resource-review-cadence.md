# Kubernetes Resource Review Cadence

> Companion to [`docs/k8s-resource-sizing.md`](./k8s-resource-sizing.md).

This document describes how and when to revisit CPU and memory requests/limits
for the PaymentFlow Kubernetes workloads so values stay grounded in real
utilization rather than drifting from stale estimates.

---

## Quarterly Review Schedule

Reviews are due on the 15th of the first month of each quarter:

| Quarter | Review date |
|---------|-------------|
| Q1 | January 15 |
| Q2 | April 15 |
| Q3 | July 15 |
| Q4 | October 15 |

The engineer completing the review updates the
`paymentflow.io/resource-sizing-reviewed` annotation in each manifest and opens
a PR with the rationale (see below).

---

## Collecting Utilization Data

### Ad-hoc snapshot — kubectl top

```bash
# Current pod-level CPU and memory consumption
kubectl top pods -n <namespace> --containers

# Node-level headroom
kubectl top nodes
```

`kubectl top` gives a point-in-time reading. Use it to sanity-check
Prometheus data, not as the sole basis for sizing decisions.

### Prometheus queries

Run these queries over the **previous 90 days** (covering at least one
end-of-term fee-collection cycle):

**CPU — p95 usage per container (cores)**

```promql
histogram_quantile(
  0.95,
  sum by (container, pod, le) (
    rate(container_cpu_usage_seconds_total{namespace="<namespace>"}[5m])
  )
)
```

**Memory — p95 working-set bytes per container**

```promql
histogram_quantile(
  0.95,
  sum by (container, pod, le) (
    container_memory_working_set_bytes{namespace="<namespace>"}
  )
)
```

`container_memory_working_set_bytes` is the value the kernel OOM killer uses
and is what Kubernetes compares against the memory limit — prefer it over
`container_memory_usage_bytes` (which includes reclaimable page cache).

---

## How to Update the Manifests

1. **Determine p95 values** from the Prometheus queries above for each workload
   (`backend`, `frontend`, `redis`, `mongodb`).

2. **Set requests** equal to the p95 observed value, rounded up to the nearest
   sensible unit (e.g. 10m for CPU, 8Mi for memory).

3. **Set limits** using the standard multipliers:
   - CPU limit = 2 × request
   - Memory limit = 1.5 × request (round up to nearest 64Mi)

4. **Update the pod-template annotations** in each affected manifest:

   ```yaml
   annotations:
     paymentflow.io/resource-sizing-source: "utilization-baseline-<YEAR>Q<N>"
     paymentflow.io/resource-sizing-rationale: "See docs/k8s-resource-sizing.md; requests=p95 observed, limits=2x CPU / 1.5x memory"
     paymentflow.io/resource-sizing-reviewed: "<YYYY-MM-DD>"
   ```

   Files to update:
   - `deploy/k8s/backend-deployment.yaml`
   - `deploy/k8s/frontend-deployment.yaml`
   - `deploy/k8s/redis.yaml`
   - `deploy/k8s/mongodb-statefulset.yaml`

5. **Update `docs/k8s-resource-sizing.md`** — revise the sizing tables and
   note the measurement date in each workload section.

6. **Open a PR** with:
   - Title: `feat(k8s): right-size resource requests <YEAR>Q<N> utilization review`
   - Body: include the raw p95 values, the resulting request/limit pairs, the
     Prometheus query time range, and `Closes #<issue>`.

7. **Run the manifest tests** to confirm annotations and resource fields are
   present before merging:

   ```bash
   npx jest deploy/k8s/tests/resource-sizing.test.js
   ```

---

## Reference

- Sizing values and workload rationale: [`docs/k8s-resource-sizing.md`](./k8s-resource-sizing.md)
- HPA configuration: `deploy/k8s/backend-hpa.yaml`, `deploy/k8s/worker-hpa.yaml`
- Prometheus alert thresholds: see the "OOM and Throttling Behaviour" section
  of `docs/k8s-resource-sizing.md`
