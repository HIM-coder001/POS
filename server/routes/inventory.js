const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
require('../models/Supplier'); // Register Supplier model for populate()
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { toCents, fromCents, multiplyCents } = require('../utils/money');
const { escapeRegex } = require('../utils/pagination');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, requiredNumber, optionalNumber, pageParam, limitParam, searchParam, emptyToUndefined } = require('../validators/common');
const { bumpCacheNamespace } = require('../services/cache');

const movementMeta = (req) => ({
  branch: req.user.branch,
  businessId: businessIdOf(req.user),
  performedBy: req.user._id,
  performedByName: req.user.name,
});

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = (req) => bumpCacheNamespace('products', productCacheScope(req));

const inventoryQuerySchema = z.object({
  page: pageParam(1),
  limit: limitParam(100, 20),
  status: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  search: searchParam,
});

const idParamsSchema = z.object({ id: objectId });
const adjustSchema = z.object({
  adjustment: requiredNumber({ min: -1000000000, max: 1000000000 }),
  reason: z.string().max(300).optional(),
});
const reorderSchema = z.object({
  reorderLevel: requiredNumber({ min: 0 }),
});
const purchaseOrderSchema = z.object({
  productId: objectId,
  quantity: requiredNumber({ min: 0.000001 }),
  supplierId: z.preprocess(emptyToUndefined, objectId.optional()),
  unitCost: optionalNumber({ min: 0 }),
});
const autoReorderSchema = z.object({
  items: z.array(z.object({
    productId: objectId,
    quantity: optionalNumber({ min: 0 }),
  })).min(1, 'Items array is required').max(500),
});

