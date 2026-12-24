#!/usr/bin/env node
'use strict';

/**
 * scripts/validate-env-docs.js
 *
 * CI validator for Issue #948 — ensures docs/environment-variables.md covers
 * every active environment variable defined in the repository's example files,
 * assigns a valid classification (`secret`, `config`, or `feature flag`), and
 * links every `secret`-classified variable to an existing section in
 * docs/secret-rotation-schedule.md.
 *
 * Run manually:  node scripts/validate-env-docs.js
 * Run in CI:     .github/workflows/ci.yml (`env-docs` job)
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');

const EXAMPLE_FILES = [
  '.env.example',
  'backend/.env.example',
  'frontend/.env.local.example',
];

const ENV_DOC_PATH = path.join(REPO_ROOT, 'docs/environment-variables.md');
const ROTATION_SCHEDULE_PATH = path.join(REPO_ROOT, 'docs/secret-rotation-schedule.md');

const VALID_CLASSIFICATIONS = new Set(['secret', 'config', 'feature flag']);

/**
 * Convert a Markdown heading into a GitHub-compatible anchor slug.
 *
 * @param {string} heading
 * @returns {string}
 */
function slugifyHeading(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/ /g, '-');
}

/**
 * Extract all active variable names from the example files.
 *
 * @returns {Map<string, string[]>} Map of variable name -> source example files
 */
function collectExampleVariables() {
  const vars = new Map();
  for (const relPath of EXAMPLE_FILES) {
    const absPath = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(absPath)) continue;
    const lines = fs.readFileSync(absPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^([A-Z][A-Z0-9_]*)\s*=/);
      if (!match) continue;
      const key = match[1];
      const sources = vars.get(key) || [];
      if (!sources.includes(relPath)) sources.push(relPath);
      vars.set(key, sources);
    }
  }
  return vars;
}

/**
 * Extract valid heading anchors from docs/secret-rotation-schedule.md.
 *
 * @returns {Set<string>}
 */
function collectRotationAnchors() {
  const anchors = new Set();
  if (!fs.existsSync(ROTATION_SCHEDULE_PATH)) return anchors;
  const content = fs.readFileSync(ROTATION_SCHEDULE_PATH, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^#{1,6}\s+(.+)$/);
    if (match) {
      anchors.add(slugifyHeading(match[1]));
    }
  }
  return anchors;
}

/**
 * Parse documented variable table rows from docs/environment-variables.md.
 *
 * Expected table format:
 *   | `VAR_NAME` | `secret` | Service | Purpose | Default | `SENSITIVITY` | Owner | Rotation Schedule |
 *
 * @param {string} content
 * @returns {Array<{ key: string, classification: string, cells: string[], line: number }>}
 */
function parseDocumentedVariables(content) {
  const rows = [];
  const lines = content.split(/\r?\n/);
  let inVariableTable = false;

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (/^\|\s*Variable\s*\|\s*Classification\s*\|/i.test(trimmed)) {
      inVariableTable = true;
      return;
    }
    if (!trimmed.startsWith('|')) {
      inVariableTable = false;
      return;
    }
    if (!inVariableTable || /^\|\s*[-:]+/.test(trimmed)) {
      return;
    }

    const match = trimmed.match(/^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|(.+)\|\s*$/);
    if (!match) return;
    const key = match[1];
    const cells = match[2].split('|').map((c) => c.trim());
    const rawClassification = (cells[0] || '').replace(/^`|`$/g, '').trim().toLowerCase();
    rows.push({
      key,
      classification: rawClassification,
      cells,
      line: idx + 1,
    });
  });
  return rows;
}

/**
 * Run all environment variable documentation validations.
 *
 * @returns {{ ok: boolean, errors: string[], stats: object }}
 */
