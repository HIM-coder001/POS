jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : { _id: 'u-admin', role: 'admin', businessId: '64b64c0f9a4b2c001a7f1001', branch: 'Main', name: 'Admin' };
    return next();
  },
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/Product', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/PharmacyBatch', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({
  create: jest.fn(),
  insertMany: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const BusinessSetting = require('../models/BusinessSetting');
const Product = require('../models/Product');
const PharmacyBatch = require('../models/PharmacyBatch');
const StockMovement = require('../models/StockMovement');
const pharmacyRouter = require('../routes/pharmacy');

const app = express();
app.use(express.json());
app.use('/api/pharmacy', pharmacyRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const PRODUCT_RX = '64b64c0f9a4b2c001a7f2001';
const PRODUCT_OTC = '64b64c0f9a4b2c001a7f2002';
const PRODUCT_EMPTY = '64b64c0f9a4b2c001a7f2003';
const BATCH_ID = '64b64c0f9a4b2c001a7f3001';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const pharmacist = { _id: 'u-pharm', role: 'pharmacist', businessId: BIZ_ID, branch: 'Main', name: 'Pharmacist' };
const cashier = { _id: 'u-cash', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

const isoDaysFromToday = (days) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days)).toISOString();
};

function enablePharmacy(enabled = true) {
  const settings = enabled
    ? { businessType: 'pharmacy', enabledModules: ['pharmacy'] }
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

const withLean = (rows) => ({
  sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(rows) }),
});

beforeEach(() => {
  jest.resetAllMocks();
  enablePharmacy(true);
  StockMovement.create.mockResolvedValue([]);
  StockMovement.insertMany.mockResolvedValue([]);
});

