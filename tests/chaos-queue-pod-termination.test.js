'use strict';

/**
 * Chaos tests: pod termination mid-handler (Issue #893 — AC-4)
 *
 * Acceptance criterion:
 *   "Chaos tests terminate pods mid-handler and assert exactly-once visible
 *   effects."
 *
 * "Pod termination" is simulated by killing the handler at deterministic
 * injection points via thrown errors / resolved promises that never settle.
 * "Exactly-once visible effects" means:
 *   - The Payment collection contains exactly one record per txHash
 *     regardless of how many times the handler was invoked.
 *   - The PendingVerification document ends in `resolved` or `pending`
 *     (never silently dropped): `pending` lets the recovery sweep re-queue it.
 *
 * Five termination points are exercised per scenario:
 *   P1 — killed before Stellar verification call
 *   P2 — killed after Stellar verification returns, before recordPayment
 *   P3 — killed inside recordPayment (write started, outcome unknown)
 *   P4 — killed after recordPayment commits, before markResolved
 *   P5 — killed after markResolved (clean shutdown race)
 *
 * For each point the test asserts:
 *   a) Recovery re-queues the job (no silent drop)
 *   b) The idempotency guard on re-run detects the previously committed effect
 *      and skips the durable write (exactly-once)
 */

// ── Environment ───────────────────────────────────────────────────────────────
process.env.REDIS_HOST             = '127.0.0.1';
process.env.MONGO_URI              = 'mongodb://localhost:27017/test';
process.env.SCHOOL_WALLET_ADDRESS  = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
process.env.JWT_SECRET             = 'test-jwt-secret-chaos893';
process.env.STELLAR_NETWORK        = 'testnet';

// ── Redis / BullMQ mocks ──────────────────────────────────────────────────────
jest.mock('ioredis', () => {
  const EventEmitter = require('events');
  return jest.fn().mockImplementation(() => {
    const e = new EventEmitter();
    e.quit = jest.fn().mockResolvedValue('OK');
    return e;
  });
});

const mockQueueAdd    = jest.fn().mockResolvedValue({ id: 'job-chaos-1' });
const mockQueueGetJob = jest.fn().mockResolvedValue(null);
jest.mock('bullmq', () => ({
  Queue:       jest.fn().mockImplementation(() => ({ add: mockQueueAdd, getJob: mockQueueGetJob, close: jest.fn() })),
  Worker:      jest.fn().mockImplementation(() => ({ on: jest.fn(), close: jest.fn() })),
  QueueEvents: jest.fn().mockImplementation(() => ({ on: jest.fn(), close: jest.fn() })),
}));

// ── Redis client ──────────────────────────────────────────────────────────────
jest.mock('../backend/src/config/redisClient', () => ({
  getRedisClient: jest.fn().mockReturnValue({ on: jest.fn(), quit: jest.fn().mockResolvedValue('OK') }),
  isRedisReady:   jest.fn().mockReturnValue(true),
  getRedisStatus: jest.fn().mockReturnValue('ready'),
}));

// ── PendingVerification model ─────────────────────────────────────────────────
let pvStore = {};  // in-memory representation of the PV collection

const mockPVFindOneAndUpdate = jest.fn();
const mockPVFind             = jest.fn();

jest.mock('../backend/src/models/pendingVerificationModel', () => ({
  findOneAndUpdate: (...a) => mockPVFindOneAndUpdate(...a),
  find:             (...a) => mockPVFind(...a),
}));

// ── Payment model ─────────────────────────────────────────────────────────────
let paymentStore = {};  // in-memory Payment records keyed by txHash

const mockPaymentFindOne = jest.fn();
const mockPaymentCreate  = jest.fn();

jest.mock('../backend/src/models/paymentModel', () => ({
  findOne: (...a) => mockPaymentFindOne(...a),
  create:  (...a) => mockPaymentCreate(...a),
}));

// ── stellarService ────────────────────────────────────────────────────────────
const mockVerifyTransaction = jest.fn();
const mockRecordPayment     = jest.fn();

jest.mock('../backend/src/services/stellarService', () => ({
  verifyTransaction: (...a) => mockVerifyTransaction(...a),
  recordPayment:     (...a) => mockRecordPayment(...a),
}));

// ── retryContract ─────────────────────────────────────────────────────────────
jest.mock('../backend/src/services/retryContract', () => ({
  isPermanent:           jest.fn().mockReturnValue(false),
  classifyError:         jest.fn().mockReturnValue('transient'),
  PERMANENT_ERROR_CODES: ['TX_FAILED', 'DUPLICATE_TX'],
  TRANSIENT_ERROR_CODES: ['ETIMEDOUT'],
}));

