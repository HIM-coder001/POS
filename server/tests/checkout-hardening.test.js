jest.mock('../middleware/auth', () => {
  const actual = jest.requireActual('../middleware/auth');
  return {
    ...actual,
    protect: (req, res, next) => {
      req.user = {
        _id: '507f1f77bcf86cd799439012',
        role: req.headers['x-test-role'] || 'cashier',
        name: 'Test User',
        branch: req.headers['x-test-branch'] || 'Main',
        businessId: '507f1f77bcf86cd7994390aa',
      };
      next();
    },
  };
});

jest.mock('../models/Product', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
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
const Customer = require('../models/Customer');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const MpesaCallback = require('../models/MpesaCallback');
const Payment = require('../models/Payment');
const Sale = require('../models/Sale');
const { encodeCursor } = require('../utils/pagination');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/sales', salesRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const SALE_ID = '507f1f77bcf86cd799439099';
const TENANT_ID = '507f1f77bcf86cd7994390aa';

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn(),
  };
}

function mockSettings(overrides = {}) {
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue({
      vatEnabled: true,
      vatRate: 16,
      preventOverselling: true,
      allowDiscounts: true,
      allowRefunds: true,
      requireCustomerOnSale: false,
      gatewayCash: true,
      gatewayCard: true,
      gatewayMpesa: true,
      gatewaySplit: true,
      ...overrides,
    }),
  });
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [{ product: PRODUCT_ID, name: 'Sugar 1kg', quantity: 1, price: 100, subtotal: 100 }],
    subtotal: 100,
    vatAmount: 16,
    grandTotal: 116,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

function makeFindChain(rows) {
  const q = {
    populate: jest.fn(() => q),
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => q),
    lean: jest.fn().mockResolvedValue(rows),
    then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject),
  };
  return q;
}

