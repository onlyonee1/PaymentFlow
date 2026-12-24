'use strict';

/**
 * Tests for issue #929 — alert rule ownership linter.
 *
 * Validates that:
 *   1. The teams registry exists and has at least one team.
 *   2. Every alerting rule in monitoring/alerts/ has owner, severity,
 *      and runbook_url labels (or a lint_exception excusing any missing label).
 *   3. All owner values are in the teams registry.
 *   4. scripts/lint-alert-rules.js exits 0 on the current rule set.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { execSync } = require('child_process');

const monitoringDir = path.resolve(__dirname, '..', 'monitoring');
const alertsDir = path.join(monitoringDir, 'alerts');
const registryPath = path.join(alertsDir, 'teams-registry.yml');
const linterPath = path.resolve(__dirname, '..', 'scripts', 'lint-alert-rules.js');

function loadTeams() {
  const registry = yaml.load(fs.readFileSync(registryPath, 'utf8'));
  return new Set(registry.teams);
}

describe('teams registry', () => {
  test('teams-registry.yml exists', () => {
    expect(fs.existsSync(registryPath)).toBe(true);
  });

  test('registry has at least one team', () => {
    const registry = yaml.load(fs.readFileSync(registryPath, 'utf8'));
    expect(Array.isArray(registry.teams)).toBe(true);
    expect(registry.teams.length).toBeGreaterThan(0);
  });

  test('registry includes expected teams', () => {
    const teams = loadTeams();
    expect(teams.has('api')).toBe(true);
    expect(teams.has('payments')).toBe(true);
    expect(teams.has('database')).toBe(true);
    expect(teams.has('blockchain')).toBe(true);
  });
});

describe('alert rule ownership labels', () => {
  const alertFiles = fs
    .readdirSync(alertsDir)
    .filter((f) => (f.endsWith('.yml') || f.endsWith('.yaml')) && f !== 'teams-registry.yml')
    .sort();

  let validTeams;

  beforeAll(() => {
    validTeams = loadTeams();
  });

  describe.each(alertFiles)('%s', (file) => {
    let doc;

    beforeAll(() => {
      doc = yaml.load(fs.readFileSync(path.join(alertsDir, file), 'utf8'));
    });

    test('every alerting rule has labels.owner or lint_exception', () => {
      for (const group of doc.groups || []) {
        for (const rule of (group.rules || []).filter((r) => r.alert)) {
          const hasException = rule.labels && rule.labels.lint_exception;
          if (!hasException) {
            expect(rule.labels && rule.labels.owner).toBeTruthy();
          }
        }
      }
    });

    test('every alerting rule owner is in the teams registry (or has lint_exception)', () => {
      for (const group of doc.groups || []) {
        for (const rule of (group.rules || []).filter((r) => r.alert)) {
          const hasException = rule.labels && rule.labels.lint_exception;
          if (!hasException && rule.labels && rule.labels.owner) {
            expect(validTeams.has(rule.labels.owner)).toBe(true);
          }
        }
      }
    });

    test('every alerting rule has a runbook_url or lint_exception', () => {
      for (const group of doc.groups || []) {
        for (const rule of (group.rules || []).filter((r) => r.alert)) {
          const hasException = rule.labels && rule.labels.lint_exception;
          if (!hasException) {
            const runbook = (rule.annotations && rule.annotations.runbook_url) ||
                            (rule.annotations && rule.annotations.runbook);
            expect(typeof runbook).toBe('string');
            expect(runbook.trim().length).toBeGreaterThan(0);
          }
        }
      }
    });
  });
});

describe('lint-alert-rules.js script', () => {
  test('script exists', () => {
    expect(fs.existsSync(linterPath)).toBe(true);
  });

  test('script exits 0 on the current alert rule set', () => {
    expect(() => {
      execSync(`node "${linterPath}"`, { stdio: 'pipe' });
    }).not.toThrow();
  });
});
