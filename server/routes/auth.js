const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');
const { body } = require('express-validator');
const { z } = require('zod');
const User = require('../models/User');
const BusinessSetting = require('../models/BusinessSetting');
const RefreshSession = require('../models/RefreshSession');
const { protect, adminOnly } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const { validateBody } = require('../middleware/zodValidate');
const validate = require('../middleware/validate');
const logger = require('../utils/logger');
const { isProduction } = require('../config/runtime');
const { ROLE_KEYS, resolvePermissions } = require('../config/roles');
const { PLAN_DEFINITIONS } = require('../config/subscriptions');
const { businessFilter, businessIdOf } = require('../utils/tenant');
const { ensureBranchRecord } = require('../utils/branches');

const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const generateOtp = () => String(crypto.randomInt(100000, 1000000));
const TRUSTED_DEVICE_COOKIE = 'duka_trusted_device';
const TRUSTED_DEVICE_DAYS = 30;
const TRUSTED_DEVICE_MS = TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_NAME = 'duka_refresh_token';
const refreshTokenTtlMs = () => (Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7) * 24 * 3600 * 1000;

const refreshSameSite = () => {
  const value = String(process.env.REFRESH_COOKIE_SAMESITE || 'strict').toLowerCase();
  return ['strict', 'lax', 'none'].includes(value) ? value : 'strict';
};

const refreshCookieBaseOptions = () => {
  const sameSite = refreshSameSite();
  return {
    httpOnly: true,
    sameSite,
    secure: isProduction() || sameSite === 'none',
    path: '/api/auth',
  };
};

const refreshCookieOptions = () => ({
  ...refreshCookieBaseOptions(),
  maxAge: refreshTokenTtlMs(),
});

const trustedCookieOptions = () => ({
  httpOnly: true,
  secure: isProduction(),
  sameSite: isProduction() ? 'none' : 'lax',
  path: '/api/auth',
  maxAge: TRUSTED_DEVICE_MS,
});

const readCookie = (req, name) => {
  const header = req && req.headers ? req.headers.cookie : '';
  if (!header || typeof header !== 'string') return '';
  for (const part of header.split(';')) {
    const entry = part.trim();
    const eq = entry.indexOf('=');
    if (eq <= 0 || entry.slice(0, eq).trim() !== name) continue;
    const rawValue = entry.slice(eq + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return '';
};

const clearTrustedDeviceCookie = (res) => res.clearCookie(TRUSTED_DEVICE_COOKIE, {
  httpOnly: true,
  secure: isProduction(),
  sameSite: isProduction() ? 'none' : 'lax',
  path: '/api/auth',
});

const setRefreshCookie = (res, token) =>
  res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions());

const clearRefreshCookie = (res) =>
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieBaseOptions());

// Raw token is set only on the HttpOnly cookie; callers never put it in JSON.
const issueRefreshSession = async (user, familyId, req, res, rawToken) => {
  const token = rawToken || crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  await RefreshSession.create({
    user: user._id,
    businessId: user.businessId || null,
    branch: user.branch || '',
    tokenHash,
    familyId: familyId || crypto.randomUUID(),
    expiresAt: new Date(Date.now() + refreshTokenTtlMs()),
  });
  setRefreshCookie(res, token);
  return token;
};

const loginPayload = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  branch: user.branch,
  avatar: user.avatar,
  setupComplete: user.setupComplete === true,
  permissions: resolvePermissions(user.role, user.permissions),
  token: generateToken(user._id),
});

const generateToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '15m' });

// ── Email transporter ─────────────────────────────────────────────────────────
const smtpPort = Number(process.env.EMAIL_PORT) || 587;
const smtpSecure = process.env.EMAIL_SECURE
  ? process.env.EMAIL_SECURE === 'true'
  : smtpPort === 465;

const transporter = nodemailer.createTransport({
  host:   process.env.EMAIL_HOST || 'smtp.gmail.com',
  port:   smtpPort,
  secure: smtpSecure,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 20000,
  // Only disable cert check in development
  ...(!isProduction() && {
    tls: { rejectUnauthorized: false },
  }),
});

let mailTransportReady = false;

