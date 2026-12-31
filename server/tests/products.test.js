jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = {
      _id: '507f1f77bcf86cd799439012',
      role: 'admin',
      name: 'Admin User',
      branch: req.headers['x-test-branch'] || 'Main',
      businessId: '507f1f77bcf86cd7994390aa',
    };
    next();
  },
  adminOnly: (req, res, next) => next(),
}));

jest.mock('../services/cache', () => ({
  cacheAside: (ns, scope, key, ttl, loader) => loader(),
  bumpCacheNamespace: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../services/productLookup', () => ({
  lookupProductByBarcode: jest.fn(),
}));

jest.mock('../models/BusinessSetting', () => ({ findOne: jest.fn() }));
jest.mock('../models/StockMovement', () => ({
  create: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../models/Product', () => ({
  create: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  countDocuments: jest.fn(),
  deleteMany: jest.fn(),
  aggregate: jest.fn(),
}));

// stockMovements model is the same model module; extend its mock surface for list tests.
const Product = require('../models/Product');
const BusinessSetting = require('../models/BusinessSetting');
const StockMovement = require('../models/StockMovement');
const { bumpCacheNamespace } = require('../services/cache');
const { lookupProductByBarcode } = require('../services/productLookup');
const { encodeCursor } = require('../utils/pagination');
const productsRouter = require('../routes/products');
const inventoryRouter = require('../routes/inventory');
const stockMovementsRouter = require('../routes/stockMovements');

const request = require('supertest');
const express = require('express');

const app = express();
app.use(express.json());
app.use('/api/products', productsRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/stock-movements', stockMovementsRouter);

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const TENANT_ID = '507f1f77bcf86cd7994390aa';

function makeProduct(overrides = {}) {
  return {
    _id: PRODUCT_ID,
    businessId: TENANT_ID,
    branch: 'Main',
    name: 'Milk 500ml',
    sku: 'SKU-001',
    category: 'Dairy',
    price: 65,
    costPrice: 50,
    stock: 20,
    reorderLevel: 5,
    isActive: true,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    ...overrides,
  };
}

function makeFindChain(rows) {
  const q = {
    populate: jest.fn(() => q),
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => q),
    select: jest.fn(() => q),
    lean: jest.fn().mockResolvedValue(rows),
    then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject),
  };
  return q;
}

beforeEach(() => {
  jest.clearAllMocks();
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(null),
  });
  Product.countDocuments.mockResolvedValue(0);
  Product.find.mockImplementation(() => makeFindChain([]));
  Product.create.mockImplementation(async (doc) => makeProduct(doc));
  Product.deleteMany.mockResolvedValue({ acknowledged: true });
  StockMovement.create.mockResolvedValue({});
  bumpCacheNamespace.mockResolvedValue(undefined);
});

