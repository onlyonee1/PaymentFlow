# On-Call Triage Index

> **Purpose:** map an observed incident signature to the first action, the
> diagnostic commands, and the owning runbook — keyed to the Prometheus alert
> names that actually page. Start here during Phase 1 of
> [`incident-response-checklist.md`](./incident-response-checklist.md), then
> follow the linked runbook.
>
> **Drift control:** every alert name below is validated against
> `monitoring/alerts/*.yml` by
> `tests/issue-962-oncall-triage-doc.test.js`. An alert added or renamed
> without a triage row fails CI; a post-incident review that discovers a new
> signature must add it here (see the required action item in Phase 6 of the
> incident checklist).

---

## 1. How to use this index

1. Identify the firing alert name (PagerDuty / Alertmanager payload, or the
   Grafana alert panel).
2. Find the signature block below that lists that alert name.
3. Run the diagnostic commands in order — they are deliberately cheap reads
   (`/health`, `/metrics`, log tails, admin read-only endpoints) so the first
   five minutes are spent establishing facts, not guessing.
4. Apply the immediate actions; escalate using the criteria listed with the
   signature and the severity table in the incident checklist (§2).

Severity defaults: anything that stops payment creation or confirmation for all
tenants is SEV-1; single-tenant or degraded paths are SEV-2; everything else
starts at SEV-3 and is re-graded as facts arrive.

## 2. Signature quick-reference table

