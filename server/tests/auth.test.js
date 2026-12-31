jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => next(),
  adminOnly: (req, res, next) => next(),
}));

jest.mock('../middleware/rateLimiter', () => ({
  authLimiter: (req, res, next) => next(),
}));

jest.mock('../middleware/validate', () => (req, res, next) => next());

jest.mock('../utils/logger', () => ({
  debug: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  http: jest.fn(),
  stream: { write: jest.fn() },
}));

jest.mock('../models/User');
jest.mock('../models/RefreshSession', () => ({
  create: jest.fn().mockResolvedValue({ _id: 'refresh-session-1' }),
  findOne: jest.fn().mockResolvedValue(null),
  findOneAndUpdate: jest.fn().mockResolvedValue(null),
  updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
  updateMany: jest.fn().mockResolvedValue({ acknowledged: true }),
}));

jest.mock('../models/BusinessSetting', () => ({
  create: jest.fn().mockResolvedValue({}),
  findOne: jest.fn(),
}));

const crypto = require('crypto');
const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

process.env.EMAIL_USER = 'test@example.com';
process.env.EMAIL_PASS = 'password';
process.env.EMAIL_FROM = 'Duka POS <test@example.com>';
process.env.JWT_SECRET = 'test-jwt-secret';

const request = require('supertest');
const express = require('express');
const nodemailer = require('nodemailer');

const sendMailMock = jest.fn();
const verifyMock = jest.fn();

nodemailer.createTransport.mockReturnValue({
  sendMail: sendMailMock,
  verify: verifyMock,
});

const authRouter = require('../routes/auth');
const User = require('../models/User');
const BusinessSetting = require('../models/BusinessSetting');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  return app;
}

function buildUser(overrides = {}) {
  return {
    _id: 'user-1',
    name: 'Jane Admin',
    email: 'jane@example.com',
    role: 'admin',
    branch: 'Main',
    avatar: '',
    isActive: true,
    emailVerified: true,
    otp: undefined,
    otpHash: undefined,
    otpAttempts: 0,
    otpExpires: undefined,
    trustedDevices: [],
    matchPassword: jest.fn().mockResolvedValue(true),
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe('auth OTP email delivery', () => {
  const app = buildApp();

  beforeEach(() => {
    jest.clearAllMocks();
    sendMailMock.mockReset();
    verifyMock.mockReset();
    nodemailer.createTransport.mockReturnValue({
      sendMail: sendMailMock,
      verify: verifyMock,
    });
    User.deleteOne.mockResolvedValue({ deletedCount: 1 });
  });

  it('sends OTP email during login', async () => {
    const user = buildUser();
    User.findOne.mockResolvedValue(user);
    verifyMock.mockResolvedValue(true);
    sendMailMock.mockResolvedValue({ messageId: 'msg-1' });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'secret123' });

    expect(res.status).toBe(200);
    expect(res.body.otpSent).toBe(true);
    expect(verifyMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock.mock.calls[0][0].to).toBe(user.email);
    expect(sendMailMock.mock.calls[0][0].subject).toContain('Login Code');
  });

  it('returns 503 and clears OTP when login email sending fails', async () => {
    const user = buildUser();
    User.findOne.mockResolvedValue(user);
    verifyMock.mockResolvedValue(true);
    sendMailMock.mockRejectedValue(new Error('SMTP down'));

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'secret123' });

    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/Unable to send OTP email/i);
    expect(user.otp).toBeUndefined();
    expect(user.otpExpires).toBeUndefined();
  });

  it('returns 503 when resend OTP email fails', async () => {
    const user = buildUser();
    User.findOne.mockResolvedValue(user);
    verifyMock.mockResolvedValue(true);
    sendMailMock.mockRejectedValue(new Error('SMTP down'));

    const res = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email: user.email });

    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/Unable to resend OTP email/i);
    expect(user.otp).toBeUndefined();
    expect(user.otpExpires).toBeUndefined();
  });

  it('verifies a valid OTP and returns a JWT', async () => {
    const user = buildUser();
    user.otpHash = hashOtp('123456');
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(user.otpHash).toBeUndefined();
    expect(user.otpExpires).toBeUndefined();
    expect(user.save).toHaveBeenCalled();
  });

  it('remembers a device only when requested after a valid OTP', async () => {
    const user = buildUser();
    user.otpHash = hashOtp('123456');
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '123456', rememberDevice: true });

    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']?.[0]).toContain('duka_trusted_device=');
    expect(res.headers['set-cookie']?.[0]).toContain('HttpOnly');
    expect(user.trustedDevices).toHaveLength(1);
    const rawDeviceToken = res.headers['set-cookie'][0].split(';')[0].split('=')[1];
    expect(user.trustedDevices[0].tokenHash).toBe(hashOtp(rawDeviceToken));
    expect(user.trustedDevices[0].tokenHash).not.toBe(rawDeviceToken);
    expect(user.trustedDevices[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
  });

  it('skips email OTP for a valid remembered device after password verification', async () => {
    const token = 'test-trusted-device-token';
    const user = buildUser();
    user.trustedDevices = [{
      tokenHash: hashOtp(token),
      expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      lastUsedAt: new Date(Date.now() - 60 * 1000),
    }];
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', `duka_trusted_device=${token}`)
      .send({ email: user.email, password: 'secret123' });

    expect(res.status).toBe(200);
    expect(res.body.trustedDevice).toBe(true);
    expect(res.body.token).toBeTruthy();
    expect(user.matchPassword).toHaveBeenCalledWith('secret123');
    expect(verifyMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(user.trustedDevices[0].lastUsedAt.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it('rejects an incorrect OTP', async () => {
    const user = buildUser();
    user.otpHash = hashOtp('123456');
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '654321' });

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Incorrect code/i);
    expect(user.save).toHaveBeenCalled();
  });

  it('rejects expired OTPs', async () => {
    const user = buildUser();
    user.otpHash = hashOtp('123456');
    user.otpExpires = new Date(Date.now() - 60 * 1000);
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });
});

