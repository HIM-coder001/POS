const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const ProductVariant = require('../models/ProductVariant');
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requireAnyPermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, optionalNumber, requiredNumber, searchParam, emptyToUndefined, boolish } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');
const { round2 } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { bumpCacheNamespace } = require('../services/cache');
const {
  normalizeVariantParts,
  buildVariantLabel,
  buildVariantSku,
} = require('../utils/variants');
const logger = require('../utils/logger');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

const READ_PERMISSIONS = ['products_view', 'inventory', 'pos'];
const WRITE_PERMISSIONS = ['products_edit', 'inventory'];

const idParamsSchema = z.object({ id: objectId });
const productParamsSchema = z.object({ productId: objectId });

const variantQuerySchema = z.object({
  productId: z.preprocess(emptyToUndefined, objectId.optional()),
  search: searchParam,
  includeInactive: z.preprocess(
    (value) => value === true || value === 'true' || value === '1',
    z.boolean()
  ).optional(),
}).strip();

const variantFields = {
  size: z.string().trim().max(60).optional(),
  color: z.string().trim().max(60).optional(),
  style: z.string().trim().max(60).optional(),
  sku: z.string().trim().max(100).optional(),
  barcode: z.string().trim().max(100).optional(),
  price: optionalNumber({ min: 0, message: 'Price must be non-negative' }),
  costPrice: optionalNumber({ min: 0, message: 'Cost price must be non-negative' }),
  stock: optionalNumber({ min: 0, message: 'Stock must be non-negative' }),
  reorderLevel: optionalNumber({ min: 0, message: 'Reorder level must be non-negative' }),
  isActive: boolish.optional(),
};

const createVariantSchema = z.object({
  productId: objectId,
  ...variantFields,
}).strip();

const updateVariantSchema = z.object(variantFields).strip();

const adjustSchema = z.object({
  adjustment: requiredNumber({ min: -1000000, max: 1000000, message: 'Adjustment must be a non-zero number' }),
  reason: z.string().trim().max(300).optional(),
}).strip();

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = async (req) => {
  await bumpCacheNamespace('products', productCacheScope(req));
};

const duplicateVariantMessage = (err) => (
  err && (err.code === 11000 || err.code === 11001)
    ? { status: 409, message: 'A product or variant with this SKU, barcode or variant label already exists in this branch.' }
    : null
);

async function ensureUniqueCodes({ req, sku, barcode, excludeVariantId }) {
  if (sku) {
    const productClash = await Product.findOne({
      ...tenantFilter(req.user),
      sku: sku.toUpperCase(),
    }).lean();
    const variantFilter = { ...tenantFilter(req.user), sku: sku.toUpperCase() };
    if (excludeVariantId) variantFilter._id = { $ne: excludeVariantId };
    const variantClash = await ProductVariant.findOne(variantFilter).lean();
    if (productClash || variantClash) {
      throw routeError(409, 'A product or variant with this SKU already exists in this branch.');
    }
  }
  if (barcode) {
    const productClash = await Product.findOne({
      ...tenantFilter(req.user),
      barcode,
    }).lean();
    const variantFilter = { ...tenantFilter(req.user), barcode };
    if (excludeVariantId) variantFilter._id = { $ne: excludeVariantId };
    const variantClash = await ProductVariant.findOne(variantFilter).lean();
    if (productClash || variantClash) {
      throw routeError(409, 'A product or variant with this barcode already exists in this branch.');
    }
  }
}

