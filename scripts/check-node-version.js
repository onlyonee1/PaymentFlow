#!/usr/bin/env node
/**
 * scripts/check-node-version.js
 *
 * Issue #937 — Assert that the running Node.js version matches the .nvmrc pin.
 *
 * Run in CI after `actions/setup-node` to catch any drift between the
 * version-file pin and what the runner actually has.  Also validates that
 * Dockerfiles reference the same major version.
 *
 * Exit codes:
 *   0 — running version matches .nvmrc (and Dockerfiles are consistent)
 *   1 — drift detected; remediation instructions are printed to stderr
 */

'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// ── Read .nvmrc ───────────────────────────────────────────────────────────────

const nvmrcPath = path.join(ROOT, '.nvmrc');
if (!fs.existsSync(nvmrcPath)) {
  console.error('[node-version] ERROR: .nvmrc not found at repo root.');
  process.exit(1);
}

const nvmrcRaw  = fs.readFileSync(nvmrcPath, 'utf8').trim();
// Strip a leading 'v' if present (e.g. "v20.11.0" → "20.11.0")
const nvmrcFull = nvmrcRaw.replace(/^v/, '');
const nvmrcMajor = parseInt(nvmrcFull.split('.')[0], 10);

// ── Check running Node version ────────────────────────────────────────────────

const runningFull  = process.versions.node;
const runningMajor = parseInt(runningFull.split('.')[0], 10);

let violations = 0;

if (runningMajor !== nvmrcMajor) {
  console.error(
    `[node-version] MISMATCH: .nvmrc pins Node ${nvmrcFull} (major ${nvmrcMajor}) ` +
    `but the running process is Node ${runningFull} (major ${runningMajor}).`
  );
  violations++;
} else {
  console.log(
    `[node-version] OK: running Node ${runningFull} matches .nvmrc pin ${nvmrcFull}.`
  );
}

// ── Check Dockerfiles ─────────────────────────────────────────────────────────

const dockerfiles = [
  path.join(ROOT, 'backend',  'Dockerfile'),
  path.join(ROOT, 'frontend', 'Dockerfile'),
];

for (const dockerfilePath of dockerfiles) {
  if (!fs.existsSync(dockerfilePath)) continue;

  const content = fs.readFileSync(dockerfilePath, 'utf8');
  const rel     = path.relative(ROOT, dockerfilePath);

  // Match lines like: FROM node:20-alpine  or  FROM node:20.11.0-alpine
  const fromLines = content.split('\n').filter(l => /^FROM\s+node:/i.test(l.trim()));

  for (const line of fromLines) {
    const m = line.match(/FROM\s+node:(\d+)/i);
    if (!m) continue;
    const dockerMajor = parseInt(m[1], 10);
    if (dockerMajor !== nvmrcMajor) {
      console.error(
        `[node-version] MISMATCH: ${rel} uses node:${dockerMajor} but .nvmrc pins major ${nvmrcMajor}.`
      );
      violations++;
    } else {
      console.log(`[node-version] OK: ${rel} uses node:${dockerMajor} — matches .nvmrc major ${nvmrcMajor}.`);
    }
  }
}

// ── Result ────────────────────────────────────────────────────────────────────

if (violations > 0) {
  console.error(
    `\n${violations} Node version drift violation(s) detected.\n` +
    '\nRemediation:\n' +
    '  1. Update .nvmrc to the desired Node version (single source of truth).\n' +
    '  2. Update Dockerfiles: change "FROM node:<old>-alpine" to "FROM node:<new>-alpine"\n' +
    '     in backend/Dockerfile and frontend/Dockerfile.\n' +
    '  3. Update the Node version in any other CI workflow files that hardcode it.\n' +
    '  4. Open a single PR that updates all references atomically.\n' +
    '  See: .nvmrc, backend/Dockerfile, frontend/Dockerfile'
  );
  process.exit(1);
} else {
  console.log('\ncheck-node-version: no Node version drift detected.');
}
