const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const ProductVariant = require('../models/ProductVariant');
require('../models/Supplier'); // Register Supplier model for populate()
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requirePermission, requireAnyPermission, requireModule } = require('../middleware/permissions');
const BusinessSetting = require('../models/BusinessSetting');
const { getPlanLimit } = require('../config/subscriptions');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, requiredNumber, optionalNumber, boolish, pageParam, limitParam, cursorParam, searchParam, emptyToUndefined } = require('../validators/common');
const { cursorCondition, decodeCursor, encodeCursor, escapeRegex } = require('../utils/pagination');
const { cacheAside, bumpCacheNamespace } = require('../services/cache');
const { wholesaleTiersInput } = require('../validators/wholesale');
const { bulkUnitsInput } = require('../validators/bulkUnits');
const { lookupProductByBarcode } = require('../services/productLookup');
const logger = require('../utils/logger');

const PRODUCT_FIELDS = [
  'name', 'brand', 'category', 'price', 'costPrice', 'image', 'imagePublicId', 'unit', 'vatApplicable',
  'requiresPrescription', 'ageRestricted', 'trackSerials', 'warrantyMonths', 'hasVariants', 'wholesaleTiers', 'bulkUnits', 'reorderLevel',
  'supplier', 'barcode', 'sku', 'stock',
];

const pickProductFields = (source) => PRODUCT_FIELDS.reduce((result, field) => {
  if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
  return result;
}, {});

const optionalText = (max) => z.string().trim().max(max).optional();
const productFieldsSchema = {
  name: z.string().trim().min(1, 'Name is required').max(200),
  brand: optionalText(100),
  category: z.string().trim().min(1, 'Category is required').max(100),
  price: requiredNumber({ min: 0, message: 'Price must be non-negative' }),
  costPrice: optionalNumber({ min: 0, message: 'Cost price must be non-negative' }),
  image: optionalText(2000),
  imagePublicId: optionalText(300),
  unit: optionalText(50),
  vatApplicable: boolish.optional(),
  requiresPrescription: boolish.optional(),
  ageRestricted: boolish.optional(),
  trackSerials: boolish.optional(),
  warrantyMonths: optionalNumber({ int: true, min: 0, max: 120, message: 'Warranty must be 0-120 months' }),
  hasVariants: boolish.optional(),
  wholesaleTiers: wholesaleTiersInput.optional(),
  bulkUnits: bulkUnitsInput.optional(),
  reorderLevel: optionalNumber({ min: 0, message: 'Reorder level must be non-negative' }),
  supplier: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  barcode: optionalText(100),
  sku: optionalText(100),
  stock: optionalNumber({ min: 0, message: 'Stock must be non-negative' }),
};

const createProductSchema = z.object({
  ...productFieldsSchema,
  name: productFieldsSchema.name,
  category: productFieldsSchema.category,
  price: productFieldsSchema.price,
});
const updateProductSchema = z.object(productFieldsSchema).partial();
const idParamsSchema = z.object({ id: objectId });
const productQuerySchema = z.object({
  page: pageParam(1),
  limit: limitParam(1000, 20),
  cursor: cursorParam,
  search: searchParam,
  category: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.string().trim().max(40).optional()),
});

const duplicateMessage = (err) => {
  if (err && (err.code === 11000 || err.code === 11001)) {
    return { status: 409, message: 'A product with this SKU or barcode already exists in this branch.' };
  }
  return null;
};

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = async (req) => {
  await bumpCacheNamespace('products', productCacheScope(req));
};

async function recordOpeningStock(req, product) {
  const openingStock = Number(product.stock) || 0;
  if (openingStock <= 0) return;
  try {
    await StockMovement.create({
      product: product._id,
      productName: product.name,
      type: 'adjustment',
      quantity: openingStock,
      balanceBefore: 0,
      balanceAfter: openingStock,
      reason: 'Opening stock',
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
      performedBy: req.user._id,
      performedByName: req.user.name,
    });
  } catch (err) {
    // Product creation is intentionally non-transactional (works on standalone MongoDB).
    logger.warn(`Opening stock movement failed for product ${product._id}: ${err.message}`);
  }
}

