#!/usr/bin/env node
'use strict';

/**
 * Dependency audit gate (issue #943).
 *
 * Runs `npm audit --json` for a package path and fails when any advisory at or
 * above the configured severity threshold has no current, well-formed override
 * entry in security-exceptions.json.
 *
 * Severity threshold:
 *   DEPENDENCY_AUDIT_FAIL_SEVERITY (default: high)
 *   One of low | moderate | high | critical. An advisory whose severity ranks
 *   at or above the threshold gates the merge; anything below it is reported
 *   by scripts/dependency-compliance-report.js but does not block.
 *
 * Overrides mirror the security-exceptions.json lifecycle: every audit
 * exception entry must carry `reason`, `owner`, `added`, and `expires`
 * (ISO date), `expires` may be at most MAX_OVERRIDE_DAYS (90) after `added`,
 * and an expired entry is ignored — the gate blocks again until the
 * vulnerability is fixed or the exception is renewed with a fresh review.
 * Entries missing any of those fields, or with a malformed/unbounded expiry,
 * fail the gate outright so an override can never be silent.
 *
 * Usage: node scripts/check-dependency-audit.js <package-path>
 *   e.g. node scripts/check-dependency-audit.js .
 *        node scripts/check-dependency-audit.js backend
 *        node scripts/check-dependency-audit.js frontend
 *
 * See docs/dependency-triage.md for the exception process and
 * docs/dependency-update-policy.md for the threshold policy.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SEVERITY_ORDER = ['low', 'moderate', 'high', 'critical'];
const DEFAULT_FAIL_SEVERITY = 'high';
const MAX_OVERRIDE_DAYS = 90;

function severityRank(severity) {
  const rank = SEVERITY_ORDER.indexOf(String(severity || '').toLowerCase());
  // Unknown severity labels fail closed: treat them as gating.
  return rank === -1 ? SEVERITY_ORDER.length - 1 : rank;
}

/**
 * Parses a configured severity threshold. Returns the normalized severity name
 * or null when the value is not one of the supported levels.
 */
function parseSeverityThreshold(value, fallback = DEFAULT_FAIL_SEVERITY) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  return SEVERITY_ORDER.includes(normalized) ? normalized : null;
}

