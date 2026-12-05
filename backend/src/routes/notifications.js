const express = require('express');
const prisma = require('../prisma');
const { authenticate, requireUserSession } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, requireUserSession);

// GET /api/notifications?unread=true&limit=30
router.get('/', async (req, res, next) => {
  try {
    const take = Math.min(Number(req.query.limit) || 30, 100);
    const where = { userId: req.user.id, ...(req.query.unread === 'true' && { readAt: null }) };
    const [data, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take }),
      prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
    ]);
    res.json({ data, unread });
  } catch (err) { next(err); }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ message: 'ok' });
  } catch (err) { next(err); }
});

router.post('/read-all', async (req, res, next) => {
  try {
    const r = await prisma.notification.updateMany({
      where: { userId: req.user.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ updated: r.count });
  } catch (err) { next(err); }
});

module.exports = router;
