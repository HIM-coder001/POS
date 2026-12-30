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
const ProductVariant = require('../models/ProductVariant');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const Payment = require('../models/Payment');
const Sale = require('../models/Sale');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/sales', salesRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const VARIANT_ID = '507f1f77bcf86cd799439021';
const SALE_ID = '507f1f77bcf86cd799439099';
const TENANT_ID = '507f1f77bcf86cd7994390aa';

const cashier = { _id: 'u-cash', role: 'cashier', name: 'Cashier', branch: 'Main', businessId: TENANT_ID };
const admin = { _id: 'u-admin', role: 'admin', name: 'Admin', branch: 'Main', businessId: TENANT_ID };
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
      businessType: 'fashion',
      enabledModules: ['variants'],
      ...overrides,
    }),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Ankara Dress',
    sku: 'DRESS-00001',
    price: 2000,
    costPrice: 1000,
    stock: 10,
    vatApplicable: true,
    requiresPrescription: false,
    ageRestricted: false,
    trackSerials: false,
    hasVariants: true,
    ...overrides,
  };
  Product.findOne.mockImplementation((filter) => {
    if (filter && filter._id && String(filter._id) === PRODUCT_ID) {
      return { session: jest.fn().mockResolvedValue(doc) };
    }
    return { session: jest.fn().mockResolvedValue(null) };
  });
  Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: doc.stock - 2 });
  return doc;
}

function makeVariant(overrides = {}) {
  return {
    _id: VARIANT_ID,
    product: PRODUCT_ID,
    label: 'M / Black',
    size: 'M',
    color: 'Black',
    style: '',
    sku: 'DRESS-00001-M-BLACK',
    price: 2500,
    costPrice: 1200,
    stock: 5,
    isActive: true,
    ...overrides,
  };
}

function mockVariant(overrides = {}) {
  const doc = makeVariant(overrides);
  ProductVariant.findOne.mockImplementation((filter) => {
    if (filter && filter._id && String(filter._id) === VARIANT_ID) {
      return { session: jest.fn().mockResolvedValue(doc) };
    }
    return { session: jest.fn().mockResolvedValue(null) };
  });
  ProductVariant.findOneAndUpdate.mockResolvedValue({ ...doc, stock: doc.stock - 2 });
  return doc;
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [{ product: PRODUCT_ID, name: 'Ankara Dress', quantity: 2, price: 2500, subtotal: 5000 }],
    subtotal: 5000,
    vatAmount: 0,
    grandTotal: 5000,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

describe('variant checkout validation and stock claims', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    mockVariant();
    StockMovement.insertMany.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('requires a variant for products that have variants', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 1 }], paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Select a variant for "Ankara Dress".');
    expect(ProductVariant.findOne).not.toHaveBeenCalled();
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects unknown variants and non-variant products sent with a variant', async () => {
    const missing = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, variantId: '507f1f77bcf86cd799439022' }],
        paymentMethod: 'cash',
      });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe('Variant not found for "Ankara Dress".');

    mockProduct({ hasVariants: false });
    const plain = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, variantId: VARIANT_ID }],
        paymentMethod: 'cash',
      });
    expect(plain.status).toBe(400);
    expect(plain.body.message).toBe('Product "Ankara Dress" does not have variants.');
  });

  it('rejects insufficient variant stock before touching stock', async () => {
    mockVariant({ stock: 1 });
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, variantId: VARIANT_ID }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Insufficient stock for "Ankara Dress (M / Black)". Available: 1');
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ProductVariant.findOneAndUpdate).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('prices from the variant, decrements both stocks and snapshots the variant on the sale', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 2, variantId: VARIANT_ID }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    expect(ProductVariant.findOne).toHaveBeenCalledWith({
      _id: VARIANT_ID,
      product: PRODUCT_ID,
      businessId: TENANT_ID,
      branch: 'Main',
      isActive: true,
    });
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main', stock: { $gte: 2 } },
      { $inc: { stock: -2 } },
      { session, new: true }
    );
    expect(ProductVariant.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: VARIANT_ID,
        product: PRODUCT_ID,
        businessId: TENANT_ID,
        branch: 'Main',
        isActive: true,
        stock: { $gte: 2 },
      },
      { $inc: { stock: -2 } },
      { session, new: true }
    );

    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0]).toEqual(expect.objectContaining({
      product: PRODUCT_ID,
      name: 'Ankara Dress',
      sku: 'DRESS-00001-M-BLACK',
      price: 2500,
      costPrice: 1200,
      quantity: 2,
      subtotal: 5000,
    }));
    expect(created.items[0].variant).toEqual(expect.objectContaining({
      label: 'M / Black',
      size: 'M',
      color: 'Black',
      sku: 'DRESS-00001-M-BLACK',
    }));
    expect(String(created.items[0].variant.variantId)).toBe(VARIANT_ID);
    expect(created.subtotal).toBe(5000);
    expect(created.grandTotal).toBe(5000);
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('returns 409 when variant stock changes concurrently', async () => {
    ProductVariant.findOneAndUpdate.mockResolvedValueOnce(null);
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1, variantId: VARIANT_ID }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Variant stock changed/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('ignores variants when the variants module is disabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    mockProduct({ hasVariants: true, costPrice: 900 });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({ items: [{ productId: PRODUCT_ID, quantity: 1 }], paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(ProductVariant.findOne).not.toHaveBeenCalled();
    expect(ProductVariant.findOneAndUpdate).not.toHaveBeenCalled();
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(2000);
    expect(created.items[0].variant).toBeUndefined();
  });

  it('includes variantId in the idempotency fingerprint', async () => {
    Sale.findOne.mockResolvedValueOnce(null);
    const payload = {
      items: [{ productId: PRODUCT_ID, quantity: 1, variantId: VARIANT_ID }],
      paymentMethod: 'cash',
    };

    const first = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'variant-key-1')
      .send(payload);
    expect(first.status).toBe(201);

    const createdDoc = Sale.create.mock.calls[0][0][0];
    Sale.findOne.mockResolvedValue(makeSale({
      ...createdDoc,
      idempotencyKey: 'variant-key-1',
      idempotencyHash: createdDoc.idempotencyHash,
    }));

    const replay = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'variant-key-1')
      .send(payload);
    expect(replay.status).toBe(200);
    expect(replay.headers['x-idempotent-replay']).toBe('true');

    const mismatch = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .set('Idempotency-Key', 'variant-key-1')
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'cash',
      });
    expect(mismatch.status).toBe(409);
  });
});

