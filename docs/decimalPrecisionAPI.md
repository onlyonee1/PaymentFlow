# Decimal Precision Parity — Contract & Backend Arithmetic

This document describes the shared precision test corpus that proves contract-side and backend-side arithmetic produce identical results for every boundary value.

---

## Background

PaymentFlow stores and transmits monetary amounts in two representations:

| Layer | Representation | Library / mechanism |
|-------|---------------|---------------------|
| Stellar contract | Integer stroops (BigInt) | `backend/src/utils/stellarAmount.js` — `toStroops` / `fromStroops` |
| Backend arithmetic | `decimal.js` Decimal at 7 dp | `backend/src/utils/money.js` — `toMoney` / `classifyFeePayment` |

Both layers must agree on rounding, comparison, and allocation results for every value in the valid range (0 stroops … `MAX_STROOPS`). Divergence on rounding boundaries causes payments that are correct in the contract to be mis-classified by the backend (or vice versa).

---

## Precision rules

- **Decimal places**: 7 (Stellar's canonical precision for XLM and USDC).
- **Rounding**: half-up, matching Stellar's own rules.
- **Maximum value**: `9,223,372,036,854,775,807` stroops ≈ 922,337,203,685.4775807 XLM (signed int64 max).
- **Minimum non-zero value**: 1 stroop = `0.0000001` XLM.

---

## Shared precision corpus

The corpus is defined in `tests/fixtures/decimal-precision-corpus.json` and exercised by `tests/issue-306-asset-type-decimal-precision.test.js`.

### Corpus categories

| Category | Description |
|----------|-------------|
| `boundary` | Min stroop (1), max stroops (int64 max), zero |
| `sub-unit` | Values with fractional stroop remainders that test rounding direction |
| `float-trap` | Classic IEEE-754 edge cases (0.1 + 0.2, 0.7 + 0.1, etc.) |
| `allocation` | Amounts that must split across multiple fees without remainder drift |

### Corpus entry schema

```json
{
  "id": "string — unique identifier",
  "category": "boundary | sub-unit | float-trap | allocation",
  "decimalString": "7-decimal-place string, e.g. \"100.0000000\"",
  "stroops": "integer string — exact stroop count",
  "description": "human-readable rationale"
}
```

---

## Contract simulation adapter

`tests/contractVersionAdapter.test.js` runs the corpus through both:

1. **Contract side**: `toStroops(decimalString)` and `fromStroops(stroops)` from `stellarAmount.js`.
2. **Backend side**: `toMoney(decimalString)` and `classifyFeePayment` from `money.js`.

A mismatch between the two sides fails CI with a diff of the operation traces showing which corpus entry diverged, what each side produced, and by how many stroops.

---

## Compatibility artifact

`tests/fixtures/decimal-precision-corpus.json` is a versioned compatibility artifact. Any change to it requires a PR that:

1. Explains which precision rule changed.
2. Shows that both the contract simulation and backend math pass the new corpus entries.
3. Updates this document if the precision rules themselves change.

---

## Running the corpus locally

```bash
# Full precision parity suite
npx jest tests/issue-306-asset-type-decimal-precision.test.js tests/contractVersionAdapter.test.js

# Stroop utility tests only
npx jest tests/stellarAmountStroops.test.js
```
