jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : { _id: 'u1', role: 'waiter', businessId: 'biz-1', branch: 'Main', name: 'Waiter' };
    return next();
  },
  adminOnly: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/MenuItem', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndDelete: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/Product', () => ({
  find: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({
  insertMany: jest.fn(),
}));
jest.mock('../models/DiningTable', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndDelete: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/RestaurantOrder', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/Sale', () => ({
  create: jest.fn(),
}));
jest.mock('../models/Payment', () => ({
  create: jest.fn(),
}));
jest.mock('../models/Customer', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const BusinessSetting = require('../models/BusinessSetting');
const MenuItem = require('../models/MenuItem');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const DiningTable = require('../models/DiningTable');
const RestaurantOrder = require('../models/RestaurantOrder');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const Customer = require('../models/Customer');
const MpesaCallback = require('../models/MpesaCallback');
const restaurantRouter = require('../routes/restaurant');

const app = express();
app.use(express.json());
app.use('/api/restaurant', restaurantRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1111';
const MENU_ID_1 = '64b64c0f9a4b2c001a7f2221';
const MENU_ID_2 = '64b64c0f9a4b2c001a7f2222';
const TABLE_ID = '64b64c0f9a4b2c001a7f3331';
const ORDER_ID = '64b64c0f9a4b2c001a7f4441';
const SALE_ID = '64b64c0f9a4b2c001a7f5551';
const CUSTOMER_ID = '64b64c0f9a4b2c001a7f6661';
const PRODUCT_CHICKEN_ID = '64b64c0f9a4b2c001a7f7771';
const PRODUCT_OIL_ID = '64b64c0f9a4b2c001a7f7772';
const PRODUCT_POTATO_ID = '64b64c0f9a4b2c001a7f7773';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const waiter = { _id: 'u-waiter', role: 'waiter', businessId: BIZ_ID, branch: 'Main', name: 'Waiter' };
const kitchen = { _id: 'u-kitchen', role: 'kitchen', businessId: BIZ_ID, branch: 'Main', name: 'Chef' };
const cashier = { _id: 'u-cashier', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };

const asUser = (user) => ({ 'x-user': JSON.stringify(user) });
const withSort = (value, sort = jest.fn().mockResolvedValue(value)) => ({ sort });

function enableRestaurant(enabled = true, overrides = {}) {
  const settings = {
    ...(enabled
      ? { businessType: 'restaurant', enabledModules: ['restaurant'] }
      : { businessType: 'general_retail', enabledModules: [] }),
    gatewayCash: true,
    gatewayCard: true,
    gatewayMpesa: true,
    requireCustomerOnSale: false,
    ...overrides,
  };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(settings),
    }),
  });
}

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn(),
  };
}

const menuItem = (overrides = {}) => ({
  _id: MENU_ID_1,
  name: 'Grilled Chicken',
  category: 'Mains',
  price: 250,
  available: true,
  ...overrides,
});

