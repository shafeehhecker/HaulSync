// Shared tracking-event logic used by manual updates, the public API and GPS telematics.

const prisma = require('../prisma');
const { publish } = require('./events');

// Tracking event → shipment status transition.
const STATUS_MAP = {
  PICKED_UP: 'IN_TRANSIT',
  DEPARTED: 'IN_TRANSIT',
  IN_TRANSIT: 'IN_TRANSIT',
  REACHED_CHECKPOINT: 'IN_TRANSIT',
  RESUMED: 'IN_TRANSIT',
  REACHED_DESTINATION: 'REACHED_DESTINATION',
  DELIVERED: 'DELIVERED',
};

// Tracking events only ever move a shipment forward along this lifecycle.
const RANK = { PENDING: 0, ASSIGNED: 1, IN_TRANSIT: 2, REACHED_DESTINATION: 3, DELIVERED: 4, POD_UPLOADED: 5, COMPLETED: 6 };
const TERMINAL = ['DELIVERED', 'POD_UPLOADED', 'COMPLETED', 'CANCELLED'];
const advances = (from, to) => !TERMINAL.includes(from) && (RANK[to] ?? -1) > (RANK[from] ?? -1);

async function recordTrackingEvent(shipment, input, ctx = {}) {
  const { eventType, location, city, state, latitude, longitude, notes, recordedAt, source = 'MANUAL' } = input;

  const event = await prisma.trackingEvent.create({
    data: {
      shipmentId: shipment.id,
      eventType,
      location: location || city || 'En route',
      city: city || null,
      state: state || null,
      latitude: latitude != null && latitude !== '' ? Number(latitude) : null,
      longitude: longitude != null && longitude !== '' ? Number(longitude) : null,
      notes: notes || null,
      source,
      ...(recordedAt && { recordedAt: new Date(recordedAt) }),
    },
  });

  const nextStatus = STATUS_MAP[eventType];
  const base = {
    shipmentId: shipment.id, shipmentNumber: shipment.shipmentNumber, externalRef: shipment.externalRef,
    originCity: shipment.originCity, destCity: shipment.destCity, createdById: shipment.createdById,
  };

  if (nextStatus && advances(shipment.status, nextStatus)) {
    const updated = await prisma.shipment.update({
      where: { id: shipment.id },
      data: {
        status: nextStatus,
        ...(eventType === 'DELIVERED' && { actualDelivery: event.recordedAt }),
      },
    });
    publish('shipment.status_changed', { ...base, status: updated.status, previousStatus: shipment.status }, ctx);
    if (nextStatus === 'DELIVERED') publish('shipment.delivered', { ...base, status: updated.status, actualDelivery: updated.actualDelivery }, ctx);
  }

  publish('tracking.event_added', {
    ...base,
    trackingEventId: event.id, eventType: event.eventType, location: event.location,
    city: event.city, state: event.state, latitude: event.latitude, longitude: event.longitude,
    source: event.source, recordedAt: event.recordedAt,
  }, ctx);

  return event;
}

module.exports = { recordTrackingEvent, advances, STATUS_MAP, TERMINAL };
