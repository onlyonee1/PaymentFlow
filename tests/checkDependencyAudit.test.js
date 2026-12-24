'use strict';

const {
  SEVERITY_ORDER,
  findUnexceptedVulnerabilities,
  parseSeverityThreshold,
  severityMeetsThreshold,
  severityRank,
  validateAuditExceptions,
} = require('../scripts/check-dependency-audit');

function vuln(name, severity, advisoryUrls) {
  return {
    name,
    severity,
    via: advisoryUrls.map((url) => ({ url })),
  };
}

function override(overrides = {}) {
  return {
    id: 'GHSA-hmw2-7cc7-3qxx',
    package: 'form-data',
    path: 'backend',
    reason: 'No patched release available; server-side only usage is not exploitable here.',
    owner: 'API Platform Team',
    issue: 'https://github.com/onlyonee1/PaymentFlow/issues/943',
    added: '2026-07-20',
    expires: '2026-10-18', // 90 days after added
    ...overrides,
  };
}

describe('findUnexceptedVulnerabilities', () => {
  it('flags a high-severity advisory with no exception', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
    };

    const failures = findUnexceptedVulnerabilities(vulnerabilities, [], 'backend', '2026-07-20');

    expect(failures).toEqual([
      { package: 'form-data', severity: 'high', advisoryIds: ['GHSA-hmw2-7cc7-3qxx'] },
    ]);
  });

  it('does not flag moderate/low severity advisories at the default threshold', () => {
    const vulnerabilities = {
      'js-yaml': vuln('js-yaml', 'moderate', ['https://github.com/advisories/GHSA-mh29-5h37-fv8m']),
      axios: vuln('axios', 'low', ['https://github.com/advisories/GHSA-aaaa-bbbb-cccc']),
    };

    expect(findUnexceptedVulnerabilities(vulnerabilities, [], 'backend', '2026-07-20')).toEqual([]);
  });

  it('is silenced by a current, well-documented exception', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
    };

    expect(
      findUnexceptedVulnerabilities(vulnerabilities, [override()], 'backend', '2026-07-20')
    ).toEqual([]);
  });

  it('treats an expired exception as absent', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
    };
    const exceptions = [override({ expires: '2026-01-01' })];

    const failures = findUnexceptedVulnerabilities(vulnerabilities, exceptions, 'backend', '2026-07-20');

    expect(failures).toHaveLength(1);
  });

  it('ignores an override that lacks the documented reason and owner', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
    };
    const exceptions = [override({ reason: undefined, owner: undefined })];

    const failures = findUnexceptedVulnerabilities(vulnerabilities, exceptions, 'backend', '2026-07-20');

    expect(failures).toHaveLength(1);
  });

  it('does not apply an exception scoped to a different package path', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
    };
    const exceptions = [override({ path: 'frontend' })];

    const failures = findUnexceptedVulnerabilities(vulnerabilities, exceptions, 'backend', '2026-07-20');

    expect(failures).toHaveLength(1);
  });

  it('ignores transitive-only entries whose via list has no advisory objects', () => {
    const vulnerabilities = {
      bullmq: { name: 'bullmq', severity: 'high', via: ['uuid'] },
    };

    expect(findUnexceptedVulnerabilities(vulnerabilities, [], 'backend', '2026-07-20')).toEqual([]);
  });
});

