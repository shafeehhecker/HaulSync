// In-app notifications (persisted + pushed live over Socket.io) with optional email.

const prisma = require('../prisma');
const logger = require('./logger');
const mailer = require('./mailer');

let io = null;
function attachIo(server) { io = server; }

/**
 * Notify a set of users. Duplicate alerts for the same condition are suppressed via
 * (userId, dedupeKey) uniqueness, so schedulers can run repeatedly without spamming.
 */
async function notifyUsers(userIds, { type, title, body, link, severity = 'INFO', dedupeKey, email = false }) {
  const unique = [...new Set(userIds.filter(Boolean))];
  const created = [];
  for (const userId of unique) {
    try {
      const n = await prisma.notification.create({
        data: { userId, type, title, body, link, severity, dedupeKey: dedupeKey || null },
      });
      created.push(n);
      if (io) io.to(`user_${userId}`).emit('notification', n);
    } catch (err) {
      if (err.code !== 'P2002') logger.error('Failed to create notification', { err: err.message });
      // P2002 = already notified for this dedupeKey → skip silently
    }
  }

  if (email && created.length && mailer.enabled()) {
    const users = await prisma.user.findMany({
      where: { id: { in: created.map((n) => n.userId) }, isActive: true },
      select: { email: true },
    });
    const appUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    await mailer.send({
      to: users.map((u) => u.email),
      subject: `[HaulSync] ${title}`,
      text: `${title}\n\n${body || ''}\n\n${link ? appUrl + link : appUrl}`,
    });
  }
  return created;
}

/** Notify every active user holding one of the given roles. */
async function notifyRoles(roles, payload) {
  const users = await prisma.user.findMany({
    where: { role: { in: roles }, isActive: true },
    select: { id: true },
  });
  return notifyUsers(users.map((u) => u.id), payload);
}

/** Notify users belonging to a company (e.g. a transporter's staff). */
async function notifyCompany(companyId, payload) {
  if (!companyId) return [];
  const users = await prisma.user.findMany({ where: { companyId, isActive: true }, select: { id: true } });
  return notifyUsers(users.map((u) => u.id), payload);
}

module.exports = { attachIo, notifyUsers, notifyRoles, notifyCompany };
