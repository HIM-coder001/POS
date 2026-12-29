const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { z } = require('zod');
const MenuItem = require('../models/MenuItem');
const DiningTable = require('../models/DiningTable');
const RestaurantOrder = require('../models/RestaurantOrder');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const Customer = require('../models/Customer');
const BusinessSetting = require('../models/BusinessSetting');
const { protect } = require('../middleware/auth');
const { requirePermission, requireAnyPermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { hasPermission } = require('../config/roles');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2, toCents, fromCents, multiplyCents, sumCents, expectedStkAmount } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { claimMpesaPayment } = require('../utils/mpesaClaim');
const { escapeRegex } = require('../utils/pagination');
const logger = require('../utils/logger');
const {
  objectId,
  requiredNumber,
  searchParam,
  boolish,
  emptyToUndefined,
} = require('../validators/common');

const ACTIVE_STATUSES = ['open', 'pending', 'preparing', 'ready', 'served'];
const KITCHEN_STATUSES = ['pending', 'preparing', 'ready'];
const SETTLEABLE_STATUSES = ['ready', 'served'];
const ORDER_STATUSES = ['open', 'pending', 'preparing', 'ready', 'served', 'completed', 'cancelled'];

const TRANSITION_PERMISSIONS = {
  'open->pending': 'restaurant_orders',
  'open->cancelled': 'restaurant_orders',
  'pending->preparing': 'restaurant_kitchen',
  'pending->cancelled': 'restaurant_orders',
  'preparing->ready': 'restaurant_kitchen',
  'preparing->cancelled': 'restaurant_orders',
  'ready->served': 'restaurant_orders',
  'ready->cancelled': 'restaurant_orders',
};

const GATEWAY_FOR_METHOD = {
  cash: 'gatewayCash',
  card: 'gatewayCard',
  mpesa: 'gatewayMpesa',
};

const withSession = (query, session) => (
  query && typeof query.session === 'function' ? query.session(session) : query
);

const optionalObjectId = z.preprocess(emptyToUndefined, objectId.optional());

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sendError = (res, err, fallback = 'Request failed') => {
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({ message: err.message || fallback });
};

const optionalText = (max) => z.preprocess(
  emptyToUndefined,
  z.string().trim().max(max).optional()
);

const idParamsSchema = z.object({ id: objectId });

const menuItemCreateSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(120),
  description: z.string().trim().max(500).optional(),
  category: z.string().trim().min(1, 'Category is required').max(60).optional(),
  price: requiredNumber({ min: 0, message: 'Price must be a non-negative number' }),
  available: z.boolean().optional(),
}).strip();

const menuItemUpdateSchema = menuItemCreateSchema.partial();

const menuQuerySchema = z.object({
  category: optionalText(60),
  search: searchParam,
  available: z.preprocess(emptyToUndefined, boolish.optional()),
}).strip();

const tableCreateSchema = z.object({
  name: z.string().trim().min(1, 'Table name is required').max(40),
  capacity: requiredNumber({ min: 1, max: 50, int: true, message: 'Capacity must be a whole number between 1 and 50' }),
  zone: z.string().trim().max(60).optional(),
  status: z.enum(['available', 'reserved']).optional(),
}).strip();

const tableUpdateSchema = tableCreateSchema.partial();

const orderItemSchema = z.object({
  menuItemId: objectId,
  quantity: requiredNumber({ min: 1, max: 99, int: true, message: 'Quantity must be a whole number between 1 and 99' }),
  notes: z.string().trim().max(300).optional(),
}).strip();

const orderCreateSchema = z.object({
  orderType: z.enum(['dine_in', 'takeaway']).optional(),
  tableId: optionalObjectId,
  items: z.array(orderItemSchema).min(1, 'Order must have at least one item').max(100),
  notes: z.string().trim().max(500).optional(),
}).strip();

const orderUpdateSchema = z.object({
  items: z.array(orderItemSchema).min(1, 'Order must have at least one item').max(100),
  notes: z.string().trim().max(500).optional(),
}).strip();

const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
}).strip();

const orderSettleSchema = z.object({
  paymentMethod: z.enum(['cash', 'card', 'mpesa']),
  mpesaCheckoutRequestId: z.string().trim().max(200).optional(),
  customerId: optionalObjectId,
}).strip();

const orderListQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(ORDER_STATUSES).optional()),
  active: z.preprocess(emptyToUndefined, boolish.optional()),
  table: optionalObjectId,
}).strip();

const menuReadPermissions = ['products_edit', 'restaurant_orders', 'restaurant_kitchen'];
const tableReadPermissions = ['products_edit', 'restaurant_tables', 'restaurant_orders'];

router.use(protect, requireModule('restaurant'));

async function buildOrderLines(req, itemInputs, { allowUnavailableIds = new Set() } = {}) {
  const ids = [...new Set(itemInputs.map((item) => String(item.menuItemId)))];
  const menuItems = await MenuItem.find(tenantFilter(req.user, { _id: { $in: ids } }));
  const byId = new Map((menuItems || []).map((item) => [String(item._id), item]));

  const lines = itemInputs.map((input) => {
    const item = byId.get(String(input.menuItemId));
    if (!item) throw routeError(404, 'One or more menu items were not found');
    if (item.available === false && !allowUnavailableIds.has(String(item._id))) {
      throw routeError(400, `"${item.name}" is currently unavailable`);
    }
    const subtotalCents = multiplyCents(toCents(item.price), input.quantity);
    return {
      menuItem: item._id,
      name: item.name,
      price: round2(item.price),
      quantity: input.quantity,
      notes: input.notes || '',
      subtotal: fromCents(subtotalCents),
    };
  });

  const subtotal = fromCents(sumCents(lines.map((line) => toCents(line.subtotal))));
  return { lines, subtotal, total: subtotal };
}

async function releaseTableIfIdle(tableId, user) {
  if (!tableId) return;
  const stillActive = await RestaurantOrder.findOne(tenantFilter(user, {
    table: tableId,
    status: { $in: ACTIVE_STATUSES },
  }));
  if (!stillActive) {
    await DiningTable.findOneAndUpdate(
      tenantFilter(user, { _id: tableId }),
      { $set: { status: 'available' } }
    );
  }
}

// ── Menu ─────────────────────────────────────────────────────────────────────

router.get('/menu', requireAnyPermission(...menuReadPermissions), validateQuery(menuQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user);
    if (req.query.category) filter.category = req.query.category;
    if (req.query.search) {
      filter.name = { $regex: escapeRegex(req.query.search), $options: 'i' };
    }
    if (req.query.available !== undefined) filter.available = req.query.available;

    const items = await MenuItem.find(filter).sort({ category: 1, name: 1 });
    res.json({ items, total: items.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/menu', requirePermission('products_edit'), validateBody(menuItemCreateSchema), async (req, res) => {
  try {
    const item = await MenuItem.create({
      businessId: businessIdOf(req.user),
      branch: req.user.branch || 'Nairobi Main Branch',
      name: req.body.name,
      description: req.body.description || '',
      category: req.body.category || 'General',
      price: round2(req.body.price),
      available: req.body.available !== undefined ? req.body.available : true,
    });
    res.status(201).json(item);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/menu/:id', requirePermission('products_edit'), validateParams(idParamsSchema), validateBody(menuItemUpdateSchema), async (req, res) => {
  try {
    const item = await MenuItem.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!item) return res.status(404).json({ message: 'Menu item not found' });

    if (req.body.name !== undefined) item.name = req.body.name;
    if (req.body.description !== undefined) item.description = req.body.description;
    if (req.body.category !== undefined) item.category = req.body.category;
    if (req.body.price !== undefined) item.price = round2(req.body.price);
    if (req.body.available !== undefined) item.available = req.body.available;

    await item.save();
    res.json(item);
  } catch (err) {
    sendError(res, err);
  }
});

router.delete('/menu/:id', requirePermission('products_edit'), validateParams(idParamsSchema), async (req, res) => {
  try {
    const item = await MenuItem.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!item) return res.status(404).json({ message: 'Menu item not found' });

    const activeOrder = await RestaurantOrder.findOne(tenantFilter(req.user, {
      'items.menuItem': item._id,
      status: { $in: ACTIVE_STATUSES },
    }));
    if (activeOrder) {
      return res.status(409).json({ message: 'Cannot delete a menu item used by an active order' });
    }

    await MenuItem.findOneAndDelete(tenantFilter(req.user, { _id: item._id }));
    res.json({ message: 'Menu item deleted' });
  } catch (err) {
    sendError(res, err);
  }
});