| # | Incident signature | Alert name(s) | Owning runbook | Immediate action (first 5 minutes) |
|---|---|---|---|---|
| 1 | Webhook delivery exhaustion | `WebhookDeadLetterGrowing`, `WebhookHighFailureRate`, `WebhookEndpointConsecutiveFailures`, `WebhookPermanent4xxSpike`, `WebhookStaleRetry`, `WebhookHighLatency`, `SLOWebhookSuccessFastBurn`, `SLOWebhookSuccessSlowBurn` | [`runbooks/slo-webhook-delivery.md`](./runbooks/slo-webhook-delivery.md) | Confirm whether failures are one endpoint or many schools; check the DLQ and stop retry storms before touching code |
| 2 | Horizon breaker trips | `HorizonCircuitBreakerOpen`, `HorizonFailoverEventsOccurring`, `HorizonAllEndpointsUnavailable`, `HorizonRateLimitedDespiteBudget`, `HorizonPollBudgetSaturated`, `HorizonPollBudgetCollapsed`, `HorizonPollSchoolFallingBehind` | [`runbooks/slo-reconciliation-lag.md`](./runbooks/slo-reconciliation-lag.md), circuit-open runbook in [`circuit-breakers.md`](./circuit-breakers.md) | Stop new submissions if failures are widespread; never mark unknown payments failed |
| 3 | Queue dead-letter growth | `SLODeadLetterGrowing`, `PaymentDeadLetterQueueDepthHigh`, `SLORetryQueueDepthWarning`, `SLORetryQueueDepthCritical`, `PaymentQueueBackpressureHighWater`, `PaymentQueueNearCapacity`, `TransactionQueueBacklogSustained` | [`runbooks/slo-retry-queue.md`](./runbooks/slo-retry-queue.md) | Identify the dominant failure reason before draining anything; confirm the retry worker is alive |
| 4 | API 5xx surge / availability burn | `ApiHigh5xxRateWarning`, `ApiHigh5xxRateCritical`, `SLOApiAvailabilityFastBurn`, `SLOApiAvailabilitySlowBurn`, `SLOApiFiveMinuteErrorRate`, `PaymentBackendRepeatedErrors`, `PaymentProcessingErrors` | [`runbooks/slo-api-availability.md`](./runbooks/slo-api-availability.md) | Check Mongo and Horizon breakers first (the two usual root causes), then recent deploys |
| 5 | API / payment latency regression | `ApiLatencyP95High`, `ApiLatencyP99Critical`, `SLOPaymentIntentP95`, `SLOPaymentListP95`, `SLOPaymentLatencyFastBurn`, `SLOPaymentLatencySlowBurn`, `PaymentProcessingLatencyHigh` | [`runbooks/slo-payment-latency.md`](./runbooks/slo-payment-latency.md) | Separate write-path from read-path latency; check queue depth and Mongo write latency |
| 6 | Reconciliation mismatch / lag | `PaymentReconciliationMismatchRateHigh`, `SLOReconciliationLagWarning`, `SLOReconciliationLagCritical` | [`runbooks/slo-reconciliation-lag.md`](./runbooks/slo-reconciliation-lag.md) | Treat as a payment-integrity incident: snapshot before remediating |
| 7 | Price-feed staleness | `PriceFeedStalenessWarning`, `PriceFeedStale`, `PriceFeedNoRecentSuccess` | [`runbooks/price-feed-staleness.md`](./runbooks/price-feed-staleness.md) | Confirm stale-while-revalidate is serving cached rates; do not refresh intents from a dead feed |
| 8 | MongoDB outage / degradation | `MongoDBDisconnected`, `MongoDBConnectionErrorsElevated`, `MongoDBMemoryHigh` | [`operator-runbooks.md`](./operator-runbooks.md) (§ Mongo Or Database Down) | Stop payment writes and workers before they perform unpersistable external writes |
| 9 | Redis degradation | `RedisMemoryHigh`, `RedisMemoryCritical`, `RedisNoReplicasConnected`, `RedisReplicationLagHigh` | [`runbooks/redis-degradation.md`](./runbooks/redis-degradation.md) | Put payment creation into read-only mode if jobs cannot be durably enqueued |
| 10 | Heap / resource pressure | `NodeHeapUsageHigh`, `BackendMemoryHigh`, `BackendMemoryCritical`, `FrontendMemoryHigh`, `BackendCPUThrottled` | [`operator-runbooks.md`](./operator-runbooks.md) | Correlate with traffic and recent deploys; scale out before restarting in-place |
| 11 | Leader election faults | `LeaderElectionSplitBrain`, `LeaderElectionNoLeader`, `LeaderElectionChurning` | [`operator-runbooks.md`](./operator-runbooks.md) (§ General Incident Steps) | Confirm exactly one leader; freeze deploys while split-brain persists |
| 12 | Payment limits misfiring | `PaymentLimitTriggeredFrequently`, `PaymentLimitBlockingMostPayments` | [`payment-limits.md`](./payment-limits.md) | Compare trigger volume with the configured thresholds before changing limits |
| 13 | Receipt generation failures | `ReceiptGenerationFailures`, `ReceiptGenerationSystemicFailure` | [`operator-runbooks.md`](./operator-runbooks.md) (§ General Incident Steps) | Separate email-transport failures from receipt-render failures |
| 14 | Soroban instruction budget | `SorobanInstructionBudgetHigh`, `SorobanInstructionBudgetCritical` | [`operator-runbooks.md`](./operator-runbooks.md) (§ General Incident Steps) | Stop contract upgrades/submissions; capture the failing invocation envelope |
| 15 | Log shipping / auth anomalies | `FluentBitInputStalled`, `FluentBitOutputErrors`, `AuthFailureSpike` | [`log-shipping.md`](./log-shipping.md), [`security.md`](./security.md) | Preserve logs before any restart (they are incident evidence) |
| 16 | Backup staleness | `BackupStale`, `BackupCriticallyStale`, `BackupNotRun`, `BackupRestoreTestStale`, `BackupVerificationStale` | [`runbooks/backup-restore.md`](./runbooks/backup-restore.md) | Verify the newest backup artifact exists before anything else; treat prolonged staleness as an RPO incident |
| 17 | Administrative-change alerts | `AdminAlertFired` | [`operator-runbooks.md`](./operator-runbooks.md) (§ Key Rotation) | Correlate the alert with the audit log entry for the privileged mutation |

## 3. Per-signature playbooks

Each block lists the alert names it covers, the immediate actions, the
diagnostic commands to run in order, and the escalation criteria.

### 3.1 Webhook delivery exhaustion

Alerts: `WebhookDeadLetterGrowing`, `WebhookHighFailureRate`,
`WebhookEndpointConsecutiveFailures`, `WebhookPermanent4xxSpike`,
`WebhookStaleRetry`, `WebhookHighLatency`, `SLOWebhookSuccessFastBurn`,
`SLOWebhookSuccessSlowBurn`.

