const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { body } = require('express-validator');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const MpesaCallback = require('../models/MpesaCallback');
const { protect, adminOnly } = require('../middleware/auth');
const validate = require('../middleware/validate');
const logger = require('../utils/logger');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2, expectedStkAmount } = require('../utils/money');
const { dayBoundsEAT } = require('../utils/dates');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const GATEWAY_FOR_METHOD = {
  cash: 'gatewayCash',
  card: 'gatewayCard',
  mpesa: 'gatewayMpesa',
  split: 'gatewaySplit',
};

// Validates a short-lived manager override token issued by POST /api/auth/verify-manager.
const isValidManagerOverride = (token, user) => {
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.purpose !== 'manager-override') return false;
    const userBusiness = businessIdOf(user) ? String(businessIdOf(user)) : null;
    const tokenBusiness = decoded.businessId || null;
    if (userBusiness !== tokenBusiness) return false;
    if (decoded.branch && user.branch && decoded.branch !== user.branch) return false;
    return true;
  } catch {
    return false;
  }
};

// Atomically verifies and consumes a successful M-Pesa STK payment for a sale.
const claimMpesaPayment = async ({ checkoutRequestId, expectedAmount, saleId, req, session }) => {
  if (!checkoutRequestId || typeof checkoutRequestId !== 'string') {
    throw routeError(400, 'A verified M-Pesa checkout request is required');
  }
  const entry = await MpesaCallback.findOne({
    checkoutRequestId,
    user: req.user._id,
    ...tenantFilter(req.user),
    status: 'success',
    purpose: 'sale',
    saleId: null,
  }).session(session);

  const expected = expectedStkAmount(expectedAmount);
  const paid = Number(entry?.amount ?? entry?.requestedAmount);
  if (!entry || paid !== expected) {
    throw routeError(400, `M-Pesa payment could not be verified for KES ${expected.toLocaleString()}.`);
  }

  const claimed = await MpesaCallback.findOneAndUpdate(
    { _id: entry._id, status: 'success', saleId: null },
    { $set: { saleId, consumedAt: new Date() } },
    { session, new: true }
  );
  if (!claimed) {
    throw routeError(409, 'This M-Pesa payment has already been used for another sale.');
  }
  // Fall back to the checkout id only when the payment was confirmed via status query
  // and the callback carrying the receipt has not arrived yet.
  return claimed.mpesaRef || claimed.checkoutRequestId;
};

