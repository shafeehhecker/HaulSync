// /api/data — server-side CSV export (all rows, not just the current page) and bulk
// CSV import for master data (vehicles, drivers) with dry-run validation.

const express = require('express');
const prisma = require('../prisma');
const { authenticate, authorize, requireUserSession } = require('../middleware/auth');
const { toCSV, parseCSV } = require('../lib/csv');
const { audit } = require('../lib/audit');

const router = express.Router();
router.use(authenticate, requireUserSession);

const MAX_EXPORT_ROWS = 50000;
const MAX_IMPORT_ROWS = 5000;
const d = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');

const EXPORTS = {
  shipments: {
    roles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER'],
    query: (where) => prisma.shipment.findMany({
      where, take: MAX_EXPORT_ROWS, orderBy: { createdAt: 'desc' },
      include: { shipper: true, vehicle: true, driver: true, goodsType: true },
    }),
    where: (q) => ({
      ...(q.status && { status: q.status }),
      ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lte: new Date(q.to) }) } }),
    }),
    columns: [
      { header: 'Shipment #', key: 'shipmentNumber' }, { header: 'External Ref', key: 'externalRef' },
      { header: 'Status', key: 'status' }, { header: 'Delayed', key: (s) => (s.isDelayed ? 'YES' : '') },
      { header: 'Shipper', key: (s) => s.shipper?.name }, { header: 'Origin', key: 'originCity' },
      { header: 'Origin State', key: 'originState' }, { header: 'Destination', key: 'destCity' },
      { header: 'Destination State', key: 'destState' }, { header: 'Goods', key: (s) => s.goodsType?.name },
      { header: 'Weight (T)', key: 'weight' }, { header: 'Vehicle', key: (s) => s.vehicle?.registrationNo },
      { header: 'Driver', key: (s) => s.driver?.name }, { header: 'Loading Date', key: (s) => d(s.loadingDate) },
      { header: 'Expected Delivery', key: (s) => d(s.expectedDelivery) }, { header: 'Actual Delivery', key: (s) => d(s.actualDelivery) },
      { header: 'Freight', key: 'freightAmount' }, { header: 'LR #', key: 'lrNumber' }, { header: 'E-Way Bill', key: 'ewayBillNo' },
    ],
  },
  vehicles: {
    roles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER'],
    query: (where) => prisma.vehicle.findMany({ where, take: MAX_EXPORT_ROWS, orderBy: { registrationNo: 'asc' }, include: { company: true } }),
    where: () => ({ isActive: true }),
    columns: [
      { header: 'registrationNo', key: 'registrationNo' }, { header: 'type', key: 'type' },
      { header: 'capacity', key: 'capacity' }, { header: 'make', key: 'make' }, { header: 'model', key: 'model' },
      { header: 'year', key: 'year' }, { header: 'company', key: (v) => v.company?.name },
      { header: 'gpsDeviceId', key: 'gpsDeviceId' },
      { header: 'insuranceExpiry', key: (v) => d(v.insuranceExpiry) }, { header: 'pucExpiry', key: (v) => d(v.pucExpiry) },
      { header: 'fitnessExpiry', key: (v) => d(v.fitnessExpiry) }, { header: 'permitExpiry', key: (v) => d(v.permitExpiry) },
    ],
  },
  drivers: {
    roles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER'],
    query: (where) => prisma.driver.findMany({ where, take: MAX_EXPORT_ROWS, orderBy: { name: 'asc' }, include: { company: true } }),
    where: () => ({ isActive: true }),
    columns: [
      { header: 'name', key: 'name' }, { header: 'phone', key: 'phone' }, { header: 'licenseNo', key: 'licenseNo' },
      { header: 'licenseExpiry', key: (x) => d(x.licenseExpiry) }, { header: 'company', key: (x) => x.company?.name },
      { header: 'city', key: 'city' }, { header: 'state', key: 'state' }, { header: 'rating', key: 'rating' },
      { header: 'totalTrips', key: 'totalTrips' },
    ],
  },
  invoices: {
    roles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
    query: (where) => prisma.invoice.findMany({ where, take: MAX_EXPORT_ROWS, orderBy: { invoiceDate: 'desc' }, include: { company: true, shipment: true } }),
    where: (q) => ({
      ...(q.status && { status: q.status }),
      ...((q.from || q.to) && { invoiceDate: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lte: new Date(q.to) }) } }),
    }),
    columns: [
      { header: 'Invoice #', key: 'invoiceNumber' }, { header: 'Company', key: (i) => i.company?.name },
      { header: 'Shipment #', key: (i) => i.shipment?.shipmentNumber }, { header: 'Invoice Date', key: (i) => d(i.invoiceDate) },
      { header: 'Due Date', key: (i) => d(i.dueDate) }, { header: 'Freight', key: 'freightAmount' }, { header: 'GST', key: 'gstAmount' },
      { header: 'Total', key: 'totalAmount' }, { header: 'Currency', key: 'currency' }, { header: 'Status', key: 'status' },
      { header: 'Paid Date', key: (i) => d(i.paidDate) },
    ],
  },
};

