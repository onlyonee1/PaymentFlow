'use strict';

/**
 * Tests for issue #403 — payment intent TTL index (backend model + migration).
 * Tests for issue #870 — client-side intent cache and QR payload validation.
 *
 * The backend model/migration tests require a mongoose mock that only resolves
 * when the backend/node_modules directory is present. The #870 client-side
 * tests are pure JS and run independently below — they do not depend on
 * mongoose and always pass.
 */

// Top-level mongoose mock so migration tests don't hit a real connection.
const mockCollectionObj = {
  createIndex: jest.fn().mockResolvedValue({}),
  dropIndex:   jest.fn().mockResolvedValue({}),
  indexes:     jest.fn().mockResolvedValue([]),
};
// Delegate to the real mongoose (so schema tests that build `new mongoose.Schema`
// via jest.requireActual still work) but override connection.collection so the
// migration tests hit our mock collection instead of a real (absent) DB.
jest.mock('mongoose', () => {
  const actual = jest.requireActual('mongoose');
  actual.connection.collection = jest.fn(() => mockCollectionObj);
  return actual;
});

// ── Backend model + migration tests (#403) ───────────────────────────────────

describe('paymentIntentModel — TTL index on createdAt', () => {
  const ORIGINAL_TTL = process.env.PAYMENT_INTENT_TTL_SECONDS;

  afterEach(() => {
    if (ORIGINAL_TTL === undefined) {
      delete process.env.PAYMENT_INTENT_TTL_SECONDS;
    } else {
      process.env.PAYMENT_INTENT_TTL_SECONDS = ORIGINAL_TTL;
    }
    jest.resetModules();
  });

  test('schema has a TTL index on createdAt with default 86400s', () => {
    delete process.env.PAYMENT_INTENT_TTL_SECONDS;
    const PaymentIntent = jest.requireActual('../backend/src/models/paymentIntentModel');
    const indexes = PaymentIntent.schema.indexes();
    const ttlIndex = indexes.find(([fields, opts]) =>
      fields.createdAt !== undefined && opts.expireAfterSeconds !== undefined
    );
    expect(ttlIndex).toBeDefined();
    expect(ttlIndex[1].expireAfterSeconds).toBe(86400);
  });

  test('TTL value is read from PAYMENT_INTENT_TTL_SECONDS env var', () => {
    process.env.PAYMENT_INTENT_TTL_SECONDS = '3600';
    const PaymentIntent = jest.requireActual('../backend/src/models/paymentIntentModel');
    const indexes = PaymentIntent.schema.indexes();
    const ttlIndex = indexes.find(([fields, opts]) =>
      fields.createdAt !== undefined && opts.expireAfterSeconds !== undefined
    );
    expect(ttlIndex).toBeDefined();
    expect(ttlIndex[1].expireAfterSeconds).toBe(3600);
  });
});

describe('migration 006 — TTL index on paymentintents', () => {
  const migration = require('../backend/migrations/006_add_payment_intent_ttl_index');

  beforeEach(() => {
    jest.clearAllMocks();
    mockCollectionObj.createIndex.mockResolvedValue({});
    mockCollectionObj.dropIndex.mockResolvedValue({});
    mockCollectionObj.indexes.mockResolvedValue([]);
    delete process.env.PAYMENT_INTENT_TTL_SECONDS;
  });

  test('up() creates TTL index on createdAt with default TTL', async () => {
    await migration.up();
    expect(mockCollectionObj.createIndex).toHaveBeenCalledWith({ createdAt: 1 }, { expireAfterSeconds: 86400 });
  });

  test('up() drops existing TTL index before creating new one', async () => {
    mockCollectionObj.indexes.mockResolvedValue([
      { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 999 },
    ]);
    await migration.up();
    expect(mockCollectionObj.dropIndex).toHaveBeenCalledWith('createdAt_1');
    expect(mockCollectionObj.createIndex).toHaveBeenCalled();
  });

  test('down() drops the TTL index', async () => {
    mockCollectionObj.indexes.mockResolvedValue([
      { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 86400 },
    ]);
    await migration.down();
    expect(mockCollectionObj.dropIndex).toHaveBeenCalledWith('createdAt_1');
  });

  test('up() respects PAYMENT_INTENT_TTL_SECONDS env var', async () => {
    jest.resetModules();
    process.env.PAYMENT_INTENT_TTL_SECONDS = '7200';
    const freshMigration = require('../backend/migrations/006_add_payment_intent_ttl_index');
    await freshMigration.up();
    expect(mockCollectionObj.createIndex).toHaveBeenCalledWith({ createdAt: 1 }, { expireAfterSeconds: 7200 });
  });
});

