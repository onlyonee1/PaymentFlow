'use strict';

/**
 * Freshness test for docs/CONTRIBUTOR_QUICK_START.md.
 *
 * Validates that every `npm run <script>` reference in the quick-start guide
 * resolves to a real script in the appropriate package.json, and that every
 * `node scripts/<file>` reference points to a file that actually exists.
 *
 * Run with: npm test -- tests/contributorQuickStartFreshness.test.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const QUICK_START = path.join(ROOT, 'docs', 'CONTRIBUTOR_QUICK_START.md');

// Load package.json files once.
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const backendPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'package.json'), 'utf8'));
const frontendPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend', 'package.json'), 'utf8'));

const rootScripts = Object.keys(rootPkg.scripts || {});
const backendScripts = Object.keys(backendPkg.scripts || {});
const frontendScripts = Object.keys(frontendPkg.scripts || {});

/**
 * Parse `npm run <script>` occurrences from markdown text.
 * Returns an array of { script, line } objects where line is the
 * surrounding line, used for error messages.
 */
function extractNpmRunRefs(content) {
  const refs = [];
  const lines = content.split('\n');
  for (const line of lines) {
    // Match bare `npm run <name>` — the name is word chars, hyphens, colons.
    const re = /npm run ([\w:.-]+)/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      refs.push({ script: m[1], line: line.trim() });
    }
  }
  return refs;
}

/**
 * Parse `node scripts/<file>` occurrences from markdown text.
 */
function extractNodeScriptRefs(content) {
  const refs = [];
  const lines = content.split('\n');
  for (const line of lines) {
    const re = /node scripts\/([\w./-]+)/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      refs.push({ file: m[1], line: line.trim() });
    }
  }
  return refs;
}

/**
 * Heuristic: decide which package owns a script reference based on surrounding
 * context. Lines inside `(cd backend && ...)` or `cd backend` blocks belong to
 * the backend package; lines inside `(cd frontend && ...)` belong to the
 * frontend package; everything else belongs to root.
 */
function resolvePackage(line) {
  if (/\(cd backend/.test(line) || /^cd backend/.test(line)) return 'backend';
  if (/\(cd frontend/.test(line) || /^cd frontend/.test(line)) return 'frontend';
  return 'root';
}

describe('docs/CONTRIBUTOR_QUICK_START.md freshness', () => {
  let content;

  beforeAll(() => {
    expect(fs.existsSync(QUICK_START)).toBe(true);
    content = fs.readFileSync(QUICK_START, 'utf8');
  });

  test('every npm run reference resolves to a real package.json script', () => {
    const refs = extractNpmRunRefs(content);
    expect(refs.length).toBeGreaterThan(0); // guard against empty parse

    const missing = [];

    for (const { script, line } of refs) {
      const pkg = resolvePackage(line);

      let found = false;
      if (pkg === 'backend') {
        found = backendScripts.includes(script);
      } else if (pkg === 'frontend') {
        found = frontendScripts.includes(script);
      } else {
        // Root — also check backend and frontend as fallback for ambiguous lines.
        found =
          rootScripts.includes(script) ||
          backendScripts.includes(script) ||
          frontendScripts.includes(script);
      }

      if (!found) {
        missing.push(`  script "${script}" (${pkg}) not found — from line: ${line}`);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `The following npm run references in CONTRIBUTOR_QUICK_START.md do not exist in any package.json:\n` +
          missing.join('\n')
      );
    }
  });

  test('every node scripts/<file> reference points to an existing file', () => {
    const refs = extractNodeScriptRefs(content);
    expect(refs.length).toBeGreaterThan(0); // guard against empty parse

    const missing = [];

    for (const { file, line } of refs) {
      const abs = path.join(ROOT, 'scripts', file);
      if (!fs.existsSync(abs)) {
        missing.push(`  scripts/${file} not found — from line: ${line}`);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `The following node scripts/ references in CONTRIBUTOR_QUICK_START.md point to files that do not exist:\n` +
          missing.join('\n')
      );
    }
  });
});
