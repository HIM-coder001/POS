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
const PharmacyBatch = require('../models/PharmacyBatch');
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
const BATCH_EXPIRED = '507f1f77bcf86cd799439021';
const BATCH_SOON = '507f1f77bcf86cd799439022';
const BATCH_FAR = '507f1f77bcf86cd799439023';

const admin = { _id: 'u-admin', role: 'admin', name: 'Admin', branch: 'Main', businessId: TENANT_ID };
const pharmacist = { _id: 'u-pharm', role: 'pharmacist', name: 'Pharmacist', branch: 'Main', businessId: TENANT_ID };
const cashier = { _id: 'u-cash', role: 'cashier', name: 'Cashier', branch: 'Main', businessId: TENANT_ID };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

const isoFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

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
      businessType: 'pharmacy',
      enabledModules: ['pharmacy'],
      ...overrides,
    }),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Cetirizine 10mg',
    sku: 'CET-10',
    price: 100,
    costPrice: 10,
    stock: 20,
    vatApplicable: true,
    requiresPrescription: false,
    ...overrides,
  };
  Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(doc) });
  return doc;
}

function mockBatches(rows = []) {
  const query = {
    sort: jest.fn(() => query),
    session: jest.fn().mockResolvedValue(rows),
  };
  PharmacyBatch.find.mockReturnValue(query);
  return query;
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [{ product: PRODUCT_ID, name: 'Cetirizine 10mg', quantity: 1, price: 100, subtotal: 100 }],
    subtotal: 100,
    vatAmount: 0,
    grandTotal: 100,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

describe('pharmacy checkout: FEFO batch deduction', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 15 });
    StockMovement.insertMany.mockResolvedValue([]);
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    PharmacyBatch.findOneAndUpdate.mockImplementation(async (filter) => ({
      _id: filter._id,
      quantity: 0,
    }));
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const batches = [
    {
      _id: BATCH_EXPIRED,
      product: PRODUCT_ID,
      productName: 'Cetirizine 10mg',
      batchNumber: 'CET-EXP',
      quantity: 10,
      expiryDate: isoFromNow(-3),
      costPrice: 5,
    },
    {
      _id: BATCH_SOON,
      product: PRODUCT_ID,
      productName: 'Cetirizine 10mg',
      batchNumber: 'CET-SOON',
      quantity: 2,
      expiryDate: isoFromNow(10),
      costPrice: 20,
    },
    {
      _id: BATCH_FAR,
      product: PRODUCT_ID,
      productName: 'Cetirizine 10mg',
      batchNumber: 'CET-FAR',
      quantity: 10,
      expiryDate: isoFromNow(60),
      costPrice: 30,
    },
  ];

  it('deducts earliest-expiring unexpired batches first and weights item cost', async () => {
    const query = mockBatches(batches);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 5 }], paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(PharmacyBatch.find).toHaveBeenCalledWith({
      product: PRODUCT_ID,
      businessId: TENANT_ID,
      branch: 'Main',
      quantity: { $gt: 0 },
    });
    expect(query.sort).toHaveBeenCalledWith({ expiryDate: 1, createdAt: 1 });

    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: BATCH_SOON, businessId: TENANT_ID, branch: 'Main', quantity: { $gte: 2 } },
      { $inc: { quantity: -2 } },
      { session, new: true }
    );
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: BATCH_FAR, businessId: TENANT_ID, branch: 'Main', quantity: { $gte: 3 } },
      { $inc: { quantity: -3 } },
      { session, new: true }
    );

    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].costPrice).toBe(26);
    expect(created.items[0].quantity).toBe(5);
    expect(created.items[0].subtotal).toBe(500);
    expect(created.batchUsage).toEqual([
      expect.objectContaining({
        product: PRODUCT_ID,
        productName: 'Cetirizine 10mg',
        batch: BATCH_SOON,
        batchNumber: 'CET-SOON',
        quantity: 2,
        costPrice: 20,
      }),
      expect.objectContaining({
        batch: BATCH_FAR,
        batchNumber: 'CET-FAR',
        quantity: 3,
        costPrice: 30,
      }),
    ]);

    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main', stock: { $gte: 5 } },
      { $inc: { stock: -5 } },
      { session, new: true }
    );
    expect(StockMovement.insertMany).toHaveBeenCalledWith(
      [expect.objectContaining({ product: PRODUCT_ID, type: 'sale', quantity: -5 })],
      { session }
    );
    expect(session.commitTransaction).toHaveBeenCalled();
    expect(session.abortTransaction).not.toHaveBeenCalled();
  });

  it('ignores expired batches and rejects when unexpired stock is insufficient', async () => {
    mockBatches([
      batches[0],
      { ...batches[1], quantity: 1 },
    ]);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 2 }], paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Insufficient unexpired stock/i);
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
  });

  it('returns 409 for a batch stock race without writing the sale', async () => {
    mockProduct({ stock: 20 });
    mockBatches([batches[1], batches[2]]);
    PharmacyBatch.findOneAndUpdate.mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 3 }], paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Batch stock changed/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('skips batch allocation entirely when pharmacy is not enabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    mockProduct({ costPrice: 12 });
    mockBatches(batches);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 1 }], paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(PharmacyBatch.find).not.toHaveBeenCalled();
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.batchUsage).toEqual([]);
    expect(created.items[0].costPrice).toBe(12);
  });
});

