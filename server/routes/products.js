const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
require('../models/Supplier'); // Register Supplier model for populate()
const { protect, adminOnly } = require('../middleware/auth');
const BusinessSetting = require('../models/BusinessSetting');
const { getPlanLimit } = require('../config/subscriptions');
const { tenantFilter, businessIdOf } = require('../utils/tenant');

const PRODUCT_FIELDS = [
  'name', 'category', 'price', 'costPrice', 'image', 'unit', 'vatApplicable',
  'reorderLevel', 'supplier', 'barcode',
];

const pickProductFields = (source) => PRODUCT_FIELDS.reduce((result, field) => {
  if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
  return result;
}, {});

const duplicateMessage = (err) => {
  if (err && err.code === 11000) {
    return { status: 409, message: 'A product with this SKU or barcode already exists in this branch.' };
  }
  return null;
};

async function ensureProductSeatAvailable(req, additional = 1) {
  const businessId = businessIdOf(req.user);
  const settings = await BusinessSetting.findOne({ businessId, branch: req.user.branch })
    .select('subscriptionPlan subscriptionStatus');
  const planKey = settings?.subscriptionPlan;
  const activeStatus = settings?.subscriptionStatus;
  if (!planKey || activeStatus !== 'active') return;

  const limit = getPlanLimit(planKey, 'products');
  if (limit === Infinity || limit === null) return;

  const activeProducts = await Product.countDocuments({
    businessId,
    branch: req.user.branch,
    isActive: true,
  });
  if (activeProducts + additional > limit) {
    const err = new Error(`Your ${planKey} plan allows up to ${limit.toLocaleString()} active products. Upgrade to add more products.`);
    err.statusCode = 403;
    throw err;
  }
}

// GET /api/products — list all with search & filter
router.get('/', protect, async (req, res) => {
  try {
    const { search, category, status } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const query = tenantFilter(req.user, { isActive: true });

    if (search) {
      query.$or = [
          { name: { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
          { sku: { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
          { barcode: { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
      ];
    }
    if (category) query.category = category;
    if (status === 'low_stock') query.$expr = { $lte: ['$stock', '$reorderLevel'] };
    if (status === 'out_of_stock') query.stock = 0;
    if (status === 'in_stock') query.$expr = { $gt: ['$stock', '$reorderLevel'] };

    const total = await Product.countDocuments(query);
    const products = await Product.find(query)
      .populate('supplier', 'name')
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({ createdAt: -1 });

    res.json({ products, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/products/scan/:code — barcode / SKU / productId lookup for POS scanner
// Returns full product details + current stock status
// Priority: barcode (exact) → SKU (exact) → productId (exact)
router.get('/scan/:code', protect, async (req, res) => {
  try {
    const code = req.params.code.trim();
    if (!code) return res.status(400).json({ message: 'Scan code is required' });

    // Try exact matches in priority order
    const product = await Product.findOne(tenantFilter(req.user, {
      isActive: true,
      $or: [
        { barcode:   code              },
        { sku:       code.toUpperCase() },
        { productId: code              },
      ],
    })).populate('supplier', 'name');

    if (!product) {
      return res.status(404).json({
        message: `No product found for code: ${code}`,
        code,
      });
    }

    // Return structured response so the frontend knows what matched
    res.json({
      product: {
        _id:         product._id,
        productId:   product.productId,
        sku:         product.sku,
        barcode:     product.barcode,
        name:        product.name,
        category:    product.category,
        price:       product.price,
        costPrice:   product.costPrice,
        stock:       product.stock,
        reorderLevel:product.reorderLevel,
        unit:        product.unit,
        image:       product.image,
        vatApplicable:product.vatApplicable,
        stockStatus: product.stockStatus,
        supplier:    product.supplier,
        branch:      product.branch,
      },
      matchedBy: code === product.barcode ? 'barcode'
               : code.toUpperCase() === product.sku ? 'sku'
               : 'productId',
      inStock:   product.stock > 0,
      stock:     product.stock,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/products/low-stock — items at or below reorder level
router.get('/low-stock', protect, async (req, res) => {
  try {
    const items = await Product.find(tenantFilter(req.user, {
      isActive: true,
      $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
    })).sort({ stock: 1 }).limit(50).select('name sku stock reorderLevel category image');
    res.json(items);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/products/:id
router.get('/:id', protect, async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).populate('supplier', 'name');
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/products
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    await ensureProductSeatAvailable(req, 1);
    const product = await Product.create({
      ...pickProductFields(req.body),
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
    });
    res.status(201).json(product);
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || error.statusCode || 400).json({ message: dup?.message || error.message });
  }
});

// POST /api/products/bulk-import
router.post('/bulk-import', protect, adminOnly, async (req, res) => {
  try {
    const { products } = req.body;
    if (!products || !Array.isArray(products) || products.length === 0) {
      return res.status(400).json({ message: 'A list of products is required for bulk import' });
    }
    if (products.length > 500) {
      return res.status(400).json({ message: 'Bulk import is limited to 500 products per request' });
    }
    await ensureProductSeatAvailable(req, products.length);
    const inserted = [];
    try {
      for (const product of products) {
        // Create one at a time so the atomic productId/SKU hooks run per row.
        // eslint-disable-next-line no-await-in-loop
        inserted.push(await Product.create({
          ...pickProductFields(product),
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }));
      }
    } catch (err) {
      // Roll back rows created earlier in this batch so imports are all-or-nothing.
      if (inserted.length > 0) {
        await Product.deleteMany({ _id: { $in: inserted.map((p) => p._id) } }).catch(() => {});
      }
      throw err;
    }
    res.status(201).json({ message: `Successfully imported ${inserted.length} products`, products: inserted });
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || error.statusCode || 400).json({ message: dup?.message || error.message });
  }
});


// PUT /api/products/:id
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: pickProductFields(req.body) },
      { new: true, runValidators: true },
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || 400).json({ message: dup?.message || error.message });
  }
});

// DELETE /api/products/:id (soft delete)
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: { isActive: false } },
    );
    res.json({ message: 'Product removed' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
