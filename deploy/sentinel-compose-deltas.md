# Intentional Deltas: Compose Sentinel vs Production

This document enumerates every known difference between the local
`docker-compose.sentinel.yml` topology and the production Redis Sentinel
deployment. Each delta is intentional and kept for a documented reason.
When a delta is closed (compose brought to full parity), remove it from this list.

---

## 1. No Redis AUTH / TLS

**Compose:** No password, no TLS.  
**Production:** Redis `requirepass` / `AUTH` is set on both primary and sentinels; traffic between nodes is TLS-encrypted.  
**Why:** Local dev runs on a trusted Docker bridge network. Adding credentials would require every developer to manage secrets locally without meaningful security gain.

---

## 2. No persistence (RDB / AOF disabled)

**Compose:** `--save "" --appendonly no` on all Redis nodes — data is lost when containers restart.  
**Production:** RDB snapshots and/or AOF are enabled depending on the data-durability tier of each deployment.  
**Why:** Local dev stacks are ephemeral; persistence would slow startup and waste disk I/O on developer machines.

---

## 3. No resource limits on sentinel containers

**Compose:** No `deploy.resources` constraints on `sentinel1`, `sentinel2`, or `sentinel3`.  
**Production:** Each sentinel pod has CPU/memory requests and limits set in the Kubernetes manifest.  
**Why:** Docker Compose on a dev machine should not artificially restrict resources. Compose resource limits are also not respected outside Swarm mode.

---

## 4. Sentinel `failover-timeout` differs from production

**Compose:** `sentinel failover-timeout mymaster 10000` (10 s).  
**Production:** May be tuned to a different value (commonly 30 000–60 000 ms) depending on observed network latency.  
**Why:** A shorter timeout speeds up local failover drills and manual testing without affecting production SLAs.

---

## 5. Service-name DNS vs StatefulSet pod DNS

**Compose:** Sentinels and replicas reference the primary by Docker Compose service name (`redis`), resolved by Docker's internal DNS.  
**Production:** Each pod is addressed by its stable StatefulSet DNS entry (e.g. `redis-0.redis-headless.default.svc.cluster.local`).  
**Why:** Docker Compose does not support stable pod-style DNS. The sentinel `monitor` directive uses `redis` as the initial seed; after the first failover both resolve correctly within the bridge network.

---

## 6. No `min-replicas-to-write` on replica nodes themselves

**Compose:** `min-replicas-to-write 1` and `min-replicas-max-lag 10` are set on the primary only. Replica nodes are ephemeral and do not carry this configuration forward after a failover in the compose environment.  
**Production:** The promoted replica immediately inherits the full `redis.conf`, which includes these durability settings.  
**Why:** Compose containers start from a plain `redis:7-alpine` image with no persisted config. After a Sentinel-triggered failover the new primary will not have these flags until the stack is restarted. This is acceptable for local testing but means the drill should be re-run after any failover to validate the full flow.

---

## 7. `down-after-milliseconds` matches production

**Compose:** `sentinel down-after-milliseconds mymaster 5000` (5 s).  
**Production:** Also 5 000 ms per `deploy/runbook-redis-sentinel.md`.  
**Status:** ✅ In parity — no delta.
