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

jest.mock('../services/cache', () => ({
  bumpCacheNamespace: jest.fn().mockResolvedValue(undefined),
  cacheAside: (ns, scope, key, ttl, loader) => loader(),
}));

jest.mock('../models/Product', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
  countDocuments: jest.fn(),
  deleteMany: jest.fn(),
}));
jest.mock('../models/ProductVariant', () => ({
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
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const Payment = require('../models/Payment');
const Sale = require('../models/Sale');
const { bumpCacheNamespace } = require('../services/cache');
const { normalizeBulkUnits, resolveSellingUnit, toBaseQuantity } = require('../utils/bulkUnits');
const productsRouter = require('../routes/products');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/products', productsRouter);
app.use('/api/sales', salesRouter);

const TENANT_ID = '507f1f77bcf86cd7994390aa';
const PRODUCT_ID = '507f1f77bcf86cd799439011';
const SALE_ID = '507f1f77bcf86cd799439099';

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
      businessType: 'hardware',
      enabledModules: ['bulk_units'],
      ...overrides,
    }),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Cement',
    sku: 'CEM-00001',
    unit: 'kg',
    price: 80,
    costPrice: 50,
    stock: 120,
    vatApplicable: true,
    requiresPrescription: false,
    ageRestricted: false,
    trackSerials: false,
    hasVariants: false,
    wholesaleTiers: [],
    bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
    ...overrides,
  };
  Product.findOne.mockImplementation(() => ({
    session: jest.fn().mockResolvedValue(doc),
  }));
  return doc;
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [],
    subtotal: 0,
    vatAmount: 0,
    grandTotal: 0,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

describe('bulk unit helpers', () => {
  it('normalizes units by filtering invalid entries, deduping and sorting by factor', () => {
    expect(normalizeBulkUnits([
      { name: 'Bag', factor: 50, price: 3500 },
      { name: 'kg', factor: 1, price: 80 },
      { name: 'bag', factor: 25, price: 1800 },
      { name: 'Crate', factor: 0, price: 500 },
      { name: 'Pallet', factor: 100, price: -1 },
      null,
    ])).toEqual([
      { name: 'kg', factor: 1, price: 80 },
      { name: 'Bag', factor: 50, price: 3500 },
    ]);
    expect(normalizeBulkUnits(null)).toEqual([]);
  });

  it('resolves base and pack selling units and converts to base quantity', () => {
    const product = {
      unit: 'kg',
      price: 80,
      bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
    };

    expect(resolveSellingUnit(product, '')).toEqual({
      name: 'kg', baseUnit: 'kg', factor: 1, price: 80, isBase: true,
    });
    expect(resolveSellingUnit(product, 'bag')).toEqual({
      name: 'Bag', baseUnit: 'kg', factor: 50, price: 3500, isBase: false,
    });
    expect(resolveSellingUnit(product, 'Crate')).toBeNull();
    expect(toBaseQuantity(2, 50)).toBe(100);
    expect(toBaseQuantity(2.5, 1)).toBe(2.5);
    expect(toBaseQuantity(0.1, 3)).toBe(0.3);
  });
});

describe('product bulk units validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings();
    Product.countDocuments.mockResolvedValue(0);
    Product.create.mockImplementation(async (doc) => ({ _id: PRODUCT_ID, ...doc }));
    StockMovement.create.mockResolvedValue({});
    bumpCacheNamespace.mockResolvedValue(undefined);
  });

  it('persists validated bulk units on product create and update', async () => {
    const res = await request(app)
      .post('/api/products')
      .set(asUser(admin))
      .send({
        name: 'Cement',
        category: 'Building',
        price: 80,
        unit: 'kg',
        bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
      });

    expect(res.status).toBe(201);
    expect(Product.create.mock.calls[0][0]).toEqual(expect.objectContaining({
      unit: 'kg',
      bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
    }));

    Product.findOneAndUpdate.mockResolvedValue({
      _id: PRODUCT_ID,
      bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
    });
    const updated = await request(app)
      .put(`/api/products/${PRODUCT_ID}`)
      .set(asUser(admin))
      .send({ bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }] });
    expect(updated.status).toBe(200);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $set: { bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }] } },
      { new: true, runValidators: true }
    );
  });

  it('rejects duplicate unit names and non-positive factors', async () => {
    const duplicate = await request(app)
      .post('/api/products')
      .set(asUser(admin))
      .send({
        name: 'Cement',
        category: 'Building',
        price: 80,
        bulkUnits: [
          { name: 'Bag', factor: 50, price: 3500 },
          { name: 'bag', factor: 25, price: 1800 },
        ],
      });
    expect(duplicate.status).toBe(422);
    expect(duplicate.body.message).toMatch(/Duplicate unit names/);

    const zeroFactor = await request(app)
      .post('/api/products')
      .set(asUser(admin))
      .send({
        name: 'Cement',
        category: 'Building',
        price: 80,
        bulkUnits: [{ name: 'Bag', factor: 0, price: 3500 }],
      });
    expect(zeroFactor.status).toBe(422);
  });
});

