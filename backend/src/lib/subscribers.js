// Wires domain events to their side effects: audit log, webhooks, notifications, sockets.

const { subscribe } = require('./events');
const webhooks = require('./webhooks');
const notify = require('./notify');
const { audit } = require('./audit');

const MANAGERS = ['SUPER_ADMIN', 'ADMIN', 'MANAGER'];

function register(io) {
  // 1. Audit trail for every domain event performed by a user / API key.
  subscribe(async (event, ctx) => {
    if (!ctx.actor) return;
    const entityId = event.data?.shipmentId || event.data?.rfqId || event.data?.invoiceId || event.data?.id || null;
    await audit(
      { user: ctx.actor, ip: ctx.ip, apiKey: ctx.apiKey },
      event.type,
      event.type.split('.')[0],
      entityId,
      { eventId: event.id }
    );
  });

  // 2. Outbound webhooks (ERP, Slack, Teams, Zapier/Make/n8n, custom systems).
  subscribe((event) => webhooks.enqueue(event));

  // 3. Live updates for open shipment pages.
  subscribe((event) => {
    if (!io) return;
    const id = event.data?.shipmentId;
    if (id && (event.type.startsWith('shipment.') || event.type.startsWith('tracking.') || event.type === 'pod.uploaded')) {
      io.to(`shipment_${id}`).emit('shipment_event', event);
      if (event.type === 'tracking.event_added') io.to(`shipment_${id}`).emit('tracking_update', event.data);
    }
  });

  // 4. In-app (and email) notifications.
  subscribe(async (event) => {
    const d = event.data || {};
    switch (event.type) {
      case 'shipment.delayed':
        return notify.notifyRoles(MANAGERS, {
          type: event.type, severity: 'WARNING', email: true,
          title: `Shipment ${d.shipmentNumber} is delayed`,
          body: `${d.originCity} → ${d.destCity} was due ${new Date(d.expectedDelivery).toDateString()}.`,
          link: `/shipments/${d.shipmentId}`, dedupeKey: `delayed:${d.shipmentId}`,
        });
      case 'shipment.delivered':
        return notify.notifyUsers([d.createdById], {
          type: event.type, severity: 'SUCCESS',
          title: `Shipment ${d.shipmentNumber} delivered`,
          body: `${d.originCity} → ${d.destCity}`, link: `/shipments/${d.shipmentId}`,
        });
      case 'pod.uploaded':
        return notify.notifyUsers([d.createdById], {
          type: event.type, severity: 'INFO',
          title: `POD uploaded for ${d.shipmentNumber}`, link: `/shipments/${d.shipmentId}`,
        });
      case 'rfq.created':
        return notify.notifyRoles(['TRANSPORTER'], {
          type: event.type, severity: 'INFO',
          title: `New RFQ: ${d.title}`, body: `${d.originCity} → ${d.destCity}, loading ${new Date(d.loadingDate).toDateString()}`,
          link: `/rfq/${d.rfqId}`,
        });
      case 'rfq.quote_submitted':
        return notify.notifyUsers([d.createdById], {
          type: event.type, severity: 'INFO',
          title: `New quote on ${d.rfqNumber}`, body: `${d.transporterName}: ${d.currency} ${d.amount}`,
          link: `/rfq/${d.rfqId}`,
        });
      case 'rfq.awarded':
        return notify.notifyCompany(d.transporterId, {
          type: event.type, severity: 'SUCCESS', email: true,
          title: `You won RFQ ${d.rfqNumber}`, body: `${d.title} — ${d.currency} ${d.amount}`,
          link: `/rfq/${d.rfqId}`,
        });
      case 'invoice.status_changed':
        if (d.status !== 'DISPUTED') return null;
        return notify.notifyRoles(MANAGERS, {
          type: event.type, severity: 'WARNING',
          title: `Invoice ${d.invoiceNumber} disputed`, link: '/invoices',
        });
      case 'compliance.expiring': {
        const payload = {
          type: event.type, severity: d.daysLeft <= 7 ? 'CRITICAL' : 'WARNING', email: true,
          title: `${d.document} ${d.daysLeft < 0 ? 'expired' : 'expiring'}: ${d.subject}`,
          body: d.daysLeft < 0 ? `Expired ${-d.daysLeft} day(s) ago.` : `Expires in ${d.daysLeft} day(s).`,
          link: d.link, dedupeKey: d.dedupeKey,
        };
        await notify.notifyRoles(MANAGERS, payload);
        return notify.notifyCompany(d.companyId, payload);
      }
      default:
        return null;
    }
  });
}

module.exports = { register };
