'use strict';

/**
 * Issue #937 — Node version drift detection tests.
 *
 * Verifies:
 *   1. .nvmrc exists and contains a valid semver string.
 *   2. backend/Dockerfile and frontend/Dockerfile reference the same Node major.
 *   3. The running Node process matches the .nvmrc major.
 *   4. check-node-version.js exits 0 against the real repo.
 */

const { execFileSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

describe('Node version drift (#937)', () => {

  it('.nvmrc exists at repo root', () => {
    expect(fs.existsSync(path.join(ROOT, '.nvmrc'))).toBe(true);
  });

  it('.nvmrc contains a valid semver string', () => {
    const raw = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
    expect(raw).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('backend/Dockerfile uses the same Node major as .nvmrc', () => {
    const nvmrcMajor = parseInt(
      fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, '').split('.')[0],
      10
    );
    const content = fs.readFileSync(path.join(ROOT, 'backend/Dockerfile'), 'utf8');
    const fromLines = content.split('\n').filter(l => /^FROM\s+node:/i.test(l.trim()));
    for (const line of fromLines) {
      const m = line.match(/FROM\s+node:(\d+)/i);
      if (m) {
        expect(parseInt(m[1], 10)).toBe(nvmrcMajor);
      }
    }
  });

  it('frontend/Dockerfile uses the same Node major as .nvmrc', () => {
    const nvmrcMajor = parseInt(
      fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, '').split('.')[0],
      10
    );
    const content = fs.readFileSync(path.join(ROOT, 'frontend/Dockerfile'), 'utf8');
    const fromLines = content.split('\n').filter(l => /^FROM\s+node:/i.test(l.trim()));
    for (const line of fromLines) {
      const m = line.match(/FROM\s+node:(\d+)/i);
      if (m) {
        expect(parseInt(m[1], 10)).toBe(nvmrcMajor);
      }
    }
  });

  it('running Node process matches the .nvmrc major', () => {
    const nvmrcMajor = parseInt(
      fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, '').split('.')[0],
      10
    );
    const runningMajor = parseInt(process.versions.node.split('.')[0], 10);
    expect(runningMajor).toBe(nvmrcMajor);
  });

  it('check-node-version.js exits 0 against the real repo', () => {
    const script = path.join(ROOT, 'scripts/check-node-version.js');
    let status = 0;
    try {
      execFileSync(process.execPath, [script], { cwd: ROOT });
    } catch (err) {
      status = err.status || 1;
      console.error((err.stderr || err.stdout || '').toString());
    }
    expect(status).toBe(0);
  });
});