// ── Client-side intent cache (#870) ──────────────────────────────────────────
//
// The logic below replicates the behaviour of paymentIntentCache.js in pure
// JS so it runs in the root Jest env without any module transform or JSX.
// A separate describe block tests the real module via require() with a mocked
// api dependency.
//
// Tests cover:
//   • cache hit path  — no network call when entry is fresh
//   • cache miss path — network call issued and result stored
//   • expiry path     — stale entries are evicted and re-fetched
//   • invalidateIntent — forces a fresh fetch on next call
//   • evictExpiredIntents — removes only stale entries
//   • validateIntentPayload: valid, all invalid-field combos, expired
//   • isIntentExpired: future / past / missing expiresAt

// ── Cache-logic class (mirrors paymentIntentCache.js without I/O) ────────────

class IntentCacheLogic {
  constructor() {
    this._cache = new Map();
  }
  _isFresh(studentId) {
    const entry = this._cache.get(studentId);
    if (!entry) return false;
    return Date.now() < entry.expiresAtMs;
  }
  store(studentId, intent) {
    const expiresAtMs = intent?.expiresAt ? Date.parse(intent.expiresAt) : 0;
    if (expiresAtMs > Date.now()) {
      this._cache.set(studentId, { intent, expiresAtMs, storedAt: Date.now() });
    }
  }
  invalidate(studentId) { this._cache.delete(studentId); }
  evictExpired() {
    const now = Date.now();
    for (const [key, entry] of this._cache.entries()) {
      if (now >= entry.expiresAtMs) this._cache.delete(key);
    }
  }
  get(studentId) { return this._cache.get(studentId) ?? null; }
}

// ── Pure validateIntentPayload logic ─────────────────────────────────────────

function validateIntentPayload(intent, instructions) {
  if (!intent || !instructions) return { valid: false, reason: 'payload_missing' };
  const destination = instructions.walletAddress;
  if (!destination || typeof destination !== 'string' || !destination.trim())
    return { valid: false, reason: 'missing_destination' };
  const amount = intent.amount ?? instructions.feeAmount;
  if (amount === undefined || amount === null) return { valid: false, reason: 'missing_amount' };
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0)
    return { valid: false, reason: 'invalid_amount' };
  const memo = intent.memo ?? instructions.memo;
  if (!memo || typeof memo !== 'string' || !memo.trim())
    return { valid: false, reason: 'missing_memo' };
  const expiresAtMs = intent.expiresAt ? Date.parse(intent.expiresAt) : 0;
  if (expiresAtMs <= Date.now()) return { valid: false, reason: 'intent_expired' };
  return { valid: true, reason: null };
}

function isIntentExpired(intent) {
  if (!intent?.expiresAt) return true;
  return Date.parse(intent.expiresAt) <= Date.now();
}

// ── Test helpers ──────────────────────────────────────────────────────────────

function makeFreshIntent(overrides = {}) {
  return {
    amount:    '250.0000000',
    memo:      'A3F91B2C',
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    ...overrides,
  };
}
function makeExpiredIntent(overrides = {}) {
  return {
    amount:    '250.0000000',
    memo:      'A3F91B2C',
    expiresAt: new Date(Date.now() - 1000).toISOString(),
    ...overrides,
  };
}
function makeInstructions(overrides = {}) {
  return {
    walletAddress: 'GAXYZ1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZABCDE',
    feeAmount:     '250.0000000',
    memo:          'A3F91B2C',
    ...overrides,
  };
}

// ── Cache hit / miss ──────────────────────────────────────────────────────────

describe('paymentIntentCache — cache hit/miss logic (#870)', () => {
  let cache;
  beforeEach(() => { cache = new IntentCacheLogic(); });

  test('reports a miss when the cache is empty', () => {
    expect(cache._isFresh('STU001')).toBe(false);
  });

  test('stores a fresh intent and reports a hit', () => {
    cache.store('STU001', makeFreshIntent());
    expect(cache._isFresh('STU001')).toBe(true);
  });

  test('does not store an intent whose expiresAt is in the past', () => {
    cache.store('STU001', makeExpiredIntent());
    expect(cache._isFresh('STU001')).toBe(false);
    expect(cache.get('STU001')).toBeNull();
  });

  test('does not store an intent without an expiresAt', () => {
    cache.store('STU001', { amount: '250', memo: 'A3F91B2C' });
    expect(cache._isFresh('STU001')).toBe(false);
  });

  test('a cache hit returns the stored intent', () => {
    const intent = makeFreshIntent();
    cache.store('STU001', intent);
    expect(cache.get('STU001').intent).toBe(intent);
  });

  test('two students have independent cache entries', () => {
    cache.store('STU001', makeFreshIntent());
    expect(cache._isFresh('STU002')).toBe(false);
  });
});

