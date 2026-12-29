jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : { _id: 'u1', role: 'cashier', businessId: 'biz-1', branch: 'Main' };
    return next();
  },
  adminOnly: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const BusinessSetting = require('../models/BusinessSetting');
const {
  requirePermission,
  requireAnyPermission,
  requireModule,
} = require('../middleware/permissions');
const reportsRouter = require('../routes/reports');
const { protect } = require('../middleware/auth');

const app = express();
app.use(express.json());
app.get('/perm', protect, requirePermission('reports'), (req, res) => res.json({ ok: true }));
app.get('/any', protect, requireAnyPermission('products_view', 'pos'), (req, res) => res.json({ ok: true }));
app.get('/core-module', protect, requireModule('pos'), (req, res) => res.json({ ok: true }));
app.get('/industry-module', protect, requireModule('restaurant'), (req, res) => res.json({ ok: true }));
app.get('/invalid-module', protect, requireModule('not-a-module'), (req, res) => res.json({ ok: true }));
app.use('/api/reports', reportsRouter);

const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function mockSettings(settings = null) {
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(settings),
    }),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('requirePermission', () => {
  it('denies a role missing the permission', async () => {
    const res = await request(app).get('/perm').set(asUser({ role: 'cashier' }));
    expect(res.status).toBe(403);
  });

  it('allows a role with the permission and explicit permission overrides', async () => {
    expect((await request(app).get('/perm').set(asUser({ role: 'manager' }))).status).toBe(200);
    expect((await request(app).get('/perm').set(asUser({ role: 'cashier', permissions: ['reports'] }))).status).toBe(200);
  });

  it('allows admin regardless of stored overrides', async () => {
    const res = await request(app).get('/perm').set(asUser({ role: 'admin', permissions: [] }));
    expect(res.status).toBe(200);
  });
});

describe('requireAnyPermission', () => {
  it('allows when at least one permission matches', async () => {
    expect((await request(app).get('/any').set(asUser({ role: 'cashier' }))).status).toBe(200);
    expect((await request(app).get('/any').set(asUser({ role: 'pharmacist' }))).status).toBe(200);
  });

  it('denies when none of the permissions match', async () => {
    expect((await request(app).get('/any').set(asUser({ role: 'kitchen' }))).status).toBe(403);
  });
});

describe('requireModule', () => {
  it('always allows core modules without reading settings', async () => {
    const res = await request(app).get('/core-module').set(asUser({ role: 'cashier' }));
    expect(res.status).toBe(200);
    expect(BusinessSetting.findOne).not.toHaveBeenCalled();
  });

  it('allows an enabled industry module', async () => {
    mockSettings({ businessType: 'restaurant', enabledModules: ['restaurant'] });
    const res = await request(app).get('/industry-module').set(asUser({ role: 'cashier' }));
    expect(res.status).toBe(200);
  });

  it('denies a disabled industry module', async () => {
    mockSettings({ businessType: 'general_retail', enabledModules: [] });
    const res = await request(app).get('/industry-module').set(asUser({ role: 'admin' }));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('denies when business type does not enable the module by default', async () => {
    mockSettings({ businessType: 'supermarket', enabledModules: [] });
    const res = await request(app).get('/industry-module').set(asUser({ role: 'admin' }));
    expect(res.status).toBe(403);
  });

  it('rejects unknown module keys', async () => {
    const res = await request(app).get('/invalid-module').set(asUser({ role: 'admin' }));
    expect(res.status).toBe(403);
  });
});

describe('route enforcement', () => {
  it('blocks a cashier from reports at the route layer', async () => {
    const res = await request(app)
      .get('/api/reports')
      .set(asUser({ role: 'cashier' }))
      .query({ from: '2025-01-01', to: '2025-01-02' });
    expect(res.status).toBe(403);
  });
});
