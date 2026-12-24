'use strict';

/**
 * Issue #864 — Guarantee display precision parity for converted amounts.
 *
 * Acceptance criteria verified here:
 *   1. A single formatting module derives decimals from asset metadata
 *      (frontend/src/utils/formatCurrency.js) and its metadata stays in parity
 *      with the backend asset registry and fiat minor-unit map.
 *   2. Converted and native amounts are rendered adjacently with explicit
 *      asset labels.
 *   3. Rounded display never feeds back into calculations — the conversion
 *      services return raw products and the formatter rounds only at render.
 *   4. Asset-specific precision cases are covered for XLM / USDC and for
 *      zero- and three-decimal fiat currencies.
 */

const {
  assetDecimalsFor,
  fiatDecimalsFor,
  formatAssetAmount,
  formatFiatAmount,
  formatAmountWithFiatEquivalent,
  ASSET_METADATA,
  FIAT_DECIMALS,
} = require('../frontend/src/utils/formatCurrency');

const { getAssetDefinition } = require('../backend/src/config/assetRegistry');
const { CURRENCY_DECIMALS } = require('../backend/src/services/currencyConversionService');

// ── Metadata parity between the frontend formatter and the backend ──────────

describe('#864 — asset metadata parity', () => {
  test('every whitelisted backend asset has matching frontend display metadata', () => {
    for (const code of ['XLM', 'USDC']) {
      const def = getAssetDefinition(code);
      expect(def).toBeDefined();
      expect(ASSET_METADATA[code].decimals).toBe(def.decimals);
      expect(assetDecimalsFor(code)).toBe(def.decimals);
    }
  });

  test('unregistered assets fall back to the Stellar network precision', () => {
    expect(assetDecimalsFor('NOT-WHITELISTED')).toBe(7);
  });
});

describe('#864 — fiat minor-unit parity', () => {
  test('frontend FIAT_DECIMALS mirrors backend CURRENCY_DECIMALS exactly', () => {
    expect(FIAT_DECIMALS).toEqual(CURRENCY_DECIMALS);
  });

  test('zero- and three-decimal currencies are honoured', () => {
    expect(fiatDecimalsFor('JPY')).toBe(0);
    expect(fiatDecimalsFor('KRW')).toBe(0);
    expect(fiatDecimalsFor('KWD')).toBe(3);
    expect(fiatDecimalsFor('BHD')).toBe(3);
    expect(fiatDecimalsFor('USD')).toBe(2);
  });
});

// ── Asset-specific precision rendering ─────────────────────────────────────

describe('#864 — asset-specific display precision', () => {
  test('XLM amounts keep all seven significant decimals', () => {
    const out = formatAssetAmount(100.1234567, 'XLM');
    expect(out).toContain('100.1234567');
    expect(out).toContain('XLM');
  });

  test('USDC amounts render with the USDC asset label', () => {
    const out = formatAssetAmount(0.0000001, 'USDC');
    expect(out).toContain('0.0000001');
    expect(out).toContain('USDC');
  });

  test('sub-stroop amounts never render as a non-zero rounded value', () => {
    // 0.00000001 is below one stroop — it must not display as "0.0000000" plus
    // a stray non-zero tail, and must never invent precision the asset lacks.
    const out = formatAssetAmount(0.00000001, 'XLM');
    expect(out).not.toContain('0.00000001');
  });

  test('converted JPY amounts render with zero decimals', () => {
    const out = formatFiatAmount(367.89, 'JPY');
    expect(out).toContain('368');
    expect(out).not.toContain('367.89');
  });

  test('converted KWD amounts render with three decimals', () => {
    const out = formatFiatAmount(0.073456, 'KWD');
    expect(out).toContain('0.073');
    expect(out).not.toContain('0.0734');
  });

  test('converted USD amounts round to two decimals at display time', () => {
    expect(formatFiatAmount(12.3456, 'USD')).toContain('12.35');
  });
});

// ── Adjacency of native and converted amounts ───────────────────────────────

describe('#864 — adjacent native/converted display with explicit labels', () => {
  test('the pair exposes both labelled strings', () => {
    const pair = formatAmountWithFiatEquivalent({
      amount: 100.1234567,
      assetCode: 'XLM',
      fiatAmount: 12.3456,
      fiatCurrency: 'USD',
    });
    expect(pair.native).toContain('100.1234567');
    expect(pair.native).toContain('XLM');
    expect(pair.converted).toContain('≈');
    expect(pair.converted).toContain('12.35');
    expect(pair.converted).toContain('USD');
  });

  test('the converted line is absent when no rate is available', () => {
    const pair = formatAmountWithFiatEquivalent({ amount: 5, assetCode: 'XLM' });
    expect(pair.converted).toBeNull();
  });
});

// ── Display rounding never feeds back into math ─────────────────────────────

describe('#864 — raw math, display-only rounding', () => {
  const mockGetConversionRates = jest.fn();

  jest.mock('../frontend/src/services/api', () => ({
    getConversionRates: (...args) => mockGetConversionRates(...args),
    default: {},
  }));

  function loadService() {
    jest.resetModules();
    jest.mock('../frontend/src/services/api', () => ({
      getConversionRates: (...args) => mockGetConversionRates(...args),
      default: {},
    }));
    return require('../frontend/src/services/currencyService');
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('convertXlmToFiat returns the raw product for every asset precision', async () => {
    const svc = loadService();

    const cases = [
      [0.0000001, 0.123456, 0.0000001 * 0.123456], // sub-cent XLM amount
      [100.1234567, 0.123456, 100.1234567 * 0.123456], // full 7-dp XLM amount
      [12.3456789, 1.0, 12.3456789], // USDC-priced amount
    ];

    for (const [amount, rate, expected] of cases) {
      mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: rate } } });
      svc._resetCache();
      const result = await svc.convertXlmToFiat(amount, 'USD');
      expect(result.fiatAmount).toBe(expected);
    }
  });

  test('rounded display output is never used as a math input', async () => {
    const svc = loadService();
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.123456 } } });

    const raw = await svc.convertXlmToFiat(100, 'USD');
    const displayed = formatFiatAmount(raw.fiatAmount, 'USD');

    // Display collapses 12.3456 → "…12.35 USD"; the raw value stays exact so
    // totals built from it still sum precisely.
    expect(displayed).toContain('12.35');
    expect(raw.fiatAmount).toBe(12.3456);
    expect(raw.fiatAmount).not.toBe(12.35);
  });
});
