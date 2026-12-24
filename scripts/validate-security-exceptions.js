#!/usr/bin/env node
'use strict';

/**
 * Validates security-exceptions.json against the documented schema.
 *
 * Checks performed:
 *   1. Every entry in container_scan_exceptions.entries has required fields:
 *      cve_id, image, owner, expires, justification, risk_accepted_by.
 *   2. expires is a valid ISO date string (not "EXAMPLE-REMOVE") and is not
 *      in the past. Example entries (expires === "EXAMPLE-REMOVE") are skipped
 *      for expiry and linked_issue checks.
 *   3. Every non-example entry has a non-empty linked_issue field.
 *   4. Every entry in the top-level exceptions array has: type, file, line, reason.
 *
 * Exits 0 and prints "All security exceptions are valid." on success.
 * Exits 1 and prints per-entry error messages on any failure.
 *
 * See docs/security-exceptions-lifecycle.md for the full lifecycle process.
 */

const fs = require('fs');
const path = require('path');

const CONTAINER_REQUIRED_FIELDS = [
  'cve_id',
  'image',
  'owner',
  'expires',
  'justification',
  'risk_accepted_by',
];

const EXCEPTION_REQUIRED_FIELDS = ['type', 'file', 'line', 'reason'];

function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  // Accept YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value);
  return !isNaN(d.getTime());
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function validateContainerEntries(entries) {
  const errors = [];
  const today = todayUtc();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const label = entry.cve_id ? `entry[${i}] (${entry.cve_id})` : `entry[${i}]`;
    const isExample = entry.expires === 'EXAMPLE-REMOVE';

    // 1. Required fields (all entries, including example)
    for (const field of CONTAINER_REQUIRED_FIELDS) {
      if (entry[field] === undefined || entry[field] === null || entry[field] === '') {
        errors.push(
          `container_scan_exceptions.entries ${label}: missing or empty required field "${field}".`
        );
      }
    }

    if (!isExample) {
      // 2. expires must be a valid ISO date
      if (!isValidIsoDate(entry.expires)) {
        errors.push(
          `container_scan_exceptions.entries ${label}: "expires" is not a valid ISO date string (got "${entry.expires}"). Use YYYY-MM-DD format.`
        );
      } else if (entry.expires < today) {
        // 3. expires must not be in the past
        errors.push(
          `container_scan_exceptions.entries ${label}: exception expired on ${entry.expires} (today is ${today}). Renew or fix the CVE. See docs/security-exceptions-lifecycle.md.`
        );
      }

      // 4. linked_issue must be present and non-empty
      if (!entry.linked_issue || entry.linked_issue.trim() === '') {
        errors.push(
          `container_scan_exceptions.entries ${label}: missing or empty "linked_issue" field. Every non-example exception must reference a GitHub issue. See docs/security-exceptions-lifecycle.md.`
        );
      }
    }
  }

  return errors;
}

function validateSecretScannerExceptions(exceptions) {
  const errors = [];

  for (let i = 0; i < exceptions.length; i++) {
    const entry = exceptions[i];
    const label = entry.file ? `entry[${i}] (${entry.file}:${entry.line})` : `entry[${i}]`;

    for (const field of EXCEPTION_REQUIRED_FIELDS) {
      if (entry[field] === undefined || entry[field] === null || entry[field] === '') {
        errors.push(
          `exceptions ${label}: missing or empty required field "${field}".`
        );
      }
    }
  }

  return errors;
}

function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const filePath = path.join(repoRoot, 'security-exceptions.json');

  let parsed;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`Failed to read or parse security-exceptions.json: ${err.message}`);
    process.exit(1);
  }

  const errors = [];

  // Validate container_scan_exceptions.entries
  const containerEntries =
    parsed.container_scan_exceptions && parsed.container_scan_exceptions.entries;
  if (!Array.isArray(containerEntries)) {
    errors.push(
      'container_scan_exceptions.entries is missing or not an array.'
    );
  } else {
    errors.push(...validateContainerEntries(containerEntries));
  }

  // Validate top-level exceptions array
  const secretExceptions = parsed.exceptions;
  if (!Array.isArray(secretExceptions)) {
    errors.push('exceptions is missing or not an array.');
  } else {
    errors.push(...validateSecretScannerExceptions(secretExceptions));
  }

  if (errors.length > 0) {
    console.error(`\nsecurity-exceptions.json validation failed (${errors.length} error(s)):\n`);
    for (const err of errors) {
      console.error(`  ✗ ${err}`);
    }
    console.error('');
    process.exit(1);
  }

  console.log('All security exceptions are valid.');
  process.exit(0);
}

main();
