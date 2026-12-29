const express = require('express');
const router = express.Router();
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const Purchase = require('../models/Purchase');
const Expense = require('../models/Expense');
const Customer = require('../models/Customer');
const StockMovement = require('../models/StockMovement');
const EODReconciliation = require('../models/EODReconciliation');
const { z } = require('zod');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateQuery } = require('../middleware/zodValidate');
const { emptyToUndefined, pageParam, limitParam, searchParam } = require('../validators/common');
const logger = require('../utils/logger');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');
const {
  TZ, eatDateString, addDays, dayBoundsEAT, monthBoundsEAT,
} = require('../utils/dates');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isCalendarDateString = (value) => {
  const dayPart = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayPart)) return false;
  const [y, m, d] = dayPart.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const queryDate = z.preprocess(
  emptyToUndefined,
  z.string().trim().max(40).refine(isCalendarDateString, 'Invalid date').optional()
);

const periodParam = z.preprocess(
  emptyToUndefined,
  z.enum(['day', 'daily', 'week', 'weekly', 'month', 'monthly', 'quarter']).optional()
);

const rangeQuerySchema = z.object({ from: queryDate, to: queryDate, period: periodParam }).strip();

const salesQuerySchema = rangeQuerySchema.extend({ page: pageParam(1), limit: limitParam(100, 20) });

const inventoryQuerySchema = z.object({
  search: searchParam,
  category: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  page: pageParam(1),
  limit: limitParam(100, 20),
}).strip();

const auditQuerySchema = rangeQuerySchema.extend({
  search: searchParam,
  action: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  entity: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  page: pageParam(1),
  limit: limitParam(100, 20),
});

const eodDateQuerySchema = z.object({ date: queryDate }).strip();

const eodListQuerySchema = z.object({
  from: queryDate,
  to: queryDate,
  page: pageParam(1),
  limit: limitParam(100, 30),
}).strip();

const eodReconcileBodySchema = z.object({
  date: z.string().trim().max(10).optional(),
  physicalCash: z.union([z.number(), z.string()]).optional(),
  physicalCard: z.union([z.number(), z.string()]).optional(),
  physicalMpesa: z.union([z.number(), z.string()]).optional(),
  notes: z.string().max(500).optional(),
  closedBy: z.string().max(100).optional(),
}).strip();

const checkEodDateFormat = (req, res, next) => {
  const raw = req.body && req.body.date ? String(req.body.date).slice(0, 10) : null;
  if (raw && !isCalendarDateString(raw)) {
    return res.status(400).json({ message: 'date must be in YYYY-MM-DD format' });
  }
  return next();
};

function buildDateRange(from, to, period) {
  if (from && to) {
    return {
      startDate: dayBoundsEAT(String(from)).start,
      endDate: dayBoundsEAT(String(to)).end,
    };
  }

  const todayStr = eatDateString();
  const today = dayBoundsEAT(todayStr);
  const endDate = today.end;
  let startDate;

  if (period === 'quarter') {
    const [y, m] = todayStr.split('-').map(Number);
    startDate = new Date(Date.UTC(y, m - 3, 1) - 3 * 60 * 60 * 1000);
  } else if (period === 'week' || period === 'weekly') {
    startDate = dayBoundsEAT(addDays(todayStr, -7)).start;
  } else {
    startDate = monthBoundsEAT().start;
  }
  return { startDate, endDate };
}

// Shared pipeline: one row per completed sale with ex-VAT revenue and COGS
// (unit cost snapshotted on the sale item, falling back to current product cost).
const saleProfitPipeline = (match) => ([
  { $match: match },
  { $unwind: '$items' },
  { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'product' } },
  { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
  {
    $set: {
      itemCost: { $ifNull: ['$items.costPrice', { $ifNull: ['$product.costPrice', 0] }] },
    },
  },
  {
    $group: {
      _id: '$_id',
      createdAt: { $first: '$createdAt' },
      grandTotal: { $first: '$grandTotal' },
      vatAmount: { $first: { $ifNull: ['$vatAmount', 0] } },
      discount: { $first: { $ifNull: ['$discount', 0] } },
      costOfGoods: { $sum: { $multiply: ['$items.quantity', '$itemCost'] } },
    },
  },
]);