// GET /api/data/export/:entity  → text/csv download
router.get('/export/:entity', async (req, res, next) => {
  try {
    const spec = EXPORTS[req.params.entity];
    if (!spec) return res.status(404).json({ message: 'Unknown export' });
    if (!spec.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied: insufficient permissions' });
    const rows = await spec.query(spec.where(req.query));
    const csv = toCSV(rows, spec.columns);
    audit(req, 'EXPORT', req.params.entity, null, { rows: rows.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="haulsync-${req.params.entity}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + csv); // BOM so Excel opens UTF-8 correctly
  } catch (err) { next(err); }
});

// ── Import ────────────────────────────────────────────────────────────────────
const VEHICLE_TYPES = ['TRUCK', 'TRAILER', 'CONTAINER', 'TANKER', 'REFRIGERATED', 'FLATBED', 'MINI_TRUCK', 'TEMPO'];
const isDate = (v) => !v || !Number.isNaN(Date.parse(v));
const toDate = (v) => (v ? new Date(v) : null);

async function companyLookup() {
  const companies = await prisma.company.findMany({ where: { isActive: true }, select: { id: true, name: true } });
  const map = new Map(companies.map((c) => [c.name.trim().toLowerCase(), c.id]));
  return (name) => (name ? map.get(name.trim().toLowerCase()) : null);
}

const IMPORTS = {
  vehicles: {
    template: 'registrationNo,type,capacity,make,model,year,company,gpsDeviceId,insuranceExpiry,pucExpiry,fitnessExpiry,permitExpiry',
    async prepare(row, findCompany) {
      const errors = [];
      const registrationNo = (row.registrationNo || '').toUpperCase().replace(/\s+/g, '');
      const type = (row.type || 'TRUCK').toUpperCase();
      if (!registrationNo || registrationNo.length > 20) errors.push('registrationNo is required (max 20 chars)');
      if (!VEHICLE_TYPES.includes(type)) errors.push(`type must be one of ${VEHICLE_TYPES.join(', ')}`);
      if (row.capacity && Number.isNaN(Number(row.capacity))) errors.push('capacity must be a number');
      if (row.year && !/^\d{4}$/.test(row.year)) errors.push('year must be YYYY');
      for (const f of ['insuranceExpiry', 'pucExpiry', 'fitnessExpiry', 'permitExpiry']) if (!isDate(row[f])) errors.push(`${f} is not a valid date`);
      const companyId = findCompany(row.company);
      if (row.company && !companyId) errors.push(`company "${row.company}" not found`);
      const data = {
        registrationNo, type, capacity: Number(row.capacity) || 0,
        make: row.make || null, model: row.model || null, year: row.year ? Number(row.year) : null,
        companyId: companyId || null, gpsDeviceId: row.gpsDeviceId || null,
        insuranceExpiry: toDate(row.insuranceExpiry), pucExpiry: toDate(row.pucExpiry),
        fitnessExpiry: toDate(row.fitnessExpiry), permitExpiry: toDate(row.permitExpiry),
      };
      return { key: registrationNo, data, errors };
    },
    upsert: (tx, data) => tx.vehicle.upsert({
      where: { registrationNo: data.registrationNo },
      update: { ...data, isActive: true },
      create: data,
    }),
  },
  drivers: {
    template: 'name,phone,licenseNo,licenseExpiry,company,city,state,address,emergencyContact',
    async prepare(row, findCompany) {
      const errors = [];
      if (!row.name || row.name.length < 2) errors.push('name is required');
      if (!row.phone || row.phone.length > 20) errors.push('phone is required (max 20 chars)');
      if (!row.licenseNo) errors.push('licenseNo is required');
      if (!isDate(row.licenseExpiry)) errors.push('licenseExpiry is not a valid date');
      const companyId = findCompany(row.company);
      if (row.company && !companyId) errors.push(`company "${row.company}" not found`);
      const data = {
        name: row.name, phone: row.phone, licenseNo: row.licenseNo, licenseExpiry: toDate(row.licenseExpiry),
        companyId: companyId || null, city: row.city || null, state: row.state || null,
        address: row.address || null, emergencyContact: row.emergencyContact || null,
      };
      return { key: row.licenseNo, data, errors };
    },
    upsert: (tx, data) => tx.driver.upsert({
      where: { licenseNo: data.licenseNo },
      update: { ...data, isActive: true },
      create: data,
    }),
  },
};

// GET /api/data/import/:entity/template → CSV header row
router.get('/import/:entity/template', (req, res) => {
  const spec = IMPORTS[req.params.entity];
  if (!spec) return res.status(404).json({ message: 'Unknown import' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="haulsync-${req.params.entity}-template.csv"`);
  res.send(spec.template + '\r\n');
});

// POST /api/data/import/:entity?dryRun=true   body: { csv: "<csv text>" }
router.post('/import/:entity', authorize('SUPER_ADMIN', 'ADMIN', 'MANAGER'), express.json({ limit: '5mb' }), async (req, res, next) => {
  try {
    const spec = IMPORTS[req.params.entity];
    if (!spec) return res.status(404).json({ message: 'Unknown import' });
    const dryRun = req.query.dryRun === 'true';
    const rows = parseCSV(req.body?.csv || '');
    if (!rows.length) return res.status(422).json({ message: 'CSV is empty or has no data rows' });
    if (rows.length > MAX_IMPORT_ROWS) return res.status(422).json({ message: `Maximum ${MAX_IMPORT_ROWS} rows per import` });

    const findCompany = await companyLookup();
    const seen = new Set();
    const prepared = [];
    for (const [i, row] of rows.entries()) {
      const p = await spec.prepare(row, findCompany);
      if (p.key && seen.has(p.key)) p.errors.push('duplicate row in file');
      seen.add(p.key);
      prepared.push({ line: i + 2, ...p });
    }
    const invalid = prepared.filter((p) => p.errors.length);
    const report = {
      dryRun,
      total: prepared.length,
      valid: prepared.length - invalid.length,
      invalid: invalid.length,
      errors: invalid.slice(0, 200).map((p) => ({ line: p.line, key: p.key, errors: p.errors })),
    };
    // All-or-nothing: refuse to write if any row is invalid.
    if (dryRun || invalid.length) return res.status(invalid.length && !dryRun ? 422 : 200).json(report);

    let imported = 0;
    await prisma.$transaction(async (tx) => {
      for (const p of prepared) { await spec.upsert(tx, p.data); imported++; }
    }, { timeout: 120000 });
    audit(req, 'IMPORT', req.params.entity, null, { rows: imported });
    res.json({ ...report, imported });
  } catch (err) { next(err); }
});

module.exports = router;
