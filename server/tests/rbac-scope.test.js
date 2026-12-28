/**
 * Cross-tenant isolation, RBAC, Zod stripping and query-hardening tests
 * for domain routes owned by the hardening slice.
 */

jest.mock('../middleware/auth', () => {
  const requireRole = (...roles) => (req, res, next) => {
    const allowed = roles.length === 1 && Array.isArray(roles[0]) ? roles[0] : roles;
    if (req.user && allowed.includes(req.user.role)) return next();
    return res.status(403).json({ message: 'Forbidden' });
  };
  const protect = (req, res, next) => {
    req.user = {
      _id: req.headers['x-test-user'] || '64b64c0f9a4b2c001a7f1199',
      role: req.headers['x-test-role'] || 'cashier',
      businessId: req.headers['x-test-business'] || '64b64c0f9a4b2c001a7f1111',
      branch: req.headers['x-test-branch'] || 'Branch A',
      name: 'Test User',
    };
    return next();
  };
  const adminOnly = requireRole('admin', 'manager');
  return { protect, adminOnly, requireRole, authorize: requireRole };
});

jest.mock('../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));

const makeModelMock = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findOneAndDelete: jest.fn(),
  countDocuments: jest.fn(),
  updateMany: jest.fn(),
  aggregate: jest.fn(),
});

jest.mock('../models/Customer', () => makeModelMock());
jest.mock('../models/Purchase', () => {
  const fn = jest.fn();
  return Object.assign(fn, makeModelMock());
});
jest.mock('../models/Supplier', () => makeModelMock());
jest.mock('../models/Product', () => makeModelMock());
jest.mock('../models/StockMovement', () => ({ create: jest.fn() }));
jest.mock('../models/Expense', () => {
  const fn = jest.fn();
  return Object.assign(fn, makeModelMock());
});
jest.mock('../models/Category', () => makeModelMock());
jest.mock('../models/Sale', () => makeModelMock());
jest.mock('../models/EODReconciliation', () => makeModelMock());

const request = require('supertest');
const express = require('express');

const Customer = require('../models/Customer');
const Purchase = require('../models/Purchase');
const Supplier = require('../models/Supplier');
const Expense = require('../models/Expense');
const Category = require('../models/Category');
const Sale = require('../models/Sale');
const Product = require('../models/Product');

const customersRouter = require('../routes/customers');
const purchasesRouter = require('../routes/purchases');
const expensesRouter = require('../routes/expenses');
const suppliersRouter = require('../routes/suppliers');
const categoriesRouter = require('../routes/categories');
const reportsRouter = require('../routes/reports');

const app = express();
app.use(express.json());
app.use('/api/customers', customersRouter);
app.use('/api/purchases', purchasesRouter);
app.use('/api/expenses', expensesRouter);
app.use('/api/suppliers', suppliersRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/reports', reportsRouter);

const BIZ_A = '64b64c0f9a4b2c001a7f1111';
const BIZ_B = '64b64c0f9a4b2c001a7f2222';
const DOC_ID = '64b64c0f9a4b2c001a7f3333';
const SUPPLIER_ID = '64b64c0f9a4b2c001a7f4444';

// Chainable, thenable query mock compatible with both `await find()` and `.lean().sort()` chains.
function mockQuery(value) {
  const q = {
    lean: jest.fn(() => q),
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => q),
    select: jest.fn(() => q),
    populate: jest.fn(() => q),
    session: jest.fn(() => q),
    exec: jest.fn(() => Promise.resolve(value)),
    then: (onFulfilled, onRejected) => Promise.resolve(value).then(onFulfilled, onRejected),
    catch: (onRejected) => Promise.resolve(value).catch(onRejected),
  };
  return q;
}

const asAdmin = { 'x-test-role': 'admin' };
const asManager = { 'x-test-role': 'manager' };
const asCashier = { 'x-test-role': 'cashier' };

