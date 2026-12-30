const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const { protect } = require('../middleware/auth');
const { requireAnyPermission, requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, boolish, pageParam, limitParam, searchParam, emptyToUndefined } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { bumpCacheNamespace } = require('../services/cache');
const { MIN_AGE_YEARS } = require('../utils/age');
const { escapeRegex } = require('../utils/pagination');
const logger = require('../utils/logger');

const idParamsSchema = z.object({ id: objectId });

const productQuerySchema = z.object({
  search: searchParam,
  filter: z.preprocess(emptyToUndefined, z.enum(['all', 'restricted']).optional()),
}).strip();

const toggleRestrictionSchema = z.object({
  ageRestricted: boolish,
}).strip();

const verificationQuerySchema = z.object({
  page: pageParam(1),
  limit: limitParam(100, 20),
  search: searchParam,
}).strip();

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

const bumpProductCache = async (req) => {
  await bumpCacheNamespace('products', productCacheScope(req));
};

function decorateProduct(product) {
  return {
    ...product,
    ageRestricted: product.ageRestricted === true,
  };
}

function mapVerification(sale) {
  const verification = sale.ageVerification || {};
  return {
    _id: sale._id,
    saleId: sale._id,
    receiptNumber: sale.receiptNumber,
    status: sale.status,
    branch: sale.branch,
    paymentMethod: sale.paymentMethod,
    grandTotal: sale.grandTotal,
    createdAt: sale.createdAt,
    customer: verification.customer || sale.customer || null,
    customerName: verification.customerName || sale.customerName || '',
    dateOfBirth: verification.dateOfBirth || null,
    ageAtPurchase: verification.ageAtPurchase,
    minimumAge: verification.minimumAge ?? MIN_AGE_YEARS,
    nationalId: verification.nationalId || '',
    verifiedBy: verification.verifiedBy || null,
    verifiedByName: verification.verifiedByName || '',
    verifiedAt: verification.verifiedAt || null,
    items: Array.isArray(verification.items) ? verification.items : [],
  };
}

// GET /api/liquor/products — active products with their age-restriction state
router.get(
  '/products',
  protect,
  requireModule('age_verification'),
  requireAnyPermission('products_view', 'sales_view', 'products_edit'),
  validateQuery(productQuerySchema),
  async (req, res) => {
    try {
      const { search, filter } = req.query;
      const products = await Product.find(tenantFilter(req.user, { isActive: true }))
        .sort({ name: 1 })
        .lean();

      const decorated = (products || []).map(decorateProduct);
      const stats = {
        total: decorated.length,
        restricted: decorated.filter((p) => p.ageRestricted).length,
      };

      let filtered = decorated;
      if (search) {
        const needle = search.toLowerCase();
        filtered = filtered.filter((p) =>
          [p.name, p.sku, p.barcode, p.category]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle))
        );
      }
      if (filter === 'restricted') {
        filtered = filtered.filter((p) => p.ageRestricted);
      }

      res.json({ products: filtered, total: filtered.length, stats });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// PUT /api/liquor/products/:id — mark or unmark a product as age-restricted (18+)
router.put(
  '/products/:id',
  protect,
  requireModule('age_verification'),
  requirePermission('products_edit'),
  validateParams(idParamsSchema),
  validateBody(toggleRestrictionSchema),
  async (req, res) => {
    try {
      const product = await Product.findOneAndUpdate(
        { _id: req.params.id, ...tenantFilter(req.user) },
        { $set: { ageRestricted: req.body.ageRestricted } },
        { new: true, runValidators: true }
      );
      if (!product) return res.status(404).json({ message: 'Product not found' });
      await bumpProductCache(req);
      const payload = typeof product.toObject === 'function' ? product.toObject() : product;
      return res.json(decorateProduct(payload));
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      return res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// GET /api/liquor/verifications — checkout age-verification audit trail
router.get(
  '/verifications',
  protect,
  requireModule('age_verification'),
  requirePermission('sales_view'),
  validateQuery(verificationQuerySchema),
  async (req, res) => {
    try {
      const { page, limit, search } = req.query;
      const filter = {
        ...tenantFilter(req.user),
        'ageVerification.customer': { $ne: null },
      };
      if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' };
        filter.$or = [
          { receiptNumber: regex },
          { 'ageVerification.customerName': regex },
          { 'ageVerification.nationalId': regex },
          { 'ageVerification.verifiedByName': regex },
        ];
      }

      const [total, sales] = await Promise.all([
        Sale.countDocuments(filter),
        Sale.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .select('receiptNumber status branch paymentMethod grandTotal customerName createdAt ageVerification')
          .lean(),
      ]);

      res.json({
        verifications: (sales || []).map(mapVerification),
        total,
        page: Number(page),
        pages: Math.ceil(total / limit),
      });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

module.exports = router;
