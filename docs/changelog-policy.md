# Changelog Automation Policy

This document is the authoritative reference for how `CHANGELOG.md` is maintained in
StellarEduPay. It covers which commits produce entries, the required format, the full
lifecycle of the `[Unreleased]` section, the promotion flow, edge cases, and how to
fix every validation error that CI can emit.

---

## Table of Contents

- [1. Which Commit Types Produce Entries](#1-which-commit-types-produce-entries)
- [2. Entry Format and Examples](#2-entry-format-and-examples)
- [3. The \[Unreleased\] Section](#3-the-unreleased-section)
- [4. Promotion Process](#4-promotion-process)
- [5. Edge Cases](#5-edge-cases)
- [6. Validation Failures and Fixes](#6-validation-failures-and-fixes)

---

## 1. Which Commit Types Produce Entries

PaymentFlow follows [Conventional Commits](https://www.conventionalcommits.org/). Not
every commit type requires a `CHANGELOG.md` entry — only those that change behaviour
visible to a user, operator, or integrator.

| Commit type | Requires CHANGELOG entry? | Subsection |
|-------------|--------------------------|------------|
| `feat`      | **Yes** | `### Added` |
| `fix`       | **Yes** | `### Fixed` |
| `perf`      | **Yes** — user-visible speed improvement | `### Changed` |
| `refactor`  | **Yes** — if it changes observable behaviour or API contracts; otherwise **No** | `### Changed` |
| `security`  | **Yes** | `### Security` |
| `docs`      | **Yes** — when the docs change is a deliverable (e.g. a new policy doc, an API spec update); **No** for minor typo fixes | `### Documentation` |
| `deprecated`| **Yes** | `### Deprecated` |
| `removed`   | **Yes** | `### Removed` |
| `chore`     | **No** — unless a dependency upgrade changes user-visible behaviour | — |
| `ci`        | **No** — unless the change affects the developer workflow documented in `CONTRIBUTING.md` | — |
| `test`      | **No** | — |
| `style`     | **No** | — |

**Rule of thumb:** if a downstream consumer (school operator, student, API integrator)
would notice or care about the change, write an entry.

### Required entry format

```
- **Title (#issue)**: One sentence describing the effect on the user or operator.
```

- The title is bold and ends immediately before the colon.
- The issue number is in parentheses as part of the bold span.
- The sentence after the colon describes _impact_, not implementation.
- Use plain English; avoid jargon and internal variable names.

---

## 2. Entry Format and Examples

One bullet per logical change. Group related sub-bullets only when they are genuinely
inseparable (e.g. a migration and the code that uses it). Do not combine unrelated
changes into a single bullet.

### `### Added`

New endpoint, feature, or configuration option.

```markdown
### Added

- **Bulk student CSV import (#36)**: School operators can now upload a CSV file to
  create or update up to 5 000 student records in a single request; progress and
  per-row errors are reported in real time.
```

### `### Changed`

Changed behaviour, API contract, configuration key, or response shape.

```markdown
### Changed

- **Cursor pagination on list endpoints (#288)**: All paginated list endpoints now
  return a `nextCursor` token instead of a page number; existing `?page=` parameters
  continue to work but are deprecated.
```

### `### Deprecated`

Feature marked for removal in a future release.

```markdown
### Deprecated

- **Page-number pagination (#288)**: The `?page=` query parameter on list endpoints
  is deprecated and will be removed in v2.0.0; migrate to `?cursor=` before then.
```

### `### Removed`

Feature, endpoint, or field that has been deleted.

```markdown
### Removed

- **Legacy `/api/v1/payments` endpoint**: Removed after the six-month deprecation
  window; use `/api/v2/payments` instead.
```

### `### Fixed`

Bug fix that changes user-observable behaviour.

```markdown
### Fixed

- **Payment deduplication (#123)**: Concurrent submissions of the same `txHash` no
  longer create two payment records; the second call now returns the cached result
  with `cached: true`.
```

### `### Security`

Security patch, hardening, or CVE fix.

```markdown
### Security

- **Webhook replay prevention (#30)**: Incoming webhook requests are now rejected if
  the `X-Timestamp` header is more than five minutes old, eliminating replay attacks
  against the payment confirmation endpoint.
```

### `### Documentation`

Docs-only deliverable: a new guide, an updated API spec, a new policy document.

```markdown
### Documentation

- **Changelog automation policy (#954)**: New `docs/changelog-policy.md` documents
  which commit types produce entries, required formats, the promotion flow, edge
  cases (skipped releases, hotfixes), and a map of validation failures to fixes.
```

---

## 3. The [Unreleased] Section

### What goes in it

Every merged PR that meets the criteria in [Section 1](#1-which-commit-types-produce-entries)
must add at least one bullet to `## [Unreleased]` **before the PR is merged**. The PR
template includes a checkbox to remind contributors. CI runs `validate-changelog.js`
on every PR and blocks merge if the format is wrong.

### How the CI automation regenerates it

After a PR merges to `main`, the `changelog` workflow (`changelog.yml`) runs
`scripts/inject-unreleased.js`:

1. It calls `conventional-changelog-cli` to produce a draft of entries derived from
   conventional commit messages since the last version tag.
2. It passes the draft file to `inject-unreleased.js`, which replaces the entire body
   of the `## [Unreleased]` section with the generated content.
3. If no `## [Unreleased]` section exists, the script inserts one after the top-level
   `# Changelog` heading.
4. The script commits the updated `CHANGELOG.md` back to `main`.

### Manual entries take precedence

The auto-generation step **replaces** the `[Unreleased]` body with content derived
from commit messages. Commit messages are machine-formatted and do not meet the
human-readable standard (see [Section 1](#1-which-commit-types-produce-entries) and
[Section 2](#2-entry-format-and-examples)). Therefore:

- Write your human-readable entry in the PR diff, not just in the commit message.
- The CI automation supplements entries from commits that contributors did not
  manually document; it does not supersede well-written manual entries.
- If you notice the auto-generated entry for your commit is poor, open a follow-up
  PR to improve it before the next release promotion.

---

## 4. Promotion Process

"Promotion" means converting `## [Unreleased]` into a versioned section such as
`## [1.2.0] - 2026-07-15`.

### Step-by-step

1. **Confirm `[Unreleased]` is accurate.** Review the section and ensure all entries
   are human-readable and correctly categorised.

2. **Bump the version.**
   ```bash
   npm version <major|minor|patch>
   # e.g. npm version minor
   ```
   This updates `package.json` and creates a local commit and tag.

3. **Push the tag.**
   ```bash
   git push origin v1.2.0
   ```
   The tag push triggers the `release` job in `changelog.yml`.

4. **CI runs `promote-changelog.js`.**
   The workflow calls:
   ```bash
   node scripts/promote-changelog.js 1.2.0
   ```

5. **CI commits and creates a GitHub Release.** The `[1.2.0]` section body becomes
   the release notes.

### What `promote-changelog.js` does

`scripts/promote-changelog.js <version>`:

1. Reads `CHANGELOG.md` and locates the `## [Unreleased]` line.
2. Replaces it with two blocks:
   - A fresh, empty `## [Unreleased]` section with blank `### Added`, `### Changed`,
     and `### Fixed` stubs.
   - Immediately below: `## [<version>] - <today's date in YYYY-MM-DD>`.
3. Writes the updated file back to disk.
4. Logs `✓ Promoted [Unreleased] → [<version>] - <date>`.

The net result is that the content that was under `[Unreleased]` is now under the
versioned heading, and a fresh empty `[Unreleased]` is ready for the next cycle.

### What `validate-changelog.js` checks

`scripts/validate-changelog.js` is run by CI on every PR. It enforces:

| Check | Rule |
|-------|------|
| Level-1 heading | The first non-blank `#`-prefixed line must be `# Changelog` (case-insensitive). |
| Version section present | At least one `## [Unreleased]` or `## [x.y.z]` line must exist. |
| Standard subsections only | Every `### Heading` must be one of: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`, `Documentation`. |
| No bare commit hashes | Lines matching `- <7–40 hex chars> ` are rejected as raw git log output. |

A failing check exits with a non-zero code and prints the failing lines, blocking
the PR merge.

---

## 5. Edge Cases

### Skipped releases

If a planned tag (e.g. `v1.1.0`) is never pushed, the entries in `[Unreleased]`
accumulate across all merged PRs. When the next tag is eventually pushed (e.g.
`v1.2.0`), `promote-changelog.js` promotes the entire accumulated `[Unreleased]`
body to `[1.2.0]`. No entries are lost; they simply ship together.

### Hotfixes

A hotfix targets a specific released version rather than the development tip:

1. Create a branch from the release tag:
   ```bash
   git checkout -b hotfix/my-fix v1.0.0
   ```
2. Apply the fix and add a `CHANGELOG.md` entry under `## [Unreleased]` on this
   branch (e.g. under `### Fixed`).
3. Push the branch, open a PR against the hotfix base, and merge it.
4. Tag the fix as a patch version:
   ```bash
   git checkout hotfix/my-fix
   npm version patch          # produces v1.0.1
   git push origin v1.0.1
   ```
5. CI promotes `[Unreleased]` to `[1.0.1] - <date>` on the hotfix branch.
6. Merge the hotfix branch into `main` so the fix and its changelog entry are not
   lost in the main development line.

Do **not** cherry-pick just the fix commit without also carrying forward the
`CHANGELOG.md` update.

### Multiple fixes in one release

Group related bullets under the appropriate subsection heading. Do not create a
separate subsection heading for each ticket unless they belong to genuinely different
categories:

```markdown
## [Unreleased]

### Fixed

- **Payment deduplication (#123)**: Concurrent `txHash` submissions no longer create
  two records.
- **Fee rounding on XLM amounts (#124)**: Amounts below 0.01 XLM are now rounded to
  the correct seven-decimal precision instead of being truncated.
```

If a single change spans multiple categories (e.g. it adds a feature _and_ fixes a
bug), split it into two bullets under the respective headings. Do not use a combined
heading like `### Added/Fixed`.

### Empty [Unreleased]

An empty `## [Unreleased]` section is valid and will pass `validate-changelog.js`.
When the next tag is pushed, `promote-changelog.js` promotes it to an empty versioned
section (e.g. `## [1.3.0] - 2026-09-01` with no bullets). This is intentional and
correct — it records that a release was cut even if it contained no user-visible
changes (e.g. a purely internal infrastructure change).

---

## 6. Validation Failures and Fixes

The table below maps every error that `scripts/validate-changelog.js` can emit to
the action needed to fix it.

| Error message | Cause | Fix |
|---------------|-------|-----|
| `CHANGELOG.md must start with a level-1 heading "# Changelog"` | The first `#`-prefixed line is missing or is not exactly `# Changelog`. | Ensure line 1 (after any blank lines) reads `# Changelog`. Do not write `# CHANGELOG`, `# Change Log`, or any subtitle on that line. |
| `CHANGELOG.md must contain at least one version section` | There is no `## [Unreleased]` and no `## [x.y.z]` line. | Add `## [Unreleased]` immediately after the `# Changelog` heading if the file has never had a versioned section, or restore the accidentally deleted section. |
| `non-standard subsection heading "### <Heading>"` | A `### Heading` exists that is not in the allowed set. | Rename the heading to one of: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`, `Documentation`. Common mistakes: `### Features` → `### Added`; `### Bug Fixes` → `### Fixed`; `### Improvements` → `### Changed`. |
| `looks like a raw git commit entry` | A bullet line starts with a 7-to-40 character lowercase hex string followed by a space (e.g. `- a1b2c3d fix thing`). This happens when commit log output is pasted directly. | Rewrite the line as a human-readable bullet following the format in [Section 2](#2-entry-format-and-examples): `- **Title (#issue)**: One sentence of plain English.` |

### Quick reference — subsection name mapping

| What you might write | Use instead |
|----------------------|-------------|
| `### Features` | `### Added` |
| `### New` | `### Added` |
| `### Bug Fixes` | `### Fixed` |
| `### Bugs` | `### Fixed` |
| `### Improvements` | `### Changed` |
| `### Updates` | `### Changed` |
| `### Breaking Changes` | `### Removed` or `### Changed` (depending on what was removed/changed) |
| `### Docs` | `### Documentation` |
| `### Chore` | _(remove the section — chore entries do not belong in CHANGELOG)_ |

---

_This document is owned by the core team. For questions, open a GitHub Discussion or
ping in the `#engineering` channel. For CI script behaviour, see
`scripts/validate-changelog.js`, `scripts/inject-unreleased.js`, and
`scripts/promote-changelog.js`._