// ── POST /api/sales — create new sale (checkout) ──────────────────────────────
router.post(
  '/',
  protect,
  [
    body('items').isArray({ min: 1 }).withMessage('Cart must have at least one item'),
    body('items.*.productId').isMongoId().withMessage('Invalid product ID'),
    body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
    body('paymentMethod').isIn(['cash', 'card', 'mpesa', 'split']).withMessage('Invalid payment method'),
    body('discount').optional().isFloat({ min: 0 }).withMessage('Discount must be non-negative'),
    body('pointsRedeemed').optional().isInt({ min: 0 }).withMessage('Points must be non-negative'),
  ],
  validate,
  async (req, res) => {
    // Use a Mongoose session so all DB writes are atomic.
    // If anything fails mid-sale, all changes (stock, customer, payment claim, sale doc) are rolled back.
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const {
        items,
        paymentMethod,
        customerId,
        discount = 0,
        pointsRedeemed = 0,
        splitPayments,
        overrideToken,
      } = req.body;

      const businessSettings = await BusinessSetting.findOne(tenantFilter(req.user)).select(
        'vatEnabled vatRate preventOverselling allowDiscounts requireCustomerOnSale ' +
        'gatewayCash gatewayCard gatewayMpesa gatewaySplit'
      );

      // ── Business rule: payment method must be enabled ────────────────────────
      const gatewayField = GATEWAY_FOR_METHOD[paymentMethod];
      if (businessSettings && businessSettings[gatewayField] === false) {
        throw routeError(400, `${paymentMethod} payments are disabled in business settings.`);
      }

      // ── Business rule: require a customer on every sale ─────────────────────
      if (businessSettings?.requireCustomerOnSale === true && !customerId) {
        throw routeError(400, 'A customer must be selected for every sale.');
      }
      if (Number(pointsRedeemed) > 0 && !customerId) {
        throw routeError(400, 'Select a customer before redeeming loyalty points.');
      }

      const vatEnabled = businessSettings?.vatEnabled !== false;
      const vatRate = vatEnabled ? Number(businessSettings?.vatRate ?? 0) : 0;
      const enforceStock = businessSettings?.preventOverselling !== false;
      const businessId = businessIdOf(req.user);

      // ── Validate and enrich items ────────────────────────────────────────────
      let subtotal = 0;
      let vatableSubtotal = 0;
      const enrichedItems = [];
      const stockMovementDrafts = [];

      for (const item of items) {
        const product = await Product.findOne({
          _id: item.productId,
          ...tenantFilter(req.user),
        }).session(session);
        if (!product)
          throw routeError(404, `Product ${item.productId} not found`);
        if (enforceStock && product.stock < item.quantity)
          throw routeError(400, `Insufficient stock for "${product.name}". Available: ${product.stock}`);

        const itemSubtotal = round2(product.price * item.quantity);
        subtotal = round2(subtotal + itemSubtotal);
        if (product.vatApplicable !== false) {
          vatableSubtotal = round2(vatableSubtotal + itemSubtotal);
        }

        enrichedItems.push({
          product: product._id,
          name: product.name,
          sku: product.sku,
          price: product.price,
          costPrice: Number(product.costPrice) || 0,
          quantity: item.quantity,
          subtotal: itemSubtotal,
        });

        const stockBefore = product.stock;
        const stockFilter = { _id: product._id, ...tenantFilter(req.user) };
        if (enforceStock) stockFilter.stock = { $gte: item.quantity };

        const stockUpdate = await Product.findOneAndUpdate(
          stockFilter,
          { $inc: { stock: -item.quantity } },
          { session, new: true }
        );
        if (!stockUpdate) {
          throw routeError(409, `Stock changed while processing "${product.name}". Please retry.`);
        }
        stockMovementDrafts.push({
          product: product._id,
          productName: product.name,
          type: 'sale',
          quantity: -item.quantity,
          balanceBefore: stockBefore,
          balanceAfter: stockUpdate.stock,
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        });
      }

      const vatAmount = round2(vatableSubtotal * (vatRate / 100));

      // ── Business rule: discounts ─────────────────────────────────────────────
      const discountAmount = round2(Number(discount) || 0);
      if (discountAmount > 0) {
        if (businessSettings?.allowDiscounts === false) {
          throw routeError(403, 'Discounts are disabled in business settings.');
        }
        if (req.user.role === 'cashier' && !isValidManagerOverride(overrideToken, req.user)) {
          throw routeError(403, 'Manager approval is required to apply a discount.');
        }
      }

      // ── Loyalty points redemption ────────────────────────────────────────────
      let customer = null;
      let appliedPointsDiscount = 0;
      const grossBeforePoints = round2(Math.max(0, subtotal + vatAmount - discountAmount));

      if (customerId) {
        customer = await Customer.findOne({ _id: customerId, ...tenantFilter(req.user) }).session(session);
        if (!customer) throw routeError(404, 'Customer not found');

        if (Number(pointsRedeemed) > 0) {
          const requestedPoints = Number(pointsRedeemed);
          if (customer.loyaltyPoints < requestedPoints)
            throw routeError(400, `Insufficient loyalty points. Balance: ${customer.loyaltyPoints}`);
          // 1 point = KES 1; never redeem more than the remaining amount due
          appliedPointsDiscount = round2(Math.min(requestedPoints, grossBeforePoints));
        }
      }

      const totalDiscount = round2(discountAmount + appliedPointsDiscount);
      const grandTotal = round2(Math.max(0, subtotal + vatAmount - totalDiscount));

      // ── Validate split payments ──────────────────────────────────────────────
      let normalizedSplit = [];
      if (paymentMethod === 'split') {
        if (!Array.isArray(splitPayments) || splitPayments.length === 0)
          throw routeError(400, 'Split payment breakdown details are required');
        normalizedSplit = splitPayments.map((p) => {
          const amount = round2(Number(p?.amount));
          if (!['cash', 'card', 'mpesa'].includes(p?.method) || !Number.isFinite(amount) || amount <= 0) {
            throw routeError(400, 'Each split payment needs a valid method and positive amount');
          }
          return {
            method: p.method,
            amount,
            checkoutRequestId: p.checkoutRequestId,
            ref: p.ref,
          };
        });
        const sum = round2(normalizedSplit.reduce((acc, p) => acc + p.amount, 0));
        if (Math.abs(sum - grandTotal) > 0.05)
          throw routeError(400, `Split payments sum (${sum.toFixed(2)}) must equal grand total (${grandTotal.toFixed(2)})`);
      }

      // ── Verify & consume M-Pesa payment(s) before writing the sale ───────────
      const saleId = new mongoose.Types.ObjectId();
      let saleMpesaRef;
      if (paymentMethod === 'mpesa') {
        saleMpesaRef = await claimMpesaPayment({
          checkoutRequestId: req.body.mpesaCheckoutRequestId,
          expectedAmount: grandTotal,
          saleId,
          req,
          session,
        });
      } else if (paymentMethod === 'split') {
        for (const part of normalizedSplit) {
          if (part.method === 'mpesa') {
            // eslint-disable-next-line no-await-in-loop
            part.ref = await claimMpesaPayment({
              checkoutRequestId: part.checkoutRequestId,
              expectedAmount: part.amount,
              saleId,
              req,
              session,
            });
          }
          delete part.checkoutRequestId;
        }
      }

      // ── Create sale document ─────────────────────────────────────────────────
      const [sale] = await Sale.create([{
        _id: saleId,
        businessId,
        items: enrichedItems,
        subtotal,
        vatAmount,
        vatRate,
        discount: totalDiscount,
        pointsRedeemed: appliedPointsDiscount,
        grandTotal,
        paymentMethod,
        mpesaRef: saleMpesaRef,
        splitPayments: paymentMethod === 'split' ? normalizedSplit : [],
        cashier:      req.user._id,
        cashierName:  req.user.name,
        customer:     customerId || null,
        customerName: customer ? customer.name : 'Walk-in',
        branch:       req.user.branch,
      }], { session });

      // ── Create stock movements ───────────────────────────────────────────────
      await StockMovement.insertMany(
        stockMovementDrafts.map(d => ({ ...d, reference: sale.receiptNumber })),
        { session }
      );

      // ── Update customer loyalty ──────────────────────────────────────────────
      if (customer) {
        const pointsEarned  = Math.floor(grandTotal / 10);
        const pointsNetChange = pointsEarned - appliedPointsDiscount;

        customer.loyaltyPoints += pointsNetChange;
        customer.totalSpend    = round2(customer.totalSpend + grandTotal);
        customer.totalVisits   += 1;
        customer.purchaseHistory.push({
          saleId: sale._id,
          amount: grandTotal,
          items:  enrichedItems.map(i => i.name).join(', '),
        });
        customer.lastPurchase = new Date();
        await customer.save({ session });
      }

      // ── Commit transaction ───────────────────────────────────────────────────
      await session.commitTransaction();
      session.endSession();

      await sale.populate([
        { path: 'cashier',  select: 'name' },
        { path: 'customer', select: 'name phone loyaltyPoints tier' },
      ]);

      logger.info(`Sale created: ${sale.receiptNumber} | ${req.user.name} | KES ${grandTotal}`);
      res.status(201).json(sale);

    } catch (error) {
      await session.abortTransaction();
      session.endSession();
      logger.error(`Sale creation failed: ${error.message}`);
      res.status(error.statusCode || 500).json({
        message: error.statusCode ? error.message : 'Unable to create sale',
      });
    }
  }
);

