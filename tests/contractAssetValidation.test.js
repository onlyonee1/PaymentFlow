'use strict';

/**
 * #903 — Upgradeable asset issuer allowlist with governed changes.
 *
 * Verifies:
 *   1. Admin can add an issuer; isAllowed reflects the change.
 *   2. Admin can remove an issuer that has no in-flight payments.
 *   3. Removal is blocked when in-flight payments exist (without force flag).
 *   4. Force-flag bypasses in-flight protection.
 *   5. Non-admin callers cannot add or remove issuers.
 *   6. 'issuer:added' and 'issuer:removed' events carry previous/new values.
 *   7. Duplicate add is idempotent; event still fires with wasAlreadyPresent=true.
 *   8. Removing an absent issuer is a no-op (wasPresent=false) without error.
 */

const allowlist = require('../contracts/issuerAllowlist');

const ADMIN = 'admin-001';
const RANDO = 'rando-999';
const USDC_ISSUER_A = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const USDC_ISSUER_B = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const ASSET = 'USDC';

beforeEach(() => {
  allowlist._reset();
  allowlist.registerAdmin(ADMIN);
});

afterEach(() => {
  allowlist._reset();
});

// ── 1. Add issuer ─────────────────────────────────────────────────────────────

describe('#903 allowlist — add issuer', () => {
  test('adding an issuer makes isAllowed return true', () => {
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(false);
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(true);
  });

  test('getAllowlist reflects the added issuer', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.addIssuer(ASSET, USDC_ISSUER_B, ADMIN);
    const list = allowlist.getAllowlist(ASSET);
    expect(list).toContain(USDC_ISSUER_A);
    expect(list).toContain(USDC_ISSUER_B);
  });

  test('issuer:added event carries previous and current issuer lists', () => {
    const handler = jest.fn();
    allowlist.events.on('issuer:added', handler);

    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);

    expect(handler).toHaveBeenCalledTimes(1);
    const payload = handler.mock.calls[0][0];
    expect(payload.assetCode).toBe(ASSET);
    expect(payload.issuer).toBe(USDC_ISSUER_A);
    expect(payload.previousIssuers).toEqual([]);
    expect(payload.currentIssuers).toContain(USDC_ISSUER_A);
    expect(payload.actorId).toBe(ADMIN);
    expect(payload.timestamp).toBeTruthy();
  });

  test('adding the same issuer twice is idempotent; event fires with wasAlreadyPresent=true', () => {
    const handler = jest.fn();
    allowlist.events.on('issuer:added', handler);

    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);

    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler.mock.calls[1][0].wasAlreadyPresent).toBe(true);
    // Still only one entry
    expect(allowlist.getAllowlist(ASSET)).toHaveLength(1);
  });
});

// ── 2. Remove issuer (no in-flight payments) ──────────────────────────────────

describe('#903 allowlist — remove issuer', () => {
  test('removing an issuer makes isAllowed return false', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(false);
  });

  test('issuer:removed event carries previous and current issuer lists', () => {
    const handler = jest.fn();
    allowlist.events.on('issuer:removed', handler);

    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.addIssuer(ASSET, USDC_ISSUER_B, ADMIN);
    allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN);

    expect(handler).toHaveBeenCalledTimes(1);
    const payload = handler.mock.calls[0][0];
    expect(payload.assetCode).toBe(ASSET);
    expect(payload.issuer).toBe(USDC_ISSUER_A);
    expect(payload.previousIssuers).toContain(USDC_ISSUER_A);
    expect(payload.currentIssuers).not.toContain(USDC_ISSUER_A);
    expect(payload.actorId).toBe(ADMIN);
    expect(payload.forced).toBe(false);
    expect(payload.timestamp).toBeTruthy();
  });

  test('removing an absent issuer returns wasPresent=false without throwing', () => {
    const result = allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    expect(result.wasPresent).toBe(false);
  });
});

// ── 3. In-flight payment protection ──────────────────────────────────────────

describe('#903 allowlist — in-flight payment protection', () => {
  test('removal is blocked when the issuer has in-flight payments', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.markInFlight(USDC_ISSUER_A);

    expect(() => allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN)).toThrow(
      expect.objectContaining({ code: 'INFLIGHT_PAYMENTS' })
    );
    // Issuer must still be on the list after the failed removal
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(true);
  });

  test('removal succeeds after all in-flight payments settle', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.markInFlight(USDC_ISSUER_A);
    allowlist.markInFlight(USDC_ISSUER_A);
    allowlist.markSettled(USDC_ISSUER_A);
    allowlist.markSettled(USDC_ISSUER_A);

    expect(() => allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN)).not.toThrow();
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(false);
  });

  test('force flag bypasses in-flight protection', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.markInFlight(USDC_ISSUER_A);

    const result = allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN, { force: true });
    expect(result.wasPresent).toBe(true);
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(false);
  });

  test('issuer:removed event marks forced=true when force flag is used', () => {
    const handler = jest.fn();
    allowlist.events.on('issuer:removed', handler);

    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    allowlist.markInFlight(USDC_ISSUER_A);
    allowlist.removeIssuer(ASSET, USDC_ISSUER_A, ADMIN, { force: true });

    expect(handler.mock.calls[0][0].forced).toBe(true);
  });
});

// ── 4. Unauthorized access ───────────────────────────────────────────────────

describe('#903 allowlist — unauthorized access', () => {
  test('non-admin cannot add an issuer', () => {
    expect(() => allowlist.addIssuer(ASSET, USDC_ISSUER_A, RANDO)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(false);
  });

  test('non-admin cannot remove an issuer', () => {
    allowlist.addIssuer(ASSET, USDC_ISSUER_A, ADMIN);
    expect(() => allowlist.removeIssuer(ASSET, USDC_ISSUER_A, RANDO)).toThrow(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
    expect(allowlist.isAllowed(ASSET, USDC_ISSUER_A)).toBe(true);
  });

  test('no events are emitted for unauthorized attempts', () => {
    const addedHandler = jest.fn();
    const removedHandler = jest.fn();
    allowlist.events.on('issuer:added', addedHandler);
    allowlist.events.on('issuer:removed', removedHandler);

    try { allowlist.addIssuer(ASSET, USDC_ISSUER_A, RANDO); } catch (_) {}
    try { allowlist.removeIssuer(ASSET, USDC_ISSUER_A, RANDO); } catch (_) {}

    expect(addedHandler).not.toHaveBeenCalled();
    expect(removedHandler).not.toHaveBeenCalled();
  });
});

// ── 5. Multi-asset isolation ──────────────────────────────────────────────────

describe('#903 allowlist — multi-asset isolation', () => {
  test('allowlists for different asset codes are independent', () => {
    allowlist.addIssuer('USDC', USDC_ISSUER_A, ADMIN);
    expect(allowlist.isAllowed('XLM', USDC_ISSUER_A)).toBe(false);
    expect(allowlist.isAllowed('USDC', USDC_ISSUER_A)).toBe(true);
  });

  test('getAllowlist returns empty array for an asset with no entries', () => {
    expect(allowlist.getAllowlist('UNKNOWN')).toEqual([]);
  });
});