router.get('/', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { period = 'month', from, to } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);
    const dateMatch = { ...scope, createdAt: { $gte: startDate, $lte: endDate }, status: 'completed' };

    const [revenueStats, categoryBreakdown, bestSellers, peakHours, inventoryVal, dailyTrend, paymentBreakdown] = await Promise.all([
      Sale.aggregate([
        ...saleProfitPipeline(dateMatch),
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$grandTotal' },
            exVatRevenue: { $sum: { $subtract: ['$grandTotal', '$vatAmount'] } },
            totalVat: { $sum: '$vatAmount' },
            totalDiscount: { $sum: '$discount' },
            totalCost: { $sum: '$costOfGoods' },
            txCount: { $sum: 1 },
            avgTransaction: { $avg: '$grandTotal' },
          },
        },
      ]),
      Sale.aggregate([
        { $match: dateMatch },
        { $unwind: '$items' },
        { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'product' } },
        { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
        { $lookup: { from: 'menuitems', localField: 'items.menuItem', foreignField: '_id', as: 'menuItem' } },
        { $unwind: { path: '$menuItem', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: { $ifNull: ['$product.category', { $ifNull: ['$menuItem.category', 'Uncategorised'] }] },
            total: { $sum: '$items.subtotal' },
            units: { $sum: '$items.quantity' },
          },
        },
        { $sort: { total: -1 } },
      ]),
      Sale.aggregate([
        { $match: dateMatch },
        { $unwind: '$items' },
        { $group: { _id: { $ifNull: ['$items.product', { $ifNull: ['$items.menuItem', '$items.name'] }] }, name: { $first: '$items.name' }, unitsSold: { $sum: '$items.quantity' }, revenue: { $sum: '$items.subtotal' } } },
        { $sort: { unitsSold: -1 } },
        { $limit: 10 },
      ]),
      Sale.aggregate([
        { $match: dateMatch },
        { $group: { _id: { $hour: { date: '$createdAt', timezone: TZ } }, count: { $sum: 1 }, revenue: { $sum: '$grandTotal' } } },
        { $sort: { _id: 1 } },
      ]),
      Product.aggregate([
        { $match: { ...scope, isActive: true } },
        {
          $group: {
            _id: null,
            stockValue: { $sum: { $multiply: [{ $ifNull: ['$costPrice', 0] }, '$stock'] } },
            retailValue: { $sum: { $multiply: ['$price', '$stock'] } },
            potentialProfit: {
              $sum: {
                $multiply: [
                  { $subtract: ['$price', { $ifNull: ['$costPrice', 0] }] },
                  '$stock',
                ],
              },
            },
            lowStockItems: { $sum: { $cond: [{ $lte: ['$stock', '$reorderLevel'] }, 1, 0] } },
          },
        },
      ]),
      Sale.aggregate([
        ...saleProfitPipeline(dateMatch),
        {
          $addFields: {
            exVat: { $subtract: ['$grandTotal', '$vatAmount'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } },
            revenue: { $sum: '$grandTotal' },
            exVatRevenue: { $sum: '$exVat' },
            profit: { $sum: { $subtract: ['$exVat', '$costOfGoods'] } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Sale.aggregate([
        { $match: dateMatch },
        { $group: { _id: '$paymentMethod', total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
      ]),
    ]);

    const rawStats = revenueStats[0] || {};
    const grossProfit = round2((rawStats.exVatRevenue || 0) - (rawStats.totalCost || 0));

    res.json({
      revenueStats: {
        totalRevenue: round2(rawStats.totalRevenue || 0),
        exVatRevenue: round2(rawStats.exVatRevenue || 0),
        totalVat: round2(rawStats.totalVat || 0),
        totalDiscount: round2(rawStats.totalDiscount || 0),
        totalCost: round2(rawStats.totalCost || 0),
        grossProfit,
        txCount: rawStats.txCount || 0,
        avgTransaction: round2(rawStats.avgTransaction || 0),
      },
      categoryBreakdown,
      bestSellers,
      peakHours,
      inventoryVal: inventoryVal[0] || { stockValue: 0, retailValue: 0, potentialProfit: 0, lowStockItems: 0 },
      dailyTrend,
      paymentBreakdown,
      salesCount: rawStats.txCount || 0,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/sales', protect, requirePermission('reports'), requireModule('reports'), validateQuery(salesQuerySchema), async (req, res) => {
  try {
    const { from, to, period = 'month', page, limit } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);
    const match = { ...tenantFilter(req.user), createdAt: { $gte: startDate, $lte: endDate }, status: 'completed' };
    const total = await Sale.countDocuments(match);
    const sales = await Sale.find(match).populate('cashier', 'name').populate('customer', 'name').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit);
    res.json({ sales, total, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/daily-sales', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month' } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);
    const rows = await Sale.aggregate([
      ...saleProfitPipeline({ ...scope, createdAt: { $gte: startDate, $lte: endDate }, status: 'completed' }),
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } },
          totalRevenue: { $sum: '$grandTotal' },
          totalDiscount: { $sum: '$discount' },
          totalVat: { $sum: '$vatAmount' },
          totalCost: { $sum: '$costOfGoods' },
          count: { $sum: 1 },
          avgTransaction: { $avg: '$grandTotal' },
        },
      },
      { $sort: { _id: -1 } },
    ]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/end-of-day', protect, requirePermission('reports'), requireModule('reports'), validateQuery(eodDateQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { date } = req.query;
    const { date: dateString, start, end } = dayBoundsEAT(date ? String(date) : new Date());
    const match = { ...scope, createdAt: { $gte: start, $lte: end }, status: 'completed' };

    const [summary, byPayment, topProducts] = await Promise.all([
      Sale.aggregate([{ $match: match }, { $group: { _id: null, totalRevenue: { $sum: '$grandTotal' }, totalDiscount: { $sum: '$discount' }, totalVat: { $sum: '$vatAmount' }, count: { $sum: 1 }, avgTransaction: { $avg: '$grandTotal' } } }]),
      Sale.aggregate([{ $match: match }, { $group: { _id: '$paymentMethod', total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }]),
      Sale.aggregate([{ $match: match }, { $unwind: '$items' }, { $group: { _id: { $ifNull: ['$items.product', { $ifNull: ['$items.menuItem', '$items.name'] }] }, name: { $first: '$items.name' }, qty: { $sum: '$items.quantity' }, rev: { $sum: '$items.subtotal' } } }, { $sort: { qty: -1 } }, { $limit: 5 }]),
    ]);

    res.json({ date: dateString, summary: summary[0] || {}, byPayment, topProducts });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/inventory', protect, requirePermission('reports'), requireModule('reports'), validateQuery(inventoryQuerySchema), async (req, res) => {
  try {
    const { search, category, page, limit } = req.query;
    const query = tenantFilter(req.user, { isActive: true });
    if (search) {
      const safe = escapeRegex(search);
      query.$or = [{ name: { $regex: safe, $options: 'i' } }, { sku: { $regex: safe, $options: 'i' } }];
    }
    if (category) query.category = category;
    const total = await Product.countDocuments(query);
    const products = await Product.find(query).sort({ stock: 1 }).skip((page - 1) * limit).limit(limit);
    res.json({ products, total, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/purchases', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month' } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);

    const baseMatch = { ...scope, purchaseDate: { $gte: startDate, $lte: endDate } };
    const activeMatch = { ...baseMatch, status: { $ne: 'cancelled' } };

    const [summary, bySupplier, byStatus, byPayment, purchases, movementStats] = await Promise.all([
      Purchase.aggregate([
        { $match: activeMatch },
        { $group: { _id: null, totalPurchases: { $sum: '$totalCost' }, totalPaid: { $sum: '$paidAmount' }, totalDue: { $sum: '$balanceDue' }, subtotal: { $sum: '$subtotal' }, count: { $sum: 1 }, avgTicket: { $avg: '$totalCost' } } },
      ]),
      Purchase.aggregate([
        { $match: activeMatch },
        { $group: { _id: '$supplier', total: { $sum: '$totalCost' }, count: { $sum: 1 }, due: { $sum: '$balanceDue' } } },
        { $sort: { total: -1 } },
        { $limit: 5 },
        { $lookup: { from: 'suppliers', localField: '_id', foreignField: '_id', as: 'supplier' } },
        { $unwind: { path: '$supplier', preserveNullAndEmptyArrays: true } },
        { $project: { supplierName: '$supplier.name', total: 1, count: 1, due: 1 } },
      ]),
      Purchase.aggregate([{ $match: baseMatch }, { $group: { _id: '$status', total: { $sum: '$totalCost' }, count: { $sum: 1 } } }]),
      Purchase.aggregate([{ $match: activeMatch }, { $group: { _id: '$paymentMethod', total: { $sum: '$totalCost' }, count: { $sum: 1 } } }]),
      Purchase.find(baseMatch).populate('supplier', 'name phone').populate('createdBy', 'name').sort({ purchaseDate: -1 }).limit(25),
      StockMovement.aggregate([{ $match: { ...scope, type: 'purchase', createdAt: { $gte: startDate, $lte: endDate } } }, { $group: { _id: null, totalUnitsReceived: { $sum: '$quantity' }, purchaseMovements: { $sum: 1 } } }]),
    ]);

    res.json({
      summary: summary[0] || { totalPurchases: 0, totalPaid: 0, totalDue: 0, subtotal: 0, count: 0, avgTicket: 0 },
      bySupplier,
      byStatus,
      byPayment,
      purchases,
      movementStats: movementStats[0] || { totalUnitsReceived: 0, purchaseMovements: 0 },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/expenses', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month' } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);

    const match = { ...scope, date: { $gte: startDate, $lte: endDate } };

    const [totals, byCategory, monthly, recent] = await Promise.all([
      Expense.aggregate([{ $match: match }, { $group: { _id: null, totalExpenses: { $sum: '$amount' }, count: { $sum: 1 }, avgExpense: { $avg: '$amount' } } }]),
      Expense.aggregate([{ $match: match }, { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { total: -1 } }]),
      Expense.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date', timezone: TZ } }, total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      Expense.find(match).populate('createdBy', 'name').sort({ date: -1 }).limit(25),
    ]);

    res.json({
      totals: totals[0] || { totalExpenses: 0, count: 0, avgExpense: 0 },
      byCategory,
      monthly,
      recent,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/customers', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month' } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);

    const [summary, topCustomers, balances, activity, repeatCustomers] = await Promise.all([
      Customer.aggregate([{ $match: scope }, { $group: { _id: null, totalCustomers: { $sum: 1 }, totalSpend: { $sum: '$totalSpend' }, totalPoints: { $sum: '$loyaltyPoints' }, creditBalance: { $sum: '$creditBalance' } } }]),
      Customer.find(scope).sort({ totalSpend: -1 }).limit(10).select('name phone tier totalSpend loyaltyPoints totalVisits creditBalance lastPurchase'),
      Customer.find({ ...scope, creditBalance: { $ne: 0 } }).sort({ creditBalance: -1 }).limit(10).select('name phone creditBalance creditLimit tier'),
      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: startDate, $lte: endDate }, status: 'completed', customer: { $ne: null } } },
        { $group: { _id: '$customer', spend: { $sum: '$grandTotal' }, visits: { $sum: 1 }, points: { $sum: { $floor: { $divide: ['$grandTotal', 10] } } } } },
        { $sort: { spend: -1 } },
        { $limit: 10 },
        { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'customer' } },
        { $unwind: '$customer' },
        { $project: { name: '$customer.name', phone: '$customer.phone', spend: 1, visits: 1, points: 1 } },
      ]),
      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: startDate, $lte: endDate }, status: 'completed', customer: { $ne: null } } },
        { $group: { _id: '$customer', visits: { $sum: 1 } } },
        { $match: { visits: { $gte: 2 } } },
        { $count: 'count' },
      ]),
    ]);

    res.json({
      summary: summary[0] || { totalCustomers: 0, totalSpend: 0, totalPoints: 0, creditBalance: 0 },
      topCustomers,
      balances,
      activity,
      repeatCustomers: repeatCustomers[0]?.count || 0,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/pnl', protect, requirePermission('reports'), requireModule('reports'), validateQuery(rangeQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month' } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);
    const dateMatch = { ...scope, createdAt: { $gte: startDate, $lte: endDate }, status: 'completed' };

    const [income, monthly, expenses] = await Promise.all([
      Sale.aggregate([
        ...saleProfitPipeline(dateMatch),
        {
          $group: {
            _id: null,
            grossRevenue: { $sum: '$grandTotal' },
            totalDiscounts: { $sum: '$discount' },
            totalVAT: { $sum: '$vatAmount' },
            totalCOGS: { $sum: '$costOfGoods' },
            txCount: { $sum: 1 },
          },
        },
      ]),
      Sale.aggregate([
        ...saleProfitPipeline(dateMatch),
        {
          $addFields: {
            month: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: TZ } },
          },
        },
        {
          $group: {
            _id: '$month',
            revenue: { $sum: '$grandTotal' },
            vat: { $sum: '$vatAmount' },
            discount: { $sum: '$discount' },
            cogs: { $sum: '$costOfGoods' },
            txCount: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Expense.aggregate([
        { $match: { ...scope, date: { $gte: startDate, $lte: endDate } } },
        { $group: { _id: null, operatingExpenses: { $sum: '$amount' } } },
      ]),
    ]);

    const d = income[0] || {};
    const grossRevenue = round2(d.grossRevenue || 0);
    const totalCOGS = round2(d.totalCOGS || 0);
    const totalDiscounts = round2(d.totalDiscounts || 0);
    const totalVAT = round2(d.totalVAT || 0);
    const operatingExpenses = round2(expenses[0]?.operatingExpenses || 0);
    const exVatRevenue = round2(grossRevenue - totalVAT);
    // Revenue is already net of discounts and VAT is collected on behalf of KRA,
    // so gross profit = ex-VAT revenue − COGS, and net profit subtracts operating costs.
    const grossProfit = round2(exVatRevenue - totalCOGS);
    const netProfit = round2(grossProfit - operatingExpenses);
    const margin = exVatRevenue > 0 ? ((netProfit / exVatRevenue) * 100).toFixed(1) : '0.0';

    res.json({
      summary: {
        grossRevenue,
        exVatRevenue,
        totalCOGS,
        grossProfit,
        totalDiscounts,
        totalVAT,
        operatingExpenses,
        netProfit,
        margin,
        txCount: d.txCount || 0,
      },
      monthly: monthly.map((row) => ({
        ...row,
        exVatRevenue: round2((row.revenue || 0) - (row.vat || 0)),
        grossProfit: round2((row.revenue || 0) - (row.vat || 0) - (row.cogs || 0)),
      })),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/audit-trail', protect, requirePermission('reports'), requireModule('reports'), validateQuery(auditQuerySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { from, to, period = 'month', search, action, entity, page, limit } = req.query;
    const { startDate, endDate } = buildDateRange(from, to, period);

    if (entity && entity !== 'all' && String(entity).toLowerCase() !== 'sale') {
      return res.json({ entries: [], total: 0, pages: 0 });
    }

    const query = { ...scope, createdAt: { $gte: startDate, $lte: endDate } };

    if (action && action !== 'all') {
      const actionMap = { sale: 'completed', refund: 'refunded', void: 'voided' };
      const status = actionMap[String(action).toLowerCase()];
      if (!status) return res.json({ entries: [], total: 0, pages: 0 });
      query.status = status;
    }

    if (search) {
      const safe = escapeRegex(search);
      query.$or = [
        { receiptNumber: { $regex: safe, $options: 'i' } },
        { cashierName: { $regex: safe, $options: 'i' } },
        { customerName: { $regex: safe, $options: 'i' } },
      ];
    }

    const total = await Sale.countDocuments(query);
    const sales = await Sale.find(query)
      .populate('cashier', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const entries = sales.map((s) => ({
      id: s._id,
      date: s.createdAt,
      user: s.cashierName || s.cashier?.name || 'Unknown',
      action: s.status === 'refunded' ? 'Refund' : s.status === 'voided' ? 'Void' : 'Sale',
      entity: 'Sale',
      description: `${s.receiptNumber} · ${s.items.length} item(s) · ${s.paymentMethod.toUpperCase()} · KES ${Number(s.grandTotal || 0).toLocaleString('en-KE')}`,
      ref: s.receiptNumber,
    }));

    res.json({ entries, total, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Component expression: amount paid via `method`, including the method's share of split payments.
const paymentComponentExpr = (method) => ({
  $cond: [
    { $eq: ['$paymentMethod', method] },
    '$grandTotal',
    {
      $cond: [
        { $eq: ['$paymentMethod', 'split'] },
        {
          $sum: {
            $map: {
              input: {
                $filter: {
                  input: { $ifNull: ['$splitPayments', []] },
                  as: 'p',
                  cond: { $eq: ['$$p.method', method] },
                },
              },
              as: 'p',
              in: '$$p.amount',
            },
          },
        },
        0,
      ],
    },
  ],
});

router.post('/eod-reconcile', protect, requirePermission('reports'), requireModule('reports'), checkEodDateFormat, validateBody(eodReconcileBodySchema), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);
    const { date, physicalCash, physicalCard, physicalMpesa, notes, closedBy } = req.body;
    const rawDate = date ? String(date).slice(0, 10) : eatDateString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return res.status(400).json({ message: 'date must be in YYYY-MM-DD format' });
    }
    const { date: dateString, start, end } = dayBoundsEAT(rawDate);
    const match = { ...scope, createdAt: { $gte: start, $lte: end }, status: 'completed' };

    const [expectedAgg] = await Sale.aggregate([
      { $match: match },
      {
        $project: {
          cash: paymentComponentExpr('cash'),
          card: paymentComponentExpr('card'),
          mpesa: paymentComponentExpr('mpesa'),
        },
      },
      {
        $group: {
          _id: null,
          cash: { $sum: '$cash' },
          card: { $sum: '$card' },
          mpesa: { $sum: '$mpesa' },
        },
      },
    ]);

    const expected = {
      cash: round2(expectedAgg?.cash || 0),
      card: round2(expectedAgg?.card || 0),
      mpesa: round2(expectedAgg?.mpesa || 0),
    };

    const parsePhysical = (value, field) => {
      const n = Number(value ?? 0);
      if (!Number.isFinite(n) || n < 0) {
        throw Object.assign(new Error(`${field} must be a non-negative number`), { statusCode: 400 });
      }
      return round2(n);
    };

    const physical = {
      cash: parsePhysical(physicalCash, 'physicalCash'),
      card: parsePhysical(physicalCard, 'physicalCard'),
      mpesa: parsePhysical(physicalMpesa, 'physicalMpesa'),
    };
    const discrepancies = {
      cash: round2(physical.cash - expected.cash),
      card: round2(physical.card - expected.card),
      mpesa: round2(physical.mpesa - expected.mpesa),
    };
    const totals = {
      totalExpected: round2(expected.cash + expected.card + expected.mpesa),
      totalPhysical: round2(physical.cash + physical.card + physical.mpesa),
      totalDiscrepancy: round2(discrepancies.cash + discrepancies.card + discrepancies.mpesa),
    };

    const record = await EODReconciliation.findOneAndUpdate(
      { businessId: businessIdOf(req.user), date: dateString, branch: req.user.branch },
      {
        $set: {
          businessId: businessIdOf(req.user),
          date: dateString,
          branch: req.user.branch,
          closedBy: closedBy || req.user.name,
          closedByUser: req.user._id,
          expected,
          physical,
          discrepancies,
          ...totals,
          notes: notes || '',
          closedAt: new Date(),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    logger.info(`EOD reconciliation saved: ${dateString} | ${req.user.name} | discrepancy KES ${totals.totalDiscrepancy.toFixed(2)}`);
    res.json(record);
  } catch (err) {
    logger.error(`EOD reconcile error: ${err.message}`);
    res.status(err.statusCode || 500).json({ message: err.message });
  }
});

router.get('/eod-reconcile', protect, requirePermission('reports'), requireModule('reports'), validateQuery(eodListQuerySchema), async (req, res) => {
  try {
    const { from, to, page, limit } = req.query;
    const query = tenantFilter(req.user);
    if (from || to) {
      query.date = {};
      if (from) query.date.$gte = String(from);
      if (to) query.date.$lte = String(to);
    }
    const total = await EODReconciliation.countDocuments(query);
    const records = await EODReconciliation.find(query).sort({ date: -1 }).skip((page - 1) * limit).limit(limit);
    res.json({ records, total, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
