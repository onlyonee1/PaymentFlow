/**
 * @jest-environment jsdom
 */
'use strict';

import { renderHook, act } from '@testing-library/react';
import {
  usePaymentStream,
  DEFAULT_POLL_INTERVAL,
  INITIAL_RECONNECT_DELAY,
} from '../frontend/src/hooks/usePaymentStream';

/**
 * Issue #863 — the browser payment stream authenticates with the httpOnly
 * session cookie over a fetch-based reader, keeps credentials out of the URL,
 * resumes via Last-Event-ID and degrades to cookie-based polling on auth
 * failure. EventSource is intentionally no longer used.
 */

const STREAM_URL = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'}/payments/stream`;
const POLL_URL = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'}/payments/pending?schoolId=SCH001`;

describe('usePaymentStream — cookie-authenticated SSE', () => {
  let fetchMock;
  let originalFetch;

  const encoder = new TextEncoder();

  const streamResponse = (chunks, { status = 200, ok = true } = {}) => ({
    ok,
    status,
    body: {
      getReader() {
        const queue = chunks.map((c) => encoder.encode(c));
        return {
          read: async () =>
            queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined },
        };
      },
    },
  });

  const streamCalls = () =>
    fetchMock.mock.calls.filter(([url]) => String(url).includes('/payments/stream'));
  const pollCalls = () =>
    fetchMock.mock.calls.filter(([url]) => String(url).includes('/payments/pending'));

  const respond = (impl) => {
    fetchMock.mockImplementation(async (url, options) => {
      if (String(url).includes('/payments/pending')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ payments: [{ txHash: 'tx123', status: 'pending' }] }),
        };
      }
      return impl(url, options);
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    originalFetch = global.fetch;
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    localStorage.setItem('schoolId', 'SCH001');
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    global.fetch = originalFetch;
    localStorage.clear();
  });

  it('connects with cookie credentials and no query parameters in the URL', async () => {
    respond(() => streamResponse(['event: payment\nid: 1\ndata: {"txHash":"tx1","status":"pending"}\n\n']));

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });

    expect(streamCalls()).toHaveLength(1);
    const [url, options] = streamCalls()[0];
    expect(String(url)).toBe(STREAM_URL);
    expect(String(url)).not.toMatch(/[?&](schoolId|token)=/);
    expect(options.credentials).toBe('include');
    expect(options.headers.Accept).toBe('text/event-stream');

    expect(result.current.connectionStatus).toBe('connected');
    expect(result.current.isPolling).toBe(false);
    expect(result.current.lastUpdatedPayment).toMatchObject({ txHash: 'tx1' });
  });

  it('delivers payment events, fires the confirmed toast and calls onConfirmed', async () => {
    respond(() => streamResponse([
      'event: payment\nid: 3\ndata: {"txHash":"0xabc","status":"submitted","amount":"100"}\n\n',
      'event: payment\nid: 4\ndata: {"txHash":"0xabc123456789","status":"confirmed","amount":"500","assetCode":"USDC"}\n\n',
    ]));

    const onPaymentUpdate = jest.fn();
    const onConfirmed = jest.fn();
    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001', onPaymentUpdate, onConfirmed }));
    });

    expect(onPaymentUpdate).toHaveBeenCalledTimes(2);
    expect(onConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ txHash: '0xabc123456789', status: 'confirmed' })
    );
    expect(result.current.toast.visible).toBe(true);
    expect(result.current.toast.txHash).toBe('0xabc123456789');

    act(() => {
      result.current.dismissToast();
    });
    expect(result.current.toast).toBeNull();
  });

  it('resumes from the last processed frame id on reconnect', async () => {
    let closesStream = true;
    respond(() => streamResponse(closesStream
      ? ['event: payment\nid: 9\ndata: {"txHash":"tx9","status":"pending"}\n\n']
      : ['event: payment\nid: 10\ndata: {"txHash":"tx10","status":"confirmed"}\n\n']));

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });
    expect(result.current.connectionStatus).toBe('connected');

    // First stream ends (server close) — reconnect with exponential backoff.
    await act(async () => {
      jest.advanceTimersByTime(INITIAL_RECONNECT_DELAY);
    });
    expect(streamCalls()).toHaveLength(2);

    closesStream = false;
    await act(async () => {
      jest.advanceTimersByTime(0);
    });

    // The reconnecting request carries the resume header for frame id 9.
    const resumeOptions = streamCalls()[1][1];
    expect(resumeOptions.headers['Last-Event-ID']).toBe('9');
  });

  it('backs off exponentially across repeated stream drops', async () => {
    respond(() => streamResponse(['event: payment\nid: 1\ndata: {"status":"pending"}\n\n']));

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });
    expect(result.current.connectionStatus).toBe('connected');

    await act(async () => { jest.advanceTimersByTime(INITIAL_RECONNECT_DELAY); });
    expect(streamCalls()).toHaveLength(2);

    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(streamCalls()).toHaveLength(2);

    await act(async () => { jest.advanceTimersByTime(500); });
    expect(streamCalls()).toHaveLength(3);
  });

  it('stops reconnecting and falls back to cookie-based polling on auth failure', async () => {
    respond(() => streamResponse([], { status: 401, ok: false }));

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });

    expect(result.current.connectionStatus).toBe('disconnected');
    expect(result.current.isPolling).toBe(true);

    // The polling fallback uses the same cookie session and keeps the
    // schoolId in an ordinary (non-stream) request, never in the stream URL.
    expect(pollCalls()).toHaveLength(1);
    expect(String(pollCalls()[0][0])).toBe(POLL_URL);
    expect(pollCalls()[0][1].credentials).toBe('include');

    await act(async () => { jest.advanceTimersByTime(DEFAULT_POLL_INTERVAL); });
    expect(pollCalls()).toHaveLength(2);
    expect(streamCalls()).toHaveLength(1); // no reconnect after 401
  });

  it('falls back to polling when fetch streaming is unavailable', async () => {
    const missingFetch = global.fetch;
    global.fetch = undefined;

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });

    global.fetch = missingFetch;
    expect(result.current.isPolling).toBe(true);
    expect(result.current.connectionStatus).toBe('polling');
  });

  it('closes the stream and clears timers on unmount', async () => {
    respond(() => streamResponse(['event: payment\nid: 1\ndata: {"status":"pending"}\n\n']));

    let result;
    await act(async () => {
      result = renderHook(() => usePaymentStream({ schoolId: 'SCH001' }));
    });
    const { unmount } = result;

    unmount();

    await act(async () => {
      jest.advanceTimersByTime(MAX_RECONNECT_ADVANCE);
    });
    expect(streamCalls()).toHaveLength(1);
  });
});

const MAX_RECONNECT_ADVANCE = 60000;
