# Amount Precision and Rounding Reference

> **Status: authoritative.** This is the single statement of how PaymentFlow
> stores, serialises, rounds and displays monetary amounts across contract
> storage, backend services, API payloads and the UI. Other documents link here
> instead of restating these rules:
> [`multi-currency-support.md`](./multi-currency-support.md),
> [`contract-asset-validation.md`](./contract-asset-validation.md),
> [`contract-events.md`](./contract-events.md),
> [`on-chain-payment-settlement.md`](./on-chain-payment-settlement.md),
> [`architecture.md`](./architecture.md),
> [`architecture/stellar-integration.md`](./architecture/stellar-integration.md),
> and [`runbooks/asset-whitelist-upgrade.md`](./runbooks/asset-whitelist-upgrade.md).
> If a rule changes, change it here and in the enforcement map (§8) in the same
> commit — the tests listed there fail the build when the layers drift.

---

## 1. Units and layers

| Layer | Representation | Canonical implementation | Notes |
|---|---|---|---|
| Soroban contract storage | `i128` integer stroops | contract event schema (`amountStroops` fields) | 7 decimal places; all on-chain money math is integer stroops |
| Backend monetary decisions | `BigInt` stroops | `backend/src/utils/stellarAmount.js` | Exact conversion and comparison; never `parseFloat`/`toFixed` comparisons |
| Frontend amount validation | `BigInt` stroops | `frontend/src/utils/stellarAmount.js` | Behavioural mirror of the backend utility; parity enforced by `tests/issue-1123-amount-precision-parity.test.js` |
| MongoDB payment record | `amountStroops` (integer string, canonical) plus `amount` / `feeAmount` / `excessAmount` (Number) | `backend/src/models/paymentModel.js` | The pre-save hook derives `amountStroops` from the exact stroop conversion and re-normalises the Number fields; the string field is the lossless one |
| MongoDB fiat snapshot | `fiatAmount`, `fiatRate` (Number) on the payment's conversion snapshot | `backend/src/services/currencyConversionService.js` | Rounded display values only — never used for on-chain math |
| API payloads | Plain decimal strings (asset amounts) and integer strings (`amountStroops`) | `backend/src/utils/decimalPrecision.js` | Canonical form defined in §3 |
| Horizon ingestion | 7-decimal strings (e.g. `"100.0000000"`) | `stellarAmount.js` `toStroops` / `fromStroops` | Converted to integer stroops on ingest; never parsed as a float first |
| UI display | Asset amounts up to 7 dp, fiat amounts at the currency's ISO 4217 dp | `frontend/src/utils/stellarAmount.js`, `frontend/src/utils/formatCurrency.js` | Rules in §4 |

## 2. Storage units and precision per asset type

One unit of XLM or USDC is 10,000,000 stroops — hence the 7 decimal places.

| Asset type | Storage unit | Decimal places | Smallest non-zero amount | Largest exact amount |
|---|---|---|---|---|
| XLM (`native`) | stroops (`i128` on-chain, `BigInt` off-chain) | 7 | `0.0000001` (1 stroop) | int64 ceiling `9223372036854775807` stroops = `922337203685.4775807` XLM; contracts may hold up to the int128 ceiling |
| USDC (`credit_alphanum4`, pinned issuer) | stroops | 7 | `0.0000001` (1 stroop) | same ceilings as XLM |
| Fiat snapshots (USD, NGN, GHS, JPY, KWD, …) | major-unit Number rounded to the currency's dp | 0, 2 or 3 per ISO 4217 | the currency's minor unit (e.g. `0.01` USD, `1` JPY, `0.001` KWD) | not used for on-chain math |

Fiat decimal places come from `CURRENCY_DECIMALS` in
`backend/src/services/currencyConversionService.js`: zero-decimal currencies
(JPY, KRW, BIF, …) use 0 dp, three-decimal currencies (KWD, BHD, JOD, …) use
3 dp, and everything else defaults to 2 dp. The asset-side precision for XLM and
USDC comes from `CURRENCY_RULES` in `backend/src/utils/decimalPrecision.js`
(both 7 dp) and from the asset registry in
`backend/src/config/assetRegistry.js`.

## 3. API serialization

- **Accepted inputs.** Amounts arrive as numeric strings (`"250.50"`) or
  integers in minor units. JS `Number` inputs are accepted for backward
  compatibility and are immediately converted to their decimal-string form
  before any arithmetic, so IEEE-754 artefacts cannot travel further into the
  system.
- **Canonical form.** Asset amounts are serialised as plain decimal strings —
  no scientific notation, no trailing zeros beyond the asset's precision, never
  a bare `-0` (`toDecimalString` in `decimalPrecision.js`). `"250.5"`,
  `"250.50"` and `"250.5000000"` all normalise to the same canonical value.
- **Stroops cross the wire as integer strings.** Every `amountStroops` field
  (API payloads and contract events) is an integer string such as
  `"2505000000"` — never a JSON number, which cannot represent
  `922337203685.4775807` exactly.
- **Asset amounts in JSON.** Convenience fields (`amount`, `feeAmount`,
  `excessAmount`) are emitted as Numbers derived from the canonical stroop
  count. Clients that need exactness must read `amountStroops`.
- **Horizon amounts.** Ingested as their 7-decimal strings and converted with
  `toStroops`; the same value leaves the system through `fromStroops` as the
  canonical 7-decimal string.
- **Unknown asset codes.** Rejected by the asset whitelist
  (`UNSUPPORTED_ASSET` / `ASSET_NOT_WHITELISTED`) before precision rules apply;
  the API-boundary decimal validator otherwise falls back to its 2-dp default
  rule when no asset rule matches.

## 4. Display rounding

