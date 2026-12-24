# Contract Asset and Decimal Validation Specification

This specification documents the asset identity and decimal arithmetic rules enforced by PaymentFlow contracts and their off-chain integration layer.

---

## 1. Background & Scope

Asset identity and precision mismatches can lead to:
- Accepting illegitimate or spoofed credit tokens (financial loss).
- Off-by-one or sub-stroop precision truncation errors (locked or unreconciled balances).
- Underflow (zero or dust transactions creating spam/orphan state) or overflow (integer truncation or contract reverts).

To prevent state corruption, all money-moving operations must execute strict asset identity and amount boundary validation **prior** to state mutation.

---

## 2. Accepted Asset Identifiers & Issuer Rules

### 2.1 Native Asset (XLM)
- **Identifier**: `XLM:native` (or `native`, `XLM`)
- **Type**: `native`
- **Issuer**: Must be `null` / empty. Any transaction specifying an issuer for native XLM is strictly rejected with `ISSUER_NOT_ALLOWED`.
- **Decimals**: 7 — precision rules are defined in [`amount-precision.md`](./amount-precision.md).

### 2.2 Credit Assets (USDC)
- **Identifier**: `USDC:<canonical_issuer>`
- **Type**: `credit_alphanum4`
- **Issuer**: Must be explicitly present and match the canonical issuer configured for the network (e.g. Circle testnet or mainnet issuer).
- **Security Rule**: Any non-matching issuer is rejected with `INVALID_ISSUER` before processing.
- **Decimals**: 7 — precision rules are defined in [`amount-precision.md`](./amount-precision.md).

---

## 3. Decimal Conversion & Amount Boundaries

Storage units, serialization, rounding and display rules for amounts — including
the stroop boundaries and the per-layer rejection codes — are defined
authoritatively in [`amount-precision.md`](./amount-precision.md). This section
keeps only the contract-layer rejection codes so the gatekeeper's behaviour
stays visible next to the asset rules:

| Condition | Rejection code |
|---|---|
| Amount missing / not a plain decimal | `AMOUNT_REQUIRED` / `INVALID_AMOUNT_FORMAT` |
| Amount exactly zero | `AMOUNT_ZERO` |
| Amount negative | `AMOUNT_NEGATIVE` |
| Non-zero amount below 1 stroop | `AMOUNT_UNDERFLOW` |
| Amount above the int64 stroop bound | `AMOUNT_OVERFLOW` |
| More decimal places than the asset supports | `DECIMAL_PRECISION_EXCEEDED` |

## 4. Off-Chain Parity Guarantee

Off-chain services (`stellarConfig.js`, `stellarAmount.js`, and Horizon ingestion) must enforce the exact same criteria as on-chain contracts:
1. `isAcceptedAsset(code, type, issuer)` enforces code, type, and issuer match.
2. Amount conversion, rounding and serialization follow [`amount-precision.md`](./amount-precision.md); `stellarAmount.js` is the canonical off-chain implementation.
3. `validateContractAssetAndAmount` acts as the authoritative gatekeeper before state mutation.
