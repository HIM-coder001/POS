jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = { _id: '507f1f77bcf86cd799439012', role: 'cashier', name: 'Test Cashier', branch: 'Main', businessId: null };
    next();
  },
  adminOnly: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../models/Product', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/Customer', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({
  insertMany: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/Payment', () => ({
  create: jest.fn().mockResolvedValue([]),
}));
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
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Product = require('../models/Product');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const MpesaCallback = require('../models/MpesaCallback');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/sales', salesRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const SALE_ID = '507f1f77bcf86cd799439099';

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn(),
  };
}

function mockSettings(overrides = {}) {
  const settings = {
    vatEnabled: true,
    vatRate: 16,
    preventOverselling: true,
    allowDiscounts: true,
    requireCustomerOnSale: false,
    gatewayCash: true,
    gatewayCard: true,
    gatewayMpesa: true,
    gatewaySplit: true,
    ...overrides,
  };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(settings),
  });
}

function mockProduct(overrides = {}) {
  const product = {
    _id: PRODUCT_ID,
    name: 'Sugar 1kg',
    sku: 'SUG-1',
    price: 100,
    costPrice: 60,
    stock: 10,
    vatApplicable: true,
    ...overrides,
  };
  Product.findOne.mockReturnValue({
    session: jest.fn().mockResolvedValue(product),
  });
  Product.findOneAndUpdate.mockResolvedValue({ ...product, stock: product.stock - 1 });
  return product;
}

function mockSaleCreate() {
  const sale = {
    _id: SALE_ID,
    receiptNumber: 'POS-00001',
    grandTotal: 116,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  Sale.create.mockResolvedValue([sale]);
  return sale;
}

describe('POST /api/sales', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    mockSaleCreate();
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates a cash sale with VAT, cost snapshot and stock movement', async () => {
    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    expect(session.commitTransaction).toHaveBeenCalled();

    const [salesArg] = Sale.create.mock.calls[0];
    const created = salesArg[0];
    expect(created.subtotal).toBe(200);
    expect(created.vatAmount).toBe(32);
    expect(created.grandTotal).toBe(232);
    expect(created.items[0].costPrice).toBe(60);
    expect(created.businessId).toBeNull();
    expect(StockMovement.insertMany).toHaveBeenCalledTimes(1);
  });

  it('rejects cashier discounts without a manager override token', async () => {
    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
        discount: 10,
      });

    expect(res.status).toBe(403);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('accepts a cashier discount with a valid manager override token', async () => {
    const overrideToken = jwt.sign(
      { purpose: 'manager-override', managerId: '507f1f77bcf86cd799439013', businessId: null, branch: 'Main' },
      'test-secret',
      { expiresIn: '5m' }
    );

    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
        discount: 10,
        overrideToken,
      });

    expect(res.status).toBe(201);
    const [salesArg] = Sale.create.mock.calls[0];
    expect(salesArg[0].discount).toBe(10);
    expect(salesArg[0].grandTotal).toBe(106);
  });

  it('rejects sales when the payment method gateway is disabled', async () => {
    mockSettings({ gatewayCard: false });
    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'card',
      });

    expect(res.status).toBe(400);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects sales without a customer when requireCustomerOnSale is enabled', async () => {
    mockSettings({ requireCustomerOnSale: true });
    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(400);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('completes an M-Pesa sale only with a verified successful payment', async () => {
    const entry = { _id: 'cb1', amount: 117, mpesaRef: 'SFE123ABC', status: 'success' };
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(entry),
    });
    MpesaCallback.findOneAndUpdate.mockResolvedValue({ ...entry, saleId: SALE_ID });
    mockProduct({ price: 100.4, costPrice: 50 });

    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'mpesa',
        mpesaCheckoutRequestId: 'ws_CO_123',
      });

    expect(res.status).toBe(201);
    // 100.4 * 1.16 = 116.464 -> rounded 116.46, STK ceiling 117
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
    const [salesArg] = Sale.create.mock.calls[0];
    expect(salesArg[0].mpesaRef).toBe('SFE123ABC');
    expect(salesArg[0].grandTotal).toBe(116.46);
  });

  it('rejects an M-Pesa sale with no verified payment', async () => {
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(null),
    });

    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'mpesa',
        mpesaCheckoutRequestId: 'ws_CO_missing',
      });

    expect(res.status).toBe(400);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects an M-Pesa sale when the payment amount does not match the total', async () => {
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: 'cb2', amount: 50, status: 'success' }),
    });

    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'mpesa',
        mpesaCheckoutRequestId: 'ws_CO_wrong_amount',
      });

    expect(res.status).toBe(400);
    expect(MpesaCallback.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects an M-Pesa sale when the payment was already consumed', async () => {
    const entry = { _id: 'cb3', amount: 116, mpesaRef: 'SFE1', status: 'success' };
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(entry),
    });
    MpesaCallback.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'mpesa',
        mpesaCheckoutRequestId: 'ws_CO_reused',
      });

    expect(res.status).toBe(409);
    expect(Sale.create).not.toHaveBeenCalled();
  });
});
