'use strict';

const mockUpdate = jest.fn().mockResolvedValue({ matchedCount: 1 });
jest.mock('../backend/src/models/importJobModel', () => ({
  findOne: () => ({ lean: async () => ({ status: 'pending' }) }),
  updateOne: (...args) => mockUpdate(...args),
}));
jest.mock('../backend/src/models/studentModel', () => ({
  countDocuments: async () => 0,
  find: () => ({ select: () => ({ lean: async () => [{ studentId: 'dup' }] }) }),
}));
jest.mock('../backend/src/models/feeStructureModel', () => ({
  find: () => ({ lean: async () => [] }),
}));
jest.mock('../backend/src/models/schoolModel', () => ({
  findOne: () => ({ lean: async () => ({ isActive: true }) }),
}));
jest.mock('../backend/src/services/studentQuotaService', () => ({
  withStudentQuotaLock: (_, work) => work(), studentLimit: () => 100,
}));
jest.mock('../backend/src/queue/studentImportQueue', () => ({}));
jest.mock('../backend/src/utils/logger', () => ({ error: jest.fn() }));
jest.mock('../backend/src/cache', () => ({ del: jest.fn(), KEYS: { studentsAll: () => 'all' } }));
jest.mock('mongoose', () => ({
  connection: {},
  mongo: {
    ObjectId: class {},
    GridFSBucket: class {
      openDownloadStream() {
        return require('stream').Readable.from([Buffer.from(
          'studentId,name,class,parentEmail\ndup,A,B,private@example.org\nabc,A,C,\nxyz,,D,\n'
        )]);
      }
      async delete() {}
    },
  },
  startSession: async () => ({ withTransaction: work => work(), endSession: jest.fn() }),
}), { virtual: true });

const { processStudentImport } = require('../backend/src/services/studentImportQueueService');

it('persists category counts and safe CSV details in the same batch update', async () => {
  await processStudentImport({ data: { jobId: 'job', schoolId: 'school', fileId: 'file' } });
  const update = mockUpdate.mock.calls.find(([, change]) => change.$inc)[1];
  expect(update.$inc).toEqual({
    processedRows: 3, failedRows: 3, createdRows: 0,
    'failuresByCategory.duplicate': 1, 'failuresByCategory.fee': 1, 'failuresByCategory.validation': 1,
  });
  expect(update.$push.errors.$each).toMatchObject([
    { row: 2, field: 'studentId', rawValue: 'dup' },
    { row: 3, field: 'class', rawValue: 'C' },
    { row: 4, field: 'name', rawValue: '[REDACTED]' },
  ]);
  expect(JSON.stringify(update)).not.toContain('private@example.org');
});