- **Immediate actions:** establish whether one endpoint or many schools are
  failing (a single endpoint points at the integrator; many point at us);
  disable the affected endpoint (`isActive: false`) rather than letting the
  retry schedule hammer it; do not replay from the DLQ until the receiving
  service confirms it is healthy.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/api/admin/webhooks/dlq -H "Authorization: Bearer <token>" | jq .
  curl -s https://<host>/metrics | grep -E 'webhook_delivery_total|webhook_dead_letter_total|webhook_endpoint_consecutive_failures'
  kubectl logs deployment/backend --since=30m | grep -i webhook
  ```
- **Escalate when:** `webhook_dead_letter_total` keeps growing after retries are
  paused (possible systemic sender defect) — SEV-2; a `WebhookPermanent4xxSpike`
  across multiple schools (possible payload regression on our side) — SEV-2;
  the SLO-3 fast-burn alert fires — SEV-2, Security Lead only if secret misuse
  is suspected.
- **Owning runbook:** [`runbooks/slo-webhook-delivery.md`](./runbooks/slo-webhook-delivery.md).

### 3.2 Horizon breaker trips

Alerts: `HorizonCircuitBreakerOpen`, `HorizonFailoverEventsOccurring`,
`HorizonAllEndpointsUnavailable`, `HorizonRateLimitedDespiteBudget`,
`HorizonPollBudgetSaturated`, `HorizonPollBudgetCollapsed`,
`HorizonPollSchoolFallingBehind`.

- **Immediate actions:** stop new transaction submissions when failures are
  widespread; keep reconciliation retries on their bounded backoff; switch to an
  approved backup endpoint only if configured; never mark payments of unknown
  on-chain state as failed.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/health | jq .
  curl -s https://<host>/metrics | grep -E 'horizon_circuit_breaker_state|horizon_rate_limited_total|horizon_poll_budget_remaining|horizon_unreachable_since_seconds'
  curl -s "https://horizon-testnet.stellar.org/" -o /dev/null -w '%{http_code}\n'
  ```
- **Escalate when:** `HorizonAllEndpointsUnavailable` fires (no Horizon left) —
  SEV-1; `HorizonPollBudgetCollapsed` (budget sizing regression) — SEV-2 with
  the blockchain operator; reconciliation lag keeps rising after Horizon
  recovers — SEV-2.
- **Owning runbooks:** [`runbooks/slo-reconciliation-lag.md`](./runbooks/slo-reconciliation-lag.md)
  and the circuit-open runbook in [`circuit-breakers.md`](./circuit-breakers.md).

### 3.3 Queue dead-letter growth

Alerts: `SLODeadLetterGrowing`, `PaymentDeadLetterQueueDepthHigh`,
`SLORetryQueueDepthWarning`, `SLORetryQueueDepthCritical`,
`PaymentQueueBackpressureHighWater`, `PaymentQueueNearCapacity`,
`TransactionQueueBacklogSustained`.

- **Immediate actions:** identify the dominant failure reason before draining
  anything (retrying poison jobs amplifies load); confirm the retry/queue
  worker is alive; if jobs cannot be durably enqueued, put payment creation
  into read-only mode; review the DLQ entries rather than bulk-replaying.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/api/admin/retry-queue -H "Authorization: Bearer <token>" | jq .
  curl -s https://<host>/api/payments/dlq -H "Authorization: Bearer <token>" | jq '. | length'
  curl -s https://<host>/metrics | grep -E 'queue_depth|queue_failed|payment_processor_queue_depth|pending_verification_backlog'
  kubectl get pods -l role=worker
  ```
- **Escalate when:** depth exceeds the SEV-2 threshold (200) or keeps rising
  with the worker healthy — SEV-2; dead-letter entries appear for more than one
  school with the same failure reason — SEV-2 with the API operator; the
  transaction queue is sustained backlogged during fee-collection peak — SEV-3
  monitored hourly.
- **Owning runbook:** [`runbooks/slo-retry-queue.md`](./runbooks/slo-retry-queue.md).

### 3.4 API 5xx surge / availability burn

Alerts: `ApiHigh5xxRateWarning`, `ApiHigh5xxRateCritical`,
`SLOApiAvailabilityFastBurn`, `SLOApiAvailabilitySlowBurn`,
`SLOApiFiveMinuteErrorRate`, `PaymentBackendRepeatedErrors`,
`PaymentProcessingErrors`.

- **Immediate actions:** check the two usual root causes first — MongoDB
  connection state and the Horizon circuit breakers; then check for a recent
  deployment; freeze non-essential deploys while triaging.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/health | jq .
  curl -s https://<host>/metrics | grep -E 'mongodb_connection_state|http_request_duration_seconds_count'
  kubectl get deployment backend -o jsonpath='{.spec.template.spec.containers[0].image}'
  kubectl logs deployment/backend --since=15m | grep -E 'error|fatal' | tail -50
  ```
