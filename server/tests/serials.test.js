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
jest.mock('../models/SerialUnit', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  insertMany: jest.fn(),
}));
jest.mock('../models/StockMovement', () => ({ create: jest.fn() }));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const BusinessSetting = require('../models/BusinessSetting');
const Product = require('../models/Product');
const SerialUnit = require('../models/SerialUnit');
const StockMovement = require('../models/StockMovement');
const serialsRouter = require('../routes/serials');

const app = express();
app.use(express.json());
app.use('/api/serials', serialsRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const PRODUCT_ID = '64b64c0f9a4b2c001a7f2001';
const UNIT_ID = '64b64c0f9a4b2c001a7f4001';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const clerk = { _id: 'u-clerk', role: 'inventory_clerk', businessId: BIZ_ID, branch: 'Main', name: 'Clerk' };
const cashier = { _id: 'u-cash', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

const daysFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

function enableSerials(enabled = true) {
  const settings = enabled
    ? { businessType: 'electronics', enabledModules: ['serials'] }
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

const sortedLean = (rows) => ({
  sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(rows) }),
});

beforeEach(() => {
  jest.resetAllMocks();
  enableSerials(true);
  StockMovement.create.mockResolvedValue([]);
});

describe('serials module and permission gates', () => {
  it('blocks endpoints when the serials module is disabled', async () => {
    enableSerials(false);
    const res = await request(app).get('/api/serials').set(asUser(admin));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('denies cashiers but allows inventory clerks to read serials', async () => {
    SerialUnit.find.mockReturnValue(sortedLean([]));

    const denied = await request(app).get('/api/serials').set(asUser(cashier));
    expect(denied.status).toBe(403);

    const allowed = await request(app).get('/api/serials').set(asUser(clerk));
    expect(allowed.status).toBe(200);
    expect(allowed.body.serials).toEqual([]);
  });
});

describe('serials registry reads', () => {
  const units = [
    {
      _id: 'u1', serial: 'SN-ACTIVE', product: PRODUCT_ID, productName: 'Galaxy A15', status: 'sold',
      warrantyEnd: daysFromNow(120),
    },
    {
      _id: 'u2', serial: 'SN-SOON', product: PRODUCT_ID, productName: 'Galaxy A15', status: 'sold',
      warrantyEnd: daysFromNow(10),
    },
    {
      _id: 'u3', serial: 'SN-EXPIRED', product: PRODUCT_ID, productName: 'Galaxy A15', status: 'sold',
      warrantyEnd: daysFromNow(-3),
    },
    { _id: 'u4', serial: 'SN-STOCK', product: PRODUCT_ID, productName: 'Galaxy A15', status: 'in_stock' },
  ];

  it('decorates warranty status and returns registry counts', async () => {
    SerialUnit.find.mockReturnValue(sortedLean(units));

    const res = await request(app).get('/api/serials').set(asUser(clerk));
    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({
      total: 4,
      in_stock: 1,
      sold: 3,
      written_off: 0,
      warranty_active: 1,
      warranty_expiring_soon: 1,
      warranty_expired: 1,
    });
    const bySerial = Object.fromEntries(res.body.serials.map((u) => [u.serial, u]));
    expect(bySerial['SN-ACTIVE'].warrantyStatus).toBe('active');
    expect(bySerial['SN-SOON'].warrantyStatus).toBe('expiring_soon');
    expect(bySerial['SN-EXPIRED'].warrantyStatus).toBe('expired');
    expect(bySerial['SN-STOCK'].warrantyStatus).toBeNull();
  });

  it('filters by status and warranty state, and searches serial fields', async () => {
    SerialUnit.find.mockReturnValue(sortedLean(units));

    const soldSoon = await request(app)
      .get('/api/serials?status=sold&warranty=expiring_soon')
      .set(asUser(clerk));
    expect(soldSoon.status).toBe(200);
    expect(soldSoon.body.serials.map((u) => u.serial)).toEqual(['SN-SOON']);

    SerialUnit.find.mockReturnValue(sortedLean(units));
    const searched = await request(app).get('/api/serials?search=galaxy').set(asUser(clerk));
    expect(searched.status).toBe(200);
    expect(SerialUnit.find).toHaveBeenLastCalledWith(expect.objectContaining({
      $or: expect.arrayContaining([{ serial: { $regex: 'galaxy', $options: 'i' } }]),
    }));
  });

  it('looks up a serial by number and returns a single unit by id', async () => {
    SerialUnit.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ ...units[1], serial: 'SN-SOON' }),
    });

    const lookup = await request(app).get('/api/serials/lookup/sn-soon').set(asUser(clerk));
    expect(lookup.status).toBe(200);
    expect(lookup.body.serial.warrantyStatus).toBe('expiring_soon');
    expect(SerialUnit.findOne).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      serial: 'SN-SOON',
    });

    SerialUnit.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    const missing = await request(app).get('/api/serials/lookup/UNKNOWN').set(asUser(clerk));
    expect(missing.status).toBe(404);
    expect(missing.body.message).toMatch(/not found/i);
  });

  it('returns a single decorated serial by id and 404 when absent', async () => {
    SerialUnit.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ ...units[0] }),
    });
    const found = await request(app).get(`/api/serials/${UNIT_ID}`).set(asUser(clerk));
    expect(found.status).toBe(200);
    expect(found.body.warrantyStatus).toBe('active');

    SerialUnit.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    const missing = await request(app).get(`/api/serials/${UNIT_ID}`).set(asUser(clerk));
    expect(missing.status).toBe(404);
  });
});

