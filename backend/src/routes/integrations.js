// /api/integrations — API keys, webhooks, event catalogue and GPS/telematics ingestion.

const express = require('express');
const dns = require('dns').promises;
const net = require('net');
const { body } = require('express-validator');

const prisma = require('../prisma');
const { authenticate, authorize, requireUserSession } = require('../middleware/auth');
const { validate } = require('../middleware/validators');
const { telematicsLimiter } = require('../middleware/rateLimiter');
const { SCOPES, generateKey } = require('../lib/apiKeys');
const { EVENT_TYPES } = require('../lib/events');
const webhooks = require('../lib/webhooks');
const { audit } = require('../lib/audit');
const { recordTrackingEvent } = require('../lib/tracking');
const { withinGeofence } = require('../lib/geo');

const router = express.Router();
const ADMINS = ['SUPER_ADMIN', 'ADMIN'];
const adminOnly = [authenticate, requireUserSession, authorize(...ADMINS)];

// ── Catalogue ─────────────────────────────────────────────────────────────────
router.get('/catalog', ...adminOnly, (req, res) => {
  res.json({
    events: Object.entries(EVENT_TYPES).map(([type, description]) => ({ type, description })),
    scopes: Object.entries(SCOPES).map(([scope, description]) => ({ scope, description })),
    webhookFormats: ['JSON', 'SLACK', 'TEAMS'],
  });
});

// ── API keys ──────────────────────────────────────────────────────────────────
const publicKey = (k) => ({
  id: k.id, name: k.name, prefix: k.prefix, scopes: k.scopes, companyId: k.companyId,
  lastUsedAt: k.lastUsedAt, expiresAt: k.expiresAt, revokedAt: k.revokedAt, createdAt: k.createdAt,
  createdBy: k.createdBy ? { id: k.createdBy.id, name: k.createdBy.name } : undefined,
});

router.get('/api-keys', ...adminOnly, async (req, res, next) => {
  try {
    const keys = await prisma.apiKey.findMany({
      orderBy: { createdAt: 'desc' },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    res.json(keys.map(publicKey));
  } catch (err) { next(err); }
});

router.post(
  '/api-keys',
  ...adminOnly,
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Name is required'),
  body('scopes').isArray({ min: 1 }).withMessage('Select at least one scope'),
  body('scopes.*').isIn(Object.keys(SCOPES)).withMessage('Unknown scope'),
  body('expiresAt').optional({ values: 'falsy' }).isISO8601(),
  body('companyId').optional({ values: 'falsy' }).isString(),
  validate,
  async (req, res, next) => {
    try {
      const { key, prefix, keyHash } = generateKey();
      const created = await prisma.apiKey.create({
        data: {
          name: req.body.name,
          scopes: [...new Set(req.body.scopes)],
          companyId: req.body.companyId || null,
          expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
          prefix, keyHash,
          createdById: req.user.id,
        },
      });
      audit(req, 'API_KEY_CREATED', 'apiKey', created.id, { name: created.name, scopes: created.scopes });
      // The plaintext key is returned exactly once.
      res.status(201).json({ ...publicKey(created), key });
    } catch (err) { next(err); }
  }
);

router.delete('/api-keys/:id', ...adminOnly, async (req, res, next) => {
  try {
    const k = await prisma.apiKey.update({ where: { id: req.params.id }, data: { revokedAt: new Date() } });
    audit(req, 'API_KEY_REVOKED', 'apiKey', k.id, { name: k.name });
    res.json({ message: 'API key revoked' });
  } catch (err) { next(err); }
});

// ── Webhooks ──────────────────────────────────────────────────────────────────
const PRIVATE_V4 = [/^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return PRIVATE_V4.some((re) => re.test(ip));
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') ||
    (v6.startsWith('::ffff:') && isPrivateIp(v6.slice(7)));
}

/** SSRF guard: https only in production and no private/loopback targets unless explicitly allowed. */
async function assertSafeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw Object.assign(new Error('Invalid URL'), { status: 422 }); }
  const allowHttp = process.env.WEBHOOK_ALLOW_HTTP === 'true' || process.env.NODE_ENV !== 'production';
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) {
    throw Object.assign(new Error('Webhook URL must use https'), { status: 422 });
  }
  if (process.env.WEBHOOK_ALLOW_PRIVATE === 'true') return;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw Object.assign(new Error('Webhook host does not resolve'), { status: 422 });
  if (addrs.some(isPrivateIp) || host === 'localhost') {
    throw Object.assign(new Error('Webhook URL points to a private network address (set WEBHOOK_ALLOW_PRIVATE=true to allow)'), { status: 422 });
  }
}

