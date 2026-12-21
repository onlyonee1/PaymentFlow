# Dependency Update Policy

## Purpose

This document outlines the standard operating procedure for monitoring, evaluating, updating, and pinning third-party dependencies across PaymentFlow repositories to prevent regressions, security vulnerabilities, and breaking interface changes.

---

## Update Cadence

1. **Patch Updates (Security & Bug Fixes)**:
   - Evaluated and merged on a **monthly** schedule.
   - Critical CVEs (CVSS >= 7.0) are addressed out-of-band within 48 hours.
2. **Minor Updates (Feature Additions & Non-breaking Changes)**:
   - Evaluated and merged **quarterly**.
   - Verified against test suite and staging environments prior to production rollout.
3. **Major Updates (Breaking API Changes)**:
   - Scheduled with dedicated architecture review and QA cycle.
   - Accompanied by rollback procedures and phased migration windows.

---

## Dependency Pinning Rules

- **Production Dependencies**: Direct production dependencies (`dependencies` in `backend/package.json`) MUST be pinned to exact semantic versions (no `^` or `~` ranges).
- **Development Dependencies**: Caret ranges (`^`) are permitted for build tools, linters, and test runners (`devDependencies`).
- **Audit Requirement**: CI runs `npm run check:deps` (`npm audit --audit-level=high`) on every pull request. Builds fail on unmitigated high or critical severity CVEs.

---

## Roles and Responsibilities

- **Security Team / Release Engineering**: Monitors automated security alerts and dependency scanners.
- **Backend & Frontend Core Maintainers**: Responsible for testing dependency upgrades and updating the compatibility matrix and CHANGELOG.

---

## Audit Gate and Severity Thresholds (Required Checks)

Merges are blocked by dependency policy breaches, not merely reported.

- **Required checks.** `scripts/check-dependency-audit.js` runs in CI for all
  three packages (`.`, `backend`, `frontend`) as the
  *“Dependency audit gate (severity thresholds)”* job, and the fan-in jobs
  *“Dependency audit gate”* and *“CI gate”* are the required-check names to
  enable in branch protection for `main`. A failing audit step fails those
  gates, so an unmitigated advisory cannot merge.
- **Severity threshold.** The gate fails on any advisory whose severity ranks at
  or above `DEPENDENCY_AUDIT_FAIL_SEVERITY` (default `high`). The ladder is
  `low < moderate < high < critical`; unknown severity labels fail closed.
  Raising the threshold to `moderate` (or `low`) tightens the gate; lowering it
  to `critical` loosens it and must be a reviewed policy change recorded here.
  Threshold parsing and boundary behaviour are unit-tested in
  `tests/checkDependencyAudit.test.js`.

## Audit Overrides (Exception Lifecycle)

Overrides live in [`security-exceptions.json`](../security-exceptions.json) —
the same record that carries scanner and container-scan exceptions — and follow
the documented lifecycle that file already enforces elsewhere:

| Field | Requirement |
|-------|-------------|
| `id` | Advisory GHSA slug gated by the audit step |
| `package` / `path` | Vulnerable package and the audited package root (`.`, `backend`, `frontend`) |
| `reason` | Why the advisory is safe to defer, in context |
| `owner` | Named owning team or engineer accountable for the follow-up |
| `issue` | Link to the tracking issue for the eventual fix |
| `added` / `expires` | ISO dates; the override is honoured for at most **90 days** |

- **Expiry mirrors the security-exception lifecycle**: an entry whose `expires`
  date has passed is ignored, and the gate blocks again until the advisory is
  fixed or the override is renewed with a fresh review. Override expiry
  boundaries (including the 90-day horizon) are covered by
  `tests/checkDependencyAudit.test.js`.
- **Undocumented overrides do not silence anything.** An entry missing
  `reason`, `owner`, or `issue`, or carrying a malformed or over-long expiry,
  fails the gate outright rather than being quietly skipped.
- **Owning-team attribution.** The scheduled compliance report
  (`scripts/dependency-compliance-report.js`) lists every vulnerable dependency
  together with its owning team and the active override's expiry, so no finding
  reaches the report without a named owner.
