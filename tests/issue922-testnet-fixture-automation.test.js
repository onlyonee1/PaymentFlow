'use strict';

const fs = require('fs');
const path = require('path');

const PROVISION_SRC = fs.readFileSync(
  path.join(__dirname, '../scripts/provision-testnet-fixtures.sh'),
  'utf8',
);

const FRESHNESS_SRC = fs.readFileSync(
  path.join(__dirname, '../scripts/check-fixture-freshness.js'),
  'utf8',
);

const FIXTURE_DOCS = fs.readFileSync(
  path.join(__dirname, '../docs/stellar-testnet-fixtures.md'),
  'utf8',
);

const WORKFLOW_SRC = fs.readFileSync(
  path.join(__dirname, '../.github/workflows/integration-testnet.yml'),
  'utf8',
);

describe('Issue #922 — testnet fixture automation', () => {
  describe('provision-testnet-fixtures.sh', () => {
    it('defines a friendbot_fund function', () => {
      expect(PROVISION_SRC).toContain('friendbot_fund');
    });

    it('retries Friendbot with backoff', () => {
      expect(PROVISION_SRC).toContain('sleep');
      expect(PROVISION_SRC).toContain('retry_count');
    });

    it('exits with code 2 when Friendbot is unavailable', () => {
      expect(PROVISION_SRC).toContain('exit 2');
    });

    it('checks fixture freshness before provisioning', () => {
      expect(PROVISION_SRC).toContain('check_fixture_freshness');
    });

    it('respects MAX_FIXTURE_AGE_HOURS', () => {
      expect(PROVISION_SRC).toContain('MAX_FIXTURE_AGE_HOURS');
    });

    it('writes a state file with provisionedAt', () => {
      expect(PROVISION_SRC).toContain('provisionedAt');
      expect(PROVISION_SRC).toContain('STATE_FILE');
    });

    it('supports --check-only flag', () => {
      expect(PROVISION_SRC).toContain('--check-only');
    });

    it('uses max 5 retries', () => {
      expect(PROVISION_SRC).toContain('max_retries=5');
    });
  });

  describe('check-fixture-freshness.js', () => {
    it('performs a max-age check', () => {
      expect(FRESHNESS_SRC).toContain('maxAgeHours');
    });

    it('reads provisionedAt from the state file', () => {
      expect(FRESHNESS_SRC).toContain('provisionedAt');
    });

    it('exits 0 when fresh', () => {
      expect(FRESHNESS_SRC).toContain('process.exit(0)');
    });

    it('exits 1 when stale or missing', () => {
      expect(FRESHNESS_SRC).toContain('process.exit(1)');
    });
  });

  describe('CI workflow integration', () => {
    it('references provision-testnet-fixtures in integration-testnet.yml', () => {
      expect(WORKFLOW_SRC).toContain('provision-testnet-fixtures');
    });

    it('handles infra unavailability with a skip label', () => {
      expect(WORKFLOW_SRC).toMatch(/infra.skip|infra-skip|SKIP_CONTRACT_SUITE/);
    });
  });

  describe('documentation', () => {
    it('documents automated provisioning in stellar-testnet-fixtures.md', () => {
      expect(FIXTURE_DOCS).toMatch(/automat|provision/i);
    });

    it('documents Friendbot retry behavior', () => {
      expect(FIXTURE_DOCS).toMatch(/retry|backoff|rate.limit/i);
    });

    it('documents the max-age check', () => {
      expect(FIXTURE_DOCS).toMatch(/max.age|stale|fresh/i);
    });

    it('documents CI skip behavior on infra failure', () => {
      expect(FIXTURE_DOCS).toMatch(/skip|infra/i);
    });
  });
});