const validEvents = (events) => events.every((e) => e === '*' || EVENT_TYPES[e] || /^[a-z]+\.\*$/.test(e));

const publicEndpoint = (e, { withSecret = false } = {}) => ({
  id: e.id, name: e.name, url: e.url, events: e.events, format: e.format, isActive: e.isActive,
  failureCount: e.failureCount, createdAt: e.createdAt, updatedAt: e.updatedAt,
  secret: withSecret ? e.secret : `${e.secret.slice(0, 10)}…`,
  stats: e._count ? { deliveries: e._count.deliveries } : undefined,
});

router.get('/webhooks', ...adminOnly, async (req, res, next) => {
  try {
    const list = await prisma.webhookEndpoint.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { deliveries: true } } },
    });
    res.json(list.map((e) => publicEndpoint(e)));
  } catch (err) { next(err); }
});

router.post(
  '/webhooks',
  ...adminOnly,
  body('name').trim().isLength({ min: 2, max: 100 }),
  body('url').trim().isLength({ min: 8, max: 2000 }),
  body('events').isArray({ min: 1 }).custom(validEvents).withMessage('Unknown event type'),
  body('format').optional().isIn(['JSON', 'SLACK', 'TEAMS']),
  validate,
  async (req, res, next) => {
    try {
      await assertSafeUrl(req.body.url);
      const ep = await prisma.webhookEndpoint.create({
        data: {
          name: req.body.name, url: req.body.url, events: [...new Set(req.body.events)],
          format: req.body.format || 'JSON', secret: webhooks.generateSecret(), createdById: req.user.id,
        },
      });
      audit(req, 'WEBHOOK_CREATED', 'webhook', ep.id, { url: ep.url, events: ep.events });
      res.status(201).json(publicEndpoint(ep, { withSecret: true }));
    } catch (err) { next(err); }
  }
);

router.put(
  '/webhooks/:id',
  ...adminOnly,
  body('name').optional().trim().isLength({ min: 2, max: 100 }),
  body('url').optional().trim().isLength({ min: 8, max: 2000 }),
  body('events').optional().isArray({ min: 1 }).custom(validEvents).withMessage('Unknown event type'),
  body('format').optional().isIn(['JSON', 'SLACK', 'TEAMS']),
  body('isActive').optional().isBoolean(),
  validate,
  async (req, res, next) => {
    try {
      const { name, url, events, format, isActive } = req.body;
      if (url) await assertSafeUrl(url);
      const ep = await prisma.webhookEndpoint.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined && { name }),
          ...(url !== undefined && { url }),
          ...(events !== undefined && { events: [...new Set(events)] }),
          ...(format !== undefined && { format }),
          ...(isActive !== undefined && { isActive, ...(isActive && { failureCount: 0 }) }),
        },
      });
      audit(req, 'WEBHOOK_UPDATED', 'webhook', ep.id);
      res.json(publicEndpoint(ep));
    } catch (err) { next(err); }
  }
);

router.post('/webhooks/:id/rotate-secret', ...adminOnly, async (req, res, next) => {
  try {
    const ep = await prisma.webhookEndpoint.update({
      where: { id: req.params.id }, data: { secret: webhooks.generateSecret() },
    });
    audit(req, 'WEBHOOK_SECRET_ROTATED', 'webhook', ep.id);
    res.json(publicEndpoint(ep, { withSecret: true }));
  } catch (err) { next(err); }
});

