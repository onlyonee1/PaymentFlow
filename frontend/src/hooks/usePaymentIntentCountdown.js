/**
 * usePaymentIntentCountdown
 *
 * Derives a live remaining-seconds countdown from a server-issued expiresAt
 * timestamp (issue #871).
 *
 * Problems it solves:
 *  - Page-load drift: the countdown starts from the server-issued expiry, not
 *    from when the component mounted, so slow devices and cached pages never
 *    show stale time.
 *  - Clock skew: the caller passes `serverNowMs` (the server's current time at
 *    the moment the intent was fetched).  The hook computes a skew offset
 *    (localNow - serverNow) and subtracts it from every remaining-time
 *    calculation, keeping the countdown aligned with server time.
 *  - Tab visibility: when the tab goes hidden the interval is paused and
 *    the remaining time is recomputed from scratch on `visibilitychange` so
 *    a resumed tab never shows stale time.
 *
 * @param {object} params
 * @param {string|Date|number|null} params.expiresAt   - Server-issued expiry.
 * @param {number}  [params.serverNowMs]               - Server's Date.now() at fetch time.
 *                                                       Defaults to local Date.now() (no skew correction).
 * @returns {{ secondsLeft: number, isExpired: boolean }}
 *   secondsLeft  — integer seconds remaining (0 when expired).
 *   isExpired    — true once the countdown hits zero.
 */

import { useState, useEffect, useRef } from 'react';

export function usePaymentIntentCountdown({ expiresAt, serverNowMs } = {}) {
  // skewMs = localTime - serverTime (positive means local clock is ahead)
  const skewMs = useRef(0);

  // Recompute skew whenever the caller provides a fresh serverNowMs.
  useEffect(() => {
    if (serverNowMs != null) {
      skewMs.current = Date.now() - serverNowMs;
    }
  }, [serverNowMs]);

  function computeSecondsLeft() {
    if (!expiresAt) return 0;
    const expiryMs = new Date(expiresAt).getTime();
    if (Number.isNaN(expiryMs)) return 0;
    // Adjust local clock by skew so we track server time.
    const serverNow = Date.now() - skewMs.current;
    return Math.max(0, Math.floor((expiryMs - serverNow) / 1000));
  }

  const [secondsLeft, setSecondsLeft] = useState(() => computeSecondsLeft());

  // Keep a stable ref to computeSecondsLeft so the effect closure never goes
  // stale when expiresAt or skewMs change.
  const computeRef = useRef(computeSecondsLeft);
  useEffect(() => {
    computeRef.current = computeSecondsLeft;
  });

  useEffect(() => {
    if (!expiresAt) {
      setSecondsLeft(0);
      return;
    }

    // Set immediately so the display is correct before the first tick.
    setSecondsLeft(computeRef.current());

    let intervalId = null;

    function startInterval() {
      if (intervalId !== null) return;
      intervalId = setInterval(() => {
        const remaining = computeRef.current();
        setSecondsLeft(remaining);
        if (remaining <= 0) {
          clearInterval(intervalId);
          intervalId = null;
        }
      }, 1000);
    }

    function stopInterval() {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        stopInterval();
      } else {
        // Tab became visible again — resync from expiresAt before resuming.
        const remaining = computeRef.current();
        setSecondsLeft(remaining);
        if (remaining > 0) startInterval();
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Only start ticking if there is time left.
    if (computeRef.current() > 0) startInterval();

    return () => {
      stopInterval();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [expiresAt]); // eslint-disable-line react-hooks/exhaustive-deps

  return { secondsLeft, isExpired: secondsLeft <= 0 && Boolean(expiresAt) };
}
