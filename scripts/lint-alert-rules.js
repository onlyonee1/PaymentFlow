#!/usr/bin/env node
'use strict';

/**
 * lint-alert-rules.js
 *
 * Validates that every alerting rule in monitoring/alerts/*.yml carries the
 * mandatory ownership and routing labels required by issue #929:
 *   - labels.owner    — must be a value listed in monitoring/alerts/teams-registry.yml
 *   - labels.severity — must be 'warning' or 'critical'
 *   - annotations.runbook_url OR annotations.runbook — must be a non-empty string
 *
 * Rules that intentionally omit a required label must carry:
 *   labels.lint_exception: "<justification — reference tracking issue>"
 *
 * Exit code: 0 if all rules pass (or all violations have lint_exception),
 *            1 if any unexcused violation is found.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const monitoringDir = path.resolve(__dirname, '..', 'monitoring');
const alertsDir = path.join(monitoringDir, 'alerts');
const registryPath = path.join(alertsDir, 'teams-registry.yml');

function loadTeams() {
  const registry = yaml.load(fs.readFileSync(registryPath, 'utf8'));
  return new Set(registry.teams);
}

function lintFile(filePath, validTeams) {
  const fileName = path.basename(filePath);
  const doc = yaml.load(fs.readFileSync(filePath, 'utf8'));
  if (!doc || !Array.isArray(doc.groups)) return [];

  const violations = [];

  for (const group of doc.groups) {
    if (!Array.isArray(group.rules)) continue;
    for (const rule of group.rules) {
      // Skip recording rules (they have `record`, not `alert`)
      if (!rule.alert) continue;

      const hasException = rule.labels && rule.labels.lint_exception;
      const ruleName = rule.alert;

      const owner = rule.labels && rule.labels.owner;
      const severity = rule.labels && rule.labels.severity;
      const runbook = (rule.annotations && rule.annotations.runbook_url) ||
                      (rule.annotations && rule.annotations.runbook);

      const ruleViolations = [];

      if (!owner) {
        ruleViolations.push('missing labels.owner');
      } else if (!validTeams.has(owner)) {
        ruleViolations.push(`labels.owner "${owner}" is not in teams-registry.yml (valid: ${[...validTeams].join(', ')})`);
      }

      if (!severity) {
        ruleViolations.push('missing labels.severity');
      } else if (!['warning', 'critical'].includes(severity)) {
        ruleViolations.push(`labels.severity "${severity}" must be "warning" or "critical"`);
      }

      if (!runbook || (typeof runbook === 'string' && runbook.trim() === '')) {
        ruleViolations.push('missing annotations.runbook_url (or annotations.runbook)');
      }

      if (ruleViolations.length > 0) {
        violations.push({
          file: fileName,
          rule: ruleName,
          violations: ruleViolations,
          excused: !!hasException,
          exception: hasException || null,
        });
      }
    }
  }

  return violations;
}

function main() {
  const validTeams = loadTeams();

  const alertFiles = fs
    .readdirSync(alertsDir)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .filter((f) => f !== 'teams-registry.yml')
    .sort();

  const allViolations = [];
  for (const file of alertFiles) {
    const filePath = path.join(alertsDir, file);
    const violations = lintFile(filePath, validTeams);
    allViolations.push(...violations);
  }

  if (allViolations.length === 0) {
    console.log('✓ All alert rules pass ownership and routing label checks.');
    process.exit(0);
  }

  const unexcused = allViolations.filter((v) => !v.excused);
  const excused = allViolations.filter((v) => v.excused);

  if (excused.length > 0) {
    console.log(`\n── Excused violations (lint_exception present) ──`);
    for (const v of excused) {
      console.log(`  [EXCUSED] ${v.file} → ${v.rule}: ${v.exception}`);
      for (const msg of v.violations) {
        console.log(`    - ${msg}`);
      }
    }
  }

  if (unexcused.length > 0) {
    console.log(`\n── Unexcused violations ──`);
    for (const v of unexcused) {
      console.log(`  [FAIL] ${v.file} → ${v.rule}:`);
      for (const msg of v.violations) {
        console.log(`    - ${msg}`);
      }
    }
    console.log(`\n${unexcused.length} alert rule(s) are missing required ownership labels.`);
    console.log('Add labels.owner (from monitoring/alerts/teams-registry.yml),');
    console.log('labels.severity (warning|critical), and annotations.runbook_url to each rule.');
    console.log('If a rule intentionally omits a label, add:');
    console.log('  labels.lint_exception: "<justification — reference tracking issue>"');
    process.exit(1);
  }

  console.log(`\nAll violations are excused. ${excused.length} rule(s) have lint_exception labels.`);
  process.exit(0);
}

main();
