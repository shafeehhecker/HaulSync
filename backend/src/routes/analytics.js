const express = require('express');

const { authenticate } = require('../middleware/auth');

const router = express.Router();
const prisma = require('../prisma');
const { onTimeRate, avgTransitDays, costMetrics, DELIVERED } = require('../lib/kpi');

const DAY_MS = 24 * 60 * 60 * 1000;

// GET /api/analytics/dashboard
router.get('/dashboard', authenticate, async (req, res, next) => {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const [
      totalShipments,
      activeShipments,
      deliveredThisMonth,
      openRFQs,
      totalVehicles,
      totalDrivers,
      pendingInvoices,
      recentShipments,
      shipmentsByStatus,
      rfqsByStatus,
    ] = await Promise.all([
      prisma.shipment.count(),
      prisma.shipment.count({ where: { status: 'IN_TRANSIT' } }),
      prisma.shipment.count({ where: { status: 'DELIVERED', actualDelivery: { gte: thirtyDaysAgo } } }),
      prisma.rFQ.count({ where: { status: 'OPEN' } }),
      prisma.vehicle.count({ where: { isActive: true } }),
      prisma.driver.count({ where: { isActive: true } }),
      prisma.invoice.count({ where: { status: { in: ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'] } } }),
      prisma.shipment.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          shipper: { select: { name: true } },
          vehicle: { select: { registrationNo: true } },
          driver: { select: { name: true } },
        },
      }),
      prisma.shipment.groupBy({ by: ['status'], _count: true }),
      prisma.rFQ.groupBy({ by: ['status'], _count: true }),
    ]);

    // Revenue trend (last 7 days) — 1.3 grouped by exact timestamp, producing one
    // bucket per invoice. Bucket by calendar day instead.
    const paid = await prisma.invoice.findMany({
      where: { status: 'PAID', OR: [{ paidDate: { gte: sevenDaysAgo } }, { paidDate: null, updatedAt: { gte: sevenDaysAgo } }] },
      select: { totalAmount: true, paidDate: true, updatedAt: true },
    });
    const days = [...Array(7)].map((_, i) => new Date(now - (6 - i) * DAY_MS).toISOString().slice(0, 10));
    const revenueByDay = days.map((date) => ({
      date,
      total: paid.filter((p) => (p.paidDate || p.updatedAt).toISOString().slice(0, 10) === date)
        .reduce((sum, p) => sum + p.totalAmount, 0),
    }));

    const kpiWindow = await prisma.shipment.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { status: true, loadingDate: true, expectedDelivery: true, actualDelivery: true },
    });
    const delayedShipments = await prisma.shipment.count({ where: { isDelayed: true, status: { notIn: [...DELIVERED, 'CANCELLED'] } } });

    res.json({
      summary: {
        totalShipments,
        activeShipments,
        deliveredThisMonth,
        openRFQs,
        totalVehicles,
        totalDrivers,
        pendingInvoices,
        delayedShipments,
        onTimeRate: onTimeRate(kpiWindow), // % over last 30 days, null if no data
      },
      recentShipments,
      shipmentsByStatus,
      rfqsByStatus,
      revenueByDay,
    });
  } catch (err) { next(err); }
});

// GET /api/analytics/kpis?days=30 — operational KPIs over a rolling window
router.get('/kpis', authenticate, async (req, res, next) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const since = new Date(Date.now() - days * DAY_MS);
    const prevSince = new Date(Date.now() - 2 * days * DAY_MS);

    const select = {
      status: true, loadingDate: true, expectedDelivery: true, actualDelivery: true,
      freightAmount: true, weight: true, route: { select: { distanceKm: true } },
    };
    const [current, previous, rfqs] = await Promise.all([
      prisma.shipment.findMany({ where: { createdAt: { gte: since } }, select }),
      prisma.shipment.findMany({ where: { createdAt: { gte: prevSince, lt: since } }, select }),
      prisma.rFQ.findMany({
        where: { createdAt: { gte: since } },
        select: { status: true, basePrice: true, createdAt: true, _count: { select: { quotes: true } }, awardedQuote: { select: { amount: true, createdAt: true } } },
      }),
    ]);

    const block = (list) => ({
      shipments: list.length,
      delivered: list.filter((s) => DELIVERED.includes(s.status)).length,
      onTimeRate: onTimeRate(list),
      avgTransitDays: avgTransitDays(list),
      freightSpend: list.reduce((a, s) => a + (s.freightAmount || 0), 0),
      ...costMetrics(list),
    });

    const awarded = rfqs.filter((r) => r.awardedQuote);
    const savings = awarded.filter((r) => r.basePrice).map((r) => ((r.basePrice - r.awardedQuote.amount) / r.basePrice) * 100);
    res.json({
      days,
      current: block(current),
      previous: block(previous),
      procurement: {
        rfqs: rfqs.length,
        avgQuotesPerRfq: rfqs.length ? Math.round((rfqs.reduce((a, r) => a + r._count.quotes, 0) / rfqs.length) * 10) / 10 : null,
        awardRate: rfqs.length ? Math.round((awarded.length / rfqs.length) * 1000) / 10 : null,
        avgSavingsVsBasePct: savings.length ? Math.round((savings.reduce((a, b) => a + b, 0) / savings.length) * 10) / 10 : null,
      },
    });
  } catch (err) { next(err); }
});

// GET /api/analytics/transporter-performance
router.get('/transporter-performance', authenticate, async (req, res, next) => {
  try {
    const transporters = await prisma.company.findMany({
      where: { type: { in: ['TRANSPORTER', 'BOTH'] }, isActive: true },
      include: {
        quotes: {
          where: { status: 'ACCEPTED' },
          include: { rfq: { select: { id: true } } },
        },
        _count: { select: { quotes: true } },
      },
    });

    const performance = transporters.map((t) => ({
      id: t.id,
      name: t.name,
      city: t.city,
      totalQuotes: t._count.quotes,
      acceptedQuotes: t.quotes.filter((q) => q.status === 'ACCEPTED').length,
      winRate: t._count.quotes > 0
        ? ((t.quotes.filter((q) => q.status === 'ACCEPTED').length / t._count.quotes) * 100).toFixed(1)
        : 0,
    }));

    res.json(performance);
  } catch (err) { next(err); }
});

// GET /api/analytics/route-analysis
router.get('/route-analysis', authenticate, async (req, res, next) => {
  try {
    const routeStats = await prisma.shipment.groupBy({
      by: ['originCity', 'destCity'],
      _count: true,
      _avg: { freightAmount: true },
    });

    res.json(routeStats);
  } catch (err) { next(err); }
});

module.exports = router;
