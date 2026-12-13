const jwt = require('jsonwebtoken');

// Singleton Prisma instance — creating a new PrismaClient per request
// exhausts the DB connection pool and causes crashes after a few uses
const prisma = require('../prisma');
const { hashKey, checkPolicy } = require('../lib/apiKeys');

// Roles an API key acts with. Keys never get user-management or admin powers;
// what they can touch is restricted by the default-deny policy in lib/apiKeys.js.
const API_KEY_ROLE = 'OPERATOR';

async function authenticateApiKey(req, res, next, rawKey) {
  const key = await prisma.apiKey.findUnique({ where: { keyHash: hashKey(rawKey) } });
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt < new Date())) {
    return res.status(401).json({ message: 'Invalid, revoked or expired API key' });
  }
  const policy = checkPolicy(key, req.method, req.originalUrl);
  if (!policy.allowed) {
    return res.status(403).json({
      message: policy.scope
        ? `API key is missing required scope: ${policy.scope}`
        : 'This endpoint is not available to API keys',
    });
  }
  // Throttle lastUsedAt writes to once a minute per key.
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }
  req.apiKey = key;
  req.user = {
    id: key.createdById, // actions are attributed to the user who issued the key
    name: `API key: ${key.name}`,
    role: API_KEY_ROLE,
    companyId: key.companyId,
    isActive: true,
    viaApiKey: true,
  };
  return next();
}

const authenticate = async (req, res, next) => {
  try {
    const rawKey = req.headers['x-api-key'];
    if (rawKey) return authenticateApiKey(req, res, next, String(rawKey));

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, name: true, email: true, role: true, isActive: true, companyId: true },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'User not found or inactive' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

/** Interactive (JWT) sessions only — blocks API keys from admin surfaces. */
const requireUserSession = (req, res, next) => {
  if (req.apiKey) return res.status(403).json({ message: 'This endpoint is not available to API keys' });
  next();
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied: insufficient permissions' });
    }
    next();
  };
};

module.exports = { authenticate, authorize, requireUserSession };
