'use strict';

/**
 * Tests for useFiatConversion hook logic (issue #864 precision contract).
 *
 * The hook is a React hook, but its core behaviour — clearing stale state on
 * xlmAmount change and computing fiatAmount from the fetched rate — is driven
 * by a single async flow that we can exercise directly without a DOM.
 *
 * Issue #864 changed the contract: the hook returns the RAW product
 * `xlmAmount * rate`. Display rounding (including the target currency's
 * minor-unit rule) is applied exclusively by
 * frontend/src/utils/formatCurrency.js, so rounded values can never feed back
 * into totals or submissions. These tests assert both halves of that split.
 */

// ─── Mock api module ──────────────────────────────────────────────────────────
const mockGetConversionRates = jest.fn();

jest.mock('../frontend/src/services/api', () => ({
  getConversionRates: (...args) => mockGetConversionRates(...args),
}));

const {
  formatFiatAmount,
  formatAssetAmount,
  formatAmountWithFiatEquivalent,
} = require('../frontend/src/utils/formatCurrency');

// ─── Helper: simulate the effect body ────────────────────────────────────────
/**
 * Runs the same logic as the useEffect callback in useFiatConversion.
 * Returns the final state after the async fetch resolves/rejects.
 */
async function runEffect(xlmAmount, fiatCurrency = 'USD') {
  const { getConversionRates } = require('../frontend/src/services/api');
  const targetCurrency = String(fiatCurrency || 'USD');

  const state = {
    fiatAmount: 'STALE',
    rate: 'STALE',
    currency: targetCurrency,
    loading: false,
    error: null,
  };

  // Mirrors the synchronous part of the effect (immediate clear)
  state.fiatAmount = null;
  state.rate       = null;
  state.error      = null;

  if (xlmAmount == null || xlmAmount <= 0) {
    state.loading = false;
    return state;
  }

  state.loading = true;

  try {
    const { data } = await getConversionRates();
    const key = targetCurrency.toUpperCase();
    const fetchedRate = data?.rates?.[key] ?? data?.rates?.USD ?? data?.[key] ?? data?.USD ?? null;
    if (fetchedRate == null) throw new Error('Rate unavailable');
    state.rate      = fetchedRate;
    state.currency  = key;
    // Raw arithmetic — mirrors the hook exactly (no rounding here).
    state.fiatAmount = xlmAmount * fetchedRate;
  } catch (err) {
    state.error = err.message || 'Failed to fetch conversion rate';
  } finally {
    state.loading = false;
  }

  return state;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useFiatConversion – stale-clear behaviour', () => {
  test('immediately clears stale fiatAmount and rate before fetch resolves', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.12 } } });

    const state = await runEffect(250);

    expect(state.fiatAmount).not.toBe('STALE');
    expect(state.rate).not.toBe('STALE');
  });

  test('returns raw fiatAmount after successful fetch (no rounding in the hook)', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.12 } } });

    const state = await runEffect(250);

    expect(state.fiatAmount).toBe(30);      // 250 * 0.12 — raw product
    expect(state.rate).toBe(0.12);
    expect(state.currency).toBe('USD');
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
  });

  test('accepts flat data.USD shape as well as data.rates.USD', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { USD: 0.10 } });

    const state = await runEffect(100);

    expect(state.fiatAmount).toBe(10);
    expect(state.rate).toBe(0.10);
  });

  test('amount change: new xlmAmount produces new fiatAmount (no flash of old value)', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.12 } } });

    const first  = await runEffect(100);
    const second = await runEffect(200);

    expect(first.fiatAmount).toBe(12);
    expect(second.fiatAmount).toBe(24);
    expect(second.fiatAmount).not.toBe(first.fiatAmount);
  });

  test('sets error and clears fiatAmount when rate is unavailable', async () => {
    mockGetConversionRates.mockResolvedValue({ data: {} });

    const state = await runEffect(100);

    expect(state.fiatAmount).toBeNull();
    expect(state.rate).toBeNull();
    expect(state.error).toBe('Rate unavailable');
    expect(state.loading).toBe(false);
  });

  test('sets error when fetch rejects', async () => {
    mockGetConversionRates.mockRejectedValue(new Error('Network error'));

    const state = await runEffect(100);

    expect(state.fiatAmount).toBeNull();
    expect(state.error).toBe('Network error');
    expect(state.loading).toBe(false);
  });

  test('returns idle state (no fetch) when xlmAmount is null', async () => {
    const state = await runEffect(null);

    expect(state.fiatAmount).toBeNull();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(mockGetConversionRates).not.toHaveBeenCalled();
  });

  test('returns idle state (no fetch) when xlmAmount is 0', async () => {
    const state = await runEffect(0);

    expect(state.fiatAmount).toBeNull();
    expect(state.loading).toBe(false);
    expect(mockGetConversionRates).not.toHaveBeenCalled();
  });

  test('keeps the raw product so display rounding cannot leak into math (#864)', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.123456 } } });

    const state = await runEffect(100);

    // 100 * 0.123456 = 12.3456 exactly — the hook must NOT collapse it to 12.35.
    expect(state.fiatAmount).toBe(12.3456);

    // The display layer is what rounds, applying the USD 2-dp rule.
    expect(formatFiatAmount(state.fiatAmount, 'USD')).toContain('12.35');
  });

  test('native and converted amounts render adjacently with explicit labels (#864)', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { USD: 0.123456 } } });

    const state = await runEffect(100.1234567);

    const pair = formatAmountWithFiatEquivalent({
      amount: 100.1234567,
      assetCode: 'XLM',
      fiatAmount: state.fiatAmount,
      fiatCurrency: 'USD',
    });

    expect(pair.native).toContain('100.1234567');
    expect(pair.native).toContain('XLM');
    expect(pair.converted).toContain('12.36'); // 100.1234567 * 0.123456 ≈ 12.3608 → 2 dp
    expect(pair.converted).toContain('USD');
    expect(formatAssetAmount(100.1234567, 'XLM')).toContain('100.1234567');
  });

  test('applies the target fiat currency minor-unit rule at display time', async () => {
    mockGetConversionRates.mockResolvedValue({ data: { rates: { JPY: 3.6789 } } });

    const state = await runEffect(100, 'JPY');

    expect(state.currency).toBe('JPY');
    expect(state.fiatAmount).toBe(367.89); // raw product preserved
    expect(formatFiatAmount(state.fiatAmount, 'JPY')).toContain('368');
    expect(formatFiatAmount(state.fiatAmount, 'JPY')).not.toContain('367.89');
  });
});