const tableDoc = (overrides = {}) => ({
  _id: TABLE_ID,
  name: 'T1',
  capacity: 4,
  zone: 'Indoor',
  status: 'available',
  save: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const orderDoc = (overrides = {}) => ({
  _id: ORDER_ID,
  orderNumber: 'ORD-00001',
  orderType: 'dine_in',
  table: TABLE_ID,
  tableName: 'T1',
  items: [
    { menuItem: MENU_ID_1, name: 'Grilled Chicken', price: 250, quantity: 2, notes: '', subtotal: 500 },
  ],
  subtotal: 500,
  total: 500,
  notes: '',
  status: 'open',
  save: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

beforeEach(() => {
  jest.resetAllMocks();
  enableRestaurant(true);
});

describe('module and permission gates', () => {
  it('blocks restaurant endpoints when the restaurant module is disabled', async () => {
    enableRestaurant(false);
    const res = await request(app).get('/api/restaurant/menu').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('denies cashiers all restaurant vertical endpoints', async () => {
    expect((await request(app).get('/api/restaurant/menu').set(asUser(cashier))).status).toBe(403);
    expect((await request(app).get('/api/restaurant/tables').set(asUser(cashier))).status).toBe(403);
    expect((await request(app).get('/api/restaurant/orders').set(asUser(cashier))).status).toBe(403);
    expect((await request(app).get('/api/restaurant/kitchen/orders').set(asUser(cashier))).status).toBe(403);
    expect((await request(app).post(`/api/restaurant/orders/${ORDER_ID}/settle`).set(asUser(cashier)).send({ paymentMethod: 'cash' })).status).toBe(403);
  });

  it('allows waiters to view the menu but not manage it', async () => {
    MenuItem.find.mockReturnValue(withSort([]));
    const list = await request(app).get('/api/restaurant/menu').set(asUser(waiter));
    expect(list.status).toBe(200);

    const create = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(waiter))
      .send({ name: 'Samosa', price: 80 });
    expect(create.status).toBe(403);
  });

  it('restricts the kitchen endpoint and order creation to the right roles', async () => {
    const waiterKitchen = await request(app).get('/api/restaurant/kitchen/orders').set(asUser(waiter));
    expect(waiterKitchen.status).toBe(403);

    RestaurantOrder.find.mockReturnValue(withSort([]));
    const kitchenBoard = await request(app).get('/api/restaurant/kitchen/orders').set(asUser(kitchen));
    expect(kitchenBoard.status).toBe(200);

    const kitchenCreate = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(kitchen))
      .send({ orderType: 'takeaway', items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(kitchenCreate.status).toBe(403);
  });
});

describe('menu management', () => {
  it('lists menu items scoped to the tenant with filters', async () => {
    const sort = jest.fn().mockResolvedValue([menuItem()]);
    MenuItem.find.mockReturnValue({ sort });

    const res = await request(app)
      .get('/api/restaurant/menu')
      .set(asUser(admin))
      .query({ category: 'Mains', search: 'grill', available: 'true' });

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.total).toBe(1);
    expect(MenuItem.find).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      category: 'Mains',
      name: { $regex: 'grill', $options: 'i' },
      available: true,
    });
    expect(sort).toHaveBeenCalledWith({ category: 1, name: 1 });
  });

  it('creates a menu item with tenant fields and strips unknown input', async () => {
    MenuItem.create.mockImplementation(async (payload) => ({ _id: MENU_ID_1, ...payload }));

    const res = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(admin))
      .send({ name: 'Chicken Burger', category: 'Mains', price: 450, businessId: 'other-biz', __v: 9 });

    expect(res.status).toBe(201);
    expect(MenuItem.create).toHaveBeenCalledWith(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      name: 'Chicken Burger',
      category: 'Mains',
      price: 450,
      available: true,
    }));
    expect(MenuItem.create.mock.calls[0][0].__v).toBeUndefined();
  });

  it('rejects invalid menu payloads with 422', async () => {
    const res = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(admin))
      .send({ name: '', price: -10 });
    expect(res.status).toBe(422);
  });

  it('updates a tenant menu item and rejects malformed ids', async () => {
    const item = menuItem({ save: jest.fn().mockResolvedValue(undefined) });
    MenuItem.findOne.mockResolvedValue(item);

    const badId = await request(app)
      .put('/api/restaurant/menu/not-an-id')
      .set(asUser(admin))
      .send({ price: 300 });
    expect(badId.status).toBe(422);

    const res = await request(app)
      .put(`/api/restaurant/menu/${MENU_ID_1}`)
      .set(asUser(admin))
      .send({ price: 300, available: false, businessId: 'other-biz' });

    expect(res.status).toBe(200);
    expect(MenuItem.findOne).toHaveBeenCalledWith({
      _id: MENU_ID_1,
      businessId: BIZ_ID,
      branch: 'Main',
    });
    expect(item.price).toBe(300);
    expect(item.available).toBe(false);
    expect(item.businessId).toBeUndefined();
    expect(item.save).toHaveBeenCalled();
  });

  it('saves a recipe with tenant product name and unit snapshots', async () => {
    Product.find.mockResolvedValue([
      { _id: PRODUCT_CHICKEN_ID, name: 'Chicken Breast', unit: 'kg', stock: 10 },
    ]);
    MenuItem.create.mockImplementation(async (payload) => ({ _id: MENU_ID_1, ...payload }));

    const res = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(admin))
      .send({
        name: 'Chicken Stew',
        category: 'Mains',
        price: 400,
        recipe: [{ productId: PRODUCT_CHICKEN_ID, quantity: 0.25 }],
      });

    expect(res.status).toBe(201);
    expect(Product.find).toHaveBeenCalledWith({
      _id: { $in: [PRODUCT_CHICKEN_ID] },
      businessId: BIZ_ID,
      branch: 'Main',
    });
    expect(MenuItem.create).toHaveBeenCalledWith(expect.objectContaining({
      recipe: [{
        product: PRODUCT_CHICKEN_ID,
        name: 'Chicken Breast',
        unit: 'kg',
        quantity: 0.25,
      }],
    }));
  });

  it('rejects duplicate and unknown recipe ingredients', async () => {
    const duplicate = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(admin))
      .send({
        name: 'Duplicate Stew',
        price: 300,
        recipe: [
          { productId: PRODUCT_CHICKEN_ID, quantity: 1 },
          { productId: PRODUCT_CHICKEN_ID, quantity: 2 },
        ],
      });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/only be added once/i);
    expect(Product.find).not.toHaveBeenCalled();

    Product.find.mockResolvedValue([]);
    const missing = await request(app)
      .post('/api/restaurant/menu')
      .set(asUser(admin))
      .send({
        name: 'Missing Stew',
        price: 300,
        recipe: [{ productId: PRODUCT_OIL_ID, quantity: 0.5 }],
      });
    expect(missing.status).toBe(404);
    expect(MenuItem.create).not.toHaveBeenCalled();
  });

  it('replaces or clears a recipe on update', async () => {
    const item = menuItem({
      recipe: [{ product: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', quantity: 1 }],
      save: jest.fn().mockResolvedValue(undefined),
    });
    MenuItem.findOne.mockResolvedValue(item);
    Product.find.mockResolvedValue([
      { _id: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', stock: 5 },
    ]);

    const res = await request(app)
      .put(`/api/restaurant/menu/${MENU_ID_1}`)
      .set(asUser(admin))
      .send({ recipe: [{ productId: PRODUCT_OIL_ID, quantity: 0.1 }] });
    expect(res.status).toBe(200);
    expect(item.recipe).toEqual([{
      product: PRODUCT_OIL_ID,
      name: 'Cooking Oil',
      unit: 'litre',
      quantity: 0.1,
    }]);

    const cleared = menuItem({
      recipe: [{ product: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', quantity: 0.1 }],
      save: jest.fn().mockResolvedValue(undefined),
    });
    MenuItem.findOne.mockResolvedValueOnce(cleared);
    Product.find.mockClear();
    const clearRes = await request(app)
      .put(`/api/restaurant/menu/${MENU_ID_1}`)
      .set(asUser(admin))
      .send({ recipe: [] });
    expect(clearRes.status).toBe(200);
    expect(cleared.recipe).toEqual([]);
    expect(Product.find).not.toHaveBeenCalled();
  });

  it('lists active inventory ingredients for recipe editing', async () => {
    const select = jest.fn().mockResolvedValue([
      { _id: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', stock: 10 },
    ]);
    const limit = jest.fn().mockReturnValue({ select });
    const sort = jest.fn().mockReturnValue({ limit });
    Product.find.mockReturnValue({ sort });

    const res = await request(app)
      .get('/api/restaurant/ingredients')
      .set(asUser(admin));

    expect(res.status).toBe(200);
    expect(res.body.ingredients).toHaveLength(1);
    expect(Product.find).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      isActive: true,
    });
    expect(sort).toHaveBeenCalledWith({ name: 1 });

    const waiterDenied = await request(app)
      .get('/api/restaurant/ingredients')
      .set(asUser(waiter));
    expect(waiterDenied.status).toBe(403);
  });

  it('blocks deleting a menu item used by an active order, then allows it when idle', async () => {
    const item = menuItem();
    MenuItem.findOne.mockResolvedValue(item);
    RestaurantOrder.findOne.mockResolvedValueOnce({ _id: ORDER_ID, status: 'pending' });

    const blocked = await request(app)
      .delete(`/api/restaurant/menu/${MENU_ID_1}`)
      .set(asUser(admin));
    expect(blocked.status).toBe(409);
    expect(MenuItem.findOneAndDelete).not.toHaveBeenCalled();

    RestaurantOrder.findOne.mockResolvedValueOnce(null);
    MenuItem.findOneAndDelete.mockResolvedValue(item);
    const ok = await request(app)
      .delete(`/api/restaurant/menu/${MENU_ID_1}`)
      .set(asUser(admin));
    expect(ok.status).toBe(200);
    expect(MenuItem.findOneAndDelete).toHaveBeenCalledWith({
      _id: MENU_ID_1,
      businessId: BIZ_ID,
      branch: 'Main',
    });
  });
});

describe('table management', () => {
  it('creates unique tables and validates capacity', async () => {
    DiningTable.findOne.mockResolvedValueOnce(null);
    DiningTable.create.mockImplementation(async (payload) => ({ _id: TABLE_ID, ...payload }));

    const bad = await request(app)
      .post('/api/restaurant/tables')
      .set(asUser(waiter))
      .send({ name: 'T2', capacity: 0 });
    expect(bad.status).toBe(422);

    const created = await request(app)
      .post('/api/restaurant/tables')
      .set(asUser(waiter))
      .send({ name: 'T2', capacity: 6, zone: 'Terrace' });
    expect(created.status).toBe(201);
    expect(DiningTable.create).toHaveBeenCalledWith(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      name: 'T2',
      capacity: 6,
      zone: 'Terrace',
      status: 'available',
    }));

    DiningTable.findOne.mockResolvedValueOnce({ _id: 'existing', name: 'T2' });
    const duplicate = await request(app)
      .post('/api/restaurant/tables')
      .set(asUser(waiter))
      .send({ name: 't2', capacity: 4 });
    expect(duplicate.status).toBe(400);
  });

  it('updates table details and prevents status changes while an order is active', async () => {
    const table = tableDoc();
    DiningTable.findOne.mockResolvedValue(table);
    RestaurantOrder.findOne.mockResolvedValueOnce({ _id: ORDER_ID, status: 'open' });

    const blocked = await request(app)
      .put(`/api/restaurant/tables/${TABLE_ID}`)
      .set(asUser(admin))
      .send({ status: 'reserved' });
    expect(blocked.status).toBe(409);

    const table2 = tableDoc();
    DiningTable.findOne.mockResolvedValueOnce(table2);
    const ok = await request(app)
      .put(`/api/restaurant/tables/${TABLE_ID}`)
      .set(asUser(admin))
      .send({ capacity: 6, zone: 'Patio' });
    expect(ok.status).toBe(200);
    expect(table2.capacity).toBe(6);
    expect(table2.zone).toBe('Patio');
    expect(table2.save).toHaveBeenCalled();
  });

  it('blocks deleting tables with active orders and deletes idle tables', async () => {
    const table = tableDoc();
    DiningTable.findOne.mockResolvedValue(table);
    RestaurantOrder.findOne.mockResolvedValueOnce({ _id: ORDER_ID, status: 'served' });

    const blocked = await request(app)
      .delete(`/api/restaurant/tables/${TABLE_ID}`)
      .set(asUser(admin));
    expect(blocked.status).toBe(409);

    RestaurantOrder.findOne.mockResolvedValueOnce(null);
    DiningTable.findOneAndDelete.mockResolvedValue(table);
    const ok = await request(app)
      .delete(`/api/restaurant/tables/${TABLE_ID}`)
      .set(asUser(admin));
    expect(ok.status).toBe(200);
    expect(DiningTable.findOneAndDelete).toHaveBeenCalledWith({
      _id: TABLE_ID,
      businessId: BIZ_ID,
      branch: 'Main',
    });
  });
});