const ensureMailTransport = async () => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error('SMTP credentials are not configured');
  }

  if (!mailTransportReady && typeof transporter.verify === 'function') {
    await transporter.verify();
    mailTransportReady = true;
  }
};

const sendOTP = async (email, otp, name, purpose = 'login') => {
  const isSignup = purpose === 'signup';
  await ensureMailTransport();
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to:      email,
    subject: isSignup ? 'Duka POS — Verify Your Email' : 'Duka POS — Your Login Code',
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:0 auto;padding:32px;background:#f8f9fa;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <div style="width:56px;height:56px;background:#087F5B;border-radius:14px;display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px;">
            <span style="color:white;font-size:28px;">🏪</span>
          </div>
          <h1 style="color:#191c1e;font-size:22px;margin:0;">Duka POS</h1>
        </div>
        <div style="background:white;border-radius:12px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,0.07);">
          <p style="color:#444651;margin-top:0;">Hi <strong>${name}</strong>,</p>
          <p style="color:#444651;">${isSignup ? 'Your email verification code is:' : 'Your login verification code is:'}</p>
          <div style="text-align:center;margin:24px 0;">
            <span style="font-size:40px;font-weight:900;letter-spacing:12px;color:#087F5B;font-family:monospace;">${otp}</span>
          </div>
          <p style="color:#757682;font-size:13px;">This code expires in <strong>10 minutes</strong>. Do not share it with anyone.</p>
          <hr style="border:none;border-top:1px solid #e0e3e5;margin:20px 0;" />
          <p style="color:#9ca3af;font-size:12px;margin:0;">If you didn't request this, you can safely ignore this email.</p>
        </div>
        <p style="text-align:center;color:#9ca3af;font-size:12px;margin-top:16px;">© ${new Date().getFullYear()} Duka POS</p>
      </div>`,
  });
};

const sendPasswordReset = async (email, name, resetUrl) => {
  await ensureMailTransport();
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to:      email,
    subject: 'Duka POS — Password Reset Request',
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:0 auto;padding:32px;background:#f8f9fa;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="color:#191c1e;font-size:22px;margin:0;">Duka POS</h1>
        </div>
        <div style="background:white;border-radius:12px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,0.07);">
          <p style="color:#444651;margin-top:0;">Hi <strong>${name}</strong>,</p>
          <p style="color:#444651;">You requested a password reset. Click the button below to set a new password:</p>
          <div style="text-align:center;margin:28px 0;">
            <a href="${resetUrl}" style="background:#087F5B;color:white;padding:14px 28px;border-radius:10px;text-decoration:none;font-weight:600;font-size:15px;">Reset Password</a>
          </div>
          <p style="color:#757682;font-size:13px;">This link expires in <strong>1 hour</strong>. If you didn't request a reset, ignore this email.</p>
        </div>
      </div>`,
  });
};

// ── POST /api/auth/login — step 1: validate credentials, send OTP ─────────────
router.post(
  '/login',
  authLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('A valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  validate,
  async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const { password } = req.body;

      const user = await User.findOne({ email });
      if (!user) {
        return res.status(404).json({ message: 'No account found for that email' });
      }

      const passwordMatches = await user.matchPassword(password);
      if (!passwordMatches) {
        return res.status(401).json({ message: 'Incorrect password' });
      }

      if (!user.isActive)
        return res.status(403).json({ message: 'Account is deactivated. Contact admin.' });

      const deviceToken = readCookie(req, TRUSTED_DEVICE_COOKIE);
      const now = new Date();
      user.trustedDevices = (user.trustedDevices || []).filter(device => device.expiresAt > now);
      const trustedDevice = user.emailVerified !== false && deviceToken && user.trustedDevices.find(device =>
        device.tokenHash === hashOtp(deviceToken) && device.expiresAt > now
      );
      if (trustedDevice) {
        trustedDevice.lastUsedAt = now;
        await user.save();
        await issueRefreshSession(user, undefined, req, res);
        return res.json({ ...loginPayload(user), trustedDevice: true });
      }
      if (deviceToken) clearTrustedDeviceCookie(res);

      const otp = generateOtp();
      user.otpHash    = hashOtp(otp);
      user.otpAttempts = 0;
      user.otpExpires  = new Date(Date.now() + 10 * 60 * 1000);
      await user.save();

      try {
        await sendOTP(email, otp, user.name, user.emailVerified === false ? 'signup' : 'login');
      } catch (mailErr) {
        user.otpHash = undefined;
        user.otpAttempts = 0;
        user.otpExpires = undefined;
        await user.save();
        logger.error(`Email send failed for ${email}: ${mailErr.message}`);
        return res.status(503).json({
          message: 'Unable to send OTP email right now. Please try again.',
        });
      }

      res.json({
        otpSent: true,
        email,
        name: user.name,
        role: user.role,
        message: !isProduction()
          ? 'Verification code generated (dev mode)'
          : `Verification code sent to ${email}`,
        ...(!isProduction() && { devOtp: otp }),
      });
    } catch (error) {
      logger.error(`Login error: ${error.message}`);
      res.status(500).json({ message: 'Server error during login' });
    }
  }
);