async function resolveAutoSku(req, product, parts) {
  const base = buildVariantSku(product.sku, parts);
  let candidate = base;
  let suffix = 2;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    // eslint-disable-next-line no-await-in-loop
    const productClash = await Product.findOne({ ...tenantFilter(req.user), sku: candidate }).lean();
    // eslint-disable-next-line no-await-in-loop
    const variantClash = await ProductVariant.findOne({ ...tenantFilter(req.user), sku: candidate }).lean();
    if (!productClash && !variantClash) return candidate;
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

async function assertLabelAvailable({ req, productId, label, excludeVariantId }) {
  const filter = { ...tenantFilter(req.user), product: productId, label, isActive: true };
  if (excludeVariantId) filter._id = { $ne: excludeVariantId };
  const existing = await ProductVariant.findOne(filter).lean();
  if (existing) {
    throw routeError(409, 'A variant with this size, colour or style already exists for the product.');
  }
}

// GET /api/variants — list variants for the tenant/branch, optionally scoped to a product
router.get(
  '/',
  protect,
  requireModule('variants'),
  requireAnyPermission(...READ_PERMISSIONS),
  validateQuery(variantQuerySchema),
  async (req, res) => {
    try {
      const { productId, search, includeInactive } = req.query;
      const filter = tenantFilter(req.user);
      if (productId) filter.product = productId;
      if (!includeInactive) filter.isActive = true;
      if (search) {
        const rx = { $regex: escapeRegex(search), $options: 'i' };
        filter.$or = [
          { label: rx },
          { size: rx },
          { color: rx },
          { style: rx },
          { sku: rx },
          { barcode: rx },
          { productName: rx },
        ];
      }

      const variants = await ProductVariant.find(filter)
        .sort({ productName: 1, label: 1 })
        .lean();
      res.json({ variants, total: variants.length });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/variants/product/:productId — active variants for POS selection
router.get(
  '/product/:productId',
  protect,
  requireModule('variants'),
  requireAnyPermission(...READ_PERMISSIONS),
  validateParams(productParamsSchema),
  async (req, res) => {
    try {
      const variants = await ProductVariant.find({
        ...tenantFilter(req.user),
        product: req.params.productId,
        isActive: true,
      }).sort({ label: 1 }).lean();
      res.json({ variants, total: variants.length });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/variants — create a size/colour/style variant for a product
router.post(
  '/',
  protect,
  requireModule('variants'),
  requireAnyPermission(...WRITE_PERMISSIONS),
  validateBody(createVariantSchema),
  async (req, res) => {
    try {
      const product = await Product.findOne({ _id: req.body.productId, ...tenantFilter(req.user) });
      if (!product) return res.status(404).json({ message: 'Product not found' });

      const parts = normalizeVariantParts(req.body);
      const label = buildVariantLabel(parts);
      if (!label) {
        return res.status(400).json({ message: 'Enter at least one of size, colour or style.' });
      }

      const existing = await ProductVariant.findOne({
        ...tenantFilter(req.user),
        product: product._id,
        label,
        isActive: true,
      }).lean();
      if (existing) {
        return res.status(409).json({ message: 'A variant with this size, colour or style already exists for the product.' });
      }

      const requestedSku = String(req.body.sku || '').trim().toUpperCase();
      const requestedBarcode = String(req.body.barcode || '').trim();
      const sku = requestedSku || await resolveAutoSku(req, product, parts);
      await ensureUniqueCodes({ req, sku, barcode: requestedBarcode });

      const price = req.body.price !== undefined ? round2(req.body.price) : round2(product.price);
      const costPrice = req.body.costPrice !== undefined
        ? round2(req.body.costPrice)
        : round2(Number(product.costPrice) || 0);
      const openingStock = Number(req.body.stock) || 0;
      const reorderLevel = req.body.reorderLevel !== undefined ? req.body.reorderLevel : 5;

      const variant = await withTransaction(async (session) => {
        const [created] = await ProductVariant.create([{
          businessId: businessIdOf(req.user),
          branch: req.user.branch,
          product: product._id,
          productName: product.name,
          productSku: product.sku || '',
          label,
          size: parts.size,
          color: parts.color,
          style: parts.style,
          sku,
          barcode: requestedBarcode,
          price,
          costPrice,
          stock: openingStock,
          reorderLevel,
          isActive: req.body.isActive !== false,
        }], { session });

        const stockBefore = Number(product.stock) || 0;
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          openingStock > 0
            ? { $set: { hasVariants: true }, $inc: { stock: openingStock } }
            : { $set: { hasVariants: true } },
          { session, new: true }
        );
        if (!updatedProduct) throw routeError(409, 'Product changed while creating the variant. Please retry.');
        if (openingStock > 0) {
          await StockMovement.create([{
            product: product._id,
            productName: product.name,
            type: 'adjustment',
            quantity: openingStock,
            balanceBefore: stockBefore,
            balanceAfter: Number(updatedProduct.stock) || stockBefore + openingStock,
            reference: created.sku,
            reason: `Opening variant stock (${label})`,
            performedBy: req.user._id,
            performedByName: req.user.name,
            branch: req.user.branch,
            businessId: businessIdOf(req.user),
          }], { session });
        }
        return created;
      });

      await bumpProductCache(req);
      res.status(201).json({ variant, message: 'Variant created' });
    } catch (error) {
      const dup = duplicateVariantMessage(error);
      const statusCode = dup?.status || error.statusCode || 500;
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: dup?.message || (statusCode < 500 ? error.message : 'Unable to create variant'),
      });
    }
  }
);

// PUT /api/variants/:id — edit labels, price, codes or reactivate a variant
router.put(
  '/:id',
  protect,
  requireModule('variants'),
  requireAnyPermission(...WRITE_PERMISSIONS),
  validateParams(idParamsSchema),
  validateBody(updateVariantSchema),
  async (req, res) => {
    try {
      const variant = await ProductVariant.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
      if (!variant) return res.status(404).json({ message: 'Variant not found' });

      const updates = {};
      const parts = normalizeVariantParts({
        size: req.body.size !== undefined ? req.body.size : variant.size,
        color: req.body.color !== undefined ? req.body.color : variant.color,
        style: req.body.style !== undefined ? req.body.style : variant.style,
      });
      const partsChanged = req.body.size !== undefined || req.body.color !== undefined || req.body.style !== undefined;
      if (partsChanged) {
        const label = buildVariantLabel(parts);
        if (!label) return res.status(400).json({ message: 'Enter at least one of size, colour or style.' });
        if (label !== variant.label) {
          await assertLabelAvailable({ req, productId: variant.product, label, excludeVariantId: variant._id });
        }
        updates.label = label;
        updates.size = parts.size;
        updates.color = parts.color;
        updates.style = parts.style;
      }

      if (req.body.price !== undefined) updates.price = round2(req.body.price);
      if (req.body.costPrice !== undefined) updates.costPrice = round2(req.body.costPrice);
      if (req.body.reorderLevel !== undefined) updates.reorderLevel = req.body.reorderLevel;
      if (req.body.isActive !== undefined) updates.isActive = req.body.isActive;

      const nextSku = req.body.sku !== undefined
        ? String(req.body.sku || '').trim().toUpperCase()
        : variant.sku;
      const nextBarcode = req.body.barcode !== undefined
        ? String(req.body.barcode || '').trim()
        : variant.barcode;
      if (req.body.sku !== undefined || req.body.barcode !== undefined) {
        await ensureUniqueCodes({
          req,
          sku: nextSku !== variant.sku ? nextSku : '',
          barcode: nextBarcode !== variant.barcode ? nextBarcode : '',
          excludeVariantId: variant._id,
        });
        if (req.body.sku !== undefined) {
          if (!nextSku) return res.status(400).json({ message: 'Variant SKU is required.' });
          updates.sku = nextSku;
        }
        if (req.body.barcode !== undefined) updates.barcode = nextBarcode;
      }

      if (updates.isActive === true) {
        const clash = await ProductVariant.findOne({
          ...tenantFilter(req.user),
          product: variant.product,
          label: updates.label || variant.label,
          isActive: true,
          _id: { $ne: variant._id },
        }).lean();
        if (clash) {
          return res.status(409).json({ message: 'Another active variant already uses this size, colour or style.' });
        }
      }

      const updated = await ProductVariant.findOneAndUpdate(
        { _id: variant._id, ...tenantFilter(req.user) },
        { $set: updates },
        { new: true, runValidators: true }
      );
      await bumpProductCache(req);
      res.json({ variant: updated, message: 'Variant updated' });
    } catch (error) {
      const dup = duplicateVariantMessage(error);
      const statusCode = dup?.status || error.statusCode || 500;
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: dup?.message || (statusCode < 500 ? error.message : 'Unable to update variant'),
      });
    }
  }
);

// POST /api/variants/:id/adjust — adjust variant stock and keep product aggregate in sync
router.post(
  '/:id/adjust',
  protect,
  requireModule('variants'),
  requireAnyPermission(...WRITE_PERMISSIONS),
  validateParams(idParamsSchema),
  validateBody(adjustSchema),
  async (req, res) => {
    try {
      const adjustVal = Number(req.body.adjustment);
      if (!Number.isFinite(adjustVal) || adjustVal === 0) {
        return res.status(400).json({ message: 'A non-zero numeric adjustment is required' });
      }
      if (!Number.isInteger(adjustVal)) {
        return res.status(400).json({ message: 'Variant stock adjustments must be whole units.' });
      }
      const reason = String(req.body.reason || '').trim() || 'Stock adjustment';

      const updated = await withTransaction(async (session) => {
        const variant = await ProductVariant.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).session(session);
        if (!variant) throw routeError(404, 'Variant not found');
        const product = await Product.findOne({ _id: variant.product, ...tenantFilter(req.user) }).session(session);
        if (!product) throw routeError(404, 'Product not found');

        const variantBefore = Number(variant.stock) || 0;
        if (adjustVal < 0 && variantBefore < -adjustVal) {
          throw routeError(
            400,
            `Insufficient stock for "${product.name} (${variant.label})". Available: ${variantBefore}`
          );
        }
        const productBefore = Number(product.stock) || 0;
        if (adjustVal < 0 && productBefore < -adjustVal) {
          throw routeError(400, `Adjustment exceeds product stock (${productBefore})`);
        }

        const nextVariant = await ProductVariant.findOneAndUpdate(
          { _id: variant._id, ...tenantFilter(req.user) },
          { $inc: { stock: adjustVal } },
          { session, new: true, runValidators: true }
        );
        if (!nextVariant) throw routeError(409, 'Variant changed while adjusting stock. Please retry.');

        const nextProduct = await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          { $inc: { stock: adjustVal }, $set: { hasVariants: true } },
          { session, new: true }
        );
        if (!nextProduct) throw routeError(409, 'Product changed while adjusting stock. Please retry.');

        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'adjustment',
          quantity: adjustVal,
          balanceBefore: productBefore,
          balanceAfter: Number(nextProduct.stock),
          reference: nextVariant.sku || '',
          reason: `${reason} (${nextVariant.label})`,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId: businessIdOf(req.user),
        }], { session });

        return nextVariant;
      });

      await bumpProductCache(req);
      res.json({ variant: updated, message: 'Variant stock adjusted' });
    } catch (error) {
      const statusCode = error.statusCode || 500;
      if (statusCode >= 500) {
        logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      }
      res.status(statusCode).json({
        message: statusCode < 500 ? error.message : 'Unable to adjust variant stock',
      });
    }
  }
);

// DELETE /api/variants/:id — deactivate a variant
router.delete(
  '/:id',
  protect,
  requireModule('variants'),
  requireAnyPermission(...WRITE_PERMISSIONS),
  validateParams(idParamsSchema),
  async (req, res) => {
    try {
      const variant = await ProductVariant.findOneAndUpdate(
        { _id: req.params.id, ...tenantFilter(req.user) },
        { $set: { isActive: false } },
        { new: true }
      );
      if (!variant) return res.status(404).json({ message: 'Variant not found' });
      await bumpProductCache(req);
      res.json({ variant, message: 'Variant deactivated' });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

module.exports = router;
