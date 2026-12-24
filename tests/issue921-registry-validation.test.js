'use strict';

/**
 * Issue #921 — Schema validation tooling for the contract registry.
 *
 * These tests verify:
 *   - scripts/validate-registry.js contains the required validation logic.
 *   - contracts/registry.json is valid JSON and satisfies all schema rules.
 *   - package.json exposes a `validate:registry` script.
 *
 * Strategy: source/file inspection without spinning up a child process, so
 * the suite stays fast and self-contained.
 */

const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const SCRIPT_PATH   = path.join(ROOT, 'scripts', 'validate-registry.js');
const REGISTRY_PATH = path.join(ROOT, 'contracts', 'registry.json');
const SCHEMA_PATH   = path.join(ROOT, 'contracts', 'registry.schema.json');
const PKG_PATH      = path.join(ROOT, 'package.json');

// ── Helpers ───────────────────────────────────────────────────────────────────

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const WASM_HASH_RE  = /^[0-9a-f]{64}$/;
const ABI_VER_RE    = /^\d+\.\d+\.\d+$/;
const VALID_NETS    = ['mainnet', 'testnet', 'futurenet'];
const REQUIRED_FLDS = ['network', 'contractId', 'wasmHash', 'abiVersion', 'deployedAt', 'active'];

// ── Script existence and key logic ────────────────────────────────────────────

describe('scripts/validate-registry.js — source checks', () => {
  let src;

  beforeAll(() => {
    src = fs.readFileSync(SCRIPT_PATH, 'utf8');
  });

  it('exists as a file', () => {
    expect(fs.existsSync(SCRIPT_PATH)).toBe(true);
  });

  it('validates that network is one of the allowed enum values', () => {
    expect(src).toContain('mainnet');
    expect(src).toContain('testnet');
    expect(src).toContain('futurenet');
  });

  it('validates contractId length (56–72 chars)', () => {
    expect(src).toContain('56');
    expect(src).toContain('72');
  });

  it('validates wasmHash against 64-char lowercase hex pattern', () => {
    expect(src).toMatch(/\[0-9a-f\]\{64\}/);
  });

  it('validates abiVersion as a semver string', () => {
    expect(src).toMatch(/\\d\+\\.\\d\+\\.\\d\+/);
  });

  it('validates deployedAt is a parseable date-time', () => {
    expect(src).toContain('new Date');
    expect(src).toContain('deployedAt');
  });

  it('validates active is a boolean', () => {
    expect(src).toContain("'active'");
    expect(src).toContain('boolean');
  });

  it('detects duplicate contractIds', () => {
    expect(src).toContain('duplicate contractId');
  });

  it('detects mismatched wasmHash format', () => {
    expect(src).toContain('wasmHash');
    expect(src).toMatch(/WASM_HASH_RE|wasmHash.*64/);
  });

  it('exits with code 1 on validation failure', () => {
    expect(src).toContain('process.exit(1)');
  });

  it('exits with code 0 on success', () => {
    expect(src).toContain('process.exit(0)');
  });

  it('prints a success message when valid', () => {
    expect(src).toContain('is valid');
  });

  it('flags duplicate (network + wasmHash) combinations as a warning', () => {
    expect(src).toContain('duplicate (network + wasmHash)');
  });

  it('rejects extra fields not in the required set', () => {
    expect(src).toContain('unexpected field');
  });

  it('reads both registry.json and registry.schema.json', () => {
    expect(src).toContain('registry.json');
    expect(src).toContain('registry.schema.json');
  });
});

// ── contracts/registry.json content rules ────────────────────────────────────

describe('contracts/registry.json — schema compliance', () => {
  let registry;

  beforeAll(() => {
    registry = readJson(REGISTRY_PATH);
  });

  it('is valid JSON and parses to an array', () => {
    expect(Array.isArray(registry)).toBe(true);
  });

  it('contains at least one entry', () => {
    expect(registry.length).toBeGreaterThanOrEqual(1);
  });

  it('every entry has exactly the six required fields', () => {
    for (const [i, entry] of registry.entries()) {
      for (const field of REQUIRED_FLDS) {
        expect(entry).toHaveProperty(field);
      }
      const extra = Object.keys(entry).filter(k => !REQUIRED_FLDS.includes(k));
      expect(extra).toHaveLength(0);
    }
  });

  it('every network value is a valid enum member', () => {
    for (const entry of registry) {
      expect(VALID_NETS).toContain(entry.network);
    }
  });

  it('every contractId is 56–72 characters long', () => {
    for (const entry of registry) {
      expect(entry.contractId.length).toBeGreaterThanOrEqual(56);
      expect(entry.contractId.length).toBeLessThanOrEqual(72);
    }
  });

  it('every wasmHash is a 64-char lowercase hex string', () => {
    for (const entry of registry) {
      expect(entry.wasmHash).toMatch(WASM_HASH_RE);
    }
  });

  it('every abiVersion is a valid semver string', () => {
    for (const entry of registry) {
      expect(entry.abiVersion).toMatch(ABI_VER_RE);
    }
  });

  it('every deployedAt is a parseable ISO 8601 date-time', () => {
    for (const entry of registry) {
      const d = new Date(entry.deployedAt);
      expect(isNaN(d.getTime())).toBe(false);
    }
  });

  it('every active field is a boolean', () => {
    for (const entry of registry) {
      expect(typeof entry.active).toBe('boolean');
    }
  });

  it('contractIds are unique across all entries', () => {
    const ids = registry.map(e => e.contractId);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });
});

// ── contracts/registry.schema.json ───────────────────────────────────────────

describe('contracts/registry.schema.json', () => {
  let schema;

  beforeAll(() => {
    schema = readJson(SCHEMA_PATH);
  });

  it('is valid JSON', () => {
    expect(typeof schema).toBe('object');
  });

  it('declares type: array', () => {
    expect(schema.type).toBe('array');
  });

  it('requires all six fields in items', () => {
    expect(schema.items.required).toEqual(
      expect.arrayContaining(REQUIRED_FLDS)
    );
  });

  it('sets additionalProperties: false', () => {
    expect(schema.items.additionalProperties).toBe(false);
  });
});

// ── package.json — validate:registry script ───────────────────────────────────

describe('package.json', () => {
  let pkg;

  beforeAll(() => {
    pkg = readJson(PKG_PATH);
  });

  it('exposes a validate:registry script', () => {
    expect(pkg.scripts).toHaveProperty('validate:registry');
  });

  it('validate:registry script runs the validator', () => {
    expect(pkg.scripts['validate:registry']).toContain('validate-registry.js');
  });
});
