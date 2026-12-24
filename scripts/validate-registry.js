'use strict';

/**
 * scripts/validate-registry.js
 *
 * Validates contracts/registry.json against the rules codified in
 * contracts/registry.schema.json without requiring any third-party
 * schema-validation library.
 *
 * Rules enforced:
 *   - Every entry must have exactly the six required fields (no extras).
 *   - `network`     — one of: mainnet, testnet, futurenet
 *   - `contractId`  — string, 56–72 characters
 *   - `wasmHash`    — 64-char lowercase hex string (/^[0-9a-f]{64}$/)
 *   - `abiVersion`  — semver (/^\d+\.\d+\.\d+$/)
 *   - `deployedAt`  — parseable ISO 8601 date-time
 *   - `active`      — boolean
 *   - No duplicate contractIds.
 *   - Duplicate (network + wasmHash) pairs produce a warning but do not fail.
 *
 * Exit codes:
 *   0 — registry is valid
 *   1 — one or more validation errors found
 *
 * Usage:
 *   node scripts/validate-registry.js
 */

const fs   = require('fs');
const path = require('path');

const REGISTRY_PATH = path.resolve(__dirname, '..', 'contracts', 'registry.json');
const SCHEMA_PATH   = path.resolve(__dirname, '..', 'contracts', 'registry.schema.json');

const REQUIRED_FIELDS = ['network', 'contractId', 'wasmHash', 'abiVersion', 'deployedAt', 'active'];
const VALID_NETWORKS  = ['mainnet', 'testnet', 'futurenet'];
const WASM_HASH_RE    = /^[0-9a-f]{64}$/;
const ABI_VERSION_RE  = /^\d+\.\d+\.\d+$/;

// ── Load files ────────────────────────────────────────────────────────────────

function loadJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    console.error(`ERROR: ${label} not found at ${filePath}`);
    process.exit(1);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`ERROR: ${label} is not valid JSON — ${err.message}`);
    process.exit(1);
  }
}

// ── Validation helpers ────────────────────────────────────────────────────────