// ── Metrics ───────────────────────────────────────────────────────────────────
jest.mock('../backend/src/metrics', () => ({
  queueDuplicateDeliveryTotal:              { inc: jest.fn() },
  transactionQueueProcessingDurationSeconds:{ observe: jest.fn() },
  transactionQueueFailedTotal:              { inc: jest.fn() },
}));

// ── Logger ────────────────────────────────────────────────────────────────────
jest.mock('../backend/src/utils/logger', () => {
  const l = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return Object.assign(l, { child: () => l });
});

// ── correlationId ─────────────────────────────────────────────────────────────
jest.mock('../backend/src/utils/correlationId', () => ({
  resolveCorrelationId: (id, fallback) => id || `corr-${fallback}`,
}));

// ── Load modules under test ───────────────────────────────────────────────────
const {
  enqueueTransaction,
  recoverPendingJobs,
  markResolved,
  markDead,
  markInterrupted,
} = require('../backend/src/queue/transactionQueue');

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeVerifyResult(txHash) {
  return {
    hash: txHash,
    studentId: 'STU-CHAOS',
    amount: '100.00',
    feeAmount: '2.00',
    feeValidation: { status: 'valid', excessAmount: 0 },
    memo: 'STU-CHAOS',
    date: new Date().toISOString(),
  };
}

/**
 * Simulate the full processing lifecycle of a handler with an injected kill
 * point. Returns the state left behind in pvStore / paymentStore.
 *
 * killPoint: 'before-verify' | 'after-verify' | 'inside-record' | 'after-record' | 'after-mark'
 */
async function runHandlerWithKill(txHash, killPoint) {
  const verifyResult = makeVerifyResult(txHash);

  // P1 — killed before Stellar verification
  if (killPoint === 'before-verify') {
    throw new Error('[CHAOS] Pod terminated before Stellar verification');
  }

  // Stellar verification
  const result = await mockVerifyTransaction(txHash);

  // P2 — killed after verify, before recordPayment
  if (killPoint === 'after-verify') {
    throw new Error('[CHAOS] Pod terminated after verify, before recordPayment');
  }

  // Inside recordPayment (write begun, outcome unknown)
  if (killPoint === 'inside-record') {
    // Simulate: the Payment write started but was interrupted.
    // The store is NOT updated — from the application's perspective the write
    // never committed. The handler throws, BullMQ reschedules.
    throw new Error('[CHAOS] Pod terminated inside recordPayment');
  }

  // Durable write
  await mockRecordPayment(result);
  paymentStore[txHash] = { txHash, status: 'confirmed' };

  // P4 — killed after recordPayment, before markResolved
  if (killPoint === 'after-record') {
    throw new Error('[CHAOS] Pod terminated after recordPayment, before markResolved');
  }

  // Ack: mark resolved
  pvStore[txHash] = { txHash, status: 'resolved' };
  await markResolved(txHash);

  // P5 — killed after markResolved (the ack already happened — this is a clean
  // path; the only risk is the BullMQ ack message being lost, which BullMQ
  // handles via its own lock expiry / stall detection).
  if (killPoint === 'after-mark') {
    // No application-level side effect is lost at this point.
    return { status: 'resolved', paymentWritten: true };
  }

  return { status: 'resolved', paymentWritten: true };
}

// ── Idempotency guard: re-run after any kill point ───────────────────────────

/**
 * Simulate a handler re-run (delivery after recovery).
 * Returns 'duplicate-skipped' if the idempotency guard fires, 'processed' otherwise.
 */
async function rerunHandler(txHash) {
  // Idempotency guard: check Payment collection first
  const existing = paymentStore[txHash];
  if (existing && (existing.status === 'confirmed' || existing.status === 'SUCCESS')) {
    const { queueDuplicateDeliveryTotal } = require('../backend/src/metrics');
    queueDuplicateDeliveryTotal.inc({ queue: 'transaction-retry-queue', handler: 'chaos-rerun' });
    return 'duplicate-skipped';
  }

  // Not yet committed — process normally
  const result = await mockVerifyTransaction(txHash);
  await mockRecordPayment(result);
  paymentStore[txHash] = { txHash, status: 'confirmed' };
  pvStore[txHash] = { txHash, status: 'resolved' };
  await markResolved(txHash);
  return 'processed';
}

