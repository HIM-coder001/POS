const { isProduction } = require('./runtime');

function getMongoUri() {
  return process.env.MONGO_URI || process.env.MONGODB_URI || '';
}

function getAllowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || process.env.CLIENT_URL || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function validateServerEnv(logger = console) {
  const missing = [];

  if (!process.env.JWT_SECRET) missing.push('JWT_SECRET');
  if (!getMongoUri()) missing.push('MONGO_URI or MONGODB_URI');
  if (isProduction() && getAllowedOrigins().length === 0) {
    missing.push('ALLOWED_ORIGINS (or CLIENT_URL)');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (isProduction() && String(process.env.JWT_SECRET).length < 32) {
    logger.warn?.('JWT_SECRET is shorter than 32 characters; use a high-entropy secret in production.');
  }

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    logger.warn?.('SMTP credentials are not configured. OTP and password reset emails will fail until EMAIL_USER and EMAIL_PASS are set.');
  }

  if (!process.env.REDIS_URL) {
    logger.warn?.('REDIS_URL is not set. Running with in-process cache, rate limits, and background queues.');
  }

  return {
    mongoUri: getMongoUri(),
    allowedOrigins: getAllowedOrigins(),
    redisUrl: process.env.REDIS_URL || '',
    refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7,
  };
}

module.exports = { getMongoUri, getAllowedOrigins, validateServerEnv };