describe('restaurant orders', () => {
  it('creates a dine-in order with server-computed totals and occupies the table', async () => {
    DiningTable.findOne.mockResolvedValue(tableDoc());
    RestaurantOrder.findOne.mockResolvedValue(null);
    MenuItem.find.mockResolvedValue([
      menuItem({ _id: MENU_ID_1, name: 'Grilled Chicken', price: 250 }),
      menuItem({ _id: MENU_ID_2, name: 'Chips', price: 150 }),
    ]);
    RestaurantOrder.create.mockImplementation(async (payload) => ({ _id: ORDER_ID, orderNumber: 'ORD-00001', ...payload }));

    const res = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({
        orderType: 'dine_in',
        tableId: TABLE_ID,
        notes: 'No onions',
        items: [
          { menuItemId: MENU_ID_1, quantity: 2 },
          { menuItemId: MENU_ID_2, quantity: 1 },
        ],
      });

    expect(res.status).toBe(201);
    const payload = RestaurantOrder.create.mock.calls[0][0];
    expect(payload).toEqual(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      orderType: 'dine_in',
      table: TABLE_ID,
      tableName: 'T1',
      subtotal: 650,
      total: 650,
      notes: 'No onions',
      status: 'open',
      createdBy: 'u-waiter',
      createdByName: 'Waiter',
    }));
    expect(payload.items).toEqual([
      expect.objectContaining({ menuItem: MENU_ID_1, name: 'Grilled Chicken', price: 250, quantity: 2, subtotal: 500 }),
      expect.objectContaining({ menuItem: MENU_ID_2, name: 'Chips', price: 150, quantity: 1, subtotal: 150 }),
    ]);
    expect(DiningTable.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: TABLE_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { status: 'occupied' } }
    );
  });

  it('requires a table for dine-in and rejects tables with active orders', async () => {
    const noTable = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({ orderType: 'dine_in', items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(noTable.status).toBe(400);

    DiningTable.findOne.mockResolvedValue(tableDoc());
    RestaurantOrder.findOne.mockResolvedValue({ _id: ORDER_ID, status: 'open' });
    const occupied = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({ orderType: 'dine_in', tableId: TABLE_ID, items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(occupied.status).toBe(409);
  });

  it('rejects unavailable or unknown menu items', async () => {
    DiningTable.findOne.mockResolvedValue(tableDoc());
    RestaurantOrder.findOne.mockResolvedValue(null);

    MenuItem.find.mockResolvedValueOnce([menuItem({ available: false })]);
    const unavailable = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({ orderType: 'dine_in', tableId: TABLE_ID, items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(unavailable.status).toBe(400);
    expect(unavailable.body.message).toMatch(/unavailable/i);

    MenuItem.find.mockResolvedValueOnce([]);
    const missing = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({ orderType: 'dine_in', tableId: TABLE_ID, items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(missing.status).toBe(404);
  });

  it('creates takeaway orders without a table', async () => {
    MenuItem.find.mockResolvedValue([menuItem()]);
    RestaurantOrder.create.mockImplementation(async (payload) => ({ _id: ORDER_ID, ...payload }));

    const res = await request(app)
      .post('/api/restaurant/orders')
      .set(asUser(waiter))
      .send({ orderType: 'takeaway', items: [{ menuItemId: MENU_ID_1, quantity: 1, notes: 'Pack separately' }] });

    expect(res.status).toBe(201);
    expect(RestaurantOrder.create.mock.calls[0][0]).toEqual(expect.objectContaining({
      orderType: 'takeaway',
      table: null,
      tableName: '',
      subtotal: 250,
      total: 250,
    }));
    expect(RestaurantOrder.create.mock.calls[0][0].items[0].notes).toBe('Pack separately');
    expect(DiningTable.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('updates only open orders and recalculates totals', async () => {
    const order = orderDoc();
    RestaurantOrder.findOne.mockResolvedValue(order);
    MenuItem.find.mockResolvedValue([menuItem({ price: 300 })]);

    const res = await request(app)
      .put(`/api/restaurant/orders/${ORDER_ID}`)
      .set(asUser(waiter))
      .send({ items: [{ menuItemId: MENU_ID_1, quantity: 3 }], notes: 'Extra spicy' });

    expect(res.status).toBe(200);
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toEqual(expect.objectContaining({ quantity: 3, price: 300, subtotal: 900 }));
    expect(order.subtotal).toBe(900);
    expect(order.total).toBe(900);
    expect(order.notes).toBe('Extra spicy');
    expect(order.save).toHaveBeenCalled();

    RestaurantOrder.findOne.mockResolvedValue(orderDoc({ status: 'pending' }));
    const locked = await request(app)
      .put(`/api/restaurant/orders/${ORDER_ID}`)
      .set(asUser(waiter))
      .send({ items: [{ menuItemId: MENU_ID_1, quantity: 1 }] });
    expect(locked.status).toBe(409);
  });

  it('lists active orders scoped to the tenant', async () => {
    const sort = jest.fn().mockResolvedValue([orderDoc()]);
    RestaurantOrder.find.mockReturnValue({ sort });

    const res = await request(app)
      .get('/api/restaurant/orders')
      .set(asUser(waiter))
      .query({ active: 'true' });

    expect(res.status).toBe(200);
    expect(res.body.orders).toHaveLength(1);
    expect(res.body.total).toBe(1);
    expect(RestaurantOrder.find).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      status: { $in: ['open', 'pending', 'preparing', 'ready', 'served'] },
    });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  });

  it('serves only pending, preparing and ready orders to the kitchen in FIFO order', async () => {
    const sort = jest.fn().mockResolvedValue([orderDoc({ status: 'pending' })]);
    RestaurantOrder.find.mockReturnValue({ sort });

    const res = await request(app)
      .get('/api/restaurant/kitchen/orders')
      .set(asUser(kitchen));

    expect(res.status).toBe(200);
    expect(RestaurantOrder.find).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      status: { $in: ['pending', 'preparing', 'ready'] },
    });
    expect(sort).toHaveBeenCalledWith({ createdAt: 1 });
  });

  it('sends an open order to the kitchen', async () => {
    const order = orderDoc();
    RestaurantOrder.findOne.mockResolvedValue(order);

    const res = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(waiter))
      .send({ status: 'pending' });

    expect(res.status).toBe(200);
    expect(order.status).toBe('pending');
    expect(order.sentAt).toBeInstanceOf(Date);
    expect(order.save).toHaveBeenCalled();
  });

  it('enforces kitchen permission for preparation transitions', async () => {
    const order = orderDoc({ status: 'pending' });
    RestaurantOrder.findOne.mockResolvedValue(order);

    const denied = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(waiter))
      .send({ status: 'preparing' });
    expect(denied.status).toBe(403);
    expect(order.save).not.toHaveBeenCalled();

    const kitchenStart = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(kitchen))
      .send({ status: 'preparing' });
    expect(kitchenStart.status).toBe(200);
    expect(order.status).toBe('preparing');

    const kitchenReadyOrder = orderDoc({ status: 'preparing' });
    RestaurantOrder.findOne.mockResolvedValue(kitchenReadyOrder);
    const kitchenReady = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(kitchen))
      .send({ status: 'ready' });
    expect(kitchenReady.status).toBe(200);
    expect(kitchenReadyOrder.status).toBe('ready');
    expect(kitchenReadyOrder.readyAt).toBeInstanceOf(Date);
  });

  it('rejects invalid status transitions and unknown statuses', async () => {
    RestaurantOrder.findOne.mockResolvedValue(orderDoc({ status: 'open' }));
    const invalid = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(admin))
      .send({ status: 'completed' });
    expect(invalid.status).toBe(400);

    const unknown = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(admin))
      .send({ status: 'flying' });
    expect(unknown.status).toBe(422);
  });

  it('requires settlement instead of direct completion', async () => {
    RestaurantOrder.findOne.mockResolvedValue(orderDoc({ status: 'served' }));
    const res = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(waiter))
      .send({ status: 'completed' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/collect payment/i);
  });

  it('cancels an open order and releases the table', async () => {
    const order = orderDoc({ status: 'open' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc({ status: 'available' }));

    const res = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(waiter))
      .send({ status: 'cancelled' });

    expect(res.status).toBe(200);
    expect(order.status).toBe('cancelled');
    expect(order.cancelledAt).toBeInstanceOf(Date);
    expect(DiningTable.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: TABLE_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { status: 'available' } }
    );
  });
});

