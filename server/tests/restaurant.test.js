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
  create: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const BusinessSetting = require('../models/BusinessSetting');
const MenuItem = require('../models/MenuItem');
const DiningTable = require('../models/DiningTable');
const RestaurantOrder = require('../models/RestaurantOrder');
const restaurantRouter = require('../routes/restaurant');

const app = express();
app.use(express.json());
app.use('/api/restaurant', restaurantRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1111';
const MENU_ID_1 = '64b64c0f9a4b2c001a7f2221';
const MENU_ID_2 = '64b64c0f9a4b2c001a7f2222';
const TABLE_ID = '64b64c0f9a4b2c001a7f3331';
const ORDER_ID = '64b64c0f9a4b2c001a7f4441';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const waiter = { _id: 'u-waiter', role: 'waiter', businessId: BIZ_ID, branch: 'Main', name: 'Waiter' };
const kitchen = { _id: 'u-kitchen', role: 'kitchen', businessId: BIZ_ID, branch: 'Main', name: 'Chef' };
const cashier = { _id: 'u-cashier', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };

const asUser = (user) => ({ 'x-user': JSON.stringify(user) });
const withSort = (value, sort = jest.fn().mockResolvedValue(value)) => ({ sort });

function enableRestaurant(enabled = true) {
  const settings = enabled
    ? { businessType: 'restaurant', enabledModules: ['restaurant'] }
    : { businessType: 'general_retail', enabledModules: [] };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(settings),
    }),
  });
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

  it('completes served orders and releases the table', async () => {
    const order = orderDoc({ status: 'served' });
    RestaurantOrder.findOne
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(null);
    DiningTable.findOneAndUpdate.mockResolvedValue(tableDoc({ status: 'available' }));

    const res = await request(app)
      .patch(`/api/restaurant/orders/${ORDER_ID}/status`)
      .set(asUser(waiter))
      .send({ status: 'completed' });

    expect(res.status).toBe(200);
    expect(order.status).toBe('completed');
    expect(order.completedAt).toBeInstanceOf(Date);
    expect(DiningTable.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: TABLE_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { status: 'available' } }
    );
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
