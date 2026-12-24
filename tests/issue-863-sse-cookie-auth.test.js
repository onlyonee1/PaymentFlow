'use strict';

/**
 * Issue #863 — SSE frame identity and resume replay.
 *
 * Every emitted frame carries an `id:` line so browser clients can resume
 * after a drop, and the service buffers recent frames per school so a
 * reconnect presenting `Last-Event-ID` receives what it missed before live
 * traffic resumes.
 */

const sseService = require('../backend/src/services/sseService');

function makeMockRes() {
  const listeners = {};
  return {
    write: jest.fn(),
    on(event, cb) { listeners[event] = cb; },
    simulateClose() { if (listeners.close) listeners.close(); },
  };
}

afterEach(() => {
  sseService._resetForTesting();
});

describe('SSE frame ids (#863)', () => {
  test('emit writes an id line after the event name and before the data payload', () => {
    const res = makeMockRes();
    sseService.addClient('SCH-RESUME', res);

    sseService.emit('SCH-RESUME', 'payment', { amount: 100 });

    const written = res.write.mock.calls[0][0];
    expect(written).toMatch(/^event: payment\n/);
    expect(written).toMatch(/^event: payment\nid: 1\ndata: {"amount":100}\n\n$/);

    sseService.removeClient('SCH-RESUME', res);
  });

  test('per-school sequences increase monotonically across emissions', () => {
    const resA = makeMockRes();
    sseService.addClient('SCH-SEQ', resA);

    sseService.emit('SCH-SEQ', 'payment', { n: 1 });
    sseService.emit('SCH-SEQ', 'payment.updated', { n: 2 });

    expect(sseService._lastEventId('SCH-SEQ')).toBe(2);
    expect(sseService._bufferedEventIds('SCH-SEQ')).toEqual([1, 2]);
    // Other schools are unaffected.
    expect(sseService._lastEventId('SCH-OTHER')).toBe(0);

    sseService.removeClient('SCH-SEQ', resA);
  });
});

describe('SSE resume replay (#863)', () => {
  test('a reconnecting client with Last-Event-ID receives only the frames it missed', () => {
    const dropped = makeMockRes();
    sseService.addClient('SCH-REPLAY', dropped);

    sseService.emit('SCH-REPLAY', 'payment', { n: 1 });
    sseService.emit('SCH-REPLAY', 'payment', { n: 2 });

    dropped.simulateClose();
    // Client is offline for the third frame.
    sseService.emit('SCH-REPLAY', 'payment', { n: 3 });

    const resumed = makeMockRes();
    sseService.addClient('SCH-REPLAY', resumed, 2);

    const replayWrites = resumed.write.mock.calls.map((c) => c[0]);
    expect(replayedPayments(replayWrites)).toEqual([{ n: 3 }]);

    // Live traffic continues after the replay burst.
    sseService.emit('SCH-REPLAY', 'payment', { n: 4 });
    const allWrites = resumed.write.mock.calls.map((c) => c[0]);
    expect(replayedPayments(allWrites)).toEqual([{ n: 3 }, { n: 4 }]);

    sseService.removeClient('SCH-REPLAY', resumed);
  });

  test('a fresh client without Last-Event-ID receives live frames only', () => {
    sseService.emit('SCH-FRESH', 'payment', { n: 1 });

    const fresh = makeMockRes();
    sseService.addClient('SCH-FRESH', fresh);

    expect(fresh.write).not.toHaveBeenCalled();

    sseService.emit('SCH-FRESH', 'payment', { n: 2 });
    expect(replayedPayments(fresh.write.mock.calls.map((c) => c[0]))).toEqual([{ n: 2 }]);

    sseService.removeClient('SCH-FRESH', fresh);
  });

  test('replay ids remain ordered and live frames follow them', () => {
    const res = makeMockRes();
    sseService.emit('SCH-ORDER', 'payment', { n: 1 });
    sseService.emit('SCH-ORDER', 'payment', { n: 2 });

    const client = makeMockRes();
    sseService.addClient('SCH-ORDER', client, 1);

    const writes = client.write.mock.calls.map((c) => c[0]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatch(/id: 2/);

    sseService.removeClient('SCH-ORDER', client);
  });
});

describe('SSE replay buffer bounds (#863)', () => {
  test('the per-school buffer keeps only the most recent frames', () => {
    jest.isolateModules(() => {
      process.env.SSE_MAX_BUFFERED_EVENTS = '3';
      let bounded;
      try {
        bounded = require('../backend/src/services/sseService');
        for (let i = 1; i <= 5; i++) bounded.emit('SCH-CAP', 'payment', { n: i });
        expect(bounded._bufferedEventIds('SCH-CAP')).toEqual([3, 4, 5]);
        expect(bounded._lastEventId('SCH-CAP')).toBe(5);
        bounded._resetForTesting();
      } finally {
        delete process.env.SSE_MAX_BUFFERED_EVENTS;
      }
    });
  });
});

/** Extracts payment payloads from raw SSE frame writes. */
function replayedPayments(writes) {
  return writes
    .filter((w) => /^event: payment\n/.test(w))
    .map((w) => JSON.parse(w.match(/^data: (.+)$/m)[1]));
}
