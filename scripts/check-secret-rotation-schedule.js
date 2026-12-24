#!/usr/bin/env node
'use strict';

/**
 * check-secret-rotation-schedule.js
 *
 * Reads the last-rotation dates for each managed secret from environment
 * variables and checks whether any secret is past its rotation due date.
 *
 * Outputs GitHub Actions step output variables:
 *   overdue_secrets  — comma-separated list of overdue secret names (empty if none)
 *   any_overdue      — 'true' | 'false'
 *   rotation_owners  — JSON object mapping secret name to owner
 *   due_soon_secrets — comma-separated list of secrets due within warnDays
 *
 * Rotation schedule (defined in docs/secret-rotation-schedule.md):
 *   JWT_SECRET                    — 90  days  — owner: Security/API team
 *   WEBHOOK_SECRET_ENCRYPTION_KEY — 90  days  — owner: Integrations team
 *   SIGNER_MASTER_KEY             — 180 days  — owner: Blockchain team
 *   MongoDB credentials           — 180 days  — owner: Database team
 *
 * Environment variables:
 *   LAST_JWT_ROTATION         — ISO-8601 date of last JWT_SECRET rotation
 *   LAST_WEBHOOK_ENC_ROTATION — ISO-8601 date of last WEBHOOK_SECRET_ENCRYPTION_KEY rotation
 *   LAST_SIGNER_ROTATION      — ISO-8601 date of last SIGNER_MASTER_KEY rotation
 *   LAST_MONGO_ROTATION       — ISO-8601 date of last MongoDB credential rotation
 *   GITHUB_OUTPUT             — set automatically by GitHub Actions runner
 *   WARN_DAYS                 — days before due date to emit a warning (default: 14)
 */

const fs = require('fs');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Parse --warn-days N from CLI args; fallback to WARN_DAYS env var; default 14
function parseWarnDays() {
  const args = process.argv.slice(2);
  const idx = args.indexOf('--warn-days');
  if (idx !== -1 && args[idx + 1]) {
    const v = parseInt(args[idx + 1], 10);
    if (!isNaN(v) && v > 0) return v;
  }
  const envVal = parseInt(process.env.WARN_DAYS, 10);
  if (!isNaN(envVal) && envVal > 0) return envVal;
  return 14;
}

// Rotation schedule: { envVar, displayName, maxAgeDays, owner, ownerChannel, runbook }
const ROTATION_SCHEDULE = [
  {
    envVar: 'LAST_JWT_ROTATION',
    displayName: 'JWT_SECRET',
    maxAgeDays: 90,
    owner: 'Security / API team',
    ownerChannel: '#security-incidents',
    runbook: 'scripts/rotate-jwt-secret.js',
  },
  {
    envVar: 'LAST_WEBHOOK_ENC_ROTATION',
    displayName: 'WEBHOOK_SECRET_ENCRYPTION_KEY',
    maxAgeDays: 90,
    owner: 'Integrations team',
    ownerChannel: '#backend-on-call',
    runbook: 'scripts/rotate-webhook-encryption-key.js',
  },
  {
    envVar: 'LAST_SIGNER_ROTATION',
    displayName: 'SIGNER_MASTER_KEY',
    maxAgeDays: 180,
    owner: 'Blockchain team',
    ownerChannel: '#blockchain-on-call',
    runbook: 'scripts/rotate-signer-key-staged.js',
  },
  {
    envVar: 'LAST_MONGO_ROTATION',
    displayName: 'MongoDB credentials',
    maxAgeDays: 180,
    owner: 'Database team',
    ownerChannel: '#db-on-call',
    runbook: 'docs/secret-rotation-schedule.md#mongodb-credentials',
  },
];

/**
 * Parse a date string. Returns null if the value is missing or unparseable.
 * @param {string|undefined} value
 * @returns {Date|null}
 */
function parseDate(value) {
  if (!value || value.trim() === '') return null;
  const d = new Date(value.trim());
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Write a GitHub Actions step output variable.
 * Falls back to console.log when GITHUB_OUTPUT is not set (local testing).
 * @param {string} name
 * @param {string} value
 */
function setOutput(name, value) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    fs.appendFileSync(outputFile, `${name}=${value}\n`);
  } else {
    console.log(`[output] ${name}=${value}`);
  }
}

