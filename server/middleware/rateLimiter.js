const rateLimit = require('express-rate-limit');
const { isProduction } = require('../config/runtime');

const disabledForEnvironment = () =>
  process.env.NODE_ENV === 'test' || (!isProduction() && process.env.RATE_LIMIT_IN_DEV !== 'true');

const isMpesaCallback = (req) =>
  (req.originalUrl || '').split('?')[0] === '/api/mpesa/callback';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please wait 15 minutes before trying again.' },
  skipSuccessfulRequests: true,
  skip: disabledForEnvironment,
});

// Tiered for real supermarket throughput (many STK sales per shift) while still bounding abuse.
const mpesaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.STK_RATE_LIMIT_MAX) || 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many M-Pesa requests. Please wait a few minutes before trying again.' },
  skip: disabledForEnvironment,
});

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.GENERAL_RATE_LIMIT_MAX) || 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please slow down.' },
  skip: (req) => disabledForEnvironment() || isMpesaCallback(req),
});

const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.REFRESH_RATE_LIMIT_MAX) || 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many session refresh attempts. Please log in again shortly.' },
  skip: disabledForEnvironment,
});

const importLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.IMPORT_RATE_LIMIT_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many bulk import or export requests. Please try again later.' },
  skip: disabledForEnvironment,
});

const stkQueryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.STK_QUERY_RATE_LIMIT_MAX) || 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many payment status queries. Please slow down.' },
  skip: disabledForEnvironment,
});

module.exports = {
  authLimiter,
  mpesaLimiter,
  generalLimiter,
  refreshLimiter,
  importLimiter,
  stkQueryLimiter,
};
