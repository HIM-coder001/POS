jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'msg-1' }),
    verify: jest.fn().mockResolvedValue(true),
  })),
}));

jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const rawUser = req.headers['x-test-user'];
    if (rawUser) {
      try {
        req.user = JSON.parse(rawUser);
      } catch {
        return res.status(400).json({ message: 'Bad test user header' });
      }
    }
    return req.user ? next() : res.status(401).json({ message: 'Not authorized' });
  },
  adminOnly: (req, res, next) => {
    if (req.user && (req.user.role === 'admin' || req.user.role === 'manager')) return next();
    return res.status(403).json({ message: 'Access denied' });
  },
}));

jest.mock('../middleware/rateLimiter', () => ({
  authLimiter: (req, res, next) => next(),
}));

jest.mock('../utils/logger', () => ({
  debug: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  http: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
  countDocuments: jest.fn().mockResolvedValue(0),
}));

jest.mock('../models/RefreshSession', () => ({
  create: jest.fn().mockResolvedValue({ _id: 'rs-new' }),
  findOne: jest.fn().mockResolvedValue(null),
  findOneAndUpdate: jest.fn().mockResolvedValue({ _id: 'rs-old' }),
  updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
  updateMany: jest.fn().mockResolvedValue({ acknowledged: true }),
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(() => ({
    select: jest.fn().mockResolvedValue(null),
  })),
  create: jest.fn().mockResolvedValue({}),
}));

process.env.JWT_SECRET = 'refresh-test-jwt-secret';
process.env.JWT_EXPIRE = '15m';
process.env.NODE_ENV = 'test';
process.env.EMAIL_USER = 'test@example.com';
process.env.EMAIL_PASS = 'password';
process.env.EMAIL_FROM = 'Duka POS <test@example.com>';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const express = require('express');
const request = require('supertest');
const User = require('../models/User');
const RefreshSession = require('../models/RefreshSession');
const BusinessSetting = require('../models/BusinessSetting');
const authRouter = require('../routes/auth');
const usersRouter = require('../routes/users');

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(500).json({ message: err.message }));
  return app;
}

function extractCookie(res, name) {
  const cookies = res.headers['set-cookie'] || [];
  const line = cookies.find(value => value.startsWith(`${name}=`));
  if (!line) return { line: undefined, token: undefined };
  const tokenPart = line.slice(name.length + 1).split(';')[0];
  return { line, token: decodeURIComponent(tokenPart) };
}

function buildUser(overrides = {}) {
  return {
    _id: 'user-123',
    businessId: 'business-456',
    name: 'Jane Admin',
    email: 'jane@example.com',
    role: 'admin',
    branch: 'Main',
    avatar: '',
    isActive: true,
    emailVerified: true,
    setupComplete: true,
    otpHash: sha256('123456'),
    otpExpires: new Date(Date.now() + 10 * 60 * 1000),
    otpAttempts: 0,
    trustedDevices: [],
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function activeSession(overrides = {}) {
  return {
    _id: 'session-old',
    user: 'user-123',
    businessId: 'business-456',
    branch: 'Main',
    tokenHash: 'old-hash',
    familyId: 'family-1',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    revokedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.JWT_SECRET = 'refresh-test-jwt-secret';
  process.env.JWT_EXPIRE = '15m';
  delete process.env.REFRESH_COOKIE_SAMESITE;
  delete process.env.REFRESH_TOKEN_TTL_DAYS;
  RefreshSession.create.mockResolvedValue({ _id: 'rs-new' });
  RefreshSession.findOne.mockResolvedValue(null);
  RefreshSession.findOneAndUpdate.mockResolvedValue({ _id: 'session-old' });
  RefreshSession.updateOne.mockResolvedValue({ acknowledged: true });
  RefreshSession.updateMany.mockResolvedValue({ acknowledged: true });
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(null),
  });
});

