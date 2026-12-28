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

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  return app;
}

function buildUser() {
  return {
    _id: 'user-1',
    name: 'Jane Admin',
    email: 'jane@example.com',
    role: 'admin',
    branch: 'Main',
    avatar: '',
    isActive: true,
    otp: undefined,
    otpExpires: undefined,
    trustedDevices: [],
    matchPassword: jest.fn().mockResolvedValue(true),
    save: jest.fn().mockResolvedValue(true),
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
