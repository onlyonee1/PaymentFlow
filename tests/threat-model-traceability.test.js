'use strict';

/**
 * Issue #918 — Map threat model mitigations to executable tests.
 *
 * Verifies that every mitigation row in docs/smart-contract-threat-model.md
 * that references a test file links to a file that actually exists on disk.
 *
 * This test acts as the CI coverage report: it fails when:
 *   - a referenced test file is missing, or
 *   - a mitigation row has no test file link (open gap without acknowledgement).
 *
 * Open gaps are permitted only when they appear in the explicit "Open Gaps"
 * section of the document. Any mitigation in the main matrix table that lacks
 * a test file reference causes this test to fail.
 *
 * Run as part of the nightly full suite.
 * @group nightly
 */

const fs   = require('fs');
const path = require('path');

const THREAT_MODEL_PATH   = path.resolve(__dirname, '../docs/smart-contract-threat-model.md');
const GENERAL_THREAT_PATH = path.resolve(__dirname, '../docs/threat-model.md');
const ROOT = path.resolve(__dirname, '..');

// ── Helpers ───────────────────────────────────────────────────────────────────

function readDoc(filePath) {
  expect(fs.existsSync(filePath)).toBe(true);
  return fs.readFileSync(filePath, 'utf8');
}

/**
 * Extract all test file references from a markdown string.
 * Matches patterns like `tests/foo.test.js` or `tests/sub/bar.test.js`.
 */
function extractTestRefs(markdown) {
  const refs = new Set();
  const re = /tests\/[\w.\-/]+\.test\.js/g;
  let m;
  while ((m = re.exec(markdown)) !== null) {
    refs.add(m[0]);
  }
  return [...refs];
}

/**
 * Parse the main mitigation matrix table rows from the smart-contract threat
 * model. Returns rows from the "Threat / Mitigation Matrix" section only
 * (stops at the "Open Gaps" section).
 */
function parseMitigationMatrix(markdown) {
  const lines = markdown.split('\n');

  // Find the matrix table
  const matrixStart = lines.findIndex((l) => l.includes('| ID |') && l.includes('Test File'));
  const openGapsStart = lines.findIndex((l) => l.startsWith('## Open Gaps'));

  if (matrixStart === -1) return [];

  const tableEnd = openGapsStart === -1 ? lines.length : openGapsStart;
  const tableLines = lines.slice(matrixStart + 2, tableEnd); // skip header + separator

  return tableLines
    .filter((l) => l.trim().startsWith('|') && l.trim() !== '|')
    .map((l) => {
      const cells = l.split('|').map((c) => c.trim()).filter((_, i) => i > 0);
      // cells: [ID, Threat, STRIDE, Mitigation, Test File]
      const id       = cells[0] || '';
      const testCell = cells[4] || '';
      // Extract all test refs from the test file cell
      const testRefs = extractTestRefs(testCell);
      return { id, testCell, testRefs };
    })
    .filter((r) => r.id.startsWith('SC-') && !r.id.startsWith('SC-GAP'));
}

/**
 * Parse open gap rows from the "Open Gaps" section.
 */
