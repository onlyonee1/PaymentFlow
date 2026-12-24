'use strict';

const logger = require('../utils/logger').child('RateLimitPersistence');

// One transition per limiter and route class, never per client or IP.
function persistencePolicy() {
  const previous = new Map();
  return (req, res, available, routeClass) => {
    const path = (req.originalUrl || req.path || '').split('?')[0];
    const kind = routeClass || (/^\/api\/auth(?:\/|$)/i.test(path) ? 'auth' : 'read');
    const configured = kind === 'auth' ? process.env.RATE_LIMIT_AUTH_MODE : process.env.RATE_LIMIT_READ_MODE;
    const mode = configured === 'closed' ? 'closed' : 'open';
    const state = available ? 'redis' : mode;
    if (previous.get(kind) !== state) {
      previous.set(kind, state);
      if (!available) {
        logger.warn('Rate limit persistence degraded', { routeClass: kind, mode });
      }
    }
    if (available) return false;
    const { rateLimitDegraded } = require('../metrics');
    rateLimitDegraded.inc({ route_class: kind, mode });
    res.set('X-RateLimit-Persistence', mode === 'closed' ? 'unavailable' : 'memory');
    if (mode === 'open') return false;
    res.set('Retry-After', '5');
    res.status(503).json({
      code: 'RATE_LIMIT_UNAVAILABLE', error: 'Rate limiting temporarily unavailable', retryAfter: 5,
    });
    return true;
  };
}

module.exports = { persistencePolicy };