function validateEnvDocs() {
  const errors = [];

  if (!fs.existsSync(ENV_DOC_PATH)) {
    return {
      ok: false,
      errors: ['docs/environment-variables.md not found.'],
      stats: {},
    };
  }

  const docContent = fs.readFileSync(ENV_DOC_PATH, 'utf8');
  const exampleVars = collectExampleVariables();
  const rotationAnchors = collectRotationAnchors();
  const documentedRows = parseDocumentedVariables(docContent);

  const documentedByKey = new Map();
  for (const row of documentedRows) {
    if (!documentedByKey.has(row.key)) {
      documentedByKey.set(row.key, []);
    }
    documentedByKey.get(row.key).push(row);
  }

  // 1. Every example variable must appear in docs/environment-variables.md
  const missingVars = [];
  for (const key of exampleVars.keys()) {
    if (!documentedByKey.has(key)) {
      missingVars.push(key);
    }
  }
  missingVars.sort();
  if (missingVars.length > 0) {
    errors.push(
      `Missing ${missingVars.length} example variable(s) from docs/environment-variables.md:\n  - ` +
      missingVars.join('\n  - '),
    );
  }

  // 2. Every documented row must have a valid classification and complete columns
  // 3. Every `secret`-classified variable must reference a valid anchor in docs/secret-rotation-schedule.md
  let secretCount = 0;
  let configCount = 0;
  let featureFlagCount = 0;

  for (const row of documentedRows) {
    if (!VALID_CLASSIFICATIONS.has(row.classification)) {
      errors.push(
        `Line ${row.line}: \`${row.key}\` has invalid classification "${row.classification}". ` +
        `Expected one of: secret, config, feature flag.`,
      );
      continue;
    }

    if (row.classification === 'secret') {
      secretCount++;
      const rotationCell = row.cells[row.cells.length - 1] || '';
      const linkMatch = rotationCell.match(/secret-rotation-schedule\.md#([a-z0-9_-]+)/i);
      if (!linkMatch) {
        errors.push(
          `Line ${row.line}: secret variable \`${row.key}\` must link to a rotation schedule entry ` +
          `in docs/secret-rotation-schedule.md (found: "${rotationCell}").`,
        );
      } else {
        const anchor = linkMatch[1].toLowerCase();
        if (!rotationAnchors.has(anchor)) {
          errors.push(
            `Line ${row.line}: secret variable \`${row.key}\` references unknown anchor ` +
            `"secret-rotation-schedule.md#${anchor}".`,
          );
        }
      }
    } else if (row.classification === 'config') {
      configCount++;
    } else if (row.classification === 'feature flag') {
      featureFlagCount++;
    }
  }

  // 4. Reject accidental plaintext secret assignments in the reference doc
  const secretAssignMatch = docContent.match(/\b(?:SECRET|PASSWORD|TOKEN|API_KEY|AUTH_TOKEN)\b\s*=\s*\S+/i);
  if (secretAssignMatch) {
    errors.push(
      `docs/environment-variables.md contains a secret assignment pattern: "${secretAssignMatch[0]}". ` +
      `Use safe descriptive placeholders instead.`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      exampleCount: exampleVars.size,
      documentedCount: documentedByKey.size,
      secretCount,
      configCount,
      featureFlagCount,
    },
  };
}

if (require.main === module) {
  const result = validateEnvDocs();
  if (!result.ok) {
    console.error('❌ Environment variable documentation validation failed:\n');
    for (const err of result.errors) {
      console.error(`  • ${err}`);
    }
    console.error('\nSee CONTRIBUTING.md (§ Introducing a New Environment Variable) for the required checklist.');
    process.exit(1);
  }
  console.log(
    `✅ Environment variable docs validated: ${result.stats.documentedCount} documented ` +
    `(${result.stats.exampleCount} in example files; ` +
    `${result.stats.secretCount} secret, ${result.stats.configCount} config, ${result.stats.featureFlagCount} feature flag).`,
  );
}

module.exports = {
  validateEnvDocs,
  collectExampleVariables,
  parseDocumentedVariables,
  VALID_CLASSIFICATIONS,
};
