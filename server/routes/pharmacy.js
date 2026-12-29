const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const PharmacyBatch = require('../models/PharmacyBatch');
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requireAnyPermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, requiredNumber, optionalNumber, searchParam, limitParam, emptyToUndefined } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');
const { round2 } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { bumpCacheNamespace } = require('../services/cache');
const logger = require('../utils/logger');
const {
  MS_PER_DAY,
  EXPIRY_ALERT_DAYS,
  startOfUtcDay,
  parseUtcDateOnly,
  getBatchStatus,
  decorateBatch,
} = require('../utils/pharmacy');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

const idParamsSchema = z.object({ id: objectId });

const expiryDateSchema = z.string().trim().min(1, 'Expiry date is required').max(40)
  .regex(/^\d{4}-\d{2}-\d{2}/, 'Expiry date must be YYYY-MM-DD')
  .refine((value) => parseUtcDateOnly(value) !== null, 'Invalid expiry date');

const receiveBatchSchema = z.object({
  productId: objectId,
  batchNumber: z.string().trim().min(1, 'Batch number is required').max(100),
  quantity: requiredNumber({ int: true, min: 1, message: 'Quantity must be an integer of at least 1' }),
  expiryDate: expiryDateSchema,
  costPrice: optionalNumber({ min: 0, message: 'Unit cost must be non-negative' }),
  supplier: z.preprocess(emptyToUndefined, objectId.optional()),
  note: z.string().trim().max(300).optional(),
}).strip();

const adjustBatchSchema = z.object({
  quantity: requiredNumber({ int: true, message: 'Adjustment must be a whole number' })
    .refine((value) => value !== 0, 'Adjustment quantity cannot be zero'),
  reason: z.string().trim().max(300).optional(),
}).strip();

const medicineQuerySchema = z.object({
  search: searchParam,
  filter: z.preprocess(
    emptyToUndefined,
    z.enum(['all', 'low_stock', 'out_of_stock', 'expiring', 'expired', 'rx']).optional()
  ),
}).strip();

const batchQuerySchema = z.object({
  productId: z.preprocess(emptyToUndefined, objectId.optional()),
  status: z.preprocess(
    emptyToUndefined,
    z.enum(['all', 'active', 'expired', 'expiring_soon', 'ok', 'depleted']).optional()
  ),
  search: searchParam,
  limit: limitParam(500, 200),
}).strip();

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = async (req) => {
  await bumpCacheNamespace('products', productCacheScope(req));
};

function batchSummaryMap(batches, now) {
  const byProduct = new Map();
  for (const raw of batches) {
    const productId = String(raw.product?._id || raw.product);
    const quantity = Number(raw.quantity) || 0;
    const status = getBatchStatus(raw, now);
    let summary = byProduct.get(productId);
    if (!summary) {
      summary = {
        batchCount: 0,
        batchQuantity: 0,
        expiringSoonQuantity: 0,
        expiredQuantity: 0,
        nextExpiryDate: null,
      };
      byProduct.set(productId, summary);
    }
    summary.batchCount += 1;
    summary.batchQuantity += quantity;
    if (status === 'expired') {
      summary.expiredQuantity += quantity;
    } else if (status === 'expiring_soon') {
      summary.expiringSoonQuantity += quantity;
    }
    if (status !== 'expired' && raw.expiryDate) {
      const expiry = new Date(raw.expiryDate);
      if (!summary.nextExpiryDate || expiry < summary.nextExpiryDate) {
        summary.nextExpiryDate = expiry;
      }
    }
  }
  return byProduct;
}

