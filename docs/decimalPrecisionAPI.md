# Decimal Precision at API and Display Boundaries

Status: current · Applies to: backend amount validation, frontend amount rendering

This document defines how PaymentFlow keeps decimal precision consistent from
the moment an amount enters the system until it is rendered in the dashboard.

## Principles

1. **Metadata is the only source of decimal places.**
   - On-chain asset precision comes from the asset registry
     (`backend/src/config/assetRegistry.js`, mirrored by
     `ASSET_METADATA` in `frontend/src/utils/formatCurrency.js`).
     XLM and USDC both carry 7 significant decimals (Stellar stroop space).
   - Fiat minor units come from ISO 4217 rules exported as
     `CURRENCY_DECIMALS` (`backend/src/services/currencyConversionService.js`)
     and mirrored as `FIAT_DECIMALS` in the frontend formatting module.
     Examples: JPY/KRW → 0 dp, KWD/BHD → 3 dp, everything else → 2 dp.
2. **Arithmetic uses raw values.** Conversions return the raw product
   (`xlmAmount * rate`); totals sum raw components. Rounding is applied at
   one place only — the display formatter.
3. **Rounding never feeds back.** No rendered string is parsed back into a
   calculation, submission payload, or stored amount.

## Backend API boundary

- `validateDecimalAmount` / `decimalAmountJoi`
  (`backend/src/utils/decimalPrecision.js`) reject amounts that exceed the
  asset's precision (`AMOUNT_TOO_PRECISE`) and normalise accepted inputs to a
  canonical decimal string.
- `toStroops` / `fromStroops` convert exactly between decimal amounts and
  integer stroops; the frontend mirror lives in
  `frontend/src/utils/stellarAmount.js` and is kept behaviourally identical by
  `tests/issue-1123-amount-precision-parity.test.js`.
- Fiat conversion multiplies with `decimal.js` and rounds to the target
  currency's minor units only when producing the serialized response field.

## Frontend display boundary (issue #864)

`frontend/src/utils/formatCurrency.js` is the single formatting module:

| Export | Purpose |
| --- | --- |
| `assetDecimalsFor(assetCode)` | Asset decimals from metadata (fallback 7). |
| `fiatDecimalsFor(currencyCode)` | Fiat minor units (fallback 2). |
| `formatAssetAmount(amount, assetCode)` | Native amount with explicit asset label, up to the asset's decimals. |
| `formatFiatAmount(rawFiat, currency)` | Converted amount using the currency's minor-unit rule, with an explicit currency label. |
| `formatAmountWithFiatEquivalent({...})` | Returns `{ native, converted }` so components render the native and converted amounts adjacently, each labelled. |
| `roundForDisplay(value, decimals)` | Display-only rounding helper. |

Components must not call `toFixed(2)` on monetary values. `useFiatConversion`
and `currencyService.convertXlmToFiat` return raw products; components pass
those raw numbers to the formatter.

## Regression coverage

- `tests/issue-864-display-precision-parity.test.js` — frontend/backend
  metadata parity, asset-specific precision cases, adjacency of native and
  converted amounts, and the raw-math/display-rounding split.
- `tests/formatCurrency.test.js` and
  `frontend/src/utils/__tests__/formatCurrency.test.js` — formatter unit and
  snapshot coverage for XLM/USDC and JPY/KWD/USD precision cases.
- `tests/useFiatConversion.test.js`, `tests/currencyService.test.js` — raw
  conversion products and display-time rounding.
- `frontend/src/utils/__tests__/chartTransforms.test.js` — chart/CSV export
  precision derived from asset and fiat metadata.

When a new asset or fiat currency is added, update the backend metadata first,
then mirror it in the frontend formatting module; the parity test above fails
the build if the two drift.
