jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: 'u-admin',
      role: 'admin',
      businessId: '64b64c0f9a4b2c001a7f1001',
      branch: 'Main',
      name: 'Admin',
    };
    return next();
  },
}));

jest.mock('../models/BusinessSetting', () => ({ findOne: jest.fn() }));
jest.mock('../models/Product', () => ({
  find: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/Sale', () => ({
  find: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../models/Customer', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../services/cache', () => ({
  bumpCacheNamespace: jest.fn().mockResolvedValue(undefined),
}));

const request = require('supertest');
const express = require('express');
const BusinessSetting = require('../models/BusinessSetting');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Customer = require('../models/Customer');
const { bumpCacheNamespace } = require('../services/cache');
const {
  calculateAge,
  parseDateOfBirth,
  dateOfBirthString,
  isMinimumAge,
  isFutureDateOfBirth,
} = require('../utils/age');
const liquorRouter = require('../routes/liquor');
const customersRouter = require('../routes/customers');

const app = express();
app.use(express.json());
app.use('/api/liquor', liquorRouter);
app.use('/api/customers', customersRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const PRODUCT_ID = '64b64c0f9a4b2c001a7f2001';
const CUSTOMER_ID = '64b64c0f9a4b2c001a7f3001';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const cashier = { _id: 'u-cash', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const inventoryClerk = { _id: 'u-stock', role: 'inventory_clerk', businessId: BIZ_ID, branch: 'Main', name: 'Stock Clerk' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function enableLiquor(enabled = true) {
  const settings = enabled
    ? { businessType: 'liquor', enabledModules: ['age_verification'] }
    : { businessType: 'general_retail', enabledModules: [] };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(settings),
    }),
  });
}

const withLean = (rows) => ({
  sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(rows) }),
});

function mockSalesList(rows, total = rows.length) {
  Sale.countDocuments.mockResolvedValue(total);
  const query = {
    sort: jest.fn(() => query),
    skip: jest.fn(() => query),
    limit: jest.fn(() => query),
    select: jest.fn(() => query),
    lean: jest.fn().mockResolvedValue(rows),
  };
  Sale.find.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  jest.clearAllMocks();
  enableLiquor(true);
});

describe('age calculation helpers', () => {
  it('computes exact birthday boundaries using EAT calendar dates', () => {
    expect(calculateAge('2008-12-31', new Date('2026-12-30T22:00:00Z'))).toBe(18);
    expect(calculateAge('2008-12-31', new Date('2026-12-30T20:00:00Z'))).toBe(17);
    expect(calculateAge('2008-12-30', new Date('2026-12-30T06:00:00Z'))).toBe(18);
    expect(isMinimumAge('2008-12-31', 18, new Date('2026-12-31T00:00:00Z'))).toBe(true);
    expect(isMinimumAge('2008-12-31', 18, new Date('2026-12-30T20:59:59Z'))).toBe(false);
  });

  it('parses strict date-only inputs and rejects invalid or future dates', () => {
    expect(dateOfBirthString('1995-07-04')).toBe('1995-07-04');
    expect(dateOfBirthString('1995-07-04T23:00:00.000Z')).toBe('1995-07-04');
    expect(parseDateOfBirth('2023-02-30')).toBeNull();
    expect(parseDateOfBirth('not-a-date')).toBeNull();
    expect(isFutureDateOfBirth('2027-01-01', new Date('2026-12-30T12:00:00Z'))).toBe(true);
    expect(isFutureDateOfBirth('2026-12-30', new Date('2026-12-30T12:00:00Z'))).toBe(false);
  });
});

describe('liquor module and permission gates', () => {
  it('blocks liquor endpoints when the age_verification module is disabled', async () => {
    enableLiquor(false);
    const res = await request(app).get('/api/liquor/products').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('allows cashiers to read products via sales_view but blocks verification log without sales_view', async () => {
    Product.find.mockReturnValue(withLean([
      { _id: PRODUCT_ID, name: 'Kenya Cane 750ml', sku: 'SPI-001', category: 'Spirits', ageRestricted: true },
    ]));
    const list = await request(app).get('/api/liquor/products').set(asUser(cashier));
    expect(list.status).toBe(200);
    expect(list.body.products[0].ageRestricted).toBe(true);

    mockSalesList([]);
    const denied = await request(app).get('/api/liquor/verifications').set(asUser(inventoryClerk));
    expect(denied.status).toBe(403);
  });
});

describe('restricted product endpoints', () => {
  const products = [
    { _id: PRODUCT_ID, name: 'Kenya Cane 750ml', sku: 'SPI-001', barcode: '6001', category: 'Spirits', ageRestricted: true },
    { _id: '64b64c0f9a4b2c001a7f2002', name: 'Soda 500ml', sku: 'BEV-001', barcode: '6002', category: 'Beverages', isActive: true },
  ];

  it('lists products with restriction flags, stats and filters by tenant', async () => {
    Product.find.mockReturnValue(withLean(products));

    const res = await request(app).get('/api/liquor/products').set(asUser(cashier));

    expect(res.status).toBe(200);
    expect(Product.find).toHaveBeenCalledWith({ businessId: BIZ_ID, branch: 'Main', isActive: true });
    expect(res.body.stats).toEqual({ total: 2, restricted: 1 });
    expect(res.body.products.find((p) => p.sku === 'BEV-001').ageRestricted).toBe(false);
  });

  it('supports restricted filter and search', async () => {
    Product.find.mockReturnValue(withLean(products));

    const res = await request(app)
      .get('/api/liquor/products')
      .query({ filter: 'restricted', search: 'cane' })
      .set(asUser(cashier));

    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].name).toBe('Kenya Cane 750ml');
  });

  it('requires products_edit to toggle the age restriction and bumps product cache', async () => {
    const denied = await request(app)
      .put(`/api/liquor/products/${PRODUCT_ID}`)
      .set(asUser(cashier))
      .send({ ageRestricted: true });
    expect(denied.status).toBe(403);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();

    Product.findOneAndUpdate.mockResolvedValue({
      _id: PRODUCT_ID,
      name: 'Kenya Cane 750ml',
      ageRestricted: true,
      toObject: () => ({ _id: PRODUCT_ID, name: 'Kenya Cane 750ml', ageRestricted: true }),
    });

    const res = await request(app)
      .put(`/api/liquor/products/${PRODUCT_ID}`)
      .set(asUser(admin))
      .send({ ageRestricted: 'true' });

    expect(res.status).toBe(200);
    expect(res.body.ageRestricted).toBe(true);
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $set: { ageRestricted: true } },
      { new: true, runValidators: true }
    );
    expect(bumpCacheNamespace).toHaveBeenCalledWith('products', { businessId: BIZ_ID, branch: 'Main' });
  });

  it('rejects malformed toggle payloads and missing products', async () => {
    const bad = await request(app)
      .put(`/api/liquor/products/${PRODUCT_ID}`)
      .set(asUser(admin))
      .send({});
    expect(bad.status).toBe(422);

    Product.findOneAndUpdate.mockResolvedValue(null);
    const missing = await request(app)
      .put(`/api/liquor/products/${PRODUCT_ID}`)
      .set(asUser(admin))
      .send({ ageRestricted: false });
    expect(missing.status).toBe(404);
  });
});

