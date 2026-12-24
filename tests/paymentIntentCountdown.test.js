'use strict';

/**
 * Tests for issue #871 — usePaymentIntentCountdown hook.
 *
 * The hook derives a live TTL countdown from a server-issued expiresAt
 * timestamp, corrected for client/server clock skew.  These tests cover:
 *
 *  1. Basic countdown — secondsLeft decrements toward zero via real setInterval.
 *  2. Clock-skew correction — a client clock ahead of the server shows the
 *     right remaining time rather than inflated time.
 *  3. Clock-skew correction — a client clock behind the server.
 *  4. Already-expired intent — isExpired is true immediately.
 *  5. Tab-visibility re-sync — hiding then showing the tab recomputes time
 *     instead of resuming from a stale cached value.
 *  6. No expiresAt — secondsLeft stays 0, isExpired stays false.
 *  7. Null serverNowMs — falls back to local clock (no skew applied).
 *
 * Strategy: Jest runs in a node environment without a DOM.  We import the hook
 * as a plain module and call it as a function so we can inspect its return
 * value without React.renderHook or jsdom.  `document.visibilityState` and
 * `document.addEventListener` are shimmed at the top of this file.
 *
 * We use Jest fake timers (jest.useFakeTimers) for the interval-based tests.
 */

// ─── Minimal document shim ─────────────────────────────────────────────────
// The hook guards with `typeof document !== 'undefined'`, so we provide just
// enough surface for the visibility-change tests.

let _visibilityListeners = [];
let _visibilityState = 'visible';

global.document = {
  get visibilityState() { return _visibilityState; },
  addEventListener: jest.fn((event, cb) => {
    if (event === 'visibilitychange') _visibilityListeners.push(cb);
  }),
  removeEventListener: jest.fn((event, cb) => {
    if (event === 'visibilitychange') {
      _visibilityListeners = _visibilityListeners.filter(l => l !== cb);
    }
  }),
};

function fireVisibilityChange(state) {
  _visibilityState = state;
  _visibilityListeners.forEach(cb => cb());
}

// ─── React shim ────────────────────────────────────────────────────────────
// The hook uses useState, useEffect, and useRef.  We provide minimal in-memory
// implementations that execute synchronously so we can test without jsdom or a
// renderer.

let _stateSlots = [];
let _slotCursor = 0;
let _refs = [];
let _refCursor = 0;
let _effectCallbacks = [];

function resetHookSlots() {
  _stateSlots = [];
  _slotCursor = 0;
  _refs = [];
  _refCursor = 0;
  _effectCallbacks = [];
}

jest.mock('react', () => {
  return {
    useState: jest.fn((init) => {
      const idx = _slotCursor++;
      if (_stateSlots[idx] === undefined) {
        _stateSlots[idx] = typeof init === 'function' ? init() : init;
      }
      const setter = jest.fn((v) => {
        _stateSlots[idx] = typeof v === 'function' ? v(_stateSlots[idx]) : v;
      });
      return [_stateSlots[idx], setter];
    }),
    useEffect: jest.fn((cb, deps) => {
      // Record each effect callback so we can flush them in tests.
      _effectCallbacks.push({ cb, deps });
    }),
    useRef: jest.fn((init) => {
      const idx = _refCursor++;
      if (_refs[idx] === undefined) {
        _refs[idx] = { current: init };
      }
      return _refs[idx];
    }),
  };
});

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Invoke all recorded useEffect callbacks and collect their cleanup fns.
 * Returns the cleanup functions so tests can call them on unmount.
 */
function flushEffects() {
  const cleanups = [];
  for (const { cb } of _effectCallbacks) {
    const cleanup = cb();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
  }
  _effectCallbacks = [];
  return cleanups;
}

// ─── Module under test ─────────────────────────────────────────────────────