const sessionBodySchema = z.object({}).strip();

// ── POST /api/auth/refresh — rotate opaque refresh cookie & issue access JWT ──
router.post('/refresh', validateBody(sessionBodySchema), async (req, res, next) => {
  try {
    const rawToken = readCookie(req, REFRESH_COOKIE_NAME);
    if (!rawToken) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Not authorized, no refresh token' });
    }
    if (rawToken.length < 20 || rawToken.length > 200 || !/^[A-Za-z0-9_-]+$/.test(rawToken)) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Invalid or expired refresh session' });
    }

    const tokenHash = hashToken(rawToken);
    const session = await RefreshSession.findOne({ tokenHash });

    if (session && session.revokedAt) {
      await RefreshSession.updateMany(
        { familyId: session.familyId },
        { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } }
      );
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Session reuse detected. Please log in again.' });
    }

    if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Invalid or expired refresh session' });
    }

    const user = await User.findById(session.user);
    if (!user || !user.isActive) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Invalid or expired refresh session' });
    }

    const nextRawToken = crypto.randomBytes(32).toString('base64url');
    const nextHash = hashToken(nextRawToken);
    const claimed = await RefreshSession.findOneAndUpdate(
      { _id: session._id, revokedAt: null },
      { $set: { revokedAt: new Date(), replacedByHash: nextHash } },
      { new: true }
    );

    if (!claimed) {
      await RefreshSession.updateMany(
        { familyId: session.familyId },
        { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } }
      );
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Session reuse detected. Please log in again.' });
    }

    await issueRefreshSession(user, session.familyId, req, res, nextRawToken);
    return res.json(loginPayload(user));
  } catch (error) {
    return next(error);
  }
});

// ── POST /api/auth/logout — idempotent refresh session revocation ─────────────
router.post('/logout', validateBody(sessionBodySchema), async (req, res) => {
  const rawToken = readCookie(req, REFRESH_COOKIE_NAME);
  if (rawToken) {
    try {
      await RefreshSession.updateOne(
        { tokenHash: hashToken(rawToken), revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'logout' } }
      );
    } catch (error) {
      logger.warn(`Logout session revocation failed: ${error.message}`);
    }
  }
  clearRefreshCookie(res);
  return res.status(200).json({ message: 'Logged out' });
});

// ── POST /api/auth/verify-otp — step 2: verify OTP, return JWT ───────────────
router.post(
  '/verify-otp',
  authLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('otp').isLength({ min: 6, max: 6 }).isNumeric().withMessage('OTP must be 6 digits'),
  ],
  validate,
  async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const { otp } = req.body;
      const rememberDevice = req.body.rememberDevice === true;

      const user = await User.findOne({ email });
      if (!user)
        return res.status(404).json({ message: 'User not found' });

      if (!user.otpHash || !user.otpExpires)
        return res.status(400).json({ message: 'No OTP requested. Please log in again.' });

      if (new Date() > user.otpExpires)
        return res.status(400).json({ message: 'Code has expired. Please log in again.' });

      if (user.otpAttempts >= 5) {
        return res.status(429).json({ message: 'Too many incorrect codes. Please log in again.' });
      }

      if (user.otpHash !== hashOtp(String(otp).trim())) {
        user.otpAttempts += 1;
        await user.save();
        return res.status(401).json({ message: 'Incorrect code. Please try again.' });
      }

      user.otpHash     = undefined;
      user.otpAttempts = 0;
      user.otpExpires  = undefined;
      user.emailVerified = true;
      if (rememberDevice) {
        const token = crypto.randomBytes(32).toString('base64url');
        const now = new Date();
        user.trustedDevices = (user.trustedDevices || []).filter(device => device.expiresAt > now);
        user.trustedDevices.push({
          tokenHash: hashOtp(token),
          createdAt: now,
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + TRUSTED_DEVICE_MS),
        });
        user.trustedDevices = user.trustedDevices.slice(-10);
        res.cookie(TRUSTED_DEVICE_COOKIE, token, trustedCookieOptions());
      } else {
        clearTrustedDeviceCookie(res);
      }
      await user.save();
      await issueRefreshSession(user, undefined, req, res);

      res.json(loginPayload(user));
    } catch (error) {
      logger.error(`OTP verify error: ${error.message}`);
      res.status(500).json({ message: 'Server error during verification' });
    }
  }
);

