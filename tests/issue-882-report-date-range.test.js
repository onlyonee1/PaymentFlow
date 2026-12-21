'use strict';

jest.mock('../backend/src/utils/logger', () => ({
  child: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const {
  localDateStartUtc,
  reportDateRange,
} = require('../backend/src/services/reportService');
const { reportQuerySchema } = require('../backend/src/middleware/schemas/reportSchemas');

describe('Issue #882 — timezone date boundaries', () => {
  test.each([
    ['America/New_York', '2024-03-10', '2024-03-10T05:00:00.000Z'],
    ['America/New_York', '2024-11-03', '2024-11-03T04:00:00.000Z'],
    ['Europe/London', '2024-03-31', '2024-03-31T00:00:00.000Z'],
    ['Europe/London', '2024-10-27', '2024-10-26T23:00:00.000Z'],
    ['Australia/Lord_Howe', '2024-10-06', '2024-10-05T13:30:00.000Z'],
  ])('resolves %s boundary for %s', (timezone, date, expected) => {
    expect(localDateStartUtc(date, timezone).toISOString()).toBe(expected);
  });

  test.each([
    ['America/New_York', '2024-03-10', '2024-03-10T05:00:00.000Z', '2024-03-11T04:00:00.000Z', 23],
    ['America/New_York', '2024-11-03', '2024-11-03T04:00:00.000Z', '2024-11-04T05:00:00.000Z', 25],
  ])('creates one complete, non-overlapping %s bucket', (
    timezone,
    date,
    expectedStart,
    expectedEnd,
    expectedHours,
  ) => {
    const range = reportDateRange(date, date, timezone);

    expect(range.$gte.toISOString()).toBe(expectedStart);
    expect(range.$lt.toISOString()).toBe(expectedEnd);
    expect((range.$lt - range.$gte) / 3600000).toBe(expectedHours);
  });

  test('uses the same UTC instant for a skipped local date', () => {
    const range = reportDateRange('2011-12-30', '2011-12-30', 'Pacific/Apia');

    expect(range.$gte.toISOString()).toBe('2011-12-30T10:00:00.000Z');
    expect(range.$lt.toISOString()).toBe('2011-12-30T10:00:00.000Z');
  });

  test.each([
    [
      { startDate: '2026-02-02', endDate: '2026-02-01' },
      'INVALID_DATE_RANGE',
    ],
    [
      { startDate: '2026-01-01', endDate: '2027-12-31' },
      'RANGE_TOO_LARGE',
    ],
  ])('documents validation code %s', (query, expectedCode) => {
    const { error } = reportQuerySchema.validate(query);

    expect(error.details[0].context.code).toBe(expectedCode);
  });
});
