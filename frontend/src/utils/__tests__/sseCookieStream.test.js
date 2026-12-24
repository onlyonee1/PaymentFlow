/**
 * @jest-environment jsdom
 */
'use strict';

import {
  parseSseFrame,
  splitSseFrames,
  openCookieSseStream,
} from '../sseCookieStream';

describe('parseSseFrame', () => {
  it('parses event, id and data lines in wire order', () => {
    const frame = parseSseFrame('event: payment\nid: 42\ndata: {"txHash":"abc"}');
    expect(frame.event).toBe('payment');
    expect(frame.id).toBe('42');
    expect(frame.data).toBe('{"txHash":"abc"}');
  });

  it('joins multi-line data payloads and ignores comments', () => {
    const frame = parseSseFrame(': heartbeat\nevent: payment.updated\nid: 7\ndata: line one\ndata: line two');
    expect(frame.event).toBe('payment.updated');
    expect(frame.id).toBe('7');
    expect(frame.data).toBe('line one\nline two');
  });

  it('defaults to the message event with no id', () => {
    const frame = parseSseFrame('data: hello');
    expect(frame.event).toBe('message');
    expect(frame.id).toBeNull();
    expect(frame.data).toBe('hello');
  });

  it('tolerates empty frames', () => {
    const frame = parseSseFrame('');
    expect(frame.event).toBe('message');
    expect(frame.data).toBe('');
  });
});

describe('splitSseFrames', () => {
  it('returns complete frames and keeps the partial remainder buffered', () => {
    const { frames, remainder } = splitSseFrames('event: a\ndata: 1\n\nevent: b\ndata: 2\n\nevent: c\n');
    expect(frames).toEqual(['event: a\ndata: 1', 'event: b\ndata: 2']);
    expect(remainder).toBe('event: c\n');
  });
});

describe('openCookieSseStream', () => {
  const originalFetch = global.fetch;
  let fetchMock;

  const streamResponse = (chunks, { status = 200, ok = true } = {}) => {
    const encoder = new TextEncoder();
    const queue = chunks.map((c) => encoder.encode(c));
    return {
      ok,
      status,
      body: {
        getReader() {
          return {
            read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined }),
          };
        },
      },
    };
  };

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('authenticates with the session cookie and keeps the URL free of credentials', async () => {
    fetchMock.mockResolvedValue(streamResponse(['event: payment\ndata: {}\n\n']));

    const stream = openCookieSseStream({
      url: '/api/payments/stream',
      events: ['payment'],
      onEvent: jest.fn(),
    });

    await stream.promise;

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/payments/stream',
      expect.objectContaining({
        credentials: 'include',
        headers: expect.objectContaining({ Accept: 'text/event-stream' }),
      })
    );
    const calledUrl = fetchMock.mock.calls[0][0];
    expect(calledUrl).not.toMatch(/[?&](token|schoolId)=/);
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Last-Event-ID');
  });

  it('sends Last-Event-ID when resuming a previous stream', async () => {
    fetchMock.mockResolvedValue(streamResponse(['event: payment\ndata: {}\n\n']));

    const stream = openCookieSseStream({
      url: '/api/payments/stream',
      lastEventId: '17',
      onEvent: jest.fn(),
    });
    await stream.promise;

    expect(fetchMock.mock.calls[0][1].headers['Last-Event-ID']).toBe('17');
  });

  it('dispatches framed events with their ids', async () => {
    fetchMock.mockResolvedValue(streamResponse([
      'event: payment\nid: 5\ndata: {"txHash":"tx1"}\n\n',
      'event: payment.confirmed\nid: 6\ndata: {"txHash":"tx2"}\n\n',
    ]));
    const onEvent = jest.fn();

    const stream = openCookieSseStream({
      url: '/api/payments/stream',
      events: ['payment', 'payment.confirmed'],
      onEvent,
    });
    await stream.promise;

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent.mock.calls[0][0]).toMatchObject({ event: 'payment', id: '5', data: '{"txHash":"tx1"}' });
    expect(onEvent.mock.calls[1][0]).toMatchObject({ event: 'payment.confirmed', id: '6' });
  });

  it('reports auth failures with the response status', async () => {
    fetchMock.mockResolvedValue(streamResponse([], { status: 401, ok: false }));
    const onError = jest.fn();

    const stream = openCookieSseStream({ url: '/api/payments/stream', onError });
    await stream.promise;

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
  });

  it('reports transport errors without a status', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const onError = jest.fn();

    const stream = openCookieSseStream({ url: '/api/payments/stream', onError });
    await stream.promise;

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' }));
  });

  it('aborts the underlying request on close', async () => {
    fetchMock.mockResolvedValue(streamResponse(['event: payment\ndata: {}\n\n']));

    const stream = openCookieSseStream({ url: '/api/payments/stream', onEvent: jest.fn() });
    stream.close();
    await stream.promise.catch(() => undefined);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
