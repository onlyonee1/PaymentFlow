'use strict';

const path = require('path');
const fs = require('fs');

const MANIFEST_PATH = path.resolve(__dirname, 'fixtures/fixture-manifest.json');

// Valid Stellar public key: starts with 'G', exactly 56 alphanumeric characters
const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z0-9]{55}$/;

describe('fixture-manifest.json — contract', () => {
  let manifest;

  beforeAll(() => {
    expect(fs.existsSync(MANIFEST_PATH)).toBe(true);
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    manifest = JSON.parse(raw);
  });

  it('has all required top-level fields', () => {
    expect(manifest).toHaveProperty('generatedAt');
    expect(manifest).toHaveProperty('periodStart');
    expect(manifest).toHaveProperty('periodEnd');
    expect(manifest).toHaveProperty('accounts');
    expect(Array.isArray(manifest.accounts)).toBe(true);
  });

  it('has at least one account entry', () => {
    expect(manifest.accounts.length).toBeGreaterThan(0);
  });

  describe('every account entry', () => {
    it('has the required fields: alias, publicKey, creationHeight, balance', () => {
      manifest.accounts.forEach((account, index) => {
        expect(account).toHaveProperty('alias'),
          `account[${index}] is missing 'alias'`;
        expect(account).toHaveProperty('publicKey'),
          `account[${index}] is missing 'publicKey'`;
        expect(account).toHaveProperty('creationHeight'),
          `account[${index}] is missing 'creationHeight'`;
        expect(account).toHaveProperty('balance'),
          `account[${index}] is missing 'balance'`;
      });
    });

    it('has a publicKey that matches the Stellar public key pattern (G + 55 alphanumeric chars)', () => {
      manifest.accounts.forEach((account, index) => {
        expect(account.publicKey).toMatch(STELLAR_PUBLIC_KEY_PATTERN),
          `account[${index}] publicKey "${account.publicKey}" does not match Stellar public key format`;
      });
    });
  });

  describe('non-archived accounts — fixture health', () => {
    let activeAccounts;

    beforeAll(() => {
      activeAccounts = manifest.accounts.filter((a) => !a.archived);
    });

    it('has at least one non-archived account', () => {
      expect(activeAccounts.length).toBeGreaterThan(0);
    });

    it('none have a negative creationHeight', () => {
      // creationHeight of 0 means the account has not yet been funded on testnet.
      // This is valid during the rotation window before accounts are funded.
      // CI enforces non-negative values; a separate runbook step funds and
      // updates the manifest with the real ledger height before contract suites run.
      activeAccounts.forEach((account, index) => {
        expect(account.creationHeight).toBeGreaterThanOrEqual(0),
          `active account[${index}] "${account.alias}" has invalid creationHeight ${account.creationHeight}`;
      });
    });

    it('none have a negative balance', () => {
      activeAccounts.forEach((account, index) => {
        expect(account.balance).toBeGreaterThanOrEqual(0),
          `active account[${index}] "${account.alias}" has negative balance ${account.balance}`;
      });
    });
  });

  describe('archived accounts', () => {
    it('all have archived set to true', () => {
      const archived = manifest.accounts.filter((a) => a.archived);
      archived.forEach((account, index) => {
        expect(account.archived).toBe(true),
          `archived account[${index}] does not have archived: true`;
      });
    });
  });
});
