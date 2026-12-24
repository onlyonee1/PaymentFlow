#!/usr/bin/env node
/**
 * Lint Grafana dashboard JSON files.
 *
 * Validates that every file in monitoring/grafana/dashboards/:
 *   - Is valid JSON
 *   - Has a string `title` field
 *   - Has a `panels` array (may be empty)
 *   - Has a numeric `schemaVersion` field
 *   - Every panel with a `datasource` field references a provisioned datasource
 *
 * Exits with code 1 if any file fails.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const DASHBOARDS_DIR = path.resolve(__dirname, '../monitoring/grafana/dashboards');

// Datasource names and types from monitoring/grafana/provisioning/datasources/
// Allowed string names (legacy format) and object type/name values.
const ALLOWED_DATASOURCE_NAMES = new Set([
  'Prometheus',
  'Loki',
  'Tempo',
  'Payment Rollups',
]);

const ALLOWED_DATASOURCE_TYPES = new Set([
  'prometheus',
  'loki',
  'tempo',
  'yesoreyeram-infinity-datasource',
]);

function validateDashboard(filePath) {
  const filename = path.basename(filePath);
  let raw;
  let dashboard;

  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    return `could not read file: ${err.message}`;
  }

  try {
    dashboard = JSON.parse(raw);
  } catch (err) {
    return `invalid JSON: ${err.message}`;
  }

  if (typeof dashboard.title !== 'string' || dashboard.title.trim() === '') {
    return 'missing or empty "title" field (must be a non-empty string)';
  }

  if (!Array.isArray(dashboard.panels)) {
    return 'missing "panels" field (must be an array)';
  }

  if (typeof dashboard.schemaVersion !== 'number') {
    return 'missing or non-numeric "schemaVersion" field';
  }

  // Validate datasource references in panels
  for (let i = 0; i < dashboard.panels.length; i++) {
    const panel = dashboard.panels[i];
    const ds = panel.datasource;
    if (ds === undefined || ds === null) {
      continue;
    }

    if (typeof ds === 'string') {
      if (!ALLOWED_DATASOURCE_NAMES.has(ds)) {
        return (
          `panel[${i}] (id=${panel.id ?? 'unknown'}) datasource "${ds}" is not a provisioned datasource. ` +
          `Allowed: ${[...ALLOWED_DATASOURCE_NAMES].join(', ')}`
        );
      }
    } else if (typeof ds === 'object') {
      const dsType = ds.type;
      const dsName = ds.name;
      // Accept if the type is a known provisioned type, or if the name matches
      const typeOk = dsType !== undefined && ALLOWED_DATASOURCE_TYPES.has(dsType);
      const nameOk = dsName !== undefined && ALLOWED_DATASOURCE_NAMES.has(dsName);
      if (!typeOk && !nameOk) {
        const repr = JSON.stringify(ds);
        return (
          `panel[${i}] (id=${panel.id ?? 'unknown'}) datasource ${repr} is not a provisioned datasource. ` +
          `Allowed types: ${[...ALLOWED_DATASOURCE_TYPES].join(', ')}; ` +
          `Allowed names: ${[...ALLOWED_DATASOURCE_NAMES].join(', ')}`
        );
      }
    }
  }

  return null; // no error
}

function main() {
  let files;
  try {
    files = fs.readdirSync(DASHBOARDS_DIR).filter((f) => f.endsWith('.json'));
  } catch (err) {
    console.error(`Error reading dashboards directory: ${err.message}`);
    process.exit(1);
  }

  if (files.length === 0) {
    console.log('No dashboard JSON files found.');
    process.exit(0);
  }

  let passed = 0;
  let failed = 0;

  for (const file of files.sort()) {
    const filePath = path.join(DASHBOARDS_DIR, file);
    const error = validateDashboard(filePath);
    if (error) {
      console.log(`✗ ${file}: ${error}`);
      failed++;
    } else {
      console.log(`✓ ${file}`);
      passed++;
    }
  }

  console.log(`\nDashboard lint: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exit(1);
  }
}

main();