// ── POST /api/auth/resend-otp ─────────────────────────────────────────────────
router.post(
  '/resend-otp',
  authLimiter,
  [body('email').isEmail().normalizeEmail().withMessage('Valid email required')],
  validate,
  async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const user = await User.findOne({ email });
      if (!user) return res.status(404).json({ message: 'User not found' });

      const otp = generateOtp();
      user.otpHash     = hashOtp(otp);
      user.otpAttempts = 0;
      user.otpExpires  = new Date(Date.now() + 10 * 60 * 1000);
      await user.save();

      try {
        await sendOTP(email, otp, user.name, user.emailVerified === false ? 'signup' : 'login');
      } catch (mailErr) {
        user.otpHash = undefined;
        user.otpAttempts = 0;
        user.otpExpires = undefined;
        await user.save();
        logger.error(`Resend email failed for ${email}: ${mailErr.message}`);
        return res.status(503).json({
          message: 'Unable to resend OTP email right now. Please try again.',
        });
      }

      res.json({
        message: user.emailVerified === false ? 'Verification code sent' : 'New code sent',
        ...(!isProduction() && { devOtp: otp }),
      });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

router.post('/forget-device', protect, async (req, res) => {
  try {
    const token = readCookie(req, TRUSTED_DEVICE_COOKIE);
    const user = await User.findById(req.user._id);
    if (user && token) {
      user.trustedDevices = (user.trustedDevices || []).filter(device => device.tokenHash !== hashOtp(token));
      await user.save();
    }
    clearTrustedDeviceCookie(res);
    res.json({ message: 'This device will need a verification code next time you sign in.' });
  } catch (error) {
    res.status(500).json({ message: 'Unable to forget this device right now.' });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get('/me', protect, async (req, res) => {
  res.json(req.user);
});

// ── POST /api/auth/signup — public: starts a new workspace signup and emails a code ──
router.post(
  '/signup',
  authLimiter,
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('businessName').optional().trim(),
    body('plan').optional().isIn(Object.keys(PLAN_DEFINITIONS)).withMessage('Invalid plan'),
    body('billingCycle').optional().isIn(['monthly', 'yearly']).withMessage('Invalid billing cycle'),
  ],
  validate,
  async (req, res) => {
    try {
      const { name, email, password, businessName } = req.body;
      const selectedPlan = PLAN_DEFINITIONS[req.body.plan] ? req.body.plan : null;
      const selectedBillingCycle = req.body.billingCycle === 'yearly' ? 'yearly' : 'monthly';

      const exists = await User.findOne({ email });
      if (exists) return res.status(400).json({ message: 'An account with that email already exists.' });

      const businessId = new mongoose.Types.ObjectId();
      const branch = businessName ? `${businessName} Main Branch` : 'Main Branch';
      const otp = generateOtp();

      const user = await User.create({
        businessId,
        name,
        email,
        password,
        role: 'admin',
        branch,
        setupComplete: false,
        emailVerified: false,
        otpHash: hashOtp(otp),
        otpAttempts: 0,
        otpExpires: new Date(Date.now() + 10 * 60 * 1000),
      });

      try {
        await sendOTP(email, otp, name, 'signup');
      } catch (mailErr) {
        try {
          await User.deleteOne({ _id: user._id });
        } catch (cleanupErr) {
          logger.warn(`Unverified signup cleanup failed for ${email}: ${cleanupErr.message}`);
        }
        logger.error(`Verification email send failed for ${email}: ${mailErr.message}`);
        return res.status(503).json({
          message: 'Unable to send verification email right now. Please try again.',
        });
      }

      try {
        await BusinessSetting.create({
          businessId,
          branch,
          ...(businessName ? { name: businessName } : {}),
          ...(selectedPlan ? {
            subscriptionPlan: selectedPlan,
            subscriptionBillingCycle: selectedBillingCycle,
          } : {}),
        });
      } catch (err) {
        logger.warn(`Default settings creation failed during signup: ${err.message}`);
      }

      res.status(201).json({
        verificationRequired: true,
        email,
        name: user.name,
        ...(selectedPlan ? { plan: selectedPlan, billingCycle: selectedBillingCycle } : {}),
        message: !isProduction()
          ? 'Verification code generated (dev mode)'
          : `Verification code sent to ${email}`,
        ...(!isProduction() && { devOtp: otp }),
      });
    } catch (error) {
      logger.error(`Signup error: ${error.message}`);
      res.status(500).json({ message: 'Server error during signup.' });
    }
  }
);

// ── POST /api/auth/verify-signup — confirm signup email and issue session ─────
router.post(
  '/verify-signup',
  authLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('otp').isLength({ min: 6, max: 6 }).isNumeric().withMessage('OTP must be 6 digits'),
  ],
  validate,
  async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const { otp } = req.body;

      const user = await User.findOne({ email });
      if (!user) return res.status(404).json({ message: 'User not found' });
      if (user.emailVerified === true) {
        return res.status(400).json({ message: 'Email is already verified. Please sign in.' });
      }
      if (!user.isActive) {
        return res.status(403).json({ message: 'Account is deactivated. Contact admin.' });
      }
      if (!user.otpHash || !user.otpExpires) {
        return res.status(400).json({ message: 'No verification code requested. Please sign up again.' });
      }
      if (new Date() > user.otpExpires) {
        return res.status(400).json({ message: 'Code has expired. Request a new one.' });
      }
      if (user.otpAttempts >= 5) {
        return res.status(429).json({ message: 'Too many incorrect codes. Request a new one.' });
      }
      if (user.otpHash !== hashOtp(String(otp).trim())) {
        user.otpAttempts += 1;
        await user.save();
        return res.status(401).json({ message: 'Incorrect code. Please try again.' });
      }

      user.otpHash = undefined;
      user.otpAttempts = 0;
      user.otpExpires = undefined;
      user.emailVerified = true;
      await user.save();
      await issueRefreshSession(user, undefined, req, res);

      res.json(loginPayload(user));
    } catch (error) {
      logger.error(`Signup verification error: ${error.message}`);
      res.status(500).json({ message: 'Server error during verification' });
    }
  }
);

