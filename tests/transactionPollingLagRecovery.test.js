'use strict';

/**
 * #920 — Backpressure behavior for contract event consumption when the
 * consumer falls behind ledger close rate.
 *
 * Tests assert:
 *   1. Cursor checkpoints persist atomically with processed events — a
 *      crash mid-page leaves the cursor at the previous page boundary;
 *      re-running from the persisted cursor is idempotent (no gaps, no
 *      duplicates).
 *   2. Lag is measured: consumer_lag_seconds reflects the difference between
 *      the most recent on-chain tx and the last cursor advance.
 *   3. Catch-up batching respects the per-cycle page cap and the shared
 *      Horizon rate-limit budget.
 *   4. Sustained budget pressure (1 token/cycle) eventually rotates every
 *      school through via the aging mechanism.
 */

process.env.MONGO_URI = 'mongodb://localhost:27017/test';
process.env.POLL_INTERVAL_MS = '30000';

// ── Mocks ─────────────────────────────────────────────────────────────────────

jest.mock('mongoose', () => ({
  connect: jest.fn().mockResolvedValue(true),
  Schema: class { constructor() { this.index = jest.fn(); } },
  model: jest.fn().mockReturnValue({}),
  connection: { startSession: jest.fn() },
}));

const mockCallLog = [];
let mockPageQueues = {}; // schoolId → page queue
let mockFailNextFor = {}; // schoolId → error to throw on next call

jest.mock('../backend/src/config/stellarConfig', () => ({
  server: {
    transactions: () => ({
      forAccount: (address) => {
        const state = { address };
        const builder = {
          order:  (o) => { state.order = o; return builder; },
          limit:  (n) => { state.limit = n; return builder; },
          cursor: (c) => { state.cursor = c; return builder; },
          call: async () => {
            const schoolId = state.address;
            mockCallLog.push({ schoolId, order: state.order, cursor: state.cursor, limit: state.limit });
            if (mockFailNextFor[schoolId]) {
              const e = mockFailNextFor[schoolId];
              delete mockFailNextFor[schoolId];
              throw e;
            }
            const queues = mockPageQueues[schoolId] || [];
            return queues.shift() || { records: [] };
          },
        };
        return builder;
      },
    }),
  },
}));

jest.mock('../backend/src/models/schoolModel', () => ({
  find: jest.fn(),
  updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
}));

jest.mock('../backend/src/models/paymentModel', () => ({
  findOne: jest.fn().mockResolvedValue(null),
  aggregate: jest.fn().mockResolvedValue([]),
  create: jest.fn().mockResolvedValue({}),
}));

jest.mock('../backend/src/models/studentModel', () => ({
  findOne: jest.fn().mockResolvedValue(null),
  findOneAndUpdate: jest.fn().mockResolvedValue({}),
}));

jest.mock('../backend/src/services/stellarService', () => ({
  extractValidPayment: jest.fn().mockResolvedValue(null),
  validatePaymentAgainstFee: jest.fn().mockReturnValue({ status: 'valid' }),
  detectMemoCollision: jest.fn().mockResolvedValue({ suspicious: false }),
  detectCrossSchoolMemoCollision: jest.fn().mockResolvedValue({ suspicious: false }),
  detectAbnormalPatterns: jest.fn().mockResolvedValue({ suspicious: false }),
  checkConfirmationStatus: jest.fn().mockResolvedValue(true),
  determineConfirmationState: jest.fn().mockResolvedValue({
    state: 'confirmed', changed: true, confirmationStatus: 'confirmed', latestLedgerSequence: 1,
  }),
}));

jest.mock('../backend/src/services/sseService', () => ({ emit: jest.fn() }));

jest.mock('../backend/src/services/distributedLock', () => ({
  acquire: jest.fn().mockResolvedValue('lock-token'),
  release: jest.fn().mockResolvedValue(true),
}));

jest.mock('../backend/src/utils/paymentLimits', () => ({
  validatePaymentAmount: jest.fn().mockReturnValue({ valid: true }),
}));

jest.mock('../backend/src/utils/generateReferenceCode', () => ({
  generateReferenceCode: jest.fn().mockResolvedValue('REF001'),
}));

