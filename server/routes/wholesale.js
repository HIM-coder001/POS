const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams } = require('../middleware/zodValidate');
const { objectId, optionalNumber, boolish, requiredNumber } = require('../validators/common');
const { wholesaleTiersInput } = require('../validators/wholesale');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { bumpCacheNamespace } = require('../services/cache');
const { normalizeWholesaleTiers, creditAvailable } = require('../utils/wholesale');
const logger = require('../utils/logger');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

const idParamsSchema = z.object({ id: objectId });

const tiersBodySchema = z.object({
  tiers: wholesaleTiersInput,
}).strip();

const accountBodySchema = z.object({
  isWholesale: boolish.optional(),
  creditLimit: optionalNumber({ min: 0, max: 1e12, message: 'Credit limit must be non-negative' }),
}).strip().refine(
  (data) => data.isWholesale !== undefined || data.creditLimit !== undefined,
  { message: 'Provide isWholesale or creditLimit' }
);

const paymentBodySchema = z.object({
  amount: requiredNumber({ min: 0.01, message: 'Amount must be greater than zero' }),
  note: z.string().trim().max(300).optional(),
}).strip();

const productCacheScope = (req) => ({
  businessId: String(businessIdOf(req.user) || ''),
  branch: req.user?.branch || '',
});

router.use(protect, requireModule('wholesale'), requirePermission('wholesale_manage'));

// GET /api/wholesale/overview
router.get('/overview', async (req, res) => {
  try {
    const products = await Product.find(tenantFilter(req.user, { isActive: true }))
      .select('name sku price stock hasVariants wholesaleTiers')
      .sort({ name: 1 })
      .lean();
    const accounts = await Customer.find(tenantFilter(req.user, {
      $or: [{ isWholesale: true }, { creditLimit: { $gt: 0 } }],
    }))
      .select('-purchaseHistory')
      .sort({ name: 1 })
      .lean();
    const customers = await Customer.find(tenantFilter(req.user))
      .select('name phone isWholesale creditLimit creditBalance')
      .sort({ name: 1 })
      .lean();

    const creditOutstanding = round2(
      accounts.reduce((sum, customer) => sum + Math.max(0, Number(customer.creditBalance) || 0), 0)
    );
    const creditLimit = round2(
      accounts.reduce((sum, customer) => sum + Math.max(0, Number(customer.creditLimit) || 0), 0)
    );
    const creditAvailableTotal = round2(
      accounts.reduce((sum, customer) => sum + Math.max(0, creditAvailable(customer)), 0)
    );

    res.json({
      products,
      accounts,
      customers,
      stats: {
        tieredProducts: products.filter((product) => (product.wholesaleTiers || []).length > 0).length,
        creditAccounts: accounts.length,
        creditOutstanding,
        creditLimit,
        creditAvailable: creditAvailableTotal,
      },
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/wholesale/products/:id/tiers
router.put('/products/:id/tiers', validateParams(idParamsSchema), validateBody(tiersBodySchema), async (req, res) => {
  try {
    const tiers = normalizeWholesaleTiers(req.body.tiers);
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: { wholesaleTiers: tiers } },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ message: 'Product not found' });
    await bumpCacheNamespace('products', productCacheScope(req));
    res.json({ product, message: 'Wholesale price tiers updated' });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/wholesale/customers/:id/account
router.put('/customers/:id/account', validateParams(idParamsSchema), validateBody(accountBodySchema), async (req, res) => {
  try {
    const update = {};
    if (req.body.isWholesale !== undefined) update.isWholesale = req.body.isWholesale === true;
    if (req.body.creditLimit !== undefined) update.creditLimit = round2(req.body.creditLimit);

    const customer = await Customer.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: update },
      { new: true, runValidators: true }
    ).select('-purchaseHistory');
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json({ customer, message: 'Wholesale credit account updated' });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/wholesale/customers/:id/payment
router.post('/customers/:id/payment', validateParams(idParamsSchema), validateBody(paymentBodySchema), async (req, res) => {
  try {
    const amount = round2(req.body.amount);
    const customer = await withTransaction(async (session) => {
      const doc = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).session(session);
      if (!doc) throw routeError(404, 'Customer not found');

      const outstanding = round2(Number(doc.creditBalance) || 0);
      if (outstanding <= 0) throw routeError(400, 'No outstanding balance on this account');
      if (amount > outstanding) {
        throw routeError(400, `Payment exceeds outstanding balance (KES ${outstanding.toFixed(2)})`);
      }

      doc.creditBalance = round2(outstanding - amount);
      if (req.body.note) {
        const entry = `Credit payment KES ${amount.toFixed(2)}: ${req.body.note}`;
        doc.notes = [doc.notes, entry].filter(Boolean).join('\n').slice(0, 2000);
      }
      await doc.save({ session });
      return doc;
    });

    res.json({ customer, message: 'Credit payment recorded' });
  } catch (error) {
    const statusCode = error.statusCode || error.status || 500;
    if (statusCode >= 500) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    }
    res.status(statusCode).json({ message: statusCode < 500 ? error.message : 'Internal Server Error' });
  }
});

module.exports = router;