- **Escalate when:** the critical 5xx alert or the fast-burn availability alert
  fires — SEV-1; repeated backend errors span multiple tenants — SEV-2.
- **Owning runbook:** [`runbooks/slo-api-availability.md`](./runbooks/slo-api-availability.md)
  and the general incident steps in [`operator-runbooks.md`](./operator-runbooks.md).

### 3.5 API / payment latency regression

Alerts: `ApiLatencyP95High`, `ApiLatencyP99Critical`, `SLOPaymentIntentP95`,
`SLOPaymentListP95`, `SLOPaymentLatencyFastBurn`, `SLOPaymentLatencySlowBurn`,
`PaymentProcessingLatencyHigh`.

- **Immediate actions:** separate write-path (intent creation) from read-path
  (list) latency — compare the current numbers with the committed
  [performance baseline](./performance/baseline-2026-11-23.md); check queue depth and Mongo
  write latency before suspecting the load path itself.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'http_request_duration_seconds|payment_processing_duration_seconds|sync_duration_seconds'
  curl -s https://<host>/api/admin/retry-queue -H "Authorization: Bearer <token>" | jq '.depth // .'
  kubectl top pods
  ```
- **Escalate when:** intent P95 exceeds the SLO target (500 ms) or list P95
  exceeds 300 ms for a full evaluation window — SEV-2; P99 critical alert fires
  — SEV-2; latency regression coincides with a deploy — page the API operator
  immediately.
- **Owning runbook:** [`runbooks/slo-payment-latency.md`](./runbooks/slo-payment-latency.md).

### 3.6 Reconciliation mismatch / lag

Alerts: `PaymentReconciliationMismatchRateHigh`, `SLOReconciliationLagWarning`,
`SLOReconciliationLagCritical`.

- **Immediate actions:** treat as a payment-integrity incident — snapshot the
  database before remediating; confirm deferral/rate-limit state before
  blaming data; never auto-correct amounts, flag for manual review.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/consistency -H "Authorization: Bearer <token>" | jq .
  curl -s https://<host>/metrics | grep -E 'payment_reconciliation_mismatch_rate|pending_verification_backlog|stuck_payments'
  ```
- **Escalate when:** any confirmed mismatch between stored payments and on-chain
  state — SEV-1 payment-integrity path (notify the product owner as well);
  lag critical while Horizon is healthy — SEV-2.
- **Owning runbook:** [`runbooks/slo-reconciliation-lag.md`](./runbooks/slo-reconciliation-lag.md)
  plus the payment-integrity scenario in
  [`incident-response-checklist.md`](./incident-response-checklist.md).

### 3.7 Price-feed staleness

Alerts: `PriceFeedStalenessWarning`, `PriceFeedStale`,
`PriceFeedNoRecentSuccess`.

- **Immediate actions:** confirm stale-while-revalidate is still serving cached
  rates (payment collection must not hard-block); check provider status for
  CoinGecko and Coinbase; do not refresh payment-intent rate locks from a dead
  feed — let intents expire and re-lock.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'price_feed_available|price_feed_staleness_seconds'
  curl -s https://<host>/api/payments/rates -H "Authorization: Bearer <token>" | jq .
  ```
- **Escalate when:** staleness exceeds the stale threshold (1 hour) and fiat
  conversion availability drops — SEV-2; rates served stale beyond the
  documented grace period for schools collecting fees — SEV-2 with the API
  operator.
- **Owning runbook:** [`runbooks/price-feed-staleness.md`](./runbooks/price-feed-staleness.md).

### 3.8 MongoDB outage / degradation

Alerts: `MongoDBDisconnected`, `MongoDBConnectionErrorsElevated`,
`MongoDBMemoryHigh`.

- **Immediate actions:** stop new payment writes; stop workers before they
  perform external writes that cannot be persisted; preserve logs and metrics;
  restore service or fail over, then run integrity checks before re-enabling
  workers.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'mongodb_connection_state|mongodb_connection_errors_total'
  kubectl get pods -l app=mongodb
  kubectl logs <mongodb-pod> --since=30m | tail -50
  ```