// GET /api/inventory — list all inventory with stock levels
router.get('/', protect, requirePermission('inventory'), requireModule('inventory'), validateQuery(inventoryQuerySchema), async (req, res) => {
  try {
    const { status, search, page, limit } = req.query;
    const baseFilter = tenantFilter(req.user, { isActive: true });
    const query = { ...baseFilter };

    if (search) {
      const safe = escapeRegex(search);
      query.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { sku: { $regex: safe, $options: 'i' } },
        { barcode: { $regex: safe, $options: 'i' } },
      ];
    }
    if (status === 'low') query.$expr = { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$reorderLevel'] }] };
    if (status === 'out') query.stock = 0;
    if (status === 'ok') query.$expr = { $gt: ['$stock', '$reorderLevel'] };

    const total = await Product.countDocuments(query);
    const products = await Product.find(query)
      .populate('supplier', 'name reliabilityScore')
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({ stock: 1 });

    const stats = await Product.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: null,
          totalValue: { $sum: { $multiply: [{ $ifNull: ['$costPrice', 0] }, '$stock'] } },
          retailValue: { $sum: { $multiply: ['$price', '$stock'] } },
          lowStockCount: {
            $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$reorderLevel'] }] }, 1, 0] },
          },
          outOfStockCount: { $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] } },
          totalItems: { $sum: 1 },
        },
      },
    ]);

    res.json({
      products,
      total,
      page,
      pages: Math.ceil(total / limit),
      stats: stats[0] || { totalValue: 0, retailValue: 0, lowStockCount: 0, outOfStockCount: 0, totalItems: 0 },
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/inventory/:id/adjust — stock adjustment
router.put('/:id/adjust', protect, requirePermission('inventory'), requireModule('inventory'), validateParams(idParamsSchema), validateBody(adjustSchema), async (req, res) => {
  try {
    const { adjustment, reason } = req.body;
    const adjustVal = Number(adjustment);
    if (!Number.isFinite(adjustVal) || adjustVal === 0) {
      return res.status(400).json({ message: 'A non-zero numeric adjustment is required' });
    }
    const existing = await Product.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!existing) return res.status(404).json({ message: 'Product not found' });

    const stockFilter = { _id: req.params.id, ...tenantFilter(req.user) };
    if (adjustVal < 0) stockFilter.stock = { $gte: -adjustVal };

    const product = await Product.findOneAndUpdate(
      stockFilter,
      { $inc: { stock: adjustVal } },
      { new: true, runValidators: true }
    );
    if (!product) {
      return res.status(400).json({ message: `Insufficient stock for "${existing.name}". Available: ${existing.stock}` });
    }

    const stockBefore = existing.stock;
    await StockMovement.create({
      product: product._id,
      productName: product.name,
      type: 'adjustment',
      quantity: product.stock - stockBefore,
      balanceBefore: stockBefore,
      balanceAfter: product.stock,
      reason: reason || '',
      ...movementMeta(req),
    });

    await bumpProductCache(req);
    res.json({ message: 'Stock adjusted', product });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/inventory/:id/reorder — update reorder level
router.put('/:id/reorder', protect, requirePermission('inventory'), requireModule('inventory'), validateParams(idParamsSchema), validateBody(reorderSchema), async (req, res) => {
  try {
    const reorderLevel = Number(req.body.reorderLevel);
    if (!Number.isFinite(reorderLevel) || reorderLevel < 0) {
      return res.status(400).json({ message: 'A valid reorder level is required' });
    }
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: { reorderLevel } },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });
    await bumpProductCache(req);
    res.json(product);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// POST /api/inventory/purchase-order
router.post('/purchase-order', protect, requirePermission('inventory'), requireModule('inventory'), validateBody(purchaseOrderSchema), async (req, res) => {
  try {
    const { productId, quantity, supplierId, unitCost } = req.body;
    const qty = Number(quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ message: 'Product and a valid quantity are required' });
    }
    const existing = await Product.findOne({ _id: productId, ...tenantFilter(req.user) });
    if (!existing) return res.status(404).json({ message: 'Product not found' });

    const stockBefore = existing.stock;
    const onHand = Math.max(0, stockBefore);
    const totalQty = onHand + qty;
    const setFields = {};
    if (supplierId) setFields.supplier = supplierId;

    const cost = Number(unitCost);
    if (Number.isFinite(cost) && cost > 0 && totalQty > 0) {
      const weightedCents = Math.round(
        (multiplyCents(toCents(existing.costPrice), onHand) + multiplyCents(toCents(cost), qty)) / totalQty
      );
      setFields.costPrice = fromCents(weightedCents);
    }

    const product = await Product.findOneAndUpdate(
      { _id: productId, ...tenantFilter(req.user) },
      { $inc: { stock: qty }, ...(Object.keys(setFields).length ? { $set: setFields } : {}) },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const poReference = 'PO-' + Date.now();
    await StockMovement.create({
      product: product._id,
      productName: product.name,
      type: 'purchase',
      quantity: qty,
      balanceBefore: stockBefore,
      balanceAfter: product.stock,
      reference: poReference,
      ...movementMeta(req),
    });

    await bumpProductCache(req);
    res.json({ message: `Purchase order completed successfully. Added ${qty} units to ${product.name}.`, product });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/inventory/reorder-queue — products that need restocking
router.get('/reorder-queue', protect, requirePermission('inventory'), requireModule('inventory'), async (req, res) => {
  try {
    const items = await Product.find(tenantFilter(req.user, {
      isActive: true,
      $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
    }))
      .populate('supplier', 'name phone email')
      .sort({ stock: 1 })
      .select('name sku category stock reorderLevel costPrice price image supplier branch');

    const outOfStock = items.filter((p) => p.stock === 0);
    const lowStock = items.filter((p) => p.stock > 0);

    res.json({
      total: items.length,
      outOfStock: outOfStock.length,
      lowStock: lowStock.length,
      items,
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/inventory/auto-reorder — create purchase orders for all flagged products
router.post('/auto-reorder', protect, requirePermission('inventory'), requireModule('inventory'), validateBody(autoReorderSchema), async (req, res) => {
  try {
    const { items } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Items array is required' });
    }

    const results = [];
    const errors = [];

    for (const { productId, quantity } of items) {
      try {
        const existing = await Product.findOne({ _id: productId, ...tenantFilter(req.user) });
        if (!existing) { errors.push({ productId, error: 'Not found' }); continue; }

        const qty = Number(quantity) || (existing.reorderLevel * 2);
        if (qty <= 0) { errors.push({ productId, error: 'Invalid quantity' }); continue; }

        const updated = await Product.findOneAndUpdate(
          { _id: productId, ...tenantFilter(req.user) },
          { $inc: { stock: qty } },
          { new: true }
        );
        if (!updated) { errors.push({ productId, error: 'Product not found' }); continue; }

        const poReference = 'AUTO-PO-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        await StockMovement.create({
          product: updated._id,
          productName: updated.name,
          type: 'purchase',
          quantity: qty,
          balanceBefore: existing.stock,
          balanceAfter: updated.stock,
          reference: poReference,
          reason: 'Auto-reorder',
          ...movementMeta(req),
        });

        results.push({ productId, name: updated.name, added: qty, newStock: updated.stock, reference: poReference });
      } catch (err) {
        errors.push({ productId, error: err.message });
      }
    }

    if (results.length) await bumpProductCache(req);
    res.json({
      message: `Auto-reorder completed: ${results.length} restocked, ${errors.length} failed.`,
      restocked: results,
      errors,
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
