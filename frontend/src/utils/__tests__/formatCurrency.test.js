'use strict';

/**
 * Tests for frontend/src/utils/formatCurrency.js — the single display
 * formatting module (issue #864).
 *
 * Coverage focuses on the precision contract:
 *   - asset amounts use the asset's metadata decimals (XLM/USDC → 7 dp)
 *   - converted fiat amounts use the target currency's minor-unit rule
 *     (JPY → 0 dp, KWD → 3 dp, USD → 2 dp)
 *   - native and converted amounts render adjacently with explicit labels
 *   - rounding happens only at the display boundary
 */

import {
  formatCurrency,
  formatCryptoAmount,
  formatAssetAmount,
  formatFiatAmount,
  formatAmountWithFiatEquivalent,
  assetDecimalsFor,
  fiatDecimalsFor,
  roundForDisplay,
  ASSET_METADATA,
  FIAT_DECIMALS,
} from "../formatCurrency";

describe("formatCurrency", () => {
  it("returns amount as string when localCurrency is null/undefined/empty", () => {
    expect(formatCurrency(100, null)).toBe("100");
    expect(formatCurrency(100, undefined)).toBe("100");
    expect(formatCurrency(100, "")).toBe("100");
  });

  it("returns 'amount INVALID' without throwing for invalid currency code", () => {
    expect(formatCurrency(100, "INVALID")).toBe("100 INVALID");
  });

  it("formats a valid USD amount as a localized currency string", () => {
    const result = formatCurrency(1234.56, "USD");
    expect(result).toContain("1");
    expect(typeof result).toBe("string");
  });

  it("handles zero amount without a currency", () => {
    expect(formatCurrency(0, null)).toBe("0");
  });
});

describe("asset precision is derived from asset metadata", () => {
  it("exposes 7-decimal metadata for the whitelisted Stellar assets", () => {
    expect(assetDecimalsFor("XLM")).toBe(7);
    expect(assetDecimalsFor("USDC")).toBe(7);
    expect(ASSET_METADATA.XLM.decimals).toBe(7);
    expect(ASSET_METADATA.USDC.decimals).toBe(7);
  });

  it("falls back to the Stellar network precision for unknown assets", () => {
    expect(assetDecimalsFor("ARST")).toBe(7);
    expect(assetDecimalsFor(undefined)).toBe(7);
  });

  it("renders a full 7-decimal XLM amount without truncating precision", () => {
    expect(formatAssetAmount(0.0000001, "XLM")).toContain("0.0000001");
    expect(formatAssetAmount(0.0000001, "XLM")).toContain("XLM");
  });

  it("renders a USDC amount with the asset label and up to 7 decimals", () => {
    const out = formatAssetAmount(12.3456789, "USDC");
    expect(out).toContain("12.3456789");
    expect(out).toContain("USDC");
  });

  it("keeps formatCryptoAmount as an alias of formatAssetAmount", () => {
    expect(formatCryptoAmount(12.3456789, "USDC")).toBe(formatAssetAmount(12.3456789, "USDC"));
  });

  it("matches the asset-specific display snapshot", () => {
    expect({
      xlm: formatAssetAmount(100.1234567, "XLM"),
      usdc: formatAssetAmount(0.0000001, "USDC"),
      unknown: formatAssetAmount(3.0000009, "ARST"),
    }).toMatchSnapshot();
  });
});

describe("fiat precision is derived from currency metadata", () => {
  it("applies ISO 4217 minor-unit rules", () => {
    expect(fiatDecimalsFor("USD")).toBe(2);
    expect(fiatDecimalsFor("JPY")).toBe(0);
    expect(fiatDecimalsFor("KWD")).toBe(3);
    expect(FIAT_DECIMALS.JPY).toBe(0);
    expect(FIAT_DECIMALS.KWD).toBe(3);
  });

  it("rounds JPY equivalents to whole units (never ¥1.23)", () => {
    const out = formatFiatAmount(367.89, "JPY");
    expect(out).toContain("368");
    expect(out).not.toContain("367.89");
    expect(out).toContain("JPY");
  });

  it("keeps three decimals for KWD equivalents", () => {
    const out = formatFiatAmount(0.073456, "KWD");
    expect(out).toContain("0.073");
    expect(out).not.toContain("0.0734");
  });

  it("rounds USD equivalents to 2 decimals at display time only", () => {
    const out = formatFiatAmount(12.3456, "USD");
    expect(out).toContain("12.35");
    expect(out).toContain("USD");
  });

  it("matches the fiat-specific display snapshot", () => {
    expect({
      usd: formatFiatAmount(12.3456, "USD"),
      jpy: formatFiatAmount(367.89, "JPY"),
      kwd: formatFiatAmount(0.073456, "KWD"),
    }).toMatchSnapshot();
  });
});

describe("adjacent native/converted display", () => {
  it("returns a labelled native amount and converted equivalent together", () => {
    const pair = formatAmountWithFiatEquivalent({
      amount: 100.1234567,
      assetCode: "XLM",
      fiatAmount: 12.3456,
      fiatCurrency: "USD",
    });
    expect(pair.native).toContain("100.1234567");
    expect(pair.native).toContain("XLM");
    expect(pair.converted).toContain("12.35");
    expect(pair.converted).toContain("USD");
  });

  it("returns null converted value when no fiat amount is available", () => {
    const pair = formatAmountWithFiatEquivalent({ amount: 5, assetCode: "XLM" });
    expect(pair.native).toContain("XLM");
    expect(pair.converted).toBeNull();
  });
});

describe("rounding boundary", () => {
  it("roundForDisplay never returns a value used for arithmetic", () => {
    expect(roundForDisplay(12.3456, 2)).toBe(12.35);
    expect(roundForDisplay(0.0000001, 7)).toBe(0.0000001);
    expect(roundForDisplay(Number.NaN, 2)).toBe(0);
  });
});