describe('variant stock restoration on refunds and voids', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings({ allowRefunds: true });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 12 });
    ProductVariant.findOneAndUpdate.mockResolvedValue({});
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    const sale = makeSale({
      items: [{
        product: PRODUCT_ID,
        name: 'Ankara Dress',
        quantity: 2,
        price: 2500,
        subtotal: 5000,
        variant: { variantId: VARIANT_ID, label: 'M / Black', size: 'M', color: 'Black', sku: 'DRESS-00001-M-BLACK' },
      }],
    });
    const Customer = require('../models/Customer');
    Customer.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(sale) });
    Sale.findOneAndUpdate.mockResolvedValue({ ...sale, status: 'refunded' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns variant units to stock when a sale is refunded', async () => {
    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set(asUser(admin))
      .send({ reason: 'Wrong size' });

    expect(res.status).toBe(200);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 2 } },
      { session, new: true }
    );
    expect(ProductVariant.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VARIANT_ID, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 2 } },
      { session }
    );
  });

  it('returns variant units to stock when a sale is voided', async () => {
    const voidSale = makeSale({
      status: 'completed',
      paymentMethod: 'cash',
      items: [{
        product: PRODUCT_ID,
        name: 'Ankara Dress',
        quantity: 2,
        variant: { variantId: VARIANT_ID, label: 'M / Black' },
      }],
    });
    voidSale.populate = jest.fn().mockResolvedValue(voidSale);
    Sale.findOne.mockResolvedValue(voidSale);
    Sale.findOneAndUpdate.mockResolvedValue({ ...voidSale, status: 'voided' });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set(asUser(admin))
      .send({ reason: 'Customer changed mind' });

    expect(res.status).toBe(200);
    expect(ProductVariant.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VARIANT_ID, product: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      { $inc: { stock: 2 } },
      { session }
    );
  });
});
