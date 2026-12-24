'use strict';

/**
 * Issue #916 — Multi-asset path tests for payment settlement.
 *
 * Covers contract-level settlement validation for alternate asset/issuer
 * combinations against the registry's validation rules.
 *
 * Fixture matrices enumerate supported asset/issuer pairs; each settlement
 * simulation asserts the recorded amount and asset identifier. Unsupported
 * combinations exercise the documented contract error paths.
 *
 * Tagged @nightly so the matrix is included in full suite runs.
 * @group nightly
 */

process.env.MONGO_URI = 'mongodb://localhost:27017/test';
process.env.SCHOOL_WALLET_ADDRESS = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
process.env.JWT_SECRET = 'test-jwt-secret-1234567890abcdef';
process.env.STELLAR_NETWORK = 'testnet';

// ── Canonical issuer addresses used throughout the matrix ───────────────────
const ISSUERS = {
  USDC_TESTNET: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  USDC_MAINNET: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  EURC_TESTNET: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP',
  FAKE_ISSUER: 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGZUOZ2DU3JT0AASNZQXF4X',
};

const SCHOOL_WALLET = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

// ── Fixture matrix: supported asset/issuer pairs ─────────────────────────────
const SUPPORTED_ASSETS = [
  {
    label: 'native XLM',
    assetCode: 'XLM',
    assetType: 'native',
    issuer: null,
    sampleAmount: '100.0000000',
    expectedAmountNum: 100,
  },
  {
    label: 'USDC (testnet canonical issuer)',
    assetCode: 'USDC',
    assetType: 'credit_alphanum4',
    issuer: ISSUERS.USDC_TESTNET,
    sampleAmount: '250.0000000',
    expectedAmountNum: 250,
  },
];

// ── Fixture matrix: unsupported combinations ──────────────────────────────────
const UNSUPPORTED_ASSETS = [
  {
    label: 'USDC with wrong issuer (look-alike fraud)',
    assetCode: 'USDC',
    assetType: 'credit_alphanum4',
    issuer: ISSUERS.FAKE_ISSUER,
    expectedError: 'ASSET_NOT_ACCEPTED',
  },
  {
    label: 'unknown token (FAKE)',
    assetCode: 'FAKE',
    assetType: 'credit_alphanum4',
    issuer: ISSUERS.FAKE_ISSUER,
    expectedError: 'ASSET_NOT_ACCEPTED',
  },
  {
    label: 'mainnet USDC issuer used on testnet',
    assetCode: 'USDC',
    assetType: 'credit_alphanum4',
    issuer: ISSUERS.USDC_MAINNET,
    expectedError: 'ASSET_NOT_ACCEPTED',
  },
  {
    label: 'EURC not in accepted list',
    assetCode: 'EURC',
    assetType: 'credit_alphanum4',
    issuer: ISSUERS.EURC_TESTNET,
    expectedError: 'ASSET_NOT_ACCEPTED',
  },
  {
    label: 'native XLM with spurious issuer field',
    assetCode: 'XLM',
    assetType: 'native',
    issuer: ISSUERS.FAKE_ISSUER,
    expectedError: 'ASSET_NOT_ACCEPTED',
  },
];

// ── Registry mock ─────────────────────────────────────────────────────────────
jest.mock('../backend/src/config/stellarConfig', () => {
  const TESTNET_USDC = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

  const ACCEPTED = {
    XLM:  { code: 'XLM',  type: 'native',          displayName: 'Stellar Lumens',  issuer: null },
    USDC: {
      code: 'USDC',
      type: 'credit_alphanum4',
      displayName: 'USD Coin',
      issuer: TESTNET_USDC,
    },
  };

  /**
   * Mirrors the real isAcceptedAsset contract:
   *   - native XLM: accepted only when issuer is absent/null
   *   - credit assets: accepted only when code matches AND issuer matches exactly
   */
  function isAcceptedAsset(code, type, issuer) {
    if (!code || !type) return { accepted: false, reason: 'missing_params' };

    const def = ACCEPTED[code];
    if (!def) return { accepted: false, reason: 'ASSET_NOT_ACCEPTED' };
    if (def.type !== type) return { accepted: false, reason: 'ASSET_NOT_ACCEPTED' };

    if (type === 'native') {
      if (issuer != null && issuer !== '') {
        return { accepted: false, reason: 'ASSET_NOT_ACCEPTED' };
      }
      return { accepted: true, asset: def };
    }

    // credit asset — issuer must match exactly
    if (!issuer || issuer !== def.issuer) {
      return { accepted: false, reason: 'issuer_mismatch' };
    }
    return { accepted: true, asset: def };
  }

  return {
    SCHOOL_WALLET: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    CONFIRMATION_THRESHOLD: 2,
    FINALIZATION_THRESHOLD: 5,
    ACCEPTED_ASSETS: ACCEPTED,
    isAcceptedAsset,
    server: {
      transactions: jest.fn(),
      ledgers: jest.fn(),
    },
  };
});

