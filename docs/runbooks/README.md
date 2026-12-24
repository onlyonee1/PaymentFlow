# PaymentFlow Runbook Index

> **Single source of truth for operational runbooks during incidents.**
> Every alert in `monitoring/alerts/*.yml` routes exclusively to an indexed runbook listed on this page.

**Index Owner:** Platform / SRE  
**Index Last Audited:** 2026-12-23  
**Standard Review Cadence:** **90 days** (quarterly) for all operational runbooks

---

## Review Cadence & Staleness Policy

- Every authoritative runbook must be reviewed at least once every **90 days** by its owning team.
- A runbook whose **Last Reviewed** date is more than **90 days** before the audit date (`2026-12-23`, cutoff `2026-09-24`) is flagged **⚠️ Overdue** and requires an owner review PR to verify commands, thresholds, and escalation paths.
- Every runbook must open with **Scope**, **Prerequisites**, and **Success Criteria** so on-call operators can validate applicability within the first 60 seconds of an incident.
- Legacy redirect stubs are retained solely for backward-compatible links and must never be targeted by new alert rules.

---

## ⚠️ Runbooks Overdue for Review (> 90 Days)

The following runbooks exceed the 90-day review cadence as of `2026-12-23` and are flagged for immediate owner review:

| Runbook | Owning Team | Last Reviewed | Age (Days) | Action Required |
| --- | --- | --- | --- | --- |
| [`docs/runbooks/price-feed-staleness.md`](price-feed-staleness.md) | Backend / API | `2026-06-30` | 176 | Verify CoinGecko/Coinbase fallback thresholds and Grafana UID links |
| [`docs/runbooks/wallet-rotation.md`](wallet-rotation.md) | Blockchain / Payments | `2026-08-30` | 115 | Re-verify cursor reset and `rotateStellarAddress` steps on testnet |
| [`docs/operator-runbooks.md`](../operator-runbooks.md) | Platform / SRE | `2026-08-30` | 115 | Audit core outage playbooks and K8s overlay commands |

---

## Authoritative Runbooks (`docs/runbooks/`)

