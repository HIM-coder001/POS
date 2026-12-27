const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { body } = require('express-validator');
const Purchase = require('../models/Purchase');
const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const { protect, adminOnly } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');

const PURCHASE_STATUSES = ['draft', 'sent', 'partial', 'received', 'cancelled'];
const PAYMENT_METHODS = ['cash', 'bank', 'mobile_money', 'card', 'credit', 'mixed'];

const derivePaymentStatus = (paidAmount, totalCost) => {
  if (paidAmount <= 0) return 'unpaid';
  if (paidAmount >= totalCost) return 'paid';
  return 'part_paid';
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

router.get('/', protect, async (req, res) => {
  try {
    const purchases = await Purchase.find(tenantFilter(req.user))
      .populate('supplier', 'name')
      .populate('createdBy', 'name')
      .sort({ purchaseDate: -1 });

    res.json(purchases);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get('/summary', protect, adminOnly, async (req, res) => {
  try {
    const match = { ...tenantFilter(req.user), status: { $ne: 'cancelled' } };
    const [summary] = await Purchase.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalPurchases: { $sum: '$totalCost' },
          totalPaid: { $sum: '$paidAmount' },
          totalDue: { $sum: '$balanceDue' },
          count: { $sum: 1 },
        },
      },
    ]);

    const bySupplier = await Purchase.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$supplier',
          total: { $sum: '$totalCost' },
          count: { $sum: 1 },
          due: { $sum: '$balanceDue' },
        },
      },
      { $sort: { total: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: 'suppliers',
          localField: '_id',
          foreignField: '_id',
          as: 'supplier',
        },
      },
      { $unwind: { path: '$supplier', preserveNullAndEmptyArrays: true } },
      { $project: { name: '$supplier.name', total: 1, count: 1, due: 1 } },
    ]);

    res.json({
      summary: summary || { totalPurchases: 0, totalPaid: 0, totalDue: 0, count: 0 },
      bySupplier,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.post(
  '/',
  protect,
  adminOnly,
  [
    body('supplier')
      .notEmpty().withMessage('Supplier is required')
      .isMongoId().withMessage('Supplier must be a valid ID'),
    body('items')
      .isArray({ min: 1 }).withMessage('Items must be a non-empty array'),
    body('items.*.productName')
      .notEmpty().withMessage('Each item must have a product name'),
    body('items.*.productId')
      .optional()
      .isMongoId().withMessage('Each item productId must be a valid ID'),
    body('items.*.quantity')
      .isInt({ min: 1 }).withMessage('Each item quantity must be an integer >= 1'),
    body('items.*.unitCost')
      .isFloat({ gt: 0 }).withMessage('Each item unit cost must be a number > 0'),
    body('purchaseDate')
      .notEmpty().withMessage('Purchase date is required')
      .isISO8601().withMessage('Purchase date must be a valid ISO 8601 date'),
  ],
  validate,
  async (req, res) => {
    let session = null;
    try {
      const { supplier, items, purchaseDate } = req.body;
      const status = req.body.status || 'received';
      if (!PURCHASE_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid purchase status' });
      }
      const paymentMethod = req.body.paymentMethod || 'credit';
      if (!PAYMENT_METHODS.includes(paymentMethod)) {
        return res.status(400).json({ message: 'Invalid payment method' });
      }

      const toNonNegative = (value, field) => {
        const n = Number(value ?? 0);
        if (!Number.isFinite(n) || n < 0) {
          throw Object.assign(new Error(`${field} must be a non-negative number`), { statusCode: 400 });
        }
        return round2(n);
      };

      const paidAmount = toNonNegative(req.body.paidAmount, 'paidAmount');
      const taxAmount = toNonNegative(req.body.taxAmount, 'taxAmount');
      const shippingCost = toNonNegative(req.body.shippingCost, 'shippingCost');
      const additionalCharges = toNonNegative(req.body.additionalCharges, 'additionalCharges');
      const discountAmount = toNonNegative(req.body.discountAmount, 'discountAmount');
      const amountReceived = toNonNegative(req.body.amountReceived, 'amountReceived');
      const dueDate = req.body.dueDate || null;
      const referenceNumber = req.body.referenceNumber || '';
      const warehouse = req.body.warehouse || '';
      const expectedDeliveryDate = req.body.expectedDeliveryDate || null;
      const location = req.body.location || '';
      const supplierInvoiceNumber = req.body.supplierInvoiceNumber || '';
      const notes = req.body.notes || '';
      const internalNotes = req.body.internalNotes || '';
      const attachments = Array.isArray(req.body.attachments) ? req.body.attachments : [];

      const supplierDoc = await Supplier.findOne({ _id: supplier, ...tenantFilter(req.user) });
      if (!supplierDoc) {
        return res.status(400).json({ message: 'Supplier not found' });
      }

      const normalizedItems = [];
      for (const item of items) {
        const quantity = Number(item.quantity);
        const unitCost = round2(Number(item.unitCost));
        const statusReceivesStock = status === 'received' || status === 'partial';

        let quantityReceived = 0;
        if (status === 'received') {
          quantityReceived = item.quantityReceived === undefined || item.quantityReceived === null
            ? quantity
            : clamp(Number(item.quantityReceived) || 0, 0, quantity);
        } else if (status === 'partial') {
          quantityReceived = clamp(Number(item.quantityReceived) || 0, 0, quantity);
        }

        normalizedItems.push({
          product: item.productId || undefined,
          productName: String(item.productName || '').trim(),
          quantity,
          unitCost,
          quantityReceived,
          batchNumber: String(item.batchNumber || '').trim(),
          expiryDate: item.expiryDate || undefined,
          _receivesStock: statusReceivesStock && quantityReceived > 0,
        });
      }

      const itemsSubtotal = round2(
        normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0)
      );
      const charges = round2(taxAmount + shippingCost + additionalCharges - discountAmount);
      const expectedTotal = round2(Math.max(0, itemsSubtotal + charges));
      if (paidAmount > expectedTotal + 0.01) {
        return res.status(400).json({ message: 'paidAmount cannot exceed the purchase total' });
      }
      const paymentStatus = derivePaymentStatus(paidAmount, expectedTotal);

      const businessId = businessIdOf(req.user);
      const poReference = `PO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const stockItems = normalizedItems.filter((item) => item.product && item._receivesStock);

      // Only open a transaction when stock actually needs to move.
      if (stockItems.length > 0) {
        session = await mongoose.startSession();
        session.startTransaction();
      }
      const sessionOpts = session ? { session } : undefined;

      for (const normalized of stockItems) {
        // eslint-disable-next-line no-await-in-loop
        const product = await Product.findOne({ _id: normalized.product, ...tenantFilter(req.user) }).session(session);
        if (!product) {
          const err = new Error(`Product not found for item ${normalized.productName}`);
          err.statusCode = 400;
          throw err;
        }

        const stockBefore = product.stock;
        const onHand = Math.max(0, stockBefore);
        const totalQty = onHand + normalized.quantityReceived;
        const weightedCost = totalQty > 0
          ? round2(((Number(product.costPrice) || 0) * onHand + normalized.unitCost * normalized.quantityReceived) / totalQty)
          : normalized.unitCost;

        // eslint-disable-next-line no-await-in-loop
        await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          {
            $inc: { stock: normalized.quantityReceived },
            $set: { costPrice: weightedCost, supplier: supplier },
          },
          sessionOpts
        );

        // eslint-disable-next-line no-await-in-loop
        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'purchase',
          quantity: normalized.quantityReceived,
          balanceBefore: stockBefore,
          balanceAfter: stockBefore + normalized.quantityReceived,
          reference: poReference,
          reason: 'Purchased stock received',
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        }], sessionOpts);
      }

      const itemDocs = normalizedItems.map(({ _receivesStock, ...rest }) => rest);

      const purchase = new Purchase({
        businessId,
        supplier,
        branch: req.user.branch,
        items: itemDocs,
        purchaseDate,
        status,
        paymentStatus,
        paymentMethod,
        paidAmount,
        taxAmount,
        shippingCost,
        additionalCharges,
        discountAmount,
        amountReceived,
        dueDate,
        referenceNumber: referenceNumber || poReference,
        warehouse,
        expectedDeliveryDate,
        location,
        supplierInvoiceNumber,
        notes,
        internalNotes,
        attachments,
        totalCost: 0,
        createdBy: req.user._id,
      });

      await purchase.save(sessionOpts);

      if (session) {
        await session.commitTransaction();
        session.endSession();
        session = null;
      }

      await purchase.populate([
        { path: 'supplier', select: 'name' },
        { path: 'createdBy', select: 'name' },
        { path: 'items.product', select: 'name sku barcode' },
      ]);

      res.status(201).json(purchase);
    } catch (error) {
      if (session) {
        await session.abortTransaction().catch(() => {});
        session.endSession();
      }
      res.status(error.statusCode || 500).json({ message: error.message });
    }
  }
);

// ── PUT /api/purchases/:id/payment — record a supplier payment ────────────────
router.put('/:id/payment', protect, adminOnly, async (req, res) => {
  try {
    const purchase = await Purchase.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!purchase) return res.status(404).json({ message: 'Purchase not found' });
    if (purchase.status === 'cancelled') {
      return res.status(400).json({ message: 'Cannot record a payment against a cancelled purchase' });
    }
    const amount = round2(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: 'A positive payment amount is required' });
    }
    const outstanding = round2(Math.max(0, purchase.totalCost - (Number(purchase.paidAmount) || 0)));
    if (amount > outstanding + 0.01) {
      return res.status(400).json({ message: `Payment exceeds outstanding balance of KES ${outstanding.toLocaleString()}` });
    }
    if (req.body.paymentMethod) {
      if (!PAYMENT_METHODS.includes(req.body.paymentMethod)) {
        return res.status(400).json({ message: 'Invalid payment method' });
      }
      purchase.paymentMethod = req.body.paymentMethod;
    }
    purchase.paidAmount = round2((Number(purchase.paidAmount) || 0) + amount);
    purchase.balanceDue = round2(Math.max(0, purchase.totalCost - purchase.paidAmount));
    purchase.paymentStatus = derivePaymentStatus(purchase.paidAmount, purchase.totalCost);
    await purchase.save();

    await purchase.populate([
      { path: 'supplier', select: 'name' },
      { path: 'createdBy', select: 'name' },
    ]);
    res.json(purchase);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// ── PUT /api/purchases/:id/cancel — cancel an unpaid purchase and reverse stock ─
router.put('/:id/cancel', protect, adminOnly, async (req, res) => {
  let session = null;
  try {
    const purchase = await Purchase.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!purchase) return res.status(404).json({ message: 'Purchase not found' });
    if (purchase.status === 'cancelled') {
      return res.status(400).json({ message: 'Purchase is already cancelled' });
    }
    if ((Number(purchase.paidAmount) || 0) > 0) {
      return res.status(400).json({ message: 'Cannot cancel a purchase with recorded payments' });
    }

    const businessId = businessIdOf(req.user);
    const toReverse = (purchase.items || []).filter(
      (item) => item.product && Number(item.quantityReceived) > 0 && purchase.status !== 'draft' && purchase.status !== 'sent'
    );

    if (toReverse.length > 0) {
      session = await mongoose.startSession();
      session.startTransaction();
      for (const item of toReverse) {
        const qty = Number(item.quantityReceived);
        // eslint-disable-next-line no-await-in-loop
        const product = await Product.findOne({ _id: item.product, ...tenantFilter(req.user) }).session(session);
        if (!product) continue;
        const stockBefore = product.stock;
        // eslint-disable-next-line no-await-in-loop
        await Product.findOneAndUpdate(
          { _id: product._id, ...tenantFilter(req.user) },
          { $inc: { stock: -qty } },
          { session }
        );
        // eslint-disable-next-line no-await-in-loop
        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'adjustment',
          quantity: -qty,
          balanceBefore: stockBefore,
          balanceAfter: stockBefore - qty,
          reference: purchase.referenceNumber,
          reason: 'Purchase cancelled',
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        }], { session });
      }
    }

    purchase.status = 'cancelled';
    purchase.balanceDue = 0;
    await purchase.save(session ? { session } : undefined);

    if (session) {
      await session.commitTransaction();
      session.endSession();
      session = null;
    }

    await purchase.populate([
      { path: 'supplier', select: 'name' },
      { path: 'createdBy', select: 'name' },
    ]);
    res.json(purchase);
  } catch (error) {
    if (session) {
      await session.abortTransaction().catch(() => {});
      session.endSession();
    }
    res.status(error.statusCode || 500).json({ message: error.message });
  }
});

module.exports = router;
