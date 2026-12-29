const express = require('express');
const { z } = require('zod');
const { protect } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { validateBody, validateParams } = require('../middleware/zodValidate');
const { enqueueJob, registerWorker, getJobStatus } = require('../services/jobs');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const logger = require('../utils/logger');

const router = express.Router();

const QUEUE_NAME = 'duka-data-exports';
const paramSchema = z.object({ id: z.string().min(1).max(128) }).strip();

const exportBodySchema = z.object({
  kind: z.enum(['sales', 'products']),
  filters: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    category: z.string().max(100).optional(),
    search: z.string().max(120).optional(),
  }).strip().optional(),
}).strip();

const toCsv = (headers, rows) => {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n');
};

const runExport = async (job) => {
  const { kind, filters = {}, user = {} } = job.data;
  const baseFilter = tenantFilter(user);
  if (kind === 'products') {
    const query = { ...baseFilter };
    if (filters.category) query.category = filters.category;
    if (filters.search) {
      const escaped = filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.name = new RegExp(escaped, 'i');
    }
    const docs = await Product.find(query).sort({ createdAt: -1 }).limit(10000).lean();
    const rows = docs.map((p) => ({
      SKU: p.sku || '', Name: p.name, Category: p.category, Price: p.price,
      Stock: p.stock, Barcode: p.barcode || '',
    }));
    return {
      businessId: user.businessId ? String(user.businessId) : null,
      filename: 'products_export.csv',
      csv: toCsv(['SKU', 'Name', 'Category', 'Price', 'Stock', 'Barcode'], rows),
      count: rows.length,
    };
  }

  const query = { ...baseFilter };
  if (filters.date) {
    const start = new Date(`${filters.date}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    query.createdAt = { $gte: start, $lt: end };
  }
  const docs = await Sale.find(query).sort({ createdAt: -1 }).limit(10000).lean();
  const rows = docs.map((s) => ({
    Receipt: s.receiptNumber, Date: new Date(s.createdAt).toISOString(), Total: s.grandTotal,
    PaymentMethod: s.paymentMethod, Status: s.status, Cashier: s.cashierName || '',
  }));
  return {
    businessId: user.businessId ? String(user.businessId) : null,
    filename: 'sales_export.csv',
    csv: toCsv(['Receipt', 'Date', 'Total', 'PaymentMethod', 'Status', 'Cashier'], rows),
    count: rows.length,
  };
};

let workersRegistered = false;
function registerJobWorkers() {
  if (workersRegistered) return;
  workersRegistered = true;
  registerWorker(QUEUE_NAME, runExport, { concurrency: 2 });
}

router.post('/exports', protect, requirePermission('reports_export'), validateBody(exportBodySchema), async (req, res, next) => {
  try {
    registerJobWorkers();
    const businessId = businessIdOf(req.user);
    const user = { businessId: businessId ? String(businessId) : null, branch: req.user.branch };
    const job = await enqueueJob(QUEUE_NAME, `export-${req.body.kind}`, { ...req.body, user }, { attempts: 2 });
    logger.info('Export job queued', { jobId: job.id, kind: req.body.kind, mode: job.mode, userId: String(req.user._id) });
    res.status(202).json({ jobId: job.id, status: 'queued', mode: job.mode });
  } catch (error) {
    next(error);
  }
});

router.get('/exports/:id', protect, requirePermission('reports_export'), validateParams(paramSchema), async (req, res, next) => {
  try {
    registerJobWorkers();
    const status = await getJobStatus(QUEUE_NAME, req.params.id);
    if (!status) return res.status(404).json({ message: 'Export job not found' });
    const result = status.result;
    const businessId = businessIdOf(req.user);
    const expectedOwner = businessId ? String(businessId) : null;
    if (status.status === 'completed' && result && typeof result.csv === 'string') {
      if ((result.businessId ?? null) !== expectedOwner) {
        return res.status(404).json({ message: 'Export job not found' });
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('X-Export-Count', String(result.count ?? 0));
      return res.status(200).send(result.csv);
    }
    return res.status(200).json({
      jobId: req.params.id,
      status: status.status,
      ...(status.error ? { message: 'Export failed; please retry' } : {}),
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.registerJobWorkers = registerJobWorkers;
