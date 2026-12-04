// Pure KPI calculations — no DB access, fully unit-tested (test/kpi.test.js).
// Definitions follow common 3PL / TMS reporting conventions.

const DELIVERED = ['DELIVERED', 'POD_UPLOADED', 'COMPLETED'];
const DAY_MS = 24 * 60 * 60 * 1000;

const round = (n, dp = 1) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** dp) / 10 ** dp);

/**
 * On-Time Delivery (OTD) %: delivered shipments whose actualDelivery <= expectedDelivery
 * (end of that day), over delivered shipments that had an expectedDelivery.
 */
function onTimeRate(shipments) {
  const eligible = shipments.filter((s) => DELIVERED.includes(s.status) && s.actualDelivery && s.expectedDelivery);
  if (!eligible.length) return null;
  const onTime = eligible.filter((s) => {
    const due = new Date(s.expectedDelivery);
    due.setHours(23, 59, 59, 999);
    return new Date(s.actualDelivery) <= due;
  });
  return round((onTime.length / eligible.length) * 100);
}

/** Average door-to-door transit in days (loadingDate → actualDelivery). */
function avgTransitDays(shipments) {
  const d = shipments
    .filter((s) => s.actualDelivery && s.loadingDate)
    .map((s) => (new Date(s.actualDelivery) - new Date(s.loadingDate)) / DAY_MS)
    .filter((x) => x >= 0);
  if (!d.length) return null;
  return round(d.reduce((a, b) => a + b, 0) / d.length);
}

/** Freight cost per tonne-km and per km, using route distance where known. */
function costMetrics(shipments) {
  let freight = 0, km = 0, tonneKm = 0;
  for (const s of shipments) {
    const dist = s.route?.distanceKm;
    if (!s.freightAmount || !dist) continue;
    freight += s.freightAmount;
    km += dist;
    if (s.weight) tonneKm += dist * s.weight;
  }
  return {
    costPerKm: km ? round(freight / km, 2) : null,
    costPerTonneKm: tonneKm ? round(freight / tonneKm, 2) : null,
  };
}

/** Shipments in flight that are past their expected delivery date. */
function isDelayed(s, now = new Date()) {
  if (!s.expectedDelivery || DELIVERED.includes(s.status) || s.status === 'CANCELLED') return false;
  const due = new Date(s.expectedDelivery);
  due.setHours(23, 59, 59, 999);
  return now > due;
}

/** Days between two dates (positive = in the future). */
function daysUntil(date, now = new Date()) {
  return Math.floor((new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS);
}

module.exports = { onTimeRate, avgTransitDays, costMetrics, isDelayed, daysUntil, DELIVERED };