router.get('/webhooks/:id/secret', ...adminOnly, async (req, res, next) => {
  try {
    const ep = await prisma.webhookEndpoint.findUnique({ where: { id: req.params.id } });
    if (!ep) return res.status(404).json({ message: 'Webhook not found' });
    audit(req, 'WEBHOOK_SECRET_VIEWED', 'webhook', ep.id);
    res.json({ secret: ep.secret });
  } catch (err) { next(err); }
});

router.delete('/webhooks/:id', ...adminOnly, async (req, res, next) => {
  try {
    await prisma.webhookEndpoint.delete({ where: { id: req.params.id } });
    audit(req, 'WEBHOOK_DELETED', 'webhook', req.params.id);
    res.json({ message: 'Webhook deleted' });
  } catch (err) { next(err); }
});

// Send a synthetic ping event to one endpoint and return the delivery result.
router.post('/webhooks/:id/test', ...adminOnly, async (req, res, next) => {
  try {
    const ep = await prisma.webhookEndpoint.findUnique({ where: { id: req.params.id } });
    if (!ep) return res.status(404).json({ message: 'Webhook not found' });
    const event = {
      id: `evt_test_${Date.now()}`, type: 'ping', createdAt: new Date().toISOString(),
      data: { message: 'HaulSync webhook test', endpointId: ep.id }, actor: { id: req.user.id, name: req.user.name },
    };
    const d = await prisma.webhookDelivery.create({
      data: { endpointId: ep.id, eventId: event.id, eventType: 'ping', payload: event },
    });
    const result = await webhooks.attempt(d.id);
    res.json(result);
  } catch (err) { next(err); }
});

router.get('/webhooks/:id/deliveries', ...adminOnly, async (req, res, next) => {
  try {
    const take = Math.min(Number(req.query.limit) || 50, 200);
    const deliveries = await prisma.webhookDelivery.findMany({
      where: { endpointId: req.params.id, ...(req.query.status && { status: req.query.status }) },
      orderBy: { createdAt: 'desc' },
      take,
    });
    res.json(deliveries);
  } catch (err) { next(err); }
});

router.post('/webhooks/deliveries/:deliveryId/redeliver', ...adminOnly, async (req, res, next) => {
  try {
    await prisma.webhookDelivery.update({
      where: { id: req.params.deliveryId },
      data: { status: 'PENDING', nextAttemptAt: new Date(), attempts: 0 },
    });
    const result = await webhooks.attempt(req.params.deliveryId);
    audit(req, 'WEBHOOK_REDELIVERED', 'webhook', result?.endpointId, { deliveryId: req.params.deliveryId });
    res.json(result);
  } catch (err) { next(err); }
});

// ── Telematics / GPS ingestion ───────────────────────────────────────────────
// Accepts pings from GPS devices, fleet-telematics platforms or driver apps.
// Identify the vehicle by registrationNo or gpsDeviceId. Pings update the vehicle's
// last known position; at most one tracking event is written per shipment every
// TELEMATICS_EVENT_INTERVAL_MIN minutes, and arrival is detected via a geofence
// around the shipment's destination coordinates.
const EVENT_INTERVAL_MS = Number(process.env.TELEMATICS_EVENT_INTERVAL_MIN || 15) * 60 * 1000;
const GEOFENCE_KM = Number(process.env.GEOFENCE_RADIUS_KM || 2);

const pingRules = [
  body('pings').optional().isArray({ min: 1, max: 500 }),
];

function normalizePings(reqBody) {
  return Array.isArray(reqBody.pings) ? reqBody.pings : [reqBody];
}

function pingError(p) {
  const lat = Number(p.latitude), lon = Number(p.longitude);
  if (!p.registrationNo && !p.deviceId) return 'registrationNo or deviceId is required';
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'latitude must be between -90 and 90';
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'longitude must be between -180 and 180';
  if (p.recordedAt && Number.isNaN(Date.parse(p.recordedAt))) return 'recordedAt must be ISO-8601';
  return null;
}

