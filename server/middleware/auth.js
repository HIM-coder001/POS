const jwt = require('jsonwebtoken');
const User = require('../models/User');

const SAFE_USER_SELECT = '-password -otpHash -trustedDevices -passwordResetToken -passwordResetExpires';

const protect = async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }

  const token = header.slice(7).trim();
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Not authorized, token failed' });
  }

  if (!decoded || !decoded.id || decoded.purpose) {
    return res.status(401).json({ message: 'Not authorized, invalid token scope' });
  }

  try {
    req.user = await User.findById(decoded.id).select(SAFE_USER_SELECT);
  } catch (error) {
    return next(error);
  }

  if (!req.user || !req.user.isActive) {
    return res.status(401).json({ message: 'Not authorized' });
  }
  return next();
};

const requireRole = (...roles) => (req, res, next) => {
  const allowed = roles.length === 1 && Array.isArray(roles[0]) ? roles[0] : roles;
  if (req.user && allowed.includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({ message: `Access denied: requires role ${allowed.join(' or ')}` });
};

const adminOnly = requireRole('admin', 'manager');

module.exports = { protect, adminOnly, requireRole, authorize: requireRole };