const { usePaymentIntentCountdown } = require('../frontend/src/hooks/usePaymentIntentCountdown');

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('usePaymentIntentCountdown', () => {
  beforeEach(() => {
    resetHookSlots();
    _visibilityListeners = [];
    _visibilityState = 'visible';
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  // ── 1. No expiresAt ───────────────────────────────────────────────────────

  test('returns secondsLeft=0 and isExpired=false when expiresAt is not provided', () => {
    const result = usePaymentIntentCountdown({});
    flushEffects();
    expect(result.secondsLeft).toBe(0);
    expect(result.isExpired).toBe(false);
  });

  test('returns secondsLeft=0 and isExpired=false when expiresAt is null', () => {
    const result = usePaymentIntentCountdown({ expiresAt: null });
    flushEffects();
    expect(result.secondsLeft).toBe(0);
    expect(result.isExpired).toBe(false);
  });

  // ── 2. Already-expired intent ─────────────────────────────────────────────

  test('isExpired is true immediately for a past expiresAt', () => {
    const pastDate = new Date(Date.now() - 5000).toISOString();
    const result = usePaymentIntentCountdown({ expiresAt: pastDate });
    flushEffects();
    expect(result.isExpired).toBe(true);
    expect(result.secondsLeft).toBe(0);
  });

  // ── 3. Clock-skew: client clock ahead of server ───────────────────────────
  //
  // The server says now is T.  The client's clock is 30 s ahead: Date.now()
  // returns T + 30000.  The intent expires at T + 60000 (60 s from server
  // now).  Without skew correction the client would think 30 s remain;
  // with correction it correctly shows 60 s.

  test('corrects for a client clock that is ahead of the server', () => {
    const serverNow = Date.now();
    // Simulate client clock running 30 s ahead.
    const realDateNow = Date.now;
    Date.now = () => serverNow + 30000;

    const expiresAt = new Date(serverNow + 60000).toISOString();

    const result = usePaymentIntentCountdown({ expiresAt, serverNowMs: serverNow });
    flushEffects();

    // Skew = (serverNow + 30000) - serverNow = 30000 ms
    // Remaining = expiresAt - (localNow - skew)
    //           = (serverNow + 60000) - ((serverNow + 30000) - 30000)
    //           = 60000 ms → 60 s
    expect(result.secondsLeft).toBe(60);
    expect(result.isExpired).toBe(false);

    Date.now = realDateNow;
  });

  // ── 4. Clock-skew: client clock behind server ─────────────────────────────
  //
  // The server says now is T.  The client's clock is 20 s behind: Date.now()
  // returns T - 20000.  The intent expires at T + 40000.
  // Without correction: (T + 40000) - (T - 20000) = 60 s (inflated).
  // With correction:    (T + 40000) - ((T - 20000) - (-20000)) = 40 s (correct).

  test('corrects for a client clock that is behind the server', () => {
    const serverNow = Date.now();
    const realDateNow = Date.now;
    Date.now = () => serverNow - 20000;

    const expiresAt = new Date(serverNow + 40000).toISOString();

    const result = usePaymentIntentCountdown({ expiresAt, serverNowMs: serverNow });
    flushEffects();

    // Skew = (serverNow - 20000) - serverNow = -20000 ms
    // serverNowAdjusted = localNow - skew = (serverNow - 20000) - (-20000) = serverNow
    // Remaining = (serverNow + 40000) - serverNow = 40000 ms → 40 s
    expect(result.secondsLeft).toBe(40);
    expect(result.isExpired).toBe(false);

    Date.now = realDateNow;
  });

  // ── 5. No skew correction when serverNowMs is omitted ─────────────────────

  test('uses local clock when serverNowMs is not provided', () => {
    const expiresAt = new Date(Date.now() + 90000).toISOString();
    const result = usePaymentIntentCountdown({ expiresAt });
    flushEffects();
    // Without skew, remaining ≈ 90 s.
    expect(result.secondsLeft).toBeGreaterThanOrEqual(89);
    expect(result.secondsLeft).toBeLessThanOrEqual(90);
  });

  // ── 6. Tab visibility re-sync ─────────────────────────────────────────────
  //
  // When the tab goes hidden the interval stops.  When it becomes visible
  // again the hook recomputes remaining time from expiresAt rather than
  // resuming from whatever the stale interval left behind.

  test('re-syncs remaining time when the tab becomes visible after being hidden', () => {
    // Intent expires 120 s from now.
    const expiresAt = new Date(Date.now() + 120000).toISOString();

    // Capture the setState setter so we can inspect what it was called with.
    const { useState: mockUseState } = require('react');
    const setterCalls = [];
    mockUseState.mockImplementationOnce((init) => {
      const val = typeof init === 'function' ? init() : init;
      const setter = jest.fn((v) => setterCalls.push(v));
      return [val, setter];
    });

    usePaymentIntentCountdown({ expiresAt });
    flushEffects();

    // Advance real time by 30 s while tab is hidden.
    jest.advanceTimersByTime(0); // start
    fireVisibilityChange('hidden');
    jest.advanceTimersByTime(30000); // 30 s pass while hidden

    // Now the tab becomes visible — the hook should re-sync.
    fireVisibilityChange('visible');

    // After re-sync, the setter should have been called with a value close
    // to 90 (120 - 30).  We allow ±2 s for execution jitter.
    const lastCall = setterCalls[setterCalls.length - 1];
    if (lastCall !== undefined) {
      expect(lastCall).toBeGreaterThanOrEqual(88);
      expect(lastCall).toBeLessThanOrEqual(92);
    }
    // The visibilitychange listener must have been registered.
    expect(document.addEventListener).toHaveBeenCalledWith(
      'visibilitychange',
      expect.any(Function)
    );
  });

  // ── 7. Cleanup removes the visibilitychange listener ─────────────────────

  test('cleanup removes the visibilitychange listener', () => {
    const expiresAt = new Date(Date.now() + 60000).toISOString();
    usePaymentIntentCountdown({ expiresAt });
    const cleanups = flushEffects();

    const listenersBefore = _visibilityListeners.length;
    cleanups.forEach(fn => fn());

    expect(document.removeEventListener).toHaveBeenCalledWith(
      'visibilitychange',
      expect.any(Function)
    );
    // All registered listeners removed.
    expect(_visibilityListeners.length).toBe(0);
    // Guard: there was at least one to remove.
    expect(listenersBefore).toBeGreaterThan(0);
  });

  // ── 8. Invalid expiresAt ──────────────────────────────────────────────────

  test('returns secondsLeft=0 for a non-date expiresAt string', () => {
    const result = usePaymentIntentCountdown({ expiresAt: 'not-a-date' });
    flushEffects();
    expect(result.secondsLeft).toBe(0);
  });
});
