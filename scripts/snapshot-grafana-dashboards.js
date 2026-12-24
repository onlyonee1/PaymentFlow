#!/usr/bin/env node
/**
 * Snapshot Grafana dashboard JSON files using SHA-256 hashes.
 *
 * Usage:
 *   node scripts/snapshot-grafana-dashboards.js          # write snapshot
 *   node scripts/snapshot-grafana-dashboards.js --check  # compare against existing snapshot
 *
 * The snapshot file is written to monitoring/grafana/.dashboard-snapshots.json.
 * It maps { "filename": "sha256hex" }.
 *
 * Exits with code 1 if drift is detected (--check mode) or on I/O errors.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DASHBOARDS_DIR = path.resolve(__dirname, '../monitoring/grafana/dashboards');
const SNAPSHOT_FILE = path.resolve(__dirname, '../monitoring/grafana/.dashboard-snapshots.json');

const CHECK_MODE = process.argv.includes('--check');

function hashFile(filePath) {
  const contents = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(contents).digest('hex');
}

function buildSnapshot() {
  const files = fs.readdirSync(DASHBOARDS_DIR).filter((f) => f.endsWith('.json')).sort();
  const snapshot = {};
  for (const file of files) {
    snapshot[file] = hashFile(path.join(DASHBOARDS_DIR, file));
  }
  return snapshot;
}

function main() {
  let current;
  try {
    current = buildSnapshot();
  } catch (err) {
    console.error(`Error reading dashboards: ${err.message}`);
    process.exit(1);
  }

  if (!CHECK_MODE) {
    // Write mode: save snapshot
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(current, null, 2) + '\n', 'utf8');
    console.log('Snapshot written');
    return;
  }

  // Check mode: compare against committed snapshot
  let committed;
  try {
    committed = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
  } catch (err) {
    console.error(`Could not read snapshot file ${SNAPSHOT_FILE}: ${err.message}`);
    console.error('Run without --check to generate the snapshot first.');
    process.exit(1);
  }

  const drifted = [];

  // Files present in snapshot but changed or removed
  for (const [file, hash] of Object.entries(committed)) {
    if (!(file in current)) {
      drifted.push(`${file} (deleted from disk)`);
    } else if (current[file] !== hash) {
      drifted.push(`${file} (content changed)`);
    }
  }

  // Files present on disk but not in snapshot
  for (const file of Object.keys(current)) {
    if (!(file in committed)) {
      drifted.push(`${file} (new file, not in snapshot)`);
    }
  }

  if (drifted.length === 0) {
    console.log('No drift detected');
  } else {
    console.error('Drift detected in:', drifted);
    process.exit(1);
  }
}

main();
