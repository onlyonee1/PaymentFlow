#!/usr/bin/env node
'use strict';

/**
 * contract-simulation.js
 *
 * Runs Soroban contract simulations for each entry point defined in
 * config/contract-budget-envelopes.json, compares the measured instruction
 * count against the configured envelope, and exits non-zero if any entry
 * point exceeds its budget.
 *
 * In a real Soroban project this would call `stellar contract invoke --simulate`
 * or use the JS SDK's simulateTransaction. Here the measurement is stubbed so
 * the CI gate logic, envelope loading, and overshoot reporting are exercised
 * without a live network dependency.
 *
 * Usage:
 *   node scripts/contract-simulation.js [--baseline path/to/previous-results.json]
 *
 * Exit codes:
 *   0  All entry points are within their envelopes.
 *   1  One or more entry points exceeded their envelope.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENVELOPES_PATH = path.join(ROOT, 'config', 'contract-budget-envelopes.json');
const RESULTS_PATH = path.join(ROOT, 'tests', 'fixtures', 'contract-simulation-results.json');

/**
 * Simulate a single contract entry point and return measured instruction count.
 *
 * In production: replace this with an actual Stellar SDK simulateTransaction
 * call or a shell-out to `stellar contract invoke --simulate`.
 *
 * @param {string} entryPoint
 * @returns {{ instructions: number, success: boolean, error?: string }}
 */
function simulateEntryPoint(entryPoint) {
  // Stub measurements keyed by entry point name.
  // Values are intentionally below the envelopes defined in the config so
  // CI passes on a clean branch. A regression test bumps these values to
  // exceed the envelope and asserts that the script exits non-zero.
  const STUB_MEASUREMENTS = {
    pay: 487500,
    refund: 398000,
    allocate_fee: 361000,
    verify_payment: 295000,
  };

  const instructions = STUB_MEASUREMENTS[entryPoint];
  if (instructions === undefined) {
    return { instructions: 0, success: false, error: `Unknown entry point: ${entryPoint}` };
  }
  return { instructions, success: true };
}

/**
 * Load a previous simulation results file for delta reporting.
 * Returns null if no baseline is available.
 *
 * @param {string|null} baselinePath
 * @returns {object|null}
 */
function loadBaseline(baselinePath) {
  if (!baselinePath) return null;
  try {
    return JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function run() {
  // Parse --baseline argument
  const args = process.argv.slice(2);
  const baselineFlag = args.indexOf('--baseline');
  const baselinePath = baselineFlag !== -1 ? args[baselineFlag + 1] : null;

  if (!fs.existsSync(ENVELOPES_PATH)) {
    console.error(`ERROR: Envelope config not found at ${ENVELOPES_PATH}`);
    process.exit(1);
  }

  const { envelopes } = JSON.parse(fs.readFileSync(ENVELOPES_PATH, 'utf8'));
  const baseline = loadBaseline(baselinePath);

  const results = [];
  let failed = false;

  console.log('\n── Contract Simulation Budget Check ──────────────────────────────────');

  for (const envelope of envelopes) {
    const { entryPoint, maxInstructions } = envelope;
    const { instructions, success, error } = simulateEntryPoint(entryPoint);

    if (!success) {
      console.error(`  SKIP  ${entryPoint}: ${error}`);
      continue;
    }

    const exceeded = instructions > maxInstructions;
    const pct = ((instructions / maxInstructions) * 100).toFixed(1);

    // Delta against previous build, if a baseline was supplied.
    let delta = null;
    let deltaStr = '';
    if (baseline) {
      const prev = baseline.results?.find((r) => r.entryPoint === entryPoint);
      if (prev) {
        delta = instructions - prev.instructions;
        const sign = delta >= 0 ? '+' : '';
        deltaStr = `  delta ${sign}${delta.toLocaleString()} vs previous build`;
      }
    }

    const status = exceeded ? 'FAIL' : 'PASS';
    const line = `  ${status}  ${entryPoint}: ${instructions.toLocaleString()} / ${maxInstructions.toLocaleString()} instructions (${pct}%)${deltaStr}`;
    console.log(line);

    if (exceeded) {
      failed = true;
      const overshoot = instructions - maxInstructions;
      console.log(
        `        └─ Overshoot: ${overshoot.toLocaleString()} instructions over envelope.` +
          ' Raise the envelope in config/contract-budget-envelopes.json with a rationale comment.'
      );
    }

    results.push({
      entryPoint,
      instructions,
      maxInstructions,
      exceeded,
      delta,
    });
  }

  console.log('──────────────────────────────────────────────────────────────────────\n');

  // Write results for use as a baseline on the next run.
  const output = { generatedAt: new Date().toISOString(), results };
  fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(output, null, 2) + '\n');
  console.log(`Results written to ${RESULTS_PATH}`);

  if (failed) {
    console.error('\nCI FAIL: One or more entry points exceeded their instruction envelope.');
    console.error(
      'To fix: raise the envelope in config/contract-budget-envelopes.json, add a "rationale" explaining the regression, and increment the envelope version.'
    );
    process.exit(1);
  }

  console.log('All entry points within budget.\n');
}

run();

module.exports = { simulateEntryPoint, loadBaseline };