describe('pharmacy checkout: prescription rules and idempotency', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct({ requiresPrescription: true });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 4 });
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    PharmacyBatch.findOneAndUpdate.mockResolvedValue({});
    mockBatches([]);
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const prescription = {
    patientName: 'Jane Doe',
    prescriberName: 'Dr. Otieno',
    prescriptionNumber: 'RX-001',
    notes: 'Take after meals',
  };

  it('blocks cashiers from dispensing prescription medicines', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
        prescription,
      });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/Pharmacy dispensing permission/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('requires prescription details for prescription-only products', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 1 }], paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Prescription details are required/i);
    expect(res.body.message).toMatch(/Cetirizine 10mg/);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects partial prescription details with 422 before opening a transaction', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
        prescription: { patientName: 'Jane Doe' },
      });

    expect(res.status).toBe(422);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Product.findOne).not.toHaveBeenCalled();
  });

  it('lets a pharmacist dispense and stores the trimmed prescription on the sale', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
        prescription: {
          patientName: '  Jane Doe  ',
          prescriberName: ' Dr. Otieno ',
          prescriptionNumber: ' RX-001 ',
          notes: ' Take after meals ',
        },
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.prescription).toEqual({
      patientName: 'Jane Doe',
      prescriberName: 'Dr. Otieno',
      prescriptionNumber: 'RX-001',
      notes: 'Take after meals',
    });
    expect(created.batchUsage).toEqual([]);
    expect(res.body.prescription.prescriptionNumber).toBe('RX-001');
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('includes prescription details in the idempotency fingerprint', async () => {
    mockProduct({ requiresPrescription: false });
    Sale.findOne.mockResolvedValueOnce(null);
    const payload = {
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
      prescription,
    };

    const first = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .set('Idempotency-Key', 'rx-key-1')
      .send(payload);
    expect(first.status).toBe(201);
    expect(Sale.create).toHaveBeenCalledTimes(1);

    const stored = makeSale({
      ...Sale.create.mock.calls[0][0][0],
      idempotencyKey: 'rx-key-1',
      idempotencyHash: Sale.create.mock.calls[0][0][0].idempotencyHash,
    });
    Sale.findOne.mockResolvedValue(stored);

    const replay = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .set('Idempotency-Key', 'rx-key-1')
      .send(payload);
    expect(replay.status).toBe(200);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(Sale.create).toHaveBeenCalledTimes(1);

    const mismatch = await request(app)
      .post('/api/sales')
      .set(asUser(pharmacist))
      .set('Idempotency-Key', 'rx-key-1')
      .send({
        ...payload,
        prescription: { ...prescription, prescriptionNumber: 'RX-999' },
      });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.message).toMatch(/Idempotency key/i);
    expect(Sale.create).toHaveBeenCalledTimes(1);
  });
});

describe('pharmacy sale refunds and voids', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings({ allowRefunds: true });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 20 });
    StockMovement.create.mockResolvedValue([]);
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    PharmacyBatch.findOneAndUpdate.mockResolvedValue({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const batchUsage = [
    {
      product: PRODUCT_ID,
      productName: 'Cetirizine 10mg',
      batch: BATCH_SOON,
      batchNumber: 'CET-SOON',
      quantity: 2,
      costPrice: 20,
    },
    {
      product: PRODUCT_ID,
      productName: 'Cetirizine 10mg',
      batch: BATCH_FAR,
      batchNumber: 'CET-FAR',
      quantity: 3,
      costPrice: 30,
    },
  ];

  const pharmacySale = () => makeSale({
    items: [{ product: PRODUCT_ID, name: 'Cetirizine 10mg', quantity: 5, price: 100, subtotal: 500 }],
    batchUsage,
    subtotal: 500,
    vatAmount: 0,
    grandTotal: 500,
  });

  it('restores batch allocations and aggregate stock once on refund', async () => {
    const sale = pharmacySale();
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(sale) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...sale, status: 'refunded' }));
    Customer.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set(asUser(admin))
      .send({ refundReason: 'Patient returned' });

    expect(res.status).toBe(200);
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 5 } },
      { session, new: true }
    );
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: BATCH_SOON, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { quantity: 2 } },
      { session }
    );
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: BATCH_FAR, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { quantity: 3 } },
      { session }
    );
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'refund', amount: 500 })],
      { session }
    );
  });

  it('restores batch allocations and aggregate stock once on void', async () => {
    Sale.findOne.mockResolvedValue(pharmacySale());
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...pharmacySale(), status: 'voided' }));

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set(asUser(admin))
      .send({ reason: 'Dispensing error' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('voided');
    expect(Product.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 5 } },
      { session, new: true }
    );
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: BATCH_SOON, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { quantity: 2 } },
      { session }
    );
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: BATCH_FAR, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { quantity: 3 } },
      { session }
    );
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'void', amount: 500 })],
      { session }
    );
  });
});
