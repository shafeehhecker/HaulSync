// Compliance: vehicle documents (insurance, PUC, fitness, permit), driver licences and
// e-way bills. Expired or expiring paperwork is a top cause of detentions and penalties.

const prisma = require('../prisma');
const { daysUntil } = require('./kpi');

const VEHICLE_DOCS = [
  ['insuranceExpiry', 'Insurance'],
  ['pucExpiry', 'PUC certificate'],
  ['fitnessExpiry', 'Fitness certificate'],
  ['permitExpiry', 'Permit'],
];

function severityFor(daysLeft) {
  if (daysLeft < 0) return 'EXPIRED';
  if (daysLeft <= 7) return 'CRITICAL';
  return 'WARNING';
}

/** All documents expiring within `withinDays` (and anything already expired). */
async function scan(withinDays = 30, now = new Date()) {
  const horizon = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000);
  const items = [];

  const vehicles = await prisma.vehicle.findMany({
    where: {
      isActive: true,
      OR: VEHICLE_DOCS.map(([f]) => ({ [f]: { lte: horizon } })),
    },
    select: {
      id: true, registrationNo: true, companyId: true,
      insuranceExpiry: true, pucExpiry: true, fitnessExpiry: true, permitExpiry: true,
      company: { select: { name: true } },
    },
  });
  for (const v of vehicles) {
    for (const [field, label] of VEHICLE_DOCS) {
      if (!v[field] || v[field] > horizon) continue;
      const daysLeft = daysUntil(v[field], now);
      items.push({
        kind: 'VEHICLE', document: label, field, subject: v.registrationNo, subjectId: v.id,
        companyId: v.companyId, company: v.company?.name || null,
        expiresAt: v[field], daysLeft, severity: severityFor(daysLeft), link: '/fleet',
      });
    }
  }

  const drivers = await prisma.driver.findMany({
    where: { isActive: true, licenseExpiry: { lte: horizon } },
    select: { id: true, name: true, licenseNo: true, licenseExpiry: true, companyId: true, company: { select: { name: true } } },
  });
  for (const d of drivers) {
    const daysLeft = daysUntil(d.licenseExpiry, now);
    items.push({
      kind: 'DRIVER', document: 'Driving licence', field: 'licenseExpiry', subject: `${d.name} (${d.licenseNo})`,
      subjectId: d.id, companyId: d.companyId, company: d.company?.name || null,
      expiresAt: d.licenseExpiry, daysLeft, severity: severityFor(daysLeft), link: '/drivers',
    });
  }

  // E-way bills only matter while goods are moving.
  const ewayHorizon = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const shipments = await prisma.shipment.findMany({
    where: {
      status: { in: ['ASSIGNED', 'IN_TRANSIT'] },
      ewayBillExpiry: { not: null, lte: ewayHorizon },
    },
    select: { id: true, shipmentNumber: true, ewayBillNo: true, ewayBillExpiry: true, shipperCompanyId: true },
  });
  for (const s of shipments) {
    const daysLeft = daysUntil(s.ewayBillExpiry, now);
    items.push({
      kind: 'SHIPMENT', document: 'E-way bill', field: 'ewayBillExpiry',
      subject: `${s.shipmentNumber}${s.ewayBillNo ? ` (EWB ${s.ewayBillNo})` : ''}`,
      subjectId: s.id, companyId: s.shipperCompanyId, company: null,
      expiresAt: s.ewayBillExpiry, daysLeft, severity: daysLeft < 0 ? 'EXPIRED' : 'CRITICAL',
      link: `/shipments/${s.id}`,
    });
  }

  return items.sort((a, b) => a.daysLeft - b.daysLeft);
}

module.exports = { scan, severityFor };
