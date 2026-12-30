const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const mongoose = require('mongoose');
const { z } = require('zod');
const Purchase = require('../models/Purchase');
const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const ProductVariant = require('../models/ProductVariant');
const PharmacyBatch = require('../models/PharmacyBatch');
const SerialUnit = require('../models/SerialUnit');
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody } = require('../middleware/zodValidate');
const { emptyToUndefined, objectId, requiredNumber, optionalNumber } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2, toCents, fromCents, sumCents } = require('../utils/money');
const { parseUtcDateOnly } = require('../utils/pharmacy');
const { normalizeSerialList } = require('../utils/serials');

const PURCHASE_STATUSES = ['draft', 'sent', 'partial', 'received', 'cancelled'];
const PAYMENT_METHODS = ['cash', 'bank', 'mobile_money', 'card', 'credit', 'mixed'];

const isoDateString = (message) =>
  z.string().trim().min(1, message).max(40)
    .regex(/^\d{4}-\d{2}-\d{2}/, message)
    .refine((value) => !Number.isNaN(Date.parse(value)), message);

const optionalDateString = z.preprocess(
  emptyToUndefined,
  z.string().trim().max(40)
    .regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid date format')
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date')
    .optional()
);

const purchaseItemSchema = z.object({
  productId: z.preprocess(emptyToUndefined, objectId.optional()),
  product: z.preprocess(emptyToUndefined, objectId.optional()),
  variantId: z.preprocess(emptyToUndefined, objectId.optional()),
  productName: z.string().trim().min(1, 'Each item must have a product name').max(200),
  quantity: requiredNumber({ int: true, min: 1, message: 'Each item quantity must be an integer >= 1' }),
  unitCost: requiredNumber({ min: 0.01, max: 1e12, message: 'Each item unit cost must be a number > 0' }),
  quantityReceived: optionalNumber({ min: 0, max: 1e12 }),
  batchNumber: z.string().max(100).optional(),
  expiryDate: optionalDateString,
  serials: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
}).strip();

const purchaseCreateSchema = z.object({
  supplier: objectId,
  items: z.array(purchaseItemSchema).min(1, 'Items must be a non-empty array'),
  purchaseDate: isoDateString('Purchase date must be a valid ISO 8601 date'),
  status: z.string().max(30).optional(),
  paymentMethod: z.string().max(40).optional(),
  paidAmount: optionalNumber({ max: 1e12 }),
  taxAmount: optionalNumber({ max: 1e12 }),
  shippingCost: optionalNumber({ max: 1e12 }),
  additionalCharges: optionalNumber({ max: 1e12 }),
  discountAmount: optionalNumber({ max: 1e12 }),
  amountReceived: optionalNumber({ max: 1e12 }),
  dueDate: optionalDateString,
  expectedDeliveryDate: optionalDateString,
  referenceNumber: z.string().trim().max(120).optional(),
  warehouse: z.string().max(120).optional(),
  location: z.string().max(120).optional(),
  supplierInvoiceNumber: z.string().trim().max(120).optional(),
  notes: z.string().max(2000).optional(),
  internalNotes: z.string().max(2000).optional(),
  attachments: z.array(z.object({
    name: z.string().max(255).optional(),
    url: z.string().max(1500).optional(),
    type: z.string().max(100).optional(),
  }).strip()).max(20).optional(),
}).strip();

const purchasePaymentSchema = z.object({
  amount: z.unknown(),
  paymentMethod: z.string().max(40).optional(),
}).strip();

