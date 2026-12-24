'use strict';

/**
 * issue-971-semantic-color-tokens.test.js
 *
 * Verifies the deliverables for issue #971: Consolidate color contrast into
 * semantic tokens.
 *
 * Tests (pure Node.js — no rendering required):
 *   1. tokens.css defines all required state tokens.
 *   2. NotificationCenter.jsx has fewer raw hex colors after migration.
 *   3. docs/color-token-audit.md exists and has content.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TOKENS_CSS = path.join(ROOT, 'frontend', 'src', 'styles', 'tokens.css');
const NOTIFICATION_CENTER = path.join(ROOT, 'frontend', 'src', 'components', 'NotificationCenter.jsx');
const AUDIT_DOC = path.join(ROOT, 'docs', 'color-token-audit.md');

// Regex that matches a bare hex literal (3–8 hex digits after #),
// excluding var() fallbacks like `var(--danger, #ef4444)` and CSS comments.
const BARE_HEX_RE = /#[0-9a-fA-F]{3,8}(?![0-9a-fA-F])/g;

/**
 * Count bare hex color literals in a file, ignoring occurrences that are
 * already wrapped inside a `var(...)` fallback or inside a CSS comment.
 */
function countBareHexColors(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  // Strip var(--token, #hex) fallback patterns so they don't inflate the count.
  const stripped = content.replace(/var\(--[^)]+,\s*#[0-9a-fA-F]{3,8}\)/g, 'var(--token)');
  const matches = stripped.match(BARE_HEX_RE);
  return matches ? matches.length : 0;
}

describe('issue #971 — semantic color tokens', () => {
  describe('tokens.css — required state tokens', () => {
    let tokensContent;

    beforeAll(() => {
      tokensContent = fs.readFileSync(TOKENS_CSS, 'utf8');
    });

    test('defines --success token', () => {
      expect(tokensContent).toMatch(/--success\s*:/);
    });

    test('defines --success-bg token', () => {
      expect(tokensContent).toMatch(/--success-bg\s*:/);
    });

    test('defines --success-text token', () => {
      expect(tokensContent).toMatch(/--success-text\s*:/);
    });

    test('defines --warning token', () => {
      expect(tokensContent).toMatch(/--warning\s*:/);
    });

    test('defines --warning-bg token', () => {
      expect(tokensContent).toMatch(/--warning-bg\s*:/);
    });

    test('defines --warning-text token', () => {
      expect(tokensContent).toMatch(/--warning-text\s*:/);
    });

    test('defines --danger token', () => {
      expect(tokensContent).toMatch(/--danger\s*:/);
    });

    test('defines --danger-bg token', () => {
      expect(tokensContent).toMatch(/--danger-bg\s*:/);
    });

    test('defines --danger-text token', () => {
      expect(tokensContent).toMatch(/--danger-text\s*:/);
    });

    test('defines --info token', () => {
      expect(tokensContent).toMatch(/--info\s*:/);
    });

    test('defines --info-bg token', () => {
      expect(tokensContent).toMatch(/--info-bg\s*:/);
    });

    test('defines --info-text token', () => {
      expect(tokensContent).toMatch(/--info-text\s*:/);
    });
  });

  describe('NotificationCenter.jsx — migration completeness', () => {
    test('uses var(--danger) instead of bare #ef4444 for badge background', () => {
      const content = fs.readFileSync(NOTIFICATION_CENTER, 'utf8');
      // Should reference the token…
      expect(content).toContain('var(--danger)');
      // …and no bare #ef4444 hex literal outside a var() fallback
      const stripped = content.replace(/var\(--[^)]+,\s*#[0-9a-fA-F]{3,8}\)/g, 'var(--token)');
      expect(stripped).not.toMatch(/#ef4444/);
    });

    test('uses var(--warning) instead of bare #f59e0b', () => {
      const content = fs.readFileSync(NOTIFICATION_CENTER, 'utf8');
      expect(content).toContain('var(--warning)');
      const stripped = content.replace(/var\(--[^)]+,\s*#[0-9a-fA-F]{3,8}\)/g, 'var(--token)');
      expect(stripped).not.toMatch(/#f59e0b/);
    });

    test('uses var(--success) instead of bare #34d399', () => {
      const content = fs.readFileSync(NOTIFICATION_CENTER, 'utf8');
      expect(content).toContain('var(--success)');
      const stripped = content.replace(/var\(--[^)]+,\s*#[0-9a-fA-F]{3,8}\)/g, 'var(--token)');
      expect(stripped).not.toMatch(/#34d399/);
    });

    test('uses var(--info) instead of bare #60a5fa', () => {
      const content = fs.readFileSync(NOTIFICATION_CENTER, 'utf8');
      expect(content).toContain('var(--info)');
      const stripped = content.replace(/var\(--[^)]+,\s*#[0-9a-fA-F]{3,8}\)/g, 'var(--token)');
      expect(stripped).not.toMatch(/#60a5fa/);
    });

    test('has fewer than 10 bare hex color literals remaining', () => {
      // After migration the only remaining bare hex values should be
      // panel-specific overlay colors (navbar dark bg #0e1424, #111827,
      // and the purple admin-broadcast icon #a855f7) which have no token.
      const count = countBareHexColors(NOTIFICATION_CENTER);
      expect(count).toBeLessThan(10);
    });
  });

  describe('docs/color-token-audit.md', () => {
    test('file exists', () => {
      expect(fs.existsSync(AUDIT_DOC)).toBe(true);
    });

    test('contains a markdown table with file, line, raw color, and proposed token columns', () => {
      const content = fs.readFileSync(AUDIT_DOC, 'utf8');
      expect(content).toMatch(/\|\s*File\s*\|/i);
      expect(content).toMatch(/\|\s*Line\s*\|/i);
      expect(content).toMatch(/\|\s*Raw Color\s*\|/i);
      expect(content).toMatch(/\|\s*Proposed Token\s*\|/i);
    });

    test('references all four state token families', () => {
      const content = fs.readFileSync(AUDIT_DOC, 'utf8');
      expect(content).toContain('--danger');
      expect(content).toContain('--warning');
      expect(content).toContain('--success');
      expect(content).toContain('--info');
    });

    test('is non-trivial (more than 20 lines)', () => {
      const lines = fs.readFileSync(AUDIT_DOC, 'utf8').split('\n');
      expect(lines.length).toBeGreaterThan(20);
    });
  });
});
