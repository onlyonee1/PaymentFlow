import { useState, useEffect, useRef, useCallback } from 'react';
import { openCookieSseStream } from '../utils/sseCookieStream';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

// After this many consecutive closed-connection errors we stop retrying and
// surface a 'failed' status so the UI can prompt the user to refresh.
const MAX_RETRIES = 5;

/**
 * usePaymentEvents
 *
 * Connects to the backend SSE endpoint and surfaces:
 *   - `degraded`          (boolean) — true when the backend has signalled that
 *                                      Redis pub/sub is unavailable (Issue #1054).
 *   - `connectionStatus`  (string)  — 'connected' | 'reconnecting' | 'failed'.
 *                                      'reconnecting' while back-off retries are
 *                                      in flight; 'failed' after MAX_RETRIES
 *                                      consecutive failures with no successful open.
 *   - `onEvent`           (function) — optional per-event callback, receives (type, data).
 *
 * Issue #863 — the stream is opened with the cookie-authenticated fetch client
 * (`frontend/src/utils/sseCookieStream.js`): the httpOnly session cookie
 * authenticates the request, the URL carries no query parameters, and a
 * reconnect sends `Last-Event-ID` so missed frames are replayed by the server.
 *
 * The hook handles:
 *   - Automatic reconnect with exponential back-off (1 s → 2 s → … → 30 s cap).
 *   - After MAX_RETRIES the connection is abandoned and status becomes 'failed'.
 *   - Resetting the degraded flag on an `sse.recovered` event.
 *   - Cleanup on unmount.
 *
 * @param {object}   options
 * @param {boolean}  [options.enabled=true]  - Set false to skip connecting (e.g. unauthenticated pages).
 * @param {Function} [options.onEvent]        - Called with (eventType, data) for every non-system event.
 * @returns {{ degraded: boolean, connectionStatus: 'connected'|'reconnecting'|'failed' }}
 *
 * @see usePendingPaymentPoller for polling-based updates when SSE is unavailable.
 */
export function usePaymentEvents({ enabled = true, onEvent } = {}) {
  const [degraded, setDegraded] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('connected');
  const streamRef = useRef(null);
  const retryRef = useRef(null);
  const retryDelayRef = useRef(1000);
  const retryCountRef = useRef(0);
  const lastEventIdRef = useRef(null);
  const onEventRef = useRef(onEvent);

  // Keep the callback ref current without re-connecting the stream.
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const connect = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (typeof fetch !== 'function') return;

    const schoolId = localStorage.getItem('schoolId');
    if (!schoolId) return;

    const stream = openCookieSseStream({
      url: `${API_URL}/payments/events`,
      events: ['payment', 'dispute.created', 'dispute.updated', 'sse.degraded', 'sse.recovered'],
      lastEventId: lastEventIdRef.current,
      onOpen: () => {
        retryDelayRef.current = 1000;
        retryCountRef.current = 0;
        setConnectionStatus('connected');
      },
      onEvent: ({ event, id, data }) => {
        if (id) lastEventIdRef.current = id;
        if (event === 'sse.degraded') {
          setDegraded(true);
          return;
        }
        if (event === 'sse.recovered') {
          setDegraded(false);
          return;
        }
        let payload = data;
        try {
          payload = JSON.parse(data);
        } catch { /* malformed — ignore */ }
        onEventRef.current?.(event, payload);
      },
      onError: ({ status }) => {
        if (streamRef.current) {
          streamRef.current.close();
          streamRef.current = null;
        }

        // Auth failures (401/403) are terminal for this session: stop retrying
        // and let the caller surface the signed-out state.
        if (status === 401 || status === 403) {
          setConnectionStatus('failed');
          return;
        }

        retryCountRef.current += 1;

        if (retryCountRef.current > MAX_RETRIES) {
          // Give up — tell the UI to prompt the user to refresh.
          setConnectionStatus('failed');
          return;
        }

        setConnectionStatus('reconnecting');
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(delay * 2, 30000);
        retryRef.current = setTimeout(connect, delay);
      },
    });
    streamRef.current = stream;
  }, []);

  useEffect(() => {
    if (!enabled) return;

    connect();

    return () => {
      clearTimeout(retryRef.current);
      if (streamRef.current) {
        streamRef.current.close();
        streamRef.current = null;
      }
    };
  }, [enabled, connect]);

  return { degraded, connectionStatus };
}