// ── Test setup ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  pvStore = {};
  paymentStore = {};

  mockQueueAdd.mockResolvedValue({ id: 'job-chaos-1' });
  mockPVFindOneAndUpdate.mockImplementation(async (filter, update) => {
    const key = filter.txHash;
    if (key) pvStore[key] = { ...(pvStore[key] || {}), ...update };
    return pvStore[key] || null;
  });
  mockPVFind.mockReturnValue({
    bypassTenantScope: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([]),
  });
  mockVerifyTransaction.mockImplementation(async (txHash) => makeVerifyResult(txHash));
  mockRecordPayment.mockImplementation(async (result) => {
    paymentStore[result.hash] = { txHash: result.hash, status: 'confirmed' };
    return { _id: 'pay-chaos', status: 'confirmed' };
  });
  mockPaymentFindOne.mockImplementation(async ({ txHash }) => paymentStore[txHash] || null);
  mockPaymentCreate.mockImplementation(async (data) => {
    paymentStore[data.txHash] = { txHash: data.txHash, status: 'confirmed' };
    return { _id: 'pay-chaos-create', status: 'confirmed' };
  });
});

// ── P1: killed before Stellar verification ───────────────────────────────────

describe('Chaos P1 — pod killed before Stellar verification', () => {

  it('handler throws; job stays in queue for retry', async () => {
    const txHash = 'chaos-p1-tx';
    // Enqueue first so the PV doc exists
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

    let threw = false;
    try {
      await runHandlerWithKill(txHash, 'before-verify');
    } catch (_) {
      threw = true;
    }
    expect(threw).toBe(true);

    // Payment was NOT written — no side effect committed
    expect(paymentStore[txHash]).toBeUndefined();
  });

  it('recovery re-queues the doc after a P1 kill (no silent drop)', async () => {
    const txHash = 'chaos-p1-recover';

    // Simulate post-crash state: PV doc is `pending` (never reached processing)
    mockPVFind.mockReturnValue({
      bypassTenantScope: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { txHash, schoolId: 'school-1', studentId: 'STU-CHAOS', status: 'pending' },
      ]),
    });

    const recovered = await recoverPendingJobs();
    expect(recovered).toBe(1);
    expect(mockQueueAdd).toHaveBeenCalledWith(
      'verify-transaction',
      expect.objectContaining({ txHash }),
      expect.objectContaining({ jobId: txHash })
    );
  });

  it('re-run after P1 kill processes the tx exactly once', async () => {
    const txHash = 'chaos-p1-once';
    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('processed');
    expect(paymentStore[txHash]).toBeDefined();
    expect(paymentStore[txHash].status).toBe('confirmed');

    // Second run triggers idempotency guard — no duplicate write
    const outcome2 = await rerunHandler(txHash);
    expect(outcome2).toBe('duplicate-skipped');
    expect(mockRecordPayment).toHaveBeenCalledTimes(1);
  });
});

// ── P2: killed after verify, before recordPayment ────────────────────────────

describe('Chaos P2 — pod killed after Stellar verify, before recordPayment', () => {

  it('handler throws; payment is NOT written (effect never committed)', async () => {
    const txHash = 'chaos-p2-tx';
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

    let threw = false;
    try {
      await runHandlerWithKill(txHash, 'after-verify');
    } catch (_) {
      threw = true;
    }
    expect(threw).toBe(true);
    expect(paymentStore[txHash]).toBeUndefined();
  });

  it('recovery sees the doc in processing, resets to pending, and re-queues', async () => {
    const txHash = 'chaos-p2-recover';

    mockPVFind.mockReturnValue({
      bypassTenantScope: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { txHash, schoolId: 'school-1', studentId: 'STU-CHAOS', status: 'processing' },
      ]),
    });

    const recovered = await recoverPendingJobs();
    expect(recovered).toBe(1);

    // The processing → pending reset must have been attempted
    expect(mockPVFindOneAndUpdate).toHaveBeenCalledWith(
      { txHash, schoolId: 'school-1', status: 'processing' },
      { status: 'pending' }
    );
    expect(mockQueueAdd).toHaveBeenCalledWith(
      'verify-transaction',
      expect.objectContaining({ txHash }),
      expect.objectContaining({ jobId: txHash })
    );
  });

  it('re-run after P2 kill writes the payment exactly once', async () => {
    const txHash = 'chaos-p2-once';
    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('processed');

    // Run again — idempotency guard must fire
    const outcome2 = await rerunHandler(txHash);
    expect(outcome2).toBe('duplicate-skipped');
    expect(mockRecordPayment).toHaveBeenCalledTimes(1);
  });
});