describe('pharmacy module and permission gates', () => {
  it('blocks pharmacy endpoints when the pharmacy module is disabled', async () => {
    enablePharmacy(false);
    const res = await request(app).get('/api/pharmacy/medicines').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('denies cashiers pharmacy endpoints while allowing pharmacists to read medicines', async () => {
    Product.find.mockReturnValue(withLean([]));
    PharmacyBatch.find.mockReturnValue(withLean([]));

    const denied = await request(app).get('/api/pharmacy/medicines').set(asUser(cashier));
    expect(denied.status).toBe(403);

    const allowed = await request(app).get('/api/pharmacy/medicines').set(asUser(pharmacist));
    expect(allowed.status).toBe(200);
    expect(allowed.body.medicines).toEqual([]);
    expect(allowed.body.stats.totalMedicines).toBe(0);
  });
});

describe('pharmacy read endpoints', () => {
  const expiredDate = isoDaysFromToday(-2);
  const soonDate = isoDaysFromToday(10);
  const farDate = isoDaysFromToday(60);

  const products = [
    { _id: PRODUCT_RX, name: 'Amoxicillin 500mg', sku: 'AMOX-500', category: 'Antibiotics', stock: 0, reorderLevel: 10, requiresPrescription: true, isActive: true },
    { _id: PRODUCT_OTC, name: 'Cetirizine 10mg', sku: 'CET-10', category: 'Antihistamines', stock: 50, reorderLevel: 10, requiresPrescription: false, isActive: true },
    { _id: PRODUCT_EMPTY, name: 'Paracetamol 500mg', sku: 'PCM-500', category: 'Analgesics', stock: 3, reorderLevel: 10, requiresPrescription: false, isActive: true },
  ];

  const batches = [
    { _id: 'b-exp', product: PRODUCT_OTC, productName: 'Cetirizine 10mg', batchNumber: 'CET-EXP', quantity: 2, expiryDate: expiredDate, costPrice: 20 },
    { _id: 'b-soon', product: PRODUCT_OTC, productName: 'Cetirizine 10mg', batchNumber: 'CET-SOON', quantity: 5, expiryDate: soonDate, costPrice: 22 },
    { _id: 'b-far', product: PRODUCT_OTC, productName: 'Cetirizine 10mg', batchNumber: 'CET-FAR', quantity: 20, expiryDate: farDate, costPrice: 25 },
  ];

  it('summarises medicines with batch quantities, expiry risk and stock flags', async () => {
    Product.find.mockReturnValue(withLean(products));
    PharmacyBatch.find.mockReturnValue(withLean(batches));

    const res = await request(app).get('/api/pharmacy/medicines').set(asUser(pharmacist));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.stats).toEqual({
      totalMedicines: 3,
      prescriptionRequired: 1,
      lowStock: 1,
      outOfStock: 1,
      expiringBatches: 1,
      expiredBatches: 1,
    });

    const cetirizine = res.body.medicines.find((m) => m._id === PRODUCT_OTC);
    expect(cetirizine.batchCount).toBe(3);
    expect(cetirizine.batchQuantity).toBe(27);
    expect(cetirizine.expiringSoonQuantity).toBe(5);
    expect(cetirizine.expiredQuantity).toBe(2);
    expect(cetirizine.hasExpiringSoon).toBe(true);
    expect(cetirizine.hasExpired).toBe(true);
    expect(cetirizine.nextExpiryDate).toBe(soonDate);

    const amox = res.body.medicines.find((m) => m._id === PRODUCT_RX);
    expect(amox.requiresPrescription).toBe(true);
    expect(amox.outOfStock).toBe(true);

    const pcm = res.body.medicines.find((m) => m._id === PRODUCT_EMPTY);
    expect(pcm.lowStock).toBe(true);
  });

  it('filters medicines for prescription-only items', async () => {
    Product.find.mockReturnValue(withLean(products));
    PharmacyBatch.find.mockReturnValue(withLean(batches));

    const res = await request(app).get('/api/pharmacy/medicines?filter=rx').set(asUser(pharmacist));
    expect(res.status).toBe(200);
    expect(res.body.medicines.map((m) => m.name)).toEqual(['Amoxicillin 500mg']);
  });

  it('lists batches with computed expiry status counts and active filtering', async () => {
    PharmacyBatch.find.mockReturnValue(withLean([
      ...batches,
      { _id: 'b-dep', product: PRODUCT_RX, productName: 'Amoxicillin 500mg', batchNumber: 'AMOX-DEP', quantity: 0, expiryDate: farDate, costPrice: 30 },
    ]));

    const all = await request(app).get('/api/pharmacy/batches').set(asUser(pharmacist));
    expect(all.status).toBe(200);
    expect(all.body.counts).toEqual({ total: 4, expired: 1, expiring_soon: 1, ok: 1, depleted: 1 });
    const soon = all.body.batches.find((b) => b._id === 'b-soon');
    expect(soon.status).toBe('expiring_soon');
    expect(soon.daysUntilExpiry).toBe(10);

    const active = await request(app).get('/api/pharmacy/batches?status=active').set(asUser(pharmacist));
    expect(active.status).toBe(200);
    expect(active.body.batches.map((b) => b._id).sort()).toEqual(['b-far', 'b-soon']);
  });

  it('builds low-stock, out-of-stock and expiry alert lists', async () => {
    Product.find.mockReturnValue({
      sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(products) }),
    });
    PharmacyBatch.find.mockReturnValue({
      sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(batches) }),
    });

    const res = await request(app).get('/api/pharmacy/alerts').set(asUser(pharmacist));
    expect(res.status).toBe(200);
    expect(res.body.windowDays).toBe(30);
    expect(res.body.summary).toEqual({ lowStock: 1, outOfStock: 1, expiringSoon: 1, expired: 1 });
    expect(res.body.lowStock.map((m) => m._id)).toEqual([PRODUCT_EMPTY]);
    expect(res.body.lowStock[0].stockStatus).toBe('low_stock');
    expect(res.body.outOfStock.map((m) => m._id)).toEqual([PRODUCT_RX]);
    expect(res.body.expiringSoon.map((b) => b._id)).toEqual(['b-soon']);
    expect(res.body.expired.map((b) => b._id)).toEqual(['b-exp']);
  });
});