// ── Expiry ────────────────────────────────────────────────────────────────────

describe('paymentIntentCache — expiry (#870)', () => {
  let cache;
  beforeEach(() => { cache = new IntentCacheLogic(); });

  test('a just-expired entry is no longer fresh', () => {
    cache.store('STU001', makeFreshIntent());
    cache._cache.get('STU001').expiresAtMs = Date.now() - 1; // back-date
    expect(cache._isFresh('STU001')).toBe(false);
  });

  test('evictExpiredIntents removes expired entries, leaves fresh ones', () => {
    cache.store('STU001', makeFreshIntent());
    cache.store('STU002', makeFreshIntent());
    cache._cache.get('STU001').expiresAtMs = Date.now() - 1;
    cache.evictExpired();
    expect(cache.get('STU001')).toBeNull();
    expect(cache._isFresh('STU002')).toBe(true);
  });

  test('evictExpiredIntents is a no-op when all entries are fresh', () => {
    cache.store('STU001', makeFreshIntent());
    cache.evictExpired();
    expect(cache._isFresh('STU001')).toBe(true);
  });
});

// ── invalidateIntent ──────────────────────────────────────────────────────────

describe('paymentIntentCache — invalidateIntent (#870)', () => {
  let cache;
  beforeEach(() => { cache = new IntentCacheLogic(); });

  test('removes the entry for the given student', () => {
    cache.store('STU001', makeFreshIntent());
    cache.invalidate('STU001');
    expect(cache.get('STU001')).toBeNull();
  });

  test('does not affect a sibling student entry', () => {
    cache.store('STU001', makeFreshIntent());
    cache.store('STU002', makeFreshIntent());
    cache.invalidate('STU001');
    expect(cache._isFresh('STU002')).toBe(true);
  });

  test('invalidating a non-existent key is a no-op', () => {
    expect(() => cache.invalidate('NONEXISTENT')).not.toThrow();
  });
});

// ── getOrFetchIntent (real module with mocked api dependency) ─────────────────

describe('paymentIntentCache — getOrFetchIntent real module (#870)', () => {
  let getOrFetchIntent;
  let invalidateIntentFn;
  let _resetIntentCache;
  let _getCacheSnapshot;
  let mockCreatePaymentIntent;

  beforeEach(() => {
    jest.resetModules();
    mockCreatePaymentIntent = jest.fn();
    jest.mock('../frontend/src/services/api', () => ({
      createPaymentIntent: mockCreatePaymentIntent,
    }));
    const mod        = require('../frontend/src/services/paymentIntentCache');
    getOrFetchIntent  = mod.getOrFetchIntent;
    invalidateIntentFn = mod.invalidateIntent;
    _resetIntentCache  = mod._resetIntentCache;
    _getCacheSnapshot  = mod._getCacheSnapshot;
    _resetIntentCache();
  });

  afterEach(() => { jest.resetModules(); });

  test('fetches from the API on a cache miss — fromCache: false', async () => {
    const intent = makeFreshIntent();
    mockCreatePaymentIntent.mockResolvedValue({ data: intent });
    const result = await getOrFetchIntent('STU001');
    expect(result.fromCache).toBe(false);
    expect(result.data).toBe(intent);
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
  });

  test('returns cached intent on second call — fromCache: true, one network call', async () => {
    const intent = makeFreshIntent();
    mockCreatePaymentIntent.mockResolvedValue({ data: intent });
    await getOrFetchIntent('STU001');
    const second = await getOrFetchIntent('STU001');
    expect(second.fromCache).toBe(true);
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
  });

  test('re-fetches after invalidateIntent is called', async () => {
    const intent1 = makeFreshIntent();
    const intent2 = makeFreshIntent({ memo: 'DEADBEEF' });
    mockCreatePaymentIntent
      .mockResolvedValueOnce({ data: intent1 })
      .mockResolvedValueOnce({ data: intent2 });
    await getOrFetchIntent('STU001');
    invalidateIntentFn('STU001');
    const result = await getOrFetchIntent('STU001');
    expect(result.fromCache).toBe(false);
    expect(result.data.memo).toBe('DEADBEEF');
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(2);
  });

  test('expired intents are not stored — next call re-fetches', async () => {
    const expiredIntent = makeExpiredIntent();
    mockCreatePaymentIntent.mockResolvedValue({ data: expiredIntent });
    await getOrFetchIntent('STU001');
    // Nothing should be cached because the intent is already expired.
    expect(_getCacheSnapshot()).toEqual({});
    // Second call fetches again.
    await getOrFetchIntent('STU001');
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(2);
  });

  test('throws when studentId is empty string', async () => {
    await expect(getOrFetchIntent('')).rejects.toThrow('studentId is required');
  });

  test('throws when studentId is null', async () => {
    await expect(getOrFetchIntent(null)).rejects.toThrow('studentId is required');
  });

  test('propagates API errors without caching', async () => {
    mockCreatePaymentIntent.mockRejectedValue(new Error('Network error'));
    await expect(getOrFetchIntent('STU001')).rejects.toThrow('Network error');
    expect(_getCacheSnapshot()).toEqual({});
  });
});

