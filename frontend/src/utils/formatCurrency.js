import i18n from "../i18n";

/**
 * formatCurrency.js — the single display-formatting module for monetary values.
 *
 * Issue #864: converted fiat amounts used to be rendered with a hard-coded
 * `toFixed(2)` in every dashboard component, regardless of the source asset's
 * decimal precision. Totals therefore did not sum exactly (a 7-decimal XLM
 * amount shown as "12.34" next to a converted "0.15" could not be reconciled),
 * and display rounding leaked back into arithmetic in several components.
 *
 * Contract enforced here:
 *
 *   1. Decimal places are DERIVED from asset/currency metadata — never hard
 *      coded at call sites.
 *      - Native asset amounts use the asset's on-chain precision
 *        (`ASSET_METADATA`, mirroring `backend/src/config/assetRegistry.js`).
 *      - Converted fiat amounts use the ISO 4217 minor-unit rule for the
 *        target currency (`FIAT_DECIMALS`, mirroring `CURRENCY_DECIMALS` in
 *        `backend/src/services/currencyConversionService.js`).
 *   2. Native and converted amounts are always rendered adjacently with an
 *      explicit asset/currency label (`formatAmountWithFiatEquivalent`).
 *   3. Rounding happens ONLY at the display boundary. Callers pass raw
 *      numbers produced by unrounded arithmetic (`useFiatConversion`,
 *      `currencyService` keep raw products); nothing rendered here may be fed
 *      back into a calculation.
 *
 * PARITY INVARIANT: `ASSET_METADATA`/`FIAT_DECIMALS` must stay behaviourally
 * identical to their backend counterparts.
 * `tests/issue-864-display-precision-parity.test.js` fails on any drift.
 */

// ── Asset metadata ───────────────────────────────────────────────────────────
// Mirrors backend/src/config/assetRegistry.js (XLM/USDC → 7 significant dp).
// Unknown assets fall back to the Stellar network precision of 7.

export const DEFAULT_ASSET_DECIMALS = 7;

/** @type {Record<string, { code: string, decimals: number, label: string }>} */
export const ASSET_METADATA = {
  XLM: { code: "XLM", decimals: 7, label: "XLM" },
  USDC: { code: "USDC", decimals: 7, label: "USDC" },
};

/**
 * Decimal precision for an asset, derived from asset metadata.
 *
 * @param {string} [assetCode]
 * @returns {number}
 */
export function assetDecimalsFor(assetCode) {
  const code = String(assetCode || "").toUpperCase();
  return ASSET_METADATA[code]?.decimals ?? DEFAULT_ASSET_DECIMALS;
}

// ── Fiat minor-unit metadata ─────────────────────────────────────────────────
// Mirrors CURRENCY_DECIMALS in backend/src/services/currencyConversionService.js
// (ISO 4217 minor units). Currencies absent from the map use 2 dp.

export const DEFAULT_FIAT_DECIMALS = 2;

export const FIAT_DECIMALS = {
  // 0 decimal places
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0,
  MGA: 0, PYG: 0, RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  // 3 decimal places
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
};

/**
 * Decimal precision for a fiat currency, derived from ISO 4217 metadata.
 *
 * @param {string} [currencyCode]
 * @returns {number}
 */
export function fiatDecimalsFor(currencyCode) {
  const code = String(currencyCode || "").toUpperCase();
  return FIAT_DECIMALS[code] ?? DEFAULT_FIAT_DECIMALS;
}

// ── Locale resolution ────────────────────────────────────────────────────────

/**
 * Resolves the currently active locale for Intl formatting.
 *
 * @param {string} [locale]
 * @returns {string|undefined}
 */
function resolveLocale(locale) {
  if (locale) return locale;
  if (typeof i18n !== "undefined" && i18n && i18n.resolvedLanguage) {
    return i18n.resolvedLanguage;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const stored = window.localStorage.getItem("locale");
      if (stored) return stored;
    } catch {}
  }
  return undefined;
}

/**
 * Rounds a raw numeric value to `decimals` places purely for display.
 * Never used for arithmetic — callers keep their raw values.
 *
 * @param {number|string} value
 * @param {number} decimals
 * @returns {number}
 */