- **Escalate when:** API cannot load sessions/tenants/payments — SEV-1; memory
  pressure without connectivity loss — SEV-3 escalating to SEV-2 if eviction
  latency appears.
- **Owning runbook:** [`operator-runbooks.md`](./operator-runbooks.md) (§ Mongo Or
  Database Down).

### 3.9 Redis degradation

Alerts: `RedisMemoryHigh`, `RedisMemoryCritical`, `RedisNoReplicasConnected`,
`RedisReplicationLagHigh`.

- **Immediate actions:** put payment creation into read-only mode if jobs
  cannot be durably enqueued; confirm queued jobs are preserved; restart
  workers only after health is restored.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'redis_connected|queue_depth'
  kubectl get pods -l app=redis
  redis-cli -h <redis-host> info memory | grep -E 'used_memory_human|maxmemory_human'
  ```
- **Escalate when:** no replicas connected in production — SEV-2; critical
  memory with eviction risk — SEV-2; queue writes failing — SEV-1 for the
  async payment path.
- **Owning runbook:** [`runbooks/redis-degradation.md`](./runbooks/redis-degradation.md).

### 3.10 Heap / resource pressure

Alerts: `NodeHeapUsageHigh`, `BackendMemoryHigh`, `BackendMemoryCritical`,
`FrontendMemoryHigh`, `BackendCPUThrottled`.

- **Immediate actions:** correlate with traffic level and recent deploys;
  prefer scaling out (the backend HPA targets 70 % average CPU) over in-place
  restarts; capture a heap profile before restarting if memory is the symptom.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'nodejs_heap_used_ratio|process_resident_memory_bytes'
  kubectl top pods
  kubectl get hpa backend
  ```
- **Escalate when:** critical memory or sustained CPU throttling — SEV-2;
  heap climbing monotonically across restarts (suspected leak) — SEV-2 and an
  incident-followup issue.
- **Owning runbook:** [`operator-runbooks.md`](./operator-runbooks.md) (§ General
  Incident Steps, Backend auto-scaling).

### 3.11 Leader election faults

Alerts: `LeaderElectionSplitBrain`, `LeaderElectionNoLeader`,
`LeaderElectionChurning`.

