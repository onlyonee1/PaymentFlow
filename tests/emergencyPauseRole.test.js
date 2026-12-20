'use strict';

/**
 * Tests for backend/src/services/emergencyPauseService.js
 * Issue #907 — Separate emergency pause roles from upgrade admin
 *
 * Acceptance criteria verified:
 *   ✓ A distinct pauser role exists with pause-only authority.
 *   ✓ Unpause requires either the pauser + cooldown or the admin.
 *   ✓ All pause transitions emit auditable events.
 *   ✓ Pauser cannot upgrade; admin is not required to pause.
 */

const {
  ROLE_PAUSER,
  ROLE_ADMIN,
  PAUSE_COOLDOWN_MS,
  pauseEvents,
  pause,
  unpause,
  upgrade,
  getState,
  _resetForTesting,
} = require('../backend/src/services/emergencyPauseService');

beforeEach(() => {
  _resetForTesting();
  pauseEvents.removeAllListeners();
});

// ── pause() ───────────────────────────────────────────────────────────────────

describe('pause()', () => {
  it('allows ROLE_PAUSER to pause', () => {
    const result = pause('pauser-key-1', ROLE_PAUSER);
    expect(result.paused).toBe(true);
    expect(result.pausedAt).toBeDefined();
    expect(getState().paused).toBe(true);
  });

  it('allows ROLE_ADMIN to pause', () => {
    const result = pause('admin-key-1', ROLE_ADMIN);
    expect(result.paused).toBe(true);
    expect(getState().paused).toBe(true);
  });

  it('rejects an unknown role', () => {
    expect(() => pause('rando', 'ROLE_UNKNOWN')).toThrow('UNAUTHORIZED_ROLE');
  });

  it('throws if the contract is already paused', () => {
    pause('pauser-key-1', ROLE_PAUSER);
    expect(() => pause('pauser-key-1', ROLE_PAUSER)).toThrow('CONTRACT_ALREADY_PAUSED');
  });

  it('emits a contract.paused event with correct payload', () => {
    const events = [];
    pauseEvents.on('contract.paused', (e) => events.push(e));

    pause('pauser-key-1', ROLE_PAUSER);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event:       'contract.paused',
      performedBy: 'pauser-key-1',
      role:        ROLE_PAUSER,
    });
    expect(events[0].timestamp).toBeDefined();
  });

  it('emits contract.paused when admin pauses', () => {
    const events = [];
    pauseEvents.on('contract.paused', (e) => events.push(e));

    pause('admin-key-1', ROLE_ADMIN);

    expect(events[0]).toMatchObject({ role: ROLE_ADMIN });
  });
});

// ── unpause() — ROLE_PAUSER ───────────────────────────────────────────────────

describe('unpause() with ROLE_PAUSER', () => {
  it('allows ROLE_PAUSER to unpause after the cooldown has elapsed', () => {
    pause('pauser-key-1', ROLE_PAUSER);

    // Simulate a "now" that is past the cooldown window.
    const afterCooldown = new Date(Date.now() + PAUSE_COOLDOWN_MS + 1000);
    const result = unpause('pauser-key-1', ROLE_PAUSER, afterCooldown);

    expect(result.paused).toBe(false);
    expect(result.cooldownWaited).toBe(true);
    expect(getState().paused).toBe(false);
  });

  it('rejects ROLE_PAUSER unpause attempt before cooldown elapses', () => {
    pause('pauser-key-1', ROLE_PAUSER);

    // Simulate "now" as 1 second after the pause — cooldown not met.
    const tooSoon = new Date(Date.now() + 1000);
    expect(() => unpause('pauser-key-1', ROLE_PAUSER, tooSoon)).toThrow('COOLDOWN_NOT_MET');
    expect(getState().paused).toBe(true); // still paused
  });

  it('emits contract.unpaused with cooldownWaited=true when pauser unpauses after cooldown', () => {
    const events = [];
    pauseEvents.on('contract.unpaused', (e) => events.push(e));

    pause('pauser-key-1', ROLE_PAUSER);
    const afterCooldown = new Date(Date.now() + PAUSE_COOLDOWN_MS + 1000);
    unpause('pauser-key-1', ROLE_PAUSER, afterCooldown);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event:         'contract.unpaused',
      performedBy:   'pauser-key-1',
      role:          ROLE_PAUSER,
      cooldownWaited: true,
    });
  });
});

// ── unpause() — ROLE_ADMIN ────────────────────────────────────────────────────

describe('unpause() with ROLE_ADMIN', () => {
  it('allows ROLE_ADMIN to unpause immediately with no cooldown', () => {
    pause('pauser-key-1', ROLE_PAUSER);

    // Admin unpauses right away — no cooldown required.
    const immediately = new Date(Date.now() + 100);
    const result = unpause('admin-key-1', ROLE_ADMIN, immediately);

    expect(result.paused).toBe(false);
    expect(result.cooldownWaited).toBe(false);
  });

  it('emits contract.unpaused with cooldownWaited=false when admin unpauses', () => {
    const events = [];
    pauseEvents.on('contract.unpaused', (e) => events.push(e));

    pause('admin-key-1', ROLE_ADMIN);
    unpause('admin-key-1', ROLE_ADMIN, new Date());

    expect(events[0]).toMatchObject({
      role:           ROLE_ADMIN,
      cooldownWaited: false,
    });
  });

  it('throws if the contract is not paused', () => {
    expect(() => unpause('admin-key-1', ROLE_ADMIN, new Date())).toThrow('CONTRACT_NOT_PAUSED');
  });
});

// ── upgrade() ─────────────────────────────────────────────────────────────────

describe('upgrade()', () => {
  it('allows ROLE_ADMIN to upgrade', () => {
    const result = upgrade('admin-key-1', ROLE_ADMIN);
    expect(result.upgraded).toBe(true);
    expect(result.upgradedAt).toBeDefined();
  });

  it('rejects ROLE_PAUSER from upgrading', () => {
    let err;
    try {
      upgrade('pauser-key-1', ROLE_PAUSER);
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.code).toBe('UNAUTHORIZED_ROLE');
    expect(err.message).toMatch(/ROLE_PAUSER/);
  });

  it('emits contract.upgraded event with admin payload', () => {
    const events = [];
    pauseEvents.on('contract.upgraded', (e) => events.push(e));

    upgrade('admin-key-1', ROLE_ADMIN);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event:       'contract.upgraded',
      performedBy: 'admin-key-1',
      role:        ROLE_ADMIN,
    });
    expect(events[0].timestamp).toBeDefined();
  });
});

// ── Audit event completeness ───────────────────────────────────────────────────

describe('auditable events for all pause transitions', () => {
  it('emits distinct events for pause, unpause, and upgrade in a full lifecycle', () => {
    const received = [];
    pauseEvents.on('contract.paused',   (e) => received.push(e.event));
    pauseEvents.on('contract.unpaused', (e) => received.push(e.event));
    pauseEvents.on('contract.upgraded', (e) => received.push(e.event));

    pause('admin-key-1', ROLE_ADMIN);
    unpause('admin-key-1', ROLE_ADMIN, new Date());
    upgrade('admin-key-1', ROLE_ADMIN);

    expect(received).toEqual([
      'contract.paused',
      'contract.unpaused',
      'contract.upgraded',
    ]);
  });
});
