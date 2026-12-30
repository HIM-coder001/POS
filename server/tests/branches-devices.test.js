jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: '64b64c0f9a4b2c001a7f0001',
      role: 'admin',
      businessId: '64b64c0f9a4b2c001a7f1001',
      branch: 'Main',
      name: 'Admin',
    };
    return next();
  },
}));

jest.mock('../models/Branch', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  updateMany: jest.fn(),
  deleteOne: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock('../models/User', () => ({
  aggregate: jest.fn(),
  countDocuments: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));
jest.mock('../models/Device', () => ({
  aggregate: jest.fn(),
  updateMany: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const Branch = require('../models/Branch');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const Device = require('../models/Device');
const branchesRouter = require('../routes/branches');
const devicesRouter = require('../routes/devices');

const app = express();
app.use(express.json());
app.use('/api/branches', branchesRouter);
app.use('/api/devices', devicesRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1001';
const BRANCH_ID = '64b64c0f9a4b2c001a7f4001';
const BRANCH2_ID = '64b64c0f9a4b2c001a7f4002';
const DEVICE_ID = '64b64c0f9a4b2c001a7f5001';

const admin = { _id: '64b64c0f9a4b2c001a7f0001', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const manager = { _id: '64b64c0f9a4b2c001a7f0002', role: 'manager', businessId: BIZ_ID, branch: 'Main', name: 'Manager' };
const cashier = { _id: '64b64c0f9a4b2c001a7f0003', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function makeBranch(overrides = {}) {
  const doc = {
    _id: BRANCH_ID,
    businessId: BIZ_ID,
    name: 'Main',
    nameKey: 'main',
    location: 'CBD',
    phone: '',
    isMain: true,
    isActive: true,
    deactivatedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
  doc.save = jest.fn(async () => doc);
  return doc;
}

function makeDevice(overrides = {}) {
  const doc = {
    _id: DEVICE_ID,
    businessId: BIZ_ID,
    branch: 'Main',
    name: 'Front Till',
    code: 'DEV-ABC234',
    type: 'pos_terminal',
    serialNumber: 'SN-1',
    notes: '',
    isActive: true,
    lastSeenAt: null,
    lastSeenByName: '',
    registeredByName: 'Admin',
    revokedAt: null,
    revokedByName: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
  doc.save = jest.fn(async () => doc);
  return doc;
}

const leanList = (rows) => ({ sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(rows) }) });

beforeEach(() => {
  jest.clearAllMocks();
  Branch.find.mockReturnValue(leanList([
    { _id: BRANCH_ID, businessId: BIZ_ID, name: 'Main', nameKey: 'main', location: 'CBD', phone: '', isMain: true, isActive: true },
    { _id: BRANCH2_ID, businessId: BIZ_ID, name: 'Westlands', nameKey: 'westlands', location: 'Westlands', phone: '', isMain: false, isActive: true },
  ]));
  Branch.findOne.mockResolvedValue(makeBranch());
  Branch.countDocuments.mockResolvedValue(2);
  Branch.create.mockImplementation(async (doc) => ({ _id: BRANCH2_ID, ...doc, save: jest.fn() }));
  Branch.updateMany.mockResolvedValue({});
  Branch.deleteOne.mockResolvedValue({});
  BusinessSetting.findOne.mockResolvedValue({
    name: 'Duka',
    businessType: 'liquor',
    enabledModules: ['pos', 'age_verification'],
    rolePermissions: { manager: ['branches'] },
    subscriptionPlan: 'professional',
    subscriptionStatus: 'active',
    branchLocation: 'CBD',
  });
  BusinessSetting.create.mockResolvedValue({});
  BusinessSetting.updateOne.mockResolvedValue({});
  BusinessSetting.updateMany.mockResolvedValue({});
  User.aggregate.mockResolvedValue([{ _id: 'Main', count: 2 }, { _id: 'Westlands', count: 1 }]);
  User.countDocuments.mockResolvedValue(0);
  User.findByIdAndUpdate.mockResolvedValue({});
  Device.aggregate.mockResolvedValue([{ _id: 'Main', count: 3 }, { _id: 'Westlands', count: 1 }]);
  Device.updateMany.mockResolvedValue({});
  Device.find.mockReturnValue(leanList([
    makeDevice({ lastSeenAt: new Date().toISOString() }),
    makeDevice({ _id: '64b64c0f9a4b2c001a7f5002', name: 'Old Tablet', code: 'DEV-OLD234', type: 'tablet', isActive: false }),
  ]));
  Device.findOne.mockResolvedValue(makeDevice());
  Device.create.mockImplementation(async (doc) => ({ _id: DEVICE_ID, ...doc, save: jest.fn() }));
});

describe('branches API', () => {
  it('lists branches with counts, plan usage, and current flag for admins', async () => {
    const res = await request(app).get('/api/branches').set(asUser(admin));

    expect(res.status).toBe(200);
    expect(res.body.plan).toBe('professional');
    expect(res.body.limit).toBe(3);
    expect(res.body.used).toBe(2);
    expect(res.body.currentBranch).toBe('Main');
    const main = res.body.branches.find((b) => b.name === 'Main');
    const westlands = res.body.branches.find((b) => b.name === 'Westlands');
    expect(main.userCount).toBe(2);
    expect(main.deviceCount).toBe(3);
    expect(main.isCurrent).toBe(true);
    expect(westlands.isCurrent).toBe(false);
    expect(westlands.userCount).toBe(1);
    expect(westlands.deviceCount).toBe(1);
  });

  it('limits non-admin branch listing to their own branch', async () => {
    Branch.find.mockReturnValueOnce(leanList([
      { _id: BRANCH_ID, businessId: BIZ_ID, name: 'Main', nameKey: 'main', location: 'CBD', phone: '', isMain: true, isActive: true },
    ]));
    const res = await request(app).get('/api/branches').set(asUser(manager));

    expect(res.status).toBe(200);
    expect(Branch.find).toHaveBeenCalledWith({ businessId: BIZ_ID, nameKey: 'main' });
    expect(res.body.branches).toHaveLength(1);
  });

  it('blocks cashiers without a branch/settings/users/devices permission', async () => {
    const res = await request(app).get('/api/branches').set(asUser(cashier));
    expect(res.status).toBe(403);
  });

  it('creates a branch as admin and clones shared settings plus subscription state', async () => {
    Branch.findOne.mockResolvedValueOnce(makeBranch()).mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/branches')
      .set(asUser(admin))
      .send({ name: '  Westlands  ', location: 'Westlands', phone: '+254700000001' });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Westlands');
    expect(res.body.isActive).toBe(true);
    expect(BusinessSetting.create).toHaveBeenCalledWith(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Westlands',
      branchLocation: 'Westlands',
      businessType: 'liquor',
      enabledModules: ['pos', 'age_verification'],
      rolePermissions: { manager: ['branches'] },
      subscriptionPlan: 'professional',
      subscriptionStatus: 'active',
    }));
  });

  it('enforces the plan branch limit and rejects duplicates', async () => {
    BusinessSetting.findOne.mockResolvedValue({ subscriptionPlan: 'starter', subscriptionStatus: 'active' });
    Branch.findOne.mockResolvedValueOnce(makeBranch());
    Branch.countDocuments.mockResolvedValue(1);
    const limited = await request(app)
      .post('/api/branches')
      .set(asUser(admin))
      .send({ name: 'Westlands' });
    expect(limited.status).toBe(403);
    expect(limited.body.message).toMatch(/branch/i);

    BusinessSetting.findOne.mockResolvedValue({ subscriptionPlan: 'professional', subscriptionStatus: 'active' });
    Branch.findOne.mockResolvedValueOnce(makeBranch()).mockResolvedValueOnce({ _id: BRANCH2_ID, name: 'Westlands' });
    Branch.countDocuments.mockResolvedValue(1);
    const dup = await request(app)
      .post('/api/branches')
      .set(asUser(admin))
      .send({ name: 'Westlands' });
    expect(dup.status).toBe(409);
  });

  it('forbids non-admins from creating branches', async () => {
    const res = await request(app).post('/api/branches').set(asUser(manager)).send({ name: 'Westlands' });
    expect(res.status).toBe(403);
  });

  it('rejects branch renames and protects main or occupied branches from being disabled', async () => {
    const rename = await request(app)
      .put(`/api/branches/${BRANCH_ID}`)
      .set(asUser(admin))
      .send({ name: 'Renamed' });
    expect(rename.status).toBe(400);
    expect(rename.body.message).toMatch(/cannot be changed/i);

    Branch.findOne.mockResolvedValue(makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: true }));
    const mainDisable = await request(app)
      .put(`/api/branches/${BRANCH2_ID}`)
      .set(asUser(admin))
      .send({ isActive: false });
    expect(mainDisable.status).toBe(400);
    expect(mainDisable.body.message).toMatch(/main branch/i);

    const branch2 = makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: false });
    Branch.findOne.mockResolvedValue(branch2);
    User.countDocuments.mockResolvedValue(2);
    const occupied = await request(app)
      .put(`/api/branches/${BRANCH2_ID}`)
      .set(asUser(admin))
      .send({ isActive: false });
    expect(occupied.status).toBe(400);
    expect(occupied.body.message).toMatch(/users/i);
    expect(Device.updateMany).not.toHaveBeenCalled();
  });

  it('disables an empty branch, revokes its devices, and syncs location metadata', async () => {
    const branch2 = makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: false });
    Branch.findOne.mockResolvedValue(branch2);
    User.countDocuments.mockResolvedValue(0);

    const res = await request(app)
      .put(`/api/branches/${BRANCH2_ID}`)
      .set(asUser(admin))
      .send({ isActive: false, location: 'Waiyaki Way' });

    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
    expect(res.body.location).toBe('Waiyaki Way');
    expect(Device.updateMany).toHaveBeenCalledWith(
      { businessId: BIZ_ID, branch: 'Westlands', isActive: true },
      expect.objectContaining({ $set: expect.objectContaining({ isActive: false, revokedByName: 'Admin' }) })
    );
    expect(BusinessSetting.updateOne).toHaveBeenCalledWith(
      { businessId: BIZ_ID, branch: 'Westlands' },
      { $set: { branchLocation: 'Waiyaki Way' } }
    );
    expect(branch2.save).toHaveBeenCalled();
  });

  it('switches an admin to an active branch and rejects disabled/branch escalation', async () => {
    Branch.findOne.mockResolvedValue(makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: false, isActive: true }));
    const switched = await request(app).post(`/api/branches/${BRANCH2_ID}/switch`).set(asUser(admin));
    expect(switched.status).toBe(200);
    expect(switched.body.branch).toBe('Westlands');
    expect(switched.body.permissions).toContain('branches');
    expect(User.findByIdAndUpdate).toHaveBeenCalledWith(admin._id, { $set: { branch: 'Westlands' } });

    Branch.findOne.mockResolvedValue(makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: false, isActive: false }));
    const disabled = await request(app).post(`/api/branches/${BRANCH2_ID}/switch`).set(asUser(admin));
    expect(disabled.status).toBe(400);

    const managerSwitch = await request(app).post(`/api/branches/${BRANCH2_ID}/switch`).set(asUser(manager));
    expect(managerSwitch.status).toBe(403);
  });
});

