// Optional SMTP email. Enabled only when SMTP_HOST is set; otherwise a no-op.
// Works with any SMTP relay (SES, SendGrid, Mailgun, Postmark, Microsoft 365, Gmail).

const logger = require('./logger');

let transporter = null;

function enabled() {
  return Boolean(process.env.SMTP_HOST);
}

function getTransporter() {
  if (transporter || !enabled()) return transporter;
  // Lazy-require so the dependency is only loaded when email is configured.
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

async function send({ to, subject, text, html }) {
  const t = getTransporter();
  const recipients = [].concat(to).filter(Boolean);
  if (!t || !recipients.length) return null;
  try {
    return await t.sendMail({
      from: process.env.SMTP_FROM || 'HaulSync <no-reply@haulsync.local>',
      bcc: recipients, // never expose recipients to each other
      subject,
      text,
      html,
    });
  } catch (err) {
    logger.error('Email send failed', { err: err.message });
    return null;
  }
}

module.exports = { enabled, send };
