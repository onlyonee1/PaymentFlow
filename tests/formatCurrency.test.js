'use strict';

const { formatCurrency } = require('../frontend/src/utils/formatCurrency');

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

  test('formats grouping and places the symbol and currency code for US English', () => {
    expect(formatCurrency(1234.56, 'USD', 'en-US')).toBe('$1,234.56\u00a0USD');
  });

  test('uses the selected locale grouping and decimal separators', () => {
    const result = formatCurrency(1234.56, 'EUR', 'de-DE');
    expect(result).toContain('1.234,56');
    expect(result).toContain('€');
    expect(result).toContain('EUR');
  });

  test('uses accounting notation for negative amounts and keeps the code', () => {
    const result = formatCurrency(-1234.56, 'USD', 'en-US');
    expect(result).toContain('($1,234.56)');
    expect(result).toContain('USD');
  });

  test('falls back from an invalid locale without dropping the currency code', () => {
    const result = formatCurrency(1234.56, 'USD', 'invalid_locale');
    expect(result).toContain('USD');
    expect(result).toContain('1');
  });

  test('handles zero amount', () => {
    expect(formatCurrency(0, null)).toBe('0');
  });
});
