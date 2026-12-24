# Contract Interface Versioning and Upgrade Policy

**Issue:** [#302](https://github.com/onlyonee1/PaymentFlow/issues/302)  
**Scope:** Soroban contract interfaces, on-chain version storage, upgrade process,
backend compatibility adapter, and minimum notice periods.  
**Related:** [`backend/src/services/contractInterfaceRegistry.js`](../backend/src/services/contractInterfaceRegistry.js),
[`backend/src/services/contractUpgradeControls.js`](../backend/src/services/contractUpgradeControls.js),
[`backend/src/services/contractVersionAdapter.js`](../backend/src/services/contractVersionAdapter.js),
[`contracts/registry.json`](../contracts/registry.json),
[`contracts/registry.schema.json`](../contracts/registry.schema.json),
[`docs/contract-interface-versioning.md`](contract-interface-versioning.md),
[`docs/contract-events.md`](contract-events.md),
[`docs/event-schema-changelog.md`](event-schema-changelog.md),
[`docs/soroban-escrow-requirements.md`](soroban-escrow-requirements.md)

---

## Table of Contents

- [Why This Policy Exists](#why-this-policy-exists)
- [Semantic Versioning for Contract Interfaces](#semantic-versioning-for-contract-interfaces)
- [On-Chain Version Storage](#on-chain-version-storage)
- [The `version()` View Function](#the-version-view-function)
- [Upgrade Process](#upgrade-process)
- [Minimum Notice Periods](#minimum-notice-periods)
- [Backend Compatibility Adapter (N / N-1)](#backend-compatibility-adapter-n--n-1)
- [Version Policy Decision Table](#version-policy-decision-table)
- [Worked Examples](#worked-examples)
  - [Example 1: Additive Entry-Point Change (MINOR: 1.0.0 -> 1.1.0)](#example-1-additive-entry-point-change-minor-100---110)
  - [Example 2: Breaking Signature Change (MAJOR: 1.1.0 -> 2.0.0)](#example-2-breaking-signature-change-major-110---200)
  - [Example 3: Event Field Addition (Compatible vs Breaking Event Evolution)](#example-3-event-field-addition-compatible-vs-breaking-event-evolution)
- [Deprecation Timeline](#deprecation-timeline)
  - [End-to-End Deprecation Window Walkthrough](#end-to-end-deprecation-window-walkthrough)
- [Backend Client Responsibilities](#backend-client-responsibilities)
- [Rollback Policy](#rollback-policy)
- [Policy Exceptions and Overrides](#policy-exceptions-and-overrides)

---

## Why This Policy Exists

Soroban contracts are **immutable once deployed to a given contract ID**. Upgrading
requires deploying new WASM via `contract.upload_wasm` + `contract.update`. If the
new interface is incompatible with the backend client that is already running in
production, payments will stall and funds already in escrow may become inaccessible
until the backend is also updated.

This policy ensures:

1. No contract is deployed to testnet or mainnet without a declared version.
2. The backend always knows what version it is talking to before executing any transaction.
3. Breaking changes follow a mandatory notice period so that operators can coordinate
   backend updates before the new contract goes live.
4. A compatibility adapter exists in the backend so that a rolling upgrade does not
   require a simultaneous code + contract deployment.

---

## Semantic Versioning for Contract Interfaces

The contract interface set follows [Semantic Versioning 2.0.0](https://semver.org/):

```
MAJOR.MINOR.PATCH
```

| Component | When to increment | Impact on clients |
|-----------|-------------------|-------------------|
| `PATCH`   | Bug fix in entry point logic, no signature change | No client change needed |
| `MINOR`   | New entry point added; existing entry points unchanged | Clients may adopt the new entry point when ready |
| `MAJOR`   | Any existing entry point renamed, removed, or has its parameter types changed | All clients **must** update before the new contract is activated |

The current canonical version is stored in `CONTRACT_VERSION` inside
`backend/src/services/contractInterfaceRegistry.js`.

### Version Compatibility Rule

```
isCompatibleUpgrade(fromVersion, toVersion)
```

| Result | Condition |
|--------|-----------|
| `compatible: true, policy: 'bugfix'` | Patch increment |
| `compatible: true, policy: 'additive'` | Minor increment |
| `compatible: false, policy: 'breaking'` | Major increment or downgrade |

**A major version upgrade MUST NOT be deployed while any backend client is still
using the previous major version.**

---

## On-Chain Version Storage

The contract stores its own version as a persistent storage entry under the key
`CONTRACT_VERSION`. This makes the version queryable via a read-only (view) call
without requiring a full interface discovery handshake.

### Storage Schema

```
Key:   "CONTRACT_VERSION"
Type:  String (semantic version, e.g. "1.0.0")
Set:   At `initialize()` call time
Updated: At each WASM upgrade via `update_contract` (must be explicit)
```

The backend reads this value on startup and caches it for the session. If the
on-chain version and the registry version mismatch, the backend logs a warning
and falls back to the adapter layer (see [Backend Compatibility Adapter](#backend-compatibility-adapter-n--n-1)).

---

## The `version()` View Function

Every deployed contract version MUST expose a `version()` read-only (view) entry
point that returns the contract's semantic version string without requiring auth
or modifying state.

### Soroban Rust Signature

```rust
/// Returns the semantic version of this contract's interface set.
/// This is a pure read-only call — it does not require authorisation and
/// does not modify any contract state.
///
/// # Returns
/// A String in the form "MAJOR.MINOR.PATCH" (e.g. "1.0.0").
pub fn version(env: Env) -> String {
    env.storage()
        .instance()
        .get(&Symbol::new(&env, "CONTRACT_VERSION"))
        .unwrap_or_else(|| String::from_str(&env, "unknown"))
}
```

### Backend Query (Node.js / Stellar SDK)

The backend queries the on-chain version via a simulation (no transaction fee):

```js
const { getContractVersion } = require('./contractVersionAdapter');

const onChainVersion = await getContractVersion(contractId, networkPassphrase);
// Returns: "1.0.0"
```

See `backend/src/services/contractVersionAdapter.js` — `getContractVersion()`.

### Why a Dedicated View Function

- Calling `discoverInterfaces()` from the backend's in-memory registry returns the
  **expected** version, not the **deployed** version.
- The `version()` view call is the only authoritative source of truth for what is
  actually running on-chain.
- It can be called at any time with zero gas cost (simulation only), making it
  suitable for health checks and pre-flight compatibility assertions.

---

## Upgrade Process

The full upgrade lifecycle is governed by `contractUpgradeControls.js`. The steps
below are mandatory — skipping any step is a policy violation.

### Step 1: Announce the New Version

- Open a GitHub issue or PR describing the change.
- Classify as `PATCH`, `MINOR`, or `MAJOR` bump.
- For `MAJOR` bumps: notify all known webhook consumers and registered integrators
  at least **30 days** before deployment (see [Minimum Notice Periods](#minimum-notice-periods)).

### Step 2: Build and Hash the New WASM

```bash
cargo build --release --target wasm32-unknown-unknown
sha256sum target/wasm32-unknown-unknown/release/paymentflow_escrow.wasm
```

Record the SHA-256 hash. This hash is required for the upgrade proposal.

### Step 3: Propose the Upgrade (OWNER only)

```js
const { proposeUpgrade } = require('./contractUpgradeControls');

const proposal = proposeUpgrade(
  ownerPublicKey,
  'OWNER',
  '3a7f9b12...', // SHA-256 of the new WASM
  {
    fromVersion: '1.0.0',
    toVersion: '2.0.0',
    description: 'Breaking change: deposit() now requires schoolId param',
    migrationNotes: 'See docs/contract-versioning-policy.md#upgrade-process',
  }
);
```

### Step 4: Collect Approvals (quorum = 2)

A second OWNER must approve before execution:

```js
const { approveUpgrade } = require('./contractUpgradeControls');
const approvedProposal = approveUpgrade(proposal, secondOwnerKey, 'OWNER');
```

### Step 5: Deploy New WASM to Contract

Only after `proposal.state === 'APPROVED'`:

1. Upload the new WASM to the Stellar network.
2. Call `contract.update()` on the existing contract ID with the new WASM hash.
3. The contract's storage persists — only the code changes.

### Step 6: Execute Upgrade Record

```js
const { executeUpgrade } = require('./contractUpgradeControls');
const executing = executeUpgrade(approvedProposal, ownerPublicKey, 'OWNER');
```

### Step 7: Redirect Backend Client

1. Update `CONTRACT_VERSION` in `contractInterfaceRegistry.js` to the new version.
2. Update the compatibility adapter (`contractVersionAdapter.js`) to add the new version's
   call builders under the new major version key.
3. Deploy the updated backend. The adapter will continue supporting N-1 contracts
   during the transition window.

### Step 8: Migrate State (if required)

For MAJOR upgrades that change storage layout:

1. Write a one-off migration script under `backend/migrations/`.
2. Run the migration against the deployed contract via simulation first.
3. Execute on-chain after confirming simulation success.
4. Record migration in `CHANGELOG.md` under `## Breaking Changes`.

### Step 9: Remove Deprecated Entry Points

After the deprecation deadline has passed and all clients have confirmed migration,
the deprecated entry points may be removed in the next MAJOR bump.

---

## Minimum Notice Periods

| Change type | Minimum notice period | Announcement channel |
|-------------|----------------------|----------------------|
| `PATCH`     | None — deployable immediately after approval | `CHANGELOG.md` |
| `MINOR`     | 7 days | `CHANGELOG.md` + webhook notification |
| `MAJOR`     | **30 days** | `CHANGELOG.md` + webhook notification + direct email to registered integrators |

The 30-day period for breaking changes begins on the date the GitHub issue is opened,
not the date of deployment.

**Exception:** A security fix that requires a breaking interface change may have this
period waived by the platform operator with written justification recorded in the issue.

---

## Backend Compatibility Adapter (N / N-1)

The compatibility adapter (`backend/src/services/contractVersionAdapter.js`) allows
the backend to communicate with both the current (N) and the previous major (N-1)
version of the contract during a rolling upgrade window.

### How It Works

```
Backend process
       │
       ▼
contractVersionAdapter.js
       │
       ├─── getContractVersion(contractId) ──► on-chain version()
       │
       ├─── if version matches N  ──► use v2 call builders
       │
       └─── if version matches N-1 ──► use v1 call builders (legacy path)
```

### Adapter API

```js
const adapter = require('./contractVersionAdapter');

// Query the on-chain version
const version = await adapter.getContractVersion(contractId, networkPassphrase);

// Build a deposit call — automatically selects v1 or v2 builder
const callArgs = adapter.buildDepositArgs(version, {
  payer, beneficiary, amount, memo, timeoutLedger
});

// Check if the deployed version is within supported range
const check = adapter.assertVersionSupported(version);
// { supported: true }  or throws UnsupportedContractVersionError
```

### Supported Version Range

The adapter maintains explicit builders for the **current (N)** and **previous (N-1)**
major versions:

```js
const SUPPORTED_VERSIONS = {
  '1': buildersV1,   // N-1 — supported until deprecation deadline
  '2': buildersV2,   // N   — current
};
```

When a third major version is released (`v3`), the `v1` builders are removed from
`SUPPORTED_VERSIONS`. The backend then supports only `v2` and `v3`.

### Unsupported Version Behaviour

If the on-chain version is outside the supported range, the adapter throws
`UnsupportedContractVersionError`. The calling service should:

1. Log the error with the on-chain version for operator visibility.
2. Return `503 Service Unavailable` from the affected API endpoint.
3. Alert on the `contract_version_mismatch` metric.

### Version Mismatch Metric

The adapter emits a Prometheus counter on every version check:

```
contract_version_checks_total{version, supported}
```

An alert should fire when `supported="false"` count exceeds 0.

---

## Version Policy Decision Table

| Scenario | Version bump | Client action required | Deployment order |
|----------|--------------|------------------------|------------------|
| Fix rounding error in `release()` | PATCH (1.0.0 → 1.0.1) | None | Contract first, then backend (optional) |
| Add new `getBatchStatus()` entry point | MINOR (1.0.0 → 1.1.0) | None (may adopt new entry point later) | Contract first, then backend |
| Rename `deposit()` parameter `amount` → `amountStroops` | MAJOR (1.x.x → 2.0.0) | Backend must update call builders | Backend adapter first, then contract, then backend cleanup |
| Remove deprecated `initiatePayment()` entry point | MAJOR | Backend must remove usage | After deprecation deadline |
| Change `release()` return type from `i128` to `struct` | MAJOR | Backend must update response parsing | Backend adapter first, then contract |
| Security patch requiring signature change | MAJOR (expedited) | Immediate backend update with 0-day notice (with operator sign-off) | Backend adapter first |

---

## Worked Examples

The three worked examples below demonstrate how entry-point and event-schema changes map to semantic version bumps, [`contracts/registry.json`](../contracts/registry.json) updates, [`contractInterfaceRegistry.js`](../backend/src/services/contractInterfaceRegistry.js) entries, and concrete consumer actions.

### Example 1: Additive Entry-Point Change (MINOR: 1.0.0 -> 1.1.0)

**Scenario:** Add a new read-only `getBatchStatus(escrowIds: Vec<BytesN<32>>)` entry point so the backend can query multiple escrow statuses in a single Soroban RPC simulation. All existing v1 entry points (`deposit`, `release`, `refund`, `dispute`, etc.) remain unchanged.

#### Compatibility Classification & Registry Version Bumps

| Artifact | Before (`1.0.0`) | After (`1.1.0`) | Notes |
| --- | --- | --- | --- |
| `contracts/registry.json` (`abiVersion`) | `"1.0.0"` (`active: true`) | Previous entry `"1.0.0"` set to `active: false`; new entry appended with `"abiVersion": "1.1.0"`, new `wasmHash`, `deployedAt`, `active: true` | Schema validated against [`contracts/registry.schema.json`](../contracts/registry.schema.json) |
| `contractInterfaceRegistry.js` (`CONTRACT_VERSION`) | `'1.0.0'` | `'1.1.0'` | `isCompatibleUpgrade('1.0.0', '1.1.0')` returns `{ compatible: true, policy: 'additive' }` |
| `INTERFACE_IDS` | 11 existing `*_V1` IDs | Existing IDs untouched; add `GET_BATCH_STATUS: 'IFACE_GET_BATCH_STATUS_V1'` | Existing interface IDs never change on a MINOR bump |
| On-chain `version()` storage | `"1.0.0"` | `"1.1.0"` | Updated inside the WASM upgrade transaction |
| Minimum notice period | — | **7 days** | Announced in `CHANGELOG.md` + `contract.version_changed` webhook |

**`contracts/registry.json` diff (testnet example):**

```json
[
  {
    "network": "testnet",
    "contractId": "CCBUSXG7VHO5RGNLBKJCBFGQGWQHQPNPQKZXYSWVFJNLPZGXYGXZUAAA",
    "wasmHash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "abiVersion": "1.0.0",
    "deployedAt": "2024-01-01T00:00:00.000Z",
    "active": false
  },
  {
    "network": "testnet",
    "contractId": "CCBUSXG7VHO5RGNLBKJCBFGQGWQHQPNPQKZXYSWVFJNLPZGXYGXZUAAA",
    "wasmHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "abiVersion": "1.1.0",
    "deployedAt": "2026-10-01T12:00:00.000Z",
    "active": true
  }
]
```

#### Deployment Order

1. Publish 7-day notice in `CHANGELOG.md` and emit `contract.version_changed` preview notice.
2. Propose, approve (2-OWNER quorum), and deploy the `1.1.0` WASM to the contract.
3. Update `contracts/registry.json` and `backend/src/services/contractInterfaceRegistry.js`.
4. Deploy backend callers that opt into `getBatchStatus()` (can roll out at any time after Step 2).

#### Required Consumer Actions

| Consumer | Action Required | Breaking if Skipped? |
| --- | --- | --- |
| Existing backend services (`stellarService.js`) | None immediately — `assertVersionSupported('1.1.0')` succeeds because major version remains `1`. | No |
| New batch-polling callers | Call `discoverInterfaces()` and verify `IFACE_GET_BATCH_STATUS_V1` is present before invoking `getBatchStatus()`. | Only if calling the new method against an older `1.0.0` deployment |
| Off-chain event indexers | None — no existing event topic or data field changed. | No |
| Webhook consumers | Optional: record new `abiVersion: "1.1.0"` upon receiving `contract.version_changed`. | No |

---

### Example 2: Breaking Signature Change (MAJOR: 1.1.0 -> 2.0.0)

**Scenario:** Modify `deposit()` to require a `schoolId: Symbol` argument so a single multi-school escrow contract can isolate deposits per tenant (matching `buildersV2` in [`backend/src/services/contractVersionAdapter.js`](../backend/src/services/contractVersionAdapter.js)):

- **v1 signature (`IFACE_DEPOSIT_V1`):** `deposit(payer, beneficiary, arbiter, amount, asset, memo, timeoutLedger)`
- **v2 signature (`IFACE_DEPOSIT_V2`):** `deposit(payer, beneficiary, arbiter, schoolId, amount, asset, memo, timeoutLedger)`

#### Compatibility Classification & Registry Version Bumps

| Artifact | Before (`1.1.0`) | After (`2.0.0`) | Notes |
| --- | --- | --- | --- |
| `contracts/registry.json` (`abiVersion`) | `"1.1.0"` (`active: true`) | Mark `"1.1.0"` `active: false`; append `"abiVersion": "2.0.0"`, new `wasmHash`, `deployedAt`, `active: true` | Active entry reflects on-chain `version()` |
| `contractInterfaceRegistry.js` (`CONTRACT_VERSION`) | `'1.1.0'` | `'2.0.0'` | `isCompatibleUpgrade('1.1.0', '2.0.0')` returns `{ compatible: false, policy: 'breaking' }` |
| `INTERFACE_IDS` | `DEPOSIT: 'IFACE_DEPOSIT_V1'` | Mark `IFACE_DEPOSIT_V1` `deprecated: true, deprecatedAt: '<ISO>'`; add `DEPOSIT_V2: 'IFACE_DEPOSIT_V2'` (unchanged entry points stay `*_V1`) | Only changed entry points increment their `_V*` suffix |
| `contractVersionAdapter.js` (`SUPPORTED_VERSIONS`) | `{ '1': buildersV1 }` | `{ '1': buildersV1, '2': buildersV2 }` | N / N-1 adapter supports both v1 and v2 during rollout |
| Minimum notice period | — | **30 days** | GitHub issue + `CHANGELOG.md` (`## Breaking Changes`) + webhook + direct email |

**`contracts/registry.json` diff (testnet example):**

```json
[
  {
    "network": "testnet",
    "contractId": "CCBUSXG7VHO5RGNLBKJCBFGQGWQHQPNPQKZXYSWVFJNLPZGXYGXZUAAA",
    "wasmHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "abiVersion": "1.1.0",
    "deployedAt": "2026-10-01T12:00:00.000Z",
    "active": false
  },
  {
    "network": "testnet",
    "contractId": "CCBUSXG7VHO5RGNLBKJCBFGQGWQHQPNPQKZXYSWVFJNLPZGXYGXZUAAA",
    "wasmHash": "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
    "abiVersion": "2.0.0",
    "deployedAt": "2026-11-20T12:00:00.000Z",
    "active": true
  }
]
```

#### Deployment Order (Backend Adapter First)

1. **T-30 days:** Open breaking-change GitHub issue, notify all registered integrators by email and webhook, and document migration steps in `CHANGELOG.md`.
2. **T-7 days (Backend FIRST):** Deploy updated backend with `buildersV2` registered in `contractVersionAdapter.js` alongside `buildersV1` (N / N-1). While on-chain `version()` returns `"1.1.0"`, the adapter automatically invokes `buildersV1.buildDepositArgs(...)`.
3. **T-0 (Contract cutover):** Propose upgrade via `proposeUpgrade()` with `fromVersion: '1.1.0', toVersion: '2.0.0'`, collect second OWNER approval (`UPGRADE_QUORUM = 2`), upload WASM, execute `contract.update()`, and update `contracts/registry.json` + `CONTRACT_VERSION = '2.0.0'`.
4. **Immediate post-cutover:** On the next `getContractVersion()` check, the already-deployed backend observes `"2.0.0"` and seamlessly switches to `buildersV2.buildDepositArgs(...)` (passing `schoolId`) with zero downtime.

#### Required Consumer Actions

| Consumer | Action Required | Breaking if Skipped? |
| --- | --- | --- |
| Backend services (`stellarService.js`) | Deploy N / N-1 `contractVersionAdapter.js` with `buildersV2` **before** contract cutover and supply `schoolId` in deposit params. | **Yes** — `assertVersionSupported('2.0.0')` throws `UnsupportedContractVersionError` and returns HTTP `503` |
| Direct Soroban SDK integrators | Update `deposit()` call sites to pass `schoolId` as parameter 4 and validate `IFACE_DEPOSIT_V2` via `discoverInterfaces()`. | **Yes** — on-chain XDR argument count/type mismatch rejects transactions |
| Webhook consumers | Subscribe to `contract.version_changed`, verify integration metadata against `2.0.0`, and check deprecation warning fields in API responses. | No immediate failure for webhooks, but downstream API calls to deprecated endpoints fail after Day 90 |
| Operators / Monitoring | Alert on `contract_version_checks_total{supported="false"} > 0` during cutover and retain rollback WASM hash (`1.1.0`) per [`docs/runbooks/contract-upgrade-failure.md`](runbooks/contract-upgrade-failure.md). | Risks undetected version mismatch |

---

### Example 3: Event Field Addition (Compatible vs Breaking Event Evolution)

Contract events are governed jointly by this policy, [`docs/contract-events.md`](contract-events.md), [`docs/contract-event-schema.md`](contract-event-schema.md), and [`docs/event-schema-changelog.md`](event-schema-changelog.md).

#### Case 3A — Backward-Compatible Event Field Addition (MINOR: `1.1.0 -> 1.2.0`, `schemaVersion: 1`)

**Scenario:** Add an optional `resolutionCategory` (`Symbol`, optional) field to the `DisputeResolved` event payload so off-chain analytics can group dispute outcomes without parsing free-text `resolutionNote`. All existing required fields and topic positions (`topics[0..3]`) remain unchanged.

**Event payload before (`eventVersion: "1.0.0"`, `schemaVersion: 1`):**

```json
{
  "topics": ["escrow", "DisputeResolved", "TXabc123", "DISPxyz789"],
  "data": {
    "schemaVersion": 1,
    "paymentId": "TXabc123",
    "disputeId": "DISPxyz789",
    "outcome": "refunded_to_depositor",
    "schoolAmount": 0,
    "depositorAmount": 2500000000,
    "asset": "XLM",
    "resolutionNote": "Duplicate payment confirmed"
  }
}
```

**Event payload after (`eventVersion: "1.1.0"`, `schemaVersion: 1`):**

```json
{
  "topics": ["escrow", "DisputeResolved", "TXabc123", "DISPxyz789"],
  "data": {
    "schemaVersion": 1,
    "paymentId": "TXabc123",
    "disputeId": "DISPxyz789",
    "outcome": "refunded_to_depositor",
    "schoolAmount": 0,
    "depositorAmount": 2500000000,
    "asset": "XLM",
    "resolutionNote": "Duplicate payment confirmed",
    "resolutionCategory": "duplicate_payment"
  }
}
```

| Artifact | Version Bump | Notes |
| --- | --- | --- |
| `contracts/registry.json` (`abiVersion`) | `1.1.0` -> `1.2.0` (`active: true` on new WASM entry) | MINOR bump because new WASM emits an additive optional field |
| `contractInterfaceRegistry.js` (`CONTRACT_VERSION`) | `'1.1.0'` -> `'1.2.0'` | `isCompatibleUpgrade('1.1.0', '1.2.0')` -> `{ compatible: true, policy: 'additive' }` |
| Event `schemaVersion` (data map) | Stays `1` | Integer `schemaVersion` only increments on breaking event changes |
| Event envelope `eventVersion` | `'1.0.0'` -> `'1.1.0'` | Minor increment documented in `docs/contract-events.md` |

**Required Consumer Actions (Case 3A):**
- **Off-chain indexers (`contractEventParser.js` / `eventParser.js`):** No breaking change — parsers MUST ignore unknown keys in `data` and treat `resolutionCategory` as optional (`event.resolutionCategory ?? null`) so historical `1.0.0` events replay cleanly.
- **Reconciliation & reporting services:** Update `backend/src/types/contractEvents.js`, `backend/src/services/contractEventParser.js`, and `tests/contractEvents.test.js` in the same PR when adopting the new field.
- **Webhook consumers:** No action required unless consuming the new field; existing schemas continue validating.

#### Case 3B — Breaking Event Schema Evolution (MAJOR: `1.x.x -> 2.0.0`, `schemaVersion: 1 -> 2`)

**Scenario:** A field is renamed, removed, changes type (e.g., `i128` -> `struct`), or topic positions shift — or a new parser envelope version is required (as recorded for Schema Version 2 in [`docs/event-schema-changelog.md`](event-schema-changelog.md)).

| Artifact | Version Bump | Notes |
| --- | --- | --- |
| `contracts/registry.json` (`abiVersion`) | `1.x.x` -> `2.0.0` | MAJOR bump; mark previous entry `active: false` |
| `contractInterfaceRegistry.js` (`CONTRACT_VERSION`) | `'1.x.x'` -> `'2.0.0'` | Requires 30-day advance notice |
| Event `schemaVersion` (data map) | `1` -> `2` | Documented in `docs/event-schema-changelog.md` |
| Event envelope `eventVersion` | `'1.x.x'` -> `'2.0.0'` | Indexers reject unsupported major versions |

**Required Consumer Actions (Case 3B):**
- **Backend event parser (`backend/src/soroban/eventParser.js`):** Ship dual-version support (`parseV1` + `parseV2`) **before** deploying the `2.0.0` contract WASM and maintain v1 support for at least one full release cycle so historical ledger replays succeed.
- **Monitoring / Ops:** Watch `WARN` logs for `parse_error: true` / unknown `schemaVersion` events immediately after contract cutover.
- **Downstream projection & webhook consumers:** Handle nullable v2-only fields (`event.txHash ?? null`, `event.ledgerSeq ?? null`) when replaying mixed v1/v2 history.

---

## Deprecation Timeline

The default deprecation window before an interface is removed is **90 days**.

```js
const { getDeprecationDeadline } = require('./contractInterfaceRegistry');

const deadline = getDeprecationDeadline('2026-10-20T00:00:00.000Z');
// → 2027-01-18 (90 days later)
```

### Deprecation Process

1. Mark the interface as `deprecated: true` in the registry with `deprecatedAt` timestamp.
2. Publish a deprecation notice in `CHANGELOG.md`.
3. Add a deprecation warning to the affected API endpoint responses:
   ```json
   { "warning": "IFACE_DEPOSIT_V1 is deprecated. Migrate to IFACE_DEPOSIT_V2 by 2027-01-18." }
   ```
4. After the deadline, the entry point may be removed in the next MAJOR release.

### End-to-End Deprecation Window Walkthrough

This timeline demonstrates a complete 90-day deprecation cycle for retiring `IFACE_DEPOSIT_V1` in favour of `IFACE_DEPOSIT_V2` (`2026-10-20` -> `2027-01-18`):

| Milestone | Date | Platform / Contract Action | Registry & Adapter State | Consumer Experience & Telemetry |
| --- | --- | --- | --- | --- |
| **Day 0 — Announce & Dual-Run** | `2026-10-20` | Mark `IFACE_DEPOSIT_V1` with `deprecated: true, deprecatedAt: '2026-10-20T00:00:00.000Z'`. Compute deadline via `getDeprecationDeadline(...)` -> `2027-01-18`. Publish `CHANGELOG.md` entry, OpenAPI notice, and `contract.version_changed` webhook. | `contracts/registry.json` has `2.0.0` `active: true`; `contractVersionAdapter.js` keeps `SUPPORTED_VERSIONS = { '1': buildersV1, '2': buildersV2 }`. | Legacy v1 callers continue succeeding; API responses include `{ "warning": "IFACE_DEPOSIT_V1 is deprecated. Migrate to IFACE_DEPOSIT_V2 by 2027-01-18." }`. |
| **Day 30 — Adoption Audit** | `2026-11-19` | Query `contract_version_checks_total{version=~"1\\..*"}` and webhook consumer registry to identify integrators still calling v1. Send reminder email to remaining v1 integrators. | Unchanged — both v1 and v2 remain operational. | Warning header/body remains active; no breaking failures. |
| **Day 60 — Final Warning & Extensions** | `2026-12-19` | Send 30-day final cutoff notice. Any integrator unable to finish migration opens a GitHub issue labelled `deprecation-extension` with a revised plan. If granted, update `deprecatedAt`/deadline in the deprecation issue and `CHANGELOG.md` (`[POLICY EXCEPTION]`). | Unchanged unless an extension shifts the removal date. | `deprecation-extension` requests must be approved by an OWNER before Day 75. |
| **Day 90 — Removal Cutover** | `2027-01-18` | Confirm zero active v1 production traffic (or signed-off cutoff). Propose & execute `3.0.0` contract upgrade removing `IFACE_DEPOSIT_V1`, remove `'1': buildersV1` from `SUPPORTED_VERSIONS` (now `{ '2': buildersV2, '3': buildersV3 }`), and mark `2.0.0` `active: false` + `3.0.0` `active: true` in `contracts/registry.json`. | `validateInterfaceId('IFACE_DEPOSIT_V1')` throws `UnknownInterfaceError` (`UNKNOWN_INTERFACE`); `assertVersionSupported('1.x.x')` throws `UnsupportedContractVersionError`. | Unmigrated v1 clients receive HTTP `503 Service Unavailable` / `UNKNOWN_INTERFACE` and increment `contract_version_checks_total{supported="false"}`, firing the `contract_version_mismatch` alert. |

### Extension Requests

Integrators that cannot meet the 90-day deadline may request an extension by opening
a GitHub issue with the `deprecation-extension` label and providing:

- The reason migration cannot complete by the deadline.
- A proposed revised deadline with a migration plan.

Extensions are granted at the platform operator's discretion and recorded in the
relevant deprecation issue.

---

## Backend Client Responsibilities

Any service in the backend that calls contract entry points must:

1. **On startup**, call `getContractVersion()` via the adapter and log the result.
2. **Before any transaction**, call `adapter.assertVersionSupported(version)` to
   confirm the on-chain contract is within the supported range.
3. **Use the adapter** (`buildDepositArgs`, `buildReleaseArgs`, etc.) rather than
   constructing call arguments inline. This ensures the correct parameter set for
   the deployed contract version is used.
4. **Subscribe to the `contract.version_changed` webhook event** to receive proactive
   notification of version bumps and re-check compatibility.

Services that call contract entry points today:

| Service | Entry points used |
|---------|-------------------|
| `stellarService.js` | `deposit`, `release`, `refund` (via `StellarTransactionManager`) |
| `transactionPollingService.js` | read-only observer (no direct contract calls) |
| `contractInterfaceRegistry.js` | `discoverInterfaces` (off-chain registry, not on-chain) |

---

## Rollback Policy

If an upgrade fails after execution:

1. Call `rollbackUpgrade(proposal, reason, rolledBackBy)` to record the failure.
2. The previous WASM cannot be automatically restored — Stellar contract upgrades are
   one-way by default. A new upgrade proposal must be created with the previous WASM
   hash to effectively downgrade.
3. If the contract is in a broken state, call `pauseContract()` immediately to prevent
   further damage.
4. Follow the runbook at `docs/runbooks/contract-upgrade-failure.md`.

---

## Policy Exceptions and Overrides

All exceptions to this policy (emergency security patches, notice period waivers,
extension grants) must be:

1. Approved by at least one OWNER.
2. Documented in the relevant GitHub issue with a justification.
3. Recorded in `CHANGELOG.md` with a `[POLICY EXCEPTION]` prefix.