| Runbook | Path | Status | Owning Team | Last Reviewed | Cadence | Review Status |
| --- | --- | --- | --- | --- | --- | --- |
| [Asset Whitelist Upgrade](asset-whitelist-upgrade.md) | `docs/runbooks/asset-whitelist-upgrade.md` | Authoritative | Blockchain / Contracts | `2026-10-19` | 90 days | Current |
| [Backup and Recovery](backup-recovery.md) | `docs/runbooks/backup-recovery.md` | Authoritative | Platform / Database | `2026-11-23` | 90 days | Current |
| [Backup and Restore (Legacy Redirect)](backup-restore.md) | `docs/runbooks/backup-restore.md` | Legacy redirect -> `backup-recovery.md` | Platform / Database | `2026-11-23` | 90 days | Current |
| [Contract Upgrade Failure Recovery](contract-upgrade-failure.md) | `docs/runbooks/contract-upgrade-failure.md` | Authoritative | Blockchain / Contracts | `2026-09-30` | 90 days | Current |
| [Incident Response](incident-response.md) | `docs/runbooks/incident-response.md` | Authoritative | Platform / SRE | `2026-10-21` | 90 days | Current |
| [Price Feed Staleness](price-feed-staleness.md) | `docs/runbooks/price-feed-staleness.md` | Authoritative | Backend / API | `2026-06-30` | 90 days | ⚠️ Overdue |
| [Redis Degradation](redis-degradation.md) | `docs/runbooks/redis-degradation.md` | Authoritative | Platform / Backend | `2026-10-20` | 90 days | Current |
| [Secret Rotation](secret-rotation.md) | `docs/runbooks/secret-rotation.md` | Authoritative | Security / Platform | `2026-11-23` | 90 days | Current |
| [Secret Rotation Rollback](secret-rotation-rollback.md) | `docs/runbooks/secret-rotation-rollback.md` | Authoritative | Security / Platform | `2026-09-25` | 90 days | Current |
| [Signer Master Key Rotation](signer-key-rotation.md) | `docs/runbooks/signer-key-rotation.md` | Authoritative | Security / Platform | `2026-09-26` | 90 days | Current |
| [SLO-1: API Availability](slo-api-availability.md) | `docs/runbooks/slo-api-availability.md` | Authoritative | Backend / API | `2026-11-23` | 90 days | Current |
| [SLO Burn-Rate Response](slo-burn-rate.md) | `docs/runbooks/slo-burn-rate.md` | Authoritative | Platform / SRE | `2026-09-25` | 90 days | Current |
| [SLO-2: Payment Confirmation Latency](slo-payment-latency.md) | `docs/runbooks/slo-payment-latency.md` | Authoritative | Payments / Backend | `2026-09-29` | 90 days | Current |
| [SLO-4: Reconciliation Lag](slo-reconciliation-lag.md) | `docs/runbooks/slo-reconciliation-lag.md` | Authoritative | Blockchain / Payments | `2026-09-29` | 90 days | Current |
| [SLO-5: Retry Queue & DLQ](slo-retry-queue.md) | `docs/runbooks/slo-retry-queue.md` | Authoritative | Backend / Payments | `2026-09-29` | 90 days | Current |
| [SLO-3: Webhook Delivery Success](slo-webhook-delivery.md) | `docs/runbooks/slo-webhook-delivery.md` | Authoritative | Backend / Integrations | `2026-09-29` | 90 days | Current |
| [Soroban Instruction Budget](soroban-budget.md) | `docs/runbooks/soroban-budget.md` | Authoritative | Blockchain / Contracts | `2026-12-23` | 90 days | Current |
| [Stuck Payments](stuck-payments.md) | `docs/runbooks/stuck-payments.md` | Authoritative | Payments / Support | `2026-09-26` | 90 days | Current |
| [School Wallet Rotation](wallet-rotation.md) | `docs/runbooks/wallet-rotation.md` | Authoritative | Blockchain / Payments | `2026-08-30` | 90 days | ⚠️ Overdue |

---

## Top-Level Operational Runbooks & Checklists

| Runbook | Path | Status | Owning Team | Last Reviewed | Cadence | Review Status |
| --- | --- | --- | --- | --- | --- | --- |
| [Operator Runbooks (Core Outages & Canary)](../operator-runbooks.md) | `docs/operator-runbooks.md` | Authoritative | Platform / SRE | `2026-08-30` | 90 days | ⚠️ Overdue |
| [Backup and Restore (Top-Level Redirect)](../backup-and-restore.md) | `docs/backup-and-restore.md` | Legacy redirect -> `docs/runbooks/backup-recovery.md` | Platform / Database | `2026-11-23` | 90 days | Current |
| [Incident Response Checklist](../incident-response-checklist.md) | `docs/incident-response-checklist.md` | Authoritative (Audit Checklist) | Platform / SRE | `2026-09-27` | 90 days | Current |
| [Contract Signer Key Rotation](../key-rotation.md) | `docs/key-rotation.md` | Authoritative (On-Chain Signer Key) | Security / Blockchain | `2026-11-23` | 90 days | Current |
| [Release and Rollback Checklist](../release-rollback-checklist.md) | `docs/release-rollback-checklist.md` | Authoritative | Platform / Release | `2026-09-27` | 90 days | Current |
| [Secret Rotation Schedule](../secret-rotation-schedule.md) | `docs/secret-rotation-schedule.md` | Authoritative (Schedule & Audit Trail) | Security / Platform | `2026-10-19` | 90 days | Current |
| [Redis Sentinel High-Availability](../../deploy/runbook-redis-sentinel.md) | `deploy/runbook-redis-sentinel.md` | Authoritative | Platform / Infrastructure | `2026-11-23` | 90 days | Current |

---

## Authoritative Precedence During an Incident

When two documents share a topic, open the authoritative runbook listed first:

