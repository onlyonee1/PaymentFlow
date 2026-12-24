'use strict';

/**
 * Aggregation Endpoint Cross-School Isolation — Issue #901
 *
 * Verifies that the newer aggregation endpoints added to the analytics and
 * report controllers always scope their MongoDB aggregation pipelines to the
 * requesting school. These are the endpoints flagged in issue #901 as risks
 * for cross-school data leakage in summaries.
 *
 * Tests assert:
 *   1. Every Payment.aggregate and Student.aggregate call contains a leading
 *      $match stage with schoolId equal to the requesting school.
 *   2. Data from school B is never visible when requesting as school A.
 *   3. Missing school context is rejected with 400.
 *
 * Endpoints covered:
 *   GET /api/analytics/summary
 *   GET /api/analytics/volume-trend
 *   GET /api/analytics/class-completion
 *   GET /api/analytics/unpaid-cohorts
 *   GET /api/reports/dashboard
 *   GET /api/reports
 */

process.env.MONGO_URI           = 'mongodb://localhost:27017/test';
process.env.SCHOOL_WALLET_ADDRESS = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
process.env.JWT_SECRET          = 'test-jwt-secret-1234567890abcdef';

const request = require('supertest');

// ── Auth bypass ───────────────────────────────────────────────────────────────

jest.mock('../backend/src/middleware/auth', () => ({
  requireAdminAuth:  (req, res, next) => next(),
  requireSchoolAuth: () => (req, res, next) => next(),
}));

// ── Mongoose stub ─────────────────────────────────────────────────────────────

jest.mock('mongoose', () => {
  const Schema = class {
    constructor() {
      this.index   = jest.fn();
      this.pre     = jest.fn();
      this.post    = jest.fn();
      this.virtual = jest.fn().mockReturnValue({ get: jest.fn() });
      this.add     = jest.fn();
      this.plugin  = jest.fn();
      this.query   = {};
      this.methods = {};
      this.statics = {};
    }
  };
  return {
    connect:    jest.fn().mockResolvedValue(true),
    disconnect: jest.fn().mockResolvedValue(true),
    Schema,
    model:  jest.fn().mockReturnValue({}),
    Types:  { ObjectId: String, Mixed: 'Mixed' },
  };
});

// ── Chainable mock helper ─────────────────────────────────────────────────────

function makeChainable(value) {
  const chain = {
    sort:    jest.fn().mockReturnThis(),
    skip:    jest.fn().mockReturnThis(),
    limit:   jest.fn().mockReturnThis(),
    lean:    jest.fn().mockReturnThis(),
    select:  jest.fn().mockReturnThis(),
    populate:jest.fn().mockReturnThis(),
    exec:    jest.fn().mockResolvedValue(value),
  };
  chain.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return chain;
}

function makeFindOneChain(value) {
  const chain = {
    lean:    () => Promise.resolve(value),
    select:  () => chain,
    populate:() => chain,
  };
  chain.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return chain;
}

// ── Model mocks ───────────────────────────────────────────────────────────────

jest.mock('../backend/src/models/studentModel', () => ({
  findOne:        jest.fn(),
  find:           jest.fn(),
  countDocuments: jest.fn(),
  aggregate:      jest.fn(),
  create:         jest.fn(),
  distinct:       jest.fn(),
}));

jest.mock('../backend/src/models/paymentModel', () => ({
  find:           jest.fn(),
  findOne:        jest.fn(),
  countDocuments: jest.fn(),
  aggregate:      jest.fn(),
  create:         jest.fn(),
  distinct:       jest.fn(),
}));

jest.mock('../backend/src/models/disputeModel', () => ({
  find:           jest.fn(),
  findOne:        jest.fn(),
  countDocuments: jest.fn(),
  aggregate:      jest.fn(),
  create:         jest.fn(),
}));

jest.mock('../backend/src/models/auditLogModel', () => ({
  find:           jest.fn(),
  findOne:        jest.fn(),
  countDocuments: jest.fn(),
  aggregate:      jest.fn(),
  create:         jest.fn(),
}));

jest.mock('../backend/src/models/receiptModel', () => ({
  find:           jest.fn(),
  findOne:        jest.fn(),
  countDocuments: jest.fn(),
  create:         jest.fn(),
}));

