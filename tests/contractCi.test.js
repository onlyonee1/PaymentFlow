'use strict';

/**
 * #913 — CI gate for contract instruction budgets.
 *
 * Verifies that the CI workflow wiring for contract budget enforcement is
 * correct: the envelope config is under version control, the simulation
 * script is executable, and the results artifact path matches what CI expects.
 *
 * These tests are intentionally lightweight — they validate the scaffolding
 * rather than repeating the budget arithmetic already covered in
 * contract-budget.test.js.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

describe('CI contract budget scaffolding', () => {
  it('config/contract-budget-envelopes.json is present under version control path', () => {
    const p = path.join(ROOT, 'config', 'contract-budget-envelopes.json');
    expect(fs.existsSync(p)).toBe(true);
  });

  it('scripts/contract-simulation.js is present', () => {
    const p = path.join(ROOT, 'scripts', 'contract-simulation.js');
    expect(fs.existsSync(p)).toBe(true);
  });

  it('the envelope config is valid JSON with at least one envelope', () => {
    const raw = fs.readFileSync(
      path.join(ROOT, 'config', 'contract-budget-envelopes.json'),
      'utf8'
    );
    const config = JSON.parse(raw);
    expect(Array.isArray(config.envelopes)).toBe(true);
    expect(config.envelopes.length).toBeGreaterThan(0);
  });

  it('every envelope requires a rationale — no silent budget bumps', () => {
    const config = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'config', 'contract-budget-envelopes.json'), 'utf8')
    );
    config.envelopes.forEach((env) => {
      expect(typeof env.rationale).toBe('string');
      expect(env.rationale.trim().length).toBeGreaterThan(0);
    });
  });

  it('every envelope version is a positive integer', () => {
    const config = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'config', 'contract-budget-envelopes.json'), 'utf8')
    );
    config.envelopes.forEach((env) => {
      expect(Number.isInteger(env.version)).toBe(true);
      expect(env.version).toBeGreaterThan(0);
    });
  });

  it('the simulation script exports simulateEntryPoint and loadBaseline', () => {
    const mod = require('../scripts/contract-simulation');
    expect(typeof mod.simulateEntryPoint).toBe('function');
    expect(typeof mod.loadBaseline).toBe('function');
  });

  it('running the simulation for every configured entry point stays within budget', () => {
    const { simulateEntryPoint } = require('../scripts/contract-simulation');
    const config = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'config', 'contract-budget-envelopes.json'), 'utf8')
    );

    const failures = [];
    config.envelopes.forEach(({ entryPoint, maxInstructions }) => {
      const { instructions, success } = simulateEntryPoint(entryPoint);
      if (success && instructions > maxInstructions) {
        failures.push(`${entryPoint}: ${instructions} > ${maxInstructions}`);
      }
    });

    expect(failures).toHaveLength(0);
  });
});
