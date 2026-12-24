# Stellar Testnet Fixture Accounts

This document describes how deterministic testnet fixture accounts are derived, rotated, and validated in CI.

---

## Overview

Fixture accounts are deterministically derived keypairs used in integration and acceptance tests against the Stellar testnet. They are rotated weekly to prevent long-lived shared accounts from accumulating state that makes tests order-dependent or fragile.

---

## Seed Derivation

Keypairs are derived using **HMAC-SHA256** keyed on a secret `seedHmacKey` stored in `config/fixture-seed-config.json`. The derivation input is:

```
<periodStart>:account:<index>
```

For example, for period start `2024-01-08` and account index `2`:

```
HMAC-SHA256(key=seedHmacKey, data="2024-01-08:account:2")
```

The resulting hex digest is transformed into a Stellar-like public key by prefixing with `G` and uppercasing the first 55 alphanumeric characters of the digest.

This ensures derivation is **deterministic**, **reproducible** from the seed key and period start date alone, and requires **no network calls**.

---

## Rotation Period

Fixture accounts rotate **weekly, every Monday at 00:00 UTC**.

- `periodDays` is set to `7` in `config/fixture-seed-config.json`.
- `currentPeriodStart` is updated to the ISO date string of the most recent Monday when the rotation script is run.
- Each rotation produces a new seed entry in the `seeds` array with a unique `period` label and `rationale`.

### Schedule Example

| Period Label   | Period Start | Period End   |
|----------------|--------------|--------------|
| `2024-W02`     | 2024-01-08   | 2024-01-15   |
| `2024-W03`     | 2024-01-15   | 2024-01-22   |
| `2024-W04`     | 2024-01-22   | 2024-01-29   |

---

## Drain-and-Archive Procedure

When a rotation occurs, the previous period's accounts must be drained and archived:

1. **Drain**: Send all remaining XLM from the outgoing fixture accounts back to the testnet faucet or a consolidation account. This step is performed manually or by a privileged CI job before archiving.
2. **Archive**: The rotation script sets `archived: true` on all accounts from the previous period in `tests/fixtures/fixture-manifest.json`. Archived accounts are retained in the manifest for auditability but are excluded from health checks.
3. **Commit**: The updated manifest is committed to the repository so the archive history is version-controlled.

---

## Manifest Format

The fixture manifest is written to `tests/fixtures/fixture-manifest.json`. It has the following structure:

```json
{
  "generatedAt": "<ISO 8601 timestamp>",
  "periodStart": "<YYYY-MM-DD>",
  "periodEnd": "<YYYY-MM-DD>",
  "accounts": [
    {
      "alias": "fixture-account-0",
      "publicKey": "G<55 alphanumeric chars>",
      "creationHeight": 12345678,
      "balance": 10000,
      "archived": false
    }
  ]
}
```

### Field Descriptions

| Field           | Type    | Description                                                                 |
|-----------------|---------|-----------------------------------------------------------------------------|
| `generatedAt`   | string  | ISO 8601 timestamp when the manifest was generated.                         |
| `periodStart`   | string  | ISO date (`YYYY-MM-DD`) of the Monday that starts the current period.       |
| `periodEnd`     | string  | ISO date (`YYYY-MM-DD`) of the Monday that ends the current period (exclusive). |
| `accounts`      | array   | List of fixture account entries for current and archived periods.           |

### Account Entry Fields

| Field           | Type    | Description                                                                 |
|-----------------|---------|-----------------------------------------------------------------------------|
| `alias`         | string  | Human-readable name, e.g. `fixture-account-0`.                             |
| `publicKey`     | string  | Stellar-format public key: starts with `G`, 56 alphanumeric characters.    |
| `creationHeight`| number  | Ledger sequence number at which the account was created on testnet.        |
| `balance`       | number  | Current XLM balance in stroops or as a whole number depending on context.  |
| `archived`      | boolean | `true` if the account belongs to a past rotation period.                   |

---

## CI Fixture Health Validation

CI validates fixture health in two layers before contract suites run:

### 1. Manifest structure check (Jest — `tests/contractFixtureAccounts.test.js`)

Runs as part of the standard `npm test` suite. It:

1. Loads `tests/fixtures/fixture-manifest.json`.
2. Asserts that every account entry contains all required fields: `alias`, `publicKey`, `creationHeight`, and `balance`.
3. Validates that each `publicKey` matches the Stellar public key pattern: starts with `G`, exactly 56 alphanumeric characters.
4. For non-archived accounts, checks that `creationHeight` is non-negative and `balance` is not negative.

### 2. Rotation freshness check (script step)

Before contract suites run, CI executes:

```bash
node scripts/rotate-fixture-accounts.js
```

This regenerates or confirms the manifest for the current period. If the manifest is stale (the current date is beyond `periodEnd`), the step fails, blocking the contract suite until the manifest is rotated and re-committed.

After the rotation script runs, a privileged CI step funds new accounts via Friendbot and writes the actual `creationHeight` values back into the manifest.

### Running checks locally

```bash
# Full fixture test suite (derivation determinism + manifest contract)
npx jest tests/issue-303-deterministic-fixture-accounts.test.js tests/contractFixtureAccounts.test.js

# Regenerate manifest for the current period
node scripts/rotate-fixture-accounts.js
```
