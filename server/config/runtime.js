function getNodeEnv() {
  return (process.env.NODE_ENV || 'development').toLowerCase();
}

function isProduction() {
  return getNodeEnv() === 'production';
}

function isDevelopment() {
  return !isProduction();
}

module.exports = {
  getNodeEnv,
  isProduction,
  isDevelopment,
};
