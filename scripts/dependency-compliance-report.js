#!/usr/bin/env node
'use strict';

/**
 * Dependency compliance report (root / backend / frontend).
 *
 * Produces the JSON + Markdown compliance artefacts used by the scheduled
 * workflow: outdated packages, license review, approved security-exception
 * overrides, and — for issue #943 — the audit section that names the owning
 * team for every vulnerable dependency, including the override expiry when one
 * is active. Severity gating itself lives in scripts/check-dependency-audit.js;
 * this report is informational output for the owning teams.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Owning-team map (issue #943). Every vulnerable or outdated dependency must
// resolve to a named owning team so the report never strands a finding.
// Rules are evaluated in order; the first match wins. Add prefixes here in a
// reviewed PR when a new dependency family lands.
const OWNING_TEAM_RULES = [
  { match: /^@stellar\/|stellar-sdk|stellar-hd-wallet|soroban/, team: 'Stellar Integration' },
  { match: /^bullmq$|^ioredis$|^redis/, team: 'Platform — Queues & Reliability' },
  { match: /^mongoose$|^mongodb|mongodb-memory-server/, team: 'Data & Persistence' },
  { match: /^next$|^react|^react-dom|^react-i18next|^@testing-library\/react/, team: 'Frontend Platform' },
  { match: /^jest|babel|eslint|husky|js-yaml|cross-env|stryker|playwright/, team: 'Developer Tooling' },
  { match: /^jsonwebtoken|^jose|^bcrypt|^speakeasy|^cookie/, team: 'Security & Identity' },
  { match: /^supertest|^express$|^helmet$|^morgan$|^cors$/, team: 'API Platform' },
  { match: /^decimal|^axios|^nodemailer|^dotenv|^node-cache/, team: 'Payments Platform' },
];

const DEFAULT_OWNING_TEAM = 'Release Engineering & Security';

/** Resolves the owning team for a dependency name. */
function owningTeamFor(packageName) {
  const rule = OWNING_TEAM_RULES.find((entry) => entry.match.test(packageName));
  return rule ? rule.team : DEFAULT_OWNING_TEAM;
}

/**
 * Flattens an `npm audit --json` vulnerabilities object into one row per
 * vulnerable package with its advisory ids, severity, and owning team.
 */
function collectVulnerableDependencies(vulnerabilities = {}) {
  return Object.values(vulnerabilities)
    .map((vuln) => ({
      package: vuln.name,
      severity: vuln.severity,
      advisoryIds: (vuln.via || [])
        .filter((entry) => typeof entry === 'object' && entry.url)
        .map((entry) => entry.url.split('/').pop()),
      owningTeam: owningTeamFor(vuln.name),
    }))
    .filter((row) => row.advisoryIds.length > 0)
    .sort((a, b) => a.package.localeCompare(b.package));
}

function runNpm(packagePath, args) {
  try {
    return JSON.parse(execFileSync('npm', args, { cwd: packagePath, encoding: 'utf8' }));
  } catch (error) {
    if (error.stdout) {
      try { return JSON.parse(error.stdout); } catch (_) { return {}; }
    }
    return {};
  }
}

function flattenDependencies(node, result = []) {
  if (!node || !node.dependencies) return result;
  for (const [name, dependency] of Object.entries(node.dependencies)) {
    result.push({ name, version: dependency.version, license: dependency.license || 'UNKNOWN' });
    flattenDependencies(dependency, result);
  }
  return result;
}

function loadExceptions(repoRoot) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, 'security-exceptions.json'), 'utf8')).exceptions;
}

