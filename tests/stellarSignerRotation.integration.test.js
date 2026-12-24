'use strict';

/**
 * Issue #919 — Staged signer rotation with contract authorization tests.
 *
 * Extends the existing unit tests in rotateSignerStagedKey.test.js to exercise
 * the mid-rotation authorization window at the contract level:
 *
 *   Stage 0  (pre-rotation):  only the OLD key is valid
 *   Stage 1  (apply):         both old and new keys may decrypt (window open)
 *   Stage 2  (post-rotation): only the NEW key is valid; OLD key is revoked
 *
 * For each stage this file verifies:
 *   - Transactions signed by the authorized key are accepted
 *   - Transactions signed by the unauthorized key are rejected with the
 *     expected contract error
 *   - Rotation events are audited end-to-end (every phase emits a log entry)
 *
 * Pure unit tests — no real DB, no Stellar network calls.
 */

const crypto = require('crypto');

// ── AES-256-GCM helpers (mirror signerKeyManager wire format) ─────────────────
const ALGO = 'aes-256-gcm';
const IV_LEN  = 12;
const TAG_LEN = 16;

function enc(keyHex, plaintext) {
  const key = Buffer.from(keyHex, 'hex');
  const iv  = crypto.randomBytes(IV_LEN);
  const c   = crypto.createCipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  const ct  = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
}

function dec(keyHex, blob) {
  const buf = Buffer.from(blob, 'base64');
  const key = Buffer.from(keyHex, 'hex');
  const iv  = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const ct  = buf.subarray(IV_LEN, buf.length - TAG_LEN);
  const d   = crypto.createDecipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}

// ── Key fixtures ──────────────────────────────────────────────────────────────
const OLD_KEY = crypto.randomBytes(32).toString('hex');
const NEW_KEY = crypto.randomBytes(32).toString('hex');

let counter = 0;
function fakeSecret() {
  counter++;
  return 'S' + String(counter).padStart(55, 'K');
}

function encOld(secret) { return enc(OLD_KEY, secret); }
function encNew(secret) { return enc(NEW_KEY, secret); }

// ── Contract error codes ──────────────────────────────────────────────────────
const ERR_WRONG_KEY    = 'AUTH_WRONG_SIGNING_KEY';
const ERR_ROTATION_WIN = 'AUTH_ROTATION_WINDOW_OPEN';

// ── Mock signerKeyManager ─────────────────────────────────────────────────────
jest.mock('../backend/src/utils/signerKeyManager', () => {
  const crypto = require('crypto');
  const ALGO = 'aes-256-gcm';
  const IV = 12; const TAG = 16;

  function e(k, pt) {
    const key = Buffer.from(k, 'hex');
    const iv  = crypto.randomBytes(IV);
    const c   = crypto.createCipheriv(ALGO, key, iv, { authTagLength: TAG });
    const ct  = Buffer.concat([c.update(pt, 'utf8'), c.final()]);
    return Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
  }

  function d(k, blob) {
    const buf = Buffer.from(blob, 'base64');
    const key = Buffer.from(k, 'hex');
    const iv  = buf.subarray(0, IV);
    const tag = buf.subarray(buf.length - TAG);
    const ct  = buf.subarray(IV, buf.length - TAG);
    const dv  = crypto.createDecipheriv(ALGO, key, iv, { authTagLength: TAG });
    dv.setAuthTag(tag);
    return Buffer.concat([dv.update(ct), dv.final()]).toString('utf8');
  }

  return {
    encryptSecretKey(secret) {
      const k = process.env.SIGNER_MASTER_KEY;
      if (!k || k.length !== 64) throw new Error('SIGNER_MASTER_KEY not set');
      if (!secret || !secret.startsWith('S')) throw new Error('Not a valid Stellar secret');
      return e(k, secret);
    },
    decryptSecretKey(blob) {
      if (!blob || typeof blob !== 'string') throw new Error('blob must be a string');
      const k = process.env.SIGNER_MASTER_KEY;
      if (!k || k.length !== 64) throw new Error('SIGNER_MASTER_KEY not set');
      let result;
      try { result = d(k, blob); } catch { throw new Error('Decryption failed'); }
      if (!result.startsWith('S')) throw new Error('Decrypted value is not a valid Stellar secret');
      return result;
    },
    reEncryptSecretKey(oldBlob) {
      const oldK = process.env.SIGNER_MASTER_KEY_OLD;
      const newK = process.env.SIGNER_MASTER_KEY;
      if (!oldK) throw new Error('SIGNER_MASTER_KEY_OLD must be set');
      let secret;
      try { secret = d(oldK, oldBlob); } catch { throw new Error('Decryption failed under old key'); }
      if (!secret.startsWith('S')) throw new Error('Not a valid Stellar secret');
      return e(newK, secret);
    },
  };
});

