'use strict';

/**
 * Issue #961 — performance baseline records.
 *
 * Performance regressions used to be argued anecdotally because no baseline
 * was committed. docs/performance/ now holds dated baseline records with
 * scenario definitions, datasets, an environment manifest and percentile
 * result tables, plus a re-baselining procedure, and the load-simulation guide
 * links to the current record.
 *
 * This test keeps that structure honest:
 *   1. the baseline index exists and points at a baseline file that exists;
 *   2. the baseline file defines all three scenarios (payment creation,
 *      report generation, dashboard load) with datasets, carries an
 *      environment/versions section, percentile columns (P50/P95/P99), and a
 *      re-baselining procedure;
 *   3. unmeasured numbers are explicitly marked Pending — a committed number
 *      must never be silently invented;
 *   4. the recorded Node.js and k6 versions match what CI actually runs
 *      (.nvmrc and the load-testing workflow), so the environment manifest
 *      cannot drift;
 *   5. docs/load-simulation.md and docs/slo.md link to the current baseline.
 */

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const perfDir = path.join(repoRoot, 'docs', 'performance');
const baselineRelative = 'docs/performance/baseline-2026-11-23.md';

function readDoc(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function currentBaselineLinkFromIndex(indexDoc) {
  const match = indexDoc.match(/\]\(\.\/(baseline-\d{4}-\d{2}-\d{2}\.md)\)/);
  return match ? match[1] : null;
}

const REQUIRED_BASELINE_SECTIONS = [
  '# Staging performance baseline',
  '## Environment',
  '## Measured figures committed today',
  '## Scenarios',
  '### Scenario 1 — Payment creation',
  '### Scenario 2 — Report generation',
  '### Scenario 3 — Dashboard load',
  '## Measurement rules',
  '## Re-baselining procedure',
];

const REQUIRED_SCENARIO_TOKENS = {
  '### Scenario 1 — Payment creation': [
    'POST /api/payments/intent',
    'GET /api/payments',
    'SCH-LOAD-001',
    'scripts/seed-test-data.js',
  ],
  '### Scenario 2 — Report generation': [
    'POST /api/reports?async=true',
    'GET /api/reports/jobs/:jobId',
    'LARGE_REPORT_THRESHOLD_DAYS',
  ],
  '### Scenario 3 — Dashboard load': [
    'GET /api/students',
    'GET /api/payments/summary',
    'GET /api/payments/sync/status',
  ],
};

/** Markdown between a heading line and the next same-or-higher level heading. */
function extractSection(markdown, heading) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return null;

  const level = (heading.match(/^#+/) || ['#'])[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    const currentLevel = (lines[i].match(/^#+/) || [''])[0].length;
    if (currentLevel > 0 && currentLevel <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

describe('#961 — performance baseline structure', () => {
  test('docs/performance/README.md exists and links a baseline that exists', () => {
    const indexPath = path.join(perfDir, 'README.md');
    expect(fs.existsSync(indexPath)).toBe(true);

    const indexDoc = fs.readFileSync(indexPath, 'utf8');
    const linked = currentBaselineLinkFromIndex(indexDoc);
    expect(linked).not.toBeNull();
    expect(fs.existsSync(path.join(perfDir, linked))).toBe(true);
  });

  test('baseline file keeps every required section', () => {
    const doc = readDoc(baselineRelative);
    for (const section of REQUIRED_BASELINE_SECTIONS) {
      expect(doc).toContain(section);
    }
  });

  test('baseline defines all three scenarios with datasets and endpoints', () => {
    const doc = readDoc(baselineRelative);
    for (const [heading, tokens] of Object.entries(REQUIRED_SCENARIO_TOKENS)) {
      const section = extractSection(doc, heading);
      expect(section).not.toBeNull();
      for (const token of tokens) {
        expect(section).toContain(token);
      }
    }
  });

  test('baseline carries percentile latency columns and explicit Pending markers', () => {
    const doc = readDoc(baselineRelative);
    for (const column of ['P50', 'P95', 'P99', 'Worst 5-minute 5xx rate']) {
      expect(doc).toContain(column);
    }
    // Scenario results that have not been measured yet must say so.
    expect((doc.match(/\bPending\b/g) || []).length).toBeGreaterThanOrEqual(20);
  });

  test('baseline records versions for the environment manifest', () => {
    const doc = readDoc(baselineRelative);
    for (const token of [
      'Node.js',
      'MongoDB',
      'Redis',
      'Next.js',
      'k6 v',
      'deployment SHA',
    ]) {
      expect(doc).toContain(token);
    }
  });

  test('baseline documents the re-baselining rules', () => {
    const doc = readDoc(baselineRelative);
    const section = extractSection(doc, '## Re-baselining procedure');
    expect(section).not.toBeNull();
    expect(section).toContain('baseline-YYYY-MM-DD.md');
    expect(section).toContain('10 %');
    expect(section).toContain('README.md');
  });
});

describe('#961 — baseline environment manifest matches CI', () => {
  test('recorded Node.js version equals .nvmrc', () => {
    const nvmrc = fs.readFileSync(path.join(repoRoot, '.nvmrc'), 'utf8').trim();
    expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/);

    const doc = readDoc(baselineRelative);
    expect(doc).toContain(`Node.js | ${nvmrc}`);
  });

  test('recorded k6 version equals the workflow pin', () => {
    const workflow = readDoc('.github/workflows/load-testing.yml');
    const match = workflow.match(/releases\/download\/v(\d+\.\d+\.\d+)\/k6/);
    expect(match).not.toBeNull();

    const doc = readDoc(baselineRelative);
    expect(doc).toContain(`k6 v${match[1]}`);
  });

  test('recorded backend dependency versions match backend/package.json', () => {
    const pkg = JSON.parse(readDoc('backend/package.json'));
    const deps = pkg.dependencies || {};
    const doc = readDoc(baselineRelative);

    for (const dep of ['mongoose', 'bullmq', 'decimal.js', 'ioredis', 'joi']) {
      expect(deps[dep]).toBeDefined();
      expect(doc).toContain(`${dep} ${deps[dep]}`);
    }
  });
});

describe('#961 — guides link to the current baseline', () => {
  test('docs/load-simulation.md links the baseline index and current record', () => {
    const doc = readDoc('docs/load-simulation.md');
    expect(doc).toContain('docs/performance/README.md');
    expect(doc).toContain('performance/baseline-2026-11-23.md');
    expect(doc).toContain('Re-baselining');
    // The dataset gap is recorded rather than hidden.
    expect(doc).toContain('scripts/seed-test-data.js');
  });

  test('docs/slo.md still points at the current staging baseline record', () => {
    const doc = readDoc('docs/slo.md');
    expect(doc).toContain('performance/baseline-2026-11-23.md');
  });
});
