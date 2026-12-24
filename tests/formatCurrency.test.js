'use strict';

/**
 * Tests for frontend/src/utils/formatCurrency.js — the single display
 * formatting module (issue #864).
 *
 * The root Jest config transforms the frontend ES module through babel-jest,
 * so these tests exercise the canonical implementation directly (the previous
 * inline copy drifted from the module under test).
 */

const {
  formatCurrency,
  formatCryptoAmount,
  formatAssetAmount,
  formatFiatAmount,
  formatAmountWithFiatEquivalent,
  assetDecimalsFor,
  fiatDecimalsFor,
  roundForDisplay,
} = require('../frontend/src/utils/formatCurrency');

describe('formatCurrency', () => {
  test('returns amount as string when localCurrency is null', () => {
    expect(formatCurrency(100, null)).toBe('100');
  });

  test('returns amount as string when localCurrency is undefined', () => {
    expect(formatCurrency(100, undefined)).toBe('100');
  });

  test('returns amount as string when localCurrency is empty string', () => {
    expect(formatCurrency(100, '')).toBe('100');
  });

  test('returns "amount INVALID" without throwing for invalid currency code', () => {
    expect(formatCurrency(100, 'INVALID')).toBe('100 INVALID');
  });

  test('returns formatted USD amount', () => {
    const result = formatCurrency(100, 'USD');
    expect(result).toContain('100');
    expect(typeof result).toBe('string');
  });

  test('handles zero amount', () => {
    expect(formatCurrency(0, null)).toBe('0');
  });

  test('handles decimal amounts with valid currency', () => {
    const result = formatCurrency(1234.56, 'USD');
    expect(result).toContain('1');
    expect(typeof result).toBe('string');
  });
});

describe('formatCurrency — asset-specific precision (issue #864)', () => {
  test('derives asset decimals from asset metadata', () => {
    expect(assetDecimalsFor('XLM')).toBe(7);
    expect(assetDecimalsFor('USDC')).toBe(7);
    expect(assetDecimalsFor('UNKNOWN-ASSET')).toBe(7);
  });

  test('renders XLM amounts with full 7-decimal precision and an asset label', () => {
    expect(formatAssetAmount(0.0000001, 'XLM')).toContain('0.0000001');
    expect(formatAssetAmount(0.0000001, 'XLM')).toContain('XLM');
  });

  test('renders USDC amounts with the asset label', () => {
    const out = formatAssetAmount(12.3456789, 'USDC');
    expect(out).toContain('12.3456789');
    expect(out).toContain('USDC');
  });

  test('formatCryptoAmount stays an alias of formatAssetAmount', () => {
    expect(formatCryptoAmount(12.3456789, 'USDC')).toBe(formatAssetAmount(12.3456789, 'USDC'));
  });

  test('derives fiat decimals from ISO 4217 metadata', () => {
    expect(fiatDecimalsFor('USD')).toBe(2);
    expect(fiatDecimalsFor('JPY')).toBe(0);
    expect(fiatDecimalsFor('KWD')).toBe(3);
  });

  test('formats converted JPY amounts with zero decimals', () => {
    const out = formatFiatAmount(367.89, 'JPY');
    expect(out).toContain('368');
    expect(out).not.toContain('367.89');
    expect(out).toContain('JPY');
  });

  test('formats converted KWD amounts with three decimals', () => {
    const out = formatFiatAmount(0.073456, 'KWD');
    expect(out).toContain('0.073');
    expect(out).not.toContain('0.0734');
  });

  test('rounds converted USD amounts to 2 decimals at display time', () => {
    const out = formatFiatAmount(12.3456, 'USD');
    expect(out).toContain('12.35');
    expect(out).toContain('USD');
  });

  test('renders native and converted amounts adjacently with explicit labels', () => {
    const pair = formatAmountWithFiatEquivalent({
      amount: 100.1234567,
      assetCode: 'XLM',
      fiatAmount: 12.3456,
      fiatCurrency: 'USD',
    });
    expect(pair.native).toContain('100.1234567');
    expect(pair.native).toContain('XLM');
    expect(pair.converted).toContain('12.35');
    expect(pair.converted).toContain('USD');
  });

  test('omits the converted line when no fiat amount is available', () => {
    const pair = formatAmountWithFiatEquivalent({ amount: 5, assetCode: 'XLM' });
    expect(pair.native).toContain('XLM');
    expect(pair.converted).toBeNull();
  });

  test('roundForDisplay is display-only and safe for edge values', () => {
    expect(roundForDisplay(12.3456, 2)).toBe(12.35);
    expect(roundForDisplay(0.0000001, 7)).toBe(0.0000001);
    expect(roundForDisplay(Number.NaN, 2)).toBe(0);
  });
});
