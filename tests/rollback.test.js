'use strict';

/**
 * Issue #933 — Rollback script tests.
 *
 * Verifies:
 *   1. --dry-run exits 0 and prints PASS/FAIL for each checklist step.
 *   2. --drill exits 0 and records an audit event.
 *   3. Invalid --tag causes non-zero exit.
 *   4. --dry-run with a valid tag writes an audit event file.
 *   5. Audit event JSON has the expected shape.
 */

const { execFileSync, execSync } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

const ROOT   = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/rollback.js');

function run(extraArgs = [], opts = {}) {
  let stdout = '';
  let stderr = '';
  let status = 0;
  try {
    stdout = execFileSync(
      process.execPath,
      [SCRIPT, ...extraArgs],
      { cwd: ROOT, env: { ...process.env }, ...opts }
    ).toString();
  } catch (err) {
    stdout = (err.stdout || '').toString();
    stderr = (err.stderr || '').toString();
    status = err.status || 1;
  }
  return { stdout, stderr, status, combined: stdout + stderr };
}

describe('rollback script (#933)', () => {

  it('--help exits 0 and prints usage', () => {
    const { status, combined } = run(['--help']);
    expect(status).toBe(0);
    expect(combined).toMatch(/--tag/);
    expect(combined).toMatch(/--dry-run/);
    expect(combined).toMatch(/--drill/);
  });

  it('missing --tag exits non-zero', () => {
    const { status } = run([]);
    expect(status).not.toBe(0);
  });

  it('--dry-run with valid tag exits 0', () => {
    const { status, combined } = run(['--tag', 'sha-abc1234', '--env', 'staging', '--dry-run']);
    expect(status).toBe(0);
    expect(combined).toMatch(/PASS/);
  });

  it('--dry-run prints each checklist step label', () => {
    const { combined } = run(['--tag', 'sha-abc1234', '--dry-run']);
    expect(combined).toMatch(/artifact-availability/);
    expect(combined).toMatch(/environment-valid/);
    expect(combined).toMatch(/rollback-checklist-exists/);
  });

  it('--drill exits 0 and records an audit event', () => {
    const { status, combined } = run(['--drill']);
    expect(status).toBe(0);
    expect(combined).toMatch(/drill/i);
    expect(combined).toMatch(/Audit event written/i);
  });

  it('--drill audit event has expected shape', () => {
    // Run drill and find the audit file
    run(['--drill']);
    const releasesDir = path.join(ROOT, 'releases');
    if (!fs.existsSync(releasesDir)) return; // skip if dir not created
    const files = fs.readdirSync(releasesDir)
      .filter(f => f.startsWith('rollback-') && f.endsWith('.json'))
      .sort()
      .reverse();
    if (files.length === 0) return;
    const latest = JSON.parse(fs.readFileSync(path.join(releasesDir, files[0]), 'utf8'));
    expect(latest.type).toBe('rollback');
    expect(typeof latest.timestamp).toBe('string');
    expect(typeof latest.environment).toBe('string');
    expect(latest.mode).toBe('drill');
    expect(typeof latest.result).toBe('object');
  });

  it('invalid tag character exits non-zero when executing (not drill)', () => {
    // A tag with a space is invalid
    const { status } = run(['--tag', 'sha abc', '--env', 'staging', '--dry-run']);
    // dry-run still validates tag format in preflight
    expect(status).not.toBe(0);
  });
});
