const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const { authenticate, authorize, requireUserSession } = require('../middleware/auth');
const { uploadLimiter } = require('../middleware/rateLimiter');
const {
  validate,
  createShipmentRules,
  updateShipmentRules,
  trackingEventRules,
  paginationRules,
} = require('../middleware/validators');
const { publish } = require('../lib/events');
const { recordTrackingEvent } = require('../lib/tracking');
const { UPLOAD_DIR } = require('../lib/paths');
const { audit } = require('../lib/audit');

const router = express.Router();
const prisma = require('../prisma');

const WRITE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR'];

// ── File upload: validate MIME type, not just extension ───────────────────────
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const POD_DIR = path.join(UPLOAD_DIR, 'pods');
fs.mkdirSync(POD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: POD_DIR,
  filename: (req, file, cb) => {
    // Strip path components from original name to prevent directory traversal
    const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `pod-${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, WebP and PDF files are allowed'), false);
    }
  },
});

function generateShipmentNumber() {
  // Time component + random suffix: avoids the collisions the 1.3 format had under load.
  return `SHP-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;
}

const ctx = (req) => ({ actor: req.user, ip: req.ip, apiKey: req.apiKey });

function shipmentEventData(s) {
  return {
    shipmentId: s.id, shipmentNumber: s.shipmentNumber, status: s.status, externalRef: s.externalRef,
    originCity: s.originCity, destCity: s.destCity, expectedDelivery: s.expectedDelivery,
    actualDelivery: s.actualDelivery, createdById: s.createdById,
  };
}

// GET /api/shipments
router.get('/', authenticate, paginationRules, validate, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, search, delayed, externalRef } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const where = {
      ...(status && { status }),
      ...(delayed === 'true' && { isDelayed: true }),
      ...(externalRef && { externalRef }),
      ...(search && {
        OR: [
          { shipmentNumber: { contains: search, mode: 'insensitive' } },
          { originCity: { contains: search, mode: 'insensitive' } },
          { destCity: { contains: search, mode: 'insensitive' } },
          { lrNumber: { contains: search, mode: 'insensitive' } },
          { externalRef: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [shipments, total] = await Promise.all([
      prisma.shipment.findMany({
        where, skip, take: Number(limit),
        include: {
          shipper: { select: { id: true, name: true } },
          vehicle: { select: { id: true, registrationNo: true, type: true } },
          driver: { select: { id: true, name: true, phone: true } },
          goodsType: { select: { id: true, name: true } },
          _count: { select: { trackingEvents: true, pods: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.shipment.count({ where }),
    ]);

    res.json({ data: shipments, total, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

// GET /api/shipments/:id
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const shipment = await prisma.shipment.findUnique({
      where: { id: req.params.id },
      include: {
        shipper: true, driver: true, goodsType: true, route: true,
        vehicle: true,
        trackingEvents: { orderBy: { recordedAt: 'desc' } },
        pods: true, invoice: true,
        createdBy: { select: { id: true, name: true } },
      },
    });
    if (!shipment) return res.status(404).json({ message: 'Shipment not found' });
    res.json(shipment);
  } catch (err) { next(err); }
});

// POST /api/shipments
router.post(
  '/',
  authenticate,
  authorize(...WRITE_ROLES),
  createShipmentRules,
  validate,
  async (req, res, next) => {
    try {
      // Whitelist accepted fields to prevent mass-assignment
      const {
        shipperCompanyId, vehicleId, driverId, goodsTypeId, routeId,
        originCity, originState, destCity, destState,
        loadingDate, expectedDelivery, freightAmount, weight,
        ewayBillNo, ewayBillExpiry, lrNumber, quantity, notes, externalRef,
        destLatitude, destLongitude,
      } = req.body;

      // Idempotency for integrations: same externalRef → return the existing shipment.
      if (externalRef) {
        const existing = await prisma.shipment.findFirst({ where: { externalRef } });
        if (existing) return res.status(200).json(existing);
      }

      const shipment = await prisma.shipment.create({
        data: {
          shipperCompanyId: shipperCompanyId || req.user.companyId,
          vehicleId: vehicleId || null, driverId: driverId || null,
          goodsTypeId: goodsTypeId || null, routeId: routeId || null,
          originCity, originState, destCity, destState,
          loadingDate: new Date(loadingDate),
          expectedDelivery: expectedDelivery ? new Date(expectedDelivery) : null,
          freightAmount: freightAmount ? Number(freightAmount) : null,
          weight: weight ? Number(weight) : null,
          quantity: quantity ? Number(quantity) : 1,
          ewayBillNo: ewayBillNo || null,
          ewayBillExpiry: ewayBillExpiry ? new Date(ewayBillExpiry) : null,
          lrNumber: lrNumber || null,
          externalRef: externalRef || null,
          destLatitude: destLatitude != null && destLatitude !== '' ? Number(destLatitude) : null,
          destLongitude: destLongitude != null && destLongitude !== '' ? Number(destLongitude) : null,
          status: vehicleId && driverId ? 'ASSIGNED' : 'PENDING',
          notes,
          shipmentNumber: generateShipmentNumber(),
          createdById: req.user.id,
        },
      });
      publish('shipment.created', shipmentEventData(shipment), ctx(req));
      res.status(201).json(shipment);
    } catch (err) { next(err); }
  }
);

// POST /api/shipments/:id/tracking
router.post('/:id/tracking', authenticate, authorize(...WRITE_ROLES, 'TRANSPORTER'), trackingEventRules, validate, async (req, res, next) => {
  try {
    const shipment = await prisma.shipment.findUnique({ where: { id: req.params.id } });
    if (!shipment) return res.status(404).json({ message: 'Shipment not found' });

    const event = await recordTrackingEvent(shipment, {
      ...req.body,
      source: req.apiKey ? 'API' : 'MANUAL',
    }, ctx(req));
    res.status(201).json(event);
  } catch (err) { next(err); }
});

// POST /api/shipments/:id/pod — Upload Proof of Delivery (authenticated, rate-limited)
router.post(
  '/:id/pod',
  authenticate,
  authorize(...WRITE_ROLES, 'TRANSPORTER'),
  uploadLimiter,
  upload.single('podImage'),
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ message: 'No valid image uploaded' });

      const shipment = await prisma.shipment.findUnique({ where: { id: req.params.id } });
      if (!shipment) {
        fs.unlink(req.file.path, () => {}); // clean up orphan file
        return res.status(404).json({ message: 'Shipment not found' });
      }

      const pod = await prisma.pOD.create({
        data: {
          shipmentId: req.params.id,
          imageUrl: `/uploads/pods/${req.file.filename}`,
          signedBy: req.body.signedBy,
          receivedAt: req.body.receivedAt ? new Date(req.body.receivedAt) : new Date(),
          notes: req.body.notes,
        },
      });

      const updated = await prisma.shipment.update({
        where: { id: req.params.id },
        data: {
          status: 'POD_UPLOADED',
          ...(!shipment.actualDelivery && { actualDelivery: pod.receivedAt }),
        },
      });
      publish('pod.uploaded', { ...shipmentEventData(updated), podId: pod.id, signedBy: pod.signedBy }, ctx(req));
      res.status(201).json(pod);
    } catch (err) { next(err); }
  }
);

// GET /api/shipments/:shipmentId/pod/:filename — Serve POD files (authenticated only)
router.get('/:shipmentId/pod/:filename', authenticate, async (req, res, next) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.resolve(POD_DIR, safeFilename);
    if (!filePath.startsWith(path.resolve(POD_DIR) + path.sep)) {
      return res.status(400).json({ message: 'Invalid file path' });
    }

    // Verify the POD record belongs to this shipment
    const pod = await prisma.pOD.findFirst({
      where: { shipmentId: req.params.shipmentId, imageUrl: { endsWith: `/${safeFilename}` } },
    });
    if (!pod || !fs.existsSync(filePath)) return res.status(404).json({ message: 'File not found' });

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(filePath);
  } catch (err) { next(err); }
});

// POST /api/shipments/:id/share — create (or rotate) a public tracking link
router.post('/:id/share', authenticate, requireUserSession, authorize(...WRITE_ROLES), async (req, res, next) => {
  try {
    const token = crypto.randomBytes(18).toString('base64url');
    const shipment = await prisma.shipment.update({
      where: { id: req.params.id },
      data: { trackingToken: token },
      select: { id: true, trackingToken: true },
    });
    audit(req, 'SHARE_LINK_CREATED', 'shipment', shipment.id);
    res.json({ token: shipment.trackingToken, path: `/track/${shipment.trackingToken}` });
  } catch (err) { next(err); }
});

// DELETE /api/shipments/:id/share — revoke the public tracking link
router.delete('/:id/share', authenticate, requireUserSession, authorize(...WRITE_ROLES), async (req, res, next) => {
  try {
    await prisma.shipment.update({ where: { id: req.params.id }, data: { trackingToken: null } });
    audit(req, 'SHARE_LINK_REVOKED', 'shipment', req.params.id);
    res.json({ message: 'Tracking link revoked' });
  } catch (err) { next(err); }
});

// PUT /api/shipments/:id
router.put(
  '/:id',
  authenticate,
  authorize(...WRITE_ROLES),
  updateShipmentRules,
  validate,
  async (req, res, next) => {
    try {
      // Whitelist fields to prevent mass-assignment
      const {
        status, vehicleId, driverId, expectedDelivery, freightAmount, notes,
        ewayBillNo, ewayBillExpiry, lrNumber, externalRef, destLatitude, destLongitude,
      } = req.body;

      const before = await prisma.shipment.findUnique({ where: { id: req.params.id } });
      if (!before) return res.status(404).json({ message: 'Shipment not found' });

      const shipment = await prisma.shipment.update({
        where: { id: req.params.id },
        data: {
          ...(status !== undefined && { status }),
          ...(status && ['DELIVERED', 'POD_UPLOADED', 'COMPLETED'].includes(status) && !before.actualDelivery && { actualDelivery: new Date() }),
          ...(vehicleId !== undefined && { vehicleId: vehicleId || null }),
          ...(driverId !== undefined && { driverId: driverId || null }),
          ...(expectedDelivery !== undefined && {
            expectedDelivery: expectedDelivery ? new Date(expectedDelivery) : null,
            isDelayed: false, // a new ETA resets the delay flag; the scheduler re-evaluates
          }),
          ...(freightAmount !== undefined && { freightAmount: Number(freightAmount) }),
          ...(notes !== undefined && { notes }),
          ...(ewayBillNo !== undefined && { ewayBillNo: ewayBillNo || null }),
          ...(ewayBillExpiry !== undefined && { ewayBillExpiry: ewayBillExpiry ? new Date(ewayBillExpiry) : null }),
          ...(lrNumber !== undefined && { lrNumber: lrNumber || null }),
          ...(externalRef !== undefined && { externalRef: externalRef || null }),
          ...(destLatitude !== undefined && { destLatitude: destLatitude === '' || destLatitude === null ? null : Number(destLatitude) }),
          ...(destLongitude !== undefined && { destLongitude: destLongitude === '' || destLongitude === null ? null : Number(destLongitude) }),
        },
      });

      if (status && status !== before.status) {
        publish('shipment.status_changed', { ...shipmentEventData(shipment), previousStatus: before.status }, ctx(req));
        if (status === 'DELIVERED') publish('shipment.delivered', shipmentEventData(shipment), ctx(req));
      }
      res.json(shipment);
    } catch (err) { next(err); }
  }
);

module.exports = router;
