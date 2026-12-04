// Outbound webhooks — reliable, signed, retried.
//
// Design (follows Stripe / GitHub / Svix conventions):
//  * Every event is persisted as a WebhookDelivery row per matching endpoint
//    (transactional-outbox style) before any HTTP call, so nothing is lost on crash.
//  * Payloads are signed:  X-HaulSync-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>
//    Receivers verify the signature and reject timestamps older than 5 minutes (replay protection).
//  * Failed deliveries retry with exponential backoff (1m, 5m, 30m, 2h, 6h, 12h) then go DEAD.
//  * Endpoints are auto-disabled after WEBHOOK_DISABLE_AFTER consecutive failures.
//  * SLACK / TEAMS formats send a human-readable chat message instead of the raw envelope.

const crypto = require('crypto');
const prisma = require('../prisma');
const logger = require('./logger');

const RETRY_SCHEDULE_SEC = [60, 300, 1800, 7200, 21600, 43200];
const MAX_ATTEMPTS = RETRY_SCHEDULE_SEC.length + 1;
const TIMEOUT_MS = Number(process.env.WEBHOOK_TIMEOUT_MS || 10000);
const DISABLE_AFTER = Number(process.env.WEBHOOK_DISABLE_AFTER || 20);
const USER_AGENT = `HaulSync-Webhooks/${require('../../package.json').version}`;

function generateSecret() {
  return `whsec_${crypto.randomBytes(24).toString('base64url')}`;
}

function sign(secret, body, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { header: `t=${timestamp},v1=${sig}`, timestamp, signature: sig };
}