- **Immediate actions:** confirm exactly one leader; freeze deploys while
  split-brain persists; if churn is caused by an unstable dependency (Redis),
  treat that as the root cause signature instead.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'leader_election_is_leader|leader_election_tenure_seconds|worker_is_leader'
  kubectl logs deployment/backend --since=30m | grep -i leader
  ```
- **Escalate when:** split-brain or no leader for more than one evaluation
  interval — SEV-2; churn alongside duplicate job execution — SEV-2 with the
  database operator.
- **Owning runbook:** [`operator-runbooks.md`](./operator-runbooks.md) (§ General
  Incident Steps).

### 3.12 Payment limits misfiring

Alerts: `PaymentLimitTriggeredFrequently`, `PaymentLimitBlockingMostPayments`.

- **Immediate actions:** compare trigger volume with the configured thresholds
  before changing any limit; confirm whether the blocked payments share a
  school, asset, or amount profile.
- **Diagnostics:**
  ```sh
  curl -s https://<host>/metrics | grep -E 'payment_limit_triggered_total|suspicious_payment_flagged'
  curl -s https://<host>/api/payments/limits -H "Authorization: Bearer <token>" | jq .
  ```
- **Escalate when:** a majority of legitimate payments are blocked — SEV-2;
  limits tripped by a single tenant's normal fee-collection peak — SEV-3 with a
  threshold-review action item.
- **Owning reference:** [`payment-limits.md`](./payment-limits.md).

### 3.13 Receipt generation failures

Alerts: `ReceiptGenerationFailures`, `ReceiptGenerationSystemicFailure`.

- **Immediate actions:** separate email-transport failures from
  receipt-render failures (the alert names differ by scope); re-send failed
  receipts only after the render path is confirmed healthy.
- **Diagnostics:**
  ```sh
  kubectl logs deployment/backend --since=30m | grep -i receipt
  curl -s https://<host>/metrics | grep -E 'notification_sent_total'
  ```
- **Escalate when:** the systemic-failure alert fires — SEV-2; receipt loss for
  confirmed payments that schools rely on for reconciliation — SEV-2.
- **Owning runbook:** [`operator-runbooks.md`](./operator-runbooks.md) (§ General
  Incident Steps).

### 3.14 Soroban instruction budget

Alerts: `SorobanInstructionBudgetHigh`, `SorobanInstructionBudgetCritical`.

- **Immediate actions:** stop contract upgrades and further submissions;
  capture the failing invocation envelope and its estimated instructions;
  keep payment reads available.
- **Diagnostics:**
  ```sh
  kubectl logs deployment/backend --since=30m | grep -iE 'soroban|instruction|budget'
  ```
- **Escalate when:** the critical alert fires — SEV-2 with the blockchain
  operator; a contract upgrade had to be paused — invoke the contract
  emergency procedure in [`contract-emergency.md`](./contract-emergency.md).
- **Owning runbook:** [`operator-runbooks.md`](./operator-runbooks.md) (§ General
  Incident Steps).

### 3.15 Log shipping / auth anomalies

Alerts: `FluentBitInputStalled`, `FluentBitOutputErrors`, `AuthFailureSpike`.

- **Immediate actions:** preserve logs before any restart (they are incident
  evidence); for auth spikes, check the audit log for credential misuse before
  concluding it is noise; never rotate credentials during evidence collection
  without the Security Lead.
- **Diagnostics:**
  ```sh
  kubectl logs -l app=fluent-bit --since=30m | tail -50
  curl -s https://<host>/metrics | grep -E 'http_request_duration_seconds_count.*status="401"'
  ```
- **Escalate when:** auth failures spike with successful logins from unfamiliar
  principals — page the Security Lead immediately (SEV-1 credential-exposure
  path); log shipping stalled for more than an hour — SEV-3.
- **Owning references:** [`log-shipping.md`](./log-shipping.md) and
  [`security.md`](./security.md).

### 3.16 Backup staleness

Alerts: `BackupStale`, `BackupCriticallyStale`, `BackupNotRun`,
`BackupRestoreTestStale`, `BackupVerificationStale`.

- **Immediate actions:** verify the newest backup artifact exists and is
  readable before anything else; treat prolonged staleness as an RPO incident,
  not a monitoring nuisance; do not run destructive restore commands.
- **Diagnostics:**
  ```sh
  ./scripts/verify-latest-backup.sh
  curl -s https://<host>/metrics | grep -E 'backup_last_success_timestamp_seconds|last_backup_verification_age_seconds|last_backup_restore_test_age_seconds'
  ls -lh backups/
  ```
- **Escalate when:** no successful backup within the RPO window — SEV-2 with the
  database operator; a restore test has never succeeded — SEV-2 and a
  blocking action item before the next deploy.
- **Owning runbook:** [`runbooks/backup-restore.md`](./runbooks/backup-restore.md).

### 3.17 Administrative-change alerts

Alerts: `AdminAlertFired`.

- **Immediate actions:** correlate the alert with the audit-log entry for the
  privileged mutation; confirm the actor and the change are expected; if the
  change was not sanctioned, follow the credential-exposure scenario.
- **Diagnostics:**
  ```sh
  curl -s "https://<host>/api/audit?limit=20" -H "Authorization: Bearer <token>" | jq .
  ```
- **Escalate when:** the mutation cannot be attributed to a known operator —
  page the Security Lead (SEV-1 path); the change altered payment or signing
  configuration — SEV-2.
- **Owning reference:** [`operator-runbooks.md`](./operator-runbooks.md) (§ Key
  Rotation) and [`authorization-matrix.md`](./authorization-matrix.md).

## 4. Keeping this index current

- `tests/issue-962-oncall-triage-doc.test.js` parses every file under
  `monitoring/alerts/` and fails CI if an alert name has no triage entry, if a
  linked runbook is missing on disk, or if the incident checklist stops
  requiring new signatures after a post-incident review.
- Post-incident reviews (Phase 6 of
  [`incident-response-checklist.md`](./incident-response-checklist.md)) must add
  any newly observed signature here as a required action item, alongside the
  runbook and alert-name updates.
- Alert ownership and dashboard mapping live in
  [`observability-dashboards-alert-ownership.md`](./observability-dashboards-alert-ownership.md);
  change both documents together.
