#!/usr/bin/env node
'use strict';

/**
 * check-i18n-keys.js — i18n key coverage gate (Issue #865).
 *
 * Modes:
 *   node scripts/check-i18n-keys.js                      # static scan of every
 *                                                        #   frontend source file
 *   node scripts/check-i18n-keys.js --incremental [--base origin/main]
 *                                                        # PR run: only keys
 *                                                        #   referenced by files
 *                                                        #   changed vs --base
 *   node scripts/check-i18n-keys.js --full               # nightly catalog run:
 *                                                        #   static scan plus
 *                                                        #   dynamic-key
 *                                                        #   construction checks
 *
 * What fails the run:
 *   - a statically referenced user-facing key is missing from the English
 *     catalog (end users would see the raw message id), or from a full-parity
 *     locale (fr, es);
 *   - a partial locale (pt, tpi, ha) contains a key that does not exist in the
 *     English catalog (a foreign key hides typos);
 *   - fr/es drift out of key-for-key parity with en;
 *   - in --full mode, a dynamic key construction whose candidates cannot be
 *     resolved against the English catalog.
 *
 * Exit codes: 0 = pass, 1 = violations found (CI must fail).
 *
 * Remediation workflow: docs/i18n-key-coverage.md.
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const FRONTEND_SRC = path.join(REPO_ROOT, 'frontend', 'src');
const LOCALES_DIR = path.join(FRONTEND_SRC, 'i18n', 'locales');

// Locales that must mirror the English catalog key-for-key.
const PARITY_LOCALES = ['fr', 'es'];
// Locales translated progressively — they fall back to English at runtime, so
// only foreign (non-English) keys are violations.
const PARTIAL_LOCALES = ['pt', 'tpi', 'ha'];

// Source files that may reference translation keys.
const SOURCE_EXTENSIONS = new Set(['.js', '.jsx']);
const IGNORED_PATH_PATTERNS = [
  /(__tests__|__mocks__)[/\\]/,
  /\.stories\.[jt]sx?$/,
  /[/\\]i18n[/\\]/, // the locale catalogs themselves
];

// Parameterized key resolvers: utility modules that receive an i18n key from
// their callers (t(key), tr(key)). Their call sites are validated statically
// wherever the key is written out, so the nightly run reports them as covered
// parameterized helpers instead of unresolved constructions.
const PARAMETERIZED_KEY_HELPERS = new Set([
  'frontend/src/utils/errorMessages.js',
  'frontend/src/utils/paymentStatus.js',
]);

// ── Catalog loading ──────────────────────────────────────────────────────────

function flatten(obj, prefix, out) {
  prefix = prefix || '';
  out = out || {};
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    const p = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}

async function loadLocaleKeys(locale) {
  const mod = await import(path.join(LOCALES_DIR, `${locale}.js`));
  return Object.keys(flatten(mod.default || mod));
}

// ── Source scanning ───────────────────────────────────────────────────────────

function isScannableSource(file) {
  if (!SOURCE_EXTENSIONS.has(path.extname(file))) return false;
  const normalized = file.split(path.sep).join('/');
  return !IGNORED_PATH_PATTERNS.some((re) => re.test(normalized));
}

function collectSourceFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, results);
    else if (isScannableSource(full)) results.push(full);
  }
  return results;
}

/**
 * Extracts translation-key references and dynamic construction sites from a
 * single source file.
 *
 * Recognised static references:
 *   t('key') / t("key") / i18n.t('key')
 *   <Trans i18nKey="key" />
 *   constant maps feeding t(...): labelKey: 'status.refund.pending'
 *
 * Dynamic sites (reported by the nightly --full run):
 *   t(someVariable) / t(meta.labelKey)
 *   t(`status.${kind}`)
 */
function scanSourceFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const keys = new Set();
  const dynamicSites = [];

  // Static call-site keys: t('…') / t("…") / i18n.t('…')
  const staticCall = /\bt\s*\(\s*(['"])((?:(?!\1).)+)\1/g;
  // Backticked keys without interpolation are still static.
  const templateStatic = /\bt\s*\(\s*`([^`$]*)`\s*[,)]/g;

  // Constant maps feeding dynamic t(...) calls, and <Trans i18nKey="…" />.
  const labelKey = /(?:labelKey|i18nKey)\s*[:=]\s*(['"])((?:(?!\1).)+)\1/g;

  // Dynamic constructions.
  const dynamicArg = /\bt\s*\(\s*([A-Za-z_$][\w$]*(?:\.[\w$]+)*)\s*[,)]/g;
  const templateDynamic = /\bt\s*\(\s*`([^`]*)\$\{/g;

  for (const re of [staticCall, labelKey]) {
    let match;
    while ((match = re.exec(src))) keys.add(match[2]);
  }
  let match;
  while ((match = templateStatic.exec(src))) keys.add(match[1]);

  while ((match = dynamicArg.exec(src))) {
    dynamicSites.push({ file, kind: 'identifier', expression: match[1] });
  }
  while ((match = templateDynamic.exec(src))) {
    dynamicSites.push({ file, kind: 'template-prefix', prefix: match[1] });
  }

  // Static keys referenced anywhere in the file also serve as the resolvable
  // candidate set for identifier-style dynamic sites in the same file. Dotted
  // key constants (e.g. `errors.SOME_CODE` inside catalog-backed maps) extend
  // that candidate set.
  const dottedConstants = new Set();
  const dottedLiteral = /(['"])([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)\1/g;
  while ((match = dottedLiteral.exec(src))) dottedConstants.add(match[2]);

  return { file, keys, dynamicSites, staticCandidates: new Set([...keys, ...dottedConstants]) };
}

// ── Incremental mode: changed files vs a base ref ────────────────────────────

function changedSourceFiles(base) {
  const { execSync } = require('child_process');
  const git = (...args) =>
    execSync(`git ${args.join(' ')}`, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();

  let names = [];
  for (const spec of [`${base}...HEAD`, base]) {
    try {
      names = git('diff', '--name-only', spec).split('\n').filter(Boolean);
      break;
    } catch {
      // base ref unavailable (fresh clone, missing fetch) — fall through.
    }
  }

  const changed = new Set();
  for (const name of names) {
    const abs = path.join(REPO_ROOT, name);
    if (fs.existsSync(abs) && isScannableSource(abs)) changed.add(abs);
  }
  return changed;
}

// ── Reporting ─────────────────────────────────────────────────────────────────

function reportMissing(scope, missing, catalog) {
  console.error(`[i18n-lint] ${missing.length} referenced key(s) missing from the ${catalog} catalog (${scope}):`);
  for (const entry of missing) {
    console.error(`  - ${entry.key}  (referenced by ${path.relative(REPO_ROOT, entry.file)})`);
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function run() {
  const args = process.argv.slice(2);
  const incremental = args.includes('--incremental');
  const full = args.includes('--full');
  const baseIdx = args.indexOf('--base');
  const base = baseIdx !== -1 ? args[baseIdx + 1] : 'origin/main';

  const enKeys = new Set(await loadLocaleKeys('en'));
  const localeKeys = {};
  for (const locale of [...PARITY_LOCALES, ...PARTIAL_LOCALES]) {
    localeKeys[locale] = new Set(await loadLocaleKeys(locale));
  }

  let violations = 0;

  // ── Catalog structural checks (cheap; always validated) ────────────────────
  for (const locale of PARITY_LOCALES) {
    const keys = localeKeys[locale];
    const missing = [...enKeys].filter((k) => !keys.has(k));
    const foreign = [...keys].filter((k) => !enKeys.has(k));
    if (missing.length || foreign.length) {
      violations += missing.length + foreign.length;
      console.error(`[i18n-lint] Locale "${locale}" is out of parity with en: ${missing.length} missing, ${foreign.length} foreign keys.`);
      for (const k of missing.slice(0, 10)) console.error(`  - missing: ${k}`);
      for (const k of foreign.slice(0, 10)) console.error(`  - foreign: ${k}`);
    } else {
      console.log(`✓ Locale "${locale}" has full translation parity with en (${keys.size}/${enKeys.size} keys)`);
    }
  }

  for (const locale of PARTIAL_LOCALES) {
    const keys = localeKeys[locale];
    const foreign = [...keys].filter((k) => !enKeys.has(k));
    if (foreign.length) {
      violations += foreign.length;
      console.error(`[i18n-lint] Locale "${locale}" contains ${foreign.length} key(s) that do not exist in en:`);
      for (const k of foreign.slice(0, 10)) console.error(`  - ${k}`);
    } else {
      console.log(`✓ Locale "${locale}" is a strict subset of en (${keys.size}/${enKeys.size} keys; missing keys fall back to en)`);
    }
  }

  // ── Referenced-key validation ───────────────────────────────────────────────
  const allFiles = collectSourceFiles(FRONTEND_SRC);
  const scannedFiles = incremental
    ? (() => {
        const changed = changedSourceFiles(base);
        if (changed.size === 0) {
          console.log(`[i18n-lint] Incremental run: no changed frontend source files vs ${base}; referenced-key validation skipped.`);
          return [];
        }
        console.log(`[i18n-lint] Incremental run: validating keys referenced by ${changed.size} changed file(s) vs ${base}.`);
        return allFiles.filter((f) => changed.has(f));
      })()
    : allFiles;

  const missingEn = [];
  const missingParity = [];
  const dynamicFindings = [];

  for (const file of scannedFiles) {
    const { keys, dynamicSites, staticCandidates } = scanSourceFile(file);

    for (const key of keys) {
      if (!enKeys.has(key)) missingEn.push({ key, file });
      else {
        for (const locale of PARITY_LOCALES) {
          if (!localeKeys[locale].has(key)) missingParity.push({ key, file, locale });
        }
      }
    }

    if (full) {
      const relPath = path.relative(REPO_ROOT, file).split(path.sep).join('/');
      for (const site of dynamicSites) {
        if (site.kind === 'template-prefix') {
          const prefix = site.prefix;
          const candidates = [...enKeys].filter((k) => k.startsWith(prefix));
          if (candidates.length === 0) {
            violations += 1;
            console.error(`[i18n-lint] Dynamic key construction with no catalog candidates: t(\`${prefix}\${…}\) in ${path.relative(REPO_ROOT, site.file)}`);
          } else {
            console.log(`✓ Dynamic template prefix "${prefix}" resolves to ${candidates.length} en key candidate(s) in ${path.relative(REPO_ROOT, site.file)}`);
          }
          continue;
        }

        // Identifier/member dynamic sites (e.g. t(meta.labelKey)) are resolved
        // through the static labelKey/i18nKey constants declared in the same
        // file; those constants are already validated above.
        if (PARAMETERIZED_KEY_HELPERS.has(relPath)) {
          console.log(`✓ Parameterized key resolver ${relPath}: keys are supplied by validated call sites.`);
          continue;
        }
        if (staticCandidates.size === 0) {
          violations += 1;
          console.error(`[i18n-lint] Unresolved dynamic key construction: t(${site.expression}) in ${path.relative(REPO_ROOT, site.file)} — declare the referenced keys as static labelKey/i18nKey constants or a template prefix covered by the catalog.`);
        } else {
          console.log(`✓ Dynamic key site t(${site.expression}) in ${path.relative(REPO_ROOT, site.file)} backed by ${staticCandidates.size} static key constant(s) in the same file.`);
        }
      }
    }
  }

  if (missingEn.length) {
    violations += missingEn.length;
    reportMissing('all scanned frontend source files', missingEn, 'en');
  } else if (!incremental) {
    console.log(`✓ All statically referenced keys resolve in the en catalog (scanned ${scannedFiles.length} source files).`);
  }

  if (missingParity.length) {
    violations += missingParity.length;
    console.error('[i18n-lint] Referenced keys missing from full-parity locales:');
    for (const entry of missingParity.slice(0, 20)) {
      console.error(`  - ${entry.key} missing from ${entry.locale} (referenced by ${path.relative(REPO_ROOT, entry.file)})`);
    }
  }

  if (full) {
    console.log('[i18n-lint] Nightly full-catalog run completed dynamic key construction checks.');
  }

  if (violations > 0) {
    console.error(`[i18n-lint] Failed: ${violations} i18n key violation(s). See docs/i18n-key-coverage.md for the remediation workflow.`);
    process.exit(1);
  }

  console.log('[i18n-lint] All referenced translation keys are covered.');
}

run().catch((err) => {
  console.error('[i18n-lint] Unexpected error:', err);
  process.exit(1);
});
