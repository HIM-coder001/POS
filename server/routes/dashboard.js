const express = require('express');
const router  = express.Router();
const Sale    = require('../models/Sale');
const Product = require('../models/Product');
const Purchase = require('../models/Purchase');
const Expense = require('../models/Expense');
const Customer = require('../models/Customer');
const { z } = require('zod');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateQuery } = require('../middleware/zodValidate');
const { tenantFilter } = require('../utils/tenant');
const { round2 } = require('../utils/money');
const {
  TZ, addDays, dayBoundsEAT, monthBoundsEAT, lastMonthBoundsEAT,
} = require('../utils/dates');

// GET /api/dashboard
router.get('/', protect, requirePermission('dashboard'), requireModule('reports'), validateQuery(z.object({}).strip()), async (req, res) => {
  try {
    const scope = tenantFilter(req.user);

    // ── Time boundaries (all in Africa/Nairobi) ──────────────────────
    const now = new Date();
    const today = dayBoundsEAT(now);
    const todayStart = today.start;
    const todayEnd = today.end;

    const yesterday = dayBoundsEAT(addDays(today.date, -1));
    const yesterdayStart = yesterday.start;
    const yesterdayEnd = yesterday.end;

    const { start: monthStart } = monthBoundsEAT(now);
    const { start: lastMonthStart, end: lastMonthEnd } = lastMonthBoundsEAT(now);

    const sevenDaysAgo = dayBoundsEAT(addDays(today.date, -6)).start;
    const thirtyDaysAgo = dayBoundsEAT(addDays(today.date, -29)).start;

    // Gross profit = ex-VAT revenue − COGS (unit cost snapshotted at sale time,
    // falling back to the product's current cost for older sales).
    const profitPipeline = (start, end) => ([
      { $match: { ...scope, createdAt: { $gte: start, $lte: end }, status: 'completed' } },
      { $unwind: '$items' },
      {
        $lookup: {
          from: 'products',
          localField: 'items.product',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $set: {
          itemCost: {
            $ifNull: ['$items.costPrice', { $ifNull: ['$product.costPrice', 0] }],
          },
        },
      },
      {
        $group: {
          _id: '$_id',
          grandTotal: { $first: '$grandTotal' },
          vatAmount: { $first: { $ifNull: ['$vatAmount', 0] } },
          costOfGoods: {
            $sum: { $multiply: ['$items.quantity', '$itemCost'] },
          },
        },
      },
      {
        $group: {
          _id: null,
          revenue: { $sum: '$grandTotal' },
          exVatRevenue: { $sum: { $subtract: ['$grandTotal', '$vatAmount'] } },
          cogs: { $sum: '$costOfGoods' },
          count: { $sum: 1 },
        },
      },
    ]);

    const cashDuePipeline = (start, end) => ([
      { $match: { ...scope, createdAt: { $gte: start, $lte: end }, status: 'completed' } },
      {
        $project: {
          cashDue: {
            $cond: [
              { $eq: ['$paymentMethod', 'cash'] },
              '$grandTotal',
              {
                $cond: [
                  { $eq: ['$paymentMethod', 'split'] },
                  {
                    $sum: {
                      $map: {
                        input: {
                          $filter: {
                            input: '$splitPayments',
                            as: 'payment',
                            cond: { $eq: ['$$payment.method', 'cash'] },
                          },
                        },
                        as: 'payment',
                        in: '$$payment.amount',
                      },
                    },
                  },
                  0,
                ],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          cashDue: { $sum: '$cashDue' },
        },
      },
    ]);

    // ── Parallel queries ─────────────────────────────────────────────
    const [
      todayAgg,
      yesterdayAgg,
      todayProfitAgg,
      yesterdayProfitAgg,
      todayCashDueAgg,
      mtdAgg,
      mtdProfitAgg,
      lastMonthAgg,
      lowStockCount,
      recentSales,
      stockAlerts,
      salesTrend,
      categoryData,
      paymentMethodData,
      purchaseSummary,
      expenseSummary,
      customerSummary,
      supplierLiabilityRows,
      recentExpenses,
      topCustomers,
      ] = await Promise.all([

      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: todayStart, $lte: todayEnd }, status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
      ]),

      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: yesterdayStart, $lte: yesterdayEnd }, status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
      ]),

      Sale.aggregate(profitPipeline(todayStart, todayEnd)),

      Sale.aggregate(profitPipeline(yesterdayStart, yesterdayEnd)),

      Sale.aggregate(cashDuePipeline(todayStart, todayEnd)),

      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: monthStart }, status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
      ]),

      Sale.aggregate(profitPipeline(monthStart, now)),

      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: lastMonthStart, $lte: lastMonthEnd }, status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
      ]),

      // $expr with $lte works on Atlas — compare stock to reorderLevel field
      Product.countDocuments({
        ...scope,
        isActive: true,
        $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
      }),

      Sale.find({ ...scope, status: 'completed' })
        .sort({ createdAt: -1 })
        .limit(6)
        .select('receiptNumber grandTotal paymentMethod createdAt customerName'),

      Product.find({
        ...scope,
        isActive: true,
        $expr: { $lte: ['$stock', { $ifNull: ['$reorderLevel', 10] }] },
      })
        .sort({ stock: 1 })
        .limit(8)
        .select('name stock reorderLevel category'),

      Sale.aggregate([
        { $match: { ...scope, createdAt: { $gte: sevenDaysAgo }, status: 'completed' } },
        {
          $group: {
            _id:   { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } },
            total: { $sum: '$grandTotal' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),

      Sale.aggregate([
        { $match: { ...scope, status: 'completed', createdAt: { $gte: monthStart } } },
        { $unwind: '$items' },
        {
          $lookup: {
            from: 'products',
            localField: 'items.product',
            foreignField: '_id',
            as: 'prod',
          },
        },
        { $unwind: { path: '$prod', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'menuitems',
            localField: 'items.menuItem',
            foreignField: '_id',
            as: 'menuItem',
          },
        },
        { $unwind: { path: '$menuItem', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id:   { $ifNull: ['$prod.category', { $ifNull: ['$menuItem.category', 'Uncategorised'] }] },
            total: { $sum: '$items.subtotal' },
            count: { $sum: '$items.quantity' },
          },
        },
        { $sort: { total: -1 } },
        { $limit: 6 },
      ]),

      Sale.aggregate([
        { $match: { ...scope, status: 'completed', createdAt: { $gte: monthStart } } },
        {
          $group: {
            _id:   '$paymentMethod',
            total: { $sum: '$grandTotal' },
            count: { $sum: 1 },
          },
        },
        { $sort: { total: -1 } },
      ]),

      Purchase.aggregate([
        { $match: { ...scope, purchaseDate: { $gte: monthStart }, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: null,
            totalPurchases: { $sum: '$totalCost' },
            totalPaid: { $sum: '$paidAmount' },
            totalDue: { $sum: '$balanceDue' },
            count: { $sum: 1 },
          },
        },
      ]),

      Expense.aggregate([
        { $match: { ...scope, date: { $gte: monthStart } } },
        { $group: { _id: null, totalExpenses: { $sum: '$amount' }, expenseCount: { $sum: 1 } } },
      ]),

      Customer.aggregate([
        { $match: scope },
        {
          $group: {
            _id: null,
            totalCustomers: { $sum: 1 },
            totalSpend: { $sum: '$totalSpend' },
            totalPoints: { $sum: '$loyaltyPoints' },
            repeatCustomers: {
              $sum: { $cond: [{ $gte: ['$totalVisits', 2] }, 1, 0] },
            },
          },
        },
      ]),

      // All-time outstanding supplier balances (not just this month)
      Purchase.aggregate([
        { $match: { ...scope, status: { $ne: 'cancelled' }, balanceDue: { $gt: 0 } } },
        {
          $group: {
            _id: '$supplier',
            due: { $sum: '$balanceDue' },
          },
        },
        { $sort: { due: -1 } },
        { $lookup: { from: 'suppliers', localField: '_id', foreignField: '_id', as: 'supplier' } },
        { $unwind: { path: '$supplier', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 1, due: 1, name: '$supplier.name' } },
      ]),

      Expense.find({
        ...scope,
        date: { $gte: thirtyDaysAgo, $lte: todayEnd },
        amount: { $gt: 0 },
      })
        .sort({ date: -1 })
        .limit(5)
        .select('category amount description date createdBy')
        .populate('createdBy', 'name'),

      Sale.aggregate([
        { $match: { ...scope, status: 'completed', createdAt: { $gte: monthStart }, customer: { $ne: null } } },
        { $group: { _id: '$customer', spend: { $sum: '$grandTotal' }, visits: { $sum: 1 } } },
        { $sort: { spend: -1 } },
        { $limit: 5 },
        { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'customer' } },
        { $unwind: { path: '$customer', preserveNullAndEmptyArrays: true } },
        { $project: { name: '$customer.name', spend: 1, visits: 1, phone: '$customer.phone' } },
      ]),
    ]);

    // ── Fill every day in the 7-day window with 0 if no sales ────────
    const trendMap = {};
    salesTrend.forEach(d => { trendMap[d._id] = d; });
    const filledTrend = [];
    for (let i = 6; i >= 0; i--) {
      const key = addDays(today.date, -i);
      filledTrend.push(trendMap[key] || { _id: key, total: 0, count: 0 });
    }

    // ── Percentage change helper ─────────────────────────────────────
    const pct = (curr, prev) => {
      if (!prev && !curr) return null;
      if (!prev)          return null; // no baseline
      return Math.round(((curr - prev) / prev) * 100);
    };

    const todayRevenue    = round2(todayAgg[0]?.total    || 0);
    const yesterdayRev    = round2(yesterdayAgg[0]?.total || 0);
    const todayOrders     = todayAgg[0]?.count    || 0;
    const yesterdayOrders = yesterdayAgg[0]?.count || 0;
    const grossProfitOf = (agg) =>
      round2((agg[0]?.exVatRevenue || 0) - (agg[0]?.cogs || 0));
    const todayProfit     = grossProfitOf(todayProfitAgg);
    const yesterdayProfit = grossProfitOf(yesterdayProfitAgg);
    const todayCashDue    = round2(todayCashDueAgg[0]?.cashDue || 0);
    const mtdRevenue      = round2(mtdAgg[0]?.total      || 0);
    const lastMonthRev    = round2(lastMonthAgg[0]?.total || 0);
    const totalPurchases  = round2(purchaseSummary[0]?.totalPurchases || 0);
    const totalPaidPurchases = round2(purchaseSummary[0]?.totalPaid || 0);
    const totalPurchaseDue = round2(purchaseSummary[0]?.totalDue || 0);
    const totalExpenses    = round2(expenseSummary[0]?.totalExpenses || 0);
    const totalCustomers   = customerSummary[0]?.totalCustomers || 0;
    const totalCustomerSpend = round2(customerSummary[0]?.totalSpend || 0);
    const totalCustomerPoints = customerSummary[0]?.totalPoints || 0;
    const repeatCustomers  = customerSummary[0]?.repeatCustomers || 0;
    const totalSupplierLiability = round2(
      supplierLiabilityRows.reduce((s, x) => s + (x.due || 0), 0)
    );
    const supplierLiability = supplierLiabilityRows.slice(0, 5);
    const recentExpenseCount = recentExpenses.length;
    const mtdGrossProfit = grossProfitOf(mtdProfitAgg);
    const netProfitMonth = round2(mtdGrossProfit - totalExpenses);

    res.json({
      kpis: {
        todaySales:        todayRevenue,
        todayProfit,
        todayCashDue,
        todayOrders,
        yesterdaySales:    yesterdayRev,
        yesterdayProfit,
        yesterdayOrders,
        todayVsYesterday:  pct(todayRevenue, yesterdayRev),
        profitVsYesterday: pct(todayProfit, yesterdayProfit),
        ordersVsYesterday: pct(todayOrders, yesterdayOrders),
        mtdRevenue,
        mtdGrossProfit,
        lastMonthRevenue:  lastMonthRev,
        mtdVsLastMonth:    pct(mtdRevenue, lastMonthRev),
        lowStockCount,
      },
      actionsNeeded: {
        lowStockCount,
        totalSupplierLiability,
        recentExpenseCount,
      },
      businessHealth: {
        totalPurchases,
        totalPaidPurchases,
        totalPurchaseDue,
        totalExpenses,
        totalCustomers,
        totalCustomerSpend,
        totalCustomerPoints,
        repeatCustomers,
        todayCashDue,
        grossProfitToday: todayProfit,
        netProfitMonth,
      },
      supplierLiability,
      recentExpenses,
      topCustomers,
      salesTrend:       filledTrend,
      categoryData,
      paymentMethodData,
      recentSales,
      stockAlerts,
    });

  } catch (err) {
    console.error('Dashboard error:', err.message, err.stack);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