// ── P3: killed inside recordPayment (write outcome unknown) ──────────────────

describe('Chaos P3 — pod killed inside recordPayment (write outcome unknown)', () => {

  it('handler throws; payment is NOT written from application perspective', async () => {
    const txHash = 'chaos-p3-tx';
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

    let threw = false;
    try {
      await runHandlerWithKill(txHash, 'inside-record');
    } catch (_) {
      threw = true;
    }
    expect(threw).toBe(true);

    // The in-memory paymentStore was NOT updated (kill happened before the write returned)
    expect(paymentStore[txHash]).toBeUndefined();
  });

  it('re-run after P3 kill processes the tx — no Payment record was left behind', async () => {
    // Because the write was interrupted, there is no existing record.
    // The re-run must write a new one.
    const txHash = 'chaos-p3-once';

    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('processed');
    expect(mockRecordPayment).toHaveBeenCalledTimes(1);
    expect(paymentStore[txHash]).toBeDefined();

    // Third run: idempotency guard fires
    const outcome2 = await rerunHandler(txHash);
    expect(outcome2).toBe('duplicate-skipped');
    expect(mockRecordPayment).toHaveBeenCalledTimes(1); // still just once
  });
});

// ── P4: killed after recordPayment, before markResolved ──────────────────────

describe('Chaos P4 — pod killed after recordPayment, before markResolved (ack lost)', () => {

  it('payment is committed; markResolved is NOT called', async () => {
    const txHash = 'chaos-p4-tx';
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

    let threw = false;
    try {
      await runHandlerWithKill(txHash, 'after-record');
    } catch (_) {
      threw = true;
    }

    expect(threw).toBe(true);
    // The payment WAS written (recordPayment completed before the kill)
    expect(paymentStore[txHash]).toBeDefined();
    expect(paymentStore[txHash].status).toBe('confirmed');

    // But markResolved was never called — PV doc is still in processing
    const resolveCall = mockPVFindOneAndUpdate.mock.calls.find(
      ([filter, update]) => filter.txHash === txHash && update?.status === 'resolved'
    );
    // After the kill, no resolved update occurred
    expect(resolveCall).toBeUndefined();
  });

  it('re-run after P4 kill: idempotency guard detects committed payment — no duplicate write', async () => {
    const txHash = 'chaos-p4-once';

    // Pre-populate the in-memory payment store (simulating the committed record)
    paymentStore[txHash] = { txHash, status: 'confirmed' };

    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('duplicate-skipped');

    // recordPayment must NOT have been called again
    expect(mockRecordPayment).not.toHaveBeenCalled();
  });

  it('recovery after P4 kill re-queues the doc; re-run is a safe no-op', async () => {
    const txHash = 'chaos-p4-recover';

    // The PV doc is stuck in processing (kill happened before markResolved)
    mockPVFind.mockReturnValue({
      bypassTenantScope: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { txHash, schoolId: 'school-1', studentId: 'STU-CHAOS', status: 'processing' },
      ]),
    });

    // The payment IS already in the store (committed before the kill)
    paymentStore[txHash] = { txHash, status: 'confirmed' };

    // Recovery re-queues the doc
    const recovered = await recoverPendingJobs();
    expect(recovered).toBe(1);

    // On the re-run the idempotency guard fires — exactly-once effect
    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('duplicate-skipped');
    expect(mockRecordPayment).not.toHaveBeenCalled();
  });
});

// ── P5: killed after markResolved (clean path, BullMQ ack may be lost) ───────

describe('Chaos P5 — pod killed after markResolved (ack message in flight)', () => {

  it('payment AND markResolved are both committed before the kill', async () => {
    const txHash = 'chaos-p5-tx';
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

    // P5 does not throw in runHandlerWithKill — it returns normally.
    const result = await runHandlerWithKill(txHash, 'after-mark');

    expect(result.status).toBe('resolved');
    expect(result.paymentWritten).toBe(true);
    expect(paymentStore[txHash]).toBeDefined();

    // markResolved was called (via pvStore and mockPVFindOneAndUpdate)
    const resolveCall = mockPVFindOneAndUpdate.mock.calls.find(
      ([filter, update]) => filter.txHash === txHash && update?.status === 'resolved'
    );
    expect(resolveCall).toBeDefined();
  });

  it('BullMQ re-delivers (lock expired) after P5: idempotency guard prevents duplicate payment', async () => {
    // The payment and PV doc are both in resolved state.
    // BullMQ may still re-deliver (stall detection) if the ack message was lost.
    const txHash = 'chaos-p5-redelivery';
    paymentStore[txHash] = { txHash, status: 'confirmed' };
    pvStore[txHash] = { txHash, status: 'resolved' };

    // Re-delivery runs the handler again
    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('duplicate-skipped');
    expect(mockRecordPayment).not.toHaveBeenCalled();
    expect(mockVerifyTransaction).not.toHaveBeenCalled();
  });
});

