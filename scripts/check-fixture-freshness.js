#!/usr/bin/env node
'use strict';
/**
 * check-fixture-freshness.js — Asserts that testnet fixture accounts are fresh.
 *
 * Reads the fixture state file (default: /tmp/testnet-fixtures-state.json)
 * and checks that provisionedAt is within MAX_FIXTURE_AGE_HOURS hours.
 *
 * Usage:
 *   node scripts/check-fixture-freshness.js [state-file-path]
 *
 * Environment variables:
 *   MAX_FIXTURE_AGE_HOURS — max age in hours (default: 24)
 *
 * Exits 0 if fresh, 1 if stale or missing.
 */

const fs = require('fs');
const path = require('path');

const stateFile = process.argv[2] || '/tmp/testnet-fixtures-state.json';
const maxAgeHours = parseInt(process.env.MAX_FIXTURE_AGE_HOURS || '24', 10);

if (!fs.existsSync(stateFile)) {
  console.error(`[fixture-freshness] State file not found: ${stateFile}`);
  console.error('[fixture-freshness] Run scripts/provision-testnet-fixtures.sh to provision fixtures');
  process.exit(1);
}

let state;
try {
  state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
} catch (e) {
  console.error(`[fixture-freshness] Failed to parse state file: ${e.message}`);
  process.exit(1);
}

if (!state.provisionedAt) {
  console.error('[fixture-freshness] State file missing provisionedAt field');
  process.exit(1);
}

const provisionedAt = new Date(state.provisionedAt);
if (isNaN(provisionedAt.getTime())) {
  console.error(`[fixture-freshness] Invalid provisionedAt value: ${state.provisionedAt}`);
  process.exit(1);
}

const ageMs = Date.now() - provisionedAt.getTime();
const ageHours = ageMs / (1000 * 60 * 60);
const maxAgeMs = maxAgeHours * 60 * 60 * 1000;

if (ageMs > maxAgeMs) {
  console.error(
    `[fixture-freshness] Fixtures are STALE: age=${ageHours.toFixed(1)}h, max=${maxAgeHours}h`,
  );
  console.error('[fixture-freshness] Run scripts/provision-testnet-fixtures.sh to refresh');
  process.exit(1);
}

console.log(
  `[fixture-freshness] Fixtures are FRESH: age=${ageHours.toFixed(1)}h, max=${maxAgeHours}h`,
);
console.log(
  `[fixture-freshness] Network: ${state.network || 'unknown'}, Accounts: ${(state.accounts || []).length}`,
);
process.exit(0);
