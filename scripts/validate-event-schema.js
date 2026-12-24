#!/usr/bin/env node
'use strict';

/**
 * validate-event-schema.js — Build-time contract event schema validator
 * Issue #909
 *
 * Verifies:
 *   1. contracts/event-schema.json is valid JSON and has an "events" map.
 *   2. Every topic in tests/fixtures/contractEventSamples.json is present
 *      in the schema (guards against fixture/schema drift).
 *   3. Every event in the schema has at least one required field declared.
 *
 * Exit 0 on success, exit 1 on any failure. Intended to run as part of CI
 * (e.g. add to package.json "scripts": { "validate:events": "node scripts/validate-event-schema.js" }).
 */

const fs   = require('fs');
const path = require('path');

const ROOT        = path.resolve(__dirname, '..');
const SCHEMA_PATH = path.join(ROOT, 'contracts', 'event-schema.json');
const FIXTURE_PATH = path.join(ROOT, 'tests', 'fixtures', 'contractEventSamples.json');

let exitCode = 0;

function fail(msg) {
  console.error(`[FAIL] ${msg}`);
  exitCode = 1;
}

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

// ── 1. Load and parse schema ──────────────────────────────────────────────────

let schema;
try {
  const raw = fs.readFileSync(SCHEMA_PATH, 'utf8');
  schema = JSON.parse(raw);
  pass(`contracts/event-schema.json is valid JSON`);
} catch (err) {
  fail(`contracts/event-schema.json could not be parsed: ${err.message}`);
  process.exit(1);
}

if (!schema.events || typeof schema.events !== 'object') {
  fail('contracts/event-schema.json is missing the top-level "events" object');
  process.exit(1);
}

const schemaTopics = Object.keys(schema.events);
pass(`Schema defines ${schemaTopics.length} event(s): ${schemaTopics.join(', ')}`);

// ── 2. Every schema event has at least one required field ─────────────────────

for (const [topic, def] of Object.entries(schema.events)) {
  if (!def.fields || typeof def.fields !== 'object') {
    fail(`Event "${topic}" has no "fields" definition`);
    continue;
  }

  const requiredFields = Object.entries(def.fields).filter(([, f]) => f.required === true);
  if (requiredFields.length === 0) {
    fail(`Event "${topic}" has no required fields — at least one is expected`);
  } else {
    pass(`Event "${topic}" has ${requiredFields.length} required field(s)`);
  }

  if (!def.description) {
    fail(`Event "${topic}" is missing a "description"`);
  }
}

// ── 3. Every fixture topic is in the schema ───────────────────────────────────

let fixtures;
try {
  const raw = fs.readFileSync(FIXTURE_PATH, 'utf8');
  fixtures = JSON.parse(raw);
  pass(`tests/fixtures/contractEventSamples.json is valid JSON`);
} catch (err) {
  fail(`tests/fixtures/contractEventSamples.json could not be parsed: ${err.message}`);
  process.exit(exitCode);
}

for (const [fixtureTopic, sample] of Object.entries(fixtures)) {
  if (!schema.events[fixtureTopic]) {
    fail(`Fixture topic "${fixtureTopic}" is not present in contracts/event-schema.json`);
  } else {
    pass(`Fixture topic "${fixtureTopic}" is present in schema`);
  }

  // Also validate that required fields in the schema are present in the fixture.
  const def = schema.events[fixtureTopic];
  if (def && def.fields) {
    for (const [fieldName, fieldDef] of Object.entries(def.fields)) {
      if (fieldDef.required && !(fieldName in sample)) {
        fail(`Fixture "${fixtureTopic}" is missing required field "${fieldName}"`);
      }
    }
  }
}

// ── 4. Every schema topic has a fixture sample ────────────────────────────────

for (const topic of schemaTopics) {
  if (!fixtures[topic]) {
    fail(`Schema event "${topic}" has no fixture sample in contractEventSamples.json`);
  }
}

// ── Result ────────────────────────────────────────────────────────────────────

if (exitCode === 0) {
  console.log('\n✓ Event schema validation passed.');
} else {
  console.error('\n✗ Event schema validation FAILED — see errors above.');
}

process.exit(exitCode);