describe('devices API', () => {
  it('lists devices with filters and live stats for admins', async () => {
    const res = await request(app)
      .get('/api/devices?search=till&status=active&branch=Main')
      .set(asUser(admin));

    expect(res.status).toBe(200);
    expect(Device.find).toHaveBeenCalledWith(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      isActive: true,
      $or: expect.any(Array),
    }));
    expect(res.body.devices).toHaveLength(2);
    expect(res.body.stats).toEqual({ total: 2, active: 1, disabled: 1, online: 1 });
  });

  it('scopes device listing to the current branch for non-admins', async () => {
    const res = await request(app).get('/api/devices?branch=Westlands').set(asUser(manager));
    expect(res.status).toBe(200);
    expect(Device.find).toHaveBeenCalledWith({ businessId: BIZ_ID, branch: 'Main' });
  });

  it('registers a device for the current branch with a generated code', async () => {
    Branch.findOne.mockResolvedValue(makeBranch({ _id: BRANCH2_ID, name: 'Westlands', nameKey: 'westlands', isMain: false }));
    const res = await request(app)
      .post('/api/devices')
      .set(asUser(admin))
      .send({ name: 'Bar Till', branch: 'Westlands', type: 'tablet', serialNumber: 'TAB-9' });

    expect(res.status).toBe(201);
    expect(res.body.code).toMatch(/^DEV-[A-Z2-9]{6}$/);
    expect(Device.create).toHaveBeenCalledWith(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Westlands',
      name: 'Bar Till',
      type: 'tablet',
      serialNumber: 'TAB-9',
      isActive: true,
      registeredByName: 'Admin',
    }));
  });

  it('forces non-admin registrations onto their own branch and rejects disabled branches', async () => {
    await request(app)
      .post('/api/devices')
      .set(asUser(manager))
      .send({ name: 'Till 2', branch: 'Westlands' });
    expect(Device.create).toHaveBeenCalledWith(expect.objectContaining({ branch: 'Main' }));

    Device.create.mockClear();
    Branch.findOne.mockResolvedValue(makeBranch({ isActive: false }));
    const res = await request(app)
      .post('/api/devices')
      .set(asUser(admin))
      .send({ name: 'Till 3', branch: 'Westlands' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/disabled branch/i);
    expect(Device.create).not.toHaveBeenCalled();
  });

  it('disables and restores devices, and restricts branch moves to admins', async () => {
    const device = makeDevice();
    Device.findOne.mockResolvedValue(device);

    const disabled = await request(app)
      .put(`/api/devices/${DEVICE_ID}`)
      .set(asUser(admin))
      .send({ isActive: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body.isActive).toBe(false);
    expect(disabled.body.revokedByName).toBe('Admin');
    expect(device.save).toHaveBeenCalledTimes(1);

    const restored = await request(app)
      .put(`/api/devices/${DEVICE_ID}`)
      .set(asUser(admin))
      .send({ isActive: true });
    expect(restored.status).toBe(200);
    expect(restored.body.isActive).toBe(true);
    expect(restored.body.revokedAt).toBeNull();

    const move = await request(app)
      .put(`/api/devices/${DEVICE_ID}`)
      .set(asUser(manager))
      .send({ branch: 'Westlands' });
    expect(move.status).toBe(403);
  });

  it('records heartbeats and rejects disabled or unknown devices', async () => {
    const device = makeDevice();
    Device.findOne.mockResolvedValue(device);
    const ok = await request(app)
      .post('/api/devices/heartbeat')
      .set(asUser(admin))
      .send({ deviceId: DEVICE_ID, code: 'dev-abc234' });
    expect(ok.status).toBe(200);
    expect(ok.body.online).toBe(true);
    expect(device.lastSeenAt).toBeInstanceOf(Date);
    expect(device.lastSeenByName).toBe('Admin');

    Device.findOne.mockResolvedValue(makeDevice({ isActive: false }));
    const disabled = await request(app)
      .post('/api/devices/heartbeat')
      .set(asUser(admin))
      .send({ deviceId: DEVICE_ID, code: 'DEV-ABC234' });
    expect(disabled.status).toBe(403);
    expect(disabled.body.code).toBe('DEVICE_DISABLED');

    Device.findOne.mockResolvedValue(null);
    const missing = await request(app)
      .post('/api/devices/heartbeat')
      .set(asUser(admin))
      .send({ deviceId: DEVICE_ID, code: 'DEV-ABC234' });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('DEVICE_NOT_FOUND');
  });

  it('requires the devices permission', async () => {
    const res = await request(app).get('/api/devices').set(asUser(cashier));
    expect(res.status).toBe(403);
  });
});