/** Reference verifier — exported so integrators (and tests) can reuse the exact logic. */
function verify(secret, body, header, toleranceSec = 300, now = Math.floor(Date.now() / 1000)) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || !parts.v1 || Math.abs(now - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function nextRetryDelaySec(attempts) {
  return RETRY_SCHEDULE_SEC[Math.min(attempts - 1, RETRY_SCHEDULE_SEC.length - 1)];
}

function matches(endpoint, type) {
  return endpoint.events.includes('*') || endpoint.events.includes(type) ||
    endpoint.events.includes(`${type.split('.')[0]}.*`);
}

// ── Chat formatting ───────────────────────────────────────────────────────────
function summarize(event) {
  const d = event.data || {};
  const ref = d.shipmentNumber || d.rfqNumber || d.invoiceNumber || d.registrationNo || d.name || '';
  const bits = {
    'shipment.created': `Shipment ${ref} created: ${d.originCity} → ${d.destCity}`,
    'shipment.status_changed': `Shipment ${ref} is now ${String(d.status).replace(/_/g, ' ')}`,
    'shipment.delayed': `⚠️ Shipment ${ref} is delayed (expected ${d.expectedDelivery ? new Date(d.expectedDelivery).toDateString() : 'n/a'})`,
    'shipment.delivered': `✅ Shipment ${ref} delivered`,
    'tracking.event_added': `Shipment ${ref}: ${String(d.eventType).replace(/_/g, ' ')} at ${d.location}`,
    'pod.uploaded': `📄 POD uploaded for shipment ${ref}`,
    'rfq.created': `New RFQ ${ref}: ${d.title} (${d.originCity} → ${d.destCity})`,
    'rfq.quote_submitted': `New quote on RFQ ${ref}: ${d.currency || 'INR'} ${d.amount} from ${d.transporterName || 'transporter'}`,
    'rfq.awarded': `🏆 RFQ ${ref} awarded to ${d.transporterName || 'transporter'} for ${d.currency || 'INR'} ${d.amount}`,
    'rfq.cancelled': `RFQ ${ref} cancelled`,
    'invoice.created': `Invoice ${ref} raised for ${d.currency || 'INR'} ${d.totalAmount}`,
    'invoice.status_changed': `Invoice ${ref} is now ${d.status}`,
    'compliance.expiring': `⚠️ ${d.document} for ${d.subject} ${d.daysLeft < 0 ? 'expired' : `expires in ${d.daysLeft} day(s)`}`,
  };
  return bits[event.type] || `${event.type} ${ref}`;
}

function buildBody(endpoint, event) {
  if (endpoint.format === 'SLACK') {
    return { text: `*HaulSync* · ${summarize(event)}` };
  }
  if (endpoint.format === 'TEAMS') {
    return {
      '@type': 'MessageCard',
      '@context': 'https://schema.org/extensions',
      summary: summarize(event),
      themeColor: 'F59E0B',
      title: `HaulSync · ${event.type}`,
      text: summarize(event),
    };
  }
  return event;
}

// ── Enqueue + deliver ─────────────────────────────────────────────────────────
async function enqueue(event) {
  const endpoints = await prisma.webhookEndpoint.findMany({ where: { isActive: true } });
  const targets = endpoints.filter((e) => matches(e, event.type));
  if (!targets.length) return [];

  const deliveries = await Promise.all(targets.map((endpoint) =>
    prisma.webhookDelivery.create({
      data: { endpointId: endpoint.id, eventId: event.id, eventType: event.type, payload: event },
    })
  ));
  // Fire first attempt immediately (non-blocking); the worker picks up retries.
  deliveries.forEach((d) => attempt(d.id).catch((err) => logger.error('Webhook attempt crashed', { err: err.message })));
  return deliveries;
}

async function attempt(deliveryId) {
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { endpoint: true },
  });
  if (!delivery || delivery.status === 'SUCCESS' || delivery.status === 'DEAD') return delivery;
  const { endpoint } = delivery;

  const body = JSON.stringify(buildBody(endpoint, delivery.payload));
  const { header } = sign(endpoint.secret, body);
  const attempts = delivery.attempts + 1;

  let responseCode = null;
  let responseBody = null;
  let error = null;
  try {
    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        'X-HaulSync-Event': delivery.eventType,
        'X-HaulSync-Delivery': delivery.id,
        'X-HaulSync-Signature': header,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'manual',
    });
    responseCode = res.status;
    responseBody = (await res.text().catch(() => '')).slice(0, 2000);
    if (res.status < 200 || res.status >= 300) error = `HTTP ${res.status}`;
  } catch (err) {
    error = err.name === 'TimeoutError' ? `Timed out after ${TIMEOUT_MS}ms` : err.message;
  }

  const ok = !error;
  const dead = !ok && attempts >= MAX_ATTEMPTS;
  const updated = await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      attempts,
      responseCode,
      responseBody,
      error,
      status: ok ? 'SUCCESS' : dead ? 'DEAD' : 'FAILED',
      deliveredAt: ok ? new Date() : null,
      nextAttemptAt: ok || dead ? delivery.nextAttemptAt : new Date(Date.now() + nextRetryDelaySec(attempts) * 1000),
    },
  });

  // Track endpoint health, auto-disable chronically failing endpoints.
  const ep = await prisma.webhookEndpoint.update({
    where: { id: endpoint.id },
    data: { failureCount: ok ? 0 : { increment: 1 } },
  });
  if (!ok && ep.failureCount >= DISABLE_AFTER && ep.isActive) {
    await prisma.webhookEndpoint.update({ where: { id: ep.id }, data: { isActive: false } });
    logger.warn('Webhook endpoint auto-disabled after repeated failures', { endpointId: ep.id, url: ep.url });
  }
  if (!ok) logger.warn('Webhook delivery failed', { deliveryId: delivery.id, attempts, error });
  return updated;
}

/** Called by the scheduler: retry every FAILED/PENDING delivery whose backoff has elapsed. */
async function processDue(limit = 50) {
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: { in: ['PENDING', 'FAILED'] },
      nextAttemptAt: { lte: new Date() },
      endpoint: { isActive: true },
    },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  for (const d of due) await attempt(d.id);
  return due.length;
}

module.exports = {
  generateSecret, sign, verify, enqueue, attempt, processDue, matches, buildBody, summarize,
  nextRetryDelaySec, MAX_ATTEMPTS,
};