function main() {
  const warnDays = parseWarnDays();
  const now = new Date();
  const overdue = [];
  const dueSoon = [];
  const results = [];
  const ownerMap = {};

  console.log('\n' + '─'.repeat(80));
  console.log('  Secret Rotation Schedule Audit');
  console.log('  Run at: ' + now.toISOString());
  console.log('  Warning threshold: ' + warnDays + ' days before due date');
  console.log('─'.repeat(80) + '\n');

  for (const secret of ROTATION_SCHEDULE) {
    ownerMap[secret.displayName] = {
      owner: secret.owner,
      channel: secret.ownerChannel,
      runbook: secret.runbook,
    };

    const lastRotatedRaw = process.env[secret.envVar];
    const lastRotated = parseDate(lastRotatedRaw);

    if (!lastRotated) {
      const msg = secret.envVar + ' is not set. Unable to determine last rotation date. Treating as overdue.';
      const entry = {
        secret: secret.displayName,
        owner: secret.owner,
        ownerChannel: secret.ownerChannel,
        status: 'unknown',
        message: msg,
        runbook: secret.runbook,
      };
      results.push(entry);
      overdue.push(secret.displayName);
      console.log('⚠️  ' + secret.displayName);
      console.log('   Owner    : ' + secret.owner + ' (' + secret.ownerChannel + ')');
      console.log('   Status   : UNKNOWN (treating as overdue)');
      console.log('   Action   : Set ' + secret.envVar + ' in GitHub Secrets');
      console.log('   Runbook  : ' + secret.runbook + '\n');
      console.log('::warning::' + msg + ' Owner: ' + secret.owner + ' (' + secret.ownerChannel + '). Runbook: ' + secret.runbook);
      continue;
    }

    const ageMs = now - lastRotated;
    const ageDays = Math.floor(ageMs / MS_PER_DAY);
    const dueDate = new Date(lastRotated.getTime() + secret.maxAgeDays * MS_PER_DAY);
    const daysUntilDue = Math.ceil((dueDate - now) / MS_PER_DAY);
    const isOverdue = ageDays >= secret.maxAgeDays;
    const isDueSoon = !isOverdue && daysUntilDue <= warnDays;

    let status;
    if (isOverdue) {
      status = 'overdue';
    } else if (isDueSoon) {
      status = 'due_soon';
    } else {
      status = 'ok';
    }

    const entry = {
      secret: secret.displayName,
      owner: secret.owner,
      ownerChannel: secret.ownerChannel,
      lastRotatedAt: lastRotated.toISOString(),
      ageDays,
      maxAgeDays: secret.maxAgeDays,
      dueDate: dueDate.toISOString(),
      daysUntilDue: isOverdue ? 0 : daysUntilDue,
      status,
      runbook: secret.runbook,
    };
    results.push(entry);

    if (isOverdue) {
      overdue.push(secret.displayName);
      console.log('❌ ' + secret.displayName);
      console.log('   Owner    : ' + secret.owner + ' (' + secret.ownerChannel + ')');
      console.log('   Status   : OVERDUE by ' + (ageDays - secret.maxAgeDays) + ' day(s)');
      console.log('   Last     : ' + lastRotated.toISOString().slice(0, 10) + ' (' + ageDays + ' days ago)');
      console.log('   Max age  : ' + secret.maxAgeDays + ' days');
      console.log('   Runbook  : ' + secret.runbook + '\n');
      console.log(
        '::error::' + secret.displayName + ' is OVERDUE for rotation. Last rotated: ' +
        lastRotated.toISOString() + ' (' + ageDays + ' days ago, max ' + secret.maxAgeDays +
        ' days). Owner: ' + secret.owner + ' (' + secret.ownerChannel + '). Runbook: ' + secret.runbook
      );
    } else if (isDueSoon) {
      dueSoon.push(secret.displayName);
      console.log('⚠️  ' + secret.displayName);
      console.log('   Owner    : ' + secret.owner + ' (' + secret.ownerChannel + ')');
      console.log('   Status   : DUE SOON in ' + daysUntilDue + ' day(s)');
      console.log('   Last     : ' + lastRotated.toISOString().slice(0, 10) + ' (' + ageDays + ' days ago)');
      console.log('   Due      : ' + dueDate.toISOString().slice(0, 10) + '\n');
      console.log(
        '::warning::' + secret.displayName + ' rotation is due in ' + daysUntilDue +
        ' day(s) (' + dueDate.toISOString() + '). Owner: ' + secret.owner +
        ' (' + secret.ownerChannel + '). Runbook: ' + secret.runbook
      );
    } else {
      console.log('✓  ' + secret.displayName);
      console.log('   Owner    : ' + secret.owner + ' (' + secret.ownerChannel + ')');
      console.log('   Last     : ' + lastRotated.toISOString().slice(0, 10) + ' (' + ageDays + ' days ago)');
      console.log('   Due in   : ' + daysUntilDue + ' days (' + dueDate.toISOString().slice(0, 10) + ')\n');
    }
  }

  // Structured audit log entry (captured by CI logs)
  const auditEntry = {
    timestamp: now.toISOString(),
    service: 'secret-rotation-schedule-check',
    event: 'audit_complete',
    results,
    overdueCount: overdue.length,
    overdueSecrets: overdue,
    dueSoonCount: dueSoon.length,
    dueSoonSecrets: dueSoon,
    ownerMap,
    warnDays,
  };
  console.log('\n── Audit Log Entry ──');
  console.log(JSON.stringify(auditEntry, null, 2));

  // Set GitHub Actions step outputs
  setOutput('overdue_secrets', overdue.join(','));
  setOutput('any_overdue', overdue.length > 0 ? 'true' : 'false');
  setOutput('due_soon_secrets', dueSoon.join(','));
  setOutput('rotation_owners', JSON.stringify(ownerMap));

  if (overdue.length > 0) {
    console.log('\n❌ ' + overdue.length + ' secret(s) are OVERDUE for rotation: ' + overdue.join(', '));
    console.log('See docs/secret-rotation-schedule.md for rotation procedures.');
    console.log('\nRotation owners for overdue secrets:');
    for (const name of overdue) {
      const info = ownerMap[name];
      if (info) {
        console.log('  ' + name + ': ' + info.owner + ' (' + info.channel + ') — Runbook: ' + info.runbook);
      }
    }
    process.exit(1);
  } else if (dueSoon.length > 0) {
    console.log('\n⚠️  ' + dueSoon.length + ' secret(s) are due for rotation within ' + warnDays + ' days: ' + dueSoon.join(', '));
    console.log('Plan rotation now to avoid a breach.');
    process.exit(0);
  } else {
    console.log('\n✓ All secrets are within their rotation schedule.');
    process.exit(0);
  }
}

main();