describe('sales checkout hardening', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID,
        name: 'Sugar 1kg',
        sku: 'SUG-1',
        price: 100,
        costPrice: 60,
        stock: 10,
        vatApplicable: true,
      }),
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 8 });
    StockMovement.insertMany.mockResolvedValue([]);
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    Sale.create.mockImplementation(async ([doc]) => {
      const created = makeSale({ ...doc, receiptNumber: 'POS-00001' });
      return [created];
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('replays an existing idempotent sale without deducting stock or charging again and rejects hash mismatch', async () => {
    const payload = {
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
      idempotencyKey: 'sale-key-1',
    };
    Sale.findOne.mockResolvedValueOnce(null);

    const first = await request(app).post('/api/sales').send(payload);
    expect(first.status).toBe(201);
    const stored = makeSale({
      ...Sale.create.mock.calls[0][0][0],
      idempotencyKey: 'sale-key-1',
      idempotencyHash: Sale.create.mock.calls[0][0][0].idempotencyHash,
    });

    Sale.findOne.mockResolvedValue(stored);
    const replay = await request(app)
      .post('/api/sales')
      .set('Idempotency-Key', 'sale-key-1')
      .send({ ...payload, idempotencyKey: undefined });

    expect(replay.status).toBe(200);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(replay.body.receiptNumber).toBe('POS-00001');
    expect(Sale.create).toHaveBeenCalledTimes(1);
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(Payment.create).toHaveBeenCalledTimes(1);

    const mismatch = await request(app)
      .post('/api/sales')
      .send({ ...payload, discount: 5 });

    expect(mismatch.status).toBe(409);
    expect(Sale.create).toHaveBeenCalledTimes(1);
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('recovers from a 11000 idempotency race outside the aborted transaction', async () => {
    const payload = {
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
      idempotencyKey: 'race-key-1',
    };
    Sale.findOne.mockResolvedValueOnce(null);
    const first = await request(app).post('/api/sales').send(payload);
    const hash = Sale.create.mock.calls[0][0][0].idempotencyHash;
    expect(first.status).toBe(201);
    const existing = makeSale({ idempotencyKey: 'race-key-1', idempotencyHash: hash });

    jest.clearAllMocks();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID, name: 'Sugar 1kg', sku: 'SUG-1', price: 100, costPrice: 60, stock: 10, vatApplicable: true,
      }),
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 8 });
    Payment.create.mockResolvedValue([]);
    Sale.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
    Sale.create.mockRejectedValueOnce(Object.assign(new Error('E11000 duplicate key idempotencyKey'), {
      code: 11000,
      keyPattern: { businessId: 1, idempotencyKey: 1 },
    }));

    const raced = await request(app).post('/api/sales').send(payload);
    expect(raced.status).toBe(200);
    expect(raced.headers['x-idempotent-replay']).toBe('true');
    expect(raced.body.idempotencyKey).toBe('race-key-1');
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('aborts the transaction with no sale or payment when stock is insufficient', async () => {
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID, name: 'Sugar 1kg', price: 100, stock: 1, vatApplicable: true,
      }),
    });

    const res = await request(app).post('/api/sales').send({
      items: [{ productId: PRODUCT_ID, quantity: 2 }],
      paymentMethod: 'cash',
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Insufficient stock/);
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('aborts when conditional stock decrement fails and never writes sale or payment', async () => {
    Product.findOneAndUpdate.mockResolvedValue(null);
    const res = await request(app).post('/api/sales').send({
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
    });

    expect([400, 409]).toContain(res.status);
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('writes a Payment sale ledger entry inside the transaction session', async () => {
    const res = await request(app).post('/api/sales').send({
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
    });

    expect(res.status).toBe(201);
    expect(Payment.create).toHaveBeenCalledTimes(1);
    const [docs, options] = Payment.create.mock.calls[0];
    expect(Array.isArray(docs)).toBe(true);
    expect(docs[0]).toEqual(expect.objectContaining({
      businessId: TENANT_ID,
      type: 'sale',
      method: 'cash',
      amount: 116,
      cashier: '507f1f77bcf86cd799439012',
    }));
    expect(options).toEqual({ session });
  });

  it('records whole-KES M-Pesa charged amount and exact rounding adjustment', async () => {
    mockSettings({ vatEnabled: false, vatRate: 0 });
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID, name: 'Snack', price: 199.5, stock: 5, vatApplicable: true,
      }),
    });
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: 'cb1', amount: 200, status: 'success' }),
    });
    MpesaCallback.findOneAndUpdate.mockResolvedValue({ mpesaRef: 'QRX123', checkoutRequestId: 'ws_CO_1' });

    const res = await request(app).post('/api/sales').send({
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'mpesa',
      mpesaCheckoutRequestId: 'ws_CO_1',
    });

    expect(res.status).toBe(201);
    const createdArg = Sale.create.mock.calls[0][0][0];
    expect(createdArg.grandTotal).toBe(199.5);
    expect(createdArg.mpesaChargedAmount).toBe(200);
    expect(createdArg.roundingAdjustment).toBe(0.5);
    expect(createdArg.mpesaRef).toBe('QRX123');

    const cashRes = await request(app).post('/api/sales').send({
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
    });
    expect(cashRes.status).toBe(201);
    expect(Sale.create.mock.calls[1][0][0]).toEqual(expect.objectContaining({
      mpesaChargedAmount: null,
      roundingAdjustment: 0,
    }));
  });
});

