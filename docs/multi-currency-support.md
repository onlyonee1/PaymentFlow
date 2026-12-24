# Multi-Currency / Multi-Asset Support

## Overview

PaymentFlow accepts settlement payments in multiple Stellar assets. Each asset must be explicitly registered in the payment registry before the system will credit it against a student's fee.

## Supported Assets

| Asset | Type | Issuer (testnet) | Issuer (mainnet) |
|-------|------|-----------------|-----------------|
| XLM   | native | — | — |
| USDC  | credit_alphanum4 | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` |

## Registry Validation Rules

The registry applies the following checks before crediting any settlement:

1. **Asset code must be in `ACCEPTED_ASSETS`** — unknown codes are rejected with `ASSET_NOT_ACCEPTED`.
2. **Asset type must match the catalogue entry** — a `credit_alphanum4` USDC operation cannot be accepted as `native`.
3. **Credit asset issuer must match exactly** — USDC from any issuer other than the pinned canonical address is rejected with `issuer_mismatch`. This prevents look-alike token fraud.
4. **Native XLM must have no issuer** — operations that set an issuer on a native payment are rejected.

## Settlement Record Fields

Each accepted settlement creates a payment record containing:

| Field | Description |
|-------|-------------|
| `txHash` | Stellar transaction hash (unique per school via idempotency guard) |
| `schoolId` | Tenant scope — queries must always include this |
| `studentId` | Student the settlement is applied to |
| `assetCode` | `XLM` or `USDC` |
| `assetType` | `native` or `credit_alphanum4` |
| `issuer` | Canonical issuer address, or `null` for native XLM |
| `amount` | Settled amount (7 decimal places, stored as a number) |
| `status` | `confirmed` once validated |
| `settledAt` | ISO 8601 timestamp of settlement |

## Test Coverage

Contract-level settlement path tests live in:

- `tests/contract-multi-asset-settlement.test.js` — fixture matrix covering all supported pairs and all unsupported combinations, tagged `@nightly`
- `tests/multi-asset-support.test.js` — backend multi-asset service layer tests
- `tests/usdcIssuerValidation.test.js` — issuer pinning unit tests
- `tests/payment-instructions-asset-validation.test.js` — API endpoint validation

## Adding a New Asset

1. Add the asset definition to `ACCEPTED_ASSETS` in `backend/src/config/stellarConfig.js` with the pinned issuer address for each network.
2. Add the new asset/issuer pair to the `SUPPORTED_ASSETS` fixture matrix in `tests/contract-multi-asset-settlement.test.js`.
3. Update this document's supported assets table.
4. If currency conversion is needed, register a conversion rate in `currencyConversionService`.

## Nightly Suite

Settlement matrix tests are tagged `@group nightly`. The root Jest config runs all tests in CI; the nightly label signals that exhaustive matrix runs are part of the scheduled full suite.
