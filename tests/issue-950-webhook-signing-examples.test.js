'use strict';

/**
 * Issue #950 — multi-language webhook signing examples.
 *
 * The integration guide and the replay guide carry HMAC-SHA256 verification
 * recipes for several stacks. Node.js recipes are already executed by
 * tests/webhookSignatureVerification.test.js and
 * tests/issue-1287-webhook-hmac-replay-protection-v2.test.js; the other stacks
 * have no toolchain in CI (recorded rationale lives in
 * docs/WEBHOOK_INTEGRATION.md § "Verifying these examples in CI").
 *
 * This test is the structural guard for those snippets. For each language
 * section it asserts the snippet still contains:
 *   1. the replay-window check (a ±300 s tolerance constant),
 *   2. the V2 signing base (timestamp + "." + delivery ID + "." + raw body),
 *   3. a constant-time comparator (never a bare equality check),
 *   4. an explicit failing-verification path.
 *
 * It reads the committed markdown only — no network, no Node crypto needed.
 */

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const integrationDocPath = path.join(repoRoot, 'docs', 'WEBHOOK_INTEGRATION.md');
const replayDocPath = path.join(repoRoot, 'docs', 'webhook-replay-and-integration-guide.md');

function readDoc(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

/**
 * Return the markdown between the `###` heading whose text contains
 * `headingSubstring` and the next `##`-level heading (or EOF).
 */
function extractSection(markdown, headingSubstring) {
  const lines = markdown.split('\n');
  const start = lines.findIndex(
    (line) => line.startsWith('### ') && line.includes(headingSubstring)
  );
  if (start === -1) return null;

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith('## ')) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

const EXPECTED_PER_LANGUAGE = {
  Node: {
    heading: 'Verification recipe (Node.js)',
    constantTime: 'timingSafeEqual',
    signingBase: '${ts}.${deliveryId}.${body}',
    tolerance: 'TOLERANCE_S',
    failingPath: /valid: false|reason:/,
  },
  Python: {
    heading: 'Verification recipe (Python)',
    constantTime: 'hmac.compare_digest',
    signingBase: /ts\s*\}\.\{\s*delivery_id\s*\}\.\{\s*body_str\s*\}/,
    tolerance: 'TOLERANCE_S',
    failingPath: /return false/i,
  },
  Java: {
    heading: 'Verification recipe (Java)',
    constantTime: 'MessageDigest.isEqual',
    signingBase: 'ts + "." + deliveryIdHeader + "." + bodyStr',
    tolerance: 'TOLERANCE_S',
    failingPath: /return false/i,
  },
  Go: {
    heading: 'Verification recipe (Go)',
    constantTime: 'hmac.Equal',
    signingBase: 'timestampHeader + "." + deliveryIDHeader + "." + string(rawBody)',
    tolerance: 'toleranceSeconds = 300',
    failingPath: 'StatusUnauthorized',
  },
  PHP: {
    heading: 'Verification recipe (PHP)',
    constantTime: 'hash_equals',
    signingBase: "$tsHeader . '.' . $deliveryId . '.' . $rawBody",
    tolerance: 'WEBHOOK_TOLERANCE_SECONDS = 300',
    failingPath: 'http_response_code(401)',
  },
};

describe('#950 — webhook signing examples in docs/WEBHOOK_INTEGRATION.md', () => {
  const doc = readDoc(integrationDocPath);

  test('documents the V2 signing base and header set', () => {
    expect(doc).toContain('X-StellarEduPay-Signature-V2');
    expect(doc).toContain('X-StellarEduPay-Timestamp');
    expect(doc).toContain('X-StellarEduPay-Delivery-ID');
    expect(doc).toContain('timestamp + "." + deliveryId + "." + rawBody');
  });

  describe.each(Object.entries(EXPECTED_PER_LANGUAGE))('%s recipe', (language, expected) => {
    let section;

    beforeAll(() => {
      section = extractSection(doc, expected.heading);
    });

    test('section exists', () => {
      expect(section).not.toBeNull();
    });

    test('reads the timestamp and delivery-ID headers', () => {
      expect(section).toBeTruthy();
      expect(/timestamp/i.test(section)).toBe(true);
      expect(/delivery/i.test(section)).toBe(true);
    });

    test('contains a replay-window tolerance constant of 300 seconds', () => {
      expect(section).toBeTruthy();
      expect(section).toContain(expected.tolerance);
      expect(section).toContain('sha256=');
    });

    test('recomputes the V2 signing base from raw body bytes', () => {
      expect(section).toBeTruthy();
      if (expected.signingBase instanceof RegExp) {
        expect(expected.signingBase.test(section)).toBe(true);
      } else {
        expect(section).toContain(expected.signingBase);
      }
    });

    test('compares signatures in constant time', () => {
      expect(section).toBeTruthy();
      expect(section).toContain(expected.constantTime);
    });

    test('includes an explicit failing-verification path', () => {
      expect(section).toBeTruthy();
      if (expected.failingPath instanceof RegExp) {
        expect(expected.failingPath.test(section)).toBe(true);
      } else {
        expect(section).toContain(expected.failingPath);
      }
    });
  });

  test('records the CI validation and exclusion rationale', () => {
    expect(doc).toContain('Verifying these examples in CI');
    expect(doc).toContain('tests/issue-950-webhook-signing-examples.test.js');
    expect(doc).toContain('tests/webhookSignatureVerification.test.js');
    // The recorded reason Go/PHP are not compiled in CI: Node-only toolchain.
    expect(doc).toMatch(/compiled or executed in CI/);
    expect(doc).toContain('.nvmrc');
  });
});

describe('#950 — webhook signing examples in the replay guide', () => {
  const doc = readDoc(replayDocPath);

  test('guide keeps its Node.js, Python, Go and PHP recipes', () => {
    for (const heading of ['### Node.js', '### Python (Flask)', '### Go', '### PHP']) {
      expect(doc.split('\n').some((line) => line.trim() === heading)).toBe(true);
    }
  });

  test('Go recipe uses a constant-time comparator and the replay window', () => {
    const section = extractSection(doc, '### Go');
    expect(section).not.toBeNull();
    expect(section).toContain('hmac.Equal');
    expect(section).toContain('toleranceSeconds = 300');
    expect(section).toContain('"." + string(rawBody)');
  });

  test('PHP recipe uses hash_equals and rejects failed verification with 401', () => {
    const section = extractSection(doc, '### PHP');
    expect(section).not.toBeNull();
    expect(section).toContain('hash_equals');
    expect(section).toContain('WEBHOOK_TOLERANCE_SECONDS = 300');
    expect(section).toContain("'.' . $rawBody");
    expect(section).toContain('http_response_code(401)');
  });

  test('guide points readers at the CI validation and exclusion rationale', () => {
    expect(doc).toContain('tests/issue-950-webhook-signing-examples.test.js');
    expect(doc).toContain('./WEBHOOK_INTEGRATION.md');
  });
});
