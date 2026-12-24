'use strict';

/**
 * Tests for issue #925 — secret rotation schedule enforcement.
 *
 * Covers:
 *   - parseDate helper (valid, invalid, missing)
 *   - Boundary: exactly at maxAgeDays (overdue)
 *   - Boundary: one day before maxAgeDays (not overdue, not due soon)
 *   - Due-soon window: within warnDays
 *   - Overdue path: past maxAgeDays
 *   - Owner output: rotation_owners step output
 *   - Script existence
 *   - Workflow file existence
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const scriptPath = path.resolve(__dirname, '..', 'scripts', 'check-secret-rotation-schedule.js');
const workflowPath = path.resolve(
  __dirname,
  '..',
  '.github',
  'workflows',
  'secret-rotation-schedule.yml'
);

// ── File existence ────────────────────────────────────────────────────────────

describe('script and workflow files', () => {
  test('check-secret-rotation-schedule.js exists', () => {
    expect(fs.existsSync(scriptPath)).toBe(true);
  });

  test('secret-rotation-schedule.yml workflow exists', () => {
    expect(fs.existsSync(workflowPath)).toBe(true);
  });

  test('workflow file has the daily cron trigger', () => {
    const content = fs.readFileSync(workflowPath, 'utf8');
    expect(content).toContain('cron:');
    expect(content).toContain('0 8 * * *');
  });

  test('workflow file references check-secret-rotation-schedule.js', () => {
    const content = fs.readFileSync(workflowPath, 'utf8');
    expect(content).toContain('check-secret-rotation-schedule.js');
  });

  test('workflow file opens a GitHub issue on overdue', () => {
    const content = fs.readFileSync(workflowPath, 'utf8');
    expect(content).toContain('secret-rotation-overdue');
    expect(content).toContain('gh issue');
  });
});

// ── Script behaviour tests ────────────────────────────────────────────────────

/**
 * Run the script with specific environment variables and return the result.
 */
function runScript(env = {}, args = []) {
  const result = spawnSync(
    process.execPath,
    [scriptPath, ...args],
    {
      env: { ...process.env, GITHUB_OUTPUT: '', ...env },
      encoding: 'utf8',
      timeout: 10000,
    }
  );
  return {
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    exitCode: result.status,
  };
}

function isoDateDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

describe('all secrets within schedule', () => {
  test('exits 0 when all secrets were recently rotated', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(10),          // 10 days ago, max 90
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),  // 10 days ago, max 90
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),       // 10 days ago, max 180
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),        // 10 days ago, max 180
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('All secrets are within their rotation schedule');
  });
});

describe('overdue path', () => {
  test('exits 1 when JWT_SECRET is overdue (91 days old, max 90)', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(91),          // 1 day overdue
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('JWT_SECRET');
    expect(result.stdout).toContain('OVERDUE');
  });

  test('exits 1 when SIGNER_MASTER_KEY is overdue (181 days old, max 180)', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(10),
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(181),      // 1 day overdue
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('SIGNER_MASTER_KEY');
  });

  test('output includes rotation owners for overdue secrets', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(91),
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(1);
    // Owner should appear in the output
    expect(result.stdout).toMatch(/Security|API team|Rotation owners/i);
  });
});

describe('boundary conditions', () => {
  test('exactly at maxAgeDays is overdue (JWT at exactly 90 days)', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(90),          // exactly 90 days — overdue
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(1);
  });

  test('one day before maxAgeDays is not overdue (JWT at 89 days)', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(89),          // 1 day before max — not overdue
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(0);
  });
});

describe('due-soon warning', () => {
  test('emits a due-soon warning for JWT rotated 77 days ago (13 days until max 90)', () => {
    const result = runScript(
      {
        LAST_JWT_ROTATION: isoDateDaysAgo(77),        // 77 days ago, max 90, 13 days left
        LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
        LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
        LAST_MONGO_ROTATION: isoDateDaysAgo(10),
      },
      ['--warn-days', '14']
    );
    expect(result.exitCode).toBe(0);                  // Not overdue — exits 0
    expect(result.stdout).toContain('DUE SOON');
    expect(result.stdout).toContain('JWT_SECRET');
  });

  test('no warning for JWT rotated 10 days ago (80 days left, threshold 14)', () => {
    const result = runScript(
      {
        LAST_JWT_ROTATION: isoDateDaysAgo(10),
        LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
        LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
        LAST_MONGO_ROTATION: isoDateDaysAgo(10),
      },
      ['--warn-days', '14']
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('DUE SOON');
  });
});

describe('missing environment variables', () => {
  test('treats missing LAST_JWT_ROTATION as overdue', () => {
    const result = runScript({
      // LAST_JWT_ROTATION not set
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('JWT_SECRET');
    expect(result.stdout).toMatch(/unknown|UNKNOWN|not set/i);
  });

  test('treats all missing as all overdue (exits 1)', () => {
    const result = runScript({
      // No rotation dates set at all
    });
    expect(result.exitCode).toBe(1);
  });
});

describe('rotation owners output', () => {
  test('script outputs rotation_owners as JSON', () => {
    const result = runScript({
      LAST_JWT_ROTATION: isoDateDaysAgo(10),
      LAST_WEBHOOK_ENC_ROTATION: isoDateDaysAgo(10),
      LAST_SIGNER_ROTATION: isoDateDaysAgo(10),
      LAST_MONGO_ROTATION: isoDateDaysAgo(10),
    });
    // rotation_owners JSON should appear in output or as [output] log
    expect(result.stdout).toContain('rotation_owners');
    // Find the JSON blob
    const match = result.stdout.match(/rotation_owners=({.+})/);
    if (match) {
      const owners = JSON.parse(match[1]);
      expect(owners['JWT_SECRET']).toBeDefined();
      expect(owners['JWT_SECRET'].owner).toBeTruthy();
    }
  });
});