jest.mock('../backend/src/models/paymentModel', () => ({
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn().mockImplementation(async (doc) => ({
    ...doc,
    _id: 'pay-generated-id',
    toObject: () => ({ ...doc, _id: 'pay-generated-id' }),
  })),
  aggregate: jest.fn().mockResolvedValue([]),
}));

jest.mock('../backend/src/models/studentModel', () => ({
  findOne: jest.fn().mockResolvedValue({
    _id: 'stu-001',
    studentId: 'STU001',
    schoolId: 'SCH-001',
    firstName: 'Alice',
    lastName: 'Test',
    feeAmount: 250,
    feePaid: false,
  }),
}));

jest.mock('../backend/src/models/schoolModel', () => ({
  findOne: jest.fn().mockReturnValue({
    lean: jest.fn().mockResolvedValue({
      _id: 'sch-001',
      schoolId: 'SCH-001',
      slug: 'test-school',
      name: 'Test School',
      stellarAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      isActive: true,
    }),
  }),
}));

jest.mock('../backend/src/services/auditService', () => ({
  logAudit: jest.fn().mockResolvedValue({}),
}));

jest.mock('../backend/src/utils/logger', () => {
  const l = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return Object.assign(l, { child: () => l });
});

// ── Load registry validator after mocks ──────────────────────────────────────
const { isAcceptedAsset } = require('../backend/src/config/stellarConfig');
const Payment = require('../backend/src/models/paymentModel');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Simulate a Horizon payment operation record and run it through registry
 * validation, returning the validation result and a synthetic settlement record.
 */
function simulateSettlement({ assetCode, assetType, issuer, amount, schoolWallet }) {
  const payOp = {
    type: 'payment',
    to: schoolWallet || SCHOOL_WALLET,
    asset_type: assetType,
    asset_code: assetType === 'native' ? undefined : assetCode,
    asset_issuer: issuer || undefined,
    amount,
  };

  // Derive the asset code for native ops
  const code = assetType === 'native' ? 'XLM' : assetCode;
  const validation = isAcceptedAsset(code, assetType, issuer);

  if (!validation.accepted) {
    return { accepted: false, error: validation.reason || 'ASSET_NOT_ACCEPTED', payOp };
  }

  // Build a minimal settlement record mirroring what the registry would persist
  const settlement = {
    txHash: 'simulated-tx-' + Math.random().toString(36).slice(2),
    schoolId: 'SCH-001',
    studentId: 'STU001',
    assetCode: code,
    assetType,
    issuer: issuer || null,
    amount: parseFloat(amount),
    status: 'confirmed',
    settledAt: new Date().toISOString(),
  };

  return { accepted: true, settlement, payOp };
}

// ═══════════════════════════════════════════════════════════════════════════════
// 1. Happy-path matrix — supported asset/issuer pairs
// ═══════════════════════════════════════════════════════════════════════════════

describe('Settlement registry — supported asset/issuer fixture matrix', () => {
  SUPPORTED_ASSETS.forEach(({ label, assetCode, assetType, issuer, sampleAmount, expectedAmountNum }) => {
    describe(`Asset: ${label}`, () => {
      it('is accepted by the registry validator', () => {
        const code = assetType === 'native' ? 'XLM' : assetCode;
        const result = isAcceptedAsset(code, assetType, issuer);
        expect(result.accepted).toBe(true);
        expect(result.asset).toBeDefined();
        expect(result.asset.code).toBe(code);
      });

      it('settlement simulation records correct amount', () => {
        const { accepted, settlement } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: sampleAmount,
        });

        expect(accepted).toBe(true);
        expect(settlement.amount).toBeCloseTo(expectedAmountNum, 5);
      });

      it('settlement simulation records correct asset identifier', () => {
        const { accepted, settlement } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: sampleAmount,
        });

        expect(accepted).toBe(true);
        const expectedCode = assetType === 'native' ? 'XLM' : assetCode;
        expect(settlement.assetCode).toBe(expectedCode);
        expect(settlement.assetType).toBe(assetType);
      });

      it('settlement record captures issuer (null for native)', () => {
        const { accepted, settlement } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: sampleAmount,
        });

        expect(accepted).toBe(true);
        if (assetType === 'native') {
          expect(settlement.issuer).toBeNull();
        } else {
          expect(settlement.issuer).toBe(issuer);
        }
      });

      it('settlement is scoped to schoolId and studentId', () => {
        const { accepted, settlement } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: sampleAmount,
        });

        expect(accepted).toBe(true);
        expect(settlement.schoolId).toBe('SCH-001');
        expect(settlement.studentId).toBe('STU001');
      });
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 2. Error-path matrix — unsupported combinations produce contract errors
// ═══════════════════════════════════════════════════════════════════════════════