export function roundForDisplay(value, decimals) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const dp = Math.max(0, Math.min(20, Number(decimals) || 0));
  return Number(num.toFixed(dp));
}

/**
 * Formats a numeric amount as a localized currency string.
 *
 * @param {number} amount - RAW (unrounded) amount; rounding happens here only.
 * @param {string|null|undefined} localCurrency - ISO 4217 currency code (e.g. "USD")
 * @param {string} [locale] - Optional locale override
 * @returns {string}
 */
export function formatCurrency(amount, localCurrency, locale) {
  if (!localCurrency) return `${amount}`;
  const effectiveLocale = resolveLocale(locale);
  const dp = fiatDecimalsFor(localCurrency);
  try {
    return new Intl.NumberFormat(effectiveLocale, {
      style: "currency",
      currency: localCurrency,
      minimumFractionDigits: dp,
      maximumFractionDigits: dp,
    }).format(amount);
  } catch {
    return `${roundForDisplay(amount, dp)} ${localCurrency}`;
  }
}

/**
 * Formats a cryptocurrency or token amount (e.g. XLM or USDC) with locale-aware
 * grouping and decimal delimiters, using the asset's own decimal precision.
 *
 * Kept as the backwards-compatible alias of `formatAssetAmount`.
 *
 * @param {number|string} amount
 * @param {string} [assetCode="XLM"]
 * @param {string} [locale]
 * @returns {string}
 */
export function formatCryptoAmount(amount, assetCode = "XLM", locale) {
  return formatAssetAmount(amount, assetCode, locale);
}

/**
 * Formats a native on-chain amount with the asset's metadata precision and an
 * explicit asset label, e.g. "100.1234567 XLM".
 *
 * @param {number|string} amount - RAW amount; rounding happens here only.
 * @param {string} [assetCode="XLM"]
 * @param {string} [locale]
 * @returns {string}
 */
export function formatAssetAmount(amount, assetCode = "XLM", locale) {
  const effectiveLocale = resolveLocale(locale);
  const decimals = assetDecimalsFor(assetCode);
  const code = String(assetCode || "XLM").toUpperCase();
  const num = Number(amount) || 0;
  try {
    const formatted = new Intl.NumberFormat(effectiveLocale, {
      minimumFractionDigits: Math.min(2, decimals),
      maximumFractionDigits: decimals,
    }).format(num);
    return `${formatted} ${code}`;
  } catch {
    return `${num.toFixed(decimals)} ${code}`;
  }
}

/**
 * Formats a converted fiat amount with the target currency's minor-unit rule
 * and an explicit currency label, e.g. "$12.35 USD".
 *
 * @param {number|string} fiatAmount - RAW converted amount.
 * @param {string} [fiatCurrency="USD"]
 * @param {string} [locale]
 * @returns {string}
 */
export function formatFiatAmount(fiatAmount, fiatCurrency = "USD", locale) {
  const currency = String(fiatCurrency || "USD");
  return `${formatCurrency(fiatAmount, currency, locale)} ${currency.toUpperCase()}`;
}

/**
 * Renders the adjacent native/converted pair for a payment amount: the native
 * asset amount and its fiat equivalent, each labelled explicitly.
 *
 * Issue #864 acceptance: converted and native amounts are displayed adjacently
 * with explicit asset labels.
 *
 * @param {object} params
 * @param {number|string} params.amount - RAW native amount.
 * @param {string} [params.assetCode="XLM"]
 * @param {number|null} [params.fiatAmount=null] - RAW converted amount.
 * @param {string} [params.fiatCurrency="USD"]
 * @param {string} [params.locale]
 * @returns {{ native: string, converted: string|null }}
 */
export function formatAmountWithFiatEquivalent({
  amount,
  assetCode = "XLM",
  fiatAmount = null,
  fiatCurrency = "USD",
  locale,
} = {}) {
  const native = formatAssetAmount(amount, assetCode, locale);
  const converted =
    fiatAmount === null || fiatAmount === undefined || fiatAmount === ""
      ? null
      : `≈ ${formatFiatAmount(fiatAmount, fiatCurrency, locale)}`;
  return { native, converted };
}
