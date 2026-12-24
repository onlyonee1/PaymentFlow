'use strict';

/**
 * Tests for issue #947 — ADR backlog for pending architectural decisions.
 *
 * Guards the decision-record contract:
 *   1. Every ADR file under docs/adr/ has the required sections (context,
 *      alternatives considered, decision, consequences) plus status and
 *      deciders, so no record can merge as prose-only context.
 *   2. Every ADR file is listed in the decision index in docs/adr/README.md
 *      with a status and deciders cell, so the backlog cannot silently rot.
 *   3. Retroactive records exist for the three decisions that shipped through
 *      merged PRs without an ADR: retry backend selection, async report
 *      generation, and SSE stream authentication.
 *   4. CONTRIBUTING.md links the ADR process for changes with architecture
 *      impact, and docs/architecture.md cross-references the ADR index and
 *      the open decision backlog.
 */

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const adrDir = path.join(repoRoot, 'docs', 'adr');
const readmePath = path.join(adrDir, 'README.md');
const contributingPath = path.join(repoRoot, 'CONTRIBUTING.md');
const architecturePath = path.join(repoRoot, 'docs', 'architecture.md');

function readAdrFiles() {
  return fs
    .readdirSync(adrDir)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort();
}

function read(relativePath) {
  return fs.readFileSync(relativePath, 'utf8');
}

describe('Issue #947 — ADR backlog and decision-record contract', () => {
  const adrFiles = readAdrFiles();
  const readme = read(readmePath);
  const contributing = read(contributingPath);
  const architecture = read(architecturePath);

  it('has ADR files to validate', () => {
    expect(adrFiles.length).toBeGreaterThanOrEqual(10);
  });

  describe('every ADR record', () => {
    it('documents context, alternatives considered, decision, and consequences', () => {
      for (const file of adrFiles) {
        const body = read(path.join(adrDir, file));
        expect(body).toMatch(/^##\s+Context\b/m);
        expect(body).toMatch(/^#+\s+.*[Aa]lternatives/m);
        expect(body).toMatch(/^##\s+Decision\b/m);
        expect(body).toMatch(/^##\s+Consequences\b/m);
      }
    });

    it('records a status and deciders (or authors) for every decision', () => {
      for (const file of adrFiles) {
        const body = read(path.join(adrDir, file));
        expect(body).toMatch(/\*\*Status:?\**\s*\|?\s*(Accepted|Proposed|Superseded|Deprecated)/m);
        expect(body).toMatch(/\*\*(Deciders|Authors):?\**/m);
      }
    });
  });

  describe('decision index in docs/adr/README.md', () => {
    it('lists every ADR file with status and deciders columns', () => {
      for (const file of adrFiles) {
        expect(readme).toContain(`./${file}`);
      }

      const indexRows = readme
        .split('\n')
        .filter((line) => line.startsWith('| [ADR-'));
      expect(indexRows.length).toBeGreaterThanOrEqual(adrFiles.length);

      // Every index row must fill the Status and Deciders cells.

      for (const row of indexRows) {
        const cells = row.split('|').map((cell) => cell.trim());
        // | ADR | Title | Status | Deciders | Review date |  -> indexes after split
        expect(cells.length).toBeGreaterThanOrEqual(6);
        expect(cells[3].length).toBeGreaterThan(0);
        expect(cells[4].length).toBeGreaterThan(0);
      }
    });

    it('keeps an open decision backlog with status and deciders per entry', () => {
      expect(readme).toMatch(/^## Open decision backlog\b/m);
      const backlogSection = readme.split('## Open decision backlog')[1].split('## ')[0];
      const backlogRows = backlogSection
        .split('\n')
        .filter((line) => line.startsWith('| ') && !line.startsWith('| Pending decision'));
      expect(backlogRows.length).toBeGreaterThanOrEqual(4);

      for (const row of backlogRows) {
        const cells = row.split('|').map((cell) => cell.trim());
        // | Pending decision | Status | Deciders / owners | Tracked in |
        expect(cells.length).toBeGreaterThanOrEqual(5);
        expect(cells[2].length).toBeGreaterThan(0);
        expect(cells[3].length).toBeGreaterThan(0);
      }
    });
  });

  describe('retroactive records for previously unrecorded decisions', () => {
    it('records the transaction queue and retry backend selection', () => {
      const adr005 = read(path.join(adrDir, '005-transaction-queue-and-retry-backend.md'));
      expect(adr005).toMatch(/BullMQ/);
      expect(adr005).toMatch(/^##\s+Context\b/m);
      expect(adr005).toMatch(/^##\s+Consequences\b/m);
    });

    it('records the async report generation model', () => {
      const adr006 = read(path.join(adrDir, '006-async-report-generation.md'));
      expect(adr006).toMatch(/BullMQ/);
      expect(adr006).toMatch(/LARGE_REPORT_THRESHOLD_DAYS/);
      expect(adr006).toMatch(/^##\s+Context\b/m);
      expect(adr006).toMatch(/## Alternatives considered/);
      expect(adr006).toMatch(/^##\s+Consequences\b/m);
      expect(readme).toContain('./006-async-report-generation.md');
    });

    it('records the SSE stream authentication scheme', () => {
      const adr007 = read(path.join(adrDir, '007-sse-stream-authentication.md'));
      expect(adr007).toMatch(/requireSchoolAuth/);
      expect(adr007).toMatch(/schoolId/);
      expect(adr007).toMatch(/EventSource/);
      expect(adr007).toMatch(/## Alternatives considered/);
      expect(adr007).toMatch(/^##\s+Consequences\b/m);
      expect(readme).toContain('./007-sse-stream-authentication.md');
    });
  });

  describe('process linkage', () => {
    it('links the ADR process from CONTRIBUTING.md for architecture-impact changes', () => {
      expect(contributing).toContain('docs/adr/README.md');
      expect(contributing).toMatch(/ADR process/);
      expect(contributing).toMatch(/architecture impact/i);
      expect(contributing).toContain('docs/adr/006-async-report-generation.md');
      expect(contributing).toContain('docs/adr/007-sse-stream-authentication.md');
    });

    it('cross-references the ADR index and backlog from docs/architecture.md', () => {
      expect(architecture).toMatch(/## Architecture Decision Records/);
      expect(architecture).toContain('adr/README.md#open-decision-backlog');
      expect(architecture).toContain('adr/006-async-report-generation.md');
      expect(architecture).toContain('adr/007-sse-stream-authentication.md');
    });
  });
});
