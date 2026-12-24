'use strict';

/**
 * Tests for #975 — Dispute evidence submission UX.
 *
 * All tests cover pure logic functions extracted from the dispute evidence
 * checklist feature. No JSX rendering is used here.
 *
 * Functions under test:
 *   getDeadlineInfo    — calculates deadline state from dispute.createdAt
 *   buildEvidenceItems — derives completion state from a dispute object
 *   canSubmitResolution — guards final submission with note + confirmation
 */

// ── Pure functions (mirrors implementations in DisputeEvidenceChecklist.jsx) ──

function getDeadlineInfo(createdAt) {
  const created = new Date(createdAt);
  const deadline = new Date(created.getTime() + 14 * 24 * 60 * 60 * 1000);
  const now = new Date();
  const msRemaining = deadline - now;
  if (msRemaining <= 0) {
    return { expired: true, daysLeft: 0, hoursLeft: 0, urgent: true };
  }
  const daysLeft = Math.floor(msRemaining / (24 * 60 * 60 * 1000));
  const hoursLeft = Math.floor((msRemaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return { expired: false, daysLeft, hoursLeft, urgent: daysLeft < 2 };
}

function buildEvidenceItems(dispute) {
  return [
    {
      id: 'reason',
      label: 'Dispute reason',
      required: true,
      complete: !!(dispute.reason && dispute.reason.trim()),
    },
    {
      id: 'txDetails',
      label: 'Payment transaction details',
      required: true,
      complete: !!(dispute.txHash),
    },
    {
      id: 'supporting',
      label: 'Supporting documentation',
      required: false,
      complete: !!(dispute.evidenceItems && dispute.evidenceItems.length > 0),
    },
  ];
}

function canSubmitResolution(note, confirmed) {
  return !!(note && note.trim().length > 0 && confirmed);
}

// ── Helper: produce a date N days ago ─────────────────────────────────────────

function daysAgo(n) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

// ── getDeadlineInfo ───────────────────────────────────────────────────────────

describe('getDeadlineInfo', () => {
  test('returns expired=true for a dispute created 15 days ago', () => {
    const result = getDeadlineInfo(daysAgo(15));
    expect(result.expired).toBe(true);
    expect(result.daysLeft).toBe(0);
    expect(result.hoursLeft).toBe(0);
    expect(result.urgent).toBe(true);
  });

  test('returns expired=false and correct days for a dispute created yesterday', () => {
    const result = getDeadlineInfo(daysAgo(1));
    expect(result.expired).toBe(false);
    // 14-day window minus 1 day elapsed = 13 days remaining
    expect(result.daysLeft).toBe(13);
    expect(result.urgent).toBe(false);
  });

  test('returns urgent=true when fewer than 2 days remain (13-day-old dispute)', () => {
    // 14 days - 13 days elapsed = 1 day remaining → urgent
    const result = getDeadlineInfo(daysAgo(13));
    expect(result.expired).toBe(false);
    expect(result.urgent).toBe(true);
  });

  test('returns urgent=false when 5 or more days remain (9-day-old dispute)', () => {
    // 14 days - 9 days elapsed = 5 days remaining → not urgent
    const result = getDeadlineInfo(daysAgo(9));
    expect(result.expired).toBe(false);
    expect(result.daysLeft).toBeGreaterThanOrEqual(4); // allow for sub-day precision
    expect(result.urgent).toBe(false);
  });

  test('hoursLeft is between 0 and 23 for a non-expired dispute', () => {
    const result = getDeadlineInfo(daysAgo(5));
    expect(result.expired).toBe(false);
    expect(result.hoursLeft).toBeGreaterThanOrEqual(0);
    expect(result.hoursLeft).toBeLessThan(24);
  });
});

// ── buildEvidenceItems ────────────────────────────────────────────────────────

describe('buildEvidenceItems', () => {
  test('marks reason complete when dispute.reason is a non-empty string', () => {
    const items = buildEvidenceItems({ reason: 'Incorrect amount', txHash: null });
    const reasonItem = items.find(i => i.id === 'reason');
    expect(reasonItem.complete).toBe(true);
  });

  test('marks reason incomplete when dispute.reason is empty', () => {
    const items = buildEvidenceItems({ reason: '', txHash: null });
    const reasonItem = items.find(i => i.id === 'reason');
    expect(reasonItem.complete).toBe(false);
  });

  test('marks reason incomplete when dispute.reason is only whitespace', () => {
    const items = buildEvidenceItems({ reason: '   ', txHash: null });
    const reasonItem = items.find(i => i.id === 'reason');
    expect(reasonItem.complete).toBe(false);
  });

  test('marks reason incomplete when dispute.reason is undefined', () => {
    const items = buildEvidenceItems({ txHash: 'abc123' });
    const reasonItem = items.find(i => i.id === 'reason');
    expect(reasonItem.complete).toBe(false);
  });

  test('marks txDetails complete when dispute.txHash is present', () => {
    const items = buildEvidenceItems({ reason: 'Duplicate charge', txHash: 'a1b2c3d4' });
    const txItem = items.find(i => i.id === 'txDetails');
    expect(txItem.complete).toBe(true);
  });

  test('marks txDetails incomplete when dispute.txHash is absent', () => {
    const items = buildEvidenceItems({ reason: 'Duplicate charge', txHash: null });
    const txItem = items.find(i => i.id === 'txDetails');
    expect(txItem.complete).toBe(false);
  });

  test('marks txDetails incomplete when dispute.txHash is undefined', () => {
    const items = buildEvidenceItems({ reason: 'Wrong account' });
    const txItem = items.find(i => i.id === 'txDetails');
    expect(txItem.complete).toBe(false);
  });

  test('marks supporting incomplete when evidenceItems array is empty', () => {
    const items = buildEvidenceItems({ reason: 'Other', txHash: 'xyz', evidenceItems: [] });
    const supportingItem = items.find(i => i.id === 'supporting');
    expect(supportingItem.complete).toBe(false);
  });

  test('marks supporting complete when evidenceItems has at least one entry', () => {
    const items = buildEvidenceItems({ reason: 'Other', txHash: 'xyz', evidenceItems: ['https://example.com/doc.pdf'] });
    const supportingItem = items.find(i => i.id === 'supporting');
    expect(supportingItem.complete).toBe(true);
  });

  test('marks supporting incomplete when evidenceItems is undefined', () => {
    const items = buildEvidenceItems({ reason: 'Other', txHash: 'xyz' });
    const supportingItem = items.find(i => i.id === 'supporting');
    expect(supportingItem.complete).toBe(false);
  });

  test('reason item is marked required', () => {
    const items = buildEvidenceItems({});
    expect(items.find(i => i.id === 'reason').required).toBe(true);
  });

  test('txDetails item is marked required', () => {
    const items = buildEvidenceItems({});
    expect(items.find(i => i.id === 'txDetails').required).toBe(true);
  });

  test('supporting item is marked optional', () => {
    const items = buildEvidenceItems({});
    expect(items.find(i => i.id === 'supporting').required).toBe(false);
  });
});

// ── canSubmitResolution ───────────────────────────────────────────────────────

describe('canSubmitResolution', () => {
  test('returns false when note is empty', () => {
    expect(canSubmitResolution('', true)).toBe(false);
  });

  test('returns false when note is only whitespace', () => {
    expect(canSubmitResolution('   ', true)).toBe(false);
  });

  test('returns false when note is undefined', () => {
    expect(canSubmitResolution(undefined, true)).toBe(false);
  });

  test('returns false when note is provided but confirmed is false', () => {
    expect(canSubmitResolution('Payment already refunded.', false)).toBe(false);
  });

  test('returns false when both note is empty and confirmed is false', () => {
    expect(canSubmitResolution('', false)).toBe(false);
  });

  test('returns true when note is non-empty and confirmed is true', () => {
    expect(canSubmitResolution('Payment already refunded.', true)).toBe(true);
  });

  test('returns true for a multi-word note with leading/trailing spaces when confirmed', () => {
    expect(canSubmitResolution('  resolved correctly  ', true)).toBe(true);
  });
});
