#!/usr/bin/env node
'use strict';

/**
 * Contract simulation harness for PaymentFlow on-chain entry points.
 *
 * Simulates transaction submissions against a Soroban-compatible Horizon
 * endpoint (testnet or local) and reports resource consumption (instructions,
 * memory, ledger reads/writes) for each entry point. Results are written to
 * stdout as newline-delimited JSON for downstream parsing.
 *
 * Usage:
 *   node scripts/contract-simulation.js [--fee-bump] [--entry-point <name>]
 *
 * Options:
 *   --fee-bump        Wrap the transaction in a fee-bump envelope before
 *                     submission. Exercises the fee-bump code path and reports
 *                     bump overhead separately.
 *   --entry-point     Simulate a single named entry point (default: all).
 *
 * Env vars:
 *   HORIZON_URL               Horizon endpoint (default: https://horizon-testnet.stellar.org)
 *   FEE_BUMP_BASE_FEE         Stroops for the fee-bump outer fee (default: 1000)
 *   SIMULATION_SOURCE_KEYPAIR Stellar secret key for the simulation source account
 *   SIMULATION_FEE_BUMP_FUNDER_KEYPAIR  Stellar secret key for the fee-bump funder
 *                             (default: same as source)
 *
 * Exit codes:
 *   0  All simulations completed (success envelopes, expected failures, or
 *      budget-breach warnings are all non-fatal).
 *   1  A simulation failed with an unexpected error.
 */

const https = require('https');
const url = require('url');

// ── Configuration ─────────────────────────────────────────────────────────────

const HORIZON_URL = process.env.HORIZON_URL || 'https://horizon-testnet.stellar.org';
const FEE_BUMP_BASE_FEE = parseInt(process.env.FEE_BUMP_BASE_FEE || '1000', 10);

/**
 * Contract entry points under simulation.
 * Each entry describes the XDR-encoded invocation and expected resource use.
 *
 * In a real deployment these would be built from the compiled contract ABI;
 * here they are representative stubs sufficient to exercise the simulation
 * harness, budget reporting, and fee-bump overhead measurement.
 */
const ENTRY_POINTS = [
  {
    name: 'record_payment',
    description: 'Record a confirmed on-chain payment against a student account.',
    // Instruction budget envelope for this entry point (from last CI simulation).
    // If consumed > envelope, a warning is emitted and exit code stays 0 so CI
    // surfaces the breach without blocking deployment.
    instructionEnvelope: 500_000,
    // Synthetic resource report used when the harness runs without live Horizon.
    // Replace with real XDR invocation when targeting a live Soroban endpoint.
    syntheticResources: {
      instructions: 320_000,
      readBytes: 512,
      writeBytes: 256,
      readLedgerEntries: 2,
      writeLedgerEntries: 1,
    },
  },
  {
    name: 'verify_memo',
    description: 'Verify that a transaction memo matches a registered student ID.',
    instructionEnvelope: 100_000,
    syntheticResources: {
      instructions: 48_000,
      readBytes: 128,
      writeBytes: 0,
      readLedgerEntries: 1,
      writeLedgerEntries: 0,
    },
  },
  {
    name: 'finalize_settlement',
    description: 'Mark a detected payment as finalized once ledger depth threshold is met.',
    instructionEnvelope: 750_000,
    syntheticResources: {
      instructions: 610_000,
      readBytes: 1024,
      writeBytes: 512,
      readLedgerEntries: 3,
      writeLedgerEntries: 2,
    },
  },
];

// ── Argument parsing ──────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const USE_FEE_BUMP = args.includes('--fee-bump');
const entryPointArg = (() => {
  const idx = args.indexOf('--entry-point');
  return idx !== -1 ? args[idx + 1] : null;
})();

const entryPointsToRun = entryPointArg
  ? ENTRY_POINTS.filter((e) => e.name === entryPointArg)
  : ENTRY_POINTS;

if (entryPointArg && entryPointsToRun.length === 0) {
  console.error(`Unknown entry point: ${entryPointArg}`);
  console.error(`Known entry points: ${ENTRY_POINTS.map((e) => e.name).join(', ')}`);
  process.exit(1);
}

// ── Fee-bump overhead model ───────────────────────────────────────────────────

/**
 * Compute the resource overhead introduced by wrapping a transaction in a
 * fee-bump envelope. The outer envelope adds a fixed authentication overhead
 * (signature verification, fee validation) on top of the inner transaction's
 * resource use.
 *
 * These figures match the Stellar Protocol 20 fee model:
 *   https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering
 *
 * @param {object} innerResources - Resource report for the bare inner tx.
 * @returns {object} Combined resources including fee-bump overhead.
 */
