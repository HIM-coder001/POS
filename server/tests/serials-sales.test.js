jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: '507f1f77bcf86cd799439012',
      role: 'admin',
      name: 'Admin',
      branch: 'Main',
      businessId: '507f1f77bcf86cd7994390aa',
    };
    return next();
  },
}));

jest.mock('../models/Product', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/PharmacyBatch', () => ({
  find: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/SerialUnit', () => ({
  find: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock('../models/Customer', () => ({ findOne: jest.fn() }));
jest.mock('../models/BusinessSetting', () => ({ findOne: jest.fn() }));
jest.mock('../models/StockMovement', () => ({
  insertMany: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/Payment', () => ({ create: jest.fn() }));
jest.mock('../models/Sale', () => {
  const ctor = jest.fn();
  ctor.create = jest.fn();
  ctor.findOne = jest.fn();
  ctor.findOneAndUpdate = jest.fn();
  ctor.find = jest.fn();
  ctor.countDocuments = jest.fn();
  return ctor;
});

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const SerialUnit = require('../models/SerialUnit');
const Customer = require('../models/Customer');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const Payment = require('../models/Payment');
const Sale = require('../models/Sale');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/sales', salesRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const SALE_ID = '507f1f77bcf86cd799439099';
const TENANT_ID = '507f1f77bcf86cd7994390aa';
const UNIT_1 = '507f1f77bcf86cd799439031';
const UNIT_2 = '507f1f77bcf86cd799439032';

const admin = { _id: 'u-admin', role: 'admin', name: 'Admin', branch: 'Main', businessId: TENANT_ID };
const cashier = { _id: 'u-cash', role: 'cashier', name: 'Cashier', branch: 'Main', businessId: TENANT_ID };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
}

function mockSettings(overrides = {}) {
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue({
      vatEnabled: false,
      vatRate: 0,
      preventOverselling: true,
      allowDiscounts: true,
      allowRefunds: true,
      requireCustomerOnSale: false,
      gatewayCash: true,
      gatewayCard: true,
      gatewayMpesa: true,
      gatewaySplit: true,
      businessType: 'electronics',
      enabledModules: ['serials'],
      ...overrides,
    }),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Galaxy A15',
    sku: 'ELE-00001',
    price: 3000,
    costPrice: 2000,
    stock: 10,
    vatApplicable: true,
    requiresPrescription: false,
    ageRestricted: false,
    trackSerials: true,
    warrantyMonths: 12,
    ...overrides,
  };
  Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(doc) });
  return doc;
}

