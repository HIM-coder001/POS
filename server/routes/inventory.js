const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
require('../models/Supplier'); // Register Supplier model for populate()
const StockMovement = require('../models/StockMovement');
const { protect, adminOnly } = require('../middleware/auth');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const movementMeta = (req) => ({
  branch: req.user.branch,
  businessId: businessIdOf(req.user),
  performedBy: req.user._id,
  performedByName: req.user.name,
});

// GET /api/inventory — list all inventory with stock levels
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const { status, search } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const baseFilter = tenantFilter(req.user, { isActive: true });
    const query = { ...baseFilter };

    if (search) {
      const safe = escapeRegex(search);
      query.$or = [
        { name:    { $regex: safe, $options: 'i' } },
        { sku:     { $regex: safe, $options: 'i' } },
        { barcode: { $regex: safe, $options: 'i' } },
      ];
    }
    if (status === 'low') query.$expr = { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$reorderLevel'] }] };
    if (status === 'out') query.stock = 0;
    if (status === 'ok')  query.$expr = { $gt: ['$stock', '$reorderLevel'] };

    const total = await Product.countDocuments(query);
    const products = await Product.find(query)
      .populate('supplier', 'name reliabilityScore')
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({ stock: 1 }); // lowest stock first

    // Summary stats (stock valued at cost price)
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
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/inventory/:id/adjust — stock adjustment
router.put('/:id/adjust', protect, adminOnly, async (req, res) => {
  try {
    const { adjustment, reason } = req.body;
    const adjustVal = Number(adjustment);
    if (!Number.isFinite(adjustVal) || adjustVal === 0) {
      return res.status(400).json({ message: 'A non-zero numeric adjustment is required' });
    }
    const product = await Product.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const stockBefore = product.stock;
    product.stock = Math.max(0, product.stock + adjustVal);
    await product.save();

    await StockMovement.create({
      product: product._id,
      productName: product.name,
      type: 'adjustment',
      quantity: product.stock - stockBefore, // actual delta after clamping at 0
      balanceBefore: stockBefore,
      balanceAfter: product.stock,
      reason: reason || '',
      ...movementMeta(req),
    });

    res.json({ message: 'Stock adjusted', product });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/inventory/:id/reorder — update reorder level
router.put('/:id/reorder', protect, adminOnly, async (req, res) => {
  try {
    const reorderLevel = Number(req.body.reorderLevel);
    if (!Number.isFinite(reorderLevel) || reorderLevel < 0) {
      return res.status(400).json({ message: 'A valid reorder level is required' });
    }
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { reorderLevel },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// POST /api/inventory/purchase-order
router.post('/purchase-order', protect, adminOnly, async (req, res) => {
  try {
    const { productId, quantity, supplierId, unitCost } = req.body;
    const qty = Number(quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ message: 'Product and a valid quantity are required' });
    }
    const product = await Product.findOne({ _id: productId, ...tenantFilter(req.user) });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const stockBefore = product.stock;
    product.stock += qty;
    if (supplierId) {
      product.supplier = supplierId;
    }
    const cost = Number(unitCost);
    if (Number.isFinite(cost) && cost > 0) {
      const onHand = Math.max(0, stockBefore);
      const totalQty = onHand + qty;
      product.costPrice = totalQty > 0
        ? round2(((Number(product.costPrice) || 0) * onHand + cost * qty) / totalQty)
        : round2(cost);
    }
    await product.save();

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

    res.json({ message: `Purchase order completed successfully. Added ${qty} units to ${product.name}.`, product });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/inventory/reorder-queue — products that need restocking
router.get('/reorder-queue', protect, adminOnly, async (req, res) => {
  try {
    const items = await Product.find(tenantFilter(req.user, {
      isActive: true,
      $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
    }))
      .populate('supplier', 'name phone email')
      .sort({ stock: 1 })
      .select('name sku category stock reorderLevel costPrice price image supplier branch');

    const outOfStock = items.filter(p => p.stock === 0);
    const lowStock   = items.filter(p => p.stock > 0);

    res.json({
      total:      items.length,
      outOfStock: outOfStock.length,
      lowStock:   lowStock.length,
      items,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/inventory/auto-reorder — create purchase orders for all flagged products
router.post('/auto-reorder', protect, adminOnly, async (req, res) => {
  try {
    const { items } = req.body; // [{ productId, quantity }]
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Items array is required' });
    }

    const results = [];
    const errors  = [];

    for (const { productId, quantity } of items) {
      try {
        const product = await Product.findOne({ _id: productId, ...tenantFilter(req.user) });
        if (!product) { errors.push({ productId, error: 'Not found' }); continue; }

        const qty = Number(quantity) || (product.reorderLevel * 2);
        if (qty <= 0) { errors.push({ productId, error: 'Invalid quantity' }); continue; }

        const stockBefore = product.stock;
        product.stock += qty;
        await product.save();

        const poReference = 'AUTO-PO-' + Date.now() + '-' + Math.random().toString(36).slice(2,6).toUpperCase();
        await StockMovement.create({
          product:         product._id,
          productName:     product.name,
          type:            'purchase',
          quantity:        qty,
          balanceBefore:   stockBefore,
          balanceAfter:    product.stock,
          reference:       poReference,
          reason:          'Auto-reorder',
          ...movementMeta(req),
        });

        results.push({ productId, name: product.name, added: qty, newStock: product.stock, reference: poReference });
      } catch (err) {
        errors.push({ productId, error: err.message });
      }
    }

    res.json({
      message:   `Auto-reorder completed: ${results.length} restocked, ${errors.length} failed.`,
      restocked: results,
      errors,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