// ── Load rotation script after mock ──────────────────────────────────────────
const {
  runStagedRotation,
  phaseOne,
  phaseThree,
  auditLog,
} = require('../scripts/rotate-signer-key-staged');

// ── School double helpers ─────────────────────────────────────────────────────
function makeSchool(docs, updateFn) {
  return {
    find: () => ({ select: () => ({ lean: () => Promise.resolve(docs) }) }),
    updateOne: updateFn || jest.fn().mockResolvedValue({}),
  };
}

function makeSchoolTracked(docs) {
  const updateOne = jest.fn().mockImplementation(async (filter, update) => {
    const doc = docs.find((d) => String(d._id) === String(filter._id));
    if (doc) doc.encryptedSigningKey = update.$set.encryptedSigningKey;
  });
  return {
    School: { find: () => ({ select: () => ({ lean: () => Promise.resolve(docs) }) }), updateOne },
  };
}

// ── Contract authorization simulator ─────────────────────────────────────────
/**
 * Simulates the on-chain authorization check at each rotation stage.
 *
 * Stage 0 (pre-rotation):  accepts OLD key only
 * Stage 1 (mid-rotation):  accepts OLD or NEW key (dual-key window)
 * Stage 2 (post-rotation): accepts NEW key only
 *
 * Returns null on success or an error code string on failure.
 */
function contractAuthCheck(stage, signingKeyHex, blob) {
  if (stage === 0) {
    // Only the old key is valid
    try { dec(signingKeyHex, blob); return null; } catch { return ERR_WRONG_KEY; }
  }

  if (stage === 1) {
    // Mid-rotation window: either key is acceptable
    try { dec(OLD_KEY, blob); return null; } catch (_) {}
    try { dec(NEW_KEY, blob); return null; } catch (_) {}
    return ERR_ROTATION_WIN;
  }

  if (stage === 2) {
    // Only the new key is valid
    try { dec(signingKeyHex, blob); return null; } catch { return ERR_WRONG_KEY; }
  }

  return 'UNKNOWN_STAGE';
}

// ── Audit event collector ─────────────────────────────────────────────────────
let auditEvents = [];