describe('products routes hardening', () => {
  it('persists sku and opening stock, records opening StockMovement and invalidates cache', async () => {
    const res = await request(app).post('/api/products').send({
      name: 'Milk 500ml',
      category: 'Dairy',
      price: '65',
      stock: 15,
      sku: 'SKU-001',
      vatApplicable: 'false',
      businessId: '507f1f77bcf86cd7994390ff',
      unknownField: 'strip-me',
    });

    expect(res.status).toBe(201);
    const createdArg = Product.create.mock.calls[0][0];
    expect(createdArg).toEqual(expect.objectContaining({
      sku: 'SKU-001',
      stock: 15,
      price: 65,
      vatApplicable: false,
      businessId: TENANT_ID,
      branch: 'Main',
    }));
    expect(createdArg.unknownField).toBeUndefined();
    expect(StockMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      product: PRODUCT_ID,
      type: 'adjustment',
      quantity: 15,
      balanceBefore: 0,
      balanceAfter: 15,
      reason: 'Opening stock',
      businessId: TENANT_ID,
      branch: 'Main',
    }));
    expect(bumpCacheNamespace).toHaveBeenCalledWith('products', {
      businessId: TENANT_ID,
      branch: 'Main',
    });
  });

  it('persists imagePublicId on create and update via schema whitelist', async () => {
    const createRes = await request(app).post('/api/products').send({
      name: 'Rice 1kg', category: 'Grains', price: 200,
      image: 'https://res.cloudinary.com/dza/image/upload/v1/duka/biz/rice.png',
      imagePublicId: 'duka/507f1f77bcf86cd7994390aa/rice',
    });
    expect(createRes.status).toBe(201);
    expect(Product.create.mock.calls[0][0].imagePublicId).toBe('duka/507f1f77bcf86cd7994390aa/rice');

    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ imagePublicId: 'duka/507f1f77bcf86cd7994390aa/rice-2' }));
    const updateRes = await request(app).put(`/api/products/${PRODUCT_ID}`).send({
      imagePublicId: 'duka/507f1f77bcf86cd7994390aa/rice-2',
    });
    expect(updateRes.status).toBe(200);
    expect(Product.findOneAndUpdate.mock.calls[0][1].$set.imagePublicId).toBe('duka/507f1f77bcf86cd7994390aa/rice-2');
  });

  it('persists brand on create and update via schema whitelist', async () => {
    const createRes = await request(app).post('/api/products').send({
      name: 'Fresh Milk 500ml', brand: 'Brookside', category: 'Dairy', price: 65,
    });
    expect(createRes.status).toBe(201);
    expect(Product.create.mock.calls[0][0].brand).toBe('Brookside');

    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ brand: 'Brookside Dairy' }));
    const updateRes = await request(app).put(`/api/products/${PRODUCT_ID}`).send({ brand: 'Brookside Dairy' });
    expect(updateRes.status).toBe(200);
    expect(Product.findOneAndUpdate.mock.calls[0][1].$set.brand).toBe('Brookside Dairy');
  });

  it('persists requiresPrescription on create and update via schema whitelist', async () => {
    const createRes = await request(app).post('/api/products').send({
      name: 'Amoxicillin 500mg',
      category: 'Antibiotics',
      price: 120,
      requiresPrescription: true,
    });
    expect(createRes.status).toBe(201);
    expect(Product.create.mock.calls[0][0].requiresPrescription).toBe(true);

    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ requiresPrescription: false }));
    const updateRes = await request(app)
      .put(`/api/products/${PRODUCT_ID}`)
      .send({ requiresPrescription: false });
    expect(updateRes.status).toBe(200);
    expect(Product.findOneAndUpdate.mock.calls[0][1].$set.requiresPrescription).toBe(false);
  });

  it('persists ageRestricted on create and update via schema whitelist', async () => {
    const createRes = await request(app).post('/api/products').send({
      name: 'Kenya Cane 750ml',
      category: 'Spirits',
      price: 1500,
      ageRestricted: true,
    });
    expect(createRes.status).toBe(201);
    expect(Product.create.mock.calls[0][0].ageRestricted).toBe(true);

    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ ageRestricted: false }));
    const updateRes = await request(app)
      .put(`/api/products/${PRODUCT_ID}`)
      .send({ ageRestricted: 'false' });
    expect(updateRes.status).toBe(200);
    expect(Product.findOneAndUpdate.mock.calls[0][1].$set.ageRestricted).toBe(false);
  });

  it('maps duplicate SKU/barcode errors to 409', async () => {
    Product.create.mockRejectedValueOnce(Object.assign(new Error('E11000'), { code: 11000 }));
    const res = await request(app).post('/api/products').send({
      name: 'Milk', category: 'Dairy', price: 50, sku: 'DUP',
    });
    expect(res.status).toBe(409);
  });

  it('honors limit=1000 and clamps limit=2000 to 1000', async () => {
    const chainA = makeFindChain([]);
    const chainB = makeFindChain([]);
    Product.find.mockReturnValueOnce(chainA).mockReturnValueOnce(chainB);
    Product.countDocuments.mockResolvedValue(0);

    const a = await request(app).get('/api/products').query({ limit: 1000 });
    const b = await request(app).get('/api/products').query({ limit: 2000 });

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(chainA.limit).toHaveBeenCalledWith(1000);
    expect(chainB.limit).toHaveBeenCalledWith(1000);
    expect(a.body).toEqual(expect.objectContaining({ products: [], total: 0, page: 1, pages: 0, nextCursor: null, hasMore: false }));
  });

  it('escapes search regex and applies category/status filters in DB query', async () => {
    const chain = makeFindChain([]);
    Product.find.mockReturnValue(chain);
    Product.countDocuments.mockResolvedValue(7);

    const res = await request(app).get('/api/products').query({
      search: 'a.b*',
      category: 'Beverages',
      status: 'low_stock',
    });

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(7);
    const filter = Product.find.mock.calls[0][0];
    expect(filter.businessId).toBe(TENANT_ID);
    expect(filter.branch).toBe('Main');
    expect(filter.category).toBe('Beverages');
    expect(filter.$expr).toEqual({ $lte: ['$stock', '$reorderLevel'] });
    expect(filter.$or[0].name.$regex).toBe('a\\.b\\*');
    expect(new RegExp(filter.$or[0].name.$regex, 'i').test('aXb123')).toBe(false);
    expect(Product.countDocuments.mock.calls[0][0]).toEqual(filter);
  });

  it('returns cursor pagination metadata and rejects invalid cursors', async () => {
    const rows = [0, 1, 2].map((i) => makeProduct({
      _id: `507f1f77bcf86cd7994390${80 + i}`,
      createdAt: new Date(Date.parse('2026-12-01T10:00:00Z') - i * 1000),
    }));
    const chain = makeFindChain(rows);
    Product.find.mockReturnValue(chain);
    Product.countDocuments.mockResolvedValue(5);

    const res = await request(app).get('/api/products').query({
      cursor: encodeCursor(rows[0]),
      limit: 2,
    });

    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(2);
    expect(res.body.hasMore).toBe(true);
    expect(typeof res.body.nextCursor).toBe('string');
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(chain.limit).toHaveBeenCalledWith(3);

    const invalid = await request(app).get('/api/products').query({ cursor: 'bad-cursor' });
    expect(invalid.status).toBe(400);
  });

  it('scopes product PUT by tenant/branch and returns 404 when not matched', async () => {
    Product.findOneAndUpdate.mockResolvedValueOnce(null);
    const missing = await request(app).put(`/api/products/${PRODUCT_ID}`).send({ price: 80, sku: 'NEW-SKU' });
    expect(missing.status).toBe(404);
    expect(Product.findOneAndUpdate.mock.calls[0][0]).toEqual(expect.objectContaining({
      _id: PRODUCT_ID,
      businessId: TENANT_ID,
      branch: 'Main',
    }));
    expect(bumpCacheNamespace).not.toHaveBeenCalled();

    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ price: 80, sku: 'NEW-SKU' }));
    const ok = await request(app).put(`/api/products/${PRODUCT_ID}`).send({ price: 80, sku: 'NEW-SKU' });
    expect(ok.status).toBe(200);
    expect(Product.findOneAndUpdate.mock.calls[1][1].$set).toEqual(expect.objectContaining({ price: 80, sku: 'NEW-SKU' }));
    expect(bumpCacheNamespace).toHaveBeenCalled();
  });
});

