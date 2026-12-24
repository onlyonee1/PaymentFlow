#!/usr/bin/env node
'use strict';

/**
 * rotate-fixture-accounts.js
 *
 * Derives deterministic Stellar testnet fixture accounts from a rotating
 * HMAC-SHA256 seed keyed on the period start date, writes a fixture manifest
 * to tests/fixtures/fixture-manifest.json, and archives accounts from the
 * previous period.
 *
 * Rotation cadence: weekly, every Monday UTC.
 * Run manually or in CI before contract suites execute.
 *
 * Usage:
 *   node scripts/rotate-fixture-accounts.js
 *
 * The script is network-free and requires only Node.js built-ins.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'tests', 'fixtures', 'fixture-manifest.json');
const CONFIG_PATH = path.join(ROOT, 'config', 'fixture-seed-config.json');

/**
 * Derive `count` deterministic fixture accounts from a seed key and period start.
 * Each account's public key is derived via HMAC-SHA256(seedKey, "<periodStart>:account:<i>"),
 * encoded as a G-prefixed 56-character alphanumeric string to match Stellar's
 * public key format convention used in tests.
 *
 * @param {string} seedKey    - HMAC key for this period (from fixture-seed-config.json)
 * @param {string} periodStart - ISO date string, e.g. "2025-07-07"
 * @param {number} count       - number of accounts to derive (default 5)
 * @returns {{ alias: string, publicKey: string, creationHeight: number, balance: number }[]}
 */
function deriveFixtureAccounts(seedKey, periodStart, count = 5) {
  const accounts = [];
  for (let i = 0; i < count; i++) {
    const hmac = crypto.createHmac('sha256', seedKey);
    hmac.update(`${periodStart}:account:${i}`);
    // Produce a hex digest, then encode into a G-prefixed 56-char uppercase key.
    // Characters outside [A-Z2-7] (Stellar uses base32) are replaced with their
    // numeric digit or 'X', keeping the key deterministic and test-safe.
    const digest = hmac.digest('hex').toUpperCase();
    const body = digest
      .split('')
      .map((c) => (/[A-Z0-9]/.test(c) ? c : 'X'))
      .join('')
      .slice(0, 55);
    const publicKey = 'G' + body;

    accounts.push({
      alias: `fixture-account-${i}`,
      publicKey,
      creationHeight: 0, // CI or operator fills this after friendbot funding
      balance: 10000,    // initial testnet XLM balance
    });
  }
  return accounts;
}

/**
 * Build a full fixture manifest for the given period, archiving any accounts
 * from previous periods.
 *
 * @param {string} seedKey
 * @param {string} periodStart - ISO date, e.g. "2025-07-07"
 * @param {{ alias, publicKey, creationHeight, balance, archived? }[]} previousAccounts
 * @returns {{ generatedAt: string, periodStart: string, periodEnd: string, accounts: object[] }}
 */
function generateManifest(seedKey, periodStart, previousAccounts = []) {
  const start = new Date(periodStart);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 7);

  const currentAccounts = deriveFixtureAccounts(seedKey, periodStart).map((a) => ({
    ...a,
    archived: false,
  }));

  // Archive all accounts that belonged to earlier periods.
  const archivedAccounts = previousAccounts
    .filter((a) => !a.archived)
    .map((a) => ({ ...a, archived: true }));

  const alreadyArchived = previousAccounts.filter((a) => a.archived);

  return {
    generatedAt: new Date().toISOString(),
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: end.toISOString().slice(0, 10),
    accounts: [...currentAccounts, ...archivedAccounts, ...alreadyArchived],
  };
}

// ── CLI entrypoint ──────────────────────────────────────────────────────────
if (require.main === module) {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const { currentPeriodStart, seeds } = config;

    // Use the seed entry matching the current period, falling back to the latest.
    const seedEntry =
      seeds.find((s) => s.period === currentPeriodStart) || seeds[seeds.length - 1];

    if (!seedEntry) {
      console.error('No seed entry found in fixture-seed-config.json');
      process.exit(1);
    }

    // Load any existing manifest to archive old accounts.
    let previousAccounts = [];
    if (fs.existsSync(MANIFEST_PATH)) {
      try {
        const existing = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
        if (existing.periodStart !== currentPeriodStart) {
          previousAccounts = existing.accounts || [];
        }
      } catch (_) {
        // Corrupt manifest — start fresh.
      }
    }

    const manifest = generateManifest(seedEntry.seedHmacKey, currentPeriodStart, previousAccounts);

    fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');

    console.log(`✓ Fixture manifest written to ${MANIFEST_PATH}`);
    console.log(`  Period: ${manifest.periodStart} → ${manifest.periodEnd}`);
    console.log(`  Active accounts: ${manifest.accounts.filter((a) => !a.archived).length}`);
    console.log(`  Archived accounts: ${manifest.accounts.filter((a) => a.archived).length}`);
  } catch (err) {
    console.error('rotate-fixture-accounts failed:', err.message);
    process.exit(1);
  }
}

module.exports = { deriveFixtureAccounts, generateManifest };