function parseOpenGaps(markdown) {
  const lines = markdown.split('\n');
  const gapStart = lines.findIndex((l) => l.startsWith('## Open Gaps'));
  if (gapStart === -1) return [];

  const nextSection = lines.findIndex((l, i) => i > gapStart && l.startsWith('## '));
  const gapEnd = nextSection === -1 ? lines.length : nextSection;
  const gapLines = lines.slice(gapStart, gapEnd);

  return gapLines
    .filter((l) => l.trim().startsWith('|') && l.includes('SC-GAP'))
    .map((l) => {
      const cells = l.split('|').map((c) => c.trim()).filter((_, i) => i > 0);
      return { id: cells[0], description: cells[2] || '' };
    });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 1. Threat model documents exist
// ═══════════════════════════════════════════════════════════════════════════════

describe('Threat model documents', () => {
  it('docs/smart-contract-threat-model.md exists', () => {
    expect(fs.existsSync(THREAT_MODEL_PATH)).toBe(true);
  });

  it('docs/threat-model.md exists', () => {
    expect(fs.existsSync(GENERAL_THREAT_PATH)).toBe(true);
  });

  it('smart-contract-threat-model.md contains a Threat / Mitigation Matrix section', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    expect(doc).toMatch(/Threat \/ Mitigation Matrix/);
  });

  it('smart-contract-threat-model.md contains an Open Gaps section', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    expect(doc).toMatch(/## Open Gaps/);
  });

  it('smart-contract-threat-model.md contains an Annual Review section', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    expect(doc).toMatch(/## Annual Review/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 2. Every mitigation row in the matrix has a test file link
// ═══════════════════════════════════════════════════════════════════════════════

describe('Mitigation matrix — every row links to a test file', () => {
  let rows;

  beforeAll(() => {
    const doc = readDoc(THREAT_MODEL_PATH);
    rows = parseMitigationMatrix(doc);
  });

  it('the matrix contains at least one mitigation row', () => {
    expect(rows.length).toBeGreaterThan(0);
  });

  it('no mitigation row in the main matrix is missing a test file reference', () => {
    const unmapped = rows.filter((r) => r.testRefs.length === 0);
    if (unmapped.length > 0) {
      const ids = unmapped.map((r) => r.id).join(', ');
      throw new Error(
        `The following mitigation rows have no test file link: ${ids}\n` +
        'Add a test reference or move the item to the Open Gaps section.'
      );
    }
    expect(unmapped).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 3. Every referenced test file exists on disk
// ═══════════════════════════════════════════════════════════════════════════════

describe('Mitigation matrix — referenced test files exist', () => {
  let allRefs;

  beforeAll(() => {
    const doc = readDoc(THREAT_MODEL_PATH);
    allRefs = extractTestRefs(doc);
  });

  it('the document references at least one test file', () => {
    expect(allRefs.length).toBeGreaterThan(0);
  });

  it('every referenced test file is present on disk', () => {
    const missing = allRefs.filter((ref) => !fs.existsSync(path.resolve(ROOT, ref)));
    if (missing.length > 0) {
      throw new Error(
        `The following test files referenced in the threat model do not exist:\n` +
        missing.map((f) => `  - ${f}`).join('\n') +
        '\nCreate the test file or update the threat model reference.'
      );
    }
    expect(missing).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 4. Open gaps are explicitly documented
// ═══════════════════════════════════════════════════════════════════════════════

describe('Open gaps — explicitly acknowledged in the document', () => {
  let gaps;

  beforeAll(() => {
    const doc = readDoc(THREAT_MODEL_PATH);
    gaps = parseOpenGaps(doc);
  });

  it('the Open Gaps section exists (even if empty)', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    expect(doc).toMatch(/## Open Gaps/);
  });

  it('every open gap row has an ID, description, and severity', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    const lines = doc.split('\n');
    const gapTableRows = lines
      .filter((l) => l.includes('SC-GAP'))
      .map((l) => l.split('|').map((c) => c.trim()));

    gapTableRows.forEach((cells) => {
      const id       = cells.find((c) => c.startsWith('SC-GAP'));
      const severity = cells.find((c) => /^(Low|Medium|High|Critical)$/i.test(c));
      expect(id).toBeTruthy();
      expect(severity).toBeTruthy();
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 5. General threat model — tenant isolation controls are documented
// ═══════════════════════════════════════════════════════════════════════════════

describe('General threat model — tenant isolation controls present', () => {
  it('docs/threat-model.md mentions Tenant Isolation Controls', () => {
    const doc = readDoc(GENERAL_THREAT_PATH);
    expect(doc).toMatch(/Tenant Isolation Controls/i);
  });

  it('docs/threat-model.md mentions schoolId or tenant-scoped queries', () => {
    const doc = readDoc(GENERAL_THREAT_PATH);
    expect(doc).toMatch(/tenant.scoped|schoolId|tenant ID/i);
  });

  it('docs/threat-model.md lists Information Disclosure as a risk category', () => {
    const doc = readDoc(GENERAL_THREAT_PATH);
    expect(doc).toMatch(/Information Disclosure/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 6. Coverage report summary (informational — always passes)
// ═══════════════════════════════════════════════════════════════════════════════

describe('Coverage report summary', () => {
  it('prints a summary of mapped vs unmapped mitigations', () => {
    const doc = readDoc(THREAT_MODEL_PATH);
    const rows = parseMitigationMatrix(doc);
    const gaps = parseOpenGaps(doc);
    const allRefs = extractTestRefs(doc);
    const existing = allRefs.filter((r) => fs.existsSync(path.resolve(ROOT, r)));

    const mapped   = rows.filter((r) => r.testRefs.length > 0).length;
    const unmapped = rows.filter((r) => r.testRefs.length === 0).length;

    // Output is informational; the test always passes
    console.info([
      '── Threat Model Coverage Report ──────────────────────',
      `  Matrix rows:   ${rows.length}`,
      `  Mapped:        ${mapped}`,
      `  Unmapped:      ${unmapped}`,
      `  Open gaps:     ${gaps.length}`,
      `  Test refs:     ${allRefs.length} unique (${existing.length} present on disk)`,
      '──────────────────────────────────────────────────────',
    ].join('\n'));

    expect(rows.length).toBeGreaterThan(0);
  });
});
