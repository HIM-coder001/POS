const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { z } = require('zod');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const ProductVariant = require('../models/ProductVariant');
const PharmacyBatch = require('../models/PharmacyBatch');
const SerialUnit = require('../models/SerialUnit');
const Customer = require('../models/Customer');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const Payment = require('../models/Payment');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { hasPermission } = require('../config/roles');
const { isModuleEnabled } = require('../config/industries');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const logger = require('../utils/logger');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const {
  round2,
  roundQuantity,
  expectedStkAmount,
  toCents,
  fromCents,
  percentOfCents,
  multiplyCents,
  sumCents,
} = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { claimMpesaPayment } = require('../utils/mpesaClaim');
const { encodeCursor, decodeCursor, cursorCondition, escapeRegex } = require('../utils/pagination');
const { dayBoundsEAT } = require('../utils/dates');
const { startOfUtcDay } = require('../utils/pharmacy');
const { MIN_AGE_YEARS, calculateAge } = require('../utils/age');
const { normalizeSerialList, computeWarrantyEnd } = require('../utils/serials');
const { buildVariantSnapshot } = require('../utils/variants');
const { resolveWholesaleTier, creditAvailable } = require('../utils/wholesale');
const { resolveSellingUnit, toBaseQuantity } = require('../utils/bulkUnits');
const {
  objectId,
  requiredNumber,
  optionalNumber,
  pageParam,
  limitParam,
  searchParam,
  dateParam,
  emptyToUndefined,
} = require('../validators/common');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

const GATEWAY_FOR_METHOD = {
  cash: 'gatewayCash',
  card: 'gatewayCard',
  mpesa: 'gatewayMpesa',
  split: 'gatewaySplit',
};

const POPULATE_SALE = [
  { path: 'cashier', select: 'name' },
  { path: 'customer', select: 'name phone loyaltyPoints tier' },
];

const optionalObjectId = z.preprocess(emptyToUndefined, objectId.optional());

const prescriptionSchema = z.object({
  patientName: z.string().trim().min(1, 'Patient name is required').max(150),
  prescriberName: z.string().trim().min(1, 'Prescriber name is required').max(150),
  prescriptionNumber: z.string().trim().min(1, 'Prescription number is required').max(100),
  notes: z.string().trim().max(500).optional(),
}).strip();

const optionalPrescription = z.preprocess((value) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  if (typeof value === 'object' && !Array.isArray(value)) {
    const fields = ['patientName', 'prescriberName', 'prescriptionNumber', 'notes'];
    const isEmpty = fields.every(
      (field) => value[field] === undefined || value[field] === null || String(value[field]).trim() === ''
    );
    if (isEmpty) return undefined;
  }
  return value;
}, prescriptionSchema.optional());

const checkoutSchema = z.object({
  items: z.array(z.object({
    productId: objectId,
    quantity: requiredNumber({ min: 0.000001, message: 'Quantity must be at least 0.000001' }),
    serials: z.array(z.string().trim().min(1).max(120)).max(2000).optional(),
    variantId: optionalObjectId,
    unitName: z.preprocess(emptyToUndefined, z.string().trim().max(40).optional()),
  })).min(1, 'Cart must have at least one item'),
  paymentMethod: z.enum(['cash', 'card', 'mpesa', 'split', 'credit'], { message: 'Invalid payment method' }),
  customerId: optionalObjectId,
  discount: optionalNumber({ min: 0, message: 'Discount must be non-negative' }),
  pointsRedeemed: optionalNumber({ min: 0, int: true, message: 'Points must be non-negative integers' }),
  splitPayments: z.array(z.object({
    method: z.enum(['cash', 'card', 'mpesa']),
    amount: requiredNumber({ min: 0 }),
    checkoutRequestId: z.string().max(200).optional(),
    ref: z.string().max(100).optional(),
  })).optional(),
  overrideToken: z.string().max(4096).optional(),
  mpesaCheckoutRequestId: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  prescription: optionalPrescription,
});

const refundSchema = z.object({
  refundReason: z.string().max(300).optional(),
  reason: z.string().max(300).optional(),
});

const voidSchema = z.object({
  reason: z.string().max(300).optional(),
});

const saleListQuerySchema = z.object({
  page: pageParam(1),
  limit: limitParam(100, 20),
  cursor: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(500).optional()),
  date: dateParam,
  search: searchParam,
  status: z.preprocess(
    emptyToUndefined,
    z.enum(['completed', 'refunded', 'voided']).optional()
  ),
});

const idParamsSchema = z.object({ id: objectId });

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function checkoutFingerprint(body, user, businessId, idempotencyKey) {
  const normalizedItems = body.items
    .map((item) => {
      const { serials } = normalizeSerialList(item.serials);
      const entry = { productId: String(item.productId), quantity: Number(item.quantity) };
      if (item.variantId) entry.variantId = String(item.variantId);
      if (item.unitName) entry.unitName = String(item.unitName);
      if (serials.length > 0) entry.serials = serials.sort();
      return entry;
    })
    .sort((a, b) => a.productId.localeCompare(b.productId)
      || a.quantity - b.quantity
      || (a.variantId || '').localeCompare(b.variantId || '')
      || (a.unitName || '').localeCompare(b.unitName || '')
      || (a.serials || []).join(',').localeCompare((b.serials || []).join(',')));
  const payload = {
    businessId: businessId ? String(businessId) : null,
    branch: user.branch || null,
    items: normalizedItems,
    paymentMethod: body.paymentMethod,
    customer: body.customerId ? String(body.customerId) : null,
    discount: round2(Number(body.discount) || 0),
    pointsRedeemed: Number(body.pointsRedeemed) || 0,
    mpesaCheckoutRequestId: body.mpesaCheckoutRequestId || null,
    splitPayments: body.paymentMethod === 'split'
      ? (body.splitPayments || []).map((p) => ({
        method: p.method,
        amount: round2(Number(p.amount)),
        checkoutRequestId: p.checkoutRequestId || null,
      }))
      : null,
    prescription: body.prescription
      ? {
        patientName: body.prescription.patientName,
        prescriberName: body.prescription.prescriberName,
        prescriptionNumber: body.prescription.prescriptionNumber,
        notes: body.prescription.notes || '',
      }
      : null,
    idempotencyKey,
  };
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex');
}