describe('verification audit log', () => {
  const saleRow = {
    _id: '64b64c0f9a4b2c001a7f9001',
    receiptNumber: 'POS-00042',
    status: 'completed',
    branch: 'Main',
    paymentMethod: 'cash',
    grandTotal: 1500,
    createdAt: new Date('2026-12-30T09:00:00Z'),
    ageVerification: {
      customer: CUSTOMER_ID,
      customerName: 'Jane Wanjiku',
      dateOfBirth: new Date('1990-05-15T00:00:00Z'),
      nationalId: '12345678',
      ageAtPurchase: 36,
      minimumAge: 18,
      verifiedBy: 'u-cash',
      verifiedByName: 'Cashier',
      verifiedAt: new Date('2026-12-30T09:00:00Z'),
      items: [{ product: PRODUCT_ID, name: 'Kenya Cane 750ml', quantity: 2 }],
    },
  };

  it('returns embedded age verification snapshots scoped to the tenant', async () => {
    const query = mockSalesList([saleRow], 1);

    const res = await request(app)
      .get('/api/liquor/verifications')
      .query({ page: 1, limit: 10, search: 'POS-000' })
      .set(asUser(cashier));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.pages).toBe(1);
    expect(res.body.verifications[0]).toEqual(expect.objectContaining({
      saleId: saleRow._id,
      receiptNumber: 'POS-00042',
      customerName: 'Jane Wanjiku',
      nationalId: '12345678',
      ageAtPurchase: 36,
      verifiedByName: 'Cashier',
      items: [{ product: PRODUCT_ID, name: 'Kenya Cane 750ml', quantity: 2 }],
    }));
    expect(Sale.countDocuments).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      'ageVerification.customer': { $ne: null },
      $or: expect.any(Array),
    });
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  });
});

describe('customer date of birth and national ID capture', () => {
  it('stores normalized DOB and trimmed national ID on create', async () => {
    Customer.findOne.mockResolvedValue(null);
    Customer.create.mockImplementation(async (doc) => ({ _id: CUSTOMER_ID, ...doc }));

    const res = await request(app)
      .post('/api/customers')
      .set(asUser(cashier))
      .send({
        name: 'Jane Wanjiku',
        phone: '0712345678',
        dateOfBirth: '1990-05-15',
        nationalId: ' 12345678 ',
      });

    expect(res.status).toBe(201);
    const arg = Customer.create.mock.calls[0][0];
    expect(arg.dateOfBirth).toEqual(new Date('1990-05-15T00:00:00.000Z'));
    expect(arg.nationalId).toBe('12345678');
    expect(arg.businessId).toBe(BIZ_ID);
    expect(arg.branch).toBe('Main');
  });

  it('rejects invalid and future dates of birth with 422', async () => {
    const invalid = await request(app)
      .post('/api/customers')
      .set(asUser(cashier))
      .send({ name: 'Jane', phone: '0712345678', dateOfBirth: '2023-02-30' });
    expect(invalid.status).toBe(422);

    const future = await request(app)
      .post('/api/customers')
      .set(asUser(cashier))
      .send({ name: 'Jane', phone: '0712345678', dateOfBirth: '2099-01-01' });
    expect(future.status).toBe(422);
    expect(Customer.create).not.toHaveBeenCalled();
  });

  it('updates DOB and national ID at checkout via PUT', async () => {
    Customer.findOneAndUpdate.mockResolvedValue({
      _id: CUSTOMER_ID,
      name: 'Jane Wanjiku',
      nationalId: '87654321',
    });

    const res = await request(app)
      .put(`/api/customers/${CUSTOMER_ID}`)
      .set(asUser(cashier))
      .send({ dateOfBirth: '1995-03-20', nationalId: ' 87654321 ' });

    expect(res.status).toBe(200);
    const [filter, update] = Customer.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: CUSTOMER_ID, businessId: BIZ_ID, branch: 'Main' });
    expect(update.$set.dateOfBirth).toEqual(new Date('1995-03-20T00:00:00.000Z'));
    expect(update.$set.nationalId).toBe('87654321');
  });
});