describe('receiving serials and writing off units', () => {
  let session;

  beforeEach(() => {
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('registers serial units, increments stock and logs a purchase movement', async () => {
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: PRODUCT_ID, name: 'Galaxy A15', sku: 'ELE-00001', stock: 3, costPrice: 15000, warrantyMonths: 12,
      }),
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 5 });
    SerialUnit.find.mockReturnValue({
      session: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
    });
    SerialUnit.insertMany.mockImplementation(async (docs) => docs.map((doc, index) => ({ _id: `su${index}`, ...doc })));

    const res = await request(app)
      .post('/api/serials/receive')
      .set(asUser(clerk))
      .send({
        productId: PRODUCT_ID,
        serials: ['sn-001', 'SN-002'],
        purchaseReference: 'INV-77',
        note: 'New shipment',
      });

    expect(res.status).toBe(201);
    expect(res.body.added).toBe(2);
    expect(SerialUnit.insertMany).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          serial: 'SN-001',
          product: PRODUCT_ID,
          productName: 'Galaxy A15',
          status: 'in_stock',
          costPrice: 15000,
          warrantyMonths: 12,
          purchaseReference: 'INV-77',
          businessId: BIZ_ID,
          branch: 'Main',
        }),
        expect.objectContaining({ serial: 'SN-002' }),
      ],
      { session, ordered: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main' },
      { $inc: { stock: 2 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        product: PRODUCT_ID, type: 'purchase', quantity: 2, balanceBefore: 3, balanceAfter: 5, reference: 'INV-77',
      })],
      { session }
    );
    expect(session.commitTransaction).toHaveBeenCalled();
  });

  it('rejects duplicate serials within the request and already-registered serials', async () => {
    const duplicate = await request(app)
      .post('/api/serials/receive')
      .set(asUser(clerk))
      .send({ productId: PRODUCT_ID, serials: ['SN-1', 'sn-1'] });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/Duplicate serial numbers/i);
    expect(Product.findOne).not.toHaveBeenCalled();

    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: PRODUCT_ID, name: 'Galaxy A15', stock: 1, costPrice: 100 }),
    });
    SerialUnit.find.mockReturnValue({
      session: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ serial: 'SN-1' }]) }),
    });

    const existing = await request(app)
      .post('/api/serials/receive')
      .set(asUser(clerk))
      .send({ productId: PRODUCT_ID, serials: ['SN-1'] });
    expect(existing.status).toBe(409);
    expect(existing.body.message).toMatch(/already registered/i);
    expect(SerialUnit.insertMany).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  });

  it('writes off an in-stock unit and decrements product stock', async () => {
    SerialUnit.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: UNIT_ID, serial: 'SN-BAD', product: PRODUCT_ID, status: 'in_stock',
      }),
    });
    Product.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: PRODUCT_ID, name: 'Galaxy A15', stock: 5 }),
    });
    SerialUnit.findOneAndUpdate.mockResolvedValue({
      _id: UNIT_ID, serial: 'SN-BAD', product: PRODUCT_ID, status: 'written_off',
    });
    Product.findOneAndUpdate.mockResolvedValue({ _id: PRODUCT_ID, stock: 4 });

    const res = await request(app)
      .post(`/api/serials/${UNIT_ID}/write-off`)
      .set(asUser(clerk))
      .send({ reason: 'Damaged screen' });

    expect(res.status).toBe(200);
    expect(res.body.serial.status).toBe('written_off');
    expect(SerialUnit.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: UNIT_ID, businessId: BIZ_ID, branch: 'Main', status: 'in_stock' },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'written_off', lastAdjustReason: 'Damaged screen' }),
        $push: expect.objectContaining({
          history: expect.objectContaining({ status: 'written_off', reference: 'WO-SN-BAD' }),
        }),
      }),
      { session, new: true }
    );
    expect(Product.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: PRODUCT_ID, businessId: BIZ_ID, branch: 'Main', stock: { $gte: 1 } },
      { $inc: { stock: -1 } },
      { session, new: true }
    );
    expect(StockMovement.create).toHaveBeenCalledWith(
      [expect.objectContaining({ type: 'adjustment', quantity: -1, balanceBefore: 5, balanceAfter: 4 })],
      { session }
    );
  });

  it('refuses to write off sold or already written-off units', async () => {
    SerialUnit.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: UNIT_ID, serial: 'SN-1', product: PRODUCT_ID, status: 'sold' }),
    });
    const sold = await request(app).post(`/api/serials/${UNIT_ID}/write-off`).set(asUser(clerk)).send({});
    expect(sold.status).toBe(400);
    expect(sold.body.message).toMatch(/Sold serial units cannot be written off/i);

    SerialUnit.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({
        _id: UNIT_ID, serial: 'SN-1', product: PRODUCT_ID, status: 'written_off',
      }),
    });
    const again = await request(app).post(`/api/serials/${UNIT_ID}/write-off`).set(asUser(clerk)).send({});
    expect(again.status).toBe(400);
    expect(again.body.message).toMatch(/already written off/i);
    expect(Product.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