describe('receiving and adjusting batches', () => {
  let session;

  beforeEach(() => {
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const productDoc = {
    _id: PRODUCT_OTC,
    name: 'Cetirizine 10mg',
    stock: 5,
    costPrice: 20,
  };

  it('receives a new batch, increments product stock and records a purchase movement', async () => {
    const expiryDate = isoDaysFromToday(120).slice(0, 10);
    Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(productDoc) });
    PharmacyBatch.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });
    const createdBatch = {
      _id: BATCH_ID,
      product: PRODUCT_OTC,
      productName: 'Cetirizine 10mg',
      batchNumber: 'CET-001',
      quantity: 10,
      expiryDate,
      costPrice: 25,
    };
    PharmacyBatch.create.mockResolvedValue([createdBatch]);
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_OTC, stock: 15 });

    const res = await request(app)
      .post('/api/pharmacy/batches')
      .set(asUser(pharmacist))
      .send({ productId: PRODUCT_OTC, batchNumber: 'CET-001', quantity: 10, expiryDate, costPrice: 25, note: 'Delivery' });

    expect(res.status).toBe(201);
    expect(res.body.merged).toBe(false);
    expect(res.body.batch.batchNumber).toBe('CET-001');
    expect(session.commitTransaction).toHaveBeenCalled();
    expect(PharmacyBatch.create).toHaveBeenCalledWith([
      expect.objectContaining({
        businessId: BIZ_ID,
        branch: 'Main',
        product: PRODUCT_OTC,
        batchNumber: 'CET-001',
        quantity: 10,
        costPrice: 25,
        expiryDate: new Date(expiryDate),
      }),
    ], { session });
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_OTC, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: 10 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'purchase', quantity: 10, reference: 'GRN-CET-001' }),
    ], { session });
  });

  it('merges quantity and weighted cost into an existing lot', async () => {
    const expiryDate = isoDaysFromToday(120).slice(0, 10);
    const existing = {
      _id: BATCH_ID,
      quantity: 10,
      costPrice: 20,
      expiryDate,
    };
    Product.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(productDoc) });
    PharmacyBatch.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(existing) });
    const updatedBatch = {
      _id: BATCH_ID,
      product: PRODUCT_OTC,
      productName: 'Cetirizine 10mg',
      batchNumber: 'CET-001',
      quantity: 15,
      expiryDate,
      costPrice: 23.33,
    };
    PharmacyBatch.findOneAndUpdate.mockResolvedValue(updatedBatch);
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_OTC, stock: 10 });

    const res = await request(app)
      .post('/api/pharmacy/batches')
      .set(asUser(pharmacist))
      .send({ productId: PRODUCT_OTC, batchNumber: 'CET-001', quantity: 5, expiryDate, costPrice: 30 });

    expect(res.status).toBe(201);
    expect(res.body.merged).toBe(true);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: BATCH_ID, businessId: BIZ_ID, branch: 'Main' },
      expect.objectContaining({
        $inc: { quantity: 5, initialQuantity: 5 },
        $set: expect.objectContaining({ costPrice: 23.33 }),
      }),
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_OTC, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: 5 } },
      { session, new: true }
    );
  });

  it('rejects a batch that is already expired', async () => {
    const res = await request(app)
      .post('/api/pharmacy/batches')
      .set(asUser(pharmacist))
      .send({ productId: PRODUCT_OTC, batchNumber: 'CET-OLD', quantity: 5, expiryDate: isoDaysFromToday(-1).slice(0, 10) });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already expired/i);
    expect(PharmacyBatch.create).not.toHaveBeenCalled();
  });

  it('rejects non-integer or zero receive quantities', async () => {
    const res = await request(app)
      .post('/api/pharmacy/batches')
      .set(asUser(pharmacist))
      .send({ productId: PRODUCT_OTC, batchNumber: 'CET-001', quantity: 0, expiryDate: isoDaysFromToday(30).slice(0, 10) });
    expect(res.status).toBe(422);
  });

  it('adjusts a batch down and mirrors the delta to product stock and movement log', async () => {
    const expiryDate = isoDaysFromToday(50);
    PharmacyBatch.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: BATCH_ID, product: PRODUCT_OTC, quantity: 10, batchNumber: 'CET-001', expiryDate }),
    });
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: PRODUCT_OTC, name: 'Cetirizine 10mg', stock: 20 }),
    });
    PharmacyBatch.findOneAndUpdate.mockResolvedValue({
      _id: BATCH_ID, product: PRODUCT_OTC, productName: 'Cetirizine 10mg', batchNumber: 'CET-001', quantity: 7, expiryDate,
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_OTC, stock: 17 });

    const res = await request(app)
      .post(`/api/pharmacy/batches/${BATCH_ID}/adjust`)
      .set(asUser(pharmacist))
      .send({ quantity: -3, reason: 'Damaged' });

    expect(res.status).toBe(200);
    expect(res.body.batch.quantity).toBe(7);
    expect(PharmacyBatch.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: BATCH_ID, businessId: BIZ_ID, branch: 'Main', quantity: { $gte: 3 } }),
      { $inc: { quantity: -3 }, $set: expect.objectContaining({ lastAdjustReason: 'Damaged' }) },
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: PRODUCT_OTC, businessId: BIZ_ID, branch: 'Main', stock: { $gte: 3 } }),
      { $inc: { stock: -3 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'adjustment', quantity: -3, reference: 'ADJ-CET-001' }),
    ], { session });
  });

  it('blocks an adjustment that exceeds available batch quantity', async () => {
    PharmacyBatch.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: BATCH_ID, product: PRODUCT_OTC, quantity: 2, batchNumber: 'CET-001', expiryDate: isoDaysFromToday(30) }),
    });

    const res = await request(app)
      .post(`/api/pharmacy/batches/${BATCH_ID}/adjust`)
      .set(asUser(pharmacist))
      .send({ quantity: -5 });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exceeds batch quantity/i);
    expect(PharmacyBatch.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects a zero adjustment', async () => {
    const res = await request(app)
      .post(`/api/pharmacy/batches/${BATCH_ID}/adjust`)
      .set(asUser(pharmacist))
      .send({ quantity: 0 });
    expect(res.status).toBe(422);
  });
});
