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
}));

jest.mock('../models/Product', () => ({
  find: jest.fn(),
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
jest.mock('../models/Customer', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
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
const Customer = require('../models/Customer');
const Sale = require('../models/Sale');
const { bumpCacheNamespace } = require('../services/cache');
const { normalizeWholesaleTiers, resolveWholesaleTier, creditAvailable } = require('../utils/wholesale');
const wholesaleRouter = require('../routes/wholesale');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/wholesale', wholesaleRouter);
app.use('/api/sales', salesRouter);

const TENANT_ID = '507f1f77bcf86cd7994390aa';
const PRODUCT_ID = '507f1f77bcf86cd799439011';
const VARIANT_ID = '507f1f77bcf86cd799439021';
const CUSTOMER_ID = '507f1f77bcf86cd799439031';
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

function makeLeanChain(value) {
  const chain = {
    select: jest.fn(),
    sort: jest.fn(),
    lean: jest.fn().mockResolvedValue(value),
  };
  chain.select.mockReturnValue(chain);
  chain.sort.mockReturnValue(chain);
  return chain;
}

function mockSettings(overrides = {}) {
  const settings = {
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
    businessType: 'wholesale',
    enabledModules: ['wholesale'],
    ...overrides,
  };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(settings),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Sugar 50kg',
    sku: 'SUGAR-00001',
    price: 2000,
    costPrice: 1400,
    stock: 50,
    vatApplicable: true,
    requiresPrescription: false,
    ageRestricted: false,
    trackSerials: false,
    hasVariants: false,
    wholesaleTiers: [
      { minQuantity: 10, price: 1600 },
      { minQuantity: 5, price: 1800 },
    ],
    ...overrides,
  };
  Product.findOne.mockImplementation(() => ({
    session: jest.fn().mockResolvedValue(doc),
  }));
  Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: doc.stock - 5 });
  return doc;
}

function mockVariant(overrides = {}) {
  const doc = {
    _id: VARIANT_ID,
    product: PRODUCT_ID,
    label: 'Carton',
    size: '',
    color: '',
    style: '',
    sku: 'SUGAR-00001-CARTON',
    price: 2500,
    costPrice: 1600,
    stock: 20,
    isActive: true,
    ...overrides,
  };
  ProductVariant.findOne.mockImplementation((filter) => {
    if (filter && filter._id && String(filter._id) === VARIANT_ID) {
      return { session: jest.fn().mockResolvedValue(doc) };
    }
    return { session: jest.fn().mockResolvedValue(null) };
  });
  ProductVariant.findOneAndUpdate.mockResolvedValue({ ...doc, stock: doc.stock - 3 });
  return doc;
}

function makeCustomer(overrides = {}) {
  const customer = {
    _id: CUSTOMER_ID,
    name: 'Jane Wanjiku',
    phone: '0712345678',
    isWholesale: true,
    creditLimit: 10000,
    creditBalance: 0,
    loyaltyPoints: 0,
    totalSpend: 0,
    totalVisits: 0,
    purchaseHistory: [],
    ...overrides,
  };
  customer.save = jest.fn().mockImplementation(async () => customer);
  return customer;
}

function mockCustomerFindOne(customer) {
  Customer.findOne.mockImplementation(() => ({
    session: jest.fn().mockResolvedValue(customer),
  }));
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

describe('wholesale helpers', () => {
  it('normalizes tiers by quantity and resolves the highest matching tier', () => {
    expect(normalizeWholesaleTiers([
      { minQuantity: 10, price: 1600 },
      { minQuantity: 5, price: 1800 },
      { minQuantity: 1, price: 1900 },
      { minQuantity: 5, price: 1750 },
    ])).toEqual([
      { minQuantity: 5, price: 1750 },
      { minQuantity: 10, price: 1600 },
    ]);

    const tiers = [{ minQuantity: 5, price: 1800 }, { minQuantity: 10, price: 1600 }];
    expect(resolveWholesaleTier(2000, tiers, 4)).toBeNull();
    expect(resolveWholesaleTier(2000, tiers, 5)).toEqual({
      price: 1800,
      tier: { minQuantity: 5, price: 1800, basePrice: 2000 },
    });
    expect(resolveWholesaleTier(2000, tiers, 12)).toEqual({
      price: 1600,
      tier: { minQuantity: 10, price: 1600, basePrice: 2000 },
    });
  });

  it('computes available credit from limit minus balance', () => {
    expect(creditAvailable({ creditLimit: 10000, creditBalance: 2500 })).toBe(7500);
    expect(creditAvailable({ creditLimit: 10000, creditBalance: 12000 })).toBe(-2000);
    expect(creditAvailable(null)).toBe(0);
  });
});

describe('wholesale routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings();
  });

  it('blocks access when the wholesale module is disabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    const res = await request(app).get('/api/wholesale/overview').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/wholesale/);
  });

  it('blocks cashiers without wholesale_manage', async () => {
    const res = await request(app).get('/api/wholesale/overview').set(asUser(cashier));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/wholesale_manage/);
  });

  it('returns overview products, accounts and credit stats', async () => {
    const products = [
      { _id: PRODUCT_ID, name: 'Sugar 50kg', wholesaleTiers: [{ minQuantity: 5, price: 1800 }] },
      { _id: 'p2', name: 'Milk', wholesaleTiers: [] },
    ];
    const accounts = [
      { _id: 'c1', name: 'Jane', isWholesale: true, creditLimit: 10000, creditBalance: 2500 },
      { _id: 'c2', name: 'Kariuki', isWholesale: false, creditLimit: 5000, creditBalance: 0 },
    ];
    Product.find.mockReturnValue(makeLeanChain(products));
    Customer.find
      .mockReturnValueOnce(makeLeanChain(accounts))
      .mockReturnValueOnce(makeLeanChain([...accounts, { _id: 'c3', name: 'Walk-in' }]));

    const res = await request(app).get('/api/wholesale/overview').set(asUser(admin));

    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(2);
    expect(res.body.accounts).toHaveLength(2);
    expect(res.body.customers).toHaveLength(3);
    expect(res.body.stats).toEqual({
      tieredProducts: 1,
      creditAccounts: 2,
      creditOutstanding: 2500,
      creditLimit: 15000,
      creditAvailable: 12500,
    });
  });

  it('validates and saves product price tiers, then invalidates the product cache', async () => {
    const invalid = await request(app)
      .put(`/api/wholesale/products/${PRODUCT_ID}/tiers`)
      .set(asUser(admin))
      .send({ tiers: [{ minQuantity: 1, price: 1900 }] });
    expect(invalid.status).toBe(422);

    const duplicate = await request(app)
      .put(`/api/wholesale/products/${PRODUCT_ID}/tiers`)
      .set(asUser(admin))
      .send({ tiers: [{ minQuantity: 5, price: 1900 }, { minQuantity: 5, price: 1850 }] });
    expect(duplicate.status).toBe(422);
    expect(duplicate.body.message).toMatch(/Duplicate minimum quantities/);

    Product.findOneAndUpdate.mockResolvedValue({
      _id: PRODUCT_ID,
      name: 'Sugar 50kg',
      wholesaleTiers: [{ minQuantity: 5, price: 1800 }],
    });
    const res = await request(app)
      .put(`/api/wholesale/products/${PRODUCT_ID}/tiers`)
      .set(asUser(admin))
      .send({ tiers: [{ minQuantity: 10, price: 1600 }, { minQuantity: 5, price: 1800 }] });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Wholesale price tiers updated');
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: TENANT_ID, branch: 'Main' },
      {
        $set: {
          wholesaleTiers: [
            { minQuantity: 5, price: 1800 },
            { minQuantity: 10, price: 1600 },
          ],
        },
      },
      { new: true, runValidators: true }
    );
    expect(bumpCacheNamespace).toHaveBeenCalledWith('products', {
      businessId: TENANT_ID,
      branch: 'Main',
    });
  });

  it('returns 404 when updating tiers for a missing product', async () => {
    Product.findOneAndUpdate.mockResolvedValue(null);
    const res = await request(app)
      .put(`/api/wholesale/products/${PRODUCT_ID}/tiers`)
      .set(asUser(admin))
      .send({ tiers: [] });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Product not found');
  });

  it('updates a customer wholesale account and credit limit', async () => {
    const updated = makeCustomer({ isWholesale: true, creditLimit: 12000 });
    Customer.findOneAndUpdate.mockReturnValue({
      select: jest.fn().mockResolvedValue(updated),
    });

    const res = await request(app)
      .put(`/api/wholesale/customers/${CUSTOMER_ID}/account`)
      .set(asUser(admin))
      .send({ isWholesale: true, creditLimit: 12000 });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Wholesale credit account updated');
    expect(Customer.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: CUSTOMER_ID, businessId: TENANT_ID, branch: 'Main' },
      { $set: { isWholesale: true, creditLimit: 12000 } },
      { new: true, runValidators: true }
    );

    const empty = await request(app)
      .put(`/api/wholesale/customers/${CUSTOMER_ID}/account`)
      .set(asUser(admin))
      .send({});
    expect(empty.status).toBe(422);
  });

  it('records credit payments and rejects overpayments or empty balances', async () => {
    const session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);

    const customer = makeCustomer({ creditBalance: 3000, creditLimit: 10000 });
    mockCustomerFindOne(customer);

    const overpay = await request(app)
      .post(`/api/wholesale/customers/${CUSTOMER_ID}/payment`)
      .set(asUser(admin))
      .send({ amount: 5000 });
    expect(overpay.status).toBe(400);
    expect(overpay.body.message).toBe('Payment exceeds outstanding balance (KES 3000.00)');
    expect(customer.save).not.toHaveBeenCalled();

    const zero = await request(app)
      .post(`/api/wholesale/customers/${CUSTOMER_ID}/payment`)
      .set(asUser(admin))
      .send({ amount: 0 });
    expect(zero.status).toBe(422);

    const ok = await request(app)
      .post(`/api/wholesale/customers/${CUSTOMER_ID}/payment`)
      .set(asUser(admin))
      .send({ amount: 1200, note: 'Cash drop' });
    expect(ok.status).toBe(200);
    expect(ok.body.message).toBe('Credit payment recorded');
    expect(customer.creditBalance).toBe(1800);
    expect(customer.notes).toContain('Credit payment KES 1200.00: Cash drop');
    expect(customer.save).toHaveBeenCalledWith({ session });

    const settled = makeCustomer({ creditBalance: 0 });
    mockCustomerFindOne(settled);
    const noBalance = await request(app)
      .post(`/api/wholesale/customers/${CUSTOMER_ID}/payment`)
      .set(asUser(admin))
      .send({ amount: 100 });
    expect(noBalance.status).toBe(400);
    expect(noBalance.body.message).toBe('No outstanding balance on this account');
    jest.restoreAllMocks();
  });
});