function findSaleLean(filter) {
  const query = Sale.findOne(filter);
  if (query && typeof query.lean === 'function') return query.lean();
  return query;
}

async function populateSaleDoc(sale) {
  if (sale && typeof sale.populate === 'function') {
    await sale.populate(POPULATE_SALE);
  }
  return sale;
}

async function restoreIngredientUsage({ sale, req, session, reason }) {
  const usage = Array.isArray(sale.ingredientUsage) ? sale.ingredientUsage : [];
  for (const ingredient of usage) {
    const productId = ingredient.product?._id || ingredient.product;
    const quantity = roundQuantity(Number(ingredient.quantity) || 0);
    if (!productId || quantity <= 0) continue;

    // eslint-disable-next-line no-await-in-loop
    const stockUpdate = await Product.findOneAndUpdate(
      { _id: productId, ...tenantFilter(req.user) },
      { $inc: { stock: quantity } },
      { session, new: true }
    );
    if (!stockUpdate) continue;

    const balanceAfter = roundQuantity(Number(stockUpdate.stock) || 0);
    const balanceBefore = roundQuantity(balanceAfter - quantity);
    // eslint-disable-next-line no-await-in-loop
    await StockMovement.create([{
      product: productId,
      productName: ingredient.productName || 'Ingredient',
      type: 'refund',
      quantity,
      balanceBefore,
      balanceAfter,
      reference: sale.receiptNumber,
      reason,
      performedBy: req.user._id,
      performedByName: req.user.name,
      branch: sale.branch || req.user.branch,
      businessId: businessIdOf(req.user),
    }], { session });
  }
}

async function restoreBatchUsage({ sale, req, session }) {
  const usage = Array.isArray(sale.batchUsage) ? sale.batchUsage : [];
  for (const entry of usage) {
    const batchId = entry.batch?._id || entry.batch;
    const productId = entry.product?._id || entry.product;
    const quantity = Number(entry.quantity) || 0;
    if (!batchId || !productId || quantity <= 0) continue;
    // Product aggregate stock is restored by the sale-item loop; only the batch allocation returns here.
    // eslint-disable-next-line no-await-in-loop
    await PharmacyBatch.findOneAndUpdate(
      { _id: batchId, product: productId, ...tenantFilter(req.user) },
      { $inc: { quantity } },
      { session }
    );
  }
}

async function restoreSerialUsage({ sale, req, session, reason }) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  for (const item of items) {
    if (!Array.isArray(item.serials)) continue;
    for (const entry of item.serials) {
      const serialUnitId = entry.serialUnit?._id || entry.serialUnit;
      if (!serialUnitId) continue;
      const now = new Date();
      // eslint-disable-next-line no-await-in-loop
      await SerialUnit.findOneAndUpdate(
        { _id: serialUnitId, ...tenantFilter(req.user), status: 'sold', sale: sale._id },
        {
          $set: { status: 'in_stock', lastAdjustedAt: now, lastAdjustReason: reason },
          $unset: {
            sale: '',
            soldAt: '',
            receiptNumber: '',
            customer: '',
            customerName: '',
            soldByName: '',
            warrantyStart: '',
            warrantyEnd: '',
          },
          $push: {
            history: {
              status: 'in_stock',
              at: now,
              reference: sale.receiptNumber || '',
              note: reason,
              by: req.user._id,
              byName: req.user.name || '',
            },
          },
        },
        { session }
      );
    }
  }
}

const isDuplicateKey = (err) => err && (err.code === 11000 || err.code === 11001);

async function restoreVariantUsage({ sale, req, session }) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  for (const item of items) {
    const variantId = item.variant?.variantId || item.variant;
    const quantity = roundQuantity(Number(item.bulkUnit?.baseQuantity ?? item.quantity) || 0);
    if (!variantId || !item.product || quantity <= 0) continue;
    // Product aggregate stock is restored by the sale-item loop; variant units return here.
    // eslint-disable-next-line no-await-in-loop
    await ProductVariant.findOneAndUpdate(
      { _id: variantId, product: item.product, ...tenantFilter(req.user) },
      { $inc: { stock: quantity } },
      { session }
    );
  }
}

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

