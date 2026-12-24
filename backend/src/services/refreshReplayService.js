'use strict';

const crypto = require('crypto');
const logger = require('../utils/logger');
const { sendAdminAlert } = require('./alertService');

const WINDOW = 900;
const LOCK = 300;
const LIMIT = 3;
const fingerprint = (kind, value) => crypto.createHmac('sha256', process.env.JWT_SECRET)
  .update(JSON.stringify([kind, value])).digest('hex');

// Count distinct consumed tokens. Repeated requests with one token cannot
// alone lock a user out. Both keys share a Redis Cluster hash slot.
const RECORD = `
local now = tonumber(redis.call('TIME')[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - tonumber(ARGV[2]))
local added = redis.call('ZADD', KEYS[1], 'NX', now, ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
if added == 1 and redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3])
  and redis.call('SET', KEYS[2], '1', 'EX', ARGV[4], 'NX') then
  redis.call('DEL', KEYS[1])
  return 1
end
return 0`;

function replayTracker(redis) {
  const local = new Map();
  const key = id => 'refresh:replay:{' + fingerprint('account', id) + '}';
  return {
    async locked(id) {
      if (redis) return Boolean(await redis.exists(key(id) + ':lock'));
      return (local.get(key(id))?.until || 0) > Date.now();
    },
    async record(id, token) {
      const account = key(id);
      const marker = fingerprint('replay', token);
      if (redis) {
        return await redis.eval(RECORD, 2, account, account + ':lock', marker, WINDOW, LIMIT, LOCK) === 1;
      }
      const now = Date.now();
      for (const [k, entry] of local) {
        if (entry.expires <= now) local.delete(k);
      }
      const entry = local.get(account) || { events: new Map(), until: 0 };
      if (entry.until > now) return false;
      for (const [hash, time] of entry.events) {
        if (time <= now - WINDOW * 1000) entry.events.delete(hash);
      }
      if (entry.events.has(marker)) return false;
      entry.events.set(marker, now);
      entry.expires = now + WINDOW * 1000;
      local.set(account, entry);
      if (entry.events.size < LIMIT) return false;
      entry.events.clear();
      entry.until = now + LOCK * 1000;
      return true;
    },
  };
}

async function notify(id) {
  const to = id === 'super_admin' ? process.env.ADMIN_ALERT_EMAIL
    : (await require('../models/userModel').findById(id).select('email').lean())?.email;
  if (!to) return logger.warn('Refresh replay notification recipient unavailable');
  const result = await require('./email').sendEmail({
    to, category: 'security', subject: 'Your sessions have been revoked',
    text: 'We detected repeated reuse of sign-in credentials. Sign in again after five minutes. If this was unexpected, change your password and contact your administrator.',
  });
  if (!result?.sent) logger.warn('Refresh replay notification was not delivered');
}

async function respondToReplay(store, familyId, token, req, ttl) {
  const id = await store.familyOwner(familyId).catch(() => null);
  await store.revokeFamily(familyId, ttl).catch(() => logger.error('Refresh family revocation failed'));
  const event = {
    event: 'refresh_token_reuse',
    accountFingerprint: fingerprint('account', id || familyId),
    deviceFingerprint: fingerprint('device', [req.ip, req.headers?.['user-agent']]),
  };
  logger.warn('Refresh token reuse detected', event);
  if (!id || !await store.replays.record(id, token)) return;
  const outcomes = await Promise.allSettled([
    store.revokeUserSessions(id, ttl),
    sendAdminAlert('Repeated refresh token reuse', event),
    notify(id),
  ]);
  if (outcomes.some(item => item.status === 'rejected')) logger.error('Refresh replay escalation incomplete', event);
}

module.exports = { replayTracker, respondToReplay };