| Incident Topic | Open First (Authoritative) | Companion / Redirect |
| --- | --- | --- |
| Database backup failure or restore | [`docs/runbooks/backup-recovery.md`](backup-recovery.md) | `docs/backup-and-restore.md` and `docs/runbooks/backup-restore.md` (redirects only) |
| Active P1/P2/P3 incident triage & comms | [`docs/runbooks/incident-response.md`](incident-response.md) | [`docs/incident-response-checklist.md`](../incident-response-checklist.md) (auditable step-by-step log) |
| Encrypting-at-rest `SIGNER_MASTER_KEY` rotation | [`docs/runbooks/signer-key-rotation.md`](signer-key-rotation.md) | [`docs/runbooks/secret-rotation-rollback.md`](secret-rotation-rollback.md) (on failure) |
| On-chain Stellar contract signer keypair rotation | [`docs/key-rotation.md`](../key-rotation.md) | [`docs/runbooks/contract-upgrade-failure.md`](contract-upgrade-failure.md) (if key lost) |
| Redis outage or failover | [`docs/runbooks/redis-degradation.md`](redis-degradation.md) | [`deploy/runbook-redis-sentinel.md`](../../deploy/runbook-redis-sentinel.md) (Sentinel topology) |

---

## Alert Routing Verification (`monitoring/alerts/*.yml`)

Every Prometheus alert rule file in `monitoring/alerts/` routes exclusively to an indexed runbook above:

| Alert Rule File | Routed Runbook | Owning Team |
| --- | --- | --- |
| `admin-alerts.yml` | `docs/runbooks/incident-response.md` | Platform / SRE |
| `api_errors.yml`, `api_latency.yml` | `docs/runbooks/slo-api-availability.md` | Backend / API |
| `backup.yml` | `docs/runbooks/backup-recovery.md` | Platform / Database |
| `dead_letter_queue.yml`, `queue_backpressure.yml` | `docs/runbooks/slo-retry-queue.md` | Backend / Payments |
| `heap_usage.yml`, `leader_election.yml`, `log_shipping.yml`, `resource_limits.yml` | `docs/runbooks/incident-response.md` | Platform / SRE |
| `horizon_failover.yml` | `docs/operator-runbooks.md#horizon-or-stellar-network-down` | Blockchain / Payments |
| `horizon_poll.yml`, `payment_reconciliation.yml` | `docs/runbooks/slo-reconciliation-lag.md` | Blockchain / Payments |
| `mongodb.yml` | `docs/operator-runbooks.md#mongo-or-database-down` | Platform / Database |
| `payment_limits.yml`, `receipts.yml` | `docs/runbooks/stuck-payments.md` | Payments / Support |
| `payment_processing_latency.yml` | `docs/runbooks/slo-payment-latency.md` | Payments / Backend |
| `price_feed.yml` | `docs/runbooks/price-feed-staleness.md` | Backend / API |
| `redis.yml` | `docs/runbooks/redis-degradation.md` | Platform / Backend |
| `slo.yml` | `docs/runbooks/slo-*.md` (per-SLO runbooks) | Per-SLO Owner |
| `soroban_budget.yml` | `docs/runbooks/soroban-budget.md` | Blockchain / Contracts |
| `transaction_queue.yml` | `docs/operator-runbooks.md#redis-or-queue-down` | Backend / Payments |
| `webhook_alerts.yml` | `docs/runbooks/slo-webhook-delivery.md` | Backend / Integrations |

---

## Adding or Updating a Runbook

1. Open the runbook with **Owner**, **Last Reviewed**, **Review Cadence**, **Scope**, **Prerequisites**, and **Success Criteria**.
2. Register or update the runbook's row in this index (`docs/runbooks/README.md`) with its owning team and ISO-8601 `Last Reviewed` date.
3. Point any associated Prometheus alert `runbook_url` annotation in `monitoring/alerts/*.yml` to `https://github.com/onlyonee1/PaymentFlow/blob/main/<indexed-runbook-path>`.
4. Update [`docs/observability-dashboards-alert-ownership.md`](../observability-dashboards-alert-ownership.md) if alert ownership or dashboards changed.
