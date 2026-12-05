// Unauthenticated, read-only endpoints. Exposes only what a consignee needs to see —
// no prices, no driver phone numbers, no internal notes.

const express = require('express');
const prisma = require('../prisma');
const { publicLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.use(publicLimiter);

// GET /api/public/track/:token
router.get('/track/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return res.status(404).json({ message: 'Tracking link not found' });

    const s = await prisma.shipment.findUnique({
      where: { trackingToken: token },
      select: {
        shipmentNumber: true, status: true, isDelayed: true,
        originCity: true, originState: true, destCity: true, destState: true,
        loadingDate: true, expectedDelivery: true, actualDelivery: true,
        shipper: { select: { name: true } },
        vehicle: { select: { registrationNo: true, lastLatitude: true, lastLongitude: true, lastPingAt: true } },
        trackingEvents: {
          orderBy: { recordedAt: 'desc' },
          take: 50,
          select: { eventType: true, location: true, city: true, state: true, recordedAt: true },
        },
        _count: { select: { pods: true } },
      },
    });
    if (!s) return res.status(404).json({ message: 'Tracking link not found' });

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.json({
      shipmentNumber: s.shipmentNumber,
      status: s.status,
      isDelayed: s.isDelayed,
      shipper: s.shipper?.name,
      origin: { city: s.originCity, state: s.originState },
      destination: { city: s.destCity, state: s.destState },
      loadingDate: s.loadingDate,
      expectedDelivery: s.expectedDelivery,
      actualDelivery: s.actualDelivery,
      vehicle: s.vehicle ? {
        registrationNo: s.vehicle.registrationNo.replace(/^(.{4}).*(.{2})$/, '$1••••$2'),
        lastPosition: s.vehicle.lastLatitude != null && ['IN_TRANSIT', 'ASSIGNED', 'REACHED_DESTINATION'].includes(s.status)
          ? { latitude: s.vehicle.lastLatitude, longitude: s.vehicle.lastLongitude, at: s.vehicle.lastPingAt }
          : null,
      } : null,
      podAvailable: s._count.pods > 0,
      events: s.trackingEvents,
    });
  } catch (err) { next(err); }
});

module.exports = router;
