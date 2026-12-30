jest.mock('../config/runtime', () => ({
  isDevelopment: () => false,
  isProduction: () => true,
  getNodeEnv: () => 'production',
}));

jest.mock('jsonwebtoken', () => ({
  verify: jest.fn(() => ({ id: 'u1' })),
}));

jest.mock('../models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
  updateOne: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const User = require('../models/User');
const BusinessSetting = require('../models/BusinessSetting');
const requireActiveSubscription = require('../middleware/subscription');

const DAY_MS = 24 * 60 * 60 * 1000;

const mockSettings = (settings) => {
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(settings),
  });
};

const run = async (path = '/api/products') => {
  const req = { method: 'GET', originalUrl: path, headers: { authorization: 'Bearer token' } };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  const next = jest.fn();
  await requireActiveSubscription(req, res, next);
  return { res, next };
};

describe('requireActiveSubscription trial enforcement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'u1', isActive: true, businessId: 'biz1', branch: 'Main' }),
    });
  });

  it('allows requests while a trial is active', async () => {
    mockSettings({
      _id: 's1',
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() + 2 * DAY_MS),
    });

    const { res, next } = await run();
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(BusinessSetting.updateOne).not.toHaveBeenCalled();
  });

  it('marks an expired trial overdue and returns 402', async () => {
    mockSettings({
      _id: 's1',
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() - DAY_MS),
    });

    const { res, next } = await run();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(402);
    expect(res.body.subscriptionStatus).toBe('overdue');
    expect(res.body.message).toMatch(/7-day free trial has ended/i);
    expect(BusinessSetting.updateOne).toHaveBeenCalledWith(
      { _id: 's1' },
      { $set: { subscriptionStatus: 'overdue' } }
    );
  });

  it('treats a trialing record without an end date as ended', async () => {
    mockSettings({ _id: 's1', subscriptionStatus: 'trialing' });

    const { res, next } = await run();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(402);
    expect(BusinessSetting.updateOne).toHaveBeenCalledWith(
      { _id: 's1' },
      { $set: { subscriptionStatus: 'overdue' } }
    );
  });

  it('allows an active paid subscription until its expiry', async () => {
    mockSettings({
      _id: 's1',
      subscriptionStatus: 'active',
      subscriptionExpiresAt: new Date(Date.now() + 10 * DAY_MS),
    });

    const { next } = await run();
    expect(next).toHaveBeenCalled();
  });

  it('returns 402 when an overdue subscription has already used the trial', async () => {
    mockSettings({ _id: 's1', subscriptionStatus: 'overdue' });

    const { res, next } = await run();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(402);
    expect(res.body.message).toMatch(/renew/i);
    expect(BusinessSetting.updateOne).not.toHaveBeenCalled();
  });

  it('requires payment when no subscription exists', async () => {
    mockSettings(null);
    const { res, next } = await run();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(402);
    expect(res.body.subscriptionStatus).toBe('none');
  });

  it('lets a live M-Pesa sale settle even without a subscription', async () => {
    const req = {
      method: 'POST',
      originalUrl: '/api/sales',
      headers: {},
      body: { mpesaCheckoutRequestId: 'ws_CO_1' },
    };
    const res = { status: jest.fn(), json: jest.fn() };
    const next = jest.fn();
    await requireActiveSubscription(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(jwt.verify).toBeDefined();
  });
});
