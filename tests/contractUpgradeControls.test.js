'use strict';

/**
 * #906 — Contract upgrade timelock controls.
 *
 * Verifies:
 *   1. Schedule records upgrade with correct executeAfter timestamp.
 *   2. Execute is blocked before the notice period elapses.
 *   3. Execute succeeds at exactly executeAfter.
 *   4. Cancel within window succeeds; subsequent execute is rejected.
 *   5. Cancel after the window has elapsed is still accepted (upgrade not yet executed).
 *   6. Executing an already-cancelled upgrade is rejected.
 *   7. Non-admin callers cannot schedule, cancel, or execute.
 *   8. 'upgrade:scheduled', 'upgrade:cancelled', 'upgrade:executed' events
 *      carry timestamps and actor IDs.
 *   9. Only one upgrade may be pending at a time.
 *  10. Attempting to execute a non-existent upgrade is rejected.
 */

const { createUpgradeController, STATES } = require('../contracts/upgradeControls');

const ADMIN = 'admin-001';
const RANDO = 'rando-999';
const NOTICE = 300; // 5-minute window for tests
const ANCHOR = 1_700_000_000;

function makeController() {
  const ctrl = createUpgradeController({ noticePeriodSeconds: NOTICE });
  ctrl.registerAdmin(ADMIN);
  return ctrl;
}

afterEach(() => {
  // Each test uses its own controller instance so no shared teardown needed.
});

// ── 1. Schedule ───────────────────────────────────────────────────────────────

describe('#906 upgrade controls — schedule', () => {
  test('schedule returns a PENDING record with correct executeAfter', () => {
    const ctrl = makeController();
    const record = ctrl.schedule('v2.0.0', 'Upgrade to v2', ADMIN, ANCHOR);

    expect(record.upgradeId).toBe('v2.0.0');
    expect(record.state).toBe(STATES.PENDING);
    expect(record.scheduledBy).toBe(ADMIN);
    expect(record.scheduledAt).toBe(ANCHOR);
    expect(record.executeAfter).toBe(ANCHOR + NOTICE);
  });

  test('upgrade:scheduled event carries timestamps and actor', () => {
    const ctrl = makeController();
    const handler = jest.fn();
    ctrl.events.on('upgrade:scheduled', handler);

    ctrl.schedule('v2.0.0', 'Upgrade to v2', ADMIN, ANCHOR);

    expect(handler).toHaveBeenCalledTimes(1);
    const payload = handler.mock.calls[0][0];
    expect(payload.upgradeId).toBe('v2.0.0');
    expect(payload.scheduledBy).toBe(ADMIN);
    expect(payload.scheduledAt).toBe(ANCHOR);
    expect(payload.executeAfter).toBe(ANCHOR + NOTICE);
    expect(payload.noticePeriodSeconds).toBe(NOTICE);
    expect(payload.timestamp).toBeTruthy();
  });

  test('scheduling a duplicate upgradeId is rejected', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'First', ADMIN, ANCHOR);
    // Cancel so the pending slot is free, then try same ID again
    ctrl.cancel('v2.0.0', ADMIN, ANCHOR + 1);
    expect(() => ctrl.schedule('v2.0.0', 'Duplicate', ADMIN, ANCHOR + 2)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_ALREADY_EXISTS' })
    );
  });

  test('only one upgrade may be pending at a time', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'First', ADMIN, ANCHOR);
    expect(() => ctrl.schedule('v2.1.0', 'Second', ADMIN, ANCHOR + 1)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_ALREADY_PENDING' })
    );
  });

  test('scheduling after a previous upgrade executes is allowed', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'First', ADMIN, ANCHOR);
    ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE);
    // Slot is now free
    expect(() => ctrl.schedule('v2.1.0', 'Second', ADMIN, ANCHOR + NOTICE + 1)).not.toThrow();
  });
});

// ── 2 & 3. Execute — timelock enforcement ────────────────────────────────────

describe('#906 upgrade controls — execute timelock', () => {
  test('execute is blocked before the notice period elapses', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    // 1 second before the window opens
    expect(() => ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE - 1)).toThrow(
      expect.objectContaining({ code: 'NOTICE_PERIOD_NOT_ELAPSED' })
    );
    // State must still be PENDING after the blocked attempt
    expect(ctrl.getUpgrade('v2.0.0').state).toBe(STATES.PENDING);
  });

  test('execute succeeds at exactly executeAfter', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    const record = ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE);
    expect(record.state).toBe(STATES.EXECUTED);
    expect(record.executedBy).toBe(ADMIN);
    expect(record.executedAt).toBe(ANCHOR + NOTICE);
  });

  test('execute succeeds well past the notice period', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    const record = ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE + 86_400);
    expect(record.state).toBe(STATES.EXECUTED);
  });

  test('upgrade:executed event carries timestamps and actor', () => {
    const ctrl = makeController();
    const handler = jest.fn();
    ctrl.events.on('upgrade:executed', handler);

    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE);

    expect(handler).toHaveBeenCalledTimes(1);
    const payload = handler.mock.calls[0][0];
    expect(payload.upgradeId).toBe('v2.0.0');
    expect(payload.executedBy).toBe(ADMIN);
    expect(payload.executedAt).toBe(ANCHOR + NOTICE);
    expect(payload.scheduledAt).toBe(ANCHOR);
    expect(payload.timestamp).toBeTruthy();
  });

  test('executing a non-existent upgrade is rejected with UPGRADE_NOT_FOUND', () => {
    const ctrl = makeController();
    expect(() => ctrl.execute('ghost-upgrade', ADMIN, ANCHOR + NOTICE)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_NOT_FOUND' })
    );
  });
});