function decorateMedicine(product, summary) {
  const stock = Number(product.stock) || 0;
  const reorderLevel = Number(product.reorderLevel ?? 10);
  const base = summary || {
    batchCount: 0,
    batchQuantity: 0,
    expiringSoonQuantity: 0,
    expiredQuantity: 0,
    nextExpiryDate: null,
  };
  return {
    ...product,
    requiresPrescription: product.requiresPrescription === true,
    batchCount: base.batchCount,
    batchQuantity: base.batchQuantity,
    expiringSoonQuantity: base.expiringSoonQuantity,
    expiredQuantity: base.expiredQuantity,
    nextExpiryDate: base.nextExpiryDate,
    lowStock: stock > 0 && stock <= reorderLevel,
    outOfStock: stock <= 0,
    hasExpiringSoon: base.expiringSoonQuantity > 0,
    hasExpired: base.expiredQuantity > 0,
  };
}

// GET /api/pharmacy/medicines — medicines with batch/expiry summaries
router.get(
  '/medicines',
  protect,
  requireModule('pharmacy'),
  requireAnyPermission('products_view', 'pharmacy_dispense'),
  validateQuery(medicineQuerySchema),
  async (req, res) => {
    try {
      const { search, filter } = req.query;
      const now = new Date();
      const [products, batches] = await Promise.all([
        Product.find(tenantFilter(req.user, { isActive: true })).sort({ name: 1 }).lean(),
        PharmacyBatch.find(tenantFilter(req.user, { quantity: { $gt: 0 } })).sort({ expiryDate: 1 }).lean(),
      ]);

      const summaries = batchSummaryMap(batches || [], now);
      const allMedicines = (products || []).map((product) =>
        decorateMedicine(product, summaries.get(String(product._id)))
      );

      const stats = {
        totalMedicines: allMedicines.length,
        prescriptionRequired: allMedicines.filter((m) => m.requiresPrescription).length,
        lowStock: allMedicines.filter((m) => m.lowStock).length,
        outOfStock: allMedicines.filter((m) => m.outOfStock).length,
        expiringBatches: (batches || []).filter((b) => getBatchStatus(b, now) === 'expiring_soon').length,
        expiredBatches: (batches || []).filter((b) => getBatchStatus(b, now) === 'expired').length,
      };

      let medicines = allMedicines;
      if (search) {
        const needle = search.toLowerCase();
        medicines = medicines.filter((m) =>
          [m.name, m.sku, m.barcode, m.category]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle))
        );
      }
      if (filter === 'low_stock') medicines = medicines.filter((m) => m.lowStock);
      else if (filter === 'out_of_stock') medicines = medicines.filter((m) => m.outOfStock);
      else if (filter === 'expiring') medicines = medicines.filter((m) => m.hasExpiringSoon);
      else if (filter === 'expired') medicines = medicines.filter((m) => m.hasExpired);
      else if (filter === 'rx') medicines = medicines.filter((m) => m.requiresPrescription);

      res.json({ medicines, total: medicines.length, stats });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/pharmacy/batches — batch list with computed expiry status
router.get(
  '/batches',
  protect,
  requireModule('pharmacy'),
  requireAnyPermission('products_view', 'inventory', 'pharmacy_dispense'),
  validateQuery(batchQuerySchema),
  async (req, res) => {
    try {
      const { productId, status, search, limit } = req.query;
      const now = new Date();
      const filter = tenantFilter(req.user);
      if (productId) filter.product = productId;
      if (search) {
        const rx = { $regex: escapeRegex(search), $options: 'i' };
        filter.$or = [{ batchNumber: rx }, { productName: rx }];
      }

      const rawBatches = await PharmacyBatch.find(filter).sort({ expiryDate: 1, createdAt: 1 }).lean();
      const decorated = (rawBatches || []).map((batch) => decorateBatch(batch, now));

      const counts = {
        total: decorated.length,
        expired: decorated.filter((b) => b.status === 'expired').length,
        expiring_soon: decorated.filter((b) => b.status === 'expiring_soon').length,
        ok: decorated.filter((b) => b.status === 'ok').length,
        depleted: decorated.filter((b) => b.status === 'depleted').length,
      };

      let batches = decorated;
      if (status === 'active') {
        batches = batches.filter((b) => b.status === 'expiring_soon' || b.status === 'ok');
      } else if (status && status !== 'all') {
        batches = batches.filter((b) => b.status === status);
      }
      batches = batches.slice(0, limit);

      res.json({ batches, total: batches.length, counts });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/pharmacy/alerts — low-stock, out-of-stock and expiry alerts
router.get(
  '/alerts',
  protect,
  requireModule('pharmacy'),
  requireAnyPermission('products_view', 'inventory', 'pharmacy_dispense'),
  async (req, res) => {
    try {
      const now = new Date();
      const [products, batches] = await Promise.all([
        Product.find(tenantFilter(req.user, { isActive: true })).sort({ stock: 1 }).lean(),
        PharmacyBatch.find(tenantFilter(req.user, { quantity: { $gt: 0 } })).sort({ expiryDate: 1 }).lean(),
      ]);

      const lowStock = [];
      const outOfStock = [];
      for (const product of products || []) {
        const stock = Number(product.stock) || 0;
        const reorderLevel = Number(product.reorderLevel ?? 10);
        const entry = {
          ...product,
          requiresPrescription: product.requiresPrescription === true,
          stockStatus: stock <= 0 ? 'out_of_stock' : stock <= reorderLevel ? 'low_stock' : 'in_stock',
        };
        if (stock <= 0) outOfStock.push(entry);
        else if (stock <= reorderLevel) lowStock.push(entry);
      }

      const decorated = (batches || []).map((batch) => decorateBatch(batch, now));
      const expiringSoon = decorated.filter((b) => b.status === 'expiring_soon');
      const expired = decorated.filter((b) => b.status === 'expired');

      res.json({
        generatedAt: now.toISOString(),
        windowDays: EXPIRY_ALERT_DAYS,
        summary: {
          lowStock: lowStock.length,
          outOfStock: outOfStock.length,
          expiringSoon: expiringSoon.length,
          expired: expired.length,
        },
        lowStock,
        outOfStock,
        expiringSoon,
        expired,
      });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/pharmacy/batches — receive a batch (creates or merges same lot)
router.post(
  '/batches',
  protect,
  requireModule('pharmacy'),
  requireAnyPermission('inventory', 'pharmacy_dispense'),
  validateBody(receiveBatchSchema),
  async (req, res) => {
    try {
      const { productId, batchNumber, quantity, costPrice, supplier, note } = req.body;
      const expiryDate = parseUtcDateOnly(req.body.expiryDate);
      const today = startOfUtcDay();
      if (expiryDate < today) {
        return res.status(400).json({ message: 'Cannot receive a batch that is already expired' });
      }

      const result = await withTransaction(async (session) => {
        const product = await Product.findOne({ _id: productId, ...tenantFilter(req.user) }).session(session);
        if (!product) throw routeError(404, 'Product not found');

        const unitCost = costPrice !== undefined
          ? round2(costPrice)
          : round2(Number(product.costPrice) || 0);

        let batch = await PharmacyBatch.findOne({
          product: product._id,
          batchNumber,
          expiryDate,
          ...tenantFilter(req.user),
        }).session(session);

        let merged = false;
        if (batch) {
          merged = true;
          const prevQuantity = Number(batch.quantity) || 0;
          const prevCost = Number(batch.costPrice) || 0;
          const nextQuantity = prevQuantity + quantity;
          const nextCost = costPrice !== undefined && nextQuantity > 0
            ? round2((prevQuantity * prevCost + quantity * unitCost) / nextQuantity)
            : prevCost;

          batch = await PharmacyBatch.findOneAndUpdate(
            { _id: batch._id, ...tenantFilter(req.user) },
            {
              $inc: { quantity, initialQuantity: quantity },
              $set: {
                costPrice: nextCost,
                lastAdjustedAt: new Date(),
                lastAdjustReason: 'Batch received',
              },
            },
            { session, new: true }
          );
          if (!batch) throw routeError(409, 'Batch changed while receiving. Please retry.');
        } else {
          const [created] = await PharmacyBatch.create([{
            businessId: businessIdOf(req.user),
            branch: req.user.branch,
            product: product._id,
            productName: product.name,
            batchNumber,
            quantity,
            initialQuantity: quantity,
            expiryDate,
            costPrice: unitCost,
            supplier: supplier || product.supplier || undefined,
            receivedBy: req.user._id,
            receivedByName: req.user.name || '',
          }], { session });
          batch = created;
        }

        const stockBefore = Number(product.stock) || 0;
        const stockUpdate = await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          { $inc: { stock: quantity } },
          { session, new: true }
        );
        if (!stockUpdate) throw routeError(409, 'Product stock changed while receiving. Please retry.');

        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'purchase',
          quantity,
          balanceBefore: stockBefore,
          balanceAfter: Number(stockUpdate.stock),
          reference: `GRN-${batchNumber}`,
          reason: note || `Batch ${batchNumber} received`,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }], { session });

        return { batch, merged };
      });

      await bumpProductCache(req);
      res.status(201).json({
        batch: decorateBatch(result.batch),
        merged: result.merged,
        message: result.merged ? 'Batch quantity updated' : 'Batch received',
      });
    } catch (error) {
      const statusCode = error.statusCode || (error.code === 11000 ? 409 : 500);
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: statusCode < 500 ? error.message : 'Unable to receive batch',
      });
    }
  }
);

// POST /api/pharmacy/batches/:id/adjust — manual stock adjustment or write-off
router.post(
  '/batches/:id/adjust',
  protect,
  requireModule('pharmacy'),
  requireAnyPermission('inventory', 'pharmacy_dispense'),
  validateParams(idParamsSchema),
  validateBody(adjustBatchSchema),
  async (req, res) => {
    try {
      const delta = req.body.quantity;
      const reason = req.body.reason || 'Stock adjustment';

      const updatedBatch = await withTransaction(async (session) => {
        const batch = await PharmacyBatch.findOne({
          _id: req.params.id,
          ...tenantFilter(req.user),
        }).session(session);
        if (!batch) throw routeError(404, 'Batch not found');
        if (delta < 0 && (Number(batch.quantity) || 0) + delta < 0) {
          throw routeError(400, `Adjustment exceeds batch quantity (${Number(batch.quantity) || 0})`);
        }

        const product = await Product.findOne({
          _id: batch.product,
          ...tenantFilter(req.user),
        }).session(session);
        if (!product) throw routeError(404, 'Product not found for this batch');
        const stockBefore = Number(product.stock) || 0;
        if (delta < 0 && stockBefore + delta < 0) {
          throw routeError(400, `Adjustment exceeds product stock (${stockBefore})`);
        }

        const batchFilter = { _id: batch._id, ...tenantFilter(req.user) };
        if (delta < 0) batchFilter.quantity = { $gte: -delta };
        const nextBatch = await PharmacyBatch.findOneAndUpdate(
          batchFilter,
          {
            $inc: { quantity: delta },
            $set: { lastAdjustedAt: new Date(), lastAdjustReason: reason },
          },
          { session, new: true }
        );
        if (!nextBatch) throw routeError(409, 'Batch quantity changed while adjusting. Please retry.');

        const productFilter = { _id: product._id, ...tenantFilter(req.user) };
        if (delta < 0) productFilter.stock = { $gte: -delta };
        const stockUpdate = await Product.findOneAndUpdate(
          productFilter,
          { $inc: { stock: delta } },
          { session, new: true }
        );
        if (!stockUpdate) throw routeError(409, 'Product stock changed while adjusting. Please retry.');

        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'adjustment',
          quantity: delta,
          balanceBefore: stockBefore,
          balanceAfter: Number(stockUpdate.stock),
          reference: `ADJ-${batch.batchNumber}`,
          reason: `${reason} (${batch.batchNumber})`,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }], { session });

        return nextBatch;
      });

      await bumpProductCache(req);
      res.json({ batch: decorateBatch(updatedBatch), message: 'Batch adjusted' });
    } catch (error) {
      const statusCode = error.statusCode || 500;
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: statusCode < 500 ? error.message : 'Unable to adjust batch',
      });
    }
  }
);

module.exports = router;
