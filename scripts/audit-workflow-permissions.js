#!/usr/bin/env node
/**
 * audit-workflow-permissions.js
 *
 * Reads every .yml file under .github/workflows/ and checks:
 *   1. The file has a top-level `permissions:` block.
 *   2. Every `uses:` reference to a third-party action is pinned to a full
 *      40-character hex commit SHA rather than a floating tag, branch, or
 *      semver string.
 *
 * Local workflow references (`uses: ./.github/workflows/…`) are skipped because
 * they do not carry supply-chain risk in the same way.
 *
 * Exit code: 0 when no violations are found, 1 when any violation is found.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const WORKFLOWS_DIR = path.join(__dirname, '..', '.github', 'workflows');

// A full SHA is exactly 40 lowercase hex characters.
const FULL_SHA_RE = /^[a-f0-9]{40}$/;

// Matches `uses: owner/repo@ref` or `uses: owner/repo/subaction@ref`.
// Skips local references that start with `./.github/workflows/`.
const USES_RE = /^\s+uses:\s+([^\s#]+)/;

function auditFile(filePath) {
  const filename = path.basename(filePath);
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  const violations = [];

  // ── Check 1: top-level `permissions:` block ───────────────────────────────
  // The key must appear at the start of a line (column 0) with no indent,
  // which is the YAML top-level position.
  const hasTopLevelPermissions = lines.some((line) =>
    /^permissions:/.test(line)
  );
  if (!hasTopLevelPermissions) {
    violations.push(`[VIOLATION] ${filename}: missing top-level permissions block`);
  }

  // ── Check 2: all `uses:` references are pinned to full SHAs ──────────────
  for (const line of lines) {
    const match = line.match(USES_RE);
    if (!match) continue;

    const ref = match[1];

    // Skip local reusable-workflow references.
    if (ref.startsWith('./')) continue;

    // The ref part is everything after the last `@`.
    const atIndex = ref.lastIndexOf('@');
    if (atIndex === -1) {
      // No `@` at all — treat as unpinned.
      violations.push(
        `[VIOLATION] ${filename}: unpinned action ${ref} (use full SHA)`
      );
      continue;
    }

    const pin = ref.slice(atIndex + 1);
    if (!FULL_SHA_RE.test(pin)) {
      violations.push(
        `[VIOLATION] ${filename}: unpinned action ${ref} (use full SHA)`
      );
    }
  }

  return violations;
}

function main() {
  const files = fs
    .readdirSync(WORKFLOWS_DIR)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .sort();

  let totalViolations = 0;

  for (const file of files) {
    const filePath = path.join(WORKFLOWS_DIR, file);
    const violations = auditFile(filePath);

    if (violations.length === 0) {
      console.log(`[OK] ${file}`);
    } else {
      for (const v of violations) {
        console.log(v);
      }
      totalViolations += violations.length;
    }
  }

  console.log('');
  console.log(
    `Audit complete: ${files.length} files, ${totalViolations} violation${totalViolations !== 1 ? 's' : ''}`
  );

  if (totalViolations > 0) {
    process.exit(1);
  }
}

main();
