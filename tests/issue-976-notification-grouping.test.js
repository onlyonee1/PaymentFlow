'use strict';
/**
 * tests/issue-976-notification-grouping.test.js
 *
 * Pure-logic unit tests for notification grouping and severity prioritization
 * introduced in issue #976. No JSX rendering — these tests exercise plain
 * JavaScript functions only.
 */

// ── Pure logic extracted from NotificationCenter ─────────────────────────────

const GROUP_MAP = {
  'payment.confirmed': 'Payments',
  'payment.failed': 'Payments',
  'dispute.created': 'Disputes',
  'dispute.updated': 'Disputes',
  'admin.broadcast': 'Admin',
};
const GROUP_ORDER = ['Disputes', 'Payments', 'Admin', 'Other'];

function groupNotifications(notifications) {
  const groups = {};
  for (const notif of notifications) {
    const groupName = GROUP_MAP[notif.type] || 'Other';
    if (!groups[groupName]) groups[groupName] = [];
    groups[groupName].push(notif);
  }
  return GROUP_ORDER.filter((g) => groups[g]).map((g) => ({
    name: g,
    notifications: groups[g],
    total: groups[g].length,
    unread: groups[g].filter((n) => !n.read).length,
  }));
}

function getSeverityPriority(severity) {
  const map = { critical: 3, warning: 2, info: 1 };
  return map[severity] ?? 0;
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeNotif(overrides) {
  return {
    _id: Math.random().toString(36).slice(2),
    type: 'payment.confirmed',
    severity: 'info',
    read: true,
    title: 'Test',
    message: 'Test message',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

// ── groupNotifications ────────────────────────────────────────────────────────

describe('groupNotifications', () => {
  it('groups payment.confirmed and payment.failed both into Payments', () => {
    const notifs = [
      makeNotif({ type: 'payment.confirmed' }),
      makeNotif({ type: 'payment.failed' }),
    ];
    const groups = groupNotifications(notifs);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('Payments');
    expect(groups[0].total).toBe(2);
  });

  it('groups dispute.created and dispute.updated both into Disputes', () => {
    const notifs = [
      makeNotif({ type: 'dispute.created' }),
      makeNotif({ type: 'dispute.updated' }),
    ];
    const groups = groupNotifications(notifs);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('Disputes');
    expect(groups[0].total).toBe(2);
  });

  it('groups admin.broadcast into Admin', () => {
    const notifs = [makeNotif({ type: 'admin.broadcast' })];
    const groups = groupNotifications(notifs);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('Admin');
  });

  it('puts unknown types into Other', () => {
    const notifs = [
      makeNotif({ type: 'system.maintenance' }),
      makeNotif({ type: 'unknown.event' }),
    ];
    const groups = groupNotifications(notifs);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('Other');
    expect(groups[0].total).toBe(2);
  });

  it('returns groups in correct order: Disputes before Payments before Admin before Other', () => {
    const notifs = [
      makeNotif({ type: 'admin.broadcast' }),
      makeNotif({ type: 'payment.confirmed' }),
      makeNotif({ type: 'dispute.created' }),
      makeNotif({ type: 'system.maintenance' }),
    ];
    const groups = groupNotifications(notifs);
    const names = groups.map((g) => g.name);
    expect(names).toEqual(['Disputes', 'Payments', 'Admin', 'Other']);
  });

  it('counts unread notifications correctly per group', () => {
    const notifs = [
      makeNotif({ type: 'payment.confirmed', read: false }),
      makeNotif({ type: 'payment.failed', read: true }),
      makeNotif({ type: 'payment.confirmed', read: false }),
    ];
    const groups = groupNotifications(notifs);
    expect(groups[0].name).toBe('Payments');
    expect(groups[0].unread).toBe(2);
    expect(groups[0].total).toBe(3);
  });

  it('reports zero unread when all notifications in a group are read', () => {
    const notifs = [
      makeNotif({ type: 'dispute.created', read: true }),
      makeNotif({ type: 'dispute.updated', read: true }),
    ];
    const groups = groupNotifications(notifs);
    expect(groups[0].unread).toBe(0);
  });

  it('produces no groups for an empty array', () => {
    const groups = groupNotifications([]);
    expect(groups).toHaveLength(0);
  });

  it('handles mixed groups and counts each independently', () => {
    const notifs = [
      makeNotif({ type: 'dispute.created', read: false }),
      makeNotif({ type: 'payment.confirmed', read: true }),
      makeNotif({ type: 'admin.broadcast', read: false }),
      makeNotif({ type: 'system.error', read: false }),
    ];
    const groups = groupNotifications(notifs);
    const byName = Object.fromEntries(groups.map((g) => [g.name, g]));

    expect(byName.Disputes.unread).toBe(1);
    expect(byName.Payments.unread).toBe(0);
    expect(byName.Admin.unread).toBe(1);
    expect(byName.Other.unread).toBe(1);
  });

  it('each group result includes notifications array with the correct items', () => {
    const p1 = makeNotif({ type: 'payment.confirmed' });
    const d1 = makeNotif({ type: 'dispute.created' });
    const groups = groupNotifications([p1, d1]);
    const disputeGroup = groups.find((g) => g.name === 'Disputes');
    const paymentGroup = groups.find((g) => g.name === 'Payments');
    expect(disputeGroup.notifications).toContainEqual(d1);
    expect(paymentGroup.notifications).toContainEqual(p1);
  });
});

// ── getSeverityPriority ───────────────────────────────────────────────────────

describe('getSeverityPriority', () => {
  it('critical has the highest priority (3)', () => {
    expect(getSeverityPriority('critical')).toBe(3);
  });

  it('warning has priority 2', () => {
    expect(getSeverityPriority('warning')).toBe(2);
  });

  it('info has the lowest named priority (1)', () => {
    expect(getSeverityPriority('info')).toBe(1);
  });

  it('unknown severity returns 0', () => {
    expect(getSeverityPriority('unknown')).toBe(0);
    expect(getSeverityPriority(undefined)).toBe(0);
    expect(getSeverityPriority(null)).toBe(0);
    expect(getSeverityPriority('')).toBe(0);
  });

  it('ordering: critical > warning > info > unknown', () => {
    const levels = ['info', 'unknown', 'critical', 'warning'];
    const sorted = [...levels].sort(
      (a, b) => getSeverityPriority(b) - getSeverityPriority(a)
    );
    expect(sorted).toEqual(['critical', 'warning', 'info', 'unknown']);
  });
});
