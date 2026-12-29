/**
 * Foundation slice tests — industry profiles, module activation and RBAC permissions.
 */
jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = { _id: 'mockUserId', role: 'admin', businessId: 'biz-1', branch: 'Main', name: 'Test Admin' };
    next();
  },
  adminOnly: (req, res, next) => next(),
}));

jest.mock('../models/BusinessSetting');
jest.mock('../models/User', () => ({
  updateMany: jest.fn().mockResolvedValue({ acknowledged: true }),
}));

const request = require('supertest');
const express = require('express');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const settingsRouter = require('../routes/settings');
const { requirePermission } = require('../middleware/permissions');
const {
  CORE_MODULE_KEYS,
  INDUSTRY_KEYS,
  MODULE_KEYS,
  normalizeIndustryKey,
  defaultModulesFor,
  normalizeEnabledModules,
} = require('../config/industries');
const {
  ROLE_KEYS,
  PERMISSION_KEYS,
  ROLE_DEFAULTS,
  resolvePermissions,
  hasPermission,
} = require('../config/roles');

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRouter);

describe('industry profiles and module activation', () => {
  it('ships ten industry profiles with core modules always enabled', () => {
    expect(INDUSTRY_KEYS).toHaveLength(10);
    for (const key of INDUSTRY_KEYS) {
      const modules = defaultModulesFor(key);
      for (const core of CORE_MODULE_KEYS) expect(modules).toContain(core);
    }
    expect(defaultModulesFor('pharmacy')).toContain('pharmacy');
    expect(defaultModulesFor('salon')).toContain('services');
    expect(defaultModulesFor('liquor')).toContain('age_verification');
  });

  it('maps legacy business types and falls back safely', () => {
    expect(normalizeIndustryKey('bookshop')).toBe('general_retail');
    expect(normalizeIndustryKey('other')).toBe('general_retail');
    expect(normalizeIndustryKey('unknown')).toBeNull();
    expect(normalizeIndustryKey(null)).toBeNull();
    expect(normalizeEnabledModules(null, [])).toEqual(CORE_MODULE_KEYS);
  });

  it('keeps core modules and filters unknown module keys', () => {
    const modules = normalizeEnabledModules('restaurant', ['pharmacy', 'not-a-module']);
    expect(modules).toContain('pharmacy');
    expect(modules).not.toContain('not-a-module');
    for (const core of CORE_MODULE_KEYS) expect(modules).toContain(core);
    expect(modules.every((key) => MODULE_KEYS.includes(key))).toBe(true);
    expect(normalizeEnabledModules('restaurant', [])).toContain('restaurant');
  });
});

