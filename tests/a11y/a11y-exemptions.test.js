'use strict';

/**
 * Issue #960 -- Validate a11y exemptions in security-exceptions.json.
 *
 * Checks:
 *   1. Every exemption entry has required fields.
 *   2. Expired exemptions are flagged (expires date < today).
 */

const fs   = require('fs');
const path = require('path');

const EXCEPTIONS_FILE = path.join(__dirname, '../../security-exceptions.json');

describe('a11y exemptions (#960)', () => {
  let exemptions;

  beforeAll(() => {
    const raw = JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8'));
    exemptions = raw.a11y_exemptions?.entries ?? [];
  });

  it('loads security-exceptions.json without error', () => {
    expect(() => JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8'))).not.toThrow();
  });

  it('every a11y exemption entry has required fields', () => {
    for (const entry of exemptions) {
      expect(typeof entry.issue).toBe('number');
      expect(typeof entry.page).toBe('string');
      expect(typeof entry.wcag_criterion).toBe('string');
      expect(typeof entry.severity).toBe('string');
      expect(typeof entry.reason).toBe('string');
      expect(typeof entry.approved_by).toBe('string');
      expect(typeof entry.expires).toBe('string');
    }
  });

  it('no a11y exemption has passed its expiry date', () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expired = exemptions.filter(e => new Date(e.expires) < today);
    if (expired.length > 0) {
      const list = expired.map(e => `  issue #${e.issue}: expired ${e.expires} (${e.page})`).join('\n');
      throw new Error(
        `${expired.length} a11y exemption(s) have expired and must be renewed or the finding fixed:\n${list}`
      );
    }
    expect(expired).toHaveLength(0);
  });
});
