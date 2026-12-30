const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const SerialUnit = require('../models/SerialUnit');
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requireAnyPermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, optionalNumber, searchParam, limitParam, emptyToUndefined } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');
const { round2 } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { bumpCacheNamespace } = require('../services/cache');
const logger = require('../utils/logger');
const {
  normalizeSerial,
  normalizeSerialList,
  decorateSerial,
} = require('../utils/serials');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

const idParamsSchema = z.object({ id: objectId });

const serialQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(['all', 'in_stock', 'sold', 'written_off']).optional()),
  warranty: z.preprocess(
    emptyToUndefined,
    z.enum(['all', 'active', 'expiring_soon', 'expired', 'none']).optional()
  ),
  productId: z.preprocess(emptyToUndefined, objectId.optional()),
  search: searchParam,
  limit: limitParam(500, 200),
}).strip();

const receiveSchema = z.object({
  productId: objectId,
  serials: z.array(z.string().trim().min(1, 'Serial number is required').max(120))
    .min(1, 'Add at least one serial number')
    .max(200, 'Receive at most 200 serials at once'),
  costPrice: optionalNumber({ min: 0, message: 'Unit cost must be non-negative' }),
  supplier: z.preprocess(emptyToUndefined, objectId.optional()),
  warrantyMonths: optionalNumber({ int: true, min: 0, max: 120, message: 'Warranty must be 0-120 months' }),
  purchaseReference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
}).strip();

const writeOffSchema = z.object({
  reason: z.string().trim().max(300).optional(),
}).strip();

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = async (req) => {
  await bumpCacheNamespace('products', productCacheScope(req));
};