async function ensureProductSeatAvailable(req, additional = 1) {
  const businessId = businessIdOf(req.user);
  const settings = await BusinessSetting.findOne({ businessId, branch: req.user.branch })
    .select('subscriptionPlan subscriptionStatus');
  const planKey = settings?.subscriptionPlan;
  const activeStatus = settings?.subscriptionStatus;

  if (!planKey || !['active', 'trialing'].includes(activeStatus)) return;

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
router.get('/', protect, requireModule('products'), requireAnyPermission('products_view', 'pos', 'inventory'), validateQuery(productQuerySchema), async (req, res) => {
  try {
    const { search, category, status, page, limit, cursor } = req.query;
    if (cursor && !decodeCursor(cursor)) {
      return res.status(400).json({ message: 'Invalid cursor' });
    }

    const scope = productCacheScope(req);
    const normalizedQuery = {
      search: search || null,
      category: category || null,
      status: status || null,
      page,
      limit,
      cursor: cursor || null,
    };

    const payload = await cacheAside('products', scope, { query: normalizedQuery }, 30, async () => {
      let filter = tenantFilter(req.user, { isActive: true });

      if (search) {
        const rx = { $regex: escapeRegex(search), $options: 'i' };
        filter.$or = [{ name: rx }, { sku: rx }, { barcode: rx }];
      }
      if (category) filter.category = category;
      if (status === 'low_stock') filter.$expr = { $lte: ['$stock', '$reorderLevel'] };
      if (status === 'out_of_stock') filter.stock = 0;
      if (status === 'in_stock') filter.$expr = { $gt: ['$stock', '$reorderLevel'] };
      if (status === 'inactive') filter.isActive = false;
      if (status === 'active') filter.isActive = true;

      if (cursor) filter = { $and: [filter, cursorCondition(decodeCursor(cursor))] };

      const total = await Product.countDocuments(filter);
      let query = Product.find(filter).populate('supplier', 'name');
      let products;
      let hasMore;
      let nextCursor;

      if (cursor) {
        const fetched = await query
          .sort({ createdAt: -1, _id: -1 })
          .limit(limit + 1)
          .lean();
        hasMore = fetched.length > limit;
        products = fetched.slice(0, limit);
        nextCursor = hasMore && products.length ? encodeCursor(products[products.length - 1]) : null;
      } else {
        products = await query
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit);
        hasMore = page < Math.ceil(total / limit);
        nextCursor = hasMore && products.length ? encodeCursor(products[products.length - 1]) : null;
      }

      return {
        products,
        total,
        page,
        pages: Math.ceil(total / limit),
        nextCursor,
        hasMore,
      };
    });

    res.json(payload);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/products/scan/:code — barcode / SKU / productId lookup for POS scanner
router.get('/scan/:code', protect, requireModule('products'), requireAnyPermission('products_view', 'pos', 'inventory'), async (req, res) => {
  try {
    const code = req.params.code.trim();
    if (!code) return res.status(400).json({ message: 'Scan code is required' });

    const product = await Product.findOne(tenantFilter(req.user, {
      isActive: true,
      $or: [
        { barcode: code },
        { sku: code.toUpperCase() },
        { productId: code },
      ],
    })).populate('supplier', 'name');

    if (product) {
      res.json({
        product: {
          _id: product._id,
          productId: product.productId,
          sku: product.sku,
          barcode: product.barcode,
          name: product.name,
          brand: product.brand || '',
          category: product.category,
          price: product.price,
          costPrice: product.costPrice,
          stock: product.stock,
          reorderLevel: product.reorderLevel,
          unit: product.unit,
          image: product.image,
          vatApplicable: product.vatApplicable,
          requiresPrescription: product.requiresPrescription === true,
          ageRestricted: product.ageRestricted === true,
          trackSerials: product.trackSerials === true,
          warrantyMonths: Number(product.warrantyMonths) || 0,
          hasVariants: product.hasVariants === true,
          wholesaleTiers: product.wholesaleTiers || [],
          bulkUnits: product.bulkUnits || [],
          stockStatus: product.stockStatus,
          supplier: product.supplier,
          branch: product.branch,
        },
        matchedBy: code === product.barcode ? 'barcode' : code.toUpperCase() === product.sku ? 'sku' : 'productId',
        inStock: product.stock > 0,
        stock: product.stock,
      });
      return;
    }

    const variant = await ProductVariant.findOne(tenantFilter(req.user, {
      isActive: true,
      $or: [
        { barcode: code },
        { sku: code.toUpperCase() },
      ],
    }));
    if (!variant) {
      return res.status(404).json({
        message: `No product found for code: ${code}`,
        code,
      });
    }

    const parent = await Product.findOne(tenantFilter(req.user, {
      _id: variant.product,
      isActive: true,
    })).populate('supplier', 'name');
    if (!parent) {
      return res.status(404).json({
        message: `No product found for code: ${code}`,
        code,
      });
    }

    res.json({
      product: {
        _id: parent._id,
        productId: parent.productId,
        sku: variant.sku || parent.sku,
        barcode: variant.barcode || '',
        name: parent.name,
        brand: parent.brand || '',
        category: parent.category,
        price: variant.price,
        costPrice: Number(variant.costPrice) || Number(parent.costPrice) || 0,
        stock: variant.stock,
        reorderLevel: variant.reorderLevel,
        unit: parent.unit,
        image: parent.image,
        vatApplicable: parent.vatApplicable,
        requiresPrescription: parent.requiresPrescription === true,
        ageRestricted: parent.ageRestricted === true,
        trackSerials: parent.trackSerials === true,
        warrantyMonths: Number(parent.warrantyMonths) || 0,
        hasVariants: parent.hasVariants === true,
        wholesaleTiers: parent.wholesaleTiers || [],
        bulkUnits: parent.bulkUnits || [],
        stockStatus: parent.stockStatus,
        supplier: parent.supplier,
        branch: parent.branch,
      },
      variant: {
        variantId: variant._id,
        label: variant.label,
        size: variant.size || '',
        color: variant.color || '',
        style: variant.style || '',
        sku: variant.sku || '',
      },
      matchedBy: 'variant',
      inStock: variant.stock > 0,
      stock: variant.stock,
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/products/lookup/:code — external Open Food Facts lookup for new barcodes
router.get('/lookup/:code', protect, requireModule('products'), requireAnyPermission('products_view', 'products_edit', 'inventory'), async (req, res) => {
  const code = String(req.params.code || '').trim();
  if (!/^\d{8,14}$/.test(code)) {
    return res.status(400).json({ message: 'Barcode must be 8 to 14 digits' });
  }

  try {
    const product = await lookupProductByBarcode(code);
    if (!product) {
      return res.status(404).json({
        found: false,
        barcode: code,
        message: 'No product details found for this barcode',
      });
    }
    res.json({ found: true, barcode: code, product, source: 'openfoodfacts' });
  } catch (error) {
    logger.warn('Product lookup failed', { code, error: error?.message || 'Unknown error', path: req.originalUrl });
    res.status(502).json({
      found: false,
      barcode: code,
      message: 'Product lookup is unavailable right now. Enter the details manually.',
    });
  }
});

// GET /api/products/low-stock — items at or below reorder level
router.get('/low-stock', protect, requireModule('products'), requireAnyPermission('products_view', 'pos', 'inventory'), async (req, res) => {
  try {
    const items = await Product.find(tenantFilter(req.user, {
      isActive: true,
      $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
    })).sort({ stock: 1 }).limit(50).select('name sku stock reorderLevel category image');
    res.json(items);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/products/:id
router.get('/:id', protect, requireModule('products'), requireAnyPermission('products_view', 'pos', 'inventory'), validateParams(idParamsSchema), async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).populate('supplier', 'name');
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/products
router.post('/', protect, requireModule('products'), requirePermission('products_edit'), validateBody(createProductSchema), async (req, res) => {
  try {
    await ensureProductSeatAvailable(req, 1);
    const product = await Product.create({
      ...pickProductFields(req.body),
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
    });
    await recordOpeningStock(req, product);
    await bumpProductCache(req);
    res.status(201).json(product);
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || error.statusCode || 400).json({ message: dup?.message || error.message });
  }
});

// POST /api/products/bulk-import
router.post('/bulk-import', protect, requireModule('products'), requireAnyPermission('products_edit', 'inventory'), async (req, res) => {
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
        const created = await Product.create({
          ...pickProductFields(product),
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        });
        inserted.push(created);
        // eslint-disable-next-line no-await-in-loop
        await recordOpeningStock(req, created);
      }
    } catch (err) {
      if (inserted.length > 0) {
        await Product.deleteMany({
          _id: { $in: inserted.map((p) => p._id) },
          ...tenantFilter(req.user),
        }).catch(() => {});
      }
      throw err;
    }
    await bumpProductCache(req);
    res.status(201).json({ message: `Successfully imported ${inserted.length} products`, products: inserted });
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || error.statusCode || 400).json({ message: dup?.message || error.message });
  }
});

// PUT /api/products/:id
router.put('/:id', protect, requireModule('products'), requirePermission('products_edit'), validateParams(idParamsSchema), validateBody(updateProductSchema), async (req, res) => {
  try {
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: pickProductFields(req.body) },
      { new: true, runValidators: true },
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });
    await bumpProductCache(req);
    res.json(product);
  } catch (error) {
    const dup = duplicateMessage(error);
    res.status(dup?.status || 400).json({ message: dup?.message || error.message });
  }
});

// DELETE /api/products/:id (soft delete)
router.delete('/:id', protect, requireModule('products'), requirePermission('products_delete'), validateParams(idParamsSchema), async (req, res) => {
  try {
    await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: { isActive: false } },
    );
    await bumpProductCache(req);
    res.json({ message: 'Product removed' });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