describe('refresh cookie issuance on full authentication', () => {
  it('sets HttpOnly refresh cookie on /verify-otp and stores only SHA-256 hash in DB', async () => {
    const app = buildApp();
    const user = buildUser();
    User.findOne.mockResolvedValueOnce(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    const { line, token } = extractCookie(res, 'duka_refresh_token');
    expect(line).toBeDefined();
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Path=/api/auth');
    expect(line).toContain('SameSite=Strict');
    expect(line).toContain('Max-Age=604800');
    expect(token).toBeTruthy();
    expect(token.length).toBeGreaterThanOrEqual(20);

    expect(RefreshSession.create).toHaveBeenCalledTimes(1);
    const createArg = RefreshSession.create.mock.calls[0][0];
    expect(createArg.tokenHash).toBe(sha256(token));
    expect(createArg.token).toBeUndefined();
    expect(JSON.stringify(createArg)).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(createArg.familyId).toEqual(expect.any(String));

    const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
    expect(decoded.id).toBe(user._id);
    expect(decoded.exp - decoded.iat).toBe(15 * 60);
  });

  it('sets refresh cookie on trusted-device login without changing the JSON envelope', async () => {
    const app = buildApp();
    const deviceToken = 'trusted-device-raw-token-1234567890';
    const user = buildUser({
      otpHash: undefined,
      otpExpires: undefined,
      matchPassword: jest.fn().mockResolvedValue(true),
      trustedDevices: [{
        tokenHash: sha256(deviceToken),
        expiresAt: new Date(Date.now() + 5 * 24 * 3600 * 1000),
        lastUsedAt: new Date(),
      }],
    });
    User.findOne.mockResolvedValueOnce(user);

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', `duka_trusted_device=${deviceToken}`)
      .send({ email: user.email, password: 'password123' });

    expect(res.status).toBe(200);
    expect(res.body.trustedDevice).toBe(true);
    expect(res.body.token).toBeTruthy();
    const { token } = extractCookie(res, 'duka_refresh_token');
    expect(token).toBeTruthy();
    expect(res.body.refreshToken).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(RefreshSession.create.mock.calls[0][0].tokenHash).toBe(sha256(token));
  });

  it('requires email verification on /signup without issuing a session', async () => {
    const app = buildApp();
    User.findOne.mockResolvedValueOnce(null);
    const created = buildUser({
      businessId: undefined,
      _id: 'new-admin',
      emailVerified: false,
    });
    User.create.mockResolvedValueOnce(created);

    const res = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Jane', email: 'jane@example.com', password: 'password123', businessName: 'Duka' });

    expect(res.status).toBe(201);
    expect(res.body.verificationRequired).toBe(true);
    expect(res.body.token).toBeUndefined();
    expect(res.body.refreshToken).toBeUndefined();
    expect(extractCookie(res, 'duka_refresh_token').token).toBeUndefined();
    expect(RefreshSession.create).not.toHaveBeenCalled();
    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      emailVerified: false,
      otpAttempts: 0,
    }));
  });

  it('sets refresh cookie on /verify-signup when a valid signup code is confirmed', async () => {
    const app = buildApp();
    const user = buildUser({
      businessId: undefined,
      _id: 'new-admin',
      emailVerified: false,
      otpHash: sha256('123456'),
      otpExpires: new Date(Date.now() + 10 * 60 * 1000),
    });
    User.findOne.mockResolvedValueOnce(user);

    const res = await request(app)
      .post('/api/auth/verify-signup')
      .send({ email: user.email, otp: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.refreshToken).toBeUndefined();
    expect(user.emailVerified).toBe(true);
    expect(user.otpHash).toBeUndefined();
    expect(user.save).toHaveBeenCalled();
    const { token } = extractCookie(res, 'duka_refresh_token');
    expect(token).toBeTruthy();
    expect(RefreshSession.create).toHaveBeenCalledTimes(1);
    expect(RefreshSession.create.mock.calls[0][0].businessId).toBeNull();
  });

  it('honors lowercase normalized SameSite config and TTL env', async () => {
    process.env.REFRESH_COOKIE_SAMESITE = 'LAX';
    process.env.REFRESH_TOKEN_TTL_DAYS = '2';
    const app = buildApp();
    const user = buildUser({ otpHash: sha256('123456') });
    User.findOne.mockResolvedValueOnce(user);

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email: user.email, otp: '123456' });

    const { line } = extractCookie(res, 'duka_refresh_token');
    expect(line).toContain('SameSite=Lax');
    expect(line).toContain('Max-Age=172800');
  });
});