beforeEach(() => {
  jest.clearAllMocks();
  Expense.mockImplementation(function (doc) {
    Object.assign(this, doc);
    this.save = jest.fn().mockResolvedValue(undefined);
    this.populate = jest.fn().mockResolvedValue(this);
  });
  Purchase.mockImplementation(function (doc) {
    Object.assign(this, doc);
    this.save = jest.fn().mockResolvedValue(undefined);
    this.populate = jest.fn().mockResolvedValue(this);
  });
});

describe('Tenant scoping on update and delete (cross-tenant access denied)', () => {
  it('scopes customer update by tenantFilter and never trusts body businessId or unknown fields', async () => {
    Customer.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .put(`/api/customers/${DOC_ID}`)
      .set(asAdmin)
      .send({ name: 'Hijacked', businessId: BIZ_B, __v: 99, isAdmin: true });

    expect(res.status).toBe(404);
    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [filter, update] = Customer.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({ _id: DOC_ID, businessId: BIZ_A, branch: 'Branch A' });
    expect(update.$set.businessId).toBeUndefined();
    expect(update.$set.__v).toBeUndefined();
    expect(update.$set.isAdmin).toBeUndefined();
  });

  it('scopes customer delete by tenantFilter and returns 404 when missing', async () => {
    Customer.findOneAndDelete.mockResolvedValue(null);
    const res = await request(app).delete(`/api/customers/${DOC_ID}`).set(asAdmin);
    expect(res.status).toBe(404);
    expect(Customer.findOneAndDelete).toHaveBeenCalledWith({
      _id: DOC_ID,
      businessId: BIZ_A,
      branch: 'Branch A',
    });
  });

  it('scopes supplier update and soft-delete by tenant and returns 404 for foreign suppliers', async () => {
    Supplier.findOneAndUpdate.mockResolvedValue(null);
    const upd = await request(app)
      .put(`/api/suppliers/${DOC_ID}`)
      .set(asManager)
      .send({ name: 'Supplier X', businessId: BIZ_B });
    expect(upd.status).toBe(404);
    const [sFilter, sUpdate] = Supplier.findOneAndUpdate.mock.calls[0];
    expect(sFilter).toMatchObject({ _id: DOC_ID, businessId: BIZ_A, branch: 'Branch A' });
    expect(sUpdate.$set.businessId).toBeUndefined();

    const del = await request(app).delete(`/api/suppliers/${DOC_ID}`).set(asManager);
    expect(del.status).toBe(404);
    expect(Supplier.findOneAndUpdate).toHaveBeenLastCalledWith(
      { _id: DOC_ID, businessId: BIZ_A, branch: 'Branch A' },
      { $set: { isActive: false } },
      { new: true }
    );
  });

  it('scopes expense update and delete by tenant and returns 404 when cross-tenant lookup misses', async () => {
    Expense.findOneAndUpdate.mockResolvedValue(null);
    const upd = await request(app)
      .put(`/api/expenses/${DOC_ID}`)
      .set(asManager)
      .send({ amount: 500, businessId: BIZ_B });
    expect(upd.status).toBe(404);
    expect(Expense.findOneAndUpdate.mock.calls[0][0]).toMatchObject({
      _id: DOC_ID, businessId: BIZ_A, branch: 'Branch A',
    });

    Expense.findOneAndDelete.mockResolvedValue(null);
    const del = await request(app).delete(`/api/expenses/${DOC_ID}`).set(asManager);
    expect(del.status).toBe(404);
    expect(Expense.findOneAndDelete).toHaveBeenCalledWith({
      _id: DOC_ID, businessId: BIZ_A, branch: 'Branch A',
    });
  });

  it('scopes categories update/delete/find by businessFilter (business-wide sharing)', async () => {
    Category.findOne.mockResolvedValue(null);
    const res = await request(app)
      .put(`/api/categories/${DOC_ID}`)
      .set(asManager)
      .send({ name: 'Bakery' });
    expect(res.status).toBe(404);
    expect(Category.findOne).toHaveBeenCalledWith({ businessId: BIZ_A, _id: DOC_ID });
  });
});

