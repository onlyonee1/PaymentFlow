import i18n from "../i18n";

/**
 * Resolves the currently active locale for Intl formatting.
 *
 * @param {string} [locale]
 * @returns {string|undefined}
 */
function resolveLocale(locale) {
  const candidates = [locale, i18n?.resolvedLanguage];

  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage?.getItem("locale");
      if (stored) candidates.push(stored);
    } catch {}
  }

  if (typeof navigator !== "undefined" && navigator.language) {
    candidates.push(navigator.language);
  }

  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    try {
      return Intl.getCanonicalLocales(candidate.trim())[0];
    } catch {}
  }

  return undefined;
}

/**
 * Formats a numeric amount as a localized currency string.
 *
 * @param {number} amount
 * @param {string|null|undefined} localCurrency - ISO 4217 currency code (e.g. "USD")
 * @param {string} [locale] - Optional locale override
 * @returns {string}
 */
export function formatCurrency(amount, localCurrency, locale) {
  if (localCurrency == null || !String(localCurrency).trim()) return `${amount}`;
  const currencyCode = String(localCurrency).trim().toUpperCase();
  const effectiveLocale = resolveLocale(locale);
  try {
    const formatted = new Intl.NumberFormat(effectiveLocale, {
      style: "currency",
      currency: currencyCode,
      currencyDisplay: "symbol",
      currencySign: "accounting",
    }).format(amount);
    return `${formatted}\u00a0${currencyCode}`;
  } catch {
    try {
      const formatted = new Intl.NumberFormat(effectiveLocale).format(amount);
      return `${formatted} ${currencyCode}`;
    } catch {
      return `${amount} ${currencyCode}`;
    }
  }
}

/**
 * Formats a cryptocurrency or token amount (e.g. XLM or USDC) with locale-aware
 * grouping and decimal delimiters.
 *
 * @param {number|string} amount
 * @param {string} [assetCode="XLM"]
 * @param {string} [locale]
 * @returns {string}
 */
export function formatCryptoAmount(amount, assetCode = "XLM", locale) {
  const effectiveLocale = resolveLocale(locale);
  const num = Number(amount) || 0;
  try {
    const formatted = new Intl.NumberFormat(effectiveLocale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 7,
    }).format(num);
    return `${formatted} ${assetCode}`;
  } catch {
    return `${num} ${assetCode}`;
  }
}
