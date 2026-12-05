const express = require('express');

const { authenticate, authorize } = require('../middleware/auth');
const { validate, createInvoiceRules, paginationRules } = require('../middleware/validators');

const router = express.Router();
const prisma = require('../prisma');
const { publish } = require('../lib/events');

const INVOICE_STATUSES = ['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'DISPUTED', 'PAID', 'CANCELLED'];
const ctx = (req) => ({ actor: req.user, ip: req.ip, apiKey: req.apiKey });
const invoiceData = (i) => ({
  invoiceId: i.id, invoiceNumber: i.invoiceNumber, shipmentId: i.shipmentId, companyId: i.companyId,
  freightAmount: i.freightAmount, gstAmount: i.gstAmount, totalAmount: i.totalAmount,
  currency: i.currency, status: i.status, invoiceDate: i.invoiceDate, dueDate: i.dueDate,
});

function generateInvoiceNumber() {
  return `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
}

router.get('/', authenticate, paginationRules, validate, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, search } = req.query;
    const skip = (Number(page) - 1) * Number(limit);
    const where = {
      ...(status && { status }),
      ...(search && {
        OR: [
          { invoiceNumber: { contains: search, mode: 'insensitive' } },
          { shipment: { shipmentNumber: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    };
    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({
        where, skip, take: Number(limit),
        include: {
          shipment: { select: { id: true, shipmentNumber: true, originCity: true, destCity: true } },
          company: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.invoice.count({ where }),
    ]);
    res.json({ data: invoices, total, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

router.post(
  '/',
  authenticate,
  authorize('SUPER_ADMIN', 'ADMIN', 'MANAGER'),
  createInvoiceRules,
  validate,
  async (req, res, next) => {
    try {
      const { shipmentId, companyId, freightAmount, gstAmount = 0, invoiceDate, dueDate, notes } = req.body;
      const total = Number(freightAmount) + Number(gstAmount);
      const invoice = await prisma.invoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(),
          shipmentId, companyId,
          freightAmount: Number(freightAmount),
          gstAmount: Number(gstAmount),
          totalAmount: total,
          invoiceDate: new Date(invoiceDate),
          dueDate: dueDate ? new Date(dueDate) : null,
          notes,
        },
      });
      publish('invoice.created', invoiceData(invoice), ctx(req));
      res.status(201).json(invoice);
    } catch (err) { next(err); }
  }
);

router.put('/:id', authenticate, authorize('SUPER_ADMIN', 'ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    // Whitelist updatable fields
    const { status, paidDate, notes } = req.body;
    if (status !== undefined && !INVOICE_STATUSES.includes(status)) {
      return res.status(422).json({ message: 'Invalid invoice status' });
    }
    const before = await prisma.invoice.findUnique({ where: { id: req.params.id }, select: { status: true } });
    if (!before) return res.status(404).json({ message: 'Invoice not found' });
    const invoice = await prisma.invoice.update({
      where: { id: req.params.id },
      data: {
        ...(status !== undefined && { status }),
        ...(status === 'PAID' && paidDate === undefined && { paidDate: new Date() }),
        ...(paidDate !== undefined && { paidDate: paidDate ? new Date(paidDate) : null }),
        ...(notes !== undefined && { notes }),
      },
    });
    if (status && status !== before.status) {
      publish('invoice.status_changed', { ...invoiceData(invoice), previousStatus: before.status }, ctx(req));
    }
    res.json(invoice);
  } catch (err) { next(err); }
});

module.exports = router;