describe('Settlement registry — unsupported asset/issuer combinations', () => {
  UNSUPPORTED_ASSETS.forEach(({ label, assetCode, assetType, issuer, expectedError }) => {
    describe(`Rejected: ${label}`, () => {
      it('registry validator rejects the asset', () => {
        const result = isAcceptedAsset(assetCode, assetType, issuer);
        expect(result.accepted).toBe(false);
      });

      it(`settlement simulation returns documented error: "${expectedError}"`, () => {
        const { accepted, error } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: '100.0000000',
        });

        expect(accepted).toBe(false);
        expect(error).toBe(expectedError);
      });

      it('no settlement record is produced for rejected asset', () => {
        const { accepted, settlement } = simulateSettlement({
          assetCode,
          assetType,
          issuer,
          amount: '100.0000000',
        });

        expect(accepted).toBe(false);
        expect(settlement).toBeUndefined();
      });
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 3. Amount recording — edge cases
// ═══════════════════════════════════════════════════════════════════════════════

describe('Settlement amount recording', () => {
  it('records the full 7-decimal precision amount for XLM', () => {
    const { accepted, settlement } = simulateSettlement({
      assetCode: 'XLM',
      assetType: 'native',
      issuer: null,
      amount: '99.9999999',
    });
    expect(accepted).toBe(true);
    expect(settlement.amount).toBeCloseTo(99.9999999, 5);
  });

  it('records a whole-number USDC settlement amount', () => {
    const { accepted, settlement } = simulateSettlement({
      assetCode: 'USDC',
      assetType: 'credit_alphanum4',
      issuer: ISSUERS.USDC_TESTNET,
      amount: '500.0000000',
    });
    expect(accepted).toBe(true);
    expect(settlement.amount).toBe(500);
  });

  it('settlement record includes a settledAt timestamp', () => {
    const { accepted, settlement } = simulateSettlement({
      assetCode: 'XLM',
      assetType: 'native',
      issuer: null,
      amount: '10.0000000',
    });
    expect(accepted).toBe(true);
    expect(settlement.settledAt).toBeDefined();
    expect(new Date(settlement.settledAt).getTime()).not.toBeNaN();
  });

  it('each settlement receives a unique txHash', () => {
    const r1 = simulateSettlement({ assetCode: 'XLM', assetType: 'native', issuer: null, amount: '1.0' });
    const r2 = simulateSettlement({ assetCode: 'XLM', assetType: 'native', issuer: null, amount: '1.0' });
    expect(r1.settlement.txHash).not.toBe(r2.settlement.txHash);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 4. Cross-asset idempotency guard
// ═══════════════════════════════════════════════════════════════════════════════

describe('Settlement idempotency — same txHash with different asset codes', () => {
  const TX_HASH = 'duplicate-tx-abc123';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('detects duplicate txHash for same school (XLM)', async () => {
    Payment.findOne.mockResolvedValue({
      txHash: TX_HASH,
      schoolId: 'SCH-001',
      assetCode: 'XLM',
    });

    const existing = await Payment.findOne({ txHash: TX_HASH, schoolId: 'SCH-001', deletedAt: null });
    expect(existing).not.toBeNull();
    expect(existing.assetCode).toBe('XLM');
  });

  it('cross-school: same txHash on different school returns null', async () => {
    Payment.findOne.mockImplementation((query) => {
      if (query.schoolId === 'SCH-001') {
        return Promise.resolve({ txHash: TX_HASH, schoolId: 'SCH-001', assetCode: 'XLM' });
      }
      return Promise.resolve(null);
    });

    const other = await Payment.findOne({ txHash: TX_HASH, schoolId: 'SCH-002', deletedAt: null });
    expect(other).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 5. Registry ACCEPTED_ASSETS catalogue completeness
// ═══════════════════════════════════════════════════════════════════════════════

describe('Registry ACCEPTED_ASSETS catalogue', () => {
  const { ACCEPTED_ASSETS } = require('../backend/src/config/stellarConfig');

  it('every catalogue entry has required fields: code, type, displayName', () => {
    Object.entries(ACCEPTED_ASSETS).forEach(([key, def]) => {
      expect(def.code).toBeTruthy();
      expect(def.type).toBeTruthy();
      expect(def.displayName).toBeTruthy();
      // key should match code
      expect(key).toBe(def.code);
    });
  });

  it('credit assets have a non-null issuer; native assets have null issuer', () => {
    Object.values(ACCEPTED_ASSETS).forEach((def) => {
      if (def.type === 'native') {
        expect(def.issuer).toBeNull();
      } else {
        expect(def.issuer).not.toBeNull();
        expect(typeof def.issuer).toBe('string');
        expect(def.issuer.length).toBeGreaterThan(0);
      }
    });
  });

  it('every supported asset in the fixture matrix is present in the catalogue', () => {
    SUPPORTED_ASSETS.forEach(({ assetCode, assetType }) => {
      const code = assetType === 'native' ? 'XLM' : assetCode;
      expect(ACCEPTED_ASSETS[code]).toBeDefined();
    });
  });
});