// ── POST /api/auth/register — admin/manager only ─────────────────────────────
router.post(
  '/register',
  protect,
  adminOnly,
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('role').isIn(ROLE_KEYS).withMessage('Invalid role'),
  ],
  validate,
  async (req, res) => {
    try {
      const { name, email, password, role, branch } = req.body;
      if (req.user.role === 'manager') {
        if (role === 'admin') {
          return res.status(403).json({ message: 'Managers cannot create admin accounts' });
        }
        if (req.user.branch && branch && branch !== req.user.branch) {
          return res.status(403).json({ message: 'Managers can only assign users to their own branch' });
        }
      }
      const exists = await User.findOne({ email });
      if (exists) return res.status(400).json({ message: 'User already exists' });

      const user = await User.create({
        name,
        email,
        password,
        role,
        permissions: resolvePermissions(role),
        branch: branch || req.user.branch,
        businessId: businessIdOf(req.user),
      });
      res.status(201).json({
        _id: user._id, name: user.name, email: user.email,
        role: user.role, branch: user.branch,
        permissions: resolvePermissions(role),
        token: generateToken(user._id),
      });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// ── POST /api/auth/forgot-password ────────────────────────────────────────────
router.post(
  '/forgot-password',
  authLimiter,
  [body('email').isEmail().normalizeEmail().withMessage('Valid email is required')],
  validate,
  async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const user = await User.findOne({ email });
      // Always respond 200 — don't reveal whether email exists (prevents user enumeration)
      if (!user) return res.json({ message: 'If that email exists, a reset link has been sent.' });

      // Generate a cryptographically secure reset token
      const resetToken = crypto.randomBytes(32).toString('hex');
      user.passwordResetToken   = crypto.createHash('sha256').update(resetToken).digest('hex');
      user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      await user.save();

      const resetUrl = `${process.env.CLIENT_URL || 'http://localhost:5173'}/reset-password/${resetToken}`;
      try {
        await sendPasswordReset(user.email, user.name, resetUrl);
      } catch (mailErr) {
        logger.warn(`Password reset email failed: ${mailErr.message}`);
        user.passwordResetToken   = undefined;
        user.passwordResetExpires = undefined;
        await user.save();
        return res.status(500).json({ message: 'Failed to send reset email. Please try again.' });
      }

      res.json({ message: 'If that email exists, a reset link has been sent.' });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// ── POST /api/auth/reset-password/:token ──────────────────────────────────────
router.post(
  '/reset-password/:token',
  authLimiter,
  [body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')],
  validate,
  async (req, res) => {
    try {
      const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
      const user = await User.findOne({
        passwordResetToken:   hashedToken,
        passwordResetExpires: { $gt: new Date() },
      });

      if (!user) return res.status(400).json({ message: 'Reset token is invalid or has expired.' });

      user.password             = req.body.password;
      user.passwordResetToken   = undefined;
      user.passwordResetExpires = undefined;
      user.trustedDevices = [];
      await user.save();

      res.json({ message: 'Password reset successful. You can now log in.' });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// ── POST /api/auth/verify-manager ────────────────────────────────────────────
router.post('/verify-manager', protect, authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const { password } = req.body;
    if (!email || !password)
      return res.status(400).json({ message: 'Email and password required' });

    const user = await User.findOne(businessFilter(req.user, { email, isActive: true }));
    if (!user || !(await user.matchPassword(password)))
      return res.status(401).json({ message: 'Invalid credentials' });

    if (user.role !== 'admin' && user.role !== 'manager')
      return res.status(403).json({ message: 'Override rejected: Admin or Manager only' });

    // Short-lived signed proof that a manager approved an action on this request.
    const overrideToken = jwt.sign(
      {
        purpose: 'manager-override',
        managerId: String(user._id),
        businessId: businessIdOf(req.user) ? String(businessIdOf(req.user)) : null,
        branch: req.user.branch,
      },
      process.env.JWT_SECRET,
      { expiresIn: '5m' }
    );

    res.json({ success: true, message: 'Override approved', managerName: user.name, overrideToken });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// ── PUT /api/auth/profile ─────────────────────────────────────────────────────
router.put(
  '/profile',
  protect,
  [
    body('name').optional().trim().notEmpty().withMessage('Name cannot be empty'),
    body('email').optional().isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password').optional().isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  validate,
  async (req, res) => {
    try {
      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ message: 'User not found' });

      if (req.body.name)     user.name  = req.body.name;
      if (req.body.email)    user.email = req.body.email;
      if (req.body.password) user.password = req.body.password;
      if (req.body.password) user.trustedDevices = [];
      // Only admins may move themselves to a different branch (used during onboarding)
      const branchChanged = Boolean(req.body.branch && req.user.role === 'admin' && req.body.branch !== req.user.branch);
      if (req.body.branch && req.user.role === 'admin') user.branch = req.body.branch;
      if (req.body.setupComplete !== undefined) user.setupComplete = Boolean(req.body.setupComplete);

      const updatedUser = await user.save();
      if (branchChanged) {
        try {
          await ensureBranchRecord({
            businessId: updatedUser.businessId,
            name: updatedUser.branch,
            isMain: true,
            createdBy: updatedUser._id,
            createdByName: updatedUser.name,
          });
        } catch (err) {
          logger.warn('Branch registry sync skipped', { error: err.message });
        }
      }
      res.json({
        _id: updatedUser._id, name: updatedUser.name, email: updatedUser.email,
        role: updatedUser.role, branch: updatedUser.branch, avatar: updatedUser.avatar,
        setupComplete: updatedUser.setupComplete,
      });
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

module.exports = router;