/** True when an advisory severity meets or exceeds the gate threshold. */
function severityMeetsThreshold(severity, threshold) {
  return severityRank(severity) >= severityRank(threshold);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(fromIso, toIso) {
  const from = new Date(`${fromIso}T00:00:00.000Z`).getTime();
  const to = new Date(`${toIso}T00:00:00.000Z`).getTime();
  return Math.round((to - from) / 86400000);
}

function isAuditException(entry) {
  // Scanner exceptions in the same file carry `type` + `file`; audit overrides
  // carry advisory coordinates (`id` + `package` + `path`).
  return Boolean(entry && entry.id && entry.package && entry.path);
}

/**
 * Validates audit override entries against the documented lifecycle.
 *
 * @param {Array} exceptions raw security-exceptions.json `exceptions` array
 * @param {string} today ISO date
 * @param {object} [options] { maxOverrideDays = 90 }
 * @returns {{ invalid: Array, expired: Array, active: Array }}
 *   invalid — entries that must fail the gate (missing fields, malformed or
 *             over-long expiry);
 *   expired — well-formed entries whose expiry has passed (ignored by the gate
 *             and surfaced for renewal);
 *   active  — well-formed, currently valid entries.
 */
function validateAuditExceptions(exceptions, today, options = {}) {
  const maxOverrideDays = options.maxOverrideDays ?? MAX_OVERRIDE_DAYS;
  const invalid = [];
  const expired = [];
  const active = [];

  for (const entry of exceptions || []) {
    if (!isAuditException(entry)) continue; // scanner exception, different schema
    const problems = [];
    if (!isIsoDate(entry.expires)) problems.push('expires must be an ISO date (YYYY-MM-DD)');
    if (!entry.reason || String(entry.reason).trim().length < 10) problems.push('reason documenting why the advisory is deferred is required');
    if (!entry.owner) problems.push('owner (team or named engineer) is required');
    if (!entry.issue) problems.push('issue link tracking the follow-up fix is required');
    if (isIsoDate(entry.added) && isIsoDate(entry.expires)) {
      const horizon = daysBetween(entry.added, entry.expires);
      if (horizon < 0) problems.push('expires is before added');
      if (horizon > maxOverrideDays) problems.push(`expires is more than ${maxOverrideDays} days after added`);
    } else if (!isIsoDate(entry.added)) {
      problems.push('added (ISO date) is required');
    }
    if (problems.length) {
      invalid.push({ entry, problems });
    } else if (entry.expires < today) {
      expired.push(entry);
    } else {
      active.push(entry);
    }
  }

  return { invalid, expired, active };
}

function findUnexceptedVulnerabilities(
  vulnerabilities,
  exceptions,
  packagePath,
  today,
  options = {}
) {
  const threshold = options.minSeverity || DEFAULT_FAIL_SEVERITY;
  const { active } = validateAuditExceptions(exceptions, today, options);
  const failures = [];
  for (const vuln of Object.values(vulnerabilities)) {
    if (!severityMeetsThreshold(vuln.severity, threshold)) continue;

    const advisoryIds = (vuln.via || [])
      .filter((entry) => typeof entry === 'object' && entry.url)
      .map((entry) => entry.url.split('/').pop());

    // Entries whose `via` is only package names (no advisory objects) are
    // transitive-only; the direct dependency carries its own advisory entry.
    if (advisoryIds.length === 0) continue;

    const hasCurrentException = advisoryIds.some((id) =>
      active.some(
        (ex) =>
          ex.path === packagePath &&
          ex.package === vuln.name &&
          ex.id === id &&
          ex.expires >= today
      )
    );

    if (!hasCurrentException) {
      failures.push({ package: vuln.name, severity: vuln.severity, advisoryIds });
    }
  }
  return failures;
}

function main() {
  const packagePath = process.argv[2];
  if (!packagePath) {
    console.error('Usage: node scripts/check-dependency-audit.js <package-path>');
    process.exit(1);
  }

  const threshold = parseSeverityThreshold(process.env.DEPENDENCY_AUDIT_FAIL_SEVERITY);
  if (!threshold) {
    console.error(
      `Invalid DEPENDENCY_AUDIT_FAIL_SEVERITY "${process.env.DEPENDENCY_AUDIT_FAIL_SEVERITY}". ` +
        `Use one of: ${SEVERITY_ORDER.join(', ')}.`
    );
    process.exit(1);
  }

  const repoRoot = path.resolve(__dirname, '..');
  const exceptions = loadExceptions(repoRoot);
  const vulnerabilities = runAudit(path.join(repoRoot, packagePath));
  const today = new Date().toISOString().slice(0, 10);
  const failures = findUnexceptedVulnerabilities(vulnerabilities, exceptions, packagePath, today, {
    minSeverity: threshold,
  });
  const { invalid, expired } = validateAuditExceptions(exceptions, today);

  const blocked = [];
  if (failures.length > 0) {
    blocked.push(`${failures.length} advisory(ies) at or above "${threshold}" severity with no current override`);
  }
  if (invalid.length > 0) {
    blocked.push(`${invalid.length} malformed audit override entry(ies) in security-exceptions.json`);
  }

  if (blocked.length > 0) {
    console.error(`\nDependency audit gate failed for "${packagePath}" (threshold: ${threshold}):\n`);
    for (const failure of failures) {
      console.error(`  - ${failure.package} (${failure.severity}): ${failure.advisoryIds.join(', ')}`);
    }
    for (const { entry, problems } of invalid) {
      console.error(`  - override for ${entry.package} (${entry.id}): ${problems.join('; ')}`);
    }
    if (expired.length > 0) {
      console.error(`\nExpired override(s) ignored by this run (renew or fix): ${expired.map((e) => `${e.package} ${e.id} expired ${e.expires}`).join(', ')}`);
    }
    console.error(
      '\nRun `npm audit fix` to patch, or add/renew a documented override entry in security-exceptions.json ' +
        '(reason, owner, issue, added, expires — max 90 days). See docs/dependency-triage.md and ' +
        'docs/dependency-update-policy.md.\n'
    );
    process.exit(1);
  }

  if (expired.length > 0) {
    console.log(`Note: ${expired.length} expired audit override(s) were ignored (renew or fix): ${expired.map((e) => `${e.package} ${e.id}`).join(', ')}`);
  }
  console.log(`Dependency audit gate OK for "${packagePath}" (threshold: ${threshold}; no unexcepted advisories).`);
}

function loadExceptions(repoRoot) {
  const file = path.join(repoRoot, 'security-exceptions.json');
  const { exceptions } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return exceptions;
}

function runAudit(cwd) {
  let stdout;
  try {
    // npm audit exits non-zero as soon as any advisory is found, but still
    // writes the full JSON report to stdout — capture it from the error too.
    stdout = execSync('npm audit --json', { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  } catch (err) {
    stdout = err.stdout;
  }
  const report = JSON.parse(stdout);
  return report.vulnerabilities || {};
}

if (require.main === module) {
  main();
}

module.exports = {
  SEVERITY_ORDER,
  DEFAULT_FAIL_SEVERITY,
  MAX_OVERRIDE_DAYS,
  severityRank,
  severityMeetsThreshold,
  parseSeverityThreshold,
  validateAuditExceptions,
  findUnexceptedVulnerabilities,
};
