// Audit trail — writes to the ActivityLog table (present since 1.0 but unused until 1.4).

const prisma = require('../prisma');
const logger = require('./logger');

/**
 * Record who did what. Never throws — auditing must not break the request.
 * @param {object} req      Express request (for user + IP), or null for system actions
 * @param {string} action   e.g. CREATE, UPDATE, STATUS_CHANGE, LOGIN, DELETE
 * @param {string} entity   e.g. Shipment, RFQ, Invoice, ApiKey
 */
async function audit(req, action, entity, entityId = null, metadata = null) {
  const userId = req?.user?.id;
  if (!userId) return;
  try {
    await prisma.activityLog.create({
      data: {
        userId,
        action,
        entity,
        entityId,
        metadata: {
          ...(metadata || {}),
          ...(req.apiKey && { apiKeyId: req.apiKey.id, apiKeyName: req.apiKey.name }),
        },
        ipAddress: req.ip || null,
      },
    });
  } catch (err) {
    logger.error('Audit write failed', { err: err.message, action, entity });
  }
}

module.exports = { audit };