- **Asset amounts (XLM, USDC).** Rendered from the canonical stroop count with
  up to 7 decimal places, trailing zeros trimmed (`250.5000000` displays as
  `250.5`). `MAX_DISPLAY_DECIMALS` (default 7) caps the digits shown; it never
  changes the stored value.
- **Fiat equivalents.** Computed with `decimal.js` and rounded
  **ROUND_HALF_UP** to the currency's ISO 4217 decimal places
  (`_decimalMultiply` in `currencyConversionService.js`). Example: `10` XLM at
  rate `0.24` → `2.40` USD; the same product for JPY rounds to 0 dp and for
  KWD to 3 dp.
- **Never display a computed float sum.** Totals are accumulated in stroop
  space and formatted once at render time; summing formatted strings or
  float-summed Numbers reintroduces the drift the stroop layer exists to
  prevent.

## 5. Rounding boundaries and rejection codes

Amounts more precise than the asset allows are stopped at the earliest layer
that can see them:

| Layer | Check | Result |
|---|---|---|
| Frontend form | `validateStellarAmount` — plain-decimal format, >7 dp, sub-stroop dust, min/max | Rejects before submit with `INVALID_FORMAT`, `TOO_PRECISE`, `BELOW_MIN_STROOP` — the UI refuses to send a value the backend would round |
| API boundary | `validateDecimalAmount` (`decimalPrecision.js`) — decimal places vs the asset rule | Rejects with `AMOUNT_TOO_PRECISE`; canonical string returned on success |
| Contract / submission gate | `contractAssetValidation.js` | Rejects with `DECIMAL_PRECISION_EXCEEDED`, `AMOUNT_ZERO`, `AMOUNT_UNDERFLOW` (non-zero below 1 stroop), `AMOUNT_OVERFLOW` (above the int64 stroop bound), `AMOUNT_NEGATIVE` |
| Backend conversion | `stellarAmount.toStroops` rounds half-up beyond 7 fractional digits | Documented last-resort behaviour — the layers above exist so no over-precise value reaches storage |

## 6. End-to-end amount walkthrough

One payment of `250.5` XLM, from contract storage to UI display:

| Stage | Value |
|---|---|
| 1. UI input | `250.5` typed in the payment form |
| 2. Frontend validation | `validateStellarAmount` accepts; `stroops` = `2505000000n`; normalized canonical string `250.5000000` |
| 3. API request | `amount: "250.5"` (numeric string), `Idempotency-Key` set |
| 4. API boundary | `validateDecimalAmount("250.5", { currency: 'XLM' })` → canonical `"250.5"` |
| 5. Backend conversion | `toStroops("250.5")` → `2505000000n` stroops |
| 6. Contract escrow | `i128` amount `2505000000` stroops |
| 7. Contract event | `amountStroops: "2505000000"` (integer string) |
| 8. Backend payment record | `amountStroops: "2505000000"`, `amount: 250.5` (Number derived from the stroop count) |
| 9. API response | `amount: 250.5` plus `amountStroops: "2505000000"` |
| 10. UI display | `250.5` XLM |

Fiat snapshot for the same payment (rate locked at intent creation):
`10` XLM at rate `0.24` → `fiatAmount` `2.4` USD (2 dp, ROUND_HALF_UP); the
same computation for JPY renders with 0 dp and for KWD with 3 dp.

## 7. Edge cases

- **Maximum stroops.** The int64 ceiling is `9223372036854775807` stroops =
  `922337203685.4775807` units, which is **not** exactly representable as a JS
  Number. Anything at that scale must be read from `amountStroops` (or
  `fromStroops`), never from the Number convenience fields.
  `tests/stellarAmountStroops.test.js` asserts the round-trip at exactly this
  boundary.
- **Sub-stroop dust.** Inputs beyond 7 dp round half-up at the conversion
  layer: `0.00000004` → `0` stroops (rejected as dust), `0.00000005` → `1`
  stroop (exact half rounds up). The frontend rejects both outright instead of
  rounding what the user typed.
- **Float traps.** `0.1 + 0.2` is `0.30000000000000004` as a float but exactly
  `0.3` in stroop space; equality and ordering of amounts always go through
  `compareAmounts` / `amountsEqual`, never `===` on Numbers.
- **Remainders on fee comparison.** Underpayment and overpayment are decided in
  stroop space (`feeValidationStatus` `underpaid` / `overpaid` / `partial`,
  `excessAmount`), so a payment that exactly equals its fee is never judged
  short or over by an epsilon.
- **Fiat conversion remainders.** Rounding a fiat product to the currency's dp
  can leave a sub-minor-unit remainder; the stored `fiatAmount` is the rounded
  display value only. It is never fed back into asset-side arithmetic.
- **Trailing zeros are not precision.** `1.50000000` is 1 significant decimal,
  not 8 — padding zeros neither makes an amount over-precise nor changes its
  canonical value.

## 8. Enforcement map

| Rule | Enforced by |
|---|---|
| Exact stroop conversion, half-up rounding, int64 round-trip | `tests/stellarAmountStroops.test.js` |
| Frontend/backend behavioural parity of the stroop utility | `tests/issue-1123-amount-precision-parity.test.js` |
| API-boundary decimal validation, canonical strings, stroop helpers | `tests/decimalPrecisionAPI.test.js` |
| Asset whitelist, per-asset decimals, precision rejection codes | `tests/issue-306-asset-type-decimal-precision.test.js`, `tests/contractAssetValidation.test.js` |
| Contract event `amountStroops` integer-string shape | `tests/contractEventSchema.test.js` |
| This document stays the single restatement of the rules | `tests/issue-951-amount-precision-doc.test.js` (asserts the authoritative sections exist and that the related docs link here instead of restating them) |
