'use strict';

/**
 * Issue #962 — on-call triage index keyed to error signatures.
 *
 * docs/oncall-triage-index.md maps incident signatures (webhook delivery
 * exhaustion, Horizon breaker trips, queue dead-letter growth, and the rest) to
 * immediate actions, diagnostic commands, escalation criteria and owning
 * runbooks. Respondents previously selected their first action slowly because
 * no signature-to-action index existed.
 *
 * This test prevents the index from drifting away from reality:
 *   1. every alerting rule declared under monitoring/alerts/ has a triage entry
 *      (an alert that pages someone with no row telling them what to do fails
 *      CI);
 *   2. every runbook/roadmap document the index links to exists on disk;
 *   3. the index keeps its required structure: quick-reference table, per-
 *      signature blocks with immediate actions, diagnostics and escalation
 *      criteria;
 *   4. the incident checklist makes "add new signatures to the index" a
 *      required post-incident action, and the runbook documents point
 *      responders at the index.
 *
 * No live Prometheus/Grafana is required — the alert inventory is read from
 * the committed YAML with js-yaml, the same approach used by
 * tests/alertRules.test.js.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const repoRoot = path.resolve(__dirname, '..');
const docsDir = path.join(repoRoot, 'docs');
const alertsDir = path.join(repoRoot, 'monitoring', 'alerts');
const triagePath = path.join(docsDir, 'oncall-triage-index.md');

function readDoc(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function collectAlertNames() {
  const names = new Set();
  for (const file of fs.readdirSync(alertsDir)) {
    if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue;
    const doc = yaml.load(fs.readFileSync(path.join(alertsDir, file), 'utf8'));
    for (const group of doc.groups || []) {
      for (const rule of group.rules || []) {
        if (rule.alert) names.add(rule.alert);
      }
    }
  }
  return [...names].sort();
}

function collectLinkedDocPaths(markdown) {
  const links = markdown.match(/\]\((\.\/[^)#]+\.md)\)/g) || [];
  return links.map((link) => link.slice(3, -1));
}

describe('#962 — on-call triage index', () => {
  const alertNames = collectAlertNames();
  const triage = readDoc('docs/oncall-triage-index.md');

  test('alert rules exist to validate against', () => {
    expect(alertNames.length).toBeGreaterThan(30);
  });

  test('document exists and keeps its required structure', () => {
    expect(fs.existsSync(triagePath)).toBe(true);
    for (const section of [
      '# On-Call Triage Index',
      '## 1. How to use this index',
      '## 2. Signature quick-reference table',
      '## 3. Per-signature playbooks',
      '## 4. Keeping this index current',
    ]) {
      expect(triage).toContain(section);
    }
    // Table columns the acceptance criteria require.
    expect(triage).toContain('Immediate action');
    expect(triage).toContain('Owning runbook');
    // Every per-signature block carries escalation criteria and diagnostics.
    expect((triage.match(/\*\*Escalate when:\*\*/g) || []).length).toBeGreaterThanOrEqual(17);
    expect((triage.match(/\*\*Immediate actions:\*\*/g) || []).length).toBeGreaterThanOrEqual(17);
    expect((triage.match(/\*\*Diagnostics:\*\*/g) || []).length).toBeGreaterThanOrEqual(17);
    expect(triage).toContain('curl -s https://<host>/metrics');
  });

  test('covers the three recurring signatures called out in the issue', () => {
    expect(triage).toContain('Webhook delivery exhaustion');
    expect(triage).toContain('Horizon breaker trips');
    expect(triage).toContain('Queue dead-letter growth');
  });

  test('every alert rule under monitoring/alerts has a triage entry', () => {
    for (const alertName of alertNames) {
      expect(triage).toContain(alertName);
    }
  });

  test('every relative document link in the index exists on disk', () => {
    const linked = collectLinkedDocPaths(triage);
    expect(linked.length).toBeGreaterThan(10);
    for (const relativeLink of linked) {
      const target = path.join(docsDir, relativeLink);
      expect({ link: relativeLink, exists: fs.existsSync(target) }).toEqual({
        link: relativeLink,
        exists: true,
      });
    }
  });
});

describe('#962 — responders are routed to the index', () => {
  test('incident checklist opens the index during detection and triage', () => {
    const doc = readDoc('docs/incident-response-checklist.md');
    expect(doc).toContain('oncall-triage-index.md');
    expect(doc).toContain('Phase 1');
  });

  test('post-incident review requires adding new signatures to the index', () => {
    const doc = readDoc('docs/incident-response-checklist.md');
    const phase6 = doc.slice(doc.indexOf('## 8. Phase 6'));
    expect(phase6).toContain('oncall-triage-index.md');
    expect(phase6).toMatch(/Add any newly observed incident signature/i);
    expect(phase6).toContain('tests/issue-962-oncall-triage-doc.test.js');
  });

  test('operator runbooks and alert-ownership docs point at the index', () => {
    expect(readDoc('docs/operator-runbooks.md')).toContain('oncall-triage-index.md');
    expect(readDoc('docs/observability-dashboards-alert-ownership.md')).toContain('oncall-triage-index.md');
  });
});
