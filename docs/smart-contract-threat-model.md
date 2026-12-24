# Smart Contract Threat Model

This document models threats specific to on-chain registry operations in PaymentFlow. It extends the general STRIDE analysis in `docs/threat-model.md` with mitigations traceable to automated tests.

## Scope

The on-chain registry covers:
- `syncPaymentsForSchool` — polling Horizon and crediting settlements
- `verifyTransaction` — validating a submitted transaction hash
- Asset validation via `isAcceptedAsset`
- schoolId-scoped write operations

## Threat / Mitigation Matrix

Each mitigation row links to the test file that continuously verifies it. Rows without a test link are **open gaps** (see [Open Gaps](#open-gaps)).

| ID | Threat | STRIDE Category | Mitigation | Test File |
|----|--------|----------------|------------|-----------|
| SC-01 | Foreign schoolId injected via compromised backend credentials | Elevation of Privilege | Registry entry points validate caller-authorised schoolId binding; mismatch reverts with `CONTRACT_SCHOOLID_MISMATCH` | `tests/contract-schoolid-scoping.test.js` |
| SC-02 | Bare txHash query allows cross-school collision / data leak | Information Disclosure | Every `Payment.findOne` by `txHash` must also scope by `schoolId` | `tests/contract-schoolid-scoping.test.js`, `tests/issue-1176-stellar-schoolid-scoping.test.js` |
| SC-03 | USDC look-alike token from non-canonical issuer credited as real USDC | Spoofing / Tampering | `isAcceptedAsset` pins the issuer address per network; mismatched issuer returns `issuer_mismatch` | `tests/usdcIssuerValidation.test.js` |
| SC-04 | Unsupported asset accepted by omission from registry | Tampering | Registry rejects any asset code not in `ACCEPTED_ASSETS` with `ASSET_NOT_ACCEPTED` | `tests/contract-multi-asset-settlement.test.js` |
| SC-05 | Native XLM payment with spurious issuer field credited | Spoofing | Native asset validation rejects non-null issuer | `tests/contract-multi-asset-settlement.test.js` |
| SC-06 | Duplicate transaction replay charges student twice | Tampering | Idempotency guard: `Payment.findOne({ txHash, schoolId })` before any credit write | `tests/contract-schoolid-scoping.test.js`, `tests/payment-idempotency.test.js` |
| SC-07 | Mainnet USDC issuer used in testnet environment (or vice versa) | Tampering | Issuer addresses are environment-specific; cross-environment issuers are rejected | `tests/usdcIssuerValidation.test.js` |
| SC-08 | Settlement amount recorded without 7-decimal precision | Tampering | Amount stored as parsed float from 7-decimal Horizon string | `tests/contract-multi-asset-settlement.test.js` |
| SC-09 | Settlement written without schoolId (global write) | Elevation of Privilege | `Payment.create` enforces `schoolId` from server-side context, not request body | `tests/contract-schoolid-scoping.test.js` |
| SC-10 | Mid-rotation window: old signer key accepted when new key expected | Elevation of Privilege | Staged rotation verification phase confirms all blobs decrypt under new key before commit | `tests/rotateSignerStagedKey.test.js` |
| SC-11 | Staged rotation with corrupt record silently passes | Tampering | Phase 3 reports per-record failures; a single failure marks rotation as failed | `tests/rotateSignerStagedKey.test.js` |
| SC-12 | Signer key rotation proceeds without operator audit trail | Repudiation | Every phase emits a structured JSON audit log entry with timestamp, operator, phase, result | `tests/rotateSignerStagedKey.test.js` |

## Open Gaps

The following mitigations are intended but not yet covered by an automated test. Each has been raised as a backlog issue.

| ID | Mitigation | Gap Description | Severity | Backlog |
|----|-----------|----------------|----------|---------|
| SC-GAP-01 | Per-school `acceptedAssets` allow-list override | School schema has no `acceptedAssets` field; create/update ignores it | Medium | #675 |
| SC-GAP-02 | Contract rejects Horizon `path_payment` operations (only `payment` type accepted) | No test verifies that a `path_payment` op is rejected at the registry level | Medium | Backlog |
| SC-GAP-03 | Multi-signature transaction support | Transactions requiring multiple signers are not validated against contract auth checks | High | Backlog |

## Annual Review

The threat model matrix must be reviewed annually. The review is scheduled in the operator runbook (`docs/operator-runbooks.md`) under the "Annual Security Review" section. Each review must:

1. Confirm all test links in the matrix still resolve to passing tests.
2. Add any new threats identified since the last review.
3. Prioritise and schedule remediation for all open gaps.
4. Update the "last reviewed" date below.

**Last reviewed:** _(set on first annual review)_

## Coverage Report

Run the following to list test files referenced in this matrix and confirm they exist:

```bash
node -e "
const fs = require('fs');
const doc = fs.readFileSync('docs/smart-contract-threat-model.md', 'utf8');
const refs = [...doc.matchAll(/tests\/[\w.\/-]+\.test\.js/g)].map(m => m[0]);
const unique = [...new Set(refs)];
unique.forEach(f => {
  const exists = fs.existsSync(f);
  console.log((exists ? '✅' : '❌'), f);
});
const missing = unique.filter(f => !fs.existsSync(f));
if (missing.length) { console.error('Missing test files:', missing); process.exit(1); }
"
```

This script is wired into CI as `test:threat-model-coverage` (see `package.json`) and fails when any referenced test file is absent or when new unmapped mitigation rows appear without a test link.

## References

- `docs/threat-model.md` — general STRIDE analysis
- `tests/cross-school-isolation.test.js` — data isolation regression suite
- `tests/issue-1176-stellar-schoolid-scoping.test.js` — schoolId scoping regression
- `docs/multi-currency-support.md` — asset registry documentation
- `docs/runbooks/signer-key-rotation.md` — key rotation procedure