// ── POST /api/sales — create new sale (checkout) ──────────────────────────────
router.post('/', protect, requirePermission('pos'), requireModule('pos'), validateBody(checkoutSchema), async (req, res) => {
  const headerKey = String(req.get('idempotency-key') || '').trim();
  const idempotencyKey = headerKey || req.body.idempotencyKey || '';
  if (idempotencyKey.length > 128) {
    return res.status(400).json({ message: 'Idempotency key must be at most 128 characters' });
  }

  const businessId = businessIdOf(req.user);
  const idempotencyHash = idempotencyKey
    ? checkoutFingerprint(req.body, req.user, businessId, idempotencyKey)
    : null;

  try {
    if (idempotencyKey) {
      const existing = await findSaleLean({ businessId, idempotencyKey });
      if (existing) {
        if (existing.idempotencyHash === idempotencyHash) {
          res.set('X-Idempotent-Replay', 'true');
          return res.status(200).json(existing);
        }
        return res.status(409).json({ message: 'Idempotency key was already used for a different sale' });
      }
    }

    // Settings are read-only for the checkout; keep query outside the transaction session chain.
    const businessSettings = await BusinessSetting.findOne(tenantFilter(req.user)).select(
      'vatEnabled vatRate preventOverselling allowDiscounts requireCustomerOnSale ' +
      'gatewayCash gatewayCard gatewayMpesa gatewaySplit businessType enabledModules'
    );

    const {
      items,
      paymentMethod,
      customerId,
      discount = 0,
      pointsRedeemed = 0,
      splitPayments,
      overrideToken,
      prescription,
    } = req.body;

    const gatewayField = GATEWAY_FOR_METHOD[paymentMethod];
    if (gatewayField && businessSettings && businessSettings[gatewayField] === false) {
      throw routeError(400, `${paymentMethod} payments are disabled in business settings.`);
    }
    const wholesaleEnabled = isModuleEnabled(
      businessSettings?.businessType,
      businessSettings?.enabledModules,
      'wholesale'
    );
    if (paymentMethod === 'credit') {
      if (!wholesaleEnabled) throw routeError(403, 'Credit sales require the wholesale module.');
      if (!customerId) throw routeError(400, 'Select a wholesale customer for a credit sale.');
    }
    if (businessSettings?.requireCustomerOnSale === true && !customerId) {
      throw routeError(400, 'A customer must be selected for every sale.');
    }
    if (Number(pointsRedeemed) > 0 && !customerId) {
      throw routeError(400, 'Select a customer before redeeming loyalty points.');
    }

    const sale = await withTransaction(async (session) => {
      const vatEnabled = businessSettings?.vatEnabled !== false;
      const vatRate = vatEnabled ? Number(businessSettings?.vatRate ?? 0) : 0;
      const enforceStock = businessSettings?.preventOverselling !== false;
      const pharmacyEnabled = isModuleEnabled(
        businessSettings?.businessType,
        businessSettings?.enabledModules,
        'pharmacy'
      );
      const todayStart = startOfUtcDay();
      const prescriptionRequiredItems = [];
      const ageRestrictedItems = [];
      const batchUsage = [];
      const saleId = new mongoose.Types.ObjectId();
      const soldAt = new Date();
      const serialsEnabled = isModuleEnabled(
        businessSettings?.businessType,
        businessSettings?.enabledModules,
        'serials'
      );
      const variantsEnabled = isModuleEnabled(
        businessSettings?.businessType,
        businessSettings?.enabledModules,
        'variants'
      );
      const bulkUnitsEnabled = isModuleEnabled(
        businessSettings?.businessType,
        businessSettings?.enabledModules,
        'bulk_units'
      );
      let serialsSold = 0;

      const subtotalParts = [];
      const vatableParts = [];
      const enrichedItems = [];
      const stockMovementDrafts = [];

      for (const item of items) {
        // eslint-disable-next-line no-await-in-loop
        const product = await Product.findOne({
          _id: item.productId,
          ...tenantFilter(req.user),
        }).session(session);
        if (!product) throw routeError(404, `Product ${item.productId} not found`);

        const bulkConfigured = bulkUnitsEnabled
          && Array.isArray(product.bulkUnits)
          && product.bulkUnits.length > 0;
        let sellingUnit = null;
        if (item.unitName) {
          if (!bulkConfigured) {
            throw routeError(400, `Product "${product.name}" does not have bulk units.`);
          }
          sellingUnit = resolveSellingUnit(product, item.unitName);
          if (!sellingUnit) {
            throw routeError(400, `Unknown unit "${item.unitName}" for "${product.name}".`);
          }
          if (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
            throw routeError(
              400,
              `Quantity for "${product.name} (${sellingUnit.name})" must be a whole number of at least 1.`
            );
          }
        }
        if (!bulkConfigured && !Number.isInteger(Number(item.quantity))) {
          throw routeError(400, 'Quantity must be an integer of at least 1');
        }
        const bulkUnitSnapshot = bulkConfigured
          ? {
            name: sellingUnit ? sellingUnit.name : (product.unit || 'unit'),
            baseUnit: product.unit || 'unit',
            factor: sellingUnit ? sellingUnit.factor : 1,
            baseQuantity: toBaseQuantity(item.quantity, sellingUnit ? sellingUnit.factor : 1),
          }
          : null;
        const baseQuantity = bulkUnitSnapshot ? bulkUnitSnapshot.baseQuantity : Number(item.quantity);

        let selectedVariant = null;
        if (variantsEnabled && product.hasVariants === true) {
          if (!item.variantId) {
            throw routeError(400, `Select a variant for "${product.name}".`);
          }
          // eslint-disable-next-line no-await-in-loop
          selectedVariant = await ProductVariant.findOne({
            _id: item.variantId,
            product: product._id,
            ...tenantFilter(req.user),
            isActive: true,
          }).session(session);
          if (!selectedVariant) {
            throw routeError(400, `Variant not found for "${product.name}".`);
          }
          if (enforceStock && selectedVariant.stock < baseQuantity) {
            throw routeError(
              400,
              `Insufficient stock for "${product.name} (${selectedVariant.label})". Available: ${selectedVariant.stock}`
            );
          }
        } else if (variantsEnabled && item.variantId) {
          throw routeError(400, `Product "${product.name}" does not have variants.`);
        }

        if (enforceStock && product.stock < baseQuantity) {
          throw routeError(400, `Insufficient stock for "${product.name}". Available: ${product.stock}`);
        }
        const baseUnitPrice = round2(
          sellingUnit ? sellingUnit.price : (selectedVariant ? selectedVariant.price : product.price)
        );
        let unitPrice = baseUnitPrice;
        let wholesaleTier = null;
        if (wholesaleEnabled) {
          const tierMatch = resolveWholesaleTier(baseUnitPrice, product.wholesaleTiers, item.quantity);
          if (tierMatch) {
            unitPrice = tierMatch.price;
            wholesaleTier = tierMatch.tier;
          }
        }
        const unitSku = selectedVariant ? selectedVariant.sku : product.sku;
        if (product.requiresPrescription === true) {
          prescriptionRequiredItems.push(product.name);
        }
        if (product.ageRestricted === true) {
          ageRestrictedItems.push({
            product: product._id,
            name: product.name,
            quantity: item.quantity,
          });
        }

        let itemCostPrice = selectedVariant
          ? round2(Number(selectedVariant.costPrice) || Number(product.costPrice) || 0)
          : round2(Number(product.costPrice) || 0);
        if (sellingUnit) itemCostPrice = round2(itemCostPrice * sellingUnit.factor);
        if (pharmacyEnabled) {
          // eslint-disable-next-line no-await-in-loop
          const batches = await PharmacyBatch.find({
            product: product._id,
            ...tenantFilter(req.user),
            quantity: { $gt: 0 },
          }).sort({ expiryDate: 1, createdAt: 1 }).session(session);

          if (Array.isArray(batches) && batches.length > 0) {
            const sellable = batches.filter(
              (batch) => new Date(batch.expiryDate).getTime() >= todayStart.getTime()
            );
            const available = sellable.reduce((sum, batch) => sum + (Number(batch.quantity) || 0), 0);
            if (available < item.quantity) {
              throw routeError(
                400,
                `Insufficient unexpired stock for "${product.name}". Available: ${available}`
              );
            }

            let remaining = item.quantity;
            let costCentsTotal = 0;
            for (const batch of sellable) {
              if (remaining <= 0) break;
              const take = Math.min(Number(batch.quantity) || 0, remaining);
              if (take <= 0) continue;
              // eslint-disable-next-line no-await-in-loop
              const batchUpdate = await PharmacyBatch.findOneAndUpdate(
                { _id: batch._id, ...tenantFilter(req.user), quantity: { $gte: take } },
                { $inc: { quantity: -take } },
                { session, new: true }
              );
              if (!batchUpdate) {
                throw routeError(409, `Batch stock changed while processing "${product.name}". Please retry.`);
              }
              const batchCostPrice = round2(Number(batch.costPrice) || 0);
              batchUsage.push({
                product: product._id,
                productName: product.name,
                batch: batch._id,
                batchNumber: batch.batchNumber,
                expiryDate: batch.expiryDate,
                quantity: take,
                costPrice: batchCostPrice,
              });
              costCentsTotal += multiplyCents(toCents(batchCostPrice), take);
              remaining -= take;
            }
            if (remaining > 0) {
              throw routeError(
                400,
                `Insufficient unexpired stock for "${product.name}". Available: ${available}`
              );
            }
            itemCostPrice = round2(fromCents(Math.round(costCentsTotal / item.quantity)));
          }
        }

        const itemSerials = [];
        if (serialsEnabled) {
          const provided = Array.isArray(item.serials) ? item.serials : [];
          if (product.trackSerials !== true) {
            if (provided.length > 0) {
              throw routeError(400, `Product "${product.name}" is not serial-tracked.`);
            }
          } else {
            const { serials: uniqueSerials, duplicates } = normalizeSerialList(provided);
            if (duplicates.length > 0) {
              throw routeError(400, `Duplicate serial numbers entered for "${product.name}".`);
            }
            if (uniqueSerials.length !== item.quantity) {
              throw routeError(
                400,
                `Select ${item.quantity} serial number(s) for "${product.name}" (${uniqueSerials.length} provided).`
              );
            }
            // eslint-disable-next-line no-await-in-loop
            const units = await SerialUnit.find({
              ...tenantFilter(req.user),
              product: product._id,
              serial: { $in: uniqueSerials },
              status: 'in_stock',
            }).session(session);
            const unitsBySerial = new Map((units || []).map((unit) => [unit.serial, unit]));
            const missingSerial = uniqueSerials.find((serial) => !unitsBySerial.has(serial));
            if (missingSerial) {
              throw routeError(
                400,
                `Serial number "${missingSerial}" is not available for "${product.name}".`
              );
            }
            const warrantyMonths = Number(product.warrantyMonths) || 0;
            const warrantyEnd = computeWarrantyEnd(soldAt, warrantyMonths);
            let serialCostCents = 0;
            for (const serial of uniqueSerials) {
              const unit = unitsBySerial.get(serial);
              // eslint-disable-next-line no-await-in-loop
              const claimed = await SerialUnit.findOneAndUpdate(
                { _id: unit._id, ...tenantFilter(req.user), status: 'in_stock' },
                {
                  $set: {
                    status: 'sold',
                    sale: saleId,
                    soldAt,
                    warrantyMonths,
                    warrantyStart: warrantyMonths > 0 ? soldAt : null,
                    warrantyEnd,
                  },
                },
                { session, new: true }
              );
              if (!claimed) {
                throw routeError(409, `Serial number "${serial}" is no longer available. Please rescan.`);
              }
              serialCostCents += toCents(Number(unit.costPrice) || 0);
              itemSerials.push({
                serialUnit: unit._id,
                serial: unit.serial || serial,
                warrantyEnd,
              });
              serialsSold += 1;
            }
            itemCostPrice = round2(fromCents(Math.round(serialCostCents / item.quantity)));
          }
        }

        const itemSubtotalCents = Math.round(toCents(unitPrice) * Number(item.quantity));
        subtotalParts.push(itemSubtotalCents);
        if (product.vatApplicable !== false) vatableParts.push(itemSubtotalCents);

        enrichedItems.push({
          product: product._id,
          name: product.name,
          sku: unitSku,
          price: unitPrice,
          costPrice: itemCostPrice,
          quantity: item.quantity,
          subtotal: fromCents(itemSubtotalCents),
          ...(selectedVariant ? { variant: buildVariantSnapshot(selectedVariant) } : {}),
          ...(wholesaleTier ? { wholesaleTier } : {}),
          ...(bulkUnitSnapshot ? { bulkUnit: bulkUnitSnapshot } : {}),
          ...(itemSerials.length ? { serials: itemSerials } : {}),
        });

        const stockBefore = roundQuantity(product.stock);
        const stockFilter = { _id: product._id, ...tenantFilter(req.user), stock: { $gte: baseQuantity } };

        // eslint-disable-next-line no-await-in-loop
        const stockUpdate = await Product.findOneAndUpdate(
          stockFilter,
          { $inc: { stock: -baseQuantity } },
          { session, new: true }
        );
        if (!stockUpdate) {
          throw routeError(409, `Stock changed while processing "${product.name}". Please retry.`);
        }
        if (selectedVariant) {
          // eslint-disable-next-line no-await-in-loop
          const variantUpdate = await ProductVariant.findOneAndUpdate(
            {
              _id: selectedVariant._id,
              product: product._id,
              ...tenantFilter(req.user),
              isActive: true,
              stock: { $gte: baseQuantity },
            },
            { $inc: { stock: -baseQuantity } },
            { session, new: true }
          );
          if (!variantUpdate) {
            throw routeError(
              409,
              `Variant stock changed while processing "${product.name} (${selectedVariant.label})". Please retry.`
            );
          }
        }
        stockMovementDrafts.push({
          product: product._id,
          productName: product.name,
          type: 'sale',
          quantity: -baseQuantity,
          balanceBefore: stockBefore,
          balanceAfter: roundQuantity(stockUpdate.stock),
          performedBy: req.user._id,
          performedByName: req.user.name,
          branch: req.user.branch,
          businessId,
        });
      }

      const subtotalCents = sumCents(subtotalParts);
      const vatableSubtotalCents = sumCents(vatableParts);
      const vatCents = percentOfCents(vatableSubtotalCents, vatRate);
      const subtotal = fromCents(subtotalCents);
      const vatAmount = fromCents(vatCents);

      if (prescriptionRequiredItems.length > 0) {
        if (!hasPermission(req.user, 'pharmacy_dispense')) {
          throw routeError(403, 'Pharmacy dispensing permission is required for prescription medicines.');
        }
        if (!prescription) {
          throw routeError(
            400,
            `Prescription details are required for: ${prescriptionRequiredItems.join(', ')}`
          );
        }
      }

      const discountCents = toCents(discount);
      const discountAmount = fromCents(discountCents);
      if (discountAmount > 0) {
        if (businessSettings?.allowDiscounts === false) {
          throw routeError(403, 'Discounts are disabled in business settings.');
        }
        if (!hasPermission(req.user, 'sales_discount') && !isValidManagerOverride(overrideToken, req.user)) {
          throw routeError(403, 'Manager approval is required to apply a discount.');
        }
      }

      let customer = null;
      let ageVerification = null;
      let appliedPointsCents = 0;
      const grossBeforePointsCents = Math.max(0, subtotalCents + vatCents - discountCents);

      if (customerId) {
        customer = await Customer.findOne({ _id: customerId, ...tenantFilter(req.user) }).session(session);
        if (!customer) throw routeError(404, 'Customer not found');

        if (Number(pointsRedeemed) > 0) {
          const requestedPoints = Number(pointsRedeemed);
          if (customer.loyaltyPoints < requestedPoints) {
            throw routeError(400, `Insufficient loyalty points. Balance: ${customer.loyaltyPoints}`);
          }
          appliedPointsCents = Math.min(toCents(requestedPoints), grossBeforePointsCents);
        }
      }

      if (ageRestrictedItems.length > 0) {
        const restrictedNames = ageRestrictedItems.map((entry) => entry.name).join(', ');
        if (!customer) {
          throw routeError(
            400,
            `A customer with date of birth and national ID is required for age-restricted items: ${restrictedNames}`
          );
        }
        if (!customer.dateOfBirth) {
          throw routeError(
            400,
            `Customer date of birth is required for age-restricted items: ${restrictedNames}`
          );
        }
        const nationalId = String(customer.nationalId || '').trim();
        if (!nationalId) {
          throw routeError(
            400,
            `Customer national ID is required for age-restricted items: ${restrictedNames}`
          );
        }
        const ageAtPurchase = calculateAge(customer.dateOfBirth);
        if (ageAtPurchase === null) {
          throw routeError(400, 'Customer date of birth is invalid.');
        }
        if (ageAtPurchase < MIN_AGE_YEARS) {
          throw routeError(
            403,
            `Customer must be at least ${MIN_AGE_YEARS} years old to purchase age-restricted items.`
          );
        }
        ageVerification = {
          customer: customer._id,
          customerName: customer.name,
          dateOfBirth: customer.dateOfBirth,
          nationalId,
          ageAtPurchase,
          minimumAge: MIN_AGE_YEARS,
          verifiedBy: req.user._id,
          verifiedByName: req.user.name,
          verifiedAt: new Date(),
          items: ageRestrictedItems,
        };
      }

      const appliedPointsDiscount = fromCents(appliedPointsCents);
      const totalDiscount = fromCents(discountCents + appliedPointsCents);
      const grandTotalCents = Math.max(0, subtotalCents + vatCents - discountCents - appliedPointsCents);
      const grandTotal = fromCents(grandTotalCents);

      let creditSale = null;
      if (paymentMethod === 'credit') {
        if (!customer) throw routeError(400, 'Select a wholesale customer for a credit sale.');
        if (customer.isWholesale !== true) {
          throw routeError(400, `${customer.name} is not a wholesale credit customer.`);
        }
        const creditLimit = round2(Number(customer.creditLimit) || 0);
        if (creditLimit <= 0) {
          throw routeError(400, `${customer.name} does not have a credit limit.`);
        }
        const balanceBefore = round2(Number(customer.creditBalance) || 0);
        const available = creditAvailable({ creditLimit, creditBalance: balanceBefore });
        if (available + 0.005 < grandTotal) {
          throw routeError(
            400,
            `Insufficient credit for ${customer.name}. Available: KES ${Math.max(0, available).toFixed(2)}`
          );
        }
        creditSale = {
          customer: customer._id,
          customerName: customer.name,
          amount: grandTotal,
          balanceBefore,
          balanceAfter: round2(balanceBefore + grandTotal),
          creditLimit,
        };
      }

      let normalizedSplit = [];
      if (paymentMethod === 'split') {
        if (!Array.isArray(splitPayments) || splitPayments.length === 0) {
          throw routeError(400, 'Split payment breakdown details are required');
        }
        normalizedSplit = splitPayments.map((p) => ({
          method: p.method,
          amount: fromCents(toCents(p.amount)),
          checkoutRequestId: p.checkoutRequestId,
          ref: p.ref,
        }));
        for (const part of normalizedSplit) {
          if (!['cash', 'card', 'mpesa'].includes(part.method) || !Number.isFinite(part.amount) || part.amount <= 0) {
            throw routeError(400, 'Each split payment needs a valid method and positive amount');
          }
        }
        const sumCentsTotal = sumCents(normalizedSplit.map((p) => toCents(p.amount)));
        if (Math.abs(sumCentsTotal - grandTotalCents) > 5) {
          throw routeError(400, `Split payments sum (${fromCents(sumCentsTotal).toFixed(2)}) must equal grand total (${grandTotal.toFixed(2)})`);
        }
      }

      let saleMpesaRef;
      let mpesaChargedAmount = null;
      let roundingAdjustment = 0;

      if (paymentMethod === 'mpesa') {
        saleMpesaRef = await claimMpesaPayment({
          checkoutRequestId: req.body.mpesaCheckoutRequestId,
          expectedAmount: grandTotal,
          saleId,
          req,
          session,
        });
        mpesaChargedAmount = expectedStkAmount(grandTotal);
        roundingAdjustment = round2(mpesaChargedAmount - grandTotal);
      } else if (paymentMethod === 'split') {
        let mpesaPartCents = 0;
        for (const part of normalizedSplit) {
          if (part.method === 'mpesa') {
            mpesaPartCents += toCents(part.amount);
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
        if (mpesaPartCents > 0) {
          mpesaChargedAmount = expectedStkAmount(fromCents(mpesaPartCents));
          roundingAdjustment = round2(mpesaChargedAmount - fromCents(mpesaPartCents));
        }
      }

      const [createdSale] = await Sale.create([{
        _id: saleId,
        businessId,
        items: enrichedItems,
        batchUsage,
        ...(prescription ? { prescription } : {}),
        ...(ageVerification ? { ageVerification } : {}),
        ...(creditSale ? { creditSale } : {}),
        subtotal,
        vatAmount,
        vatRate,
        discount: totalDiscount,
        pointsRedeemed: appliedPointsDiscount,
        grandTotal,
        paymentMethod,
        mpesaRef: saleMpesaRef,
        mpesaChargedAmount,
        roundingAdjustment,
        ...(idempotencyKey ? { idempotencyKey, idempotencyHash } : {}),
        splitPayments: paymentMethod === 'split' ? normalizedSplit : [],
        cashier: req.user._id,
        cashierName: req.user.name,
        customer: customerId || null,
        customerName: customer ? customer.name : 'Walk-in',
        branch: req.user.branch,
      }], { session });

      await StockMovement.insertMany(
        stockMovementDrafts.map((d) => ({ ...d, reference: createdSale.receiptNumber })),
        { session }
      );

      if (serialsSold > 0) {
        await SerialUnit.updateMany(
          { sale: saleId, ...tenantFilter(req.user) },
          {
            $set: {
              receiptNumber: createdSale.receiptNumber,
              customer: customer ? customer._id : null,
              customerName: customer ? customer.name : 'Walk-in',
              soldByName: req.user.name || '',
            },
            $push: {
              history: {
                status: 'sold',
                at: soldAt,
                reference: createdSale.receiptNumber,
                note: 'Sold',
                by: req.user._id,
                byName: req.user.name || '',
              },
            },
          },
          { session }
        );
      }

      await Payment.create([{
        businessId,
        branch: createdSale.branch || req.user.branch || '',
        sale: createdSale._id || saleId,
        type: 'sale',
        method: paymentMethod,
        amount: grandTotal,
        mpesaRef: saleMpesaRef || null,
        checkoutRequestId: req.body.mpesaCheckoutRequestId || null,
        cashier: req.user._id,
        cashierName: req.user.name,
      }], { session });

      if (customer) {
        const pointsEarned = Math.floor(grandTotalCents / 1000);
        const pointsNetChange = pointsEarned - appliedPointsDiscount;

        customer.loyaltyPoints += pointsNetChange;
        customer.totalSpend = fromCents(toCents(customer.totalSpend) + grandTotalCents);
        customer.totalVisits += 1;
        customer.purchaseHistory.push({
          saleId: createdSale._id || saleId,
          amount: grandTotal,
          items: enrichedItems.map((i) => i.name).join(', '),
        });
        customer.lastPurchase = new Date();
        if (creditSale) customer.creditBalance = creditSale.balanceAfter;
        await customer.save({ session });
      }

      return createdSale;
    });

    await populateSaleDoc(sale);
    logger.info(`Sale created: ${sale.receiptNumber} | ${req.user.name} | KES ${sale.grandTotal}`);
    return res.status(201).json(sale);
  } catch (error) {
    if (idempotencyKey && isDuplicateKey(error)) {
      const existing = await Promise.resolve(findSaleLean({ businessId, idempotencyKey })).catch(() => null);
      if (existing) {
        if (existing.idempotencyHash === idempotencyHash) {
          res.set('X-Idempotent-Replay', 'true');
          return res.status(200).json(existing);
        }
        return res.status(409).json({ message: 'Idempotency key was already used for a different sale' });
      }
    }
    const statusCode = error.statusCode || error.status || 500;
    logger.error(`Sale creation failed: ${error.message}`);
    return res.status(statusCode).json({
      message: statusCode < 500 ? error.message : 'Unable to create sale',
    });
  }
});

// ── GET /api/sales — list sales ───────────────────────────────────────────────
router.get('/', protect, requirePermission('sales_view'), requireModule('transactions'), validateQuery(saleListQuerySchema), async (req, res) => {
  try {
    const { page, limit, cursor, date, search, status } = req.query;
    const baseFilter = tenantFilter(req.user);

    if (date) {
      const { start, end } = dayBoundsEAT(String(date));
      baseFilter.createdAt = { $gte: start, $lte: end };
    }
    if (status) baseFilter.status = status;

    if (cursor && !decodeCursor(cursor)) {
      return res.status(400).json({ message: 'Invalid cursor' });
    }

    let filter = baseFilter;
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: 'i' };
      filter = {
        ...baseFilter,
        $or: [{ receiptNumber: rx }, { customerName: rx }, { cashierName: rx }],
      };
    }
    if (cursor) {
      filter = { $and: [filter, cursorCondition(decodeCursor(cursor))] };
    }

    const total = await Sale.countDocuments(filter);
    let query = Sale.find(filter)
      .populate('customer', 'name phone')
      .populate('cashier', 'name');

    let sales;
    let hasMore;
    let nextCursor;

    if (cursor) {
      const fetched = await query
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean();
      hasMore = fetched.length > limit;
      sales = fetched.slice(0, limit);
      nextCursor = hasMore && sales.length ? encodeCursor(sales[sales.length - 1]) : null;
    } else {
      sales = await query
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit);
      const pages = Math.ceil(total / limit);
      hasMore = page < pages;
      nextCursor = hasMore && sales.length ? encodeCursor(sales[sales.length - 1]) : null;
    }

    res.json({
      sales,
      total,
      page,
      pages: Math.ceil(total / limit),
      nextCursor,
      hasMore,
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// ── GET /api/sales/:id — fetch a single tenant/branch-scoped sale ──────────────
router.get('/:id', protect, requirePermission('sales_view'), requireModule('transactions'), validateParams(idParamsSchema), async (req, res) => {
  try {
    const sale = await Sale.findOne({ _id: req.params.id, ...tenantFilter(req.user) })
      .populate('customer', 'name phone')
      .populate('cashier', 'name');
    if (!sale) return res.status(404).json({ message: 'Sale not found' });
    return res.json(sale);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// ── POST /api/sales/:id/refund — refund a completed sale ─────────────────────
router.post('/:id/refund', protect, requirePermission('sales_refund'), requireModule('transactions'), validateParams(idParamsSchema), validateBody(refundSchema), async (req, res) => {
  try {
    const refundReason = req.body.refundReason || req.body.reason || '';
    const updatedSale = await withTransaction(async (session) => {
      const settingsQuery = BusinessSetting.findOne(tenantFilter(req.user)).select('allowRefunds');
      const settings = settingsQuery && typeof settingsQuery.session === 'function'
        ? await settingsQuery.session(session)
        : await settingsQuery;
      if (settings && settings.allowRefunds === false) {
        throw routeError(403, 'Refunds are disabled in business settings.');
      }

      const sale = await Sale.findOne({ _id: req.params.id, ...tenantFilter(req.user) }).session(session);
      if (!sale) throw routeError(404, 'Sale not found');
      if (sale.status !== 'completed') {
        throw routeError(400, `Sale cannot be refunded — current status: ${sale.status}`);
      }

      const updated = await Sale.findOneAndUpdate(
        { _id: sale._id, ...tenantFilter(req.user), status: 'completed' },
        {
          $set: {
            status: 'refunded',
            refundedAt: new Date(),
            refundReason,
          },
        },
        { session, new: true }
      );
      if (!updated) throw routeError(409, 'Sale was already refunded or updated. Please retry.');

      for (const item of sale.items || []) {
        if (!item.product) continue;
        const restoreQuantity = roundQuantity(Number(item.bulkUnit?.baseQuantity ?? item.quantity) || 0);
        if (restoreQuantity <= 0) continue;
        // eslint-disable-next-line no-await-in-loop
        const stockUpdate = await Product.findOneAndUpdate(
          { _id: item.product, ...tenantFilter(req.user) },
          { $inc: { stock: restoreQuantity } },
          { session, new: true }
        );
        if (stockUpdate) {
          const balanceAfter = roundQuantity(stockUpdate.stock);
          // eslint-disable-next-line no-await-in-loop
          await StockMovement.create([{
            product: item.product,
            productName: item.name,
            type: 'refund',
            quantity: restoreQuantity,
            balanceBefore: roundQuantity(balanceAfter - restoreQuantity),
            balanceAfter,
            reference: sale.receiptNumber,
            reason: refundReason || 'Refund',
            performedBy: req.user._id,
            performedByName: req.user.name,
            branch: req.user.branch,
            businessId: businessIdOf(req.user),
          }], { session });
        }
      }

      await restoreIngredientUsage({
        sale,
        req,
        session,
        reason: refundReason || 'Refund',
      });

      await restoreBatchUsage({ sale, req, session });

      await restoreSerialUsage({
        sale,
        req,
        session,
        reason: refundReason || 'Refund',
      });

      await restoreVariantUsage({ sale, req, session });

      if (sale.customer) {
        const customer = await Customer.findOne({
          _id: sale.customer,
          ...tenantFilter(req.user),
        }).session(session);
        if (customer) {
          const pointsEarned = Math.floor(sale.grandTotal / 10);
          const pointsRedeemed = Number(sale.pointsRedeemed) || 0;
          customer.loyaltyPoints = Math.max(0, (customer.loyaltyPoints || 0) - pointsEarned + pointsRedeemed);
          customer.totalSpend = fromCents(Math.max(0, toCents(customer.totalSpend) - toCents(sale.grandTotal)));
          customer.totalVisits = Math.max(0, (customer.totalVisits || 0) - 1);
          customer.purchaseHistory = (customer.purchaseHistory || []).filter(
            (entry) => String(entry.saleId) !== String(sale._id)
          );
          if (sale.paymentMethod === 'credit') {
            const creditAmount = round2(Number(sale.creditSale?.amount ?? sale.grandTotal) || 0);
            if (creditAmount > 0) {
              customer.creditBalance = round2((Number(customer.creditBalance) || 0) - creditAmount);
            }
          }
          await customer.save({ session });
        }
      }

      try {
        await Payment.create([{
          businessId: businessIdOf(req.user),
          branch: sale.branch || req.user.branch || '',
          sale: sale._id,
          type: 'refund',
          method: sale.paymentMethod,
          amount: sale.grandTotal,
          mpesaRef: sale.mpesaRef || null,
          cashier: req.user._id,
          cashierName: req.user.name,
          notes: refundReason,
        }], { session });
      } catch (paymentError) {
        if (!isDuplicateKey(paymentError)) throw paymentError;
      }

      return updated;
    });

    await populateSaleDoc(updatedSale);
    logger.info(`Refund processed: ${updatedSale.receiptNumber} | by ${req.user.name}`);
    return res.json(updatedSale);
  } catch (error) {
    const statusCode = error.statusCode || error.status || 500;
    logger.error(`Refund failed: ${error.message}`);
    return res.status(statusCode).json({
      message: statusCode < 500 ? error.message : 'Unable to refund sale',
    });
  }
});

// ── POST /api/sales/:id/void — void a non-M-Pesa completed sale ───────────────
router.post('/:id/void', protect, requirePermission('sales_refund'), requireModule('transactions'), validateParams(idParamsSchema), validateBody(voidSchema), async (req, res) => {
  try {
    const filter = { _id: req.params.id, ...tenantFilter(req.user) };
    const existing = await findSaleLean(filter);
    if (!existing) return res.status(404).json({ message: 'Sale not found' });
    if (existing.status === 'voided') return res.status(200).json(existing);
    if (existing.status === 'refunded') {
      return res.status(409).json({ message: 'Sale has already been refunded' });
    }
    const hasMpesa = existing.paymentMethod === 'mpesa' ||
      (existing.paymentMethod === 'split' && (existing.splitPayments || []).some((p) => p.method === 'mpesa'));
    if (hasMpesa) {
      return res.status(409).json({
        message: 'M-Pesa sales cannot be voided in POS because money has already been transferred to Safaricom; use refund reconciliation.',
      });
    }

    const reason = req.body.reason || '';
    const updated = await withTransaction(async (session) => {
      for (const item of existing.items || []) {
        if (!item.product) continue;
        const restoreQuantity = roundQuantity(Number(item.bulkUnit?.baseQuantity ?? item.quantity) || 0);
        if (restoreQuantity <= 0) continue;
        // eslint-disable-next-line no-await-in-loop
        const stockUpdate = await Product.findOneAndUpdate(
          { _id: item.product, ...tenantFilter(req.user) },
          { $inc: { stock: restoreQuantity } },
          { session, new: true }
        );
        if (stockUpdate) {
          const balanceAfter = roundQuantity(stockUpdate.stock);
          // eslint-disable-next-line no-await-in-loop
          await StockMovement.create([{
            product: item.product,
            productName: item.name,
            type: 'refund',
            quantity: restoreQuantity,
            balanceBefore: roundQuantity(balanceAfter - restoreQuantity),
            balanceAfter,
            reference: existing.receiptNumber,
            reason: reason || 'Sale voided',
            performedBy: req.user._id,
            performedByName: req.user.name,
            branch: req.user.branch,
            businessId: businessIdOf(req.user),
          }], { session });
        }
      }

      await restoreIngredientUsage({
        sale: existing,
        req,
        session,
        reason: reason || 'Sale voided',
      });

      await restoreBatchUsage({ sale: existing, req, session });

      await restoreSerialUsage({
        sale: existing,
        req,
        session,
        reason: reason || 'Sale voided',
      });

      await restoreVariantUsage({ sale: existing, req, session });

      if (existing.paymentMethod === 'credit' && existing.customer) {
        const creditAmount = round2(Number(existing.creditSale?.amount ?? existing.grandTotal) || 0);
        if (creditAmount > 0) {
          const customer = await Customer.findOne({
            _id: existing.customer,
            ...tenantFilter(req.user),
          }).session(session);
          if (customer) {
            customer.creditBalance = round2((Number(customer.creditBalance) || 0) - creditAmount);
            await customer.save({ session });
          }
        }
      }

      const updatedSale = await Sale.findOneAndUpdate(
        { ...filter, status: 'completed' },
        { $set: { status: 'voided', refundReason: reason, refundedAt: new Date() } },
        { session, new: true }
      );
      if (!updatedSale) throw routeError(409, 'Sale was already updated. Please retry.');

      try {
        await Payment.create([{
          businessId: businessIdOf(req.user),
          branch: existing.branch || req.user.branch || '',
          sale: existing._id,
          type: 'void',
          method: existing.paymentMethod,
          amount: existing.grandTotal,
          mpesaRef: existing.mpesaRef || null,
          cashier: req.user._id,
          cashierName: req.user.name,
          notes: reason || 'Sale voided',
        }], { session });
      } catch (paymentError) {
        if (!isDuplicateKey(paymentError)) throw paymentError;
      }

      return updatedSale;
    });

    await populateSaleDoc(updated);
    return res.status(200).json(updated);
  } catch (error) {
    const statusCode = error.statusCode || error.status || 500;
    logger.error(`Void failed: ${error.message}`);
    return res.status(statusCode).json({
      message: statusCode < 500 ? error.message : 'Unable to void sale',
    });
  }
});

module.exports = router;
