// Domain event bus.
//
// Routes publish business events (shipment.created, rfq.awarded, ...) here instead of
// calling webhooks / notifications / sockets directly. Subscribers (registered in
// src/lib/subscribers.js) fan the event out. This keeps route handlers thin and makes it
// trivial to add new integrations without touching business logic.

const { EventEmitter } = require('events');
const crypto = require('crypto');
const logger = require('./logger');

// Canonical catalogue of event types — used for validation and shown in the UI.
const EVENT_TYPES = {
  'shipment.created': 'A shipment was created',
  'shipment.status_changed': 'A shipment moved to a new status',
  'shipment.delayed': 'A shipment passed its expected delivery date',
  'shipment.delivered': 'A shipment was delivered',
  'tracking.event_added': 'A tracking event (manual, API or GPS) was recorded',
  'pod.uploaded': 'Proof of delivery was uploaded',
  'rfq.created': 'A new RFQ was published',
  'rfq.quote_submitted': 'A transporter submitted a quote',
  'rfq.awarded': 'An RFQ was awarded to a transporter',
  'rfq.cancelled': 'An RFQ was cancelled',
  'invoice.created': 'An invoice was raised',
  'invoice.status_changed': 'An invoice moved to a new status',
  'compliance.expiring': 'A vehicle/driver document is expiring or expired',
};

const bus = new EventEmitter();
bus.setMaxListeners(50);

/**
 * Publish a domain event.
 * @param {string} type    one of EVENT_TYPES
 * @param {object} data    event payload (keep it serialisable)
 * @param {object} [ctx]   { actor: {id, name, role} , ip }
 */
function publish(type, data, ctx = {}) {
  if (!EVENT_TYPES[type]) logger.warn('Publishing unknown event type', { type });
  const event = {
    id: `evt_${crypto.randomUUID().replace(/-/g, '')}`,
    type,
    createdAt: new Date().toISOString(),
    data,
    actor: ctx.actor ? { id: ctx.actor.id, name: ctx.actor.name, role: ctx.actor.role } : null,
  };
  // Emit async so a failing subscriber can never break the HTTP response.
  setImmediate(() => {
    try {
      bus.emit('event', event, ctx);
    } catch (err) {
      logger.error('Event subscriber threw', { type, err: err.message });
    }
  });
  return event;
}

function subscribe(handler) {
  bus.on('event', (event, ctx) => {
    Promise.resolve()
      .then(() => handler(event, ctx))
      .catch((err) => logger.error('Event subscriber failed', { type: event.type, err: err.message }));
  });
}

module.exports = { publish, subscribe, EVENT_TYPES };