async function ingestPing(p, ctx) {
  const where = p.deviceId
    ? { gpsDeviceId: String(p.deviceId) }
    : { registrationNo: String(p.registrationNo).toUpperCase().replace(/\s+/g, '') };
  const vehicle = await prisma.vehicle.findFirst({ where: { ...where, isActive: true } });
  if (!vehicle) return { ok: false, error: 'Unknown vehicle' };
  // A key bound to a company may only report for that company's vehicles.
  if (ctx.apiKey?.companyId && vehicle.companyId !== ctx.apiKey.companyId) {
    return { ok: false, error: 'Vehicle does not belong to this API key\'s company' };
  }

  const recordedAt = p.recordedAt ? new Date(p.recordedAt) : new Date();
  const latitude = Number(p.latitude), longitude = Number(p.longitude);
  const speed = p.speedKmph != null ? Number(p.speedKmph) : null;

  // Ignore out-of-order pings for the "last known" position.
  if (!vehicle.lastPingAt || recordedAt >= vehicle.lastPingAt) {
    await prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { lastLatitude: latitude, lastLongitude: longitude, lastSpeedKmph: speed, lastPingAt: recordedAt },
    });
  }

  const shipment = await prisma.shipment.findFirst({
    where: { vehicleId: vehicle.id, status: { in: ['ASSIGNED', 'IN_TRANSIT', 'REACHED_DESTINATION'] } },
    orderBy: { loadingDate: 'desc' },
    include: { route: { select: { destLatitude: true, destLongitude: true } } },
  });
  if (!shipment) return { ok: true, vehicleId: vehicle.id, shipmentId: null, trackingEvent: null };

  const destLat = shipment.destLatitude ?? shipment.route?.destLatitude;
  const destLon = shipment.destLongitude ?? shipment.route?.destLongitude;
  const arrived = shipment.status !== 'REACHED_DESTINATION' && withinGeofence(latitude, longitude, destLat, destLon, GEOFENCE_KM);

  let eventType = null;
  if (arrived) eventType = 'REACHED_DESTINATION';
  else if (shipment.status === 'ASSIGNED' && (speed == null || speed > 5)) eventType = 'DEPARTED';
  else {
    const last = await prisma.trackingEvent.findFirst({
      where: { shipmentId: shipment.id, source: 'TELEMATICS' },
      orderBy: { recordedAt: 'desc' },
      select: { recordedAt: true },
    });
    if (!last || recordedAt - last.recordedAt >= EVENT_INTERVAL_MS) eventType = 'GPS_PING';
  }

  let trackingEvent = null;
  if (eventType) {
    trackingEvent = await recordTrackingEvent(shipment, {
      eventType,
      location: p.location || (arrived ? `Arrived at ${shipment.destCity}` : `GPS ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`),
      city: p.city, state: p.state, latitude, longitude,
      notes: speed != null ? `Speed ${speed} km/h` : null,
      recordedAt, source: 'TELEMATICS',
    }, ctx);
  }
  return { ok: true, vehicleId: vehicle.id, shipmentId: shipment.id, trackingEvent: trackingEvent?.id || null, eventType };
}

router.post(['/telematics/ping', '/telematics/pings'], telematicsLimiter, authenticate, authorize('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR'), pingRules, validate, async (req, res, next) => {
  try {
    const pings = normalizePings(req.body);
    const ctx = { actor: req.user, ip: req.ip, apiKey: req.apiKey };
    const results = [];
    for (const p of pings) {
      const error = pingError(p);
      results.push(error ? { ok: false, error } : await ingestPing(p, ctx));
    }
    const accepted = results.filter((r) => r.ok).length;
    res.status(accepted ? 202 : 422).json({ accepted, rejected: results.length - accepted, results });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports._internals = { isPrivateIp, pingError };
