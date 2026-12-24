/**
 * useNotificationStream
 *
 * Subscribes to the backend SSE notification stream at
 * GET /api/notifications/events and fires callbacks when the server pushes
 * notification events.
 *
 * The hook reuses the same back-off + MAX_RETRIES strategy as usePaymentEvents:
 *   - Exponential back-off: 1 s → 2 s → … capped at 30 s.
 *   - After MAX_RETRIES consecutive closed-connection errors the status becomes
 *     'failed' and no further reconnect is attempted.
 *
 * @param {object}   options
 * @param {boolean}  [options.enabled=true]      Skip connecting when false.
 * @param {Function} [options.onNotificationCreated]
 *   Called with { notification, unreadCount } when a notification.created event
 *   arrives from the server.
 *
 * @returns {{ connectionStatus: 'connected'|'reconnecting'|'failed' }}
 */
import { useState, useEffect, useRef, useCallback } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
const MAX_RETRIES = 5;

export function useNotificationStream({ enabled = true, onNotificationCreated } = {}) {
  const [connectionStatus, setConnectionStatus] = useState('connected');
  const esRef = useRef(null);
  const retryRef = useRef(null);
  const retryDelayRef = useRef(1000);
  const retryCountRef = useRef(0);
  const onCreatedRef = useRef(onNotificationCreated);

  // Keep the callback ref current without tearing down the stream.
  useEffect(() => {
    onCreatedRef.current = onNotificationCreated;
  }, [onNotificationCreated]);

  const connect = useCallback(() => {
    if (typeof window === 'undefined') return;

    const es = new EventSource(`${API_URL}/notifications/events`, {
      withCredentials: true,
    });
    esRef.current = es;

    es.addEventListener('notification.created', (e) => {
      try {
        const data = JSON.parse(e.data);
        onCreatedRef.current?.(data);
      } catch { /* malformed — ignore */ }
    });

    es.addEventListener('error', () => {
      if (es.readyState === EventSource.CLOSED) {
        esRef.current = null;
        es.close();

        retryCountRef.current += 1;
        if (retryCountRef.current > MAX_RETRIES) {
          setConnectionStatus('failed');
          return;
        }

        setConnectionStatus('reconnecting');
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(delay * 2, 30_000);
        retryRef.current = setTimeout(connect, delay);
      }
    });

    es.addEventListener('open', () => {
      retryDelayRef.current = 1000;
      retryCountRef.current = 0;
      setConnectionStatus('connected');
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return;

    connect();

    return () => {
      clearTimeout(retryRef.current);
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
  }, [enabled, connect]);

  return { connectionStatus };
}
