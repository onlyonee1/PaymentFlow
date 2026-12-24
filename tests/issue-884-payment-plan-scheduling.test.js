'use strict';

jest.mock('../backend/src/utils/logger', () => ({
  child: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const {
  resolveInstalmentDueDates,
} = require('../backend/src/controllers/paymentPlanController');

function scheduledDates(anchor, frequency = 'monthly', count = 4) {
  const installments = Array.from({ length: count }, (_, index) => ({
    amount: 100,
    sequence: index,
  }));
  return resolveInstalmentDueDates(installments, anchor, undefined, frequency);
}

describe('Issue #884 — payment plan calendar scheduling', () => {
  test.each([
    ['2024-01-31', ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30']],
    ['2024-01-30', ['2024-01-30', '2024-02-29', '2024-03-30', '2024-04-30']],
    ['2024-01-29', ['2024-01-29', '2024-02-29', '2024-03-29', '2024-04-29']],
    ['2024-01-28', ['2024-01-28', '2024-02-28', '2024-03-28', '2024-04-28']],
  ])('clamps anchor %s to shorter months', (anchor, expected) => {
    const dates = scheduledDates(anchor).map((item) => item.dueDate.toISOString().slice(0, 10));

    expect(dates).toEqual(expected);
  });

  test('continues across a year boundary', () => {
    const dates = scheduledDates('2024-12-31', 'monthly', 4)
      .map((item) => item.dueDate.toISOString().slice(0, 10));

    expect(dates).toEqual([
      '2024-12-31',
      '2025-01-31',
      '2025-02-28',
      '2025-03-31',
    ]);
  });

  test('records the original anchor on each generated installment', () => {
    const rows = scheduledDates('2024-01-31');

    expect(rows.every((item) => item.anchorDate.toISOString() === '2024-01-31T00:00:00.000Z'))
      .toBe(true);
  });

  test('keeps explicit due dates unchanged', () => {
    const rows = resolveInstalmentDueDates([
      { amount: 100, dueDate: '2025-02-28T00:00:00.000Z' },
    ], '2024-01-31', undefined, 'monthly');

    expect(rows[0].dueDate.toISOString()).toBe('2025-02-28T00:00:00.000Z');
    expect(rows[0].anchorDate).toBeUndefined();
  });
});
