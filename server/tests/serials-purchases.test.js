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
jest.mock('../models/SerialUnit', () => ({
  find: jest.fn(),
  insertMany: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({ create: jest.fn().mockResolvedValue([]) }));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const Purchase = require('../models/Purchase');
const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const SerialUnit = require('../models/SerialUnit');
const StockMovement = require('../models/StockMovement');
const purchasesRouter = require('../routes/purchases');

const app = express();
app.use(express.json());
app.use('/api/purchases', purchasesRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const SUPPLIER_ID = '64b64c0f9a4b2c001a7f1101';
const PRODUCT_ID = '64b64c0f9a4b2c001a7f2001';
const PURCHASE_ID = '64b64c0f9a4b2c001a7f9001';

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
    _id: PURCHASE_ID,
    save: jest.fn().mockResolvedValue(undefined),
    populate: jest.fn().mockResolvedValue(undefined),
  };
  Purchase.mockImplementation(() => instance);
  return instance;
}

const payload = (overrides = {}) => ({
  supplier: SUPPLIER_ID,
  purchaseDate: '2026-12-29',
  referenceNumber: 'INV-9',
  items: [{
    productId: PRODUCT_ID,
    productName: 'Galaxy A15',
    quantity: 2,
    unitCost: 15000,
    serials: ['sn-1', 'SN-2'],
  }],
  ...overrides,
});

describe('purchase receiving for serial-tracked products', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    Supplier.findOne.mockResolvedValue({ _id: SUPPLIER_ID, name: 'PhoneHub Ltd', branch: 'Main' });
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID,
        name: 'Galaxy A15',
        sku: 'ELE-00001',
        stock: 3,
        costPrice: 14000,
        trackSerials: true,
        warrantyMonths: 24,
      }),
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 5 });
    StockMovement.create.mockResolvedValue([]);
    SerialUnit.find.mockReturnValue({ session: jest.fn().mockResolvedValue([]) });
    SerialUnit.insertMany.mockResolvedValue([]);
    SerialUnit.updateMany.mockResolvedValue({});
    mockPurchaseInstance();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('registers received serials and links them to the saved purchase', async () => {
    const purchase = mockPurchaseInstance();

    const res = await request(app).post('/api/purchases').send(payload());

    expect(res.status).toBe(201);
    expect(SerialUnit.insertMany).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          serial: 'SN-1',
          product: PRODUCT_ID,
          productName: 'Galaxy A15',
          status: 'in_stock',
          costPrice: 15000,
          warrantyMonths: 24,
          purchaseReference: 'INV-9',
          businessId: BIZ_ID,
          branch: 'Main',
        }),
        expect.objectContaining({ serial: 'SN-2' }),
      ],
      { session, ordered: true }
    );
    expect(SerialUnit.updateMany).toHaveBeenCalledWith(
      { businessId: BIZ_ID, branch: 'Main', serial: { $in: ['SN-1', 'SN-2'] } },
      { $set: { purchase: purchase._id } },
      { session }
    );
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('rejects missing, duplicate and already-registered serials for tracked purchases', async () => {
    const missing = await request(app).post('/api/purchases').send(payload({
      items: [{ productId: PRODUCT_ID, productName: 'Galaxy A15', quantity: 2, unitCost: 15000, serials: ['SN-1'] }],
    }));
    expect(missing.status).toBe(400);
    expect(missing.body.message).toMatch(/Enter 2 serial number\(s\) for "Galaxy A15" \(1 provided\)/);
    expect(SerialUnit.insertMany).not.toHaveBeenCalled();

    const duplicate = await request(app).post('/api/purchases').send(payload({
      items: [{ productId: PRODUCT_ID, productName: 'Galaxy A15', quantity: 2, unitCost: 15000, serials: ['SN-1', 'sn-1'] }],
    }));
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/Duplicate serial numbers/i);

    SerialUnit.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([{ serial: 'SN-1' }]),
    });
    const existing = await request(app).post('/api/purchases').send(payload());
    expect(existing.status).toBe(409);
    expect(existing.body.message).toMatch(/already registered/i);
    expect(SerialUnit.insertMany).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('writes off in-stock serials when a purchase is cancelled', async () => {
    const purchase = {
      _id: PURCHASE_ID,
      status: 'received',
      paidAmount: 0,
      referenceNumber: 'INV-9',
      items: [{
        product: PRODUCT_ID,
        productName: 'Galaxy A15',
        quantity: 2,
        quantityReceived: 2,
        serials: ['SN-1', 'SN-2'],
      }],
      save: jest.fn().mockResolvedValue(undefined),
      populate: jest.fn().mockResolvedValue(undefined),
    };
    Purchase.findOne.mockResolvedValue(purchase);
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: PRODUCT_ID, name: 'Galaxy A15', stock: 5 }),
    });

    const res = await request(app).put(`/api/purchases/${PURCHASE_ID}/cancel`);

    expect(res.status).toBe(200);
    expect(SerialUnit.updateMany).toHaveBeenCalledWith(
      {
        businessId: BIZ_ID,
        branch: 'Main',
        product: PRODUCT_ID,
        serial: { $in: ['SN-1', 'SN-2'] },
        status: 'in_stock',
      },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'written_off', lastAdjustReason: 'Purchase cancelled' }),
        $push: expect.objectContaining({
          history: expect.objectContaining({ status: 'written_off', reference: 'INV-9' }),
        }),
      }),
      { session }
    );
    expect(purchase.save).toHaveBeenCalledWith({ session });
  });
});
