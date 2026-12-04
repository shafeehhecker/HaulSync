// Background jobs. In-process and dependency-free, but safe to run on multiple replicas:
// each job takes a PostgreSQL advisory lock, so only one instance executes it at a time.

const prisma = require('../prisma');
const logger = require('./logger');
const webhooks = require('./webhooks');
const compliance = require('./compliance');
const { publish } = require('./events');
const { isDelayed } = require('./kpi');

const timers = [];

// A transaction-scoped advisory lock lives on one pooled connection and is released
// automatically when the transaction ends — no risk of leaking a session lock.
async function withLock(lockId, fn) {
  await prisma.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(${lockId}::bigint) AS locked`;
    if (locked) await fn();
  }, { timeout: 10 * 60 * 1000, maxWait: 10 * 1000 });
}

// ── Jobs ──────────────────────────────────────────────────────────────────────
async function retryWebhooks() {
  const n = await webhooks.processDue();
  if (n) logger.info('Webhook retry pass', { processed: n });
}

/** Flag shipments past ETA and emit shipment.delayed once per shipment. */
async function detectDelays(now = new Date()) {
  const candidates = await prisma.shipment.findMany({
    where: {
      isDelayed: false,
      expectedDelivery: { not: null, lt: now },
      status: { in: ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'REACHED_DESTINATION'] },
    },
    select: {
      id: true, shipmentNumber: true, status: true, originCity: true, destCity: true,
      expectedDelivery: true, createdById: true, externalRef: true,
    },
  });
  for (const s of candidates.filter((x) => isDelayed(x, now))) {
    await prisma.shipment.update({ where: { id: s.id }, data: { isDelayed: true } });
    publish('shipment.delayed', { shipmentId: s.id, ...s });
  }
  if (candidates.length) logger.info('Delay detection pass', { flagged: candidates.length });
}

/** Emit compliance.expiring for documents at 30 / 7 / 1 / 0 days and when expired. */
async function complianceScan(now = new Date()) {
  const items = await compliance.scan(30, now);
  for (const item of items) {
    const bucket = item.daysLeft < 0 ? 'expired' : item.daysLeft <= 1 ? '1d' : item.daysLeft <= 7 ? '7d' : '30d';
    const dedupeKey = `compliance:${item.kind}:${item.subjectId}:${item.field}:${new Date(item.expiresAt).toISOString().slice(0, 10)}:${bucket}`;
    publish('compliance.expiring', { ...item, dedupeKey });
  }
  logger.info('Compliance scan', { items: items.length });
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────
function every(ms, lockId, name, fn, { runAtStart = false } = {}) {
  const run = () => withLock(lockId, fn).catch((err) => logger.error(`Job ${name} failed`, { err: err.message }));
  if (runAtStart) setTimeout(run, 5000).unref();
  const t = setInterval(run, ms);
  t.unref();
  timers.push(t);
}

function start() {
  if (process.env.DISABLE_SCHEDULER === 'true') {
    logger.info('Scheduler disabled via DISABLE_SCHEDULER');
    return;
  }
  every(30 * 1000, 714001, 'webhook-retry', retryWebhooks);
  every(15 * 60 * 1000, 714002, 'delay-detection', detectDelays, { runAtStart: true });
  every(6 * 60 * 60 * 1000, 714003, 'compliance-scan', complianceScan, { runAtStart: true });
  logger.info('Scheduler started', { jobs: ['webhook-retry', 'delay-detection', 'compliance-scan'] });
}

function stop() {
  timers.splice(0).forEach(clearInterval);
}

module.exports = { start, stop, detectDelays, complianceScan, retryWebhooks };
