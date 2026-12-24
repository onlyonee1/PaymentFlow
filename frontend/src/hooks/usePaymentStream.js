import { useState, useEffect, useRef, useCallback } from 'react';
import { openCookieSseStream } from '../utils/sseCookieStream';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
export const DEFAULT_POLL_INTERVAL = 15000;
export const INITIAL_RECONNECT_DELAY = 1000;
export const MAX_RECONNECT_DELAY = 30000;

/**
 * usePaymentStream
 *
 * Real-time SSE stream hook for payment status updates (pending → submitted → confirmed).
 *
 * Issue #863 — authentication contract:
 *   - The browser stream connects with `fetch` and `credentials: 'include'`,
 *     so the httpOnly `admin_token` session cookie authenticates the request.
 *     No token or schoolId is placed in the URL (query-param auth leaks
 *     credentials into access logs and referrer headers).
 *   - The school scope comes from the session token claims; the server keeps
 *     header-based auth for server-side clients.
 *   - Reconnects resume from the last processed frame: every frame carries an
 *     `id:` line, and the next connection sends it as `Last-Event-ID` so the
 *     server replays missed payment events.
 *   - Auth failures (401/403) stop reconnection and fall back to polling with
 *     the same cookie credentials, so an expired session degrades instead of
 *     retrying forever.
 *
 * Features:
 *   - Subscribes to the stream on mount and unsubscribes on unmount.
 *   - Updates payment rows without requiring a full page refresh.
 *   - Fires a toast notification when a payment transitions to confirmed.
 *   - Handles connection drops with exponential backoff (1s -> 2s -> 4s -> ... -> 30s).
 *   - Falls back to 15s polling when streaming is unavailable.
 *
 * @param {object} options
 * @param {string} [options.schoolId]
 * @param {Function} [options.onPaymentUpdate] - Called with (payment) on status transitions
 * @param {Function} [options.onConfirmed] - Called with (payment) when moving to confirmed
 * @param {boolean} [options.enabled=true]
 * @param {number} [options.pollInterval=15000]
 * @returns {{
 *   connectionStatus: 'connected' | 'reconnecting' | 'disconnected' | 'polling',
 *   isPolling: boolean,
 *   toast: { message: string, txHash: string, visible: boolean } | null,
 *   dismissToast: () => void,
 *   lastUpdatedPayment: object | null
 * }}
 */
export function usePaymentStream({
  schoolId,
  onPaymentUpdate,
  onConfirmed,
  enabled = true,
  pollInterval = DEFAULT_POLL_INTERVAL,
} = {}) {
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [isPolling, setIsPolling] = useState(false);
  const [toast, setToast] = useState(null);
  const [lastUpdatedPayment, setLastUpdatedPayment] = useState(null);

  const streamRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const reconnectDelayRef = useRef(INITIAL_RECONNECT_DELAY);
  const pollIntervalRef = useRef(null);
  const lastEventIdRef = useRef(null);
  const authFailedRef = useRef(false);
  const onPaymentUpdateRef = useRef(onPaymentUpdate);
  const onConfirmedRef = useRef(onConfirmed);

  useEffect(() => {
    onPaymentUpdateRef.current = onPaymentUpdate;
  }, [onPaymentUpdate]);

  useEffect(() => {
    onConfirmedRef.current = onConfirmed;
  }, [onConfirmed]);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const handlePaymentEvent = useCallback((payment) => {
    if (!payment) return;
    setLastUpdatedPayment(payment);
    onPaymentUpdateRef.current?.(payment);

    const status = String(payment.status || '').toLowerCase();
    if (status === 'confirmed' || status === 'success') {
      const txSnippet = payment.txHash ? `${payment.txHash.slice(0, 8)}…` : '';
      const amount = payment.amount ? `${payment.amount} ${payment.assetCode || 'XLM'}` : '';
      setToast({
        message: `Payment ${txSnippet} confirmed on blockchain! ${amount}`.trim(),
        txHash: payment.txHash,
        visible: true,
      });
      onConfirmedRef.current?.(payment);
    }
  }, []);

  const pollFallback = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const resolvedSchoolId = schoolId || (typeof localStorage !== 'undefined' ? localStorage.getItem('schoolId') : null);
    if (!resolvedSchoolId) return;

    try {
      const res = await fetch(`${API_URL}/payments/pending?schoolId=${encodeURIComponent(resolvedSchoolId)}`, {
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.payments || [];
        list.forEach((p) => {
          if (p.status) handlePaymentEvent(p);
        });
      }
    } catch {
      /* non-fatal polling error */
    }
  }, [schoolId, handlePaymentEvent]);

  const startPolling = useCallback(() => {
    if (pollIntervalRef.current) return;
    setIsPolling(true);
    setConnectionStatus('polling');
    pollFallback();
    pollIntervalRef.current = setInterval(pollFallback, pollInterval);
  }, [pollFallback, pollInterval]);

  const connect = useCallback(() => {
    if (typeof window === 'undefined' || !enabled) return;

    const resolvedSchoolId = schoolId || (typeof localStorage !== 'undefined' ? localStorage.getItem('schoolId') : null);
    if (!resolvedSchoolId) return;

    // Streaming requires fetch with a readable body; otherwise poll.
    if (typeof fetch !== 'function') {
      startPolling();
      return;
    }

    try {
      // Cookie-authenticated stream: no credentials in the URL (Issue #863).
      const stream = openCookieSseStream({
        url: `${API_URL}/payments/stream`,
        events: ['payment', 'payment.confirmed', 'payment.updated'],
        lastEventId: lastEventIdRef.current,
        onOpen: () => {
          setConnectionStatus('connected');
          setIsPolling(false);
          reconnectDelayRef.current = INITIAL_RECONNECT_DELAY;
        },
        onEvent: ({ event, id, data }) => {
          if (id) lastEventIdRef.current = id;
          let payload = data;
          try {
            payload = JSON.parse(data);
          } catch {
            /* ignore malformed payload */
          }
          handlePaymentEvent(payload);
        },
        onError: ({ status }) => {
          if (streamRef.current) {
            streamRef.current.close();
            streamRef.current = null;
          }

          // Auth failure handling: an expired/invalid cookie session must not
          // trigger an endless reconnect loop — degrade to cookie-based polling.
          if (status === 401 || status === 403) {
            authFailedRef.current = true;
            setConnectionStatus('disconnected');
            startPolling();
            return;
          }

          setConnectionStatus('reconnecting');
          const nextDelay = reconnectDelayRef.current;
          reconnectDelayRef.current = Math.min(nextDelay * 2, MAX_RECONNECT_DELAY);
          reconnectTimeoutRef.current = setTimeout(connect, nextDelay);
        },
      });
      streamRef.current = stream;
      setConnectionStatus('reconnecting');
    } catch {
      startPolling();
    }
  }, [enabled, schoolId, handlePaymentEvent, startPolling]);

  useEffect(() => {
    authFailedRef.current = false;
    lastEventIdRef.current = null;

    if (!enabled) {
      setConnectionStatus('disconnected');
      return;
    }

    connect();

    return () => {
      if (streamRef.current) {
        streamRef.current.close();
        streamRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [enabled, connect]);

  return {
    connectionStatus,
    isPolling,
    toast,
    dismissToast,
    lastUpdatedPayment,
  };
}

export default usePaymentStream;