function createReport(packagePath) {
  const repoRoot = path.resolve(__dirname, '..');
  const packageRoot = path.resolve(repoRoot, packagePath);
  const outdated = runNpm(packageRoot, ['outdated', '--json']);
  const tree = runNpm(packageRoot, ['ls', '--json', '--all', '--omit=optional']);
  const audit = runNpm(packageRoot, ['audit', '--json']);
  const today = new Date().toISOString().slice(0, 10);
  const exceptions = loadExceptions(repoRoot).filter((entry) => entry.path === packagePath && entry.expires >= today);
  const unknownLicenses = flattenDependencies(tree).filter((entry) => entry.license === 'UNKNOWN');

  const vulnerableDependencies = collectVulnerableDependencies(audit.vulnerabilities || {}).map((row) => {
    const activeOverride = exceptions.find((entry) => entry.package === row.package);
    return {
      ...row,
      override: activeOverride
        ? { id: activeOverride.id, owner: activeOverride.owner, expires: activeOverride.expires }
        : null,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    packagePath,
    audit: {
      gateThreshold: process.env.DEPENDENCY_AUDIT_FAIL_SEVERITY || 'high',
      vulnerableDependencies,
    },
    outdated: Object.entries(outdated).map(([name, details]) => ({
      name,
      current: details.current,
      wanted: details.wanted,
      latest: details.latest,
      owningTeam: owningTeamFor(name),
      knownException: exceptions.some((entry) => entry.package === name),
    })),
    licenseReview: {
      unknown: unknownLicenses,
      reviewedPackageCount: flattenDependencies(tree).length,
    },
    approvedExceptions: exceptions,
  };
}

function markdown(report) {
  const newOutdated = report.outdated.filter((entry) => !entry.knownException);
  const lines = [
    `## Dependency compliance: \`${report.packagePath}\``,
    `Generated: ${report.generatedAt}`,
    '',
    `- Audit gate threshold: **${(report.audit && report.audit.gateThreshold) || 'high'}**`,
    `- Outdated packages: **${report.outdated.length}** (${newOutdated.length} without a package exception)`,
    `- Packages reviewed for licenses: **${report.licenseReview.reviewedPackageCount}**`,
    `- Packages with unknown licenses: **${report.licenseReview.unknown.length}**`,
    `- Approved security exceptions: **${report.approvedExceptions.length}**`,
    '',
  ];
  const vulnerable = (report.audit && report.audit.vulnerableDependencies) || [];
  if (vulnerable.length) {
    lines.push('### Vulnerable dependencies and owning teams');
    lines.push('| Package | Severity | Advisory IDs | Owning team | Override expires |');
    lines.push('|---|---|---|---|---|');
    for (const row of vulnerable) {
      lines.push(
        `| ${row.package} | ${row.severity} | ${row.advisoryIds.join(', ')} | ${row.owningTeam} | ${row.override ? row.override.expires : '— none (gated)' } |`
      );
    }
    lines.push('');
  }
  if (newOutdated.length) {
    lines.push('### Action required: outdated packages');
    for (const entry of newOutdated) lines.push(`- ${entry.name} (${entry.owningTeam}): ${entry.current} -> ${entry.latest}`);
    lines.push('');
  }
  if (report.licenseReview.unknown.length) {
    lines.push('### Action required: license metadata');
    for (const entry of report.licenseReview.unknown.slice(0, 100)) lines.push(`- ${entry.name}@${entry.version}`);
    lines.push('');
  }
  if (report.approvedExceptions.length) {
    lines.push('### Known approved exceptions');
    for (const entry of report.approvedExceptions) lines.push(`- ${entry.package} ${entry.id}, expires ${entry.expires}`);
  }
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  const packagePath = process.argv[2];
  if (!packagePath) {
    console.error('Usage: node scripts/dependency-compliance-report.js <package-path>');
    process.exit(1);
  }

  const report = createReport(packagePath);
  const output = process.env.DEPENDENCY_REPORT_OUTPUT || path.join(process.cwd(), `dependency-report-${packagePath.replace(/[^a-z0-9]+/gi, '-')}.json`);
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(markdown(report));
  process.exitCode = report.outdated.some((entry) => !entry.knownException) || report.licenseReview.unknown.length ? 1 : 0;
}

module.exports = {
  OWNING_TEAM_RULES,
  DEFAULT_OWNING_TEAM,
  owningTeamFor,
  collectVulnerableDependencies,
  createReport,
  flattenDependencies,
  markdown,
};
