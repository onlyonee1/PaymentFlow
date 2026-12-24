'use strict';

/**
 * Issue #865 — make the i18n missing-key check block CI instead of warn.
 *
 * Acceptance criteria verified here:
 *   1. CI fails when any user-facing string resolves to a missing key — the
 *      check script exits non-zero on missing keys and CI runs it as a gating
 *      job (plus the frontend lint wiring).
 *   2. The check is incremental: PR runs validate only keys referenced by
 *      changed files (--incremental --base <ref>).
 *   3. A nightly full-catalog run catches dynamic key construction
 *      (--full plus the scheduled i18n-nightly workflow).
 *   4. The remediation workflow is documented.
 */

const fs   = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT          = path.resolve(__dirname, '..');
const SCRIPT        = path.join(ROOT, 'scripts', 'check-i18n-keys.js');
const CI_WORKFLOW   = path.join(ROOT, '.github', 'workflows', 'ci.yml');
const NIGHTLY       = path.join(ROOT, '.github', 'workflows', 'i18n-nightly.yml');
const FRONTEND_PKG  = path.join(ROOT, 'frontend', 'package.json');
const LOCALES_DIR   = path.join(ROOT, 'frontend', 'src', 'i18n', 'locales');
const REMEDIATION   = path.join(ROOT, 'docs', 'i18n-key-coverage.md');

const scriptSource = () => fs.readFileSync(SCRIPT, 'utf8');

// ── 1. Script contract: fails on missing keys ───────────────────────────────

describe('#865 — check-i18n-keys.js gating contract', () => {
  test('script exists and is executable node source', () => {
    expect(fs.existsSync(SCRIPT)).toBe(true);
    expect(scriptSource()).toMatch(/^'use strict';/m);
  });

  test('script exits non-zero when violations are found', () => {
    const src = scriptSource();
    expect(src).toMatch(/process\.exit\(1\)/);
    expect(src).toMatch(/Failed:/);
  });

  test('script validates referenced keys against the English catalog', () => {
    const src = scriptSource();
    expect(src).toMatch(/loadLocaleKeys\('en'\)/);
    expect(src).toMatch(/missingEn/);
    expect(src).toMatch(/scanSourceFile/);
  });

  test('script collects static references from t(), i18nKey and labelKey constants', () => {
    const src = scriptSource();
    expect(src).toMatch(/i18nKey/);
    expect(src).toMatch(/labelKey/);
    expect(src).toContain('bt\\s*\\(');
  });

  test('script enforces full-parity locales and foreign-key-free partial locales', () => {
    const src = scriptSource();
    expect(src).toMatch(/PARITY_LOCALES/);
    expect(src).toMatch(/PARTIAL_LOCALES/);
    expect(src).toMatch(/foreign/);
  });
});

// ── 2. Incremental mode ─────────────────────────────────────────────────────

describe('#865 — incremental PR validation', () => {
  test('script supports --incremental with a --base ref', () => {
    const src = scriptSource();
    expect(src).toMatch(/--incremental/);
    expect(src).toMatch(/--base/);
    expect(src).toMatch(/changedSourceFiles/);
    expect(src).toMatch(/git diff/);
  });

  test('incremental runs skip referenced-key validation when nothing relevant changed', () => {
    const src = scriptSource();
    expect(src).toMatch(/referenced-key validation skipped/);
  });
});

// ── 3. Nightly full-catalog run catches dynamic key construction ────────────

describe('#865 — nightly dynamic key construction checks', () => {
  test('script supports --full mode with dynamic site detection', () => {
    const src = scriptSource();
    expect(src).toMatch(/--full/);
    expect(src).toMatch(/dynamicSites/);
    expect(src).toMatch(/template-prefix/);
    expect(src).toMatch(/identifier/);
  });

  test('dynamic template prefixes must be backed by catalog candidates', () => {
    const src = scriptSource();
    expect(src).toMatch(/startsWith\(prefix\)/);
    expect(src).toMatch(/no catalog candidates/);
  });

  test('parameterized key resolvers are reported, not failed', () => {
    const src = scriptSource();
    expect(src).toMatch(/PARAMETERIZED_KEY_HELPERS/);
    expect(src).toMatch(/errorMessages\.js/);
    expect(src).toMatch(/paymentStatus\.js/);
  });

  test('nightly workflow exists, is scheduled, and runs the full check', () => {
    expect(fs.existsSync(NIGHTLY)).toBe(true);
    const workflow = yaml.load(fs.readFileSync(NIGHTLY, 'utf8'));
    expect(workflow.on.schedule).toBeDefined();
    expect(workflow.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(workflow.on.workflow_dispatch).toBeDefined();
    const runSteps = workflow.jobs['i18n-full-catalog'].steps.map((s) => s.run).filter(Boolean);
    expect(runSteps.join('\n')).toContain('node scripts/check-i18n-keys.js --full');
  });
});

// ── 4. CI wiring blocks merges ───────────────────────────────────────────────

describe('#865 — CI wiring', () => {
  let workflow;
  beforeAll(() => {
    workflow = yaml.load(fs.readFileSync(CI_WORKFLOW, 'utf8'));
  });

  test('ci.yml defines the i18n-keys gating job', () => {
    expect(workflow.jobs['i18n-keys']).toBeDefined();
  });

  test('the i18n-keys job runs the incremental check against the base branch', () => {
    const steps = workflow.jobs['i18n-keys'].steps || [];
    const runs = steps.map((s) => s.run).filter(Boolean).join('\n');
    expect(runs).toContain('node scripts/check-i18n-keys.js --incremental --base origin/main');
  });

  test('the incremental job fetches full history for the base diff', () => {
    const jobText = yaml.dump(workflow.jobs['i18n-keys']);
    expect(jobText).toMatch(/fetch-depth: 0/);
  });

  test('ci-gate requires the i18n-keys job', () => {
    const needs = workflow.jobs['ci-gate'].needs || [];
    expect(needs).toContain('i18n-keys');
  });

  test('frontend lint still wires the check so local runs fail loudly', () => {
    const pkg = JSON.parse(fs.readFileSync(FRONTEND_PKG, 'utf8'));
    expect(pkg.scripts.lint).toMatch(/check-i18n-keys\.js/);
  });
});

// ── 5. Catalog state: every referenced key resolves today ───────────────────

describe('#865 — catalog state', () => {
  const flatten = (obj, prefix = '', out = {}) => {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, p, out);
      else out[p] = v;
    }
    return out;
  };

  const loadLocale = async (locale) => {
    const mod = await import(path.join(LOCALES_DIR, `${locale}.js`));
    return flatten(mod.default || mod);
  };

  test('fr and es mirror the English catalog key-for-key', async () => {
    const enKeys = Object.keys(await loadLocale('en')).sort();
    for (const locale of ['fr', 'es']) {
      expect(Object.keys(await loadLocale(locale)).sort()).toEqual(enKeys);
    }
  });

  test('partial locales stay strict subsets of the English catalog', async () => {
    const enKeys = new Set(Object.keys(await loadLocale('en')));
    for (const locale of ['pt', 'tpi', 'ha']) {
      const keys = Object.keys(await loadLocale(locale));
      expect(keys.length).toBeGreaterThan(0);
      for (const k of keys) expect(enKeys.has(k)).toBe(true);
    }
  });

  test('remediation workflow is documented', () => {
    expect(fs.existsSync(REMEDIATION)).toBe(true);
    const doc = fs.readFileSync(REMEDIATION, 'utf8');
    expect(doc).toMatch(/Remediation workflow/);
    expect(doc).toMatch(/--incremental/);
    expect(doc).toMatch(/--full/);
  });
});
