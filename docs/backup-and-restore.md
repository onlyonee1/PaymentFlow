# Backup and restore

**Owner:** Platform / Database Team  
**Last Reviewed:** 2026-11-23  
**Review Cadence:** 90 days  
**Status:** Legacy redirect — authoritative runbook is [`docs/runbooks/backup-recovery.md`](runbooks/backup-recovery.md)  
**Runbook Index:** [`docs/runbooks/README.md`](runbooks/README.md)

## Scope

Top-level redirect pointing operators to the authoritative MongoDB backup, restore validation, and staleness response runbook in [`docs/runbooks/backup-recovery.md`](runbooks/backup-recovery.md).

## Prerequisites

- Open [`docs/runbooks/backup-recovery.md`](runbooks/backup-recovery.md) before executing any backup or restore procedure.

## Success Criteria

- Operator executes verified procedures from [`docs/runbooks/backup-recovery.md`](runbooks/backup-recovery.md).

The current operational backup, recovery, validation, and escalation procedure
is maintained in the [backup and recovery runbook](runbooks/backup-recovery.md).
That runbook distinguishes implemented safeguards from unvalidated production
targets.

## Recovery objectives

The runbook defines four tiers of recovery targets. A summary is below; see
[Recovery objectives in the runbook](runbooks/backup-recovery.md#recovery-objectives)
for the full rationale, data-loss window analysis, drill procedure, and
escalation contacts.

| Tier | Component | RTO | RPO |
|------|-----------|-----|-----|
| Tier 1 | MongoDB (core database) | 4 hours | 24 hours |
| Tier 2 | Redis queues | 30 minutes | 0 (reconstructable from Stellar) |
| Tier 3 | Stellar settlement state | N/A — ledger is authoritative | 0 (ledger is permanent) |
| Tier 4 | Webhook delivery queue | 1 hour | Up to 24 hours |

The Tier 1 targets are unverified planning targets until a timed staging
recovery drill is completed and recorded. Local-only backup storage is a known
gap: a host failure can remove the database and its backups together.