const derivePaymentStatus = (paidAmount, totalCost) => {
  if (paidAmount <= 0) return 'unpaid';
  if (paidAmount >= totalCost) return 'paid';
  return 'part_paid';
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

router.get('/', protect, requirePermission('purchases'), requireModule('purchases'), async (req, res) => {
  try {
    const purchases = await Purchase.find(tenantFilter(req.user))
      .populate('supplier', 'name')
      .populate('createdBy', 'name')
      .sort({ purchaseDate: -1 });

    res.json(purchases);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

router.get('/summary', protect, requirePermission('purchases'), requireModule('purchases'), async (req, res) => {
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
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

router.post(
  '/',
  protect,
  requirePermission('purchases'),
  requireModule('purchases'),
  validateBody(purchaseCreateSchema),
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

        const { serials: itemSerials, duplicates: duplicateSerials } = normalizeSerialList(item.serials);
        if (duplicateSerials.length > 0) {
          throw Object.assign(
            new Error(`Duplicate serial numbers: ${duplicateSerials.join(', ')}`),
            { statusCode: 400 }
          );
        }

        normalizedItems.push({
          product: item.productId || item.product || undefined,
          variant: item.variantId || undefined,
          productName: String(item.productName || '').trim(),
          quantity,
          unitCost,
          quantityReceived,
          batchNumber: String(item.batchNumber || '').trim(),
          expiryDate: item.expiryDate || undefined,
          serials: itemSerials.length > 0 ? itemSerials : undefined,
          _receivesStock: statusReceivesStock && quantityReceived > 0,
        });
      }

      const itemsSubtotalCents = sumCents(
        normalizedItems.map((item) => toCents(item.unitCost) * Math.trunc(item.quantity))
      );
      const itemsSubtotal = fromCents(itemsSubtotalCents);
      const chargesCents = toCents(taxAmount) + toCents(shippingCost) + toCents(additionalCharges) - toCents(discountAmount);
      const expectedTotal = fromCents(Math.max(0, itemsSubtotalCents + chargesCents));
      if (paidAmount > expectedTotal + 0.01) {
        return res.status(400).json({ message: 'paidAmount cannot exceed the purchase total' });
      }
      const paymentStatus = derivePaymentStatus(paidAmount, expectedTotal);

      const businessId = businessIdOf(req.user);
      const poReference = `PO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const finalReference = referenceNumber || poReference;
      const registeredSerials = [];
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

        const itemSerials = normalized.serials || [];
        let receivedVariant = null;
        if (product.hasVariants === true) {
          if (!normalized.variant) {
            const err = new Error(`Select a variant for "${product.name}" before receiving stock.`);
            err.statusCode = 400;
            throw err;
          }
          // eslint-disable-next-line no-await-in-loop
          receivedVariant = await ProductVariant.findOne({
            _id: normalized.variant,
            product: product._id,
            ...tenantFilter(req.user),
            isActive: true,
          }).session(session);
          if (!receivedVariant) {
            const err = new Error(`Variant not found for "${product.name}".`);
            err.statusCode = 400;
            throw err;
          }
          normalized.variantLabel = receivedVariant.label;
        } else if (normalized.variant) {
          const err = new Error(`Product "${product.name}" does not have variants.`);
          err.statusCode = 400;
          throw err;
        }
        if (product.trackSerials === true) {
          if (itemSerials.length !== normalized.quantityReceived) {
            const err = new Error(
              `Enter ${normalized.quantityReceived} serial number(s) for "${product.name}" (${itemSerials.length} provided).`
            );
            err.statusCode = 400;
            throw err;
          }
          // eslint-disable-next-line no-await-in-loop
          const existingSerials = await SerialUnit.find({
            ...tenantFilter(req.user),
            serial: { $in: itemSerials },
          }).session(session);
          if (existingSerials.length > 0) {
            const err = new Error(
              `Serial number(s) already registered: ${existingSerials.map((u) => u.serial).join(', ')}`
            );
            err.statusCode = 409;
            throw err;
          }
          const now = new Date();
          const docs = itemSerials.map((serial) => ({
            businessId,
            branch: req.user.branch,
            product: product._id,
            productName: product.name,
            sku: product.sku || '',
            serial,
            status: 'in_stock',
            costPrice: normalized.unitCost,
            warrantyMonths: Number(product.warrantyMonths) || 0,
            receivedAt: now,
            receivedBy: req.user._id,
            receivedByName: req.user.name || '',
            purchaseReference: finalReference,
            history: [{
              status: 'in_stock',
              at: now,
              reference: finalReference,
              note: 'Purchase received',
              by: req.user._id,
              byName: req.user.name || '',
            }],
          }));
          // eslint-disable-next-line no-await-in-loop
          await SerialUnit.insertMany(docs, { ...(sessionOpts || {}), ordered: true });
          registeredSerials.push(...itemSerials);
        } else if (itemSerials.length > 0) {
          const err = new Error(`Product "${product.name}" is not serial-tracked.`);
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

        if (receivedVariant) {
          // eslint-disable-next-line no-await-in-loop
          await ProductVariant.findOneAndUpdate(
            { _id: receivedVariant._id, ...tenantFilter(req.user) },
            { $inc: { stock: normalized.quantityReceived } },
            { session }
          );
        }

        // eslint-disable-next-line no-await-in-loop
        await StockMovement.create([{
          product: product._id,
          productName: product.name,
          type: 'purchase',
          quantity: normalized.quantityReceived,
          balanceBefore: stockBefore,
          balanceAfter: stockBefore + normalized.quantityReceived,
          reference: poReference,
          reason: receivedVariant
            ? `Purchased stock received (${receivedVariant.label})`
            : 'Purchased stock received',
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        }], sessionOpts);

        const batchNumber = String(normalized.batchNumber || '').trim();
        const expiryDate = parseUtcDateOnly(normalized.expiryDate);
        if (batchNumber && expiryDate) {
          // eslint-disable-next-line no-await-in-loop
          const existingBatch = await PharmacyBatch.findOne({
            product: product._id,
            batchNumber,
            expiryDate,
            ...tenantFilter(req.user),
          }).session(session);

          if (existingBatch) {
            const prevQty = Number(existingBatch.quantity) || 0;
            const prevCost = Number(existingBatch.costPrice) || 0;
            const nextQty = prevQty + normalized.quantityReceived;
            const nextCost = nextQty > 0
              ? round2((prevQty * prevCost + normalized.unitCost * normalized.quantityReceived) / nextQty)
              : normalized.unitCost;
            // eslint-disable-next-line no-await-in-loop
            await PharmacyBatch.findOneAndUpdate(
              { _id: existingBatch._id, ...tenantFilter(req.user) },
              {
                $inc: { quantity: normalized.quantityReceived, initialQuantity: normalized.quantityReceived },
                $set: { costPrice: nextCost, lastAdjustedAt: new Date(), lastAdjustReason: 'Purchase received' },
              },
              { session }
            );
          } else {
            // eslint-disable-next-line no-await-in-loop
            await PharmacyBatch.create([{
              businessId,
              branch: req.user.branch,
              product: product._id,
              productName: product.name,
              batchNumber,
              quantity: normalized.quantityReceived,
              initialQuantity: normalized.quantityReceived,
              expiryDate,
              costPrice: normalized.unitCost,
              supplier,
              receivedBy: req.user._id,
              receivedByName: req.user.name || '',
            }], sessionOpts);
          }
        }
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

      if (registeredSerials.length > 0) {
        await SerialUnit.updateMany(
          { ...tenantFilter(req.user), serial: { $in: registeredSerials } },
          { $set: { purchase: purchase._id } },
          sessionOpts
        );
      }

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
router.put('/:id/payment', protect, requirePermission('purchases'), requireModule('purchases'), validateBody(purchasePaymentSchema), async (req, res) => {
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
    const outstanding = fromCents(Math.max(0, toCents(purchase.totalCost) - toCents(purchase.paidAmount || 0)));
    if (amount > outstanding + 0.01) {
      return res.status(400).json({ message: `Payment exceeds outstanding balance of KES ${outstanding.toLocaleString()}` });
    }
    if (req.body.paymentMethod) {
      if (!PAYMENT_METHODS.includes(req.body.paymentMethod)) {
        return res.status(400).json({ message: 'Invalid payment method' });
      }
      purchase.paymentMethod = req.body.paymentMethod;
    }
    purchase.paidAmount = fromCents(toCents(purchase.paidAmount || 0) + toCents(amount));
    purchase.balanceDue = fromCents(Math.max(0, toCents(purchase.totalCost) - toCents(purchase.paidAmount)));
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
router.put('/:id/cancel', protect, requirePermission('purchases'), requireModule('purchases'), async (req, res) => {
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

        if (item.variant) {
          // eslint-disable-next-line no-await-in-loop
          const variant = await ProductVariant.findOne({
            _id: item.variant,
            product: item.product,
            ...tenantFilter(req.user),
          }).session(session);
          const variantStock = Number(variant?.stock) || 0;
          const take = Math.min(variantStock, qty);
          if (variant && take > 0) {
            // eslint-disable-next-line no-await-in-loop
            await ProductVariant.findOneAndUpdate(
              { _id: variant._id, ...tenantFilter(req.user) },
              { $inc: { stock: -take } },
              { session }
            );
          }
        }

        const itemSerials = Array.isArray(item.serials) ? item.serials : [];
        if (itemSerials.length > 0) {
          const now = new Date();
          // eslint-disable-next-line no-await-in-loop
          await SerialUnit.updateMany(
            {
              ...tenantFilter(req.user),
              product: item.product,
              serial: { $in: itemSerials },
              status: 'in_stock',
            },
            {
              $set: { status: 'written_off', lastAdjustedAt: now, lastAdjustReason: 'Purchase cancelled' },
              $push: {
                history: {
                  status: 'written_off',
                  at: now,
                  reference: purchase.referenceNumber || '',
                  note: 'Purchase cancelled',
                  by: req.user._id,
                  byName: req.user.name || '',
                },
              },
            },
            { session }
          );
        }

        const batchNumber = String(item.batchNumber || '').trim();
        const expiryDate = parseUtcDateOnly(item.expiryDate);
        if (batchNumber && expiryDate) {
          // eslint-disable-next-line no-await-in-loop
          const batch = await PharmacyBatch.findOne({
            product: item.product,
            batchNumber,
            expiryDate,
            ...tenantFilter(req.user),
          }).session(session);
          const batchQty = Number(batch?.quantity) || 0;
          if (batch && batchQty > 0) {
            const take = Math.min(batchQty, qty);
            // eslint-disable-next-line no-await-in-loop
            await PharmacyBatch.findOneAndUpdate(
              { _id: batch._id, ...tenantFilter(req.user) },
              { $inc: { quantity: -take } },
              { session }
            );
          }
        }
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
