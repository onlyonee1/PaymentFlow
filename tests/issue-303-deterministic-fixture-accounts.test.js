'use strict';

const { deriveFixtureAccounts, generateManifest } = require('../scripts/rotate-fixture-accounts');

describe('deriveFixtureAccounts — determinism', () => {
  const SEED_KEY = 'test-seed-key-determinism';
  const PERIOD_START = '2025-07-14';

  it('returns the same public keys when called twice with identical arguments', () => {
    const first = deriveFixtureAccounts(SEED_KEY, PERIOD_START);
    const second = deriveFixtureAccounts(SEED_KEY, PERIOD_START);

    expect(first.length).toBe(second.length);
    first.forEach((account, i) => {
      expect(account.publicKey).toBe(second[i].publicKey);
    });
  });

  it('returns different accounts for different period starts', () => {
    const periodA = deriveFixtureAccounts(SEED_KEY, '2025-07-14');
    const periodB = deriveFixtureAccounts(SEED_KEY, '2025-07-21');

    const keysA = periodA.map((a) => a.publicKey);
    const keysB = periodB.map((a) => a.publicKey);

    keysA.forEach((key, i) => {
      expect(key).not.toBe(keysB[i]);
    });
  });

  it('returns different accounts for different seed keys', () => {
    const accountsA = deriveFixtureAccounts('seed-key-alpha', PERIOD_START);
    const accountsB = deriveFixtureAccounts('seed-key-beta', PERIOD_START);

    accountsA.forEach((account, i) => {
      expect(account.publicKey).not.toBe(accountsB[i].publicKey);
    });
  });

  it('returns the requested number of accounts', () => {
    expect(deriveFixtureAccounts(SEED_KEY, PERIOD_START, 3)).toHaveLength(3);
    expect(deriveFixtureAccounts(SEED_KEY, PERIOD_START, 7)).toHaveLength(7);
  });
});

describe('generateManifest — structure', () => {
  const SEED_KEY = 'test-seed-key-manifest';
  const PERIOD_START = '2025-07-14';

  it('returns an object with the required top-level fields', () => {
    const manifest = generateManifest(SEED_KEY, PERIOD_START);

    expect(manifest).toHaveProperty('generatedAt');
    expect(manifest).toHaveProperty('periodStart');
    expect(manifest).toHaveProperty('periodEnd');
    expect(manifest).toHaveProperty('accounts');
    expect(Array.isArray(manifest.accounts)).toBe(true);
  });

  it('sets periodEnd to 7 days after periodStart', () => {
    const manifest = generateManifest(SEED_KEY, PERIOD_START);
    const start = new Date(manifest.periodStart);
    const end = new Date(manifest.periodEnd);
    const diffDays = (end - start) / (1000 * 60 * 60 * 24);

    expect(diffDays).toBe(7);
  });

  it('marks current accounts as not archived', () => {
    const manifest = generateManifest(SEED_KEY, PERIOD_START);
    const currentAccounts = manifest.accounts.filter((a) => !a.archived);

    expect(currentAccounts.length).toBeGreaterThan(0);
    currentAccounts.forEach((account) => {
      expect(account.archived).toBe(false);
    });
  });

  it('marks previous accounts as archived when provided', () => {
    const previousAccounts = [
      {
        alias: 'fixture-account-0',
        publicKey: 'GPREVIOUSKEY000000000000000000000000000000000000000000000',
        creationHeight: 50000000,
        balance: 10000,
      },
    ];

    const manifest = generateManifest(SEED_KEY, PERIOD_START, previousAccounts);
    const archived = manifest.accounts.filter((a) => a.archived);

    expect(archived).toHaveLength(1);
    expect(archived[0].archived).toBe(true);
    expect(archived[0].alias).toBe('fixture-account-0');
  });

  it('includes both current and archived accounts in the manifest', () => {
    const previousAccounts = [
      {
        alias: 'fixture-account-old',
        publicKey: 'GOLDACCOUNTKEY00000000000000000000000000000000000000000000',
        creationHeight: 40000000,
        balance: 5000,
      },
    ];

    const manifest = generateManifest(SEED_KEY, PERIOD_START, previousAccounts);
    const current = manifest.accounts.filter((a) => !a.archived);
    const archived = manifest.accounts.filter((a) => a.archived);

    expect(current.length).toBeGreaterThan(0);
    expect(archived).toHaveLength(1);
  });
});
