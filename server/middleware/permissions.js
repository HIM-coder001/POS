const { hasPermission } = require('../config/roles');

const requirePermission = (...required) => (req, res, next) => {
  const missing = required.filter((permission) => !hasPermission(req.user, permission));
  if (missing.length === 0) return next();
  return res.status(403).json({ message: `Access denied: missing permission ${missing.join(', ')}` });
};

module.exports = { requirePermission };
