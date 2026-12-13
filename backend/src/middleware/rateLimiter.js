const rateLimit = require('express-rate-limit');

const json = (message) => ({ message });
const apiKeyId = (req) => {
  const k = req.headers['x-api-key'];
  // Bucket integrations per key prefix (hs_live_<prefix>_...) rather than per IP,
  // so many devices behind one NAT/gateway don't starve each other.
  return typeof k === 'string' && k.startsWith('hs_') ? `key:${k.split('_')[2] || 'unknown'}` : null;
};

// General API rate limiter (per IP for users, per key for integrations)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: (req) => (apiKeyId(req) ? Number(process.env.API_KEY_RATE_LIMIT || 3000) : Number(process.env.API_RATE_LIMIT || 600)),
  keyGenerator: (req) => apiKeyId(req) || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: json('Too many requests, please try again later.'),
  // Telematics has its own limiter below.
  skip: (req) => /^\/(v1\/)?integrations\/telematics/.test(req.path),
});

// Strict limiter for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 failed login attempts per 15 min per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: json('Too many login attempts, please try again in 15 minutes.'),
  skipSuccessfulRequests: true, // Only count failed attempts
});

// File upload limiter
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: json('Upload limit reached, please try again later.'),
});

// GPS pings are high-frequency by nature
const telematicsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.TELEMATICS_RATE_LIMIT || 600),
  keyGenerator: (req) => apiKeyId(req) || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: json('Telematics rate limit exceeded.'),
});

// Unauthenticated public tracking page
const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: json('Too many requests.'),
});

module.exports = { apiLimiter, authLimiter, uploadLimiter, telematicsLimiter, publicLimiter };