describe('wholesale checkout pricing', () => {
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

  it('applies the matching wholesale tier by quantity and snapshots it on the sale', async () => {
    mockProduct({ stock: 30 });
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 6 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(1800);
    expect(created.items[0].subtotal).toBe(10800);
    expect(created.items[0].wholesaleTier).toEqual({
      minQuantity: 5,
      price: 1800,
      basePrice: 2000,
    });
    expect(created.subtotal).toBe(10800);
    expect(created.grandTotal).toBe(10800);
  });

  it('keeps base price when quantity is below the first tier', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 4 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(2000);
    expect(created.items[0].wholesaleTier).toBeUndefined();
    expect(created.grandTotal).toBe(8000);
  });

  it('applies tiers against the base item price and ignores them when the module is disabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 6 }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(2000);
    expect(created.items[0].wholesaleTier).toBeUndefined();
    expect(created.grandTotal).toBe(12000);
  });

  it('applies tiers on top of variant pricing', async () => {
    mockSettings({
      businessType: 'fashion',
      enabledModules: ['wholesale', 'variants'],
    });
    mockProduct({
      stock: 30,
      hasVariants: true,
      wholesaleTiers: [{ minQuantity: 3, price: 2200 }],
    });
    mockVariant({ stock: 20 });

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 3, variantId: VARIANT_ID }],
        paymentMethod: 'cash',
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.items[0].price).toBe(2200);
    expect(created.items[0].subtotal).toBe(6600);
    expect(created.items[0].wholesaleTier).toEqual({
      minQuantity: 3,
      price: 2200,
      basePrice: 2500,
    });
    expect(created.items[0].variant).toEqual(expect.objectContaining({ label: 'Carton' }));
  });

  it('blocks credit sales when the wholesale module is disabled', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'credit',
        customerId: CUSTOMER_ID,
      });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Credit sales require the wholesale module.');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects credit sales without a customer or for non-wholesale accounts', async () => {
    const missing = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'credit',
      });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe('Select a wholesale customer for a credit sale.');

    mockCustomerFindOne(makeCustomer({ isWholesale: false, creditLimit: 5000 }));
    const notWholesale = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'credit',
        customerId: CUSTOMER_ID,
      });
    expect(notWholesale.status).toBe(400);
    expect(notWholesale.body.message).toBe('Jane Wanjiku is not a wholesale credit customer.');

    mockCustomerFindOne(makeCustomer({ isWholesale: true, creditLimit: 0 }));
    const noLimit = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        paymentMethod: 'credit',
        customerId: CUSTOMER_ID,
      });
    expect(noLimit.status).toBe(400);
    expect(noLimit.body.message).toBe('Jane Wanjiku does not have a credit limit.');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects credit sales exceeding available credit', async () => {
    mockProduct({ stock: 30 });
    mockCustomerFindOne(makeCustomer({ creditLimit: 5000, creditBalance: 4000 }));

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 6 }],
        paymentMethod: 'credit',
        customerId: CUSTOMER_ID,
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Insufficient credit for Jane Wanjiku. Available: KES 1000.00');
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('records a credit sale on the customer account and snapshots the credit terms', async () => {
    mockProduct({ stock: 30 });
    const customer = makeCustomer({ creditLimit: 15000, creditBalance: 2000 });
    mockCustomerFindOne(customer);

    const res = await request(app)
      .post('/api/sales')
      .set(asUser(cashier))
      .send({
        items: [{ productId: PRODUCT_ID, quantity: 6 }],
        paymentMethod: 'credit',
        customerId: CUSTOMER_ID,
      });

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.paymentMethod).toBe('credit');
    expect(created.creditSale).toEqual({
      customer: CUSTOMER_ID,
      customerName: 'Jane Wanjiku',
      amount: 10800,
      balanceBefore: 2000,
      balanceAfter: 12800,
      creditLimit: 15000,
    });
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ method: 'credit', amount: 10800, type: 'sale' })],
      { session }
    );
    expect(customer.creditBalance).toBe(12800);
    expect(customer.save).toHaveBeenCalledWith({ session });
  });

  it('restores customer credit when a credit sale is refunded', async () => {
    const customer = makeCustomer({ creditBalance: 10800, creditLimit: 20000 });
    mockCustomerFindOne(customer);
    const saleDoc = makeSale({
      paymentMethod: 'credit',
      grandTotal: 10800,
      customer: CUSTOMER_ID,
      creditSale: { customer: CUSTOMER_ID, amount: 10800 },
      items: [{ product: PRODUCT_ID, name: 'Sugar 50kg', quantity: 6, price: 1800 }],
    });
    Sale.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(saleDoc) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...saleDoc, status: 'refunded' }));
    Product.findOneAndUpdate.mockResolvedValue({ stock: 56 });

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/refund`)
      .set(asUser(admin))
      .send({ refundReason: 'Returned' });

    expect(res.status).toBe(200);
    expect(customer.creditBalance).toBe(0);
    expect(customer.save).toHaveBeenCalledWith({ session });
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'refund', method: 'credit' })],
      { session }
    );
  });

  it('restores customer credit when a credit sale is voided', async () => {
    const customer = makeCustomer({ creditBalance: 10800, creditLimit: 20000 });
    mockCustomerFindOne(customer);
    const existing = makeSale({
      paymentMethod: 'credit',
      grandTotal: 10800,
      customer: CUSTOMER_ID,
      creditSale: { customer: CUSTOMER_ID, amount: 10800 },
      items: [],
    });
    Sale.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(existing) });
    Sale.findOneAndUpdate.mockResolvedValue(makeSale({ ...existing, status: 'voided' }));

    const res = await request(app)
      .post(`/api/sales/${SALE_ID}/void`)
      .set(asUser(admin))
      .send({ reason: 'Wrong customer' });

    expect(res.status).toBe(200);
    expect(customer.creditBalance).toBe(0);
    expect(customer.save).toHaveBeenCalledWith({ session });
    expect(Payment.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'void', method: 'credit' })],
      { session }
    );
  });
});
