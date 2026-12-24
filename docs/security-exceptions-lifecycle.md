# Security Exceptions Lifecycle

This document covers the full lifecycle of entries in `security-exceptions.json`: what fields
each entry must have, who may approve them, how long they may live, the linked-issue
requirement, how expiry is enforced by CI, and how to renew an entry before it blocks builds.

**Related documents:**
- [`docs/dependency-triage.md`](dependency-triage.md) — npm advisory triage process
- [`docs/container-security.md`](container-security.md) — container CVE scan process
- [`SECURITY.md`](../SECURITY.md) — reporting vulnerabilities and overall security policy

---

## File structure

`security-exceptions.json` at the repository root contains two distinct sections:

| Section | Purpose | Read by |
|---------|---------|---------|
| `exceptions` (top-level array) | Secret-scanner false-positive suppressions for `scan-repo-secrets.js` and mnemonic/key detectors | `scripts/scan-repo-secrets.js` |
| `container_scan_exceptions.entries` | Approved deferrals for Trivy CVE findings in container images | `scripts/validate-security-exceptions.js`, `.github/workflows/container-scan.yml` |

The top-level `exceptions` array also carries npm advisory deferrals (read by
`scripts/check-dependency-audit.js`). Those entries have a different schema documented in
[`docs/dependency-triage.md`](dependency-triage.md).

---

## Schema

