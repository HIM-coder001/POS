function getMongoUri() {
  return process.env.MONGO_URI || process.env.MONGODB_URI || '';
}

function validateServerEnv(logger = console) {
  const missing = [];

  if (!process.env.JWT_SECRET) missing.push('JWT_SECRET');
  if (!getMongoUri()) missing.push('MONGO_URI or MONGODB_URI');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    logger.warn?.('SMTP credentials are not configured. OTP and password reset emails will fail until EMAIL_USER and EMAIL_PASS are set.');
  }

  return {
    mongoUri: getMongoUri(),
  };
}

module.exports = {
  getMongoUri,
  validateServerEnv,
};