describe('signup email verification', () => {
  const app = buildApp();

  beforeEach(() => {
    jest.clearAllMocks();
    sendMailMock.mockReset();
    verifyMock.mockReset();
    nodemailer.createTransport.mockReturnValue({
      sendMail: sendMailMock,
      verify: verifyMock,
    });
    User.deleteOne.mockResolvedValue({ deletedCount: 1 });
    BusinessSetting.create.mockResolvedValue({});
  });

  it('creates an unverified user, sends a verification email, and issues no session', async () => {
    const created = buildUser({
      _id: 'new-user',
      emailVerified: false,
      otpHash: undefined,
      otpExpires: undefined,
    });
    User.findOne.mockResolvedValue(null);
    User.create.mockImplementation(async (doc) => {
      Object.assign(created, doc);
      return created;
    });
    sendMailMock.mockResolvedValue({ messageId: 'signup-msg' });

    const res = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Grace Wanjiru',
        email: 'grace@example.com',
        password: 'password123',
        businessName: 'Mama Pima Store',
        plan: 'professional',
        billingCycle: 'yearly',
      });

    expect(res.status).toBe(201);
    expect(res.body.verificationRequired).toBe(true);
    expect(res.body.email).toBe('grace@example.com');
    expect(res.body.plan).toBe('professional');
    expect(res.body.billingCycle).toBe('yearly');
    expect(res.body.token).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body.devOtp).toMatch(/^\d{6}$/);
    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      email: 'grace@example.com',
      emailVerified: false,
      role: 'admin',
      otpAttempts: 0,
    }));
    expect(created.otpHash).toBe(hashOtp(res.body.devOtp));
    expect(BusinessSetting.create).toHaveBeenCalledTimes(1);
    expect(BusinessSetting.create).toHaveBeenCalledWith(expect.objectContaining({
      subscriptionPlan: 'professional',
      subscriptionBillingCycle: 'yearly',
    }));
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock.mock.calls[0][0].to).toBe('grace@example.com');
    expect(sendMailMock.mock.calls[0][0].subject).toContain('Verify Your Email');
  });

  it('cleans up the signup user when the verification email fails', async () => {
    const created = buildUser({ _id: 'new-user', emailVerified: false });
    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue(created);
    sendMailMock.mockRejectedValue(new Error('SMTP down'));

    const res = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Grace Wanjiru',
        email: 'grace@example.com',
        password: 'password123',
        businessName: 'Mama Pima Store',
      });

    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/Unable to send verification email/i);
    expect(User.deleteOne).toHaveBeenCalledWith({ _id: 'new-user' });
    expect(BusinessSetting.create).not.toHaveBeenCalled();
  });

  it('verifies a valid signup OTP, marks email verified, and returns a session', async () => {
    const user = buildUser({
      emailVerified: false,
      otpHash: hashOtp('123456'),
      otpExpires: new Date(Date.now() + 10 * 60 * 1000),
    });
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-signup')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(user.emailVerified).toBe(true);
    expect(user.otpHash).toBeUndefined();
    expect(user.otpExpires).toBeUndefined();
    expect(user.save).toHaveBeenCalled();
    expect(res.headers['set-cookie']?.[0]).toContain('duka_refresh_token=');
  });

  it('rejects an incorrect signup OTP and increments attempts', async () => {
    const user = buildUser({
      emailVerified: false,
      otpHash: hashOtp('123456'),
      otpExpires: new Date(Date.now() + 10 * 60 * 1000),
    });
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-signup')
      .send({ email: user.email, otp: '654321' });

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Incorrect code/i);
    expect(user.otpAttempts).toBe(1);
    expect(user.emailVerified).toBe(false);
    expect(user.save).toHaveBeenCalled();
  });

  it('rejects an expired signup OTP', async () => {
    const user = buildUser({
      emailVerified: false,
      otpHash: hashOtp('123456'),
      otpExpires: new Date(Date.now() - 60 * 1000),
    });
    User.findOne.mockResolvedValue(user);

    const res = await request(app)
      .post('/api/auth/verify-signup')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });
});
