'use strict';

/**
 * Golden tests for issue #927 — Promtail PII scrubbing rules.
 *
 * These tests verify that the regex patterns defined in
 * monitoring/promtail-config.yml correctly scrub or redact PII patterns
 * when applied to log line strings.
 *
 * Tests assert that no classified PII pattern survives the scrubbing pipeline.
 * Each test case mirrors a replace stage in promtail-config.yml.
 *
 * Run: jest tests/promtailScrubbing.test.js
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const promtailConfigPath = path.resolve(__dirname, '..', 'monitoring', 'promtail-config.yml');
const lokiConfigPath = path.resolve(__dirname, '..', 'monitoring', 'loki-config.yml');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Extract all replace stage expressions and replacements from a Promtail config.
 * Returns [{ expression, replace }] for each replace stage found.
 */
function extractReplaceRules(config) {
  const rules = [];
  for (const scrapeConfig of config.scrape_configs || []) {
    for (const stage of scrapeConfig.pipeline_stages || []) {
      if (stage.replace) {
        rules.push({
          expression: stage.replace.expression,
          replace: stage.replace.replace,
          source: stage.replace.source,
        });
      }
    }
  }
  return rules;
}

/**
 * Apply a single replace rule to a string (simulating Promtail's regex replace).
 */
function applyRule(input, rule) {
  const re = new RegExp(rule.expression, 'g');
  return input.replace(re, rule.replace.replace(/\$\{(\d+)\}/g, '$$$1'));
}

/**
 * Apply all replace rules from the first scrape_config to an input string.
 */
function applyAllRules(input, rules) {
  return rules.reduce((str, rule) => applyRule(str, rule), input);
}

// ── Load config ───────────────────────────────────────────────────────────────

describe('monitoring/promtail-config.yml', () => {
  let config;
  let rules;

  beforeAll(() => {
    config = yaml.load(fs.readFileSync(promtailConfigPath, 'utf8'));
    rules = extractReplaceRules(config);
  });

  test('config file exists', () => {
    expect(fs.existsSync(promtailConfigPath)).toBe(true);
  });

  test('config has at least one scrape job', () => {
    expect(Array.isArray(config.scrape_configs)).toBe(true);
    expect(config.scrape_configs.length).toBeGreaterThan(0);
  });

  test('config has at least one replace stage (scrubbing rule)', () => {
    expect(rules.length).toBeGreaterThan(0);
  });

  test('config has a replace rule for email addresses', () => {
    const hasEmailRule = rules.some(
      (r) => r.expression.includes('@') || r.expression.includes('EMAIL')
    );
    expect(hasEmailRule).toBe(true);
  });

  test('config has a replace rule for Stellar secret keys', () => {
    const hasStellarRule = rules.some(
      (r) => r.expression.includes('S[A-Z2-7]') || r.replace.includes('STELLAR_SECRET')
    );
    expect(hasStellarRule).toBe(true);
  });

  test('config has a replace rule for JWT tokens', () => {
    const hasJwtRule = rules.some(
      (r) => r.expression.includes('eyJ') || r.replace.includes('JWT')
    );
    expect(hasJwtRule).toBe(true);
  });

  test('config has a replace rule for MongoDB URIs', () => {
    const hasMongoRule = rules.some(
      (r) => r.expression.includes('mongodb') || r.replace.includes('CREDENTIALS')
    );
    expect(hasMongoRule).toBe(true);
  });
});

// ── Golden tests: PII patterns that must NOT survive scrubbing ────────────────