describe('bulk unit checkout and stock movement', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    Sale.findOne.mockResolvedValue(null);
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sells whole packs at pack price and deducts base-unit stock', async () => {
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 20 });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, unitName: 'Bag' }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(3500);
    expect(created.items[0].quantity).toBe(2);
    expect(created.items[0].subtotal).toBe(7000);
    expect(created.items[0].costPrice).toBe(2500);
    expect(created.items[0].bulkUnit).toEqual({
      name: 'Bag',
      baseUnit: 'kg',
      factor: 50,
      baseQuantity: 100,
    });
    expect(created.subtotal).toBe(7000);
    expect(created.grandTotal).toBe(7000);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main', stock: { $gte: 100 } },
      { $inc: { stock: -100 } },
      { session, new: true }
    );
    expect(StockMovement.insertMany).toHaveBeenCalledWith(
      [expect.objectContaining({
        type: 'sale',
        quantity: -100,
        balanceBefore: 120,
        balanceAfter: 20,
      })],
      { session }
    );
  });

  it('sells fractional quantities of the base unit', async () => {
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 117.5 });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2.5 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(80);
    expect(created.items[0].quantity).toBe(2.5);
    expect(created.items[0].subtotal).toBe(200);
    expect(created.items[0].bulkUnit).toEqual({
      name: 'kg',
      baseUnit: 'kg',
      factor: 1,
      baseQuantity: 2.5,
    });
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main', stock: { $gte: 2.5 } },
      { $inc: { stock: -2.5 } },
      { session, new: true }
    );
    expect(StockMovement.insertMany).toHaveBeenCalledWith(
      [expect.objectContaining({ quantity: -2.5, balanceAfter: 117.5 })],
      { session }
    );
  });

  it('enforces stock in base units for pack sales', async () => {
    mockProduct({ stock: 40 });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, unitName: 'Bag' }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Insufficient stock for "Cement". Available: 40');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects unknown units and fractional pack quantities', async () => {
    const unknown = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, unitName: 'Crate' }],
        paymentMethod: 'cash',
      });
    expect(unknown.status).toBe(400);
    expect(unknown.body.message).toBe('Unknown unit "Crate" for "Cement".');

    const fractional = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1.5, unitName: 'Bag' }],
        paymentMethod: 'cash',
      });
    expect(fractional.status).toBe(400);
    expect(fractional.body.message).toBe('Quantity for "Cement (Bag)" must be a whole number of at least 1.');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects fractional quantities and unit selections when bulk units are disabled or not configured', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    const disabled = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, unitName: 'Bag' }],
        paymentMethod: 'cash',
      });
    expect(disabled.status).toBe(400);
    expect(disabled.body.message).toBe('Product "Cement" does not have bulk units.');

    const fractionalDisabled = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1.5 }],
        paymentMethod: 'cash',
      });
    expect(fractionalDisabled.status).toBe(400);
    expect(fractionalDisabled.body.message).toBe('Quantity must be an integer of at least 1');

    mockSettings();
    mockProduct({ bulkUnits: [] });
    const notConfigured = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2.5 }],
        paymentMethod: 'cash',
      });
    expect(notConfigured.status).toBe(400);
    expect(notConfigured.body.message).toBe('Quantity must be an integer of at least 1');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('restores base quantity when a bulk sale is refunded', async () => {
    const saleDoc = makeSale({
      grandTotal: 7000,
      items: [{
        product: PRODUCT_ID,
        name: 'Cement',
        quantity: 2,
        price: 3500,
        subtotal: 7000,
        bulkUnit: { name: 'Bag', baseUnit: 'kg', factor: 50, baseQuantity: 100 },
      }],
    });
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(saleDoc) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...saleDoc, status: 'refunded' }));
    Product.findOneAndUpdate.mockResolvedValue({ stock: 120 });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set(asUser(admin))
      .send({ refundReason: 'Damaged bags' });

    expect(res.status).toBe(200);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 100 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        type: 'refund',
        quantity: 100,
        balanceBefore: 20,
        balanceAfter: 120,
      })],
      { session }
    );
  });

  it('restores fractional base quantity when a bulk sale is voided', async () => {
    const existing = makeSale({
      grandTotal: 200,
      items: [{
        product: PRODUCT_ID,
        name: 'Cement',
        quantity: 2.5,
        price: 80,
        subtotal: 200,
        bulkUnit: { name: 'kg', baseUnit: 'kg', factor: 1, baseQuantity: 2.5 },
      }],
    });
    Sale.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(existing) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...existing, status: 'voided' }));
    Product.findOneAndUpdate.mockResolvedValue({ stock: 120 });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set(asUser(admin))
      .send({ reason: 'Wrong entry' });

    expect(res.status).toBe(200);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 2.5 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        type: 'refund',
        quantity: 2.5,
        balanceBefore: 117.5,
        balanceAfter: 120,
      })],
      { session }
    );
  });
});
