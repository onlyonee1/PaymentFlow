'use strict';
/**
 * Tests for issue #926 — scheduled automated backup restore verification.
 *
 * Covers:
 *   - verify-latest-backup.sh exists and is executable
 *   - Script contains per-collection count check logic
 *   - Script contains dbStats consistency check
 *   - Script POSTs to backup-verify-heartbeat after success
 *   - docker-compose.yml backup-verify service uses a 7-day interval (604800 s)
 *   - docker-compose.yml backup-verify service depends on mongo-verify
 */

const fs   = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT        = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT, 'scripts', 'verify-latest-backup.sh');
const COMPOSE_PATH = path.join(ROOT, 'docker-compose.yml');

describe('#926 backup-verify schedule and consistency checks', () => {
  let scriptSource;
  let compose;

  beforeAll(() => {
    scriptSource = fs.readFileSync(SCRIPT_PATH, 'utf8');
    compose      = yaml.load(fs.readFileSync(COMPOSE_PATH, 'utf8'));
  });

  // ── Script existence and permissions ──────────────────────────────────

  test('verify-latest-backup.sh exists and is executable', () => {
    expect(() =>
      fs.accessSync(SCRIPT_PATH, fs.constants.X_OK)
    ).not.toThrow();
  });

  // ── Per-collection count assertions ───────────────────────────────────

  test('script contains per-collection countDocuments logic', () => {
    expect(scriptSource).toMatch(/collection/);
    expect(scriptSource).toMatch(/countDocuments/);
  });

  test('script enforces a 5% per-collection tolerance', () => {
    // The 5% threshold is expressed as the integer 5 in an arithmetic comparison
    expect(scriptSource).toMatch(/5.*tolerance|tolerance.*5|PCT.*5|5.*PCT/i);
  });

  // ── dbStats consistency check ──────────────────────────────────────────

  test('script contains a dbStats consistency check', () => {
    expect(scriptSource).toMatch(/dbStats/);
  });

  test('script verifies dbStats ok field equals 1', () => {
    expect(scriptSource).toMatch(/dbStats.*1|ok.*1/);
  });

  // ── Heartbeat POST after success ───────────────────────────────────────

  test('script POSTs to backup-verify-heartbeat endpoint after successful verification', () => {
    expect(scriptSource).toMatch(/backup-verify-heartbeat/);
  });

  // ── Exit trap summary line ─────────────────────────────────────────────

  test('script prints VERIFICATION PASSED on success', () => {
    expect(scriptSource).toMatch(/VERIFICATION PASSED/);
  });

  test('script prints VERIFICATION FAILED on failure via EXIT trap', () => {
    expect(scriptSource).toMatch(/VERIFICATION FAILED/);
    expect(scriptSource).toMatch(/trap/);
  });

  // ── docker-compose.yml — backup-verify service ────────────────────────

  test('docker-compose.yml defines a backup-verify service', () => {
    expect(compose.services).toHaveProperty('backup-verify');
  });

  test('backup-verify service uses a 7-day (604800 s) sleep interval', () => {
    const service = compose.services['backup-verify'];
    // The interval appears in the entrypoint string
    const entrypoint = Array.isArray(service.entrypoint)
      ? service.entrypoint.join(' ')
      : String(service.entrypoint);
    expect(entrypoint).toMatch(/604800/);
  });

  test('backup-verify service depends on mongo-verify', () => {
    const service = compose.services['backup-verify'];
    const deps = service.depends_on;
    // depends_on can be a list or an object (long-form syntax)
    const depNames = Array.isArray(deps) ? deps : Object.keys(deps);
    expect(depNames).toContain('mongo-verify');
  });
});
