jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: 'u-admin',
      role: 'admin',
      name: 'Admin',
      branch: 'Main',
      businessId: '64b64c0f9a4b2c001a7f1001',
    };
    return next();
  },
  adminOnly: (req, res, next) => next(),
}));

jest.mock('../models/Purchase', () => {
  const ctor = jest.fn();
  ctor.findOne = jest.fn();
  ctor.find = jest.fn();
  ctor.aggregate = jest.fn();
  return ctor;
});
jest.mock('../models/Supplier', () => ({ findOne: jest.fn() }));
jest.mock('../models/Product', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/PharmacyBatch', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({
  create: jest.fn().mockResolvedValue([]),
}));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const Purchase = require('../models/Purchase');
const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const PharmacyBatch = require('../models/PharmacyBatch');
const StockMovement = require('../models/StockMovement');
const purchasesRouter = require('../routes/purchases');

const app = express();
app.use(express.json());
app.use('/api/purchases', purchasesRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const SUPPLIER_ID = '64b64c0f9a4b2c001a7f1101';
const PRODUCT_ID = '64b64c0f9a4b2c001a7f2001';
const BATCH_ID = '64b64c0f9a4b2c001a7f3001';

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
}

function mockPurchaseInstance() {
  const instance = {
    _id: '64b64c0f9a4b2c001a7f9001',
    save: jest.fn().mockResolvedValue(undefined),
    populate: jest.fn().mockResolvedValue(undefined),
  };
  Purchase.mockImplementation(() => instance);
  return instance;
}

function createPayload(overrides = {}) {
  return {
    supplier: SUPPLIER_ID,
    purchaseDate: '2026-12-29',
    items: [
      {
        productId: PRODUCT_ID,
        productName: 'Cetirizine 10mg',
        quantity: 10,
        unitCost: 25,
        batchNumber: ' CET-001 ',
        expiryDate: '2027-06-30',
      },
    ],
    ...overrides,
  };
}

describe('purchase receiving creates and updates pharmacy batches', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    Supplier.findOne.mockResolvedValue({ _id: SUPPLIER_ID, name: 'MedSupply Ltd', branch: 'Main' });
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID,
        name: 'Cetirizine 10mg',
        stock: 5,
        costPrice: 20,
      }),
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 15 });
    StockMovement.create.mockResolvedValue([]);
    PharmacyBatch.create.mockResolvedValue([]);
    PharmacyBatch.findOneAndUpdate.mockResolvedValue({});
    mockPurchaseInstance();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates a new pharmacy batch when receiving a purchase with batch and expiry', async () => {
    PharmacyBatch.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });
    const purchase = mockPurchaseInstance();

    const res = await request(app)
      .post('/api/purchases')
      .send(createPayload());

    expect(res.status).toBe(201);
    expect(purchase.save).toHaveBeenCalledWith({ session });
    expect(session.commitTransaction).toHaveBeenCalled();
    expect(PharmacyBatch.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        businessId: BIZ_ID,
        branch: 'Main',
        product: PRODUCT_ID,
        productName: 'Cetirizine 10mg',
        batchNumber: 'CET-001',
        quantity: 10,
        initialQuantity: 10,
        expiryDate: new Date('2027-06-30T00:00:00.000Z'),
        costPrice: 25,
        supplier: SUPPLIER_ID,
        receivedBy: 'u-admin',
        receivedByName: 'Admin',
      })],
      { session }
    );
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      expect.objectContaining({ $inc: { stock: 10 } }),
      { session }
    );
  });

  it('merges quantity and weighted cost into an existing lot on purchase receive', async () => {
    PharmacyBatch.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: BATCH_ID, quantity: 10, costPrice: 20 }),
    });
    mockPurchaseInstance();

    const res = await request(app)
      .post('/api/purchases')
      .send(createPayload({
        items: [{
          productId: PRODUCT_ID,
          productName: 'Cetirizine 10mg',
          quantity: 5,
          unitCost: 30,
          batchNumber: 'CET-001',
          expiryDate: '2027-06-30',
        }],
      }));

    expect(res.status).toBe(201);
    expect(PharmacyBatch.findOne).toHaveBeenCalledWith({
      product: PRODUCT_ID,
      batchNumber: 'CET-001',
      expiryDate: new Date('2027-06-30T00:00:00.000Z'),
      businessId: BIZ_ID,
      branch: 'Main',
    });
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: BATCH_ID, businessId: BIZ_ID, branch: 'Main' },
      {
        $inc: { quantity: 5, initialQuantity: 5 },
        $set: expect.objectContaining({ costPrice: 23.33, lastAdjustReason: 'Purchase received' }),
      },
      { session }
    );
    expect(PharmacyBatch.create).not.toHaveBeenCalled();
  });

  it('does not create a batch when the item lacks batch number or expiry', async () => {
    mockPurchaseInstance();

    const res = await request(app)
      .post('/api/purchases')
      .send(createPayload({
        items: [{
          productId: PRODUCT_ID,
          productName: 'Cetirizine 10mg',
          quantity: 4,
          unitCost: 25,
        }],
      }));

    expect(res.status).toBe(201);
    expect(PharmacyBatch.findOne).not.toHaveBeenCalled();
    expect(PharmacyBatch.create).not.toHaveBeenCalled();
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).toHaveBeenCalled();
  });

  it('reverses matching batch quantity when a received purchase is cancelled', async () => {
    const purchase = {
      _id: '64b64c0f9a4b2c001a7f9001',
      status: 'received',
      paidAmount: 0,
      referenceNumber: 'PO-1',
      items: [{
        product: PRODUCT_ID,
        productName: 'Cetirizine 10mg',
        quantity: 10,
        quantityReceived: 10,
        batchNumber: 'CET-001',
        expiryDate: '2027-06-30',
      }],
      save: jest.fn().mockResolvedValue(undefined),
      populate: jest.fn().mockResolvedValue(undefined),
    };
    Purchase.findOne.mockResolvedValue(purchase);
    PharmacyBatch.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: BATCH_ID, quantity: 4 }),
    });

    const res = await request(app).put('/api/purchases/64b64c0f9a4b2c001a7f9001/cancel');

    expect(res.status).toBe(200);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: BATCH_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { quantity: -4 } },
      { session }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: -10 } },
      { session }
    );
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('skips batch reversal on cancel when the lot is already depleted', async () => {
    const purchase = {
      _id: '64b64c0f9a4b2c001a7f9001',
      status: 'received',
      paidAmount: 0,
      referenceNumber: 'PO-1',
      items: [{
        product: PRODUCT_ID,
        productName: 'Cetirizine 10mg',
        quantity: 10,
        quantityReceived: 10,
        batchNumber: 'CET-001',
        expiryDate: '2027-06-30',
      }],
      save: jest.fn().mockResolvedValue(undefined),
      populate: jest.fn().mockResolvedValue(undefined),
    };
    Purchase.findOne.mockResolvedValue(purchase);
    PharmacyBatch.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: BATCH_ID, quantity: 0 }),
    });

    const res = await request(app).put('/api/purchases/64b64c0f9a4b2c001a7f9001/cancel');

    expect(res.status).toBe(200);
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).toHaveBeenCalled();
  });
});