function validateEntry(entry, index, errors) {
  const prefix = `Entry [${index}]`;

  // --- type check: must be a plain object ---
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    errors.push(`${prefix}: expected an object but got ${Array.isArray(entry) ? 'array' : typeof entry}`);
    return;
  }

  const keys = Object.keys(entry);

  // --- no extra fields ---
  for (const key of keys) {
    if (!REQUIRED_FIELDS.includes(key)) {
      errors.push(`${prefix}: unexpected field "${key}" — only ${REQUIRED_FIELDS.join(', ')} are allowed`);
    }
  }

  // --- required fields present ---
  for (const field of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(entry, field)) {
      errors.push(`${prefix}: missing required field "${field}"`);
    }
  }

  // --- network ---
  if (Object.prototype.hasOwnProperty.call(entry, 'network')) {
    if (!VALID_NETWORKS.includes(entry.network)) {
      errors.push(
        `${prefix}: "network" must be one of [${VALID_NETWORKS.join(', ')}], got "${entry.network}"`
      );
    }
  }

  // --- contractId ---
  if (Object.prototype.hasOwnProperty.call(entry, 'contractId')) {
    if (typeof entry.contractId !== 'string') {
      errors.push(`${prefix}: "contractId" must be a string`);
    } else if (entry.contractId.length < 56 || entry.contractId.length > 72) {
      errors.push(
        `${prefix}: "contractId" must be 56–72 characters long, got ${entry.contractId.length}`
      );
    }
  }

  // --- wasmHash ---
  if (Object.prototype.hasOwnProperty.call(entry, 'wasmHash')) {
    if (typeof entry.wasmHash !== 'string') {
      errors.push(`${prefix}: "wasmHash" must be a string`);
    } else if (!WASM_HASH_RE.test(entry.wasmHash)) {
      errors.push(
        `${prefix}: "wasmHash" must be a 64-character lowercase hex string, got "${entry.wasmHash}"`
      );
    }
  }

  // --- abiVersion ---
  if (Object.prototype.hasOwnProperty.call(entry, 'abiVersion')) {
    if (typeof entry.abiVersion !== 'string') {
      errors.push(`${prefix}: "abiVersion" must be a string`);
    } else if (!ABI_VERSION_RE.test(entry.abiVersion)) {
      errors.push(
        `${prefix}: "abiVersion" must be a semver string (e.g. "1.0.0"), got "${entry.abiVersion}"`
      );
    }
  }

  // --- deployedAt ---
  if (Object.prototype.hasOwnProperty.call(entry, 'deployedAt')) {
    if (typeof entry.deployedAt !== 'string') {
      errors.push(`${prefix}: "deployedAt" must be a string`);
    } else {
      const parsed = new Date(entry.deployedAt);
      if (isNaN(parsed.getTime())) {
        errors.push(
          `${prefix}: "deployedAt" must be a valid ISO 8601 date-time, got "${entry.deployedAt}"`
        );
      }
    }
  }

  // --- active ---
  if (Object.prototype.hasOwnProperty.call(entry, 'active')) {
    if (typeof entry.active !== 'boolean') {
      errors.push(`${prefix}: "active" must be a boolean, got ${typeof entry.active}`);
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  const registry = loadJson(REGISTRY_PATH, 'contracts/registry.json');
  // Load schema so the script has an explicit dependency on it; schema rules
  // are cross-checked but validation is done manually without ajv.
  loadJson(SCHEMA_PATH, 'contracts/registry.schema.json');

  if (!Array.isArray(registry)) {
    console.error('ERROR: contracts/registry.json must be a JSON array');
    process.exit(1);
  }

  if (registry.length === 0) {
    console.error('ERROR: contracts/registry.json must contain at least one entry');
    process.exit(1);
  }

  const errors   = [];
  const warnings = [];

  // Per-entry validation
  for (let i = 0; i < registry.length; i++) {
    validateEntry(registry[i], i, errors);
  }

  // Duplicate contractId detection
  const seenContractIds = new Map(); // contractId → first index
  for (let i = 0; i < registry.length; i++) {
    const entry = registry[i];
    if (typeof entry.contractId === 'string') {
      if (seenContractIds.has(entry.contractId)) {
        errors.push(
          `Entry [${i}]: duplicate contractId "${entry.contractId}" — ` +
          `first seen at entry [${seenContractIds.get(entry.contractId)}]`
        );
      } else {
        seenContractIds.set(entry.contractId, i);
      }
    }
  }

  // Duplicate (network + wasmHash) detection — warning only
  const seenNetworkHash = new Map(); // "network:wasmHash" → first index
  for (let i = 0; i < registry.length; i++) {
    const entry = registry[i];
    if (typeof entry.network === 'string' && typeof entry.wasmHash === 'string') {
      const key = `${entry.network}:${entry.wasmHash}`;
      if (seenNetworkHash.has(key)) {
        warnings.push(
          `Entry [${i}]: duplicate (network + wasmHash) combination ` +
          `"${entry.network} / ${entry.wasmHash}" — ` +
          `first seen at entry [${seenNetworkHash.get(key)}]. ` +
          `Two different contractIds should not share the same Wasm binary on the same network.`
        );
      } else {
        seenNetworkHash.set(key, i);
      }
    }
  }

  // ── Report ──────────────────────────────────────────────────────────────────

  if (warnings.length > 0) {
    console.warn('\nWARNINGS:');
    for (const w of warnings) {
      console.warn(`  ⚠  ${w}`);
    }
  }

  if (errors.length > 0) {
    console.error('\nVALIDATION FAILED — contracts/registry.json has the following errors:\n');
    for (const e of errors) {
      console.error(`  ✗  ${e}`);
    }
    console.error(`\n${errors.length} error(s) found.`);
    process.exit(1);
  }

  console.log(
    `✓ contracts/registry.json is valid — ${registry.length} entr${registry.length === 1 ? 'y' : 'ies'} passed all checks.`
  );
  process.exit(0);
}

main();