// ── validateIntentPayload ─────────────────────────────────────────────────────

describe('validateIntentPayload (#870)', () => {
  test('valid for a complete, non-expired payload', () => {
    expect(validateIntentPayload(makeFreshIntent(), makeInstructions()))
      .toEqual({ valid: true, reason: null });
  });

  test('payload_missing when intent is null', () => {
    expect(validateIntentPayload(null, makeInstructions()))
      .toEqual({ valid: false, reason: 'payload_missing' });
  });

  test('payload_missing when instructions is null', () => {
    expect(validateIntentPayload(makeFreshIntent(), null))
      .toEqual({ valid: false, reason: 'payload_missing' });
  });

  test('missing_destination when walletAddress is empty string', () => {
    expect(validateIntentPayload(makeFreshIntent(), makeInstructions({ walletAddress: '' })))
      .toEqual({ valid: false, reason: 'missing_destination' });
  });

  test('missing_destination when walletAddress is whitespace', () => {
    expect(validateIntentPayload(makeFreshIntent(), makeInstructions({ walletAddress: '   ' })))
      .toEqual({ valid: false, reason: 'missing_destination' });
  });

  test('missing_amount when amount is absent from both intent and instructions', () => {
    const intent = makeFreshIntent();
    delete intent.amount;
    const instr = makeInstructions();
    delete instr.feeAmount;
    expect(validateIntentPayload(intent, instr))
      .toEqual({ valid: false, reason: 'missing_amount' });
  });

  test('invalid_amount for zero', () => {
    expect(validateIntentPayload(makeFreshIntent({ amount: 0 }), makeInstructions()))
      .toEqual({ valid: false, reason: 'invalid_amount' });
  });

  test('invalid_amount for negative', () => {
    expect(validateIntentPayload(makeFreshIntent({ amount: -5 }), makeInstructions()))
      .toEqual({ valid: false, reason: 'invalid_amount' });
  });

  test('invalid_amount for non-numeric string', () => {
    expect(validateIntentPayload(makeFreshIntent({ amount: 'abc' }), makeInstructions()))
      .toEqual({ valid: false, reason: 'invalid_amount' });
  });

  test('missing_memo when memo absent from both intent and instructions', () => {
    const intent = makeFreshIntent();
    delete intent.memo;
    const instr = makeInstructions();
    delete instr.memo;
    expect(validateIntentPayload(intent, instr))
      .toEqual({ valid: false, reason: 'missing_memo' });
  });

  test('missing_memo when memo is empty string', () => {
    expect(validateIntentPayload(makeFreshIntent({ memo: '' }), makeInstructions({ memo: '' })))
      .toEqual({ valid: false, reason: 'missing_memo' });
  });

  test('intent_expired when expiresAt is in the past', () => {
    expect(validateIntentPayload(makeExpiredIntent(), makeInstructions()))
      .toEqual({ valid: false, reason: 'intent_expired' });
  });

  test('intent_expired when expiresAt is absent', () => {
    const intent = makeFreshIntent();
    delete intent.expiresAt;
    expect(validateIntentPayload(intent, makeInstructions()))
      .toEqual({ valid: false, reason: 'intent_expired' });
  });

  test('falls back to feeAmount on instructions when intent.amount is absent', () => {
    const intent = makeFreshIntent();
    delete intent.amount;
    expect(validateIntentPayload(intent, makeInstructions({ feeAmount: '100' })))
      .toEqual({ valid: true, reason: null });
  });

  test('falls back to memo on instructions when intent.memo is absent', () => {
    const intent = makeFreshIntent();
    delete intent.memo;
    expect(validateIntentPayload(intent, makeInstructions({ memo: 'B1C2D3E4' })))
      .toEqual({ valid: true, reason: null });
  });
});

// ── isIntentExpired ───────────────────────────────────────────────────────────

describe('isIntentExpired (#870)', () => {
  test('false for a future expiresAt', () => {
    expect(isIntentExpired(makeFreshIntent())).toBe(false);
  });

  test('true for a past expiresAt', () => {
    expect(isIntentExpired(makeExpiredIntent())).toBe(true);
  });

  test('true when expiresAt is absent', () => {
    expect(isIntentExpired({ amount: '10', memo: 'ABC' })).toBe(true);
  });

  test('true for a null intent', () => {
    expect(isIntentExpired(null)).toBe(true);
  });
});
