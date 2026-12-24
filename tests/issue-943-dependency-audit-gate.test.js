'use strict';

/**
 * Tests for issue #943 — wiring dependency audit compliance into required
 * checks.
 *
 * Covers the two pieces beyond the gate unit tests in
 * tests/checkDependencyAudit.test.js:
 *   1. The compliance report names an owning team for every vulnerable
 *      dependency and carries override expiry for deferred advisories.
 *   2. The documented policy and triage docs describe the severity thresholds
 *      and the override lifecycle mirroring security-exceptions.json, and the
 *      required-check wiring exists in the CI workflow.
 */

const fs = require('fs');
const path = require('path');

const {
  owningTeamFor,
  collectVulnerableDependencies,
  markdown,
} = require('../scripts/dependency-compliance-report');

const repoRoot = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

describe('Issue #943 — dependency audit gate wiring', () => {
  describe('owning-team attribution in the compliance report', () => {
    it('resolves dependency families to their owning teams', () => {
      expect(owningTeamFor('bullmq')).toBe('Platform — Queues & Reliability');
      expect(owningTeamFor('ioredis')).toBe('Platform — Queues & Reliability');
      expect(owningTeamFor('mongoose')).toBe('Data & Persistence');
      expect(owningTeamFor('next')).toBe('Frontend Platform');
      expect(owningTeamFor('react-dom')).toBe('Frontend Platform');
      expect(owningTeamFor('@stellar/stellar-sdk')).toBe('Stellar Integration');
      expect(owningTeamFor('jest')).toBe('Developer Tooling');
      expect(owningTeamFor('jsonwebtoken')).toBe('Security & Identity');
    });

    it('falls back to Release Engineering & Security instead of leaving a finding unowned', () => {
      expect(owningTeamFor('totally-unknown-package')).toBe('Release Engineering & Security');
    });

    it('names an owning team, severity, and advisory ids per vulnerable dependency', () => {
      const vulnerabilities = {
        'form-data': {
          name: 'form-data',
          severity: 'high',
          via: [{ url: 'https://github.com/advisories/GHSA-hmw2-7cc7-3qxx' }],
        },
        bullmq: {
          name: 'bullmq',
          severity: 'critical',
          via: [{ url: 'https://github.com/advisories/GHSA-bbbb-cccc-dddd' }],
        },
        'transitive-only': { name: 'transitive-only', severity: 'high', via: ['uuid'] },
      };

      const rows = collectVulnerableDependencies(vulnerabilities);
      expect(rows).toEqual([
        {
          package: 'bullmq',
          severity: 'critical',
          advisoryIds: ['GHSA-bbbb-cccc-dddd'],
          owningTeam: 'Platform — Queues & Reliability',
        },
        {
          package: 'form-data',
          severity: 'high',
          advisoryIds: ['GHSA-hmw2-7cc7-3qxx'],
          owningTeam: 'Release Engineering & Security',
        },
      ]);
    });

    it('renders the vulnerable-dependency table with owning teams and override expiry', () => {
      const report = {
        generatedAt: '2026-07-20T00:00:00.000Z',
        packagePath: 'backend',
        audit: {
          gateThreshold: 'high',
          vulnerableDependencies: [
            {
              package: 'bullmq',
              severity: 'critical',
              advisoryIds: ['GHSA-bbbb-cccc-dddd'],
              owningTeam: 'Platform — Queues & Reliability',
              override: { id: 'GHSA-bbbb-cccc-dddd', owner: 'Platform', expires: '2026-10-18' },
            },
            {
              package: 'form-data',
              severity: 'high',
              advisoryIds: ['GHSA-hmw2-7cc7-3qxx'],
              owningTeam: 'Release Engineering & Security',
              override: null,
            },
          ],
        },
        outdated: [],
        licenseReview: { unknown: [], reviewedPackageCount: 3 },
        approvedExceptions: [
          { package: 'bullmq', id: 'GHSA-bbbb-cccc-dddd', expires: '2026-10-18' },
        ],
      };

      const rendered = markdown(report);
      expect(rendered).toContain('### Vulnerable dependencies and owning teams');
      expect(rendered).toContain('| bullmq | critical | GHSA-bbbb-cccc-dddd | Platform — Queues & Reliability | 2026-10-18 |');
      expect(rendered).toContain('| form-data | high | GHSA-hmw2-7cc7-3qxx | Release Engineering & Security | — none (gated) |');
      expect(rendered).toContain('- Audit gate threshold: **high**');
    });

    it('omits the vulnerable-dependency section when the audit is clean', () => {
      const rendered = markdown({
        generatedAt: '2026-07-20T00:00:00.000Z',
        packagePath: 'backend',
        audit: { gateThreshold: 'high', vulnerableDependencies: [] },
        outdated: [],
        licenseReview: { unknown: [], reviewedPackageCount: 3 },
        approvedExceptions: [],
      });
      expect(rendered).not.toContain('Vulnerable dependencies and owning teams');
    });
  });

  describe('policy and workflow wiring', () => {
    it('documents the audit gate thresholds and override lifecycle in the update policy', () => {
      const policy = read('docs/dependency-update-policy.md');
      expect(policy).toMatch(/DEPENDENCY_AUDIT_FAIL_SEVERITY/);
      expect(policy).toMatch(/required check/i);
      expect(policy).toMatch(/90 days/);
      expect(policy).toMatch(/owner/);
      expect(policy).toMatch(/expires/);
    });

    it('documents the override entry schema and expiry semantics in the triage process', () => {
      const triage = read('docs/dependency-triage.md');
      expect(triage).toMatch(/DEPENDENCY_AUDIT_FAIL_SEVERITY/);
      expect(triage).toMatch(/owner/);
      expect(triage).toMatch(/expires/);
      expect(triage).toMatch(/90 days/);
      expect(triage).toMatch(/owning team/i);
    });

    it('runs the audit gate in CI with an explicit severity threshold', () => {
      const ci = read('.github/workflows/ci.yml');
      expect(ci).toMatch(/DEPENDENCY_AUDIT_FAIL_SEVERITY/);
      expect(ci).toMatch(/check-dependency-audit\.js/);
      expect(ci).toMatch(/dependency-audit-gate/);
      expect(ci).toMatch(/ci-gate:/);
    });
  });
});
