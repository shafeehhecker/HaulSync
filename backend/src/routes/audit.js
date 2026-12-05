const express = require('express');
const prisma = require('../prisma');
const { authenticate, authorize, requireUserSession } = require('../middleware/auth');
const { validate, paginationRules } = require('../middleware/validators');

const router = express.Router();

// GET /api/audit?page=&limit=&entity=&entityId=&userId=&action=&from=&to=
router.get('/', authenticate, requireUserSession, authorize('SUPER_ADMIN', 'ADMIN'), paginationRules, validate, async (req, res, next) => {
  try {
    const { page = 1, limit = 50, entity, entityId, userId, action, from, to } = req.query;
    const where = {
      ...(entity && { entity }),
      ...(entityId && { entityId }),
      ...(userId && { userId }),
      ...(action && { action: { contains: action, mode: 'insensitive' } }),
      ...((from || to) && {
        createdAt: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
      }),
    };
    const [data, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        skip: (Number(page) - 1) * Number(limit),
        take: Number(limit),
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
      }),
      prisma.activityLog.count({ where }),
    ]);
    res.json({ data, total, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

module.exports = router;
