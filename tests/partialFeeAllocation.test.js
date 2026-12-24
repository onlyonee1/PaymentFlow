'use strict';

const { allocateFees } = require('../backend/src/utils/feeAllocation');
const fees = [
  { category: 'z', amount: 10 },
  { category: 'b', paymentDeadline: '2026-03-01', amount: 3 },
  { category: 'a', paymentDeadline: '2026-03-01', amount: 4 },
  { category: 'c', paymentDeadline: '2026-01-01', amount: 2 },
];
const payments = [
  { amount: '0.0000001' }, { amount: '2.9999999' },
  { amount: 1, category: 'z' }, { amount: 3 },
];

it('reproduces the same fee states under seeded random interleavings and retries', () => {
  let seed = 888;
  function shuffle(input) {
    const copy = [...input];
    for (let i = copy.length - 1; i > 0; i--) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  for (let run = 0; run < 200; run++) {
    const ledger = [];
    let snapshot = shuffle(fees);
    for (const item of shuffle(payments)) {
      ledger.push(item);
      snapshot = allocateFees(snapshot, ledger, 0.5);
    }
    expect(allocateFees(snapshot, ledger, 0.5)).toEqual(snapshot);
    expect(Object.fromEntries(snapshot.map(f => [f.category, [f.totalPaid, f.remainingBalance, f.paid]])))
      .toEqual({ c: [2, 0, true], a: [4, 0, true], b: [0.5, 2.5, false], z: [1, 9, false] });
  }
});

it('caps directed overpayments and allocates the rest to the oldest fee', () => {
  const result = allocateFees(fees, [{ amount: 11, category: 'z' }]);
  expect(result.map(f => f.totalPaid)).toEqual([10, 0, 0, 1]);
});
