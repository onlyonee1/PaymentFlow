'use strict';

/**
 * Issue #939 — Cross-validate the gitleaks baseline against security-exceptions.json.
 *
 * Checks:
 *   1. .gitleaks-baseline.json is valid JSON and has the expected shape.
 *   2. Every baseline entry has required fields including an expiry date.
 *   3. No baseline entry has an expired expiry date (auto-re-alert).
 *   4. Every baseline entry that references a file also appears (by file path)
 *      in security-exceptions.json OR has a standalone justification field.
 */

const fs   = require('fs');
const path = require('path');

const BASELINE_FILE   = path.join(__dirname, '../.gitleaks-baseline.json');
const EXCEPTIONS_FILE = path.join(__dirname, '../security-exceptions.json');

describe('gitleaks baseline (#939)', () => {
  let baseline;
  let exceptions;

  beforeAll(() => {
    baseline   = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
    exceptions = JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8'));
  });

  it('baseline file exists and is valid JSON', () => {
    expect(() => JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))).not.toThrow();
  });

  it('baseline has an entries array', () => {
    expect(Array.isArray(baseline.entries)).toBe(true);
  });

  it('every baseline entry has required fields', () => {
    for (const entry of baseline.entries) {
      expect(typeof entry.RuleID).toBe('string');
      expect(typeof entry.File).toBe('string');
      expect(typeof entry.Commit).toBe('string');
      expect(typeof entry.expires).toBe('string');
      expect(typeof entry.reason).toBe('string');
    }
  });

  it('no baseline entry has an expired expiry date', () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expired = baseline.entries.filter(e => new Date(e.expires) < today);
    if (expired.length > 0) {
      const list = expired
        .map(e => `  Rule: ${e.RuleID}, File: ${e.File}, expired: ${e.expires}`)
        .join('\n');
      throw new Error(
        `${expired.length} gitleaks baseline entry/entries have expired and must be ` +
        `renewed or the secret rotated. See docs/security.md (Credential rotation):\n${list}`
      );
    }
    expect(expired).toHaveLength(0);
  });

  it('security-exceptions.json is valid JSON', () => {
    expect(() => JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8'))).not.toThrow();
  });

  it('baseline entries referencing a file are covered by security-exceptions or have a reason', () => {
    const exceptionFiles = new Set(
      (exceptions.exceptions || []).map(e => e.file)
    );
    for (const entry of baseline.entries) {
      const hasException = exceptionFiles.has(entry.File);
      const hasReason    = typeof entry.reason === 'string' && entry.reason.trim().length > 0;
      if (!hasException && !hasReason) {
        throw new Error(
          `Baseline entry for ${entry.File} (rule: ${entry.RuleID}) has no corresponding ` +
          `security-exceptions.json entry and no inline reason field.`
        );
      }
    }
  });
});