describe('products external barcode lookup', () => {
  it('returns normalized Open Food Facts details for a valid barcode', async () => {
    lookupProductByBarcode.mockResolvedValueOnce({
      name: 'Fresh Milk 500ml',
      brand: 'Brookside',
      category: 'Dairy',
      image: 'https://images.openfoodfacts.org/front.jpg',
      unit: 'ml',
    });

    const res = await request(app).get('/api/products/lookup/5000112637922');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      found: true,
      barcode: '5000112637922',
      source: 'openfoodfacts',
      product: {
        name: 'Fresh Milk 500ml',
        brand: 'Brookside',
        category: 'Dairy',
        image: 'https://images.openfoodfacts.org/front.jpg',
        unit: 'ml',
      },
    });
    expect(lookupProductByBarcode).toHaveBeenCalledWith('5000112637922');
  });

  it('rejects non-GTIN barcodes without calling the external service', async () => {
    const res = await request(app).get('/api/products/lookup/ABC-123');
    expect(res.status).toBe(400);
    expect(lookupProductByBarcode).not.toHaveBeenCalled();
  });

  it('returns 404 when no product details are found', async () => {
    lookupProductByBarcode.mockResolvedValueOnce(null);
    const res = await request(app).get('/api/products/lookup/5000112637999');
    expect(res.status).toBe(404);
    expect(res.body).toEqual(expect.objectContaining({ found: false, barcode: '5000112637999' }));
  });

  it('maps upstream failures to a graceful 502', async () => {
    lookupProductByBarcode.mockRejectedValueOnce(new Error('upstream unavailable'));
    const res = await request(app).get('/api/products/lookup/5000112637888');
    expect(res.status).toBe(502);
    expect(res.body).toEqual(expect.objectContaining({
      found: false,
      message: 'Product lookup is unavailable right now. Enter the details manually.',
    }));
  });

  it('includes brand in existing product scan responses', async () => {
    const product = makeProduct({ barcode: '4001234567890', brand: 'Brookside' });
    Product.findOne.mockReturnValueOnce({ populate: jest.fn().mockResolvedValue(product) });

    const res = await request(app).get('/api/products/scan/4001234567890');

    expect(res.status).toBe(200);
    expect(res.body.product.brand).toBe('Brookside');
    expect(res.body.matchedBy).toBe('barcode');
  });
});