describe('PII scrubbing golden tests — no PII pattern survives', () => {
  let rules;

  beforeAll(() => {
    const config = yaml.load(fs.readFileSync(promtailConfigPath, 'utf8'));
    rules = extractReplaceRules(config);
  });

  describe('email addresses (parentEmail)', () => {
    test.each([
      ['parent with simple email', 'Processing payment for parent@example.com via schoolId ABC'],
      ['email in JSON field', '{"parentEmail":"john.doe@school.org","amount":250}'],
      ['email with subdomains', 'Contact support+tag@payments.school.edu for help'],
    ])('%s — email is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toMatch(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
      expect(output).toContain('[EMAIL_REDACTED]');
    });
  });

  describe('phone numbers (parentPhone)', () => {
    test.each([
      ['US phone E.164', 'Parent phone: +14155552671'],
      ['formatted US phone', 'Contact: (415) 555-2671'],
      ['dashes format', 'Phone: 415-555-2671'],
    ])('%s — phone is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).toContain('[PHONE_REDACTED]');
    });
  });

  describe('Stellar public keys (senderAddress)', () => {
    test.each([
      ['Stellar pubkey in log', 'Payment from GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN'],
      ['pubkey in JSON', '{"senderAddress":"GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37"}'],
    ])('%s — Stellar pubkey is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toMatch(/G[A-Z2-7]{55}/);
      expect(output).toContain('[STELLAR_PUBKEY_REDACTED]');
    });
  });

  describe('Stellar secret keys', () => {
    test.each([
      ['Stellar secret key in log', 'Using key SCWZSZ7YWGH7HSRKNYWRBRMJKBPMWYGCWPYXJMQNLXKDMBIMTXBFPBNX'],
    ])('%s — Stellar secret key is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toMatch(/S[A-Z2-7]{55}/);
      expect(output).toContain('[STELLAR_SECRET_KEY_REDACTED]');
    });
  });

  describe('JWT tokens', () => {
    test.each([
      [
        'JWT in Authorization header',
        'Auth: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
      ],
      [
        'JWT in log message',
        'Validating token eyJhbGciOiJSUzI1NiJ9.eyJ1c2VySWQiOiJ1c3JfMTIzIn0.abc123def456',
      ],
    ])('%s — JWT is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toMatch(/eyJ[A-Za-z0-9\-_]+\.eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/);
      expect(output).toContain('[JWT_REDACTED]');
    });
  });

  describe('password and secret fields in JSON', () => {
    test.each([
      ['password field in JSON', '{"username":"admin","password":"supersecret123","action":"login"}'],
      ['currentPassword in JSON', '{"currentPassword":"oldpassword","newPassword":"newpass"}'],
      ['secret field in JSON', '{"webhookId":"wh_123","secret":"whsec_abcdef"}'],
      ['token field in JSON', '{"token":"refresh_token_value_here","userId":"usr_1"}'],
      ['mfaCode in JSON', '{"mfaCode":"123456","userId":"usr_abc"}'],
    ])('%s — field value is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toContain('supersecret123');
      expect(output).not.toContain('oldpassword');
      expect(output).not.toContain('whsec_abcdef');
      expect(output).not.toContain('refresh_token_value_here');
      expect(output).not.toContain('123456');
      expect(output).toContain('[REDACTED]');
    });
  });

  describe('MongoDB URIs (MONGO_URI)', () => {
    test.each([
      [
        'MongoDB URI with credentials',
        'Connecting to mongodb://admin:secretpassword@mongodb.example.com:27017/paymentflow',
      ],
      [
        'MongoDB+srv URI',
        'DB URI: mongodb+srv://user:p%40ssw0rd@cluster0.example.mongodb.net/stellaredupay',
      ],
    ])('%s — credentials are redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toContain('secretpassword');
      expect(output).not.toContain('p%40ssw0rd');
      expect(output).toContain('[CREDENTIALS_REDACTED]');
    });
  });

  describe('transaction hashes (txHash)', () => {
    test.each([
      [
        'txHash in JSON',
        '{"txHash":"a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2","status":"SUCCESS"}',
      ],
    ])('%s — txHash is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toContain('a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2');
      expect(output).toContain('[TXHASH_REDACTED]');
    });
  });

  describe('memo field (student ID carrier)', () => {
    test.each([
      ['memo in JSON', '{"memo":"STU-2024-00123","schoolId":"SCH-001"}'],
      ['memo with student ID pattern', '{"memo":"STUDENT-XYZ-9876","amount":250}'],
    ])('%s — memo is redacted', (_label, input) => {
      const output = applyAllRules(input, rules);
      expect(output).not.toContain('STU-2024-00123');
      expect(output).not.toContain('STUDENT-XYZ-9876');
      expect(output).toContain('[MEMO_REDACTED]');
    });
  });

  describe('safe fields — must NOT be redacted', () => {
    test('schoolId is not redacted', () => {
      const input = '{"schoolId":"SCH-001","level":"info","message":"School loaded"}';
      const output = applyAllRules(input, rules);
      expect(output).toContain('SCH-001');
    });

    test('HTTP route is not redacted', () => {
      const input = '{"req":{"method":"GET","path":"/api/payments"},"res":{"statusCode":200}}';
      const output = applyAllRules(input, rules);
      expect(output).toContain('/api/payments');
    });

    test('log level is not redacted', () => {
      const input = '{"level":"error","message":"Payment failed","schoolId":"SCH-001"}';
      const output = applyAllRules(input, rules);
      expect(output).toContain('"error"');
    });

    test('status codes are not redacted', () => {
      const input = '{"statusCode":500,"message":"Internal Server Error"}';
      const output = applyAllRules(input, rules);
      expect(output).toContain('500');
    });
  });
});

