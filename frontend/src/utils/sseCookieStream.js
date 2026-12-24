/**
 * sseCookieStream.js — cookie-authenticated SSE client for browser streams.
 *
 * Issue #863: the browser payment stream used to authenticate through a query
 * parameter on an EventSource URL, which leaks the credential into access
 * logs, referrer headers and proxy logs. EventSource also cannot send request
 * headers, so it cannot carry the session cookie explicitly nor the
 * `Last-Event-ID` header needed for resume.
 *
 * This module streams `text/event-stream` over `fetch` instead:
 *   - credentials: 'include' sends the httpOnly `admin_token` session cookie,
 *     so no token ever appears in the URL;
 *   - no query parameters are attached to the stream URL;
 *   - on reconnect the last processed frame id is sent as the
 *     `Last-Event-ID` request header, and the server replays missed frames;
 *   - non-2xx responses (e.g. 401/403 after session expiry) are surfaced to
 *     the caller via onError({ status }) so the UI can stop reconnecting and
 *     fall back to polling instead of hammering the API.
 */

/** Parses one SSE frame (block of lines) into { event, id, data }. */
export function parseSseFrame(frameText) {
  const frame = { event: 'message', id: null, data: '' };
  const dataLines = [];
  for (const rawLine of String(frameText || '').split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) frame.event = line.slice(6).trim();
    else if (line.startsWith('id:')) frame.id = line.slice(3).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  frame.data = dataLines.join('\n');
  return frame;
}

/** Splits a raw stream chunk buffer into complete frames plus a remainder. */
export function splitSseFrames(buffer) {
  const parts = String(buffer || '').split('\n\n');
  const remainder = parts.pop() ?? '';
  return { frames: parts, remainder };
}

/**
 * Opens a cookie-authenticated SSE stream.
 *
 * @param {object} options
 * @param {string} options.url - Stream endpoint WITHOUT query parameters.
 * @param {string[]} [options.events] - Event names to subscribe to
 *        (the default 'message' event is always dispatched).
 * @param {(payload: {event: string, id: string|null, data: string}) => void} options.onEvent
 * @param {() => void} [options.onOpen]
 * @param {(err: {status?: number, message?: string}) => void} [options.onError]
 * @param {string|null} [options.lastEventId] - Resume point sent as Last-Event-ID.
 * @returns {{ close: () => void, promise: Promise<void> }}
 */
export function openCookieSseStream({
  url,
  events = [],
  onEvent,
  onOpen,
  onError,
  lastEventId = null,
}) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

  const headers = { Accept: 'text/event-stream' };
  if (lastEventId !== null && lastEventId !== undefined && lastEventId !== '') {
    headers['Last-Event-ID'] = String(lastEventId);
  }

  const listeners = new Set(['message', ...events]);
  const dispatch = (frame) => {
    if (listeners.has(frame.event)) onEvent?.(frame);
  };

  const promise = (async () => {
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
        credentials: 'include',
        redirect: 'error',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
    } catch (err) {
      if (!controller || !controller.signal.aborted) {
        onError?.({ message: err?.message || 'Stream request failed' });
      }
      return;
    }

    if (!response.ok || !response.body) {
      onError?.({ status: response.status, message: `Stream request failed with status ${response.status}` });
      return;
    }

    onOpen?.();

    const reader = response.body.getReader();
    const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
    let buffer = '';

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder ? decoder.decode(value, { stream: true }) : String(value);
        const { frames, remainder } = splitSseFrames(buffer);
        buffer = remainder;
        for (const frameText of frames) {
          const frame = parseSseFrame(frameText);
          if (frame.event === 'message' && !frame.data && frame.id === null) continue;
          dispatch(frame);
        }
      }
      onError?.({ message: 'Stream closed by server' });
    } catch (err) {
      if (!controller || !controller.signal.aborted) {
        onError?.({ message: err?.message || 'Stream read failed' });
      }
    }
  })();

  return {
    promise,
    close() {
      if (controller) controller.abort();
    },
  };
}

export default openCookieSseStream;
