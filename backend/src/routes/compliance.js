const express = require('express');
const { authenticate, requireUserSession } = require('../middleware/auth');
const compliance = require('../lib/compliance');

const router = express.Router();

// GET /api/compliance/alerts?days=30
router.get('/alerts', authenticate, requireUserSession, async (req, res, next) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    let items = await compliance.scan(days);
    // Transporters only see their own fleet's documents.
    if (req.user.role === 'TRANSPORTER') items = items.filter((i) => i.companyId === req.user.companyId);
    const summary = {
      total: items.length,
      expired: items.filter((i) => i.severity === 'EXPIRED').length,
      critical: items.filter((i) => i.severity === 'CRITICAL').length,
      warning: items.filter((i) => i.severity === 'WARNING').length,
    };
    res.json({ days, summary, items });
  } catch (err) { next(err); }
});

module.exports = router;