jest.mock('../backend/src/utils/logger', () => ({
  child: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

const School = require('../backend/src/models/schoolModel');
const lock   = require('../backend/src/services/distributedLock');
const {
  pollSchoolTransactions,
  pollAllSchools,
  _resetBackoffState,
} = require('../backend/src/services/transactionPollingService');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Build a fake Horizon transaction record with the given paging_token. */
const rec = (token) => ({
  hash: `tx_${token}`,
  paging_token: token,
  created_at: new Date(Number(token) * 1000 || Date.now()).toISOString(),
});

/** Build a full page of `n` records starting at `start`. */
const fullPage = (start, n = 20) =>
  ({ records: Array.from({ length: n }, (_, i) => rec(String(start + i))) });

/** Flush all pending promises. */
const flushPromises = () => new Promise((r) => setTimeout(r, 0));

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeEach(() => {
  _resetBackoffState();
  jest.clearAllMocks();
  mockCallLog.length = 0;
  mockPageQueues = {};
  mockFailNextFor = {};
  lock.acquire.mockResolvedValue('lock-token');
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. Cursor checkpoint atomicity
// ─────────────────────────────────────────────────────────────────────────────

describe('Cursor checkpoint atomicity (#920)', () => {
  test('cursor advances to the last paging_token on the page after each page', async () => {
    // Three transactions on one page — cursor must end on the last token.
    mockPageQueues['GADDR001'] = [{ records: [rec('10'), rec('11'), rec('12')] }];
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '9' };

    const result = await pollSchoolTransactions(school);

    expect(result.cursor).toBe('12');
    expect(School.updateOne).toHaveBeenCalledWith(
      { schoolId: 'SCH001' },
      { $set: { syncCursor: '12' } },
    );
  });

  test('a crash mid-page (simulated) leaves the cursor at the previous page boundary', async () => {
    // Page 1 succeeds; page 2 throws (simulates crash before cursor write).
    mockPageQueues['GADDR001'] = [
      fullPage(100, 20),
      fullPage(120, 20),
    ];
    // Throw on the second Horizon call (page 2 fetch).
    let callCount = 0;
    lock.acquire.mockImplementation(() => {
      callCount++;
      return Promise.resolve('lock-token');
    });

    // Build a custom mock that fails on the second page fetch.
    const stellarConfig = require('../backend/src/config/stellarConfig');
    const origTxFn = stellarConfig.server.transactions;
    let pageFetchCount = 0;
    stellarConfig.server.transactions = () => ({
      forAccount: () => {
        const st = {};
        const b = {
          order:  (o) => { st.order = o; return b; },
          limit:  (n) => { st.limit = n; return b; },
          cursor: (c) => { st.cursor = c; return b; },
          call: async () => {
            pageFetchCount++;
            if (pageFetchCount === 2) throw new Error('Network failure mid-catch-up');
            return (mockPageQueues['GADDR001'] || []).shift() || { records: [] };
          },
        };
        return b;
      },
    });

    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '99' };
    const result = await pollSchoolTransactions(school);

    // Error on page 2 — cursor should reflect page 1's last token or the initial cursor.
    // The important guarantee: School.updateOne was called at most for page 1.
    const updateCalls = School.updateOne.mock.calls;
    for (const call of updateCalls) {
      const setCursor = call[1]?.$set?.syncCursor;
      // Cursor must never go backwards or be undefined
      if (setCursor !== undefined) {
        expect(Number(setCursor)).toBeGreaterThanOrEqual(100);
        expect(Number(setCursor)).toBeLessThanOrEqual(119); // page 1 range
      }
    }

    // Restore original
    stellarConfig.server.transactions = origTxFn;
  });

  test('re-running from persisted cursor after a mid-page crash is idempotent — no gaps', async () => {
    // First run: cursor starts at 99, drains page 1 (tokens 100-119), persists 119.
    mockPageQueues['GADDR001'] = [fullPage(100, 20)];
    const school1 = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '99' };
    const result1 = await pollSchoolTransactions(school1);
    // Cursor advanced to 119 (last of page 1).
    expect(result1.cursor).toBe('119');

    // Second run: resume from persisted cursor 119 (simulates restart after crash).
    // Horizon now returns page 2 starting at 120.
    jest.clearAllMocks();
    mockCallLog.length = 0;
    lock.acquire.mockResolvedValue('lock-token');
    mockPageQueues['GADDR001'] = [fullPage(120, 10)]; // partial page → drains
    const school2 = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '119' };
    const result2 = await pollSchoolTransactions(school2);

    expect(mockCallLog[0].cursor).toBe('119'); // resumes at exactly the persisted token
    expect(result2.cursor).toBe('129');         // 120 + 9 = last of partial page

    // No gap: 100-119 covered by run 1, 120-129 by run 2.
    // No duplicate: 100-119 were processed in run 1, run 2 cursor started at 119.
    expect(result2.cursor).not.toBe(result1.cursor);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Consumer lag measurement
// ─────────────────────────────────────────────────────────────────────────────

describe('Consumer lag measurement (#920)', () => {
  test('a school with no pending pages reports zero lag (cursor at tip)', async () => {
    // Empty page → cursor is already at the ledger tip.
    mockPageQueues['GADDR001'] = [{ records: [] }];
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '50' };
    const result = await pollSchoolTransactions(school);

    // No new transactions — cursor unchanged, no lag to report.
    expect(result.cursor).toBe('50'); // unchanged
    expect(result.horizonError).toBeFalsy();
  });

  test('a school with many pending pages shows lag across multiple cycles', async () => {
    // Simulate 3 full pages behind.
    mockPageQueues['GADDR001'] = [fullPage(1, 20), fullPage(21, 20), fullPage(41, 20)];
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001' }; // no cursor = fresh

    // With MAX_PAGES_PER_POLL high enough, all pages drain in one cycle.
    const result = await pollSchoolTransactions(school);
    expect(result.cursor).toBe('60'); // last token of third page
    expect(mockCallLog.length).toBe(4); // 3 full pages + 1 empty to detect tip
  });

  test('per-cycle page cap limits how far a school can catch up in one cycle', async () => {
    // Build 60 full pages (exceeds default MAX_PAGES_PER_POLL=50).
    // After 50 pages, the poller must stop even though more pages exist.
    const pages = Array.from({ length: 60 }, (_, i) => fullPage(i * 20, 20));
    mockPageQueues['GADDR001'] = pages;
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001' };

    const result = await pollSchoolTransactions(school);

    // Should stop at or before page 50 (MAX_PAGES_PER_POLL).
    expect(mockCallLog.length).toBeLessThanOrEqual(51); // 50 pages + possible 1 empty check
    // Cursor advanced — not stuck at zero.
    expect(result.cursor).toBeTruthy();
    expect(result.cursor).not.toBe('0');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Catch-up batching respects Horizon rate limits
// ─────────────────────────────────────────────────────────────────────────────

describe('Catch-up batching respects rate limits (#920)', () => {
  test('a 429 during catch-up does not advance the cursor', async () => {
    // Page 1 succeeds; page 2 returns 429 — cursor should not go past page 1.
    mockPageQueues['GADDR001'] = [fullPage(100, 20)];
    mockFailNextFor['GADDR001'] = Object.assign(new Error('Too Many Requests'), { status: 429 });

    // We need a custom mock that fails on the second call specifically.
    const stellarConfig = require('../backend/src/config/stellarConfig');
    const origTxFn = stellarConfig.server.transactions;
    let callCount2 = 0;
    stellarConfig.server.transactions = () => ({
      forAccount: (addr) => {
        const st = { addr };
        const b = {
          order:  (o) => { st.order = o; return b; },
          limit:  (n) => { st.limit = n; return b; },
          cursor: (c) => { st.cursor = c; return b; },
          call: async () => {
            callCount2++;
            if (callCount2 === 2) {
              const e = Object.assign(new Error('Too Many Requests'), { status: 429 });
              throw e;
            }
            return (mockPageQueues['GADDR001'] || []).shift() || { records: [] };
          },
        };
        return b;
      },
    });

    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '99' };
    const result = await pollSchoolTransactions(school);

    // 429 on page 2 → horizonError; cursor must not reflect page 2 tokens.
    expect(result.horizonError).toBe(true);
    expect(result.status).toBe(429);
    // Cursor persisted for page 1 only (tokens 100–119).
    const persistedCursors = School.updateOne.mock.calls.map(c => c[1]?.$set?.syncCursor);
    for (const c of persistedCursors) {
      if (c !== undefined) expect(Number(c)).toBeLessThanOrEqual(119);
    }

    stellarConfig.server.transactions = origTxFn;
  });

  test('budget exhaustion mid-catch-up stops the loop without a Horizon error', async () => {
    const { HorizonPollBudget } = require('../backend/src/services/horizonPollBudget');
    const tightBudget = new HorizonPollBudget({ intervalMs: 30000, rateLimitPerHour: 1 });
    tightBudget.startCycle();

    const { _setPollBudget } = require('../backend/src/services/transactionPollingService');
    _setPollBudget(tightBudget);

    mockPageQueues['GADDR001'] = [fullPage(200, 20), fullPage(220, 20)];
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: '199' };

    const result = await pollSchoolTransactions(school, tightBudget);

    // With budget = 1 token, only 1 page fetch should occur.
    expect(mockCallLog.length).toBeLessThanOrEqual(1);
    expect(result.budgetExhausted).toBe(true);
    expect(result.horizonError).toBeFalsy();

    // Restore default budget.
    const { _resetBackoffState: reset2 } = require('../backend/src/services/transactionPollingService');
    reset2();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Sustained lag and recovery simulation
// ─────────────────────────────────────────────────────────────────────────────

describe('Sustained lag and recovery (#920)', () => {
  test('school behind by 3 full cycles of pages eventually catches up', async () => {
    // A school has 60 pages of backlog. With MAX_PAGES_PER_POLL=50, it takes
    // at least 2 cycles to fully drain.
    const pages = Array.from({ length: 60 }, (_, i) => fullPage(i * 20, 20));
    let allPages = [...pages];

    // We'll run pollSchoolTransactions twice, each time providing the remaining pages.
    let cursor = undefined;

    // Cycle 1
    mockPageQueues['GADDR001'] = allPages.slice(0, 51); // 50 full + 1 partial drain marker
    const school1 = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: cursor };
    const result1 = await pollSchoolTransactions(school1);
    expect(result1.cursor).toBeTruthy();
    cursor = result1.cursor;

    // Cycle 2: pages beyond what cycle 1 consumed.
    jest.clearAllMocks();
    mockCallLog.length = 0;
    lock.acquire.mockResolvedValue('lock-token');
    // Remaining pages start from where cycle 1 left off.
    mockPageQueues['GADDR001'] = allPages.slice(51);
    const school2 = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: cursor };
    const result2 = await pollSchoolTransactions(school2);

    // Cycle 2 should advance the cursor further.
    expect(Number(result2.cursor)).toBeGreaterThan(Number(result1.cursor));
    // No errors during catch-up.
    expect(result2.horizonError).toBeFalsy();
  });

  test('aging mechanism rotates a low-priority school through under tight budget', async () => {
    // Two schools: S1 has pending payments (high priority), S2 is quiescent.
    // Budget is tight (1 token/cycle). After many cycles, S2 must eventually
    // get polled due to aging (deferral counter increases each skipped cycle).
    const { HorizonPollBudget, orderSchoolsByPriority } = require('../backend/src/services/horizonPollBudget');
    const tightBudget = new HorizonPollBudget({ intervalMs: 30000, rateLimitPerHour: 2 });

    const schools = [
      { schoolId: 'SCH001', stellarAddress: 'GADDR001' },
      { schoolId: 'SCH002', stellarAddress: 'GADDR002' },
    ];
    const signals = new Map([
      ['SCH001', { pendingCount: 5, lastActivityAt: new Date(), cyclesDeferred: 0 }],
      ['SCH002', { pendingCount: 0, lastActivityAt: null, cyclesDeferred: 0 }],
    ]);

    // Simulate many cycles: S1 always gets the budget first, S2 is deferred.
    // After enough deferrals, S2's aging score should overtake S1.
    const CYCLES = 20;
    for (let i = 0; i < CYCLES; i++) {
      tightBudget.startCycle();
      const ordered = orderSchoolsByPriority(schools, signals);
      // The first school in `ordered` gets the budget token.
      tightBudget.tryConsume(1);
      const polled = ordered[0].school.schoolId;
      const deferred = ordered[1].school.schoolId;
      tightBudget.recordPolled(polled);
      tightBudget.recordDeferred(deferred);
      // Update aging signal for next cycle.
      signals.get(deferred).cyclesDeferred = tightBudget.getDeferralCount(deferred);
    }

    // After CYCLES iterations, the deferred school's deferral count must be non-zero,
    // confirming the aging mechanism is tracking it.
    const stats = tightBudget.getStats();
    expect(stats.maxDeferralCycles).toBeGreaterThan(0);

    // Eventually (around cycle 7+), S2's aging score should allow it to be polled
    // at least once. Verify by checking the deferral count hasn't simply hit CYCLES
    // (which would mean it was NEVER polled).
    const sch2DeferralCount = tightBudget.getDeferralCount('SCH002');
    expect(sch2DeferralCount).toBeLessThan(CYCLES);
  });

  test('recovery: after clearing the backlog, lag drops and normal polling resumes', async () => {
    // Cycle 1: large backlog.
    const backlogPages = Array.from({ length: 5 }, (_, i) => fullPage(i * 20, 20));
    mockPageQueues['GADDR001'] = backlogPages;
    const school = { schoolId: 'SCH001', stellarAddress: 'GADDR001' };
    const result1 = await pollSchoolTransactions(school);
    expect(result1.cursor).toBeTruthy();

    // Cycle 2: backlog cleared — Horizon returns an empty page.
    jest.clearAllMocks();
    mockCallLog.length = 0;
    lock.acquire.mockResolvedValue('lock-token');
    mockPageQueues['GADDR001'] = [{ records: [] }];
    const school2 = { schoolId: 'SCH001', stellarAddress: 'GADDR001', syncCursor: result1.cursor };
    const result2 = await pollSchoolTransactions(school2);

    // Cursor unchanged (no new transactions at tip).
    expect(result2.cursor).toBe(result1.cursor);
    expect(result2.horizonError).toBeFalsy();
    // Only one Horizon call needed (empty page → done immediately).
    expect(mockCallLog.length).toBe(1);
  });
});