describe('Cashier RBAC and creditBalance protection', () => {
  it('forbids cashier from directly overwriting creditBalance on create or update', async () => {
    const createRes = await request(app)
      .post('/api/customers')
      .set(asCashier)
      .send({ name: 'Jane', phone: '0712345678', creditBalance: 5000 });
    expect(createRes.status).toBe(403);
    expect(Customer.create).not.toHaveBeenCalled();

    const updateRes = await request(app)
      .put(`/api/customers/${DOC_ID}`)
      .set(asCashier)
      .send({ notes: 'note', creditBalance: 5000 });
    expect(updateRes.status).toBe(403);
    expect(Customer.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows cashier to create a normal customer and stores server-derived tenant fields', async () => {
    Customer.findOne.mockResolvedValue(null);
    Customer.create.mockImplementation(async (doc) => ({ _id: DOC_ID, ...doc }));

    const res = await request(app)
      .post('/api/customers')
      .set(asCashier)
      .send({ name: 'Jane', phone: '0712345678', email: '', businessId: BIZ_B, creditLimit: 500 });

    expect(res.status).toBe(201);
    expect(Customer.create).toHaveBeenCalledTimes(1);
    const arg = Customer.create.mock.calls[0][0];
    expect(arg.businessId).toBe(BIZ_A);
    expect(arg.branch).toBe('Branch A');
    expect(arg.creditBalance).toBeUndefined();
  });

  it('denies cashiers from manager/admin-only endpoints', async () => {
    expect((await request(app).post('/api/expenses').set(asCashier).send({ category: 'Rent', amount: 10, date: '2025-01-10' })).status).toBe(403);
    expect((await request(app).delete(`/api/expenses/${DOC_ID}`).set(asCashier)).status).toBe(403);
    expect((await request(app).put(`/api/expenses/${DOC_ID}`).set(asCashier).send({ amount: 10 })).status).toBe(403);
    expect((await request(app).post('/api/suppliers').set(asCashier).send({ name: 'S' })).status).toBe(403);
    expect((await request(app).post('/api/categories').set(asCashier).send({ name: 'C' })).status).toBe(403);
    expect((await request(app).post('/api/purchases').set(asCashier).send({})).status).toBe(403);
    expect((await request(app).get('/api/reports').set(asCashier)).status).toBe(403);
    expect((await request(app).get('/api/reports').set(asCashier).query({ from: '2025-01-01', to: '2025-01-02' })).status).toBe(403);

    expect(Expense.findOneAndDelete).not.toHaveBeenCalled();
    expect(Supplier.create).not.toHaveBeenCalled();
    expect(Purchase).not.toHaveBeenCalled();
    expect(Sale.aggregate).not.toHaveBeenCalled();
  });
});

describe('Zod stripping and numeric validation', () => {
  it('strips body extras on expense create and uses server businessId', async () => {
    const res = await request(app)
      .post('/api/expenses')
      .set(asManager)
      .send({
        category: 'Utilities',
        description: 'Power',
        amount: 250.5,
        date: '2025-01-15',
        businessId: BIZ_B,
        branch: 'Other Branch',
        isAdmin: true,
        __v: 12,
      });

    expect(res.status).toBe(201);
    expect(Expense).toHaveBeenCalledTimes(1);
    const payload = Expense.mock.calls[0][0];
    expect(payload.businessId).toBe(BIZ_A);
    expect(payload.branch).toBe('Branch A');
    expect(payload.isAdmin).toBeUndefined();
    expect(payload.__v).toBeUndefined();
  });

  it('rejects negative and non-finite expense amounts with 422 without calling the DB', async () => {
    for (const bad of [-1, -0.5, 'abc', Infinity, 0]) {
      const res = await request(app)
        .post('/api/expenses')
        .set(asManager)
        .send({ category: 'Utilities', amount: bad, date: '2025-01-15' });
      expect(res.status).toBe(422);
      expect(res.body).toHaveProperty('code', 'VALIDATION_ERROR');
    }
    expect(Expense).not.toHaveBeenCalled();
  });

  it('rejects non-positive purchase quantities with 422 before supplier lookup', async () => {
    for (const qty of [0, -3, 1.5]) {
      const res = await request(app)
        .post('/api/purchases')
        .set(asManager)
        .send({
          supplier: SUPPLIER_ID,
          items: [{ productName: 'Flour', quantity: qty, unitCost: 100 }],
          purchaseDate: '2025-01-15',
        });
      expect(res.status).toBe(422);
    }
    expect(Supplier.findOne).not.toHaveBeenCalled();
  });

  it('stamps purchase businessId/branch from req.user and scopes supplier lookup to tenant', async () => {
    Supplier.findOne.mockResolvedValue({ _id: SUPPLIER_ID, name: 'Supplier' });

    const res = await request(app)
      .post('/api/purchases')
      .set(asManager)
      .send({
        supplier: SUPPLIER_ID,
        items: [{ productName: 'Flour', quantity: 2, unitCost: 100, hacker: true }],
        purchaseDate: '2025-01-15',
        businessId: BIZ_B,
        branch: 'Other Branch',
        totalCost: -999,
      });

    expect(res.status).toBe(201);
    expect(Supplier.findOne).toHaveBeenCalledWith({
      _id: SUPPLIER_ID,
      businessId: BIZ_A,
      branch: 'Branch A',
    });
    const pArg = Purchase.mock.calls[0][0];
    expect(pArg.businessId).toBe(BIZ_A);
    expect(pArg.branch).toBe('Branch A');
    expect(pArg.totalCost).toBe(0);
  });
});

describe('Query validation and regex escaping', () => {
  it('escapes regex metacharacters in customer search and scopes by tenant', async () => {
    Customer.countDocuments.mockResolvedValue(0);
    Customer.find.mockReturnValue(mockQuery([]));

    const res = await request(app)
      .get('/api/customers')
      .query({ search: 'a.*+b' })
      .set(asCashier);

    expect(res.status).toBe(200);
    const filter = Customer.countDocuments.mock.calls[0][0];
    expect(filter.businessId).toBe(BIZ_A);
    expect(filter.branch).toBe('Branch A');
    expect(filter.$or[0].name.$regex).toBe('a\\.\\*\\+b');
    expect(filter.$or[0].name.$regex).not.toContain('.*+');
    expect(res.body).toEqual({ customers: [], total: 0, page: 1, pages: 0 });
  });

  it('rejects garbage report date ranges with 422 and never runs aggregates', async () => {
    const res = await request(app)
      .get('/api/reports')
      .query({ from: 'not-a-date', to: '2025-01-10' })
      .set(asAdmin);
    expect(res.status).toBe(422);
    expect(Sale.aggregate).not.toHaveBeenCalled();
  });

  it('scopes valid report queries by tenantFilter and ignores unknown query params', async () => {
    Sale.aggregate.mockResolvedValue([]);
    Product.aggregate.mockResolvedValue([]);

    const res = await request(app)
      .get('/api/reports')
      .query({ from: '2025-01-01', to: '2025-01-10', bogus: 'evil', limit: 9999 })
      .set(asAdmin);

    expect(res.status).toBe(200);
    expect(Sale.aggregate).toHaveBeenCalled();
    const firstPipeline = Sale.aggregate.mock.calls[0][0];
    const match = firstPipeline[0].$match;
    expect(match.businessId).toBe(BIZ_A);
    expect(match.branch).toBe('Branch A');
    expect(match.bogus).toBeUndefined();
    expect(match.createdAt.$gte).toBeInstanceOf(Date);
    expect(Number.isNaN(match.createdAt.$gte.getTime())).toBe(false);
  });
});