function mockSerialUnits(rows = []) {
  const query = { session: jest.fn().mockResolvedValue(rows) };
  SerialUnit.find.mockReturnValue(query);
  return query;
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [{ product: PRODUCT_ID, name: 'Galaxy A15', quantity: 1, price: 3000, subtotal: 3000 }],
    subtotal: 3000,
    vatAmount: 0,
    grandTotal: 3000,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

describe('serial checkout: validation and mark-sold', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 8 });
    StockMovement.insertMany.mockResolvedValue([]);
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    SerialUnit.updateMany.mockResolvedValue({});
    SerialUnit.findOneAndUpdate.mockImplementation(async (filter, update) => ({
      _id: filter._id,
      ...update.$set,
    }));
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('requires one serial per unit for serial-tracked products', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 2 }], paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Select 2 serial number(s) for "Galaxy A15" (0 provided).');
    expect(SerialUnit.find).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects duplicate, unavailable, untracked and mismatched serials', async () => {
    const duplicate = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, serials: ['SN-1', 'sn-1'] }],
        paymentMethod: 'cash',
      });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/Duplicate serial numbers entered/i);

    mockSerialUnits([{ _id: UNIT_1, serial: 'SN-1', costPrice: 2000 }]);
    const missing = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, serials: ['SN-1', 'SN-404'] }],
        paymentMethod: 'cash',
      });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toMatch(/SN-404.*not available/i);
    expect(Sale.create).not.toHaveBeenCalled();

    mockProduct({ trackSerials: false });
    const untracked = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, serials: ['SN-1'] }],
        paymentMethod: 'cash',
      });
    expect(untracked.status).toBe(400);
    expect(untracked.body.message).toMatch(/not serial-tracked/i);
  });

  it('marks serial units sold, stores serials on the item and finalises the sale', async () => {
    mockSerialUnits([
      { _id: UNIT_1, serial: 'SN-1', costPrice: 800 },
      { _id: UNIT_2, serial: 'SN-2', costPrice: 1000 },
    ]);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, serials: ['sn-1', ' SN-2 '] }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    expect(SerialUnit.find).toHaveBeenCalledWith({
      product: PRODUCT_ID,
      serial: { $in: ['SN-1', 'SN-2'] },
      status: 'in_stock',
      businessId: TENANT_ID,
      branch: 'Main',
    });
    expect(SerialUnit.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(SerialUnit.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: UNIT_1, businessId: TENANT_ID, branch: 'Main', status: 'in_stock' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'sold',
          warrantyMonths: 12,
          warrantyStart: expect.any(Date),
          warrantyEnd: expect.any(Date),
        }),
      }),
      { session, new: true }
    );

    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].costPrice).toBe(900);
    expect(created.items[0].serials).toEqual([
      expect.objectContaining({ serialUnit: UNIT_1, serial: 'SN-1', warrantyEnd: expect.any(Date) }),
      expect.objectContaining({ serialUnit: UNIT_2, serial: 'SN-2', warrantyEnd: expect.any(Date) }),
    ]);

    const saleId = created._id;
    const firstSet = SerialUnit.findOneAndUpdate.mock.calls[0][1].$set;
    expect(String(firstSet.sale)).toBe(String(saleId));
    const expectedEnd = new Date(firstSet.soldAt);
    expectedEnd.setUTCMonth(expectedEnd.getUTCMonth() + 12);
    expect(new Date(firstSet.warrantyEnd).getTime()).toBe(expectedEnd.getTime());

    expect(SerialUnit.updateMany).toHaveBeenCalledWith(
      { sale: saleId, businessId: TENANT_ID, branch: 'Main' },
      {
        $set: {
          receiptNumber: 'POS-00001',
          customer: null,
          customerName: 'Walk-in',
          soldByName: 'Cashier',
        },
        $push: {
          history: expect.objectContaining({ status: 'sold', reference: 'POS-00001' }),
        },
      },
      { session }
    );
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('returns 409 when a serial unit is claimed concurrently', async () => {
    mockSerialUnits([{ _id: UNIT_1, serial: 'SN-1', costPrice: 2000 }]);
    SerialUnit.findOneAndUpdate.mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, serials: ['SN-1'] }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/no longer available/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('ignores serials when the serials module is disabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    mockProduct({ costPrice: 1200, trackSerials: true });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 1 }], paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(SerialUnit.find).not.toHaveBeenCalled();
    expect(SerialUnit.findOneAndUpdate).not.toHaveBeenCalled();
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].costPrice).toBe(1200);
    expect(created.items[0].serials).toBeUndefined();
  });

  it('includes serial numbers in the idempotency fingerprint', async () => {
    mockSerialUnits([{ _id: UNIT_1, serial: 'SN-1', costPrice: 2000 }]);
    Sale.findOne.mockResolvedValueOnce(null);
    const payload = {
      items: [{ productId: PRODUCT_ID, quantity: 1, serials: ['SN-1'] }],
      paymentMethod: 'cash',
    };

    const first = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'serial-key-1')
      .send(payload);
    expect(first.status).toBe(201);
    expect(Sale.create).toHaveBeenCalledTimes(1);

    const createdDoc = Sale.create.mock.calls[0][0][0];
    const stored = makeSale({
      ...createdDoc,
      idempotencyKey: 'serial-key-1',
      idempotencyHash: createdDoc.idempotencyHash,
    });
    Sale.findOne.mockResolvedValue(stored);

    const replay = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'serial-key-1')
      .send(payload);
    expect(replay.status).toBe(200);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(Sale.create).toHaveBeenCalledTimes(1);

    const mismatch = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'serial-key-1')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, serials: ['SN-2'] }],
        paymentMethod: 'cash',
      });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.message).toMatch(/Idempotency key/i);
    expect(Sale.create).toHaveBeenCalledTimes(1);
  });
});

describe('serial unit restoration on refunds and voids', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings({ allowRefunds: true });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 10 });
    StockMovement.create.mockResolvedValue([]);
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    SerialUnit.findOneAndUpdate.mockResolvedValue({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const serialSale = () => makeSale({
    items: [{
      product: PRODUCT_ID,
      name: 'Galaxy A15',
      quantity: 2,
      price: 3000,
      subtotal: 6000,
      serials: [
        { serialUnit: UNIT_1, serial: 'SN-1', warrantyEnd: new Date() },
        { serialUnit: UNIT_2, serial: 'SN-2', warrantyEnd: new Date() },
      ],
    }],
    subtotal: 6000,
    grandTotal: 6000,
  });

  const expectRestored = (callIndex, unitId) => {
    expect(SerialUnit.findOneAndUpdate).toHaveBeenNthCalledWith(
      callIndex,
      { _id: unitId, businessId: TENANT_ID, branch: 'Main', status: 'sold', sale: SALE_ID },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'in_stock' }),
        $unset: expect.objectContaining({ sale: '', receiptNumber: '', warrantyEnd: '' }),
        $push: expect.objectContaining({
          history: expect.objectContaining({ status: 'in_stock', reference: 'POS-00001' }),
        }),
      }),
      { session }
    );
  };

  it('returns serial units to stock on refund', async () => {
    const sale = serialSale();
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(sale) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...sale, status: 'refunded' }));
    Customer.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set(asUser(admin))
      .send({ refundReason: 'Customer returned device' });

    expect(res.status).toBe(200);
    expect(SerialUnit.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expectRestored(1, UNIT_1);
    expectRestored(2, UNIT_2);
  });

  it('returns serial units to stock on void', async () => {
    Sale.findOne.mockResolvedValue(serialSale());
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...serialSale(), status: 'voided' }));

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set(asUser(admin))
      .send({ reason: 'Wrong device rung up' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('voided');
    expect(SerialUnit.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expectRestored(1, UNIT_1);
    expectRestored(2, UNIT_2);
  });
});