### Full JSON schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "security-exceptions",
  "type": "object",
  "required": ["exceptions", "container_scan_exceptions"],
  "properties": {
    "description": { "type": "string" },
    "container_scan_exceptions": {
      "type": "object",
      "required": ["entries"],
      "properties": {
        "_comment": { "type": "string" },
        "entries": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "cve_id",
              "image",
              "owner",
              "expires",
              "justification",
              "risk_accepted_by",
              "linked_issue"
            ],
            "properties": {
              "cve_id":          { "type": "string", "pattern": "^CVE-[0-9]{4}-[0-9]+$" },
              "image":           { "type": "string" },
              "owner":           { "type": "string" },
              "expires":         { "type": "string", "format": "date" },
              "justification":   { "type": "string", "minLength": 1 },
              "risk_accepted_by":{ "type": "string", "minLength": 1 },
              "linked_issue":    { "type": "string", "minLength": 1 }
            }
          }
        }
      }
    },
    "exceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["type", "file", "line", "reason"],
        "properties": {
          "type":   { "type": "string", "enum": ["mnemonic", "stellar-secret"] },
          "file":   { "type": "string" },
          "line":   { "type": "integer", "minimum": 1 },
          "reason": { "type": "string", "minLength": 1 }
        }
      }
    }
  }
}
```

### `container_scan_exceptions.entries` fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `cve_id` | string | yes | The CVE identifier, e.g. `"CVE-2024-12345"`. Must be the canonical NVD identifier. |
| `image` | string | yes | The container image the exception applies to, e.g. `"paymentflow/backend"` or `"paymentflow/frontend"`. |
| `owner` | string | yes | Name and email of the person who raised the exception, e.g. `"Alice Smith <alice@example.com>"`. |
| `expires` | string | yes | ISO 8601 date (`YYYY-MM-DD`) when the exception expires. Must not be in the past. Maximum lifetime depends on CVE severity (see [Maximum lifetimes](#maximum-lifetimes-per-severity)). |
| `justification` | string | yes | Why the CVE cannot be fixed immediately and why the risk is acceptable in this deployment context. Must be specific — generic statements such as "low risk" are insufficient. |
| `risk_accepted_by` | string | yes | Full name of the engineering lead or security officer who formally signed off on the deferred risk. |
| `linked_issue` | string | yes | GitHub issue number or URL tracking this exception, e.g. `"#1234"` or `"https://github.com/org/repo/issues/1234"`. PRs that add or renew an entry without a linked issue are blocked by CI. |

**Example entry:**

```json
{
  "cve_id": "CVE-2024-12345",
  "image": "paymentflow/backend",
  "owner": "Alice Smith <alice@example.com>",
  "expires": "2025-04-01",
  "justification": "No upstream patch available yet. The vulnerable code path (XML parsing) is not reachable in this service — the backend accepts only JSON. Tracked for re-evaluation when a fix ships.",
  "risk_accepted_by": "Bob Jones",
  "linked_issue": "#1234"
}
```

### `exceptions` (secret-scanner) fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | string | yes | Detector type that matched. Currently `"mnemonic"` (BIP-39 heuristic) or `"stellar-secret"` (Stellar StrKey `S…` detector). |
| `file` | string | yes | Repo-root-relative path to the file containing the false-positive match. |
| `line` | integer | yes | Line number of the match within the file. Update this if the file is edited and the line shifts. |
| `reason` | string | yes | Explanation of why this match is a false positive and not real secret material. |

Secret-scanner exceptions do not have an expiry date. They are reviewed quarterly as part of the
regular security review cycle (see [Maximum lifetimes](#maximum-lifetimes-per-severity)).

---

## Approver chain

Different entry types require different approvers:

| Entry type | Who may add the entry | Approval chain |
|------------|-----------------------|----------------|
| **container_scan_exceptions entry** (CRITICAL CVE) | Security officer only | Security officer reviews exploitability and signs off in `risk_accepted_by`. Engineering lead is notified and must acknowledge in the linked issue. |
| **container_scan_exceptions entry** (HIGH CVE) | Engineering lead or security officer | Engineering lead or security officer reviews exploitability and signs off in `risk_accepted_by`. A second engineering lead or security officer must approve the PR. |
| **Secret-scanner exception** (`mnemonic` or `stellar-secret`) | Any engineer | PR reviewed and approved by an engineering lead who confirms the match is not real secret material. |

No entry may be self-approved: the PR author may not be the sole reviewer for any exception type.

---

## Maximum lifetimes per severity

| CVE severity | Maximum `expires` window | Notes |
|---|---|---|
| **CRITICAL** | 30 days from creation | Re-approval at every renewal. If a patch exists, the exception is not grantable — fix the vulnerability. |
| **HIGH** | 90 days from creation | Maximum set by `container_scan_exceptions._comment`. |
| **MEDIUM / LOW** | Not blocked by CI; tracked in SARIF only. | No exception entry needed; handled via scheduled base-image upgrades. |
| **Secret-scanner exceptions** | No fixed expiry, but reviewed quarterly | Stale entries (where the matched file has been deleted or the line no longer exists) must be removed at each quarterly review. |

> **Why 30 days for CRITICAL?** A critical CVE typically has a known exploit path and a fix
> is usually available within days. The 30-day cap forces a fresh look at every renewal and
> ensures these deferrals are genuinely exceptional, not routine.

---

## Linked-issue requirement

Every new or renewed `container_scan_exceptions` entry must include a `linked_issue` field
referencing a GitHub issue. The issue should:

1. Identify the CVE, the affected image, and the expiry date.
2. Document the exploitability assessment and any interim mitigations.
3. Serve as the reminder to fix or renew before `expires`.

```json
"linked_issue": "#959"
```

**CI enforcement:** `scripts/validate-security-exceptions.js` checks that every non-example
entry in `container_scan_exceptions.entries` has a non-empty `linked_issue` field. The
`validate-security-exceptions` CI job runs this script on every push and pull request to
`main`. A PR that adds or renews an entry without a `linked_issue` will fail the job and
cannot merge until the field is added.

The example entry (identified by `"expires": "EXAMPLE-REMOVE"`) is exempt from the
`linked_issue` check so it does not require a real issue number.

---

## Expiry enforcement

### npm advisory exceptions (`exceptions` array — dependency scan)

`scripts/check-dependency-audit.js` runs `npm audit --json` and compares findings against the
`exceptions` array. It treats any entry whose `expires` date is earlier than today's date as if
the entry did not exist. The build fails with a message listing the unexcepted advisories and
directs engineers to `docs/dependency-triage.md`.

### Container CVE exceptions (`container_scan_exceptions.entries`)

`scripts/validate-security-exceptions.js` (the `validate-security-exceptions` CI job) reads
every entry in `container_scan_exceptions.entries` and exits non-zero if any entry's `expires`
date is in the past. The error message names the expired CVE and image so the engineer can
immediately identify which entry needs renewal or remediation.

The container-scan workflow (`.github/workflows/container-scan.yml`) independently runs Trivy
against the built images. Active, non-expired exception entries are suppressed via
`.trivyignore`; once an exception expires and its `.trivyignore` entry is removed (or was never
added), Trivy reports the CVE as a build-blocking finding again.

**Re-alerting:** an expired exception does not silently pass. Both `validate-security-exceptions.js`
and the Trivy scan will block the build and emit error output identifying the expired entry. This
ensures expired deferrals are never silently inherited by new commits.

---

## Renewal process

Follow these steps to renew an expiring exception before it blocks CI. Begin at least five
working days before `expires` to allow time for review and merge.

1. **Verify the CVE status.** Check the upstream package or base-image changelog. If a patch
   has shipped, fix the vulnerability instead of renewing the exception.

2. **Re-assess exploitability.** Confirm that the original justification still holds. If the
   deployment context has changed (new code paths, new data flows), update the justification
   accordingly.

3. **Open or update the tracking issue.** Add a comment to the linked issue noting the renewal,
   the new expiry date, and the refreshed exploitability assessment.

4. **Edit `security-exceptions.json`.** Update the entry:
   - Set `expires` to a new ISO date no more than 30 days (CRITICAL) or 90 days (HIGH) from
     today.
   - Update `owner` if the responsible engineer has changed.
   - Update `justification` if the rationale has changed.
   - Keep `linked_issue` pointing to the same (or an updated) issue.

5. **Run the validator locally** to confirm the updated file passes before pushing:
   ```bash
   node scripts/validate-security-exceptions.js
   ```

6. **Open a PR** targeting `main`. Include in the PR description:
   - The CVE ID and affected image.
   - A summary of the refreshed exploitability assessment.
   - A link to the tracking issue.

7. **Obtain approval** from the appropriate approver (see [Approver chain](#approver-chain)).
   The PR author may not be the sole reviewer.

8. **Merge.** The `validate-security-exceptions` CI job runs automatically and will confirm
   the renewed entry passes schema and expiry checks.

> If the exception expires before the renewal PR merges, CI will block all PRs until the entry
> is either renewed or removed (and the CVE is fixed). Plan renewals early.

---

## CI validation

The `validate-security-exceptions` job runs `scripts/validate-security-exceptions.js` on every
push and pull request to `main`. It performs these checks in order:

1. **Required fields — `container_scan_exceptions.entries`**: every entry must have `cve_id`,
   `image`, `owner`, `expires`, `justification`, and `risk_accepted_by`. Missing any field exits
   with code 1 and a message naming the missing field and the entry's `cve_id`.

2. **Valid ISO date**: `expires` must be a parseable ISO 8601 date string. The sentinel value
   `"EXAMPLE-REMOVE"` is accepted only on the template example entry — any real entry with a
   non-date `expires` value fails validation.

3. **Not expired**: if `expires` is a valid date and falls before today's date (UTC), validation
   fails with a message identifying the CVE, image, and expiry date.

4. **Linked issue present**: every non-example entry must have a non-empty `linked_issue` field.
   Entries with `"expires": "EXAMPLE-REMOVE"` are skipped for this check.

5. **Required fields — `exceptions` (secret-scanner)**: every entry in the top-level
   `exceptions` array must have `type`, `file`, `line`, and `reason`.

On success the script prints `All security exceptions are valid.` and exits 0.

The job definition in `.github/workflows/ci.yml`:

```yaml
validate-security-exceptions:
  name: Validate security-exceptions.json schema
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v7
    - uses: actions/setup-node@v6
      with:
        node-version-file: '.nvmrc'
    - name: Validate security exceptions schema and expiry
      run: node scripts/validate-security-exceptions.js
```

This job is listed in the `needs` array of the `ci-gate` job, so it is a required check for
merging to `main`.

---

## Removing a stale exception

If the underlying issue is resolved (CVE patched, false-positive rule improved, test fixture
removed), delete the entry from `security-exceptions.json`. Also remove the corresponding
`.trivyignore` line for container CVE entries. Open a PR with a clear description of why the
entry is no longer needed. No special approval is required to remove an exception — any
engineer may propose removal, and normal PR review applies.
