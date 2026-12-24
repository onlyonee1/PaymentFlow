'use strict';

const mockWarn = jest.fn();
const mockInc = jest.fn();
const mockRedis = jest.fn();
jest.mock('../backend/src/utils/logger', () => ({ child: () => ({ warn: mockWarn }) }));
jest.mock('../backend/src/metrics', () => ({ rateLimitDegraded: { inc: mockInc } }));
jest.mock('../backend/src/config/redisClient', () => ({ getRedisClient: mockRedis }));
const { rl } = require('../backend/src/middleware/rateLimiter');

it('closes auth, retains local read limits and recovers between failures', async () => {
  const original = process.env;
  process.env = { ...original, RATE_LIMIT_AUTH_MODE: 'closed', RATE_LIMIT_READ_MODE: 'open' };
  try {
    const limiter = rl(60000, 1);
    const res = { set: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    const request = path => limiter({ path, ip: 'client' }, res, next);
    await request('/api/auth/login');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.set).toHaveBeenCalledWith('Retry-After', '5');
    await request('/api/students');
    await request('/api/students');
    expect(res.status).toHaveBeenCalledWith(429);
    expect(mockWarn).toHaveBeenCalledTimes(2);
    const pipeline = { incr: () => pipeline, get: () => pipeline, exec: jest.fn() };
    mockRedis.mockReturnValue({ status: 'ready', pipeline: () => pipeline, expire: jest.fn() });
    pipeline.exec.mockResolvedValueOnce([[null, 1], [null, null]]).mockRejectedValueOnce(new Error('offline'));
    await request('/api/auth/login');
    await request('/api/auth/login');
    expect(next).toHaveBeenCalledTimes(2);
    expect(mockWarn).toHaveBeenCalledTimes(3);
    expect(mockInc).toHaveBeenCalledTimes(4);
  } finally {
    process.env = original;
  }
});