// ── 4 & 5. Cancel ─────────────────────────────────────────────────────────────

describe('#906 upgrade controls — cancel', () => {
  test('cancel within the window transitions state to CANCELLED', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    const record = ctrl.cancel('v2.0.0', ADMIN, ANCHOR + 1);
    expect(record.state).toBe(STATES.CANCELLED);
    expect(record.cancelledBy).toBe(ADMIN);
    expect(record.cancelledAt).toBe(ANCHOR + 1);
  });

  test('cancel after the notice window has elapsed (but not yet executed) also succeeds', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    // Cancel after the window, but before anyone called execute
    const record = ctrl.cancel('v2.0.0', ADMIN, ANCHOR + NOTICE + 60);
    expect(record.state).toBe(STATES.CANCELLED);
  });

  test('upgrade:cancelled event carries timestamps and actor', () => {
    const ctrl = makeController();
    const handler = jest.fn();
    ctrl.events.on('upgrade:cancelled', handler);

    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    ctrl.cancel('v2.0.0', ADMIN, ANCHOR + 10);

    expect(handler).toHaveBeenCalledTimes(1);
    const payload = handler.mock.calls[0][0];
    expect(payload.upgradeId).toBe('v2.0.0');
    expect(payload.cancelledBy).toBe(ADMIN);
    expect(payload.cancelledAt).toBe(ANCHOR + 10);
    expect(payload.timestamp).toBeTruthy();
  });

  test('executing a cancelled upgrade is rejected with UPGRADE_NOT_EXECUTABLE', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    ctrl.cancel('v2.0.0', ADMIN, ANCHOR + 1);

    expect(() => ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_NOT_EXECUTABLE' })
    );
  });

  test('cancelling an already-executed upgrade is rejected with UPGRADE_NOT_CANCELLABLE', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE);

    expect(() => ctrl.cancel('v2.0.0', ADMIN, ANCHOR + NOTICE + 1)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_NOT_CANCELLABLE' })
    );
  });

  test('cancelling a non-existent upgrade is rejected with UPGRADE_NOT_FOUND', () => {
    const ctrl = makeController();
    expect(() => ctrl.cancel('ghost', ADMIN, ANCHOR)).toThrow(
      expect.objectContaining({ code: 'UPGRADE_NOT_FOUND' })
    );
  });
});

// ── 6. Unauthorized access ────────────────────────────────────────────────────

describe('#906 upgrade controls — unauthorized access', () => {
  test('non-admin cannot schedule an upgrade', () => {
    const ctrl = makeController();
    expect(() => ctrl.schedule('v2.0.0', 'Upgrade', RANDO, ANCHOR)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
  });

  test('non-admin cannot cancel an upgrade', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    expect(() => ctrl.cancel('v2.0.0', RANDO, ANCHOR + 1)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
  });

  test('non-admin cannot execute an upgrade', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    expect(() => ctrl.execute('v2.0.0', RANDO, ANCHOR + NOTICE)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
  });

  test('a different admin cannot cancel another admin\'s scheduled upgrade', () => {
    const ctrl = makeController();
    ctrl.registerAdmin('admin-002');
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);

    expect(() => ctrl.cancel('v2.0.0', 'admin-002', ANCHOR + 1)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
  });

  test('no events are emitted for unauthorized attempts', () => {
    const ctrl = makeController();
    const handler = jest.fn();
    ctrl.events.on('upgrade:scheduled', handler);
    ctrl.events.on('upgrade:cancelled', handler);
    ctrl.events.on('upgrade:executed', handler);

    try { ctrl.schedule('v2.0.0', 'x', RANDO, ANCHOR); } catch (_) {}

    expect(handler).not.toHaveBeenCalled();
  });
});

// ── 7. Query helpers ──────────────────────────────────────────────────────────

describe('#906 upgrade controls — query helpers', () => {
  test('getUpgrade returns null for an unknown upgradeId', () => {
    const ctrl = makeController();
    expect(ctrl.getUpgrade('unknown')).toBeNull();
  });

  test('getPendingUpgrade returns the current pending upgrade', () => {
    const ctrl = makeController();
    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    expect(ctrl.getPendingUpgrade().upgradeId).toBe('v2.0.0');
  });

  test('getPendingUpgrade returns null when nothing is pending', () => {
    const ctrl = makeController();
    expect(ctrl.getPendingUpgrade()).toBeNull();

    ctrl.schedule('v2.0.0', 'Upgrade', ADMIN, ANCHOR);
    ctrl.execute('v2.0.0', ADMIN, ANCHOR + NOTICE);
    expect(ctrl.getPendingUpgrade()).toBeNull();
  });
});
