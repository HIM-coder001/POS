jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: 'u-admin', role: 'admin', businessId: '64b64c0f9a4b2c001a7f1001', branch: 'Main', name: 'Admin',
    };
    return next();
  },
}));

jest.mock('../models/BusinessSetting', () => ({ findOne: jest.fn() }));
jest.mock('../models/Product', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/ProductVariant', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({ create: jest.fn() }));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const BusinessSetting = require('../models/BusinessSetting');
const Product = require('../models/Product');
const ProductVariant = require('../models/ProductVariant');
const StockMovement = require('../models/StockMovement');
const variantsRouter = require('../routes/variants');

const app = express();
app.use(express.json());
app.use('/api/variants', variantsRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const PRODUCT_ID = '64b64c0f9a4b2c001a7f2001';
const VARIANT_ID = '64b64c0f9a4b2c001a7f3001';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const clerk = { _id: 'u-clerk', role: 'inventory_clerk', businessId: BIZ_ID, branch: 'Main', name: 'Clerk' };
const cashier = { _id: 'u-cash', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function enableVariants(enabled = true) {
  const settings = enabled
    ? { businessType: 'fashion', enabledModules: ['variants'] }
    : { businessType: 'general_retail', enabledModules: [] };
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
    endSession: jest.fn().mockResolvedValue(undefined),
  };
}

const leanValue = (value) => ({ lean: jest.fn().mockResolvedValue(value) });

function makeProduct(overrides = {}) {
  const product = {
    _id: PRODUCT_ID,
    businessId: BIZ_ID,
    branch: 'Main',
    name: 'Ankara Dress',
    sku: 'DRESS-00001',
    category: 'Dresses',
    price: 2500,
    costPrice: 1200,
    stock: 5,
    hasVariants: false,
    ...overrides,
  };
  product.lean = jest.fn().mockResolvedValue(product);
  return product;
}

function makeVariant(overrides = {}) {
  return {
    _id: VARIANT_ID,
    businessId: BIZ_ID,
    branch: 'Main',
    product: PRODUCT_ID,
    productName: 'Ankara Dress',
    productSku: 'DRESS-00001',
    label: 'M / Black',
    size: 'M',
    color: 'Black',
    style: '',
    sku: 'DRESS-00001-M-BLACK',
    barcode: '',
    price: 2500,
    costPrice: 1200,
    stock: 5,
    reorderLevel: 3,
    isActive: true,
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  enableVariants(true);
  StockMovement.create.mockResolvedValue([]);
  ProductVariant.findOne.mockReturnValue(leanValue(null));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('variants module and permission gates', () => {
  it('blocks endpoints when the variants module is disabled', async () => {
    enableVariants(false);
    const res = await request(app).get('/api/variants').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('allows cashiers to read variants for POS but blocks management writes', async () => {
    ProductVariant.find.mockReturnValue({ sort: jest.fn().mockReturnValue(leanValue([])) });

    const listed = await request(app).get(`/api/variants/product/${PRODUCT_ID}`).set(asUser(cashier));
    expect(listed.status).toBe(200);
    expect(listed.body.variants).toEqual([]);

    const denied = await request(app)
      .post('/api/variants')
      .set(asUser(cashier))
      .send({ productId: PRODUCT_ID, size: 'M' });
    expect(denied.status).toBe(403);
  });
});

describe('variants listing', () => {
  it('lists active variants scoped by tenant, branch and product', async () => {
    const variants = [makeVariant()];
    const sort = jest.fn().mockReturnValue(leanValue(variants));
    ProductVariant.find.mockReturnValue({ sort });

    const res = await request(app)
      .get(`/api/variants?productId=${PRODUCT_ID}`)
      .set(asUser(clerk));

    expect(res.status).toBe(200);
    expect(ProductVariant.find).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      product: PRODUCT_ID,
      isActive: true,
    });
    expect(res.body).toEqual({ variants, total: 1 });
  });
});

describe('variant creation and stock management', () => {
  let session;

  beforeEach(() => {
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  });

  it('creates a variant, sets hasVariants and adds opening stock to the product', async () => {
    const product = makeProduct();
    Product.findOne.mockImplementation((filter) => {
      if (filter && (filter.sku || filter.barcode)) return leanValue(null);
      return Promise.resolve(product);
    });
    ProductVariant.create.mockImplementation(async ([doc]) => [{ _id: VARIANT_ID, ...doc }]);
    Product.findOneAndUpdate.mockResolvedValue({ ...product, stock: 15, hasVariants: true });

    const res = await request(app)
      .post('/api/variants')
      .set(asUser(clerk))
      .send({
        productId: PRODUCT_ID,
        size: 'M',
        color: 'Black',
        sku: 'DRESS-M-BLACK',
        price: 2600,
        stock: 10,
        reorderLevel: 3,
      });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe('Variant created');
    expect(res.body.variant).toEqual(expect.objectContaining({
      label: 'M / Black',
      size: 'M',
      color: 'Black',
      sku: 'DRESS-M-BLACK',
      price: 2600,
      costPrice: 1200,
      stock: 10,
      reorderLevel: 3,
    }));
    expect(ProductVariant.create).toHaveBeenCalledWith([
      expect.objectContaining({
        businessId: BIZ_ID,
        branch: 'Main',
        product: PRODUCT_ID,
        productName: 'Ankara Dress',
        label: 'M / Black',
        sku: 'DRESS-M-BLACK',
        stock: 10,
      }),
    ], { session });
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { hasVariants: true }, $inc: { stock: 10 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith([
      expect.objectContaining({
        product: PRODUCT_ID,
        type: 'adjustment',
        quantity: 10,
        balanceBefore: 5,
        balanceAfter: 15,
        reason: 'Opening variant stock (M / Black)',
      }),
    ], { session });
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('auto-generates a variant SKU from the product SKU and parts', async () => {
    const product = makeProduct();
    Product.findOne.mockImplementation((filter) => {
      if (filter && (filter.sku || filter.barcode)) return leanValue(null);
      return Promise.resolve(product);
    });
    ProductVariant.create.mockImplementation(async ([doc]) => [{ _id: VARIANT_ID, ...doc }]);
    Product.findOneAndUpdate.mockResolvedValue({ ...product, stock: 5, hasVariants: true });

    const res = await request(app)
      .post('/api/variants')
      .set(asUser(admin))
      .send({ productId: PRODUCT_ID, size: 'XL', color: 'Navy Blue' });

    expect(res.status).toBe(201);
    const createdDoc = ProductVariant.create.mock.calls[0][0][0];
    expect(createdDoc.sku).toBe('DRESS-00001-XL-NAVYBLUE');
    expect(createdDoc.price).toBe(2500);
    expect(createdDoc.stock).toBe(0);
    expect(createdDoc.label).toBe('XL / Navy Blue');
  });

  it('rejects variants without any size, colour or style', async () => {
    Product.findOne.mockResolvedValue(makeProduct());
    const res = await request(app)
      .post('/api/variants')
      .set(asUser(admin))
      .send({ productId: PRODUCT_ID, size: '  ', color: '' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/size, colour or style/i);
    expect(ProductVariant.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate variant labels for the same product', async () => {
    Product.findOne.mockResolvedValue(makeProduct());
    ProductVariant.findOne.mockReturnValueOnce(leanValue(makeVariant()));
    const res = await request(app)
      .post('/api/variants')
      .set(asUser(admin))
      .send({ productId: PRODUCT_ID, size: 'M', color: 'Black' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already exists/i);
  });

  it('adjusts variant and product stock together and records a stock movement', async () => {
    const variant = makeVariant({ stock: 5 });
    const product = makeProduct({ stock: 10, hasVariants: true });
    ProductVariant.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(variant) });
    Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(product) });
    ProductVariant.findOneAndUpdate.mockResolvedValue({ ...variant, stock: 3 });
    Product.findOneAndUpdate.mockResolvedValue({ ...product, stock: 8 });

    const res = await request(app)
      .post(`/api/variants/${VARIANT_ID}/adjust`)
      .set(asUser(clerk))
      .send({ adjustment: -2, reason: 'Damaged' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Variant stock adjusted');
    expect(ProductVariant.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VARIANT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: -2 } },
      { session, new: true, runValidators: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: -2 }, $set: { hasVariants: true } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith([
      expect.objectContaining({
        quantity: -2,
        balanceBefore: 10,
        balanceAfter: 8,
        reason: 'Damaged (M / Black)',
      }),
    ], { session });
  });

  it('rejects over-adjusting variant stock below zero', async () => {
    const variant = makeVariant({ stock: 1 });
    const product = makeProduct({ stock: 5, hasVariants: true });
    ProductVariant.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(variant) });
    Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(product) });

    const res = await request(app)
      .post(`/api/variants/${VARIANT_ID}/adjust`)
      .set(asUser(clerk))
      .send({ adjustment: -3 });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Insufficient stock for "Ankara Dress (M / Black)". Available: 1');
    expect(ProductVariant.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('updates variant price and deactivates variants', async () => {
    const variant = makeVariant();
    ProductVariant.findOne.mockResolvedValue(variant);
    ProductVariant.findOneAndUpdate.mockResolvedValueOnce({ ...variant, price: 2800 });

    const updated = await request(app)
      .put(`/api/variants/${VARIANT_ID}`)
      .set(asUser(clerk))
      .send({ price: 2800 });
    expect(updated.status).toBe(200);
    expect(updated.body.variant.price).toBe(2800);
    expect(ProductVariant.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VARIANT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { price: 2800 } },
      { new: true, runValidators: true }
    );

    ProductVariant.findOneAndUpdate.mockResolvedValueOnce({ ...variant, isActive: false });
    const removed = await request(app).delete(`/api/variants/${VARIANT_ID}`).set(asUser(clerk));
    expect(removed.status).toBe(200);
    expect(removed.body.message).toBe('Variant deactivated');
  });
});