// ── GET /api/sales — list sales ───────────────────────────────────────────────
router.get('/', protect, async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const { date } = req.query;
    const query = tenantFilter(req.user);

    if (date) {
      const { start, end } = dayBoundsEAT(String(date));
      query.createdAt = { $gte: start, $lte: end };
    }

    const total = await Sale.countDocuments(query);
    const sales = await Sale.find(query)
      .populate('customer', 'name phone')
      .populate('cashier',  'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({ sales, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// ── POST /api/sales/:id/refund — refund a completed sale ─────────────────────
router.post('/:id/refund', protect, adminOnly, async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const settings = await BusinessSetting.findOne(tenantFilter(req.user))
      .select('allowRefunds').session(session);
    if (settings && settings.allowRefunds === false) {
      throw routeError(403, 'Refunds are disabled in business settings.');
    }

    const sale = await Sale.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).session(session);
    if (!sale) throw routeError(404, 'Sale not found');
    if (sale.status !== 'completed')
      throw routeError(400, `Sale cannot be refunded — current status: ${sale.status}`);

    const { refundReason } = req.body;
    const businessId = businessIdOf(req.user);

    // Guarded status transition so a sale can never be refunded twice.
    const updatedSale = await Sale.findOneAndUpdate(
      { _id: sale._id, status: 'completed' },
      {
        $set: {
          status: 'refunded',
          refundedAt: new Date(),
          refundReason: refundReason || '',
        },
      },
      { session, new: true }
    );
    if (!updatedSale) {
      throw routeError(409, 'Sale was already refunded or updated. Please retry.');
    }

    // Restore stock for each item
    for (const item of sale.items) {
      const product = await Product.findOne({
        _id: item.product,
        ...tenantFilter(req.user),
      }).session(session);
      if (product) {
        const stockBefore = product.stock;
        await Product.findOneAndUpdate(
          { _id: item.product, ...tenantFilter(req.user) },
          { $inc: { stock: item.quantity } },
          { session }
        );
        await StockMovement.create([{
          product: item.product,
          productName: item.name,
          type: 'refund',
          quantity: item.quantity,
          balanceBefore: stockBefore,
          balanceAfter: stockBefore + item.quantity,
          reference: sale.receiptNumber,
          reason: refundReason || 'Refund',
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        }], { session });
      }
    }

    // Revert customer loyalty & spend
    if (sale.customer) {
      const customer = await Customer.findOne({
        _id: sale.customer,
        ...tenantFilter(req.user),
      }).session(session);
      if (customer) {
        const pointsEarned = Math.floor(sale.grandTotal / 10);
        const pointsRedeemed = Number(sale.pointsRedeemed) || 0;
        customer.loyaltyPoints = Math.max(0, (customer.loyaltyPoints || 0) - pointsEarned + pointsRedeemed);
        customer.totalSpend = round2(Math.max(0, (customer.totalSpend || 0) - sale.grandTotal));
        customer.totalVisits = Math.max(0, (customer.totalVisits || 0) - 1);
        customer.purchaseHistory = (customer.purchaseHistory || []).filter(
          (entry) => String(entry.saleId) !== String(sale._id)
        );
        await customer.save({ session });
      }
    }

    await session.commitTransaction();
    session.endSession();

    await updatedSale.populate([
      { path: 'cashier',  select: 'name' },
      { path: 'customer', select: 'name phone loyaltyPoints tier' },
    ]);

    logger.info(`Refund processed: ${sale.receiptNumber} | by ${req.user.name}`);
    res.json(updatedSale);

  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    logger.error(`Refund failed: ${error.message}`);
      res.status(error.statusCode || 500).json({
        message: error.statusCode ? error.message : 'Unable to refund sale',
      });
  }
});

module.exports = router;