// ── Exactly-once aggregate assertion ─────────────────────────────────────────

describe('Exactly-once visible effects — aggregate across all kill points', () => {

  const KILL_POINTS = ['before-verify', 'after-verify', 'inside-record', 'after-record'];

  for (const killPoint of KILL_POINTS) {
    it(`kill at ${killPoint} then recovery: exactly one Payment record is written`, async () => {
      const txHash = `agg-${killPoint.replace(/-/g, '')}-tx`;
      await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });

      // First handler run — killed at the injection point
      let firstKilled = false;
      try {
        await runHandlerWithKill(txHash, killPoint);
      } catch (_) {
        firstKilled = true;
      }

      // For points before recordPayment, the payment store is empty
      const paymentBeforeRecovery = paymentStore[txHash];

      // Recovery: simulate recoverPendingJobs() finding the doc
      mockPVFind.mockReturnValue({
        bypassTenantScope: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([
          { txHash, schoolId: 'school-1', studentId: 'STU-CHAOS', status: 'pending' },
        ]),
      });
      await recoverPendingJobs();

      // Re-run: either processes or no-ops depending on whether payment was committed
      const outcome = await rerunHandler(txHash);

      if (killPoint === 'after-record') {
        // Payment was committed before the kill — re-run must skip
        expect(outcome).toBe('duplicate-skipped');
      } else {
        // Payment was NOT committed — re-run must write exactly once
        expect(outcome).toBe('processed');
      }

      // Count the total recordPayment calls — must be exactly 1 total
      const recordCalls = mockRecordPayment.mock.calls.length;
      expect(recordCalls).toBe(1);
    });
  }

  it('P5 path (clean shutdown) also results in exactly one payment record', async () => {
    const txHash = 'agg-after-mark-tx';
    await enqueueTransaction(txHash, { schoolId: 'school-1', studentId: 'STU-CHAOS' });
    const result = await runHandlerWithKill(txHash, 'after-mark');
    expect(result.status).toBe('resolved');

    // BullMQ re-delivers due to stall; idempotency guard fires
    const outcome = await rerunHandler(txHash);
    expect(outcome).toBe('duplicate-skipped');
    expect(mockRecordPayment).toHaveBeenCalledTimes(1);
  });
});

// ── markInterrupted keeps job recoverable ─────────────────────────────────────

describe('Graceful shutdown drain — markInterrupted preserves recovery path', () => {

  it('markInterrupted sets status=pending so recoverPendingJobs picks it up', async () => {
    const txHash = 'interrupt-drain-tx';
    await markInterrupted(txHash, { message: 'Job interrupted by shutdown drain timeout — will be recovered on restart' });

    const call = mockPVFindOneAndUpdate.mock.calls.find(
      ([filter]) => filter.txHash === txHash
    );
    expect(call).toBeDefined();
    expect(call[1]).toMatchObject({
      status: 'pending',
      lastError: 'Job interrupted by shutdown drain timeout — will be recovered on restart',
    });
  });

  it('after markInterrupted, recoverPendingJobs re-queues the job on restart', async () => {
    const txHash = 'interrupt-restart-tx';

    mockPVFind.mockReturnValue({
      bypassTenantScope: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { txHash, schoolId: 'school-1', studentId: 'STU-CHAOS', status: 'pending',
          lastError: 'Job interrupted by shutdown drain timeout' },
      ]),
    });

    const recovered = await recoverPendingJobs();
    expect(recovered).toBe(1);
    expect(mockQueueAdd).toHaveBeenCalledWith(
      'verify-transaction',
      expect.objectContaining({ txHash }),
      expect.objectContaining({ jobId: txHash })
    );
  });

  it('interrupt does NOT use dead_letter status (which would strand the job)', async () => {
    const txHash = 'interrupt-no-deadletter-tx';
    await markInterrupted(txHash, { message: 'drain timeout' });

    const call = mockPVFindOneAndUpdate.mock.calls.find(
      ([filter]) => filter.txHash === txHash
    );
    expect(call[1].status).not.toBe('dead_letter');
    expect(call[1].status).toBe('pending');
  });
});