describe('POST /api/auth/refresh rotation and reuse detection', () => {
  it('returns 401 and clears cookie when no refresh cookie is present (even with empty non-JSON body)', async () => {
    const app = buildApp();
    const res = await request(app).post('/api/auth/refresh');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: 'Not authorized, no refresh token' });
    const { line } = extractCookie(res, 'duka_refresh_token');
    expect(line).toContain('Expires=Thu, 01 Jan 1970');
    expect(RefreshSession.findOne).not.toHaveBeenCalled();
  });

  it('rejects malformed token format before hitting the database', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', 'duka_refresh_token=short');

    expect(res.status).toBe(401);
    expect(RefreshSession.findOne).not.toHaveBeenCalled();
  });

  it('rotates a valid session atomically, revokes old hash with replacedByHash, and returns fresh JWT payload', async () => {
    const app = buildApp();
    const rawOldToken = crypto.randomBytes(32).toString('base64url');
    const session = activeSession({ tokenHash: sha256(rawOldToken) });
    RefreshSession.findOne.mockResolvedValueOnce(session);
    RefreshSession.findOneAndUpdate.mockResolvedValueOnce({ ...session, revokedAt: new Date() });
    const user = buildUser({ otpHash: undefined });
    User.findById.mockResolvedValueOnce(user);

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawOldToken}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body._id).toBe(user._id);
    expect(res.body.email).toBe(user.email);
    expect(res.body.role).toBe(user.role);
    expect(RefreshSession.findOne).toHaveBeenCalledWith({ tokenHash: sha256(rawOldToken) });

    const { line, token: rawNewToken } = extractCookie(res, 'duka_refresh_token');
    expect(rawNewToken).toBeTruthy();
    expect(rawNewToken).not.toBe(rawOldToken);
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Path=/api/auth');

    expect(RefreshSession.findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [claimFilter, claimUpdate, claimOpts] = RefreshSession.findOneAndUpdate.mock.calls[0];
    expect(claimFilter).toEqual({ _id: session._id, revokedAt: null });
    expect(claimOpts).toEqual({ new: true });
    expect(claimUpdate.$set.replacedByHash).toBe(sha256(rawNewToken));
    expect(claimUpdate.$set.revokedAt).toBeInstanceOf(Date);

    expect(RefreshSession.create).toHaveBeenCalledTimes(1);
    const successorArg = RefreshSession.create.mock.calls[0][0];
    expect(successorArg.familyId).toBe('family-1');
    expect(successorArg.tokenHash).toBe(sha256(rawNewToken));
    expect(JSON.stringify(successorArg)).not.toContain(rawNewToken);
    expect(JSON.stringify(res.body)).not.toContain(rawNewToken);
  });

  it('detects reuse of an already-revoked token and revokes the entire family', async () => {
    const app = buildApp();
    const rawOldToken = crypto.randomBytes(32).toString('base64url');
    RefreshSession.findOne.mockResolvedValueOnce(
      activeSession({ tokenHash: sha256(rawOldToken), revokedAt: new Date(Date.now() - 1000), familyId: 'fam-reuse' })
    );

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawOldToken}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Session reuse detected/i);
    expect(RefreshSession.updateMany).toHaveBeenCalledTimes(1);
    const [filter, update] = RefreshSession.updateMany.mock.calls[0];
    expect(filter).toEqual({ familyId: 'fam-reuse' });
    expect(update.$set.revokedReason).toBe('reuse_detected');
    expect(update.$set.revokedAt).toBeInstanceOf(Date);
    expect(RefreshSession.create).not.toHaveBeenCalled();
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('handles concurrent rotation race (findOneAndUpdate returns null) safely with 401 and family revocation', async () => {
    const app = buildApp();
    const rawOldToken = crypto.randomBytes(32).toString('base64url');
    const session = activeSession({ tokenHash: sha256(rawOldToken), familyId: 'fam-race' });
    RefreshSession.findOne.mockResolvedValueOnce(session);
    RefreshSession.findOneAndUpdate.mockResolvedValueOnce(null);
    User.findById.mockResolvedValueOnce(buildUser());

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawOldToken}`);

    expect(res.status).toBe(401);
    expect(RefreshSession.updateMany).toHaveBeenCalledWith(
      { familyId: 'fam-race' },
      { $set: { revokedAt: expect.any(Date), revokedReason: 'reuse_detected' } }
    );
    expect(RefreshSession.create).not.toHaveBeenCalled();
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('rejects expired sessions with 401 and clears cookie', async () => {
    const app = buildApp();
    const rawToken = crypto.randomBytes(32).toString('base64url');
    RefreshSession.findOne.mockResolvedValueOnce(
      activeSession({ tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() - 1000) })
    );

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawToken}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid or expired refresh session');
    expect(RefreshSession.findOneAndUpdate).not.toHaveBeenCalled();
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('rejects inactive or deleted users with 401 without rotating', async () => {
    const app = buildApp();
    const rawToken = crypto.randomBytes(32).toString('base64url');
    RefreshSession.findOne.mockResolvedValueOnce(activeSession());
    User.findById.mockResolvedValueOnce(buildUser({ isActive: false }));

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawToken}`);

    expect(res.status).toBe(401);
    expect(RefreshSession.findOneAndUpdate).not.toHaveBeenCalled();
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('propagates unexpected DB failures to error middleware instead of returning 401', async () => {
    const app = buildApp();
    const rawToken = crypto.randomBytes(32).toString('base64url');
    RefreshSession.findOne.mockRejectedValueOnce(new Error('MongoDB unavailable'));

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${rawToken}`);

    expect(res.status).toBe(500);
    expect(res.body.message).toBe('MongoDB unavailable');
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the presented session, clears cookie, and returns 200', async () => {
    const app = buildApp();
    const rawToken = crypto.randomBytes(32).toString('base64url');

    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `duka_refresh_token=${rawToken}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Logged out' });
    expect(RefreshSession.updateOne).toHaveBeenCalledWith(
      { tokenHash: sha256(rawToken), revokedAt: null },
      { $set: { revokedAt: expect.any(Date), revokedReason: 'logout' } }
    );
    const { line } = extractCookie(res, 'duka_refresh_token');
    expect(line).toContain('Path=/api/auth');
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('is idempotent without a cookie and strips unexpected body fields without 422', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/auth/logout')
      .send({ anything: 'goes' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Logged out' });
    expect(RefreshSession.updateOne).not.toHaveBeenCalled();
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('still clears cookie and returns 200 if revocation DB call fails', async () => {
    const app = buildApp();
    RefreshSession.updateOne.mockRejectedValueOnce(new Error('DB write failed'));
    const rawToken = crypto.randomBytes(32).toString('base64url');

    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `duka_refresh_token=${rawToken}`);

    expect(res.status).toBe(200);
    expect(extractCookie(res, 'duka_refresh_token').line).toContain('Expires=Thu, 01 Jan 1970');
  });
});

describe('users route tenant scoping and manager RBAC', () => {
  const manager = {
    _id: 'manager-1',
    businessId: 'biz-1',
    role: 'manager',
    branch: 'Main',
    isActive: true,
  };

  it('manager cannot create an admin user (403)', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/users')
      .set('x-test-user', JSON.stringify(manager))
      .send({ name: 'Evil', email: 'evil@example.com', password: 'password123', role: 'admin' });

    expect(res.status).toBe(403);
    expect(User.create).not.toHaveBeenCalled();
  });

  it('manager cannot assign a branch outside their own branch (403)', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/users')
      .set('x-test-user', JSON.stringify(manager))
      .send({ name: 'Cashier', email: 'cashier@example.com', password: 'password123', branch: 'Westlands' });

    expect(res.status).toBe(403);
    expect(User.create).not.toHaveBeenCalled();
  });

  it('manager cannot promote an existing user to admin or modify an admin account (403)', async () => {
    const app = buildApp();
    const target = {
      _id: 'user-target',
      role: 'cashier',
      branch: 'Main',
      isActive: true,
      save: jest.fn(),
    };
    User.findOne.mockResolvedValueOnce(target);

    const promoteRes = await request(app)
      .put('/api/users/user-target')
      .set('x-test-user', JSON.stringify(manager))
      .send({ role: 'admin' });
    expect(promoteRes.status).toBe(403);
    expect(target.save).not.toHaveBeenCalled();

    User.findOne.mockResolvedValueOnce({ ...target, role: 'admin' });
    const editAdminRes = await request(app)
      .put('/api/users/admin-target')
      .set('x-test-user', JSON.stringify(manager))
      .send({ name: 'Changed' });
    expect(editAdminRes.status).toBe(403);
  });

  it('strips businessId override from body and uses manager tenant on valid create', async () => {
    const app = buildApp();
    User.findOne.mockResolvedValueOnce(null);
    User.create.mockImplementationOnce(async (doc) => ({ ...doc, _id: 'created-1', isActive: true }));

    const res = await request(app)
      .post('/api/users')
      .set('x-test-user', JSON.stringify(manager))
      .send({
        name: 'Cashier',
        email: 'CASHIER@example.com',
        password: 'password123',
        branch: 'Main',
        businessId: 'attacker-business',
        role: 'cashier',
      });

    expect(res.status).toBe(201);
    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      businessId: 'biz-1',
      branch: 'Main',
      role: 'cashier',
      email: 'cashier@example.com',
    }));
    expect(User.create.mock.calls[0][0].businessId).not.toBe('attacker-business');
  });

  it('rejects invalid users payload with 422 and parses isActive boolish safely (never coercing "false" to true)', async () => {
    const app = buildApp();
    const invalid = await request(app)
      .post('/api/users')
      .set('x-test-user', JSON.stringify({ ...manager, role: 'admin' }))
      .send({ name: '', email: 'not-email', password: '1' });
    expect(invalid.status).toBe(422);

    const target = {
      _id: 'u1',
      role: 'cashier',
      branch: 'Main',
      isActive: true,
      save: jest.fn().mockImplementation(function () { return Promise.resolve(this); }),
    };
    User.findOne.mockResolvedValueOnce(target);
    const updateRes = await request(app)
      .put('/api/users/u1')
      .set('x-test-user', JSON.stringify({ ...manager, role: 'admin' }))
      .send({ isActive: 'false' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.isActive).toBe(false);
    expect(target.isActive).toBe(false);
  });

  it('GET /users excludes password/OTP/token fields and scopes tenant + manager branch', async () => {
    const app = buildApp();
    const selectMock = jest.fn().mockReturnThis();
    const sortMock = jest.fn().mockResolvedValue([{ _id: 'u1', name: 'A' }]);
    User.find.mockReturnValue({ select: selectMock, sort: sortMock });

    const adminRes = await request(app)
      .get('/api/users')
      .set('x-test-user', JSON.stringify({ _id: 'admin-1', role: 'admin', businessId: 'biz-1', branch: 'Main' }));
    expect(adminRes.status).toBe(200);
    expect(User.find).toHaveBeenLastCalledWith({ businessId: 'biz-1' });
    expect(selectMock).toHaveBeenLastCalledWith(
      '-password -otpHash -passwordResetToken -passwordResetExpires -trustedDevices'
    );

    const mgrRes = await request(app)
      .get('/api/users')
      .set('x-test-user', JSON.stringify(manager));
    expect(mgrRes.status).toBe(200);
    expect(User.find).toHaveBeenLastCalledWith({ businessId: 'biz-1', branch: 'Main' });
  });
});
