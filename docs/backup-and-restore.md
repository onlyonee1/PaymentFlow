# Backup and restore

The current operational backup, recovery, validation, and escalation procedure
is maintained in the [backup and recovery runbook](runbooks/backup-recovery.md).
That runbook distinguishes implemented safeguards from unvalidated production
targets.

## Automated Backup Verification

The `backup-verify` service in `docker-compose.yml` runs `scripts/verify-latest-backup.sh`
on a weekly loop (every 604 800 seconds / 7 days). It is part of issue #926.

### How it works

1. **Isolated restore** — The script restores the most recent `.gz` backup archive
   into the `mongo-verify` container, a disposable MongoDB instance that never
   receives production traffic. Production data is accessed read-only via
   `PROD_MONGO_URI` for comparison only.

2. **Total document count** — The aggregate document count across all collections
   is compared between production and the restored instance. Any mismatch causes
   the script to exit 1.

3. **Per-collection count assertions** — Each collection is counted individually.
   If a restored collection's count differs from production by more than **5%**,
   the script logs an error for that collection and exits 1.

4. **dbStats consistency check** — `db.runCommand({dbStats: 1})` is executed
   against the restored instance. If the returned `ok` field is not `1`, the
   database is considered structurally corrupt and the script exits 1.

5. **Heartbeat on success** — After all checks pass, the script POSTs to
   `${BACKEND_INTERNAL_URL}/api/internal/backup-verify-heartbeat` (and the legacy
   `/api/internal/backup-verification-heartbeat`) using a bearer token from
   `BACKUP_NOTIFY_TOKEN`. The backend records the timestamp and exposes it as the
   `backup_last_verify_timestamp_seconds` gauge (similar to the
   `backup_last_success_timestamp_seconds` metric tracked by the nightly backup
   heartbeat).

6. **Summary line** — Regardless of outcome, an EXIT trap prints either
   `VERIFICATION PASSED` or `VERIFICATION FAILED` as the final log line. This
   makes the result grep-able in log aggregators and container log streams.

### Alerting and on-call escalation

The Prometheus alert rules in `monitoring/alerts/backup.yml` page the on-call
rotation when verification lapses:

| Alert | Condition | Severity |
|---|---|---|
| `BackupVerificationStale` | `last_backup_verification_age_seconds > 691200` (8 days) | warning |
| `BackupStale` | No successful backup heartbeat in 26 h | warning |
| `BackupCriticallyStale` | No successful backup heartbeat in 48 h | critical |
| `BackupNotRun` | Heartbeat gauge is 0 for 26 h | warning |

A `VERIFICATION FAILED` message in the `backup-verify` container logs means one
of the checks above failed. The missing heartbeat POST will cause
`BackupVerificationStale` to fire within 8 days, paging the on-call rotation.

The runbook for investigation and remediation is at
[`docs/runbooks/backup-recovery.md`](runbooks/backup-recovery.md).