// ── Loki config golden tests ───────────────────────────────────────────────────

describe('monitoring/loki-config.yml', () => {
  let lokiConfig;

  beforeAll(() => {
    lokiConfig = yaml.load(fs.readFileSync(lokiConfigPath, 'utf8'));
  });

  test('config file exists', () => {
    expect(fs.existsSync(lokiConfigPath)).toBe(true);
  });

  test('retention is enabled in compactor', () => {
    expect(lokiConfig.compactor).toBeDefined();
    expect(lokiConfig.compactor.retention_enabled).toBe(true);
  });

  test('global retention period is at least 90 days (2160h)', () => {
    const retentionStr = lokiConfig.limits_config && lokiConfig.limits_config.retention_period;
    expect(typeof retentionStr).toBe('string');
    // Extract numeric value and unit
    const hours = parseInt(retentionStr.replace('h', ''), 10);
    expect(hours).toBeGreaterThanOrEqual(2160); // 90 days
  });

  test('reject_old_samples is enabled', () => {
    expect(lokiConfig.limits_config && lokiConfig.limits_config.reject_old_samples).toBe(true);
  });

  test('stream_retention overrides are defined', () => {
    const streamRetention = lokiConfig.limits_config && lokiConfig.limits_config.stream_retention;
    expect(Array.isArray(streamRetention)).toBe(true);
    expect(streamRetention.length).toBeGreaterThan(0);
  });

  test('debug stream retention is 3 days (72h)', () => {
    const streamRetention = lokiConfig.limits_config.stream_retention;
    const debugRule = streamRetention.find((r) => r.selector && r.selector.includes('debug'));
    expect(debugRule).toBeDefined();
    expect(debugRule.period).toBe('72h');
  });

  test('info stream retention is 14 days (336h)', () => {
    const streamRetention = lokiConfig.limits_config.stream_retention;
    const infoRule = streamRetention.find((r) => r.selector && r.selector.includes('info'));
    expect(infoRule).toBeDefined();
    expect(infoRule.period).toBe('336h');
  });

  test('warn stream retention is 90 days (2160h)', () => {
    const streamRetention = lokiConfig.limits_config.stream_retention;
    const warnRule = streamRetention.find((r) => r.selector && r.selector.includes('warn'));
    expect(warnRule).toBeDefined();
    expect(warnRule.period).toBe('2160h');
  });

  test('error stream retention is 90 days (2160h)', () => {
    const streamRetention = lokiConfig.limits_config.stream_retention;
    const errorRule = streamRetention.find((r) => r.selector && r.selector.includes('error'));
    expect(errorRule).toBeDefined();
    expect(errorRule.period).toBe('2160h');
  });
});