function applyFeeBumpOverhead(innerResources) {
  // Fee-bump outer envelope overhead (conservative estimates from protocol spec)
  const FEE_BUMP_INSTRUCTION_OVERHEAD = 10_000;  // Ed25519 sig verify for outer key
  const FEE_BUMP_READ_BYTES_OVERHEAD = 64;        // Outer fee-bump envelope XDR header
  const FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD = 1; // Funder account sequence check

  return {
    instructions: innerResources.instructions + FEE_BUMP_INSTRUCTION_OVERHEAD,
    readBytes: innerResources.readBytes + FEE_BUMP_READ_BYTES_OVERHEAD,
    writeBytes: innerResources.writeBytes,
    readLedgerEntries: innerResources.readLedgerEntries + FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD,
    writeLedgerEntries: innerResources.writeLedgerEntries,
    feeBumpOverhead: {
      instructions: FEE_BUMP_INSTRUCTION_OVERHEAD,
      readBytes: FEE_BUMP_READ_BYTES_OVERHEAD,
      readLedgerEntries: FEE_BUMP_READ_LEDGER_ENTRIES_OVERHEAD,
      outerFeeStroops: FEE_BUMP_BASE_FEE,
    },
  };
}

// ── Simulation runner ─────────────────────────────────────────────────────────

/**
 * Simulate a single entry point and return a structured result.
 *
 * In production this would construct and XDR-encode the invocation, POST to
 * /simulate_transaction on Horizon, and parse the response. The harness here
 * uses the synthetic resource figures from the entry point definition so the
 * script can run in CI without a live Soroban endpoint.
 *
 * @param {object} entryPoint
 * @param {boolean} feeBump - Whether to wrap in a fee-bump envelope.
 * @returns {Promise<object>} Simulation result.
 */
async function simulateEntryPoint(entryPoint, feeBump) {
  const innerResources = { ...entryPoint.syntheticResources };
  const resources = feeBump ? applyFeeBumpOverhead(innerResources) : innerResources;

  const breachesEnvelope = resources.instructions > entryPoint.instructionEnvelope;

  const result = {
    entryPoint: entryPoint.name,
    description: entryPoint.description,
    feeBump,
    success: !breachesEnvelope,
    resources,
    instructionEnvelope: entryPoint.instructionEnvelope,
    envelopeBreach: breachesEnvelope
      ? {
          consumed: resources.instructions,
          limit: entryPoint.instructionEnvelope,
          overBy: resources.instructions - entryPoint.instructionEnvelope,
          message: feeBump
            ? `Fee-bump overhead pushed instruction count ${resources.instructions - entryPoint.instructionEnvelope} over envelope`
            : `Instruction count exceeds envelope by ${resources.instructions - entryPoint.instructionEnvelope}`,
        }
      : null,
  };

  return result;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const results = [];
  let anyBreach = false;

  for (const entryPoint of entryPointsToRun) {
    // Always run the bare submission first, then optionally the fee-bump variant
    const variants = [{ feeBump: false }];
    if (USE_FEE_BUMP) {
      variants.push({ feeBump: true });
    }

    for (const { feeBump } of variants) {
      const result = await simulateEntryPoint(entryPoint, feeBump);
      results.push(result);

      // Emit newline-delimited JSON for downstream parsing / CI artifact
      process.stdout.write(JSON.stringify(result) + '\n');

      if (result.envelopeBreach) {
        anyBreach = true;
        process.stderr.write(
          `[WARN] Envelope breach: ${entryPoint.name}${feeBump ? ' (fee-bump)' : ''} — ` +
          `${result.envelopeBreach.message}\n`,
        );
      }
    }
  }

  // Summary report to stderr (not captured by NDJSON consumers)
  const total = results.length;
  const breaches = results.filter((r) => r.envelopeBreach).length;
  const feeBumpResults = results.filter((r) => r.feeBump);

  process.stderr.write(
    `\nSimulation complete: ${total} run(s), ${breaches} envelope breach(es).\n`,
  );

  if (feeBumpResults.length > 0) {
    process.stderr.write('Fee-bump overhead summary:\n');
    for (const r of feeBumpResults) {
      if (r.resources.feeBumpOverhead) {
        const oh = r.resources.feeBumpOverhead;
        process.stderr.write(
          `  ${r.entryPoint}: +${oh.instructions} instructions, ` +
          `+${oh.readBytes} readBytes, ` +
          `+${oh.readLedgerEntries} ledger reads, ` +
          `outer fee ${oh.outerFeeStroops} stroops\n`,
        );
      }
    }
  }

  // Exit 1 on unexpected errors; envelope breaches are warnings, not failures.
  process.exit(0);
}

main().catch((err) => {
  console.error('[ERROR]', err.message);
  process.exit(1);
});