describe('settings API foundation fields', () => {
  afterEach(() => jest.clearAllMocks());

  it('normalizes legacy businessType and resets modules to the new profile defaults', async () => {
    let stored = { _id: 'settingsId', businessType: 'other', enabledModules: CORE_MODULE_KEYS };
    BusinessSetting.findOne.mockResolvedValue(stored);
    BusinessSetting.findByIdAndUpdate.mockImplementation((_id, body) => {
      stored = { ...stored, ...body };
      return Promise.resolve(stored);
    });

    const res = await request(app).put('/api/settings').send({ businessType: 'bookshop' });
    expect(res.status).toBe(200);
    expect(res.body.businessType).toBe('general_retail');
    expect(res.body.enabledModules).toEqual(CORE_MODULE_KEYS);
  });

  it('activates optional industry modules while always including core modules', async () => {
    let stored = { _id: 'settingsId', businessType: null, enabledModules: [] };
    BusinessSetting.findOne.mockResolvedValue(stored);
    BusinessSetting.findByIdAndUpdate.mockImplementation((_id, body) => {
      stored = { ...stored, ...body };
      return Promise.resolve(stored);
    });

    const res = await request(app)
      .put('/api/settings')
      .send({ businessType: 'pharmacy', enabledModules: ['pharmacy', 'services'] });

    expect(res.status).toBe(200);
    expect(res.body.businessType).toBe('pharmacy');
    expect(res.body.enabledModules).toContain('pharmacy');
    expect(res.body.enabledModules).toContain('services');
    for (const core of CORE_MODULE_KEYS) expect(res.body.enabledModules).toContain(core);
  });

  it('persists sanitized rolePermissions and propagates them to tenant users', async () => {
    let stored = { _id: 'settingsId', businessType: 'general_retail' };
    BusinessSetting.findOne.mockResolvedValue(stored);
    BusinessSetting.findByIdAndUpdate.mockImplementation((_id, body) => {
      stored = { ...stored, ...body };
      return Promise.resolve(stored);
    });

    const res = await request(app)
      .put('/api/settings')
      .send({ rolePermissions: { cashier: ['customers', 'pos'], admin: ['pos'] } });

    expect(res.status).toBe(200);
    expect(res.body.rolePermissions.cashier).toEqual(['pos', 'customers']);
    expect(res.body.rolePermissions.admin).toBeUndefined();
    expect(User.updateMany).toHaveBeenCalledWith(
      { businessId: 'biz-1', role: 'cashier' },
      { $set: { permissions: ['pos', 'customers'] } }
    );
  });

  it('rejects unknown permission keys with 422', async () => {
    BusinessSetting.findOne.mockResolvedValue({ _id: 'settingsId' });
    const res = await request(app)
      .put('/api/settings')
      .send({ rolePermissions: { cashier: ['not-a-permission'] } });
    expect(res.status).toBe(422);
  });

  it('rejects unknown module keys with 422', async () => {
    BusinessSetting.findOne.mockResolvedValue({ _id: 'settingsId' });
    const res = await request(app)
      .put('/api/settings')
      .send({ businessType: 'supermarket', enabledModules: ['ghost'] });
    expect(res.status).toBe(422);
  });
});

describe('RBAC permission registry', () => {
  it('preserves existing role access by default', () => {
    expect(ROLE_KEYS.length).toBeGreaterThanOrEqual(8);
    expect(ROLE_DEFAULTS.admin).toEqual(PERMISSION_KEYS);
    expect(ROLE_DEFAULTS.manager).not.toContain('plans');
    expect(ROLE_DEFAULTS.manager).toContain('users');
    expect(ROLE_DEFAULTS.cashier).toEqual(expect.arrayContaining(['pos', 'sales_view', 'customers', 'payments_view']));
    expect(ROLE_DEFAULTS.cashier).not.toContain('settings');
    expect(ROLE_KEYS).toEqual(expect.arrayContaining(['inventory_clerk', 'waiter', 'kitchen', 'pharmacist', 'stylist']));
  });

  it('supports overrides and falls back to role defaults for legacy users', () => {
    expect(resolvePermissions('cashier', ['pos'])).toEqual(['pos']);
    expect(resolvePermissions('cashier', undefined)).toEqual(ROLE_DEFAULTS.cashier);
    expect(resolvePermissions('admin', ['pos'])).toEqual(PERMISSION_KEYS);
    expect(hasPermission({ role: 'cashier' }, 'pos')).toBe(true);
    expect(hasPermission({ role: 'cashier' }, 'settings')).toBe(false);
    expect(hasPermission({ role: 'cashier', permissions: ['settings'] }, 'settings')).toBe(true);
  });

  it('requirePermission allows admins and rejects roles lacking the permission', async () => {
    const gate = express();
    gate.get(
      '/users',
      (req, res, next) => {
        req.user = JSON.parse(req.headers['x-user']);
        next();
      },
      requirePermission('users'),
      (req, res) => res.json({ ok: true })
    );

    const admin = await request(gate).get('/users').set('x-user', JSON.stringify({ role: 'admin' }));
    expect(admin.status).toBe(200);

    const cashier = await request(gate).get('/users').set('x-user', JSON.stringify({ role: 'cashier' }));
    expect(cashier.status).toBe(403);

    const granted = await request(gate)
      .get('/users')
      .set('x-user', JSON.stringify({ role: 'cashier', permissions: ['pos', 'users'] }));
    expect(granted.status).toBe(200);
  });
});
