'use strict';

/**
 * Issue #863 — the SSE stream controller reads `Last-Event-ID` from the
 * reconnecting browser client and hands it to the stream service so missed
 * frames are replayed before live traffic.
 */

process.env.MONGO_URI = 'mongodb://localhost:27017/test';
process.env.JWT_SECRET = 'test-jwt-secret-1234567890abcdef';
process.env.SCHOOL_WALLET_ADDRESS = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

jest.mock('../backend/src/services/sseService', () => {
  const state = { addClient: jest.fn(), removeClient: jest.fn() };
  return {
    __esModule: false,
    addClient: state.addClient,
    removeClient: state.removeClient,
    emit: jest.fn(),
    getStats: jest.fn(() => ({ schools: 0, connections: 0 })),
    close: jest.fn(),
    closeAll: jest.fn(),
    isRedisHealthy: jest.fn(() => true),
    __state: state,
  };
});

const { streamPaymentEvents } = require('../backend/src/controllers/paymentAdminController');
const sseMock = require('../backend/src/services/sseService');

function makeReq(headers = {}) {
  const listeners = {};
  return {
    schoolId: 'SCH-123',
    headers,
    on(event, cb) { listeners[event] = cb; },
    triggerClose() { if (listeners.close) listeners.close(); },
  };
}

function makeRes() {
  const headers = {};
  return {
    headers,
    setHeader: jest.fn((name, value) => { headers[name] = value; }),
    flushHeaders: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('streamPaymentEvents — cookie stream + resume (#863)', () => {
  test('sets stream headers including proxy-buffering control', () => {
    const req = makeReq({});
    const res = makeRes();
    sseMock.addClient.mockReturnValue(true);

    streamPaymentEvents(req, res);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store, no-transform');
    expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');
    expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');
    expect(res.flushHeaders).toHaveBeenCalled();
  });

  test('passes the Last-Event-ID header as the resume point', () => {
    const req = makeReq({ 'last-event-id': '9' });
    const res = makeRes();
    sseMock.addClient.mockReturnValue(true);

    streamPaymentEvents(req, res);

    expect(sseMock.addClient).toHaveBeenCalledWith('SCH-123', res, 9);
    expect(res.write).not.toHaveBeenCalledWith(expect.stringContaining('too_many_connections'));
  });

  test('passes null when no resume header is present', () => {
    const req = makeReq({});
    const res = makeRes();
    sseMock.addClient.mockReturnValue(true);

    streamPaymentEvents(req, res);

    expect(sseMock.addClient).toHaveBeenCalledWith('SCH-123', res, null);
  });

  test('tolerates a non-numeric Last-Event-ID header', () => {
    const req = makeReq({ 'last-event-id': 'not-a-number' });
    const res = makeRes();
    sseMock.addClient.mockReturnValue(true);

    streamPaymentEvents(req, res);

    expect(sseMock.addClient).toHaveBeenCalledWith('SCH-123', res, null);
  });

  test('rejects the connection with an error frame when the school cap is hit', () => {
    const req = makeReq({ 'last-event-id': '4' });
    const res = makeRes();
    sseMock.addClient.mockReturnValue(false);

    streamPaymentEvents(req, res);

    expect(res.write).toHaveBeenCalledWith('event: error\ndata: {"error":"too_many_connections"}\n\n');
    expect(res.end).toHaveBeenCalled();
    expect(sseMock.removeClient).not.toHaveBeenCalled();
  });

  test('unregisters the client when the connection closes', () => {
    const req = makeReq({});
    const res = makeRes();
    sseMock.addClient.mockReturnValue(true);

    streamPaymentEvents(req, res);

    req.triggerClose();

    expect(sseMock.removeClient).toHaveBeenCalledWith('SCH-123', res);
  });
});

describe('payment stream routes stay behind school auth (#863)', () => {
  const fs = require('fs');
  const path = require('path');

  const ROUTES = path.resolve(__dirname, '../backend/src/routes/paymentRoutes.js');

  test('the browser stream endpoint is mounted behind requireSchoolAuth', () => {
    const src = fs.readFileSync(ROUTES, 'utf8');
    expect(src).toMatch(/router\.get\("\/stream",\s*requireSchoolAuth\(\),\s*streamPaymentEvents\)/);
  });

  test('query-param authentication is gone from the browser stream path', () => {
    const streamHook = fs.readFileSync(
      path.resolve(__dirname, '../frontend/src/hooks/usePaymentStream.js'),
      'utf8'
    );
    expect(streamHook).not.toMatch(/payments\/stream\?/);
    expect(streamHook).toMatch(/credentials:\s*'include'/);
    expect(streamHook).toMatch(/Last-Event-ID|lastEventId/);
    expect(streamHook).toMatch(/openCookieSseStream/);
  });

  test('no frontend stream URL embeds schoolId or a token', () => {
    const frontendRoot = path.resolve(__dirname, '../frontend/src');
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|jsx)$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          if (/payments\/(stream|events)\?/.test(src)) offenders.push(path.relative(frontendRoot, full));
        }
      }
    };
    walk(frontendRoot);
    expect(offenders).toEqual([]);
  });
});