// GET /api/serials — tenant serial registry with status/warranty filters and counts
router.get(
  '/',
  protect,
  requireModule('serials'),
  requireAnyPermission('products_view', 'inventory', 'serials_manage'),
  validateQuery(serialQuerySchema),
  async (req, res) => {
    try {
      const { status, warranty, productId, search, limit } = req.query;
      const now = new Date();
      const filter = tenantFilter(req.user);
      if (productId) filter.product = productId;
      if (search) {
        const rx = { $regex: escapeRegex(search), $options: 'i' };
        filter.$or = [
          { serial: rx },
          { productName: rx },
          { sku: rx },
          { receiptNumber: rx },
          { customerName: rx },
        ];
      }

      const rawUnits = await SerialUnit.find(filter).sort({ createdAt: -1 }).lean();
      const decorated = (rawUnits || []).map((unit) => decorateSerial(unit, now));

      const counts = {
        total: decorated.length,
        in_stock: decorated.filter((u) => u.status === 'in_stock').length,
        sold: decorated.filter((u) => u.status === 'sold').length,
        written_off: decorated.filter((u) => u.status === 'written_off').length,
        warranty_active: decorated.filter((u) => u.warrantyStatus === 'active').length,
        warranty_expiring_soon: decorated.filter((u) => u.warrantyStatus === 'expiring_soon').length,
        warranty_expired: decorated.filter((u) => u.warrantyStatus === 'expired').length,
      };

      let serials = decorated;
      if (status && status !== 'all') {
        serials = serials.filter((u) => u.status === status);
      }
      if (warranty && warranty !== 'all') {
        if (warranty === 'none') {
          serials = serials.filter((u) => !u.warrantyStatus);
        } else {
          serials = serials.filter((u) => u.warrantyStatus === warranty);
        }
      }
      serials = serials.slice(0, limit);

      res.json({ serials, total: serials.length, counts });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/serials/lookup/:serial — find a serial unit for warranty / history lookup
router.get(
  '/lookup/:serial',
  protect,
  requireModule('serials'),
  requireAnyPermission('products_view', 'inventory', 'serials_manage'),
  async (req, res) => {
    try {
      const serial = normalizeSerial(req.params.serial);
      const unit = serial
        ? await SerialUnit.findOne({ ...tenantFilter(req.user), serial }).lean()
        : null;
      if (!unit) return res.status(404).json({ message: 'Serial number not found' });
      res.json({ serial: decorateSerial(unit) });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/serials/:id — a single serial unit with warranty status
router.get(
  '/:id',
  protect,
  requireModule('serials'),
  requireAnyPermission('products_view', 'inventory', 'serials_manage'),
  validateParams(idParamsSchema),
  async (req, res) => {
    try {
      const unit = await SerialUnit.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).lean();
      if (!unit) return res.status(404).json({ message: 'Serial unit not found' });
      res.json(decorateSerial(unit));
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/serials/receive — register in-stock serial units and increment stock
router.post(
  '/receive',
  protect,
  requireModule('serials'),
  requireAnyPermission('inventory', 'serials_manage'),
  validateBody(receiveSchema),
  async (req, res) => {
    try {
      const { productId, costPrice, supplier, warrantyMonths, purchaseReference, note } = req.body;
      const { serials, duplicates } = normalizeSerialList(req.body.serials);
      if (duplicates.length > 0) {
        return res.status(400).json({ message: `Duplicate serial numbers: ${duplicates.join(', ')}` });
      }
      if (serials.length === 0) {
        return res.status(400).json({ message: 'Add at least one serial number' });
      }

      const now = new Date();
      const created = await withTransaction(async (session) => {
        const product = await Product.findOne({ _id: productId, ...tenantFilter(req.user) }).session(session);
        if (!product) throw routeError(404, 'Product not found');

        const existing = await SerialUnit.find({
          ...tenantFilter(req.user),
          serial: { $in: serials },
        }).session(session).lean();
        if (existing.length > 0) {
          throw routeError(409, `Serial number(s) already registered: ${existing.map((u) => u.serial).join(', ')}`);
        }

        const unitCost = costPrice !== undefined ? round2(costPrice) : round2(Number(product.costPrice) || 0);
        const months = warrantyMonths !== undefined ? warrantyMonths : (Number(product.warrantyMonths) || 0);
        const reference = purchaseReference || 'SRN';
        const docs = serials.map((serial) => ({
          businessId: businessIdOf(req.user),
          branch: req.user.branch,
          product: product._id,
          productName: product.name,
          sku: product.sku || '',
          serial,
          status: 'in_stock',
          costPrice: unitCost,
          supplier: supplier || product.supplier || undefined,
          warrantyMonths: months,
          receivedAt: now,
          receivedBy: req.user._id,
          receivedByName: req.user.name || '',
          purchaseReference: purchaseReference || '',
          notes: note || '',
          history: [{
            status: 'in_stock',
            at: now,
            reference,
            note: note || 'Received into stock',
            by: req.user._id,
            byName: req.user.name || '',
          }],
        }));

        const inserted = await SerialUnit.insertMany(docs, { session, ordered: true });

        const stockBefore = Number(product.stock) || 0;
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          { $inc: { stock: serials.length } },
          { session, new: true }
        );
        if (!updatedProduct) throw routeError(409, 'Product stock changed while receiving. Please retry.');

        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'purchase',
          quantity: serials.length,
          balanceBefore: stockBefore,
          balanceAfter: Number(updatedProduct.stock),
          reference,
          reason: note || `Received ${serials.length} serial unit(s)`,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }], { session });

        return inserted;
      });

      await bumpProductCache(req);
      res.status(201).json({
        serials: (created || []).map((unit) => decorateSerial(unit, now)),
        added: serials.length,
        message: `${serials.length} serial unit(s) received`,
      });
    } catch (error) {
      const statusCode = error.statusCode || (error.code === 11000 ? 409 : 500);
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: statusCode < 500 ? error.message : 'Unable to receive serials',
      });
    }
  }
);

// POST /api/serials/:id/write-off — write off an in-stock serial unit and decrement stock
router.post(
  '/:id/write-off',
  protect,
  requireModule('serials'),
  requireAnyPermission('inventory', 'serials_manage'),
  validateParams(idParamsSchema),
  validateBody(writeOffSchema),
  async (req, res) => {
    try {
      const reason = req.body.reason || 'Written off';

      const updated = await withTransaction(async (session) => {
        const unit = await SerialUnit.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).session(session);
        if (!unit) throw routeError(404, 'Serial unit not found');
        if (unit.status === 'sold') {
          throw routeError(400, 'Sold serial units cannot be written off. Refund or void the sale first.');
        }
        if (unit.status === 'written_off') {
          throw routeError(400, 'Serial unit is already written off.');
        }

        const product = await Product.findOne({ _id: unit.product, ...tenantFilter(req.user) }).session(session);
        if (!product) throw routeError(404, 'Product not found for this serial unit');
        const stockBefore = Number(product.stock) || 0;
        if (stockBefore <= 0) {
          throw routeError(400, `Adjustment exceeds product stock (${stockBefore})`);
        }

        const now = new Date();
        const nextUnit = await SerialUnit.findOneAndUpdate(
          { _id: unit._id, ...tenantFilter(req.user), status: 'in_stock' },
          {
            $set: { status: 'written_off', lastAdjustedAt: now, lastAdjustReason: reason },
            $push: {
              history: {
                status: 'written_off',
                at: now,
                reference: `WO-${unit.serial}`,
                note: reason,
                by: req.user._id,
                byName: req.user.name || '',
              },
            },
          },
          { session, new: true }
        );
        if (!nextUnit) throw routeError(409, 'Serial unit changed while writing off. Please retry.');

        const stockUpdate = await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user), stock: { $gte: 1 } },
          { $inc: { stock: -1 } },
          { session, new: true }
        );
        if (!stockUpdate) throw routeError(409, 'Product stock changed while writing off. Please retry.');

        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'adjustment',
          quantity: -1,
          balanceBefore: stockBefore,
          balanceAfter: Number(stockUpdate.stock),
          reference: `WO-${unit.serial}`,
          reason: `${reason} (${unit.serial})`,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }], { session });

        return nextUnit;
      });

      await bumpProductCache(req);
      res.json({ serial: decorateSerial(updated), message: 'Serial unit written off' });
    } catch (error) {
      const statusCode = error.statusCode || 500;
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: statusCode < 500 ? error.message : 'Unable to write off serial unit',
      });
    }
  }
);

module.exports = router;
