'use strict';

/**
 * Consumer conformance tests for the PaymentFlow contract event schema.
 * Issue #909 — Publish a stable contract event schema with consumer conformance tests
 *
 * Acceptance criteria verified:
 *   ✓ A machine-readable schema file is the single source of truth.
 *   ✓ Every fixture topic is present in the schema (build would fail otherwise).
 *   ✓ Consumer-side conformance tests decode sample events from fixtures.
 *   ✓ All required fields are present in each sample event.
 *
 * The companion build-time check (scripts/validate-event-schema.js) verifies
 * that emitted event topics are registered in the schema. These tests focus on
 * the consumer side: given a sample payload from fixtures, can a decoder
 * correctly extract and validate all required fields?
 */

const path = require('path');
const fs   = require('fs');

const SCHEMA_PATH  = path.resolve(__dirname, '../contracts/event-schema.json');
const FIXTURE_PATH = path.resolve(__dirname, './fixtures/contractEventSamples.json');

// ── Load schema and fixtures once ─────────────────────────────────────────────

const schema   = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Minimal consumer decoder: extracts required fields from a raw event payload
 * and validates their presence and types according to the schema definition.
 *
 * Returns { ok: true, decoded } on success or { ok: false, errors: string[] }.
 */
function decodeEvent(topic, rawPayload) {
  const def = schema.events[topic];
  if (!def) {
    return { ok: false, errors: [`Unknown event topic: "${topic}"`] };
  }

  const errors  = [];
  const decoded = {};

  for (const [fieldName, fieldDef] of Object.entries(def.fields)) {
    const value = rawPayload[fieldName];

    if (fieldDef.required && (value === undefined || value === null)) {
      errors.push(`Missing required field "${fieldName}"`);
      continue;
    }

    if (value !== undefined && value !== null) {
      // Type coercion check (string / boolean only — schema uses these two types).
      if (fieldDef.type === 'boolean' && typeof value !== 'boolean') {
        errors.push(`Field "${fieldName}" expected boolean, got ${typeof value}`);
        continue;
      }
      if (fieldDef.type === 'string' && typeof value !== 'string') {
        errors.push(`Field "${fieldName}" expected string, got ${typeof value}`);
        continue;
      }
      decoded[fieldName] = value;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, decoded };
}

// ── Schema integrity tests ─────────────────────────────────────────────────────

describe('contract event schema (contracts/event-schema.json)', () => {
  it('is valid JSON and exports an "events" map', () => {
    expect(schema).toBeDefined();
    expect(schema.events).toBeDefined();
    expect(typeof schema.events).toBe('object');
  });

  it('declares a schema version', () => {
    expect(typeof schema.version).toBe('string');
    expect(schema.version.length).toBeGreaterThan(0);
  });

  it('every event definition has a description, topic, and at least one required field', () => {
    for (const [topic, def] of Object.entries(schema.events)) {
      expect(def.description).toBeTruthy();
      expect(def.topic).toBe(topic);
      expect(def.fields).toBeDefined();

      const requiredFields = Object.values(def.fields).filter((f) => f.required === true);
      expect(requiredFields.length).toBeGreaterThan(0);
    }
  });
});

// ── Fixture integrity ──────────────────────────────────────────────────────────

describe('contractEventSamples.json fixture file', () => {
  it('contains a sample for every event defined in the schema', () => {
    const schemaTopics  = Object.keys(schema.events);
    const fixtureTopics = Object.keys(fixtures);

    for (const topic of schemaTopics) {
      expect(fixtureTopics).toContain(topic);
    }
  });

  it('has no fixture topics that are absent from the schema', () => {
    for (const topic of Object.keys(fixtures)) {
      expect(schema.events[topic]).toBeDefined();
    }
  });
});

// ── Consumer conformance: decode each sample from fixtures ─────────────────────

describe('consumer conformance: decode sample events from fixtures', () => {
  for (const [topic, sample] of Object.entries(fixtures)) {
    describe(`event: ${topic}`, () => {
      it('decodes successfully with no missing required fields', () => {
        const result = decodeEvent(topic, sample);
        if (!result.ok) {
          // Surface specific errors to make failures actionable.
          throw new Error(
            `Decoding "${topic}" failed:\n  ${result.errors.join('\n  ')}`,
          );
        }
        expect(result.ok).toBe(true);
        expect(result.decoded).toBeDefined();
      });

      it('contains all required fields from the schema', () => {
        const def = schema.events[topic];
        for (const [fieldName, fieldDef] of Object.entries(def.fields)) {
          if (fieldDef.required) {
            expect(sample).toHaveProperty(fieldName);
          }
        }
      });

      it('rejects a payload with a required field removed', () => {
        const def = schema.events[topic];
        const requiredField = Object.entries(def.fields).find(([, f]) => f.required)?.[0];

        if (!requiredField) return; // no required fields — skip

        const stripped = { ...sample };
        delete stripped[requiredField];

        const result = decodeEvent(topic, stripped);
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes(requiredField))).toBe(true);
      });

      it('gracefully ignores unknown extra fields (forward-compatible)', () => {
        const withExtra = { ...sample, _unknownFutureField: 'some-value' };
        const result = decodeEvent(topic, withExtra);
        expect(result.ok).toBe(true);
      });
    });
  }
});

// ── Schema-change guard ────────────────────────────────────────────────────────

describe('schema change guard', () => {
  it('the known stable event topics have not been silently removed', () => {
    const stable = [
      'payment.saved',
      'payment.verified',
      'payment.disputed',
      'payment.refunded',
      'contract.paused',
      'contract.unpaused',
      'contract.upgraded',
    ];
    for (const topic of stable) {
      expect(schema.events[topic]).toBeDefined();
    }
  });
});
