'use strict';

jest.mock('../backend/src/utils/logger', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  child: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

let mockFind;

jest.mock('../backend/src/models/auditLogModel', () => ({
  find: (...args) => mockFind(...args),
  findOne: jest.fn(),
}));

const { streamAuditLogs, MAX_EXPORT_ROWS } = require('../backend/src/services/auditService');
const { auditExport } = require('../backend/src/middleware/schemas/routeQuerySchemas');

function makeCursor(rows) {
  const chain = {
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    cursor: jest.fn().mockReturnValue({
      async *[Symbol.asyncIterator]() {
        for (const row of rows) yield row;
      },
    }),
  };
  return chain;
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('streams rows from the Mongoose cursor without buffering', async () => {
  const rows = [{ _id: '1' }, { _id: '2' }];
  const chain = makeCursor(rows);
  mockFind = jest.fn(() => chain);

  const yielded = [];
  for await (const row of streamAuditLogs({ schoolId: 'SCH-1', limit: 2 })) {
    yielded.push(row);
  }

  expect(yielded).toEqual(rows);
  expect(chain.limit).toHaveBeenCalledWith(2);
  expect(chain.cursor).toHaveBeenCalledWith({ batchSize: 500 });
});

test('rejects row limits above the request cap', async () => {
  mockFind = jest.fn();

  await expect(streamAuditLogs({
    schoolId: 'SCH-1',
    limit: MAX_EXPORT_ROWS + 1,
  }).next()).rejects.toMatchObject({ code: 'ROW_LIMIT_EXCEEDED' });
  expect(mockFind).not.toHaveBeenCalled();
});

test.each([
  [
    { startDate: '2026-02-02', endDate: '2026-02-01' },
    'INVALID_DATE_RANGE',
  ],
  [
    { startDate: '2026-01-01', endDate: '2027-12-31' },
    'RANGE_TOO_LARGE',
  ],
])('rejects invalid export span with a documented code', async (filters, code) => {
  mockFind = jest.fn();

  await expect(streamAuditLogs({ schoolId: 'SCH-1', ...filters }).next())
    .rejects.toMatchObject({ code });
  expect(mockFind).not.toHaveBeenCalled();
});

test.each([
  [{ limit: MAX_EXPORT_ROWS + 1 }, 'ROW_LIMIT_EXCEEDED'],
  [
    { startDate: '2026-01-01', endDate: '2027-12-31' },
    'RANGE_TOO_LARGE',
  ],
])('documents request-bound error codes', (query, code) => {
  const { error } = auditExport.validate(query);

  expect(error.details[0].context.code).toBe(code);
});
