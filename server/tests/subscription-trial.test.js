jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : {
      _id: 'u1',
      role: 'admin',
      businessId: 'biz1',
      branch: 'Main',
      name: 'Admin',
    };
    return next();
  },
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../models/User', () => ({
  findById: jest.fn(),
  updateMany: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const BusinessSetting = require('../models/BusinessSetting');
const settingsRouter = require('../routes/settings');

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRouter);

const DAY_MS = 24 * 60 * 60 * 1000;
const admin = { _id: 'u1', role: 'admin', businessId: 'biz1', branch: 'Main', name: 'Admin' };
const manager = { _id: 'u2', role: 'manager', businessId: 'biz1', branch: 'Main', name: 'Manager' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

function makeCurrent(overrides = {}) {
  return {
    _id: 's1',
    businessId: 'biz1',
    branch: 'Main',
    subscriptionStatus: 'none',
    subscriptionTrialUsed: false,
    ...overrides,
  };
}

describe('POST /api/settings/subscription/trial', () => {
  beforeEach(() => jest.clearAllMocks());

  it('starts a one-time 7-day trial with the selected plan and cycle', async () => {
    const current = makeCurrent();
    BusinessSetting.findOne.mockResolvedValue(current);
    BusinessSetting.findOneAndUpdate.mockImplementation((_filter, update) => Promise.resolve({
      ...current,
      ...update.$set,
    }));
    BusinessSetting.updateMany.mockResolvedValue({ modifiedCount: 1 });

    const before = Date.now();
    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'professional', billingCycle: 'yearly' });

    expect(res.status).toBe(200);
    expect(res.body.subscriptionPlan).toBe('professional');
    expect(res.body.subscriptionBillingCycle).toBe('yearly');
    expect(res.body.subscriptionStatus).toBe('trialing');
    expect(res.body.subscriptionTrialUsed).toBe(true);
    expect(res.body.subscriptionPaymentStatus).toBe('none');
    expect(res.body.subscriptionPaymentAmount).toBe(0);

    const startedAt = new Date(res.body.subscriptionTrialStartedAt).getTime();
    const endsAt = new Date(res.body.subscriptionTrialEndsAt).getTime();
    expect(startedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(endsAt - startedAt).toBe(7 * DAY_MS);
    expect(new Date(res.body.subscriptionExpiresAt).getTime()).toBe(endsAt);

    expect(BusinessSetting.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 's1',
        subscriptionTrialUsed: { $ne: true },
        subscriptionStatus: { $in: ['none', 'overdue'] },
      }),
      expect.any(Object),
      expect.objectContaining({ new: true })
    );
    expect(BusinessSetting.updateMany).toHaveBeenCalledWith(
      { businessId: 'biz1', _id: { $ne: 's1' } },
      expect.objectContaining({
        $set: expect.objectContaining({ subscriptionStatus: 'trialing', subscriptionTrialUsed: true }),
      })
    );
  });

  it('creates settings when the business has no settings document yet', async () => {
    BusinessSetting.findOne.mockResolvedValue(null);
    BusinessSetting.create.mockImplementation((doc) => Promise.resolve({ _id: 'new', ...doc }));
    BusinessSetting.updateMany.mockResolvedValue({ modifiedCount: 0 });

    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'starter', billingCycle: 'monthly' });

    expect(res.status).toBe(200);
    expect(res.body.subscriptionStatus).toBe('trialing');
    expect(res.body.subscriptionTrialUsed).toBe(true);
    expect(BusinessSetting.create).toHaveBeenCalledWith(expect.objectContaining({
      branch: 'Main',
      businessId: 'biz1',
      subscriptionPlan: 'starter',
      subscriptionBillingCycle: 'monthly',
      subscriptionStatus: 'trialing',
      subscriptionTrialUsed: true,
    }));
    expect(BusinessSetting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects starting a trial when the subscription is already active', async () => {
    BusinessSetting.findOne.mockResolvedValue(makeCurrent({ subscriptionStatus: 'active' }));

    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'starter', billingCycle: 'monthly' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already active/i);
    expect(BusinessSetting.findOneAndUpdate).not.toHaveBeenCalled();
    expect(BusinessSetting.create).not.toHaveBeenCalled();
  });

  it('rejects a second trial when the free trial was already used', async () => {
    BusinessSetting.findOne.mockResolvedValue(makeCurrent({
      subscriptionStatus: 'overdue',
      subscriptionTrialUsed: true,
    }));

    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'starter', billingCycle: 'monthly' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already been used/i);
    expect(BusinessSetting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects when another request claimed the trial first', async () => {
    BusinessSetting.findOne.mockResolvedValue(makeCurrent());
    BusinessSetting.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'starter', billingCycle: 'monthly' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/no longer available/i);
    expect(BusinessSetting.updateMany).not.toHaveBeenCalled();
  });

  it('rejects invalid plan or billing cycle input', async () => {
    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(admin))
      .send({ plan: 'free', billingCycle: 'weekly' });

    expect(res.status).toBe(400);
    expect(BusinessSetting.findOne).not.toHaveBeenCalled();
  });

  it('does not let a non-admin start a trial', async () => {
    const res = await request(app)
      .post('/api/settings/subscription/trial')
      .set(asUser(manager))
      .send({ plan: 'starter', billingCycle: 'monthly' });

    expect(res.status).toBe(403);
    expect(BusinessSetting.findOne).not.toHaveBeenCalled();
  });
});
