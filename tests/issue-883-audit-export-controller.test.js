'use strict';

const mockStreamAuditLogs = jest.fn();

jest.mock('../backend/src/services/auditService', () => ({
  getAuditLogs: jest.fn(),
  getRecentAuditLogs: jest.fn(),
  verifyAuditChain: jest.fn(),
  exportAuditLogs: jest.fn(),
  streamAuditLogs: (...args) => mockStreamAuditLogs(...args),
}));

const { exportAuditLogsEndpoint } = require('../backend/src/controllers/auditController');

function makeRes() {
  const res = {
    headersSent: false,
    setHeader: jest.fn(),
    write: jest.fn().mockReturnValue(true),
    end: jest.fn(),
    addTrailers: jest.fn(),
    once: jest.fn(),
    removeListener: jest.fn(),
  };
  return res;
}

function makeReq(query = {}) {
  return { schoolId: 'SCH-1', query };
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('streams NDJSON chunks and records success metadata', async () => {
  mockStreamAuditLogs.mockImplementation(async function* () {
    yield { _id: '1', action: 'student_create' };
    yield { _id: '2', action: 'fee_create' };
  });
  const res = makeRes();

  await exportAuditLogsEndpoint(makeReq({ format: 'json' }), res, jest.fn());

  expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/x-ndjson');
  expect(res.write.mock.calls.map(([chunk]) => chunk)).toEqual([
    '{"_id":"1","action":"student_create"}\n',
    '{"_id":"2","action":"fee_create"}\n',
  ]);
  expect(res.addTrailers).toHaveBeenCalledWith({
    'X-Export-Status': 'success',
    'X-Export-Row-Count': '2',
  });
  expect(res.end).toHaveBeenCalled();
});

test('waits for drain before writing the next chunk', async () => {
  mockStreamAuditLogs.mockImplementation(async function* () {
    yield { _id: '1' };
    yield { _id: '2' };
  });
  const res = makeRes();
  res.write.mockReturnValueOnce(false).mockReturnValue(true);
  res.once.mockImplementation((event, callback) => {
    if (event === 'drain') setImmediate(callback);
  });

  await exportAuditLogsEndpoint(makeReq({ format: 'json' }), res, jest.fn());

  expect(res.once).toHaveBeenCalledWith('drain', expect.any(Function));
  expect(res.write).toHaveBeenCalledTimes(2);
});

test('emits partial-success metadata when a stream fails', async () => {
  mockStreamAuditLogs.mockImplementation(async function* () {
    yield { _id: '1' };
    throw Object.assign(new Error('cursor failed'), { code: 'CURSOR_FAILED' });
  });
  const res = makeRes();

  await exportAuditLogsEndpoint(makeReq({ format: 'json' }), res, jest.fn());

  expect(res.write).toHaveBeenCalledWith(
    '{"type":"export_metadata","status":"partial","rows":1,"error":"CURSOR_FAILED"}\n',
  );
  expect(res.addTrailers).toHaveBeenCalledWith({
    'X-Export-Status': 'partial',
    'X-Export-Row-Count': '1',
    'X-Export-Error': 'CURSOR_FAILED',
  });
});
