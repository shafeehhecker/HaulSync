const { test } = require('node:test');
const assert = require('node:assert/strict');
const { onTimeRate, avgTransitDays, costMetrics, isDelayed, daysUntil } = require('../src/lib/kpi');
const { haversineKm, withinGeofence } = require('../src/lib/geo');

test('on-time rate counts same-day delivery as on time', () => {
  const list = [
    { status: 'DELIVERED', expectedDelivery: '2026-01-10T00:00:00', actualDelivery: '2026-01-10T18:00:00' },
    { status: 'COMPLETED', expectedDelivery: '2026-01-10T00:00:00', actualDelivery: '2026-01-12T09:00:00' },
    { status: 'IN_TRANSIT', expectedDelivery: '2026-01-10T00:00:00', actualDelivery: null },
  ];
  assert.equal(onTimeRate(list), 50);
  assert.equal(onTimeRate([]), null);
});

test('average transit days', () => {
  assert.equal(avgTransitDays([
    { loadingDate: '2026-01-01T00:00:00Z', actualDelivery: '2026-01-03T00:00:00Z' },
    { loadingDate: '2026-01-01T00:00:00Z', actualDelivery: '2026-01-02T00:00:00Z' },
  ]), 1.5);
});

test('cost per km and per tonne-km', () => {
  const m = costMetrics([{ freightAmount: 10000, weight: 10, route: { distanceKm: 500 } }]);
  assert.deepEqual(m, { costPerKm: 20, costPerTonneKm: 2 });
});

test('delay detection ignores delivered and cancelled shipments', () => {
  const now = new Date('2026-01-12T10:00:00');
  assert.equal(isDelayed({ status: 'IN_TRANSIT', expectedDelivery: '2026-01-10T00:00:00' }, now), true);
  assert.equal(isDelayed({ status: 'IN_TRANSIT', expectedDelivery: '2026-01-12T00:00:00' }, now), false);
  assert.equal(isDelayed({ status: 'DELIVERED', expectedDelivery: '2026-01-10T00:00:00' }, now), false);
  assert.equal(isDelayed({ status: 'CANCELLED', expectedDelivery: '2026-01-10T00:00:00' }, now), false);
});

test('daysUntil', () => {
  const now = new Date('2026-01-10T15:00:00');
  assert.equal(daysUntil(new Date('2026-01-17T01:00:00'), now), 7);
  assert.equal(daysUntil(new Date('2026-01-09T23:00:00'), now), -1);
});

test('haversine and geofence', () => {
  const km = haversineKm(19.076, 72.8777, 18.5204, 73.8567); // Mumbai → Pune
  assert.ok(km > 115 && km < 125, `got ${km}`);
  assert.ok(withinGeofence(19.0761, 72.8778, 19.076, 72.8777, 1));
  assert.equal(withinGeofence(19.2, 72.8777, 19.076, 72.8777, 2), false);
  assert.equal(withinGeofence(19.0, 72.8, null, null, 2), false);
});

test('tracking status only moves forward', () => {
  process.env.DATABASE_URL ||= 'postgresql://x:y@localhost:5432/z';
  const { advances } = require('../src/lib/tracking');
  assert.equal(advances('ASSIGNED', 'IN_TRANSIT'), true);
  assert.equal(advances('REACHED_DESTINATION', 'IN_TRANSIT'), false);
  assert.equal(advances('DELIVERED', 'DELIVERED'), false);
  assert.equal(advances('CANCELLED', 'IN_TRANSIT'), false);
  assert.equal(advances('IN_TRANSIT', 'DELIVERED'), true);
});