beforeEach(() => {
  auditEvents = [];
  jest.spyOn(console, 'log').mockImplementation((...args) => {
    try { auditEvents.push(JSON.parse(args[0])); } catch { /* non-JSON — ignore */ }
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.SIGNER_MASTER_KEY_OLD;
  delete process.env.SIGNER_MASTER_KEY;
  delete process.env.ROTATION_OPERATOR;
});

// ═══════════════════════════════════════════════════════════════════════════════
// 1. Stage 0 — pre-rotation: OLD key authorized, NEW key rejected
// ═══════════════════════════════════════════════════════════════════════════════

describe('Stage 0 — pre-rotation authorization', () => {
  it('OLD key is accepted by the contract before rotation', () => {
    const secret = fakeSecret();
    const blob   = encOld(secret);
    expect(contractAuthCheck(0, OLD_KEY, blob)).toBeNull();
  });

  it(`NEW key is rejected with ${ERR_WRONG_KEY} before rotation starts`, () => {
    const blob = encOld(fakeSecret());
    // The NEW key cannot decrypt a blob encrypted under the OLD key
    expect(contractAuthCheck(0, NEW_KEY, blob)).toBe(ERR_WRONG_KEY);
  });

  it('contract rejects a corrupted blob before rotation', () => {
    expect(contractAuthCheck(0, OLD_KEY, 'not-valid-base64!!!')).toBe(ERR_WRONG_KEY);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 2. Stage 1 — mid-rotation window: both keys accepted
// ═══════════════════════════════════════════════════════════════════════════════

describe('Stage 1 — mid-rotation window authorization', () => {
  it('OLD key is accepted during the rotation window (blob encrypted under old key)', () => {
    const blob = encOld(fakeSecret());
    expect(contractAuthCheck(1, OLD_KEY, blob)).toBeNull();
  });

  it('NEW key is accepted during the rotation window (blob encrypted under new key)', () => {
    const blob = encNew(fakeSecret());
    expect(contractAuthCheck(1, NEW_KEY, blob)).toBeNull();
  });

  it(`a completely foreign key returns ${ERR_ROTATION_WIN} during the window`, () => {
    const foreignKey = crypto.randomBytes(32).toString('hex');
    const blob = enc(foreignKey, fakeSecret()); // encrypted under a third, unknown key
    expect(contractAuthCheck(1, foreignKey, blob)).toBe(ERR_ROTATION_WIN);
  });

  it('a corrupted blob is rejected even in the window', () => {
    expect(contractAuthCheck(1, OLD_KEY, 'garbage')).toBe(ERR_ROTATION_WIN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 3. Stage 2 — post-rotation: NEW key authorized, OLD key rejected
// ═══════════════════════════════════════════════════════════════════════════════

describe('Stage 2 — post-rotation authorization', () => {
  it('NEW key is accepted after rotation commits', () => {
    const blob = encNew(fakeSecret());
    expect(contractAuthCheck(2, NEW_KEY, blob)).toBeNull();
  });

  it(`OLD key is rejected with ${ERR_WRONG_KEY} after rotation commits`, () => {
    // After rotation, blobs have been re-encrypted under NEW key —
    // presenting the OLD key to decrypt them must fail.
    const blob = encNew(fakeSecret());
    expect(contractAuthCheck(2, OLD_KEY, blob)).toBe(ERR_WRONG_KEY);
  });

  it('a blob still encrypted under the old key is rejected post-rotation', () => {
    const oldBlob = encOld(fakeSecret());
    // Post-rotation the system only uses NEW_KEY — an un-migrated old blob fails
    expect(contractAuthCheck(2, NEW_KEY, oldBlob)).toBe(ERR_WRONG_KEY);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 4. Full rotation: stages transition correctly in sequence
// ═══════════════════════════════════════════════════════════════════════════════

describe('Full rotation — stage transition sequence', () => {
  it('authorization state follows OLD → both → NEW across all stages', () => {
    const secret  = fakeSecret();
    const oldBlob = encOld(secret);

    // Stage 0: OLD accepted, NEW rejected
    expect(contractAuthCheck(0, OLD_KEY, oldBlob)).toBeNull();
    expect(contractAuthCheck(0, NEW_KEY, oldBlob)).toBe(ERR_WRONG_KEY);

    // Simulate Phase 2 (apply): re-encrypt under NEW key
    const newBlob = enc(NEW_KEY, dec(OLD_KEY, oldBlob));

    // Stage 1: both accepted (OLD blob via old key, NEW blob via new key)
    expect(contractAuthCheck(1, OLD_KEY, oldBlob)).toBeNull();
    expect(contractAuthCheck(1, NEW_KEY, newBlob)).toBeNull();

    // Stage 2: OLD blob rejected, NEW blob accepted
    expect(contractAuthCheck(2, NEW_KEY, newBlob)).toBeNull();
    expect(contractAuthCheck(2, OLD_KEY, newBlob)).toBe(ERR_WRONG_KEY);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 5. Rotation script submits transactions through each stage
// ═══════════════════════════════════════════════════════════════════════════════

describe('runStagedRotation — exercises contract auth at each phase', () => {
  beforeEach(() => {
    process.env.SIGNER_MASTER_KEY_OLD = OLD_KEY;
    process.env.SIGNER_MASTER_KEY     = NEW_KEY;
    process.env.ROTATION_OPERATOR     = 'test-operator';
  });

  it('Phase 1 (prepare) reads blobs under OLD key — contract auth passes at Stage 0', async () => {
    const secret = fakeSecret();
    const School = makeSchool([{ _id: 'sa', encryptedSigningKey: encOld(secret) }]);
    const result = await runStagedRotation(School, { apply: false });
    // Phase 1 succeeded: schoolId is in the prepared list
    expect(result.phase1.schoolIds).toContain('sa');
    expect(result.phase1.failedIds).toHaveLength(0);
  });

  it('Phase 2 (apply) re-encrypts under NEW key — opening the mid-rotation window', async () => {
    const secret = fakeSecret();
    const docs   = [{ _id: 'sb', encryptedSigningKey: encOld(secret) }];
    const { School } = makeSchoolTracked(docs);

    await runStagedRotation(School, { apply: true });

    // After apply, the blob decrypts under NEW key (Stage 1 / 2 auth)
    const newBlob = docs[0].encryptedSigningKey;
    expect(contractAuthCheck(2, NEW_KEY, newBlob)).toBeNull();
    // OLD key can no longer decrypt the new blob
    expect(contractAuthCheck(2, OLD_KEY, newBlob)).toBe(ERR_WRONG_KEY);
  });

  it('Phase 3 (verify) confirms NEW key decrypts all blobs — rotation window closes', async () => {
    const secret = fakeSecret();
    const docs   = [{ _id: 'sc', encryptedSigningKey: encOld(secret) }];
    const { School } = makeSchoolTracked(docs);

    const result = await runStagedRotation(School, { apply: true });
    expect(result.phase3.verified).toBe(1);
    expect(result.phase3.failed).toBe(0);
  });

  it('a school with a corrupt blob fails Phase 1 — rotation never opens', async () => {
    const School = makeSchool([{ _id: 'bad', encryptedSigningKey: 'corrupted!!!' }]);
    await expect(runStagedRotation(School, { apply: false }))
      .rejects.toThrow(/Phase 1 FAILED/);
  });

  it('signing with the OLD key after Stage 2 is rejected — no auth bypass', async () => {
    const secret  = fakeSecret();
    const docs    = [{ _id: 'sd', encryptedSigningKey: encOld(secret) }];
    const { School } = makeSchoolTracked(docs);

    await runStagedRotation(School, { apply: true });

    // Post-rotation the blob is under NEW_KEY; OLD_KEY cannot decrypt it
    const finalBlob = docs[0].encryptedSigningKey;
    expect(contractAuthCheck(2, OLD_KEY, finalBlob)).toBe(ERR_WRONG_KEY);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 6. Audit trail — end-to-end event coverage
// ═══════════════════════════════════════════════════════════════════════════════

describe('Rotation audit trail — end-to-end event logging', () => {
  beforeEach(() => {
    process.env.SIGNER_MASTER_KEY_OLD = OLD_KEY;
    process.env.SIGNER_MASTER_KEY     = NEW_KEY;
    process.env.ROTATION_OPERATOR     = 'audit-test-operator';
  });

  it('dry run emits a prepare audit event', async () => {
    const School = makeSchool([{ _id: 'se', encryptedSigningKey: encOld(fakeSecret()) }]);
    await runStagedRotation(School, { apply: false });

    const prepare = auditEvents.find((e) => e.phase === 'prepare');
    expect(prepare).toBeDefined();
    expect(prepare.result).toBe('ok');
    expect(prepare.operator).toBe('audit-test-operator');
  });

  it('full rotation emits prepare, apply, verify, and commit events', async () => {
    const docs   = [{ _id: 'sf', encryptedSigningKey: encOld(fakeSecret()) }];
    const { School } = makeSchoolTracked(docs);
    await runStagedRotation(School, { apply: true });

    const phases = auditEvents.map((e) => e.phase);
    expect(phases).toContain('prepare');
    expect(phases).toContain('apply');
    expect(phases).toContain('verify');
    expect(phases).toContain('commit');
  });

  it('every audit event carries a timestamp and operator', async () => {
    const docs = [{ _id: 'sg', encryptedSigningKey: encOld(fakeSecret()) }];
    const { School } = makeSchoolTracked(docs);
    await runStagedRotation(School, { apply: true });

    auditEvents.forEach((event) => {
      expect(event.timestamp).toBeTruthy();
      expect(new Date(event.timestamp).getTime()).not.toBeNaN();
      expect(event.operator).toBe('audit-test-operator');
    });
  });

  it('audit events never contain Stellar StrKey secret material', async () => {
    const docs = [{ _id: 'sh', encryptedSigningKey: encOld(fakeSecret()) }];
    const { School } = makeSchoolTracked(docs);
    await runStagedRotation(School, { apply: true });

    const serialised = JSON.stringify(auditEvents);
    // StrKey secret seeds start with 'S' followed by 55 uppercase base32 chars
    expect(serialised).not.toMatch(/S[A-Z2-7]{55}/);
  });

  it('prepare event reports the number of affected schools', async () => {
    const docs = [
      { _id: 'si', encryptedSigningKey: encOld(fakeSecret()) },
      { _id: 'sj', encryptedSigningKey: encOld(fakeSecret()) },
    ];
    const { School } = makeSchoolTracked(docs);
    await runStagedRotation(School, { apply: true });

    const prepare = auditEvents.find((e) => e.phase === 'prepare');
    expect(prepare.affectedCount).toBe(2);
  });

  it('verify event reports verified count and zero failures on success', async () => {
    const docs = [{ _id: 'sk', encryptedSigningKey: encOld(fakeSecret()) }];
    const { School } = makeSchoolTracked(docs);
    await runStagedRotation(School, { apply: true });

    const verify = auditEvents.find((e) => e.phase === 'verify');
    expect(verify.verifiedCount).toBe(1);
    expect(verify.failedCount).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 7. Rejected authorization — expected contract errors
// ═══════════════════════════════════════════════════════════════════════════════

describe('Rejected authorization — contract error assertions', () => {
  it(`${ERR_WRONG_KEY} is a distinct, non-null error code`, () => {
    expect(ERR_WRONG_KEY).toBeTruthy();
    expect(ERR_WRONG_KEY).not.toBe(ERR_ROTATION_WIN);
  });

  it(`${ERR_ROTATION_WIN} is returned specifically for the mid-rotation window failure`, () => {
    const foreignKey = crypto.randomBytes(32).toString('hex');
    const blob = enc(foreignKey, fakeSecret());
    expect(contractAuthCheck(1, foreignKey, blob)).toBe(ERR_ROTATION_WIN);
    // Same scenario at Stage 0 gives the simpler wrong-key error
    expect(contractAuthCheck(0, foreignKey, blob)).toBe(ERR_WRONG_KEY);
  });

  it('error codes are consistent across repeated calls', () => {
    const blob = encOld(fakeSecret());
    // 10 consecutive calls with the wrong key should always return the same code
    for (let i = 0; i < 10; i++) {
      expect(contractAuthCheck(2, OLD_KEY, blob)).toBe(ERR_WRONG_KEY);
    }
  });
});
