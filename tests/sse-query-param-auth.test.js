'use strict';

/**
 * Issue #863 — SSE payment stream authentication contract.
 *
 * The browser payment stream used to authenticate through a query parameter
 * (schoolId/token in the URL), which leaks credentials into access logs,
 * referrer headers and proxy logs. This file used to document that
 * query-param mechanism; it now asserts its removal:
 *
 *   - browser stream clients authenticate with the httpOnly `admin_token`
 *     cookie session (no credential in the URL at all);
 *   - server-side clients keep the Authorization bearer + X-School-ID header
 *     scheme (route params also remain valid);
 *   - a query-parameter schoolId no longer authenticates or scopes anything:
 *     a matching value is ignored in favour of the token claim, and a
 *     mismatching value is rejected with TENANT_MISMATCH instead of silently
 *     re-scoping the request.
 */

process.env.MONGO_URI = 'mongodb://localhost:27017/test';
process.env.JWT_SECRET = 'test-jwt-secret-1234567890abcdef';

const jwt = require('jsonwebtoken');
const { requireSchoolAuth } = require('../backend/src/middleware/auth');

function tokenFor(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET);
}

describe('requireSchoolAuth — SSE stream authentication (#863)', () => {
  let mockReq, mockRes, mockNext;

  beforeEach(() => {
    mockReq = {
      headers: {},
      params: {},
      query: {},
      cookies: {},
      ip: '127.0.0.1',
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();
  });

  const run = () => requireSchoolAuth()(mockReq, mockRes, mockNext);

  it('authenticates the browser stream with the httpOnly admin_token cookie', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
    expect(mockReq.schoolId).toBe('school-123');
  });

  it('keeps the header scheme for server-side clients', async () => {
    mockReq.headers.authorization = `Bearer ${tokenFor({ schoolId: 'school-123', roles: ['owner'] })}`;
    mockReq.headers['x-school-id'] = 'school-123';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('accepts school scope from route params', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });
    mockReq.params.schoolId = 'school-123';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockReq.schoolId).toBe('school-123');
  });

  it('uses the token claim as the authoritative school scope when no header is sent', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockReq.schoolId).toBe('school-123');
  });

  it('ignores a query schoolId that matches the token scope (no URL scoping)', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });
    mockReq.query.schoolId = 'school-123';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
    expect(mockReq.schoolId).toBe('school-123');
  });

  it('rejects a query schoolId that does not match the token scope', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });
    mockReq.query.schoolId = 'school-456'; // attempted re-scope via URL

    await run();

    expect(mockNext).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.stringContaining('Token schoolId does not match'),
        code: 'TENANT_MISMATCH',
      })
    );
  });

  it('rejects a mismatching X-School-ID header', async () => {
    mockReq.headers.authorization = `Bearer ${tokenFor({ schoolId: 'school-123', roles: ['owner'] })}`;
    mockReq.headers['x-school-id'] = 'school-456';

    await run();

    expect(mockNext).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'TENANT_MISMATCH' })
    );
  });

  it('prioritizes the header over the route param when both are present', async () => {
    mockReq.cookies.admin_token = tokenFor({ schoolId: 'school-123', roles: ['owner'] });
    mockReq.headers['x-school-id'] = 'school-123';
    mockReq.params.schoolId = 'school-456';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('fails with MISSING_AUTH_TOKEN when neither cookie nor header is present', async () => {
    await run();

    expect(mockNext).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'MISSING_AUTH_TOKEN' })
    );
  });

  it('allows the super-admin break-glass path regardless of query scope', async () => {
    mockReq.cookies.admin_token = tokenFor({ role: 'admin', email: 'super@test.com' });
    mockReq.query.schoolId = 'any-school';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('allows super-admin role arrays to bypass the school scope check', async () => {
    mockReq.headers.authorization = `Bearer ${tokenFor({ roles: ['super_admin'], email: 'super@test.com' })}`;
    mockReq.query.schoolId = 'any-school';

    await run();

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });
});