// ── Tables ───────────────────────────────────────────────────────────────────

router.get('/tables', requireAnyPermission(...tableReadPermissions), async (req, res) => {
  try {
    const tables = await DiningTable.find(tenantFilter(req.user)).sort({ name: 1 });
    res.json({ tables, total: tables.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/tables', requirePermission('restaurant_tables'), validateBody(tableCreateSchema), async (req, res) => {
  try {
    const existing = await DiningTable.findOne(tenantFilter(req.user, {
      name: { $regex: `^${escapeRegex(req.body.name)}$`, $options: 'i' },
    }));
    if (existing) return res.status(400).json({ message: 'A table with this name already exists' });

    const table = await DiningTable.create({
      businessId: businessIdOf(req.user),
      branch: req.user.branch || 'Nairobi Main Branch',
      name: req.body.name,
      capacity: req.body.capacity,
      zone: req.body.zone || '',
      status: req.body.status || 'available',
    });
    res.status(201).json(table);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/tables/:id', requirePermission('restaurant_tables'), validateParams(idParamsSchema), validateBody(tableUpdateSchema), async (req, res) => {
  try {
    const table = await DiningTable.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!table) return res.status(404).json({ message: 'Table not found' });

    if (req.body.name && req.body.name !== table.name) {
      const duplicate = await DiningTable.findOne(tenantFilter(req.user, {
        name: { $regex: `^${escapeRegex(req.body.name)}$`, $options: 'i' },
        _id: { $ne: table._id },
      }));
      if (duplicate) return res.status(400).json({ message: 'A table with this name already exists' });
      table.name = req.body.name;
    }

    if (req.body.status && req.body.status !== table.status) {
      const activeOrder = await RestaurantOrder.findOne(tenantFilter(req.user, {
        table: table._id,
        status: { $in: ACTIVE_STATUSES },
      }));
      if (activeOrder) {
        return res.status(409).json({ message: 'Cannot change the status of a table with an active order' });
      }
      table.status = req.body.status;
    }

    if (req.body.capacity !== undefined) table.capacity = req.body.capacity;
    if (req.body.zone !== undefined) table.zone = req.body.zone;

    await table.save();
    res.json(table);
  } catch (err) {
    sendError(res, err);
  }
});

router.delete('/tables/:id', requirePermission('restaurant_tables'), validateParams(idParamsSchema), async (req, res) => {
  try {
    const table = await DiningTable.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!table) return res.status(404).json({ message: 'Table not found' });

    const activeOrder = await RestaurantOrder.findOne(tenantFilter(req.user, {
      table: table._id,
      status: { $in: ACTIVE_STATUSES },
    }));
    if (activeOrder) {
      return res.status(409).json({ message: 'Cannot delete a table with an active order' });
    }

    await DiningTable.findOneAndDelete(tenantFilter(req.user, { _id: table._id }));
    res.json({ message: 'Table deleted' });
  } catch (err) {
    sendError(res, err);
  }
});

// ── Orders ───────────────────────────────────────────────────────────────────

router.get('/orders', requireAnyPermission('restaurant_orders', 'restaurant_kitchen'), validateQuery(orderListQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user);
    if (req.query.status) filter.status = req.query.status;
    else if (req.query.active) filter.status = { $in: ACTIVE_STATUSES };
    if (req.query.table) filter.table = req.query.table;

    const orders = await RestaurantOrder.find(filter).sort({ createdAt: -1, _id: -1 });
    res.json({ orders, total: orders.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/kitchen/orders', requirePermission('restaurant_kitchen'), async (req, res) => {
  try {
    const orders = await RestaurantOrder.find(tenantFilter(req.user, {
      status: { $in: KITCHEN_STATUSES },
    })).sort({ createdAt: 1 });
    res.json({ orders, total: orders.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/orders/:id', requireAnyPermission('restaurant_orders', 'restaurant_kitchen'), validateParams(idParamsSchema), async (req, res) => {
  try {
    const order = await RestaurantOrder.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!order) return res.status(404).json({ message: 'Order not found' });
    res.json(order);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/orders', requirePermission('restaurant_orders'), validateBody(orderCreateSchema), async (req, res) => {
  try {
    const orderType = req.body.orderType || 'dine_in';
    let table = null;

    if (orderType === 'dine_in') {
      if (!req.body.tableId) {
        return res.status(400).json({ message: 'Select a table for a dine-in order' });
      }
      table = await DiningTable.findOne(tenantFilter(req.user, { _id: req.body.tableId }));
      if (!table) return res.status(404).json({ message: 'Table not found' });

      const existingOrder = await RestaurantOrder.findOne(tenantFilter(req.user, {
        table: table._id,
        status: { $in: ACTIVE_STATUSES },
      }));
      if (existingOrder) {
        return res.status(409).json({ message: `Table ${table.name} already has an active order` });
      }
    }

    const { lines, subtotal, total } = await buildOrderLines(req, req.body.items);

    const order = await RestaurantOrder.create({
      businessId: businessIdOf(req.user),
      branch: req.user.branch || 'Nairobi Main Branch',
      orderType,
      table: table ? table._id : null,
      tableName: table ? table.name : '',
      items: lines,
      subtotal,
      total,
      notes: req.body.notes || '',
      status: 'open',
      createdBy: req.user._id,
      createdByName: req.user.name || '',
    });

    if (table) {
      await DiningTable.findOneAndUpdate(
        tenantFilter(req.user, { _id: table._id }),
        { $set: { status: 'occupied' } }
      );
    }

    res.status(201).json(order);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/orders/:id', requirePermission('restaurant_orders'), validateParams(idParamsSchema), validateBody(orderUpdateSchema), async (req, res) => {
  try {
    const order = await RestaurantOrder.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (order.status !== 'open') {
      return res.status(409).json({ message: 'Only open orders can be edited' });
    }

    const existingMenuIds = new Set(
      (order.items || []).map((item) => String(item.menuItem?._id || item.menuItem || item.menuItemId || ''))
    );
    const { lines, subtotal, total } = await buildOrderLines(req, req.body.items, {
      allowUnavailableIds: existingMenuIds,
    });

    order.items = lines;
    order.subtotal = subtotal;
    order.total = total;
    if (req.body.notes !== undefined) order.notes = req.body.notes;

    await order.save();
    res.json(order);
  } catch (err) {
    sendError(res, err);
  }
});

router.patch('/orders/:id/status', validateParams(idParamsSchema), validateBody(orderStatusSchema), async (req, res) => {
  try {
    const order = await RestaurantOrder.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const nextStatus = req.body.status;
    if (nextStatus === 'completed') {
      return res.status(400).json({ message: 'Collect payment to complete the order' });
    }
    const requiredPermission = TRANSITION_PERMISSIONS[`${order.status}->${nextStatus}`];
    if (!requiredPermission) {
      return res.status(400).json({ message: `Cannot move order from ${order.status} to ${nextStatus}` });
    }
    if (!hasPermission(req.user, requiredPermission)) {
      return res.status(403).json({ message: `Access denied: missing permission ${requiredPermission}` });
    }

    const now = new Date();
    order.status = nextStatus;
    if (nextStatus === 'pending') order.sentAt = now;
    if (nextStatus === 'ready') order.readyAt = now;
    if (nextStatus === 'served') order.servedAt = now;
    if (nextStatus === 'completed') order.completedAt = now;
    if (nextStatus === 'cancelled') order.cancelledAt = now;

    await order.save();

    if (nextStatus === 'completed' || nextStatus === 'cancelled') {
      await releaseTableIfIdle(order.table, req.user);
    }

    res.json(order);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/orders/:id/settle', requirePermission('restaurant_orders'), validateParams(idParamsSchema), validateBody(orderSettleSchema), async (req, res) => {
  try {
    const { paymentMethod, customerId } = req.body;
    const businessSettings = await BusinessSetting.findOne(tenantFilter(req.user))
      .select('gatewayCash gatewayCard gatewayMpesa requireCustomerOnSale')
      .lean();
    if (businessSettings && businessSettings[GATEWAY_FOR_METHOD[paymentMethod]] === false) {
      return res.status(400).json({ message: `${paymentMethod} payments are disabled in business settings.` });
    }
    if (businessSettings?.requireCustomerOnSale === true && !customerId) {
      return res.status(400).json({ message: 'A customer must be selected for every sale.' });
    }

    const { updatedOrder, createdSale } = await withTransaction(async (session) => {
      const order = await withSession(
        RestaurantOrder.findOne(tenantFilter(req.user, { _id: req.params.id })),
        session
      );
      if (!order) throw routeError(404, 'Order not found');
      if (order.status === 'completed' || order.paymentStatus === 'paid' || order.sale) {
        throw routeError(409, 'Order has already been settled');
      }
      if (!SETTLEABLE_STATUSES.includes(order.status)) {
        throw routeError(400, 'Only ready or served orders can be settled');
      }

      let customer = null;
      if (customerId) {
        customer = await withSession(
          Customer.findOne({ _id: customerId, ...tenantFilter(req.user) }),
          session
        );
        if (!customer) throw routeError(404, 'Customer not found');
      }

      const businessId = businessIdOf(req.user);
      const saleId = new mongoose.Types.ObjectId();
      const subtotal = round2(order.subtotal);
      const grandTotal = round2(order.total);
      const grandTotalCents = toCents(grandTotal);
      const items = (order.items || []).map((item) => ({
        product: null,
        menuItem: item.menuItem,
        name: item.name,
        sku: '',
        price: round2(item.price),
        costPrice: 0,
        quantity: item.quantity,
        subtotal: round2(item.subtotal),
      }));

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
      }

      const branch = order.branch || req.user.branch || 'Nairobi Main Branch';
      const [createdSale] = await Sale.create([{
        _id: saleId,
        businessId,
        source: 'restaurant',
        restaurantOrder: order._id,
        items,
        subtotal,
        vatAmount: 0,
        vatRate: 0,
        discount: 0,
        pointsRedeemed: 0,
        grandTotal,
        paymentMethod,
        mpesaRef: saleMpesaRef,
        mpesaChargedAmount,
        roundingAdjustment,
        splitPayments: [],
        cashier: req.user._id,
        cashierName: req.user.name,
        customer: customerId || null,
        customerName: customer ? customer.name : 'Walk-in',
        branch,
      }], { session });

      await Payment.create([{
        businessId,
        branch,
        sale: createdSale._id || saleId,
        type: 'sale',
        method: paymentMethod,
        amount: grandTotal,
        mpesaRef: saleMpesaRef || null,
        checkoutRequestId: paymentMethod === 'mpesa' ? req.body.mpesaCheckoutRequestId : null,
        cashier: req.user._id,
        cashierName: req.user.name,
        notes: `Restaurant order ${order.orderNumber || order._id}`,
      }], { session });

      if (customer) {
        const pointsEarned = Math.floor(grandTotalCents / 1000);
        customer.loyaltyPoints += pointsEarned;
        customer.totalSpend = fromCents(toCents(customer.totalSpend) + grandTotalCents);
        customer.totalVisits += 1;
        customer.purchaseHistory.push({
          saleId: createdSale._id || saleId,
          amount: grandTotal,
          items: items.map((item) => item.name).join(', '),
        });
        customer.lastPurchase = new Date();
        await customer.save({ session });
      }

      const now = new Date();
      const updatedOrder = await withSession(
        RestaurantOrder.findOneAndUpdate(
          {
            _id: order._id,
            ...tenantFilter(req.user),
            status: { $in: SETTLEABLE_STATUSES },
            paymentStatus: { $ne: 'paid' },
            sale: null,
          },
          {
            $set: {
              status: 'completed',
              completedAt: now,
              paymentStatus: 'paid',
              paymentMethod,
              sale: createdSale._id || saleId,
              receiptNumber: createdSale.receiptNumber || '',
              mpesaRef: saleMpesaRef || '',
              settledAt: now,
              settledBy: req.user._id,
              settledByName: req.user.name || '',
            },
          },
          { session, new: true }
        ),
        session
      );
      if (!updatedOrder) {
        throw routeError(409, 'Order was already settled or is no longer open for payment');
      }

      return { updatedOrder, createdSale };
    });

    await releaseTableIfIdle(updatedOrder.table, req.user);
    logger.info(`Restaurant order settled: ${updatedOrder.orderNumber || updatedOrder._id} | ${paymentMethod} | KES ${createdSale.grandTotal}`);
    return res.status(201).json({ order: updatedOrder, sale: createdSale });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Order has already been settled' });
    }
    return sendError(res, err);
  }
});

module.exports = router;
