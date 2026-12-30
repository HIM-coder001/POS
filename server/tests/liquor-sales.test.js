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
const { eatDateString } = require('../utils/dates');
const salesRouter = require('../routes/sales');

const app = express();
app.use(express.json());
app.use('/api/sales', salesRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const SALE_ID = '507f1f77bcf86cd799439099';
const CUSTOMER_ID = '507f1f77bcf86cd799439044';
const TENANT_ID = '507f1f77bcf86cd7994390aa';

const admin = { _id: '507f1f77bcf86cd799439012', role: 'admin', name: 'Admin', branch: 'Main', businessId: TENANT_ID };
const cashier = { _id: 'u-cash', role: 'cashier', name: 'Cashier', branch: 'Main', businessId: TENANT_ID };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function dobForAge(years, dayOffset = 0) {
  const [year, month, day] = eatDateString(new Date()).split('-').map(Number);
  return new Date(Date.UTC(year - years, month - 1, day + dayOffset));
}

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
      businessType: 'liquor',
      enabledModules: ['age_verification'],
      ...overrides,
    }),
  });
}

function mockProduct(overrides = {}) {
  const doc = {
    _id: PRODUCT_ID,
    name: 'Kenya Cane 750ml',
    sku: 'SPI-001',
    price: 1500,
    costPrice: 1100,
    stock: 20,
    vatApplicable: true,
    requiresPrescription: false,
    ageRestricted: true,
    ...overrides,
  };
  Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(doc) });
  return doc;
}

function mockCustomer(overrides = {}) {
  const doc = {
    _id: CUSTOMER_ID,
    name: 'Jane Wanjiku',
    phone: '0712345678',
    dateOfBirth: dobForAge(25),
    nationalId: '12345678',
    loyaltyPoints: 0,
    totalSpend: 0,
    totalVisits: 0,
    purchaseHistory: [],
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  Customer.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(doc) });
  return doc;
}

function makeSale(overrides = {}) {
  const sale = {
    _id: SALE_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    receiptNumber: 'POS-00001',
    items: [{ product: PRODUCT_ID, name: 'Kenya Cane 750ml', quantity: 1, price: 1500, subtotal: 1500 }],
    subtotal: 1500,
    vatAmount: 0,
    grandTotal: 1500,
    paymentMethod: 'cash',
    status: 'completed',
    ...overrides,
  };
  sale.populate = jest.fn().mockResolvedValue(sale);
  return sale;
}

describe('liquor checkout age gate', () => {
  let session;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    mockSettings();
    mockProduct();
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 19 });
    StockMovement.insertMany.mockResolvedValue([]);
    StockMovement.create.mockResolvedValue([]);
    Payment.create.mockResolvedValue([]);
    PharmacyBatch.find.mockReturnValue({ sort: jest.fn().mockReturnThis(), session: jest.fn().mockResolvedValue([]) });
    Sale.create.mockImplementation(async ([doc]) => [makeSale({ ...doc })]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const checkout = (payload = {}) => request(app)
    .post('/api/sales')
    .set(asUser(cashier))
    .send({
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'cash',
      ...payload,
    });

  it('requires a customer for age-restricted items', async () => {
    const res = await checkout();

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/A customer with date of birth and national ID is required/i);
    expect(res.body.message).toMatch(/Kenya Cane 750ml/);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects a customer without a date of birth', async () => {
    mockCustomer({ dateOfBirth: null });

    const res = await checkout({ customerId: CUSTOMER_ID });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/date of birth is required/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('rejects a customer without a national ID', async () => {
    mockCustomer({ nationalId: '   ' });

    const res = await checkout({ customerId: CUSTOMER_ID });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/national ID is required/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('blocks underage customers with 403 and does not create a sale', async () => {
    mockCustomer({ dateOfBirth: dobForAge(18, 1) });

    const res = await checkout({ customerId: CUSTOMER_ID });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/at least 18 years old/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('accepts a customer who turns 18 today and stores the verification snapshot', async () => {
    mockCustomer({ dateOfBirth: dobForAge(18), nationalId: ' 87654321 ' });
    const expectedDob = dobForAge(18);

    const res = await checkout({ customerId: CUSTOMER_ID });

    expect(res.status).toBe(201);
    expect(Sale.create).toHaveBeenCalledTimes(1);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.ageVerification).toEqual(expect.objectContaining({
      customer: CUSTOMER_ID,
      customerName: 'Jane Wanjiku',
      dateOfBirth: expectedDob,
      nationalId: '87654321',
      ageAtPurchase: 18,
      minimumAge: 18,
      verifiedBy: cashier._id,
      verifiedByName: 'Cashier',
      items: [{ product: PRODUCT_ID, name: 'Kenya Cane 750ml', quantity: 1 }],
    }));
    expect(created.ageVerification.verifiedAt).toBeInstanceOf(Date);
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('leaves non-restricted sales without an age verification snapshot', async () => {
    mockProduct({ ageRestricted: false, name: 'Soda 500ml' });

    const res = await checkout();

    expect(res.status).toBe(201);
    const created = Sale.create.mock.calls[0][0][0];
    expect(created.ageVerification).toBeUndefined();
    expect(Customer.findOne).not.toHaveBeenCalled();
  });
});