describe('severity thresholds', () => {
  it('supports the documented severity ladder', () => {
    expect(SEVERITY_ORDER).toEqual(['low', 'moderate', 'high', 'critical']);
  });

  it('parses threshold values case-insensitively and defaults to high', () => {
    expect(parseSeverityThreshold('MODERATE')).toBe('moderate');
    expect(parseSeverityThreshold(' critical ')).toBe('critical');
    expect(parseSeverityThreshold(undefined)).toBe('high');
    expect(parseSeverityThreshold('')).toBe('high');
    expect(parseSeverityThreshold('severe')).toBeNull();
  });

  it('gates at or above the threshold only', () => {
    expect(severityMeetsThreshold('critical', 'critical')).toBe(true);
    expect(severityMeetsThreshold('high', 'critical')).toBe(false);
    expect(severityMeetsThreshold('high', 'high')).toBe(true);
    expect(severityMeetsThreshold('moderate', 'high')).toBe(false);
    expect(severityMeetsThreshold('moderate', 'moderate')).toBe(true);
    expect(severityMeetsThreshold('low', 'moderate')).toBe(false);
  });

  it('fails closed for unknown severity labels', () => {
    expect(severityRank('catastrophic')).toBe(SEVERITY_ORDER.length - 1);
    expect(severityMeetsThreshold('mystery', 'critical')).toBe(true);
  });

  it('honours a stricter configured threshold', () => {
    const vulnerabilities = {
      'form-data': vuln('form-data', 'high', ['https://github.com/advisories/GHSA-hmw2-7cc7-3qxx']),
      'js-yaml': vuln('js-yaml', 'moderate', ['https://github.com/advisories/GHSA-mh29-5h37-fv8m']),
    };

    expect(
      findUnexceptedVulnerabilities(vulnerabilities, [], 'backend', '2026-07-20', { minSeverity: 'critical' })
    ).toEqual([]);

    const moderated = findUnexceptedVulnerabilities(vulnerabilities, [], 'backend', '2026-07-20', {
      minSeverity: 'moderate',
    });
    expect(moderated.map((f) => f.package).sort()).toEqual(['form-data', 'js-yaml']);
  });
});

describe('validateAuditExceptions', () => {
  it('classifies a documented, current override as active', () => {
    const result = validateAuditExceptions([override()], '2026-07-20');
    expect(result.active).toHaveLength(1);
    expect(result.expired).toEqual([]);
    expect(result.invalid).toEqual([]);
  });

  it('classifies a well-formed override whose expiry passed as expired, not active', () => {
    const result = validateAuditExceptions([override({ expires: '2026-07-19' })], '2026-07-20');
    expect(result.active).toEqual([]);
    expect(result.expired).toHaveLength(1);
    expect(result.invalid).toEqual([]);
  });

  it('accepts an expiry exactly at the 90-day horizon and rejects 91 days', () => {
    const atHorizon = validateAuditExceptions(
      [override({ added: '2026-07-20', expires: '2026-10-18' })],
      '2026-07-20'
    );
    expect(atHorizon.active).toHaveLength(1);

    const overHorizon = validateAuditExceptions(
      [override({ added: '2026-07-20', expires: '2026-10-19' })],
      '2026-07-20'
    );
    expect(overHorizon.active).toEqual([]);
    expect(overHorizon.invalid).toHaveLength(1);
    expect(overHorizon.invalid[0].problems.join(' ')).toMatch(/more than 90 days/);
  });

  it('rejects overrides with malformed expiry dates or expiry before added', () => {
    const malformed = validateAuditExceptions([override({ expires: 'EXAMPLE-REMOVE' })], '2026-07-20');
    expect(malformed.active).toEqual([]);

    const inverted = validateAuditExceptions(
      [override({ added: '2026-10-18', expires: '2026-07-20' })],
      '2026-07-20'
    );
    expect(inverted.invalid).toHaveLength(1);
    expect(inverted.invalid[0].problems.join(' ')).toMatch(/expires is before added/);
  });

  it('requires reason, owner, and a tracking issue for every override', () => {
    const result = validateAuditExceptions(
      [override({ reason: 'short', owner: undefined, issue: undefined })],
      '2026-07-20'
    );
    expect(result.active).toEqual([]);
    expect(result.invalid).toHaveLength(1);
    expect(result.invalid[0].problems.join(' ')).toMatch(/reason/);
    expect(result.invalid[0].problems.join(' ')).toMatch(/owner/);
    expect(result.invalid[0].problems.join(' ')).toMatch(/issue/);
  });

  it('skips scanner exception entries that use the mnemonic/secret schema', () => {
    const scannerEntry = { type: 'mnemonic', file: 'docs/api-spec.md', line: 424, reason: 'doc prose' };
    const result = validateAuditExceptions([scannerEntry, override()], '2026-07-20');
    expect(result.active).toHaveLength(1);
    expect(result.invalid).toEqual([]);
  });
});
