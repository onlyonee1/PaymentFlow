# Deploy Runbook — Pod Startup Windows and Probe Thresholds

## Overview

This runbook documents the expected startup windows for each workload tier,
the probe configuration that gates liveness during initialization, and what to
do when a pod is killed before it finishes starting up.

---

## Why startup probes matter

Without a startup probe, the liveness probe begins checking immediately after
the container starts. During a deploy that runs database migrations, the
Node.js process can take 30–120 seconds to complete migrations and establish
all connections. If the liveness probe fires during that window and fails,
Kubernetes restarts the pod — which starts another migration run, creating a
restart loop that never converges.

The startup probe holds liveness checks in abeyance until the app first
responds successfully on its health endpoint. Only then does Kubernetes hand
off to the regular liveness and readiness probes.

---

## Startup budgets per tier

| Tier | Startup probe budget | Calculation | Typical observed startup |
|------|----------------------|-------------|--------------------------|
| **Backend** | 120 s | `failureThreshold: 24 × periodSeconds: 5` | 20–45 s (no migration), 60–90 s (with migration) |
| **Frontend** | 90 s | `failureThreshold: 18 × periodSeconds: 5` | 15–30 s (Next.js compile) |
| **Redis** | 30 s | `failureThreshold: 6 × periodSeconds: 5` | < 5 s |
| **MongoDB** | Managed by StatefulSet readiness probe | n/a | 20–40 s |

The backend budget of 120 s is intentionally larger than the worst-case
observed migration time (≈ 90 s on a cold database with many pending
migrations) to leave a margin for slow IO or cold-start container pulls.

---

## Probe separation per tier

Liveness and readiness probes are intentionally separated:

| Tier | Liveness endpoint | Readiness endpoint | Why |
|------|------------------|--------------------|-----|
| **Backend** | `GET /health/live` | `GET /health/ready` | Liveness only tests process responsiveness. A liveness failure restarts the pod. Readiness tests MongoDB + Redis + Horizon; a failure removes the pod from the load balancer without restarting it, allowing dependencies time to recover. |
| **Frontend** | `GET /` | `GET /` | Next.js has no dependency checks; both probes use the same route. |
| **Redis** | `redis-cli ping` | `redis-cli ping` | Redis is either up or not; no distinction needed. |

**Never use `/health/ready` for the liveness probe on the backend.** A
transient MongoDB or Redis outage would cause liveness to fail and restart the
pod, which cannot help restore a downstream dependency.

---

## Liveness and readiness thresholds

### Backend

```yaml
startupProbe:
  httpGet: { path: /health/live, port: 5000 }
  initialDelaySeconds: 5
  periodSeconds: 5
  timeoutSeconds: 3
  failureThreshold: 24     # 120 s budget

livenessProbe:
  httpGet: { path: /health/live, port: 5000 }
  periodSeconds: 20
  timeoutSeconds: 5
  failureThreshold: 3      # 60 s before restart (3 × 20 s)
  successThreshold: 1

readinessProbe:
  httpGet: { path: /health/ready, port: 5000 }
  initialDelaySeconds: 5
  periodSeconds: 10
  timeoutSeconds: 5
  failureThreshold: 3      # 30 s before removed from LB (3 × 10 s)
  successThreshold: 1
```

Rationale: liveness uses a longer period (20 s) to avoid false positives from
brief GC pauses. Readiness uses a shorter period (10 s) so traffic is restored
quickly once dependencies recover.

### Frontend

```yaml
startupProbe:
  httpGet: { path: /, port: 3000 }
  initialDelaySeconds: 5
  periodSeconds: 5
  timeoutSeconds: 5
  failureThreshold: 18     # 90 s budget

livenessProbe:
  httpGet: { path: /, port: 3000 }
  periodSeconds: 20
  timeoutSeconds: 5
  failureThreshold: 3

readinessProbe:
  httpGet: { path: /, port: 3000 }
  initialDelaySeconds: 5
  periodSeconds: 10
  timeoutSeconds: 5
  failureThreshold: 3
```

### Redis

```yaml
startupProbe:
  exec: { command: ["redis-cli", "ping"] }
  initialDelaySeconds: 2
  periodSeconds: 5
  timeoutSeconds: 3
  failureThreshold: 6      # 30 s budget

livenessProbe:
  exec: { command: ["redis-cli", "ping"] }
  periodSeconds: 20
  timeoutSeconds: 3
  failureThreshold: 3

readinessProbe:
  exec: { command: ["redis-cli", "ping"] }
  initialDelaySeconds: 2
  periodSeconds: 10
  timeoutSeconds: 3
  failureThreshold: 3
```

---

## Diagnosing restart loops on deploy

If a pod is stuck in `CrashLoopBackOff` or restarts repeatedly during a
rolling deploy:

1. **Check events** — `kubectl describe pod <pod-name>` → look for
   `Liveness probe failed` or `Startup probe failed` in the Events section.

2. **Check logs** — `kubectl logs <pod-name> --previous` to see the last
   run's output. Look for migration errors or failed dependency connections.

3. **Is the startup budget exhausted?** — If the pod restarts around the
   120 s mark and the logs show migrations still running, the migration is
   taking longer than the startup budget. Options:
   - Increase `failureThreshold` in `backend-deployment.yaml` temporarily.
   - Run the migration manually as a one-off Job before the rolling deploy.

4. **Is liveness firing too early?** — Confirm `startupProbe` is present in
   the manifest. If it was accidentally removed, Kubernetes will fire
   `livenessProbe` from container start, which will kill the pod during migrations.

5. **Is the app returning non-2xx on `/health/live`?** — The `/health/live`
   endpoint should return 200 as long as the Node.js process is alive, even
   when MongoDB is not yet connected. If it returns 5xx during startup,
   the app code needs to be fixed to not depend on database readiness for the
   liveness check.

---

## Verifying probe configuration

The test suite asserts probe presence and threshold sanity on every PR:

```bash
npx jest tests/issue-118-k8s-probes.test.js --forceExit
```

This checks:
- `startupProbe` is present on backend, frontend, redis, and MongoDB.
- `livenessProbe` uses `/health/live` (not `/health/ready`) on the backend.
- `readinessProbe` uses `/health/ready` on the backend.
- The startup budget is at least 60 s (`failureThreshold × periodSeconds ≥ 60`).
- `terminationGracePeriodSeconds` is set on all workloads.

---

## Related resources

- `deploy/k8s/backend-deployment.yaml` — probe configuration source of truth
- `deploy/k8s/frontend-deployment.yaml` — frontend probe configuration
- `deploy/k8s/redis.yaml` — Redis probe configuration
- `deploy/k8s/mongodb-statefulset.yaml` — MongoDB readiness probe
- `docs/docker-health-checks.md` — Docker Compose health check documentation
- `tests/issue-118-k8s-probes.test.js` — manifest probe assertion tests