describe('inventory stock mutation hardening', () => {
  it('deducts stock conditionally by tenant and prevents negative stock without partial mutation', async () => {
    Product.findOne.mockResolvedValueOnce(makeProduct({ stock: 5 }));
    Product.findOneAndUpdate.mockResolvedValueOnce(null);

    const res = await request(app).put(`/api/inventory/${PRODUCT_ID}/adjust`).send({
      adjustment: -10,
      reason: 'Damaged',
    });

    expect(res.status).toBe(400);
    expect(Product.findOneAndUpdate.mock.calls[0][0]).toEqual(expect.objectContaining({
      businessId: TENANT_ID,
      branch: 'Main',
      stock: { $gte: 10 },
    }));
    expect(Product.findOneAndUpdate.mock.calls[0][1]).toEqual({ $inc: { stock: -10 } });
    expect(StockMovement.create).not.toHaveBeenCalled();
    expect(bumpCacheNamespace).not.toHaveBeenCalled();
  });

  it('scopes stock movement list queries by tenant and branch', async () => {
    StockMovement.countDocuments.mockResolvedValue(1);
    const chain = makeFindChain([{ _id: '507f1f77bcf86cd799439088', type: 'sale' }]);
    StockMovement.find.mockReturnValue(chain);

    const res = await request(app).get('/api/stock-movements').query({ limit: 500 });
    expect(res.status).toBe(200);
    expect(StockMovement.countDocuments).toHaveBeenCalledWith(expect.objectContaining({
      businessId: TENANT_ID,
      branch: 'Main',
    }));
    expect(chain.limit).toHaveBeenCalledWith(100);
  });

  it('records inventory stock movements and invalidates product cache on success', async () => {
    Product.findOne.mockResolvedValueOnce(makeProduct({ stock: 5 }));
    Product.findOneAndUpdate.mockResolvedValueOnce(makeProduct({ stock: 8 }));

    const res = await request(app).put(`/api/inventory/${PRODUCT_ID}/adjust`).send({
      adjustment: 3,
      reason: 'Count correction',
    });

    expect(res.status).toBe(200);
    expect(StockMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      quantity: 3,
      balanceBefore: 5,
      balanceAfter: 8,
      type: 'adjustment',
    }));
    expect(bumpCacheNamespace).toHaveBeenCalledWith('products', {
      businessId: TENANT_ID,
      branch: 'Main',
    });
  });
});