describe('restaurant order settlement', () => {
  let session;

  beforeEach(() => {
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    Sale.create.mockImplementation(async ([payload]) => [{
      ...payload,
      _id: SALE_ID,
      receiptNumber: 'POS-00001',
      createdAt: new Date('2026-12-29T12:00:00Z'),
    }]);
    Payment.create.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('settles a served order with cash and releases the table', async () => {
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    RestaurantOrder.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...order,
      ...update.$set,
    }));
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc({ status: 'available' }));

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(res.body.order).toEqual(expect.objectContaining({
      status: 'completed',
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      receiptNumber: 'POS-00001',
      sale: SALE_ID,
    }));
    expect(res.body.order.settledAt).toBeTruthy();
    expect(session.commitTransaction).toHaveBeenCalled();

    const [saleDocs, saleOptions] = Sale.create.mock.calls[0];
    expect(saleOptions).toEqual({ session });
    expect(saleDocs[0]).toEqual(expect.objectContaining({
      _id: expect.anything(),
      businessId: BIZ_ID,
      source: 'restaurant',
      restaurantOrder: ORDER_ID,
      subtotal: 500,
      grandTotal: 500,
      vatAmount: 0,
      paymentMethod: 'cash',
      cashier: 'u-waiter',
      cashierName: 'Waiter',
      customer: null,
      customerName: 'Walk-in',
    }));
    expect(saleDocs[0].items).toEqual([
      expect.objectContaining({
        product: null,
        menuItem: MENU_ID_1,
        name: 'Grilled Chicken',
        price: 250,
        quantity: 2,
        subtotal: 500,
      }),
    ]);

    expect(Payment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        sale: SALE_ID,
        type: 'sale',
        method: 'cash',
        amount: 500,
        cashier: 'u-waiter',
        notes: `Restaurant order ${order.orderNumber}`,
      }),
    ], { session });

    expect(RestaurantOrder.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: ORDER_ID,
        businessId: BIZ_ID,
        branch: 'Main',
        status: { $in: ['ready', 'served'] },
        paymentStatus: { $ne: 'paid' },
        sale: null,
      },
      {
        $set: expect.objectContaining({
          status: 'completed',
          paymentStatus: 'paid',
          paymentMethod: 'cash',
          sale: SALE_ID,
          receiptNumber: 'POS-00001',
          settledBy: 'u-waiter',
          settledByName: 'Waiter',
        }),
      },
      { session, new: true }
    );
    expect(DiningTable.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: TABLE_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { status: 'available' } }
    );
  });

  it('rejects a payment method disabled in business settings', async () => {
    enableRestaurant(true, { gatewayCard: false });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'card' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/disabled/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('requires a customer when business settings demand one', async () => {
    enableRestaurant(true, { requireCustomerOnSale: true });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/customer must be selected/i);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('records customer loyalty and purchase history on settlement', async () => {
    const order = orderDoc({ status: 'ready' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    RestaurantOrder.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...order,
      ...update.$set,
    }));
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc());
    const customer = {
      _id: CUSTOMER_ID,
      name: 'Jane Wanjiku',
      loyaltyPoints: 10,
      totalSpend: 100,
      totalVisits: 1,
      purchaseHistory: [],
      save: jest.fn().mockResolvedValue(undefined),
    };
    Customer.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(customer),
    });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash', customerId: CUSTOMER_ID });

    expect(res.status).toBe(201);
    expect(customer.loyaltyPoints).toBe(60);
    expect(customer.totalSpend).toBe(600);
    expect(customer.totalVisits).toBe(2);
    expect(customer.purchaseHistory).toHaveLength(1);
    expect(customer.save).toHaveBeenCalledWith({ session });
    expect(Sale.create.mock.calls[0][0][0]).toEqual(expect.objectContaining({
      customer: CUSTOMER_ID,
      customerName: 'Jane Wanjiku',
    }));
  });

  it('settles an order with a verified M-Pesa payment and claims it once', async () => {
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    RestaurantOrder.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...order,
      ...update.$set,
    }));
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc());
    const entry = { _id: 'cb1', amount: 500, mpesaRef: 'SFE123ABC', status: 'success' };
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(entry),
    });
    MpesaCallback.findOneAndUpdate.mockResolvedValue({ ...entry, saleId: SALE_ID });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: 'ws_CO_123' });

    expect(res.status).toBe(201);
    expect(MpesaCallback.findOne).toHaveBeenCalledWith(expect.objectContaining({
      checkoutRequestId: 'ws_CO_123',
      status: 'success',
      purpose: 'sale',
      saleId: null,
    }));
    expect(MpesaCallback.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'cb1', status: 'success', saleId: null }),
      expect.objectContaining({ $set: expect.objectContaining({ saleId: expect.anything() }) }),
      expect.objectContaining({ session, new: true })
    );
    const saleDoc = Sale.create.mock.calls[0][0][0];
    expect(saleDoc.paymentMethod).toBe('mpesa');
    expect(saleDoc.mpesaRef).toBe('SFE123ABC');
    expect(saleDoc.mpesaChargedAmount).toBe(500);
    expect(saleDoc.roundingAdjustment).toBe(0);
    expect(res.body.order.mpesaRef).toBe('SFE123ABC');
    expect(Payment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        method: 'mpesa',
        mpesaRef: 'SFE123ABC',
        checkoutRequestId: 'ws_CO_123',
      }),
    ], { session });
  });

  it('rejects M-Pesa settlement without a verified payment', async () => {
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne.mockResolvedValue(order);
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(null),
    });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: 'ws_CO_missing' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/could not be verified/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects orders that are not ready or served', async () => {
    const order = orderDoc({ status: 'open' });
    RestaurantOrder.findOne.mockResolvedValue(order);

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/ready or served/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('blocks settling an already paid order', async () => {
    RestaurantOrder.findOne.mockResolvedValue(orderDoc({ status: 'served', paymentStatus: 'paid' }));

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already been settled/i);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('deducts recipe ingredients, records stock movements, and snapshots recipe cost', async () => {
    const order = orderDoc({
      status: 'served',
      items: [
        { menuItem: MENU_ID_1, name: 'Grilled Chicken', price: 250, quantity: 2, notes: '', subtotal: 500 },
        { menuItem: MENU_ID_2, name: 'Fries', price: 150, quantity: 1, notes: '', subtotal: 150 },
      ],
      subtotal: 650,
      total: 650,
    });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    RestaurantOrder.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...order,
      ...update.$set,
    }));
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc());
    const menuQuery = {
      session: jest.fn().mockResolvedValue([
        menuItem({
          _id: MENU_ID_1,
          recipe: [
            { product: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', quantity: 0.5 },
            { product: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', quantity: 0.1 },
          ],
        }),
        {
          _id: MENU_ID_2,
          name: 'Fries',
          recipe: [
            { product: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', quantity: 0.1 },
            { product: PRODUCT_POTATO_ID, name: 'Potatoes', unit: 'kg', quantity: 0.25 },
          ],
        },
      ]),
    };
    MenuItem.find.mockReturnValue(menuQuery);
    const products = [
      { _id: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', stock: 10, costPrice: 300 },
      { _id: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', stock: 5, costPrice: 200 },
      { _id: PRODUCT_POTATO_ID, name: 'Potatoes', unit: 'kg', stock: 8, costPrice: 100 },
    ];
    const productQuery = { session: jest.fn().mockResolvedValue(products) };
    Product.find.mockReturnValue(productQuery);
    Product.findOneAndUpdate
      .mockResolvedValueOnce({ ...products[0], stock: 9 })
      .mockResolvedValueOnce({ ...products[1], stock: 4.7 })
      .mockResolvedValueOnce({ ...products[2], stock: 7.75 });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(MenuItem.find).toHaveBeenCalledWith({
      _id: { $in: [MENU_ID_1, MENU_ID_2] },
      businessId: BIZ_ID,
      branch: 'Main',
    });
    expect(menuQuery.session).toHaveBeenCalledWith(session);
    expect(Product.find).toHaveBeenCalledWith({
      _id: { $in: [PRODUCT_CHICKEN_ID, PRODUCT_OIL_ID, PRODUCT_POTATO_ID] },
      businessId: BIZ_ID,
      branch: 'Main',
    });
    expect(productQuery.session).toHaveBeenCalledWith(session);

    const saleItems = Sale.create.mock.calls[0][0][0].items;
    expect(saleItems.map((item) => item.costPrice)).toEqual([170, 45]);
    expect(Sale.create.mock.calls[0][0][0].ingredientUsage).toEqual([
      { product: PRODUCT_CHICKEN_ID, productName: 'Chicken', unit: 'kg', quantity: 1 },
      { product: PRODUCT_OIL_ID, productName: 'Cooking Oil', unit: 'litre', quantity: 0.3 },
      { product: PRODUCT_POTATO_ID, productName: 'Potatoes', unit: 'kg', quantity: 0.25 },
    ]);

    expect(Product.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: PRODUCT_CHICKEN_ID, businessId: BIZ_ID, branch: 'Main', stock: { $gte: 1 } },
      { $inc: { stock: -1 } },
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: PRODUCT_OIL_ID, businessId: BIZ_ID, branch: 'Main', stock: { $gte: 0.3 } },
      { $inc: { stock: -0.3 } },
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenNthCalledWith(
      3,
      { _id: PRODUCT_POTATO_ID, businessId: BIZ_ID, branch: 'Main', stock: { $gte: 0.25 } },
      { $inc: { stock: -0.25 } },
      { session, new: true }
    );

    expect(StockMovement.insertMany).toHaveBeenCalledWith([
      expect.objectContaining({
        product: PRODUCT_CHICKEN_ID,
        productName: 'Chicken',
        type: 'sale',
        quantity: -1,
        balanceBefore: 10,
        balanceAfter: 9,
        reference: 'POS-00001',
        reason: 'Restaurant order ORD-00001',
        performedBy: 'u-waiter',
        performedByName: 'Waiter',
        branch: 'Main',
        businessId: BIZ_ID,
      }),
      expect.objectContaining({
        product: PRODUCT_OIL_ID,
        quantity: -0.3,
        balanceBefore: 5,
        balanceAfter: 4.7,
      }),
      expect.objectContaining({
        product: PRODUCT_POTATO_ID,
        quantity: -0.25,
        balanceBefore: 8,
        balanceAfter: 7.75,
      }),
    ], { session });
  });

  it('blocks settlement before deducting any stock when a recipe ingredient is short', async () => {
    const order = orderDoc({ status: 'ready' });
    RestaurantOrder.findOne.mockResolvedValue(order);
    MenuItem.find.mockResolvedValue([
      menuItem({
        recipe: [
          { product: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', quantity: 0.5 },
          { product: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', quantity: 0.25 },
        ],
      }),
    ]);
    Product.find.mockResolvedValue([
      { _id: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', stock: 10, costPrice: 300 },
      { _id: PRODUCT_OIL_ID, name: 'Cooking Oil', unit: 'litre', stock: 0.2, costPrice: 200 },
    ]);

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Insufficient stock for "Cooking Oil"/);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(StockMovement.insertMany).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('allows ingredient stock to go negative when overselling is disabled', async () => {
    enableRestaurant(true, { preventOverselling: false });
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    RestaurantOrder.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...order,
      ...update.$set,
    }));
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc());
    MenuItem.find.mockResolvedValue([
      menuItem({
        recipe: [{ product: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', quantity: 1 }],
      }),
    ]);
    const chicken = { _id: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', stock: 1, costPrice: 300 };
    Product.find.mockResolvedValue([chicken]);
    Product.findOneAndUpdate.mockResolvedValue({ ...chicken, stock: -1 });

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_CHICKEN_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: -2 } },
      { session, new: true }
    );
    expect(StockMovement.insertMany.mock.calls[0][0][0]).toEqual(expect.objectContaining({
      product: PRODUCT_CHICKEN_ID,
      quantity: -2,
      balanceBefore: 1,
      balanceAfter: -1,
    }));
    expect(Sale.create.mock.calls[0][0][0].items[0].costPrice).toBe(300);
  });

  it('aborts settlement when recipe ingredient stock changes concurrently', async () => {
    const order = orderDoc({ status: 'served', items: [
      { menuItem: MENU_ID_1, name: 'Grilled Chicken', price: 250, quantity: 1, notes: '', subtotal: 250 },
    ], subtotal: 250, total: 250 });
    RestaurantOrder.findOne.mockResolvedValue(order);
    MenuItem.find.mockResolvedValue([
      menuItem({
        recipe: [{ product: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', quantity: 0.5 }],
      }),
    ]);
    Product.find.mockResolvedValue([
      { _id: PRODUCT_CHICKEN_ID, name: 'Chicken', unit: 'kg', stock: 10, costPrice: 300 },
    ]);
    Product.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Stock changed while processing "Chicken"/);
    expect(StockMovement.insertMany).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
  });

  it('aborts when a concurrent request settles the order first', async () => {
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne.mockResolvedValue(order);
    RestaurantOrder.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .post(`/api/restaurant/orders/${ORDER_ID}/settle`)
      .set(asUser(waiter))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/no longer open for payment/i);
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
  });
});