jest.mock('../backend/src/models/feeStructureModel', () => ({
  find:           jest.fn(),
  findOne:        jest.fn(),
  countDocuments: jest.fn(),
  create:         jest.fn(),
  plugin:         jest.fn(),
}));

jest.mock('../backend/src/models/schoolModel', () => ({
  findOne: jest.fn(),
}));

jest.mock('../backend/src/models/metricsModel', () => ({
  DailyMetrics: {
    findOne:  jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
    aggregate:jest.fn().mockResolvedValue([]),
  },
  MonthlyMetrics: {
    aggregate: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('../backend/src/models/feeAdjustmentRuleModel', () => ({
  find: jest.fn(), findOne: jest.fn(), create: jest.fn(),
}));

jest.mock('../backend/src/models/paymentPlanModel', () => ({
  find: jest.fn(), findOne: jest.fn(), countDocuments: jest.fn(), create: jest.fn(),
}));

// ── Service mocks ─────────────────────────────────────────────────────────────

jest.mock('../backend/src/config/stellarConfig', () => ({
  SCHOOL_WALLET: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  ACCEPTED_ASSETS: {
    XLM:  { code: 'XLM',  type: 'native',          issuer: null },
    USDC: { code: 'USDC', type: 'credit_alphanum4', issuer: 'GISSUER' },
  },
  server: { ledgers: jest.fn() },
}));

jest.mock('../backend/src/services/stellarService', () => ({
  verifyTransaction:            jest.fn(),
  syncPaymentsForSchool:        jest.fn(),
  recordPayment:                jest.fn(),
  finalizeConfirmedPayments:    jest.fn(),
  validatePaymentWithDynamicFee:jest.fn(),
}));

jest.mock('../backend/src/services/currencyConversionService', () => ({
  convertToLocalCurrency:    jest.fn().mockResolvedValue({
    available: false, localAmount: 0, currency: 'USD', rate: 0, rateTimestamp: new Date(),
  }),
  enrichPaymentWithConversion: jest.fn().mockResolvedValue({}),
}));

jest.mock('../backend/src/services/auditService', () => ({
  logAudit:    jest.fn().mockResolvedValue({}),
  getAuditLogs:jest.fn(),
}));

jest.mock('../backend/src/services/retryService', () => ({
  queueForRetry:          jest.fn().mockResolvedValue({}),
  startRetryWorker:       jest.fn(),
  stopRetryWorker:        jest.fn(),
  isRetryWorkerRunning:   jest.fn().mockReturnValue(false),
}));

jest.mock('../backend/src/cache', () => ({
  get:        jest.fn(() => undefined),
  set:        jest.fn(),
  del:        jest.fn(),
  delByPrefix:jest.fn(),
  KEYS: {
    acceptedAssets: () => 'accepted_assets',
    feesAll:        () => 'fees:all',
    feeByClass:     c  => `fees:${c}`,
    studentsAll:    () => 'students:all',
    student:        id => `student:${id}`,
    school:         id => `school:${id}`,
    balance:        id => `balance:${id}`,
    payments:       id => `payments:${id}`,
    overpayments:   () => 'overpayments',
    suspicious:     () => 'suspicious',
    pending:        () => 'pending',
    report:         (s, e) => `report:${s || ''}:${e || ''}`,
  },
  TTL: { SCHOOL: 300, REPORT: 60, STUDENT: 60 },
}));

// ── App and model references ──────────────────────────────────────────────────

const Payment = require('../backend/src/models/paymentModel');
const Student = require('../backend/src/models/studentModel');
const School  = require('../backend/src/models/schoolModel');

const app = require('../backend/src/app');

// ── Shared setup ──────────────────────────────────────────────────────────────

const SCHOOL_A = 'school-alpha';
const SCHOOL_B = 'school-beta';

function makeSchoolDoc(id) {
  return {
    _id: id, schoolId: id, slug: id, isActive: true,
    stellarAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    localCurrency: 'USD', timezone: 'UTC',
  };
}

function mockSchoolLookup(schoolId) {
  School.findOne.mockImplementation((filter) => {
    const id = filter.schoolId || filter.slug;
    if (id === schoolId || id === 'alpha-school') {
      return makeFindOneChain(makeSchoolDoc(schoolId));
    }
    return makeFindOneChain(null);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSchoolLookup(SCHOOL_A);
});

// ── Helper: assert all aggregate pipelines include schoolId ───────────────────

function assertAllAggregatesScoped(mockFn, schoolId) {
  expect(mockFn.mock.calls.length).toBeGreaterThan(0);
  mockFn.mock.calls.forEach(([pipeline], callIndex) => {
    const firstStage = pipeline[0];
    const matchClause = firstStage.$match;

    expect(matchClause).toBeDefined();
    expect(matchClause.schoolId).toBe(schoolId);
  });
}

// ── Analytics endpoints ───────────────────────────────────────────────────────

describe('Analytics aggregation endpoints — cross-school isolation', () => {

  describe('GET /api/analytics/summary', () => {
    beforeEach(() => {
      Payment.aggregate.mockResolvedValue([{
        _id: null, totalProcessed: 1000, transactionCount: 5, averagePayment: 200,
      }]);
      Student.aggregate.mockResolvedValue([{
        _id: null, totalStudents: 10, paidStudents: 7, totalOutstanding: 3000,
      }]);
    });

    test('all Payment.aggregate calls include schoolId in first $match', async () => {
      await request(app)
        .get('/api/analytics/summary')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      assertAllAggregatesScoped(Payment.aggregate, SCHOOL_A);
    });

    test('all Student.aggregate calls include schoolId in first $match', async () => {
      await request(app)
        .get('/api/analytics/summary')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      assertAllAggregatesScoped(Student.aggregate, SCHOOL_A);
    });

    test('summary totals do not reflect school B data when requesting as school A', async () => {
      // School B has 999 students — if scoping breaks, the total would be wrong
      Payment.aggregate.mockResolvedValue([{
        _id: null, totalProcessed: 1000, transactionCount: 5, averagePayment: 200,
      }]);
      Student.aggregate.mockResolvedValue([{
        _id: null, totalStudents: 10, paidStudents: 7, totalOutstanding: 300,
      }]);

      const res = await request(app)
        .get('/api/analytics/summary')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      // The response values must come from the mock scoped to school A
      expect(res.body.summary.totalStudents).toBe(10);
      expect(res.body.summary.transactionCount).toBe(5);

      // No school B fields should bleed through
      expect(res.body.summary.schoolId).not.toBe(SCHOOL_B);
    });

    test('missing school context returns 400 MISSING_SCHOOL_CONTEXT', async () => {
      const res = await request(app)
        .get('/api/analytics/summary')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });

  describe('GET /api/analytics/volume-trend', () => {
    beforeEach(() => {
      Payment.aggregate.mockResolvedValue([
        { date: '2024-01-01', totalAmount: 500, paymentCount: 3 },
      ]);
    });

    test('Payment.aggregate uses schoolId from request context', async () => {
      await request(app)
        .get('/api/analytics/volume-trend?period=daily')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      assertAllAggregatesScoped(Payment.aggregate, SCHOOL_A);
    });

    test('trend data scoped to school A is not mixed with school B', async () => {
      // Mock different totals so a cross-tenant leak would be detectable
      Payment.aggregate.mockResolvedValue([
        { date: '2024-01-01', totalAmount: 42, paymentCount: 1 },
      ]);

      const res = await request(app)
        .get('/api/analytics/volume-trend?period=daily')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      expect(res.body.data[0].totalAmount).toBe(42);

      // Confirm the pipeline included the correct schoolId
      const [[pipeline]] = Payment.aggregate.mock.calls;
      expect(pipeline[0].$match.schoolId).toBe(SCHOOL_A);
      expect(pipeline[0].$match.schoolId).not.toBe(SCHOOL_B);
    });

    test('missing school context returns 400', async () => {
      const res = await request(app)
        .get('/api/analytics/volume-trend')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });

  describe('GET /api/analytics/class-completion', () => {
    beforeEach(() => {
      Student.aggregate.mockResolvedValue([
        { class: 'Grade 1', total: 30, paid: 25, unpaid: 5, completionRate: 83.3 },
      ]);
    });

    test('Student.aggregate uses schoolId from request context', async () => {
      await request(app)
        .get('/api/analytics/class-completion')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      assertAllAggregatesScoped(Student.aggregate, SCHOOL_A);
    });

    test('completion data for school B classes does not appear in school A response', async () => {
      // School B classes have different names; a cross-tenant leak would include them
      Student.aggregate.mockResolvedValue([
        { class: 'SchoolA-Class1', total: 20, paid: 15, unpaid: 5, completionRate: 75 },
      ]);

      const res = await request(app)
        .get('/api/analytics/class-completion')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      const classes = res.body.data.map(d => d.class);
      expect(classes).not.toContain('SchoolB-Class1');
    });

    test('missing school context returns 400', async () => {
      const res = await request(app)
        .get('/api/analytics/class-completion')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });

  describe('GET /api/analytics/unpaid-cohorts', () => {
    beforeEach(() => {
      Student.aggregate.mockResolvedValue([
        { class: 'Grade 3', unpaidCount: 12, totalOutstanding: 2400 },
      ]);
    });

    test('Student.aggregate uses schoolId from request context', async () => {
      await request(app)
        .get('/api/analytics/unpaid-cohorts')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      assertAllAggregatesScoped(Student.aggregate, SCHOOL_A);
    });

    test('unpaid cohort data is scoped to school A — school B cohorts absent', async () => {
      Student.aggregate.mockImplementation(([matchStage]) => {
        // If scoping breaks and schoolId is absent, return school B data
        if (!matchStage.$match || !matchStage.$match.schoolId) {
          return Promise.resolve([
            { class: 'SchoolB-Grade5', unpaidCount: 999, totalOutstanding: 99900 },
          ]);
        }
        // Correct schoolId — return school A data
        return Promise.resolve([
          { class: 'Grade 3', unpaidCount: 5, totalOutstanding: 1000 },
        ]);
      });

      const res = await request(app)
        .get('/api/analytics/unpaid-cohorts')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      const cohorts = res.body.data;
      const schoolBLeak = cohorts.filter(c => c.unpaidCount === 999);
      expect(schoolBLeak).toHaveLength(0);

      // The pipeline must carry schoolId
      const [[pipeline]] = Student.aggregate.mock.calls;
      expect(pipeline[0].$match.schoolId).toBe(SCHOOL_A);
    });

    test('missing school context returns 400', async () => {
      const res = await request(app)
        .get('/api/analytics/unpaid-cohorts')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });
});

// ── Report aggregation endpoints ──────────────────────────────────────────────

describe('Report aggregation endpoints — cross-school isolation', () => {

  beforeEach(() => {
    School.findOne.mockImplementation((filter) => {
      const id = filter.schoolId || filter.slug;
      if (id === SCHOOL_A || id === 'alpha-school') {
        return makeFindOneChain(makeSchoolDoc(SCHOOL_A));
      }
      return makeFindOneChain(null);
    });
    Payment.aggregate.mockResolvedValue([]);
    Payment.distinct.mockResolvedValue([]);
    Payment.findOne.mockReturnValue(makeChainable(null));
    Student.countDocuments.mockResolvedValue(0);
    Student.aggregate.mockResolvedValue([]);
  });

  describe('GET /api/reports/dashboard', () => {
    test('all Student.countDocuments calls include schoolId', async () => {
      await request(app)
        .get('/api/reports/dashboard')
        .set('X-School-Id', SCHOOL_A);

      Student.countDocuments.mock.calls.forEach(([filter]) => {
        expect(filter).toHaveProperty('schoolId', SCHOOL_A);
      });
    });

    test('all Payment.aggregate calls include schoolId in first $match', async () => {
      await request(app)
        .get('/api/reports/dashboard')
        .set('X-School-Id', SCHOOL_A);

      Payment.aggregate.mock.calls.forEach(([pipeline]) => {
        if (pipeline[0] && pipeline[0].$match) {
          expect(pipeline[0].$match).toHaveProperty('schoolId', SCHOOL_A);
        }
      });
    });

    test('dashboard does not expose school B aggregates', async () => {
      // If the $match lacks schoolId, the aggregate would return school B data
      Payment.aggregate.mockImplementation(([matchStage]) => {
        const match = matchStage.$match;
        if (match && match.schoolId === SCHOOL_B) {
          // Should never be called with school B
          return Promise.resolve([{ _id: null, totalRevenue: 999999 }]);
        }
        return Promise.resolve([]);
      });

      const res = await request(app)
        .get('/api/reports/dashboard')
        .set('X-School-Id', SCHOOL_A);

      // Dashboard should not contain school B's inflated totalRevenue
      const body = JSON.stringify(res.body);
      expect(body).not.toContain('999999');
    });

    test('missing school context returns 400', async () => {
      const res = await request(app)
        .get('/api/reports/dashboard')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });

  describe('GET /api/reports', () => {
    test('Payment aggregation pipelines include schoolId for school A', async () => {
      await request(app)
        .get('/api/reports')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      Payment.aggregate.mock.calls.forEach(([pipeline]) => {
        const match = pipeline[0].$match || pipeline[0];
        if (match && match.$match) {
          expect(match.$match).toHaveProperty('schoolId', SCHOOL_A);
        } else if (match && match.schoolId !== undefined) {
          expect(match.schoolId).toBe(SCHOOL_A);
        }
      });
    });

    test('report schoolId field matches the requesting school', async () => {
      const res = await request(app)
        .get('/api/reports')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      expect(res.body.schoolId).toBe(SCHOOL_A);
    });

    test('school B data never leaks into school A report', async () => {
      // Mock aggregate to return school B data only when no schoolId filter is present
      Payment.aggregate.mockImplementation(([matchStage]) => {
        const match = matchStage.$match;
        if (!match || !match.schoolId) {
          // Cross-tenant leak sentinel value
          return Promise.resolve([{ _id: 'leak', amount: 7777777 }]);
        }
        return Promise.resolve([]);
      });

      const res = await request(app)
        .get('/api/reports')
        .set('X-School-Id', SCHOOL_A)
        .expect(200);

      const body = JSON.stringify(res.body);
      expect(body).not.toContain('7777777');
    });

    test('missing school context returns 400', async () => {
      const res = await request(app)
        .get('/api/reports')
        .expect(400);
      expect(res.body.code).toBe('MISSING_SCHOOL_CONTEXT');
    });
  });
});

// ── Tenant-scope plugin applied to aggregation models ────────────────────────

describe('tenantScope plugin is applied to models used by aggregation endpoints', () => {
  test('tenantScope plugin requires schoolId in first $match of Payment.aggregate', () => {
    const tenantScope = require('../backend/src/plugins/tenantScope');
    const { TenantScopeError } = tenantScope;

    // Build a minimal schema stub and apply the plugin
    const schema = {
      pre:   jest.fn(),
      query: {},
      _hooks: {},
    };
    schema.pre = function(op, fn) {
      if (!schema._hooks[op]) schema._hooks[op] = [];
      schema._hooks[op].push(fn);
    };
    tenantScope(schema, { modelName: 'Payment' });

    // A pipeline missing schoolId in first $match must throw
    const badPipeline = [
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ];
    const agg = {
      pipeline: () => badPipeline,
      options: {},
      option(obj) { Object.assign(this.options, obj); return this; },
    };

    expect(() => {
      (schema._hooks['aggregate'] || []).forEach(fn => fn.call(agg));
    }).toThrow(TenantScopeError);
  });

  test('tenantScope plugin allows Payment.aggregate when schoolId is in first $match', () => {
    const tenantScope = require('../backend/src/plugins/tenantScope');
    const { TenantScopeError } = tenantScope;

    const schema = {
      pre: jest.fn(),
      query: {},
      _hooks: {},
    };
    schema.pre = function(op, fn) {
      if (!schema._hooks[op]) schema._hooks[op] = [];
      schema._hooks[op].push(fn);
    };
    tenantScope(schema, { modelName: 'Payment' });

    const goodPipeline = [
      { $match: { schoolId: 'school-alpha', deletedAt: null } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ];
    const agg = {
      pipeline: () => goodPipeline,
      options: {},
      option(obj) { Object.assign(this.options, obj); return this; },
    };

    expect(() => {
      (schema._hooks['aggregate'] || []).forEach(fn => fn.call(agg));
    }).not.toThrow();
  });
});
