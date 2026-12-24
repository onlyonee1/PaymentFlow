# Runbook: Worker Node Drain

This runbook documents expected behavior when draining a Kubernetes node that
hosts worker or scheduler pods, and what to do when a PDB blocks a drain.

---

## Component Overview

| Component  | Deployment replicas | HPA minReplicas | PDB constraint         |
|------------|--------------------:|----------------:|------------------------|
| `worker`   | 2                   | 2               | `minAvailable: 1`      |
| `scheduler`| 1                   | —               | `maxUnavailable: 0`    |

---

## Expected Behavior During Deploys (Rolling Update Flow)

### Worker

The worker Deployment uses a standard rolling update strategy. During a deploy:

1. Kubernetes creates a new worker pod with the updated image.
2. Once the new pod passes its liveness probe (`GET /worker/health:9090`), traffic
   is handed off and the old pod receives `SIGTERM`.
3. `terminationGracePeriodSeconds: 90` gives the worker up to 90 seconds to finish
   any in-flight queue jobs before Kubernetes sends `SIGKILL`.
4. The PDB (`minAvailable: 1`) ensures at least one worker pod is running throughout
   the rollout, so the payment queue is never fully stalled.

**At HPA minReplicas of 2, one pod can drain at a time.** Do not manually scale below
2 replicas before a drain — this would cause the PDB to block the eviction.

### Scheduler

The scheduler is a singleton (`replicas: 1`). Its rolling update replaces the single
pod: a new pod starts, and the old one is terminated once the new one is ready. The
update causes a brief gap where only one pod is active; this is expected. The PDB
(`maxUnavailable: 0`) does **not** apply to rolling updates — it only governs
*voluntary* disruptions (evictions, node drains).

---

## PDB Constraints

### Worker PDB (`worker-pdb.yaml`)

```yaml
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: worker
```

- At least 1 worker pod must be available at any time during voluntary disruption.
- With 2+ replicas running (enforced by HPA), `kubectl drain` can evict one worker
  pod at a time. The scheduler will start a replacement pod automatically.
- If the HPA has scaled down to 1 replica (possible under very low load), the PDB
  will block eviction until the HPA scales back up. Wait for HPA to add a replica
  or manually scale to 2 before proceeding.

### Scheduler PDB (`scheduler-pdb.yaml`)

```yaml
spec:
  maxUnavailable: 0
  selector:
    matchLabels:
      app: scheduler
```

- Zero voluntary disruptions are allowed for the scheduler.
- `kubectl drain` on a node hosting the scheduler pod **will block** until you
  intervene manually (see the section below).
- This protects against missing scheduled payment reminders or reconciliation
  windows that result from the scheduler being briefly absent.

---

## How to Safely Drain a Node with Workers

### Pre-flight checks

```bash
# Verify HPA has at least 2 worker replicas running
kubectl get hpa worker
kubectl get pods -l app=worker

# Check current PDB status
kubectl get pdb worker scheduler
```

If `AVAILABLE` on the worker PDB shows `0`, resolve the underlying cause before
proceeding.

### Standard drain (workers only, no scheduler)

```bash
# Cordon the node so no new pods are scheduled onto it
kubectl cordon <node-name>

# Drain — Kubernetes will evict pods respecting PDB constraints
# --ignore-daemonsets skips DaemonSet pods (not managed by PDBs)
# --delete-emptydir-data allows eviction of pods using emptyDir volumes
kubectl drain <node-name> \
  --ignore-daemonsets \
  --delete-emptydir-data \
  --timeout=300s
```

Kubernetes will evict worker pods one at a time, waiting for each replacement to
become ready before evicting the next. With 2 replicas this takes roughly
90–120 seconds per pod (90 s termination grace + startup time).

### Drain when the node hosts the scheduler (required)

Because `maxUnavailable: 0` blocks voluntary eviction of the scheduler pod, you
must manually reschedule it **before** running `kubectl drain`:

```bash
# 1. Cordon the node
kubectl cordon <node-name>

# 2. Identify the scheduler pod on this node
kubectl get pods -l app=scheduler -o wide | grep <node-name>

# 3. Delete the scheduler pod — Kubernetes reschedules it on another node
#    (the Deployment controller brings it back immediately)
kubectl delete pod <scheduler-pod-name>

# 4. Confirm the scheduler pod is running on a different node
kubectl get pods -l app=scheduler -o wide

# 5. Now drain the node (scheduler is no longer there, so the PDB won't block)
kubectl drain <node-name> \
  --ignore-daemonsets \
  --delete-emptydir-data \
  --timeout=300s
```

> **Note:** Deleting the scheduler pod is a brief voluntary disruption you are
> explicitly orchestrating. The pod restarts within seconds on another node.
> Choose a low-traffic window for this step if possible.

---

## What to Do If a PDB Blocks a Drain

A drain that stops with an error like:

```
error when evicting pods/"worker-abc123" ... 
Cannot evict pod as it would violate the pod's disruption budget.
```

means the PDB constraint cannot be satisfied at the current replica count.

### Diagnosis

```bash
# Check how many pods are disrupted / available right now
kubectl describe pdb worker
kubectl describe pdb scheduler

# Check HPA status — it may still be scaling up
kubectl describe hpa worker
```

### Common causes and fixes

| Cause | Fix |
|-------|-----|
| HPA scaled worker down to 1 replica | Wait for HPA to scale back to 2, or `kubectl scale deployment worker --replicas=2` |
| A worker pod is in a crash loop (CrashLoopBackOff) | Investigate and fix the crashing pod; PDB counts only Running/Ready pods |
| Scheduler pod stuck on the node | Follow the manual delete steps above |
| Node is unresponsive and pod is stuck | Use `--force --grace-period=0` **only** after confirming no payment jobs are in-flight (check queue depth in Grafana) |

### Force drain (last resort)

```bash
# ONLY use this if the node is unresponsive AND you have confirmed no jobs
# are actively processing. Skips PDB checks entirely.
kubectl drain <node-name> \
  --ignore-daemonsets \
  --delete-emptydir-data \
  --force \
  --grace-period=0
```

After a forced drain, verify the payment queue is healthy and no jobs were lost:

```bash
# Check queue depth and error rate in Grafana dashboards or via CLI
kubectl logs -l app=worker --since=10m | grep -E "error|failed|SIGKILL"
```

---

## Updating These Constraints

If `worker-hpa.yaml` `minReplicas` changes, revisit `worker-pdb.yaml`:

- `minAvailable` must remain strictly less than `minReplicas`, otherwise the PDB
  blocks all evictions when the HPA is at its minimum.
- Current safe relationship: `minAvailable (1) < minReplicas (2)`.

Changes to PDB values should be reviewed by the platform team and reflected in
the corresponding test (`tests/issue923-worker-pdb.test.js`).