describe('sales void, refund, list and tenant scoping', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 12 });
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('enforces RBAC on void: cashier is forbidden while admin and manager succeed', async () => {
    Sale.findOne.mockResolvedValue(makeSale());
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ status: 'voided' }));

    const cashier = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set('x-test-role', 'cashier')
      .send({ reason: 'Wrong item' });
    expect(cashier.status).toBe(403);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();

    for (const role of ['admin', 'manager']) {
      const res = await request(app)
        .post(`/api/sales/${SALE_ID}/void`)
        .set('x-test-role', role)
        .send({ reason: 'Entered twice' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('voided');
    }

    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ businessId: TENANT_ID, branch: 'Main' }),
      { $inc: { stock: 1 } },
      expect.objectContaining({ session })
    );
    expect(Payment.create).toHaveBeenCalledTimes(2);
    expect(Payment.create.mock.calls[0][0][0]).toEqual(expect.objectContaining({ type: 'void', amount: 116 }));
    expect(Sale.findOne.mock.calls[0][0]).toEqual(expect.objectContaining({ businessId: TENANT_ID, branch: 'Main' }));
  });

  it('rejects void on M-Pesa sales without restoring stock and makes repeat void idempotent', async () => {
    Sale.findOne.mockResolvedValueOnce(makeSale({ paymentMethod: 'mpesa' }));
    const mpesa = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set('x-test-role', 'admin')
      .send({});
    expect(mpesa.status).toBe(409);
    expect(mpesa.body.message).toMatch(/M-Pesa sales cannot be voided/);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();

    Sale.findOne.mockResolvedValueOnce(makeSale({ status: 'voided' }));
    const already = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set('x-test-role', 'admin')
      .send({});
    expect(already.status).toBe(200);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refunds only within tenant and branch scope and writes a refund Payment entry', async () => {
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(makeSale()) });
    const refunded = makeSale({ status: 'refunded' });
    Sale.findOneAndUpdate.mockResolvedValue(refunded);
    Customer.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set('x-test-role', 'manager')
      .send({ refundReason: 'Damaged goods' });

    expect(res.status).toBe(200);
    expect(Sale.findOne.mock.calls[0][0]).toEqual(expect.objectContaining({
      _id: SALE_ID,
      businessId: TENANT_ID,
      branch: 'Main',
    }));
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'refund', amount: 116, sale: SALE_ID })],
      { session }
    );
  });

  it('restores recipe ingredients and records refund movements for a restaurant sale', async () => {
    const SECOND_PRODUCT_ID = '507f1f77bcf86cd799439013';
    const restaurantSale = makeSale({
      source: 'restaurant',
      items: [{ product: null, name: 'Grilled Chicken', quantity: 2, price: 250, subtotal: 500 }],
      ingredientUsage: [
        { product: PRODUCT_ID, productName: 'Chicken', unit: 'kg', quantity: 1 },
        { product: SECOND_PRODUCT_ID, productName: 'Cooking Oil', unit: 'litre', quantity: 0.3 },
      ],
      subtotal: 500,
      vatAmount: 0,
      grandTotal: 500,
    });
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(restaurantSale) });
    const refunded = makeSale({ ...restaurantSale, status: 'refunded' });
    Sale.findOneAndUpdate.mockResolvedValue(refunded);
    Product.findOneAndUpdate
      .mockResolvedValueOnce({ _id: PRODUCT_ID, stock: 11 })
      .mockResolvedValueOnce({ _id: SECOND_PRODUCT_ID, stock: 5.3 });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set('x-test-role', 'manager')
      .send({ refundReason: 'Cold food' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('refunded');
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(Product.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 1 } },
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: SECOND_PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 0.3 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenNthCalledWith(
      1,
      [expect.objectContaining({
        product: PRODUCT_ID,
        productName: 'Chicken',
        type: 'refund',
        quantity: 1,
        balanceBefore: 10,
        balanceAfter: 11,
        reference: 'POS-00001',
        reason: 'Cold food',
        performedBy: '507f1f77bcf86cd799439012',
        performedByName: 'Test User',
        branch: 'Main',
        businessId: TENANT_ID,
      })],
      { session }
    );
    expect(StockMovement.create).toHaveBeenNthCalledWith(
      2,
      [expect.objectContaining({
        product: SECOND_PRODUCT_ID,
        productName: 'Cooking Oil',
        type: 'refund',
        quantity: 0.3,
        balanceBefore: 5,
        balanceAfter: 5.3,
      })],
      { session }
    );
  });

  it('restores recipe ingredients when voiding a restaurant sale', async () => {
    const restaurantSale = makeSale({
      source: 'restaurant',
      items: [{ product: null, name: 'Grilled Chicken', quantity: 1, price: 250, subtotal: 250 }],
      ingredientUsage: [
        { product: PRODUCT_ID, productName: 'Chicken', unit: 'kg', quantity: 0.5 },
      ],
      subtotal: 250,
      vatAmount: 0,
      grandTotal: 250,
    });
    Sale.findOne.mockResolvedValue(restaurantSale);
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...restaurantSale, status: 'voided' }));
    Product.findOneAndUpdate.mockResolvedValueOnce({ _id: PRODUCT_ID, stock: 10.5 });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set('x-test-role', 'manager')
      .send({ reason: 'Wrong order' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('voided');
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 0.5 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        product: PRODUCT_ID,
        productName: 'Chicken',
        type: 'refund',
        quantity: 0.5,
        balanceBefore: 10,
        balanceAfter: 10.5,
        reference: 'POS-00001',
        reason: 'Wrong order',
      })],
      { session }
    );
  });

  it('does not restore ingredients again when a restaurant sale is refunded twice', async () => {
    const refundedSale = makeSale({
      source: 'restaurant',
      status: 'refunded',
      items: [{ product: null, name: 'Grilled Chicken', quantity: 1, price: 250, subtotal: 250 }],
      ingredientUsage: [
        { product: PRODUCT_ID, productName: 'Chicken', unit: 'kg', quantity: 0.5 },
      ],
    });
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(refundedSale) });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set('x-test-role', 'manager')
      .send({ refundReason: 'Second attempt' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/current status: refunded/i);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(StockMovement.create).not.toHaveBeenCalled();
  });

  it('builds escaped DB search conditions and clamps limit to 100', async () => {
    const rows = [makeSale({ createdAt: new Date('2026-12-01T10:00:00Z') })];
    const chain = makeFindChain(rows);
    Sale.find.mockReturnValue(chain);
    Sale.countDocuments.mockResolvedValue(1);

    const res = await request(app)
      .get('/api/sales')
      .query({ search: 'POS.12*', limit: 500, status: 'completed' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({
      total: 1,
      page: 1,
      pages: 1,
      hasMore: false,
      nextCursor: null,
    }));
    const filter = Sale.find.mock.calls[0][0];
    expect(filter.businessId).toBe(TENANT_ID);
    expect(filter.branch).toBe('Main');
    expect(filter.status).toBe('completed');
    expect(filter.$or).toHaveLength(3);
    expect(filter.$or[0].receiptNumber.$regex).toBe('POS\\.12\\*');
    expect(chain.limit).toHaveBeenCalledWith(100);
  });

  it('supports cursor pagination with nextCursor and hasMore and rejects invalid cursors', async () => {
    const baseTime = Date.parse('2026-12-01T10:00:00Z');
    const rows = [0, 1, 2].map((i) => makeSale({
      _id: `507f1f77bcf86cd7994390${90 + i}`,
      createdAt: new Date(baseTime - i * 60000),
    }));
    const chain = makeFindChain(rows);
    Sale.find.mockReturnValue(chain);
    Sale.countDocuments.mockResolvedValue(3);

    const cursor = encodeCursor(rows[0]);
    const res = await request(app).get('/api/sales').query({ cursor, limit: 2 });

    expect(res.status).toBe(200);
    expect(res.body.sales).toHaveLength(2);
    expect(res.body.hasMore).toBe(true);
    expect(typeof res.body.nextCursor).toBe('string');
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(chain.limit).toHaveBeenCalledWith(3);
    expect(Sale.find.mock.calls[0][0].$and).toBeDefined();

    const invalid = await request(app).get('/api/sales').query({ cursor: 'not-a-valid-cursor' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ message: 'Invalid cursor' });
  });

  it('scopes single-sale lookup by tenant and branch and returns 404 when not found', async () => {
    const chain = {
      populate: jest.fn(() => chain),
      then: (resolve) => Promise.resolve(null).then(resolve),
    };
    Sale.findOne.mockReturnValue(chain);

    const res = await request(app).get(`/api/sales/${SALE_ID}`);
    expect(res.status).toBe(404);
    expect(Sale.findOne).toHaveBeenCalledWith(expect.objectContaining({
      _id: SALE_ID,
      businessId: TENANT_ID,
      branch: 'Main',
    }));
  });
});
