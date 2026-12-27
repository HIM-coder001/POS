const jwt = require('jsonwebtoken');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const { isDevelopment } = require('../config/runtime');
const { tenantFilter } = require('../utils/tenant');

const PUBLIC_PATHS = [
  /^\/api\/auth(?:\/|$)/,
  /^\/api\/settings(?:\/|$)/,
  /^\/api\/mpesa(?:\/|$)/,
  /^\/api\/health$/,
];

const requireActiveSubscription = async (req, res, next) => {
  if (isDevelopment()) {
    return next();
  }

  if (PUBLIC_PATHS.some((pattern) => pattern.test(req.originalUrl))) {
    return next();
  }

  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      // No token yet — let the route's protect middleware return the 401.
      return next();
    }

    let decoded;
    try {
      decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }

    const user = await User.findById(decoded.id).select('businessId branch isActive');
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Not authorized' });
    }

    const settings = await BusinessSetting.findOne(tenantFilter(user))
      .select('subscriptionStatus subscriptionExpiresAt');
    if (!settings) {
      return res.status(402).json({
        message: 'Subscription payment is required to access this section.',
        subscriptionStatus: 'none',
      });
    }

    if (
      settings.subscriptionStatus === 'active' &&
      settings.subscriptionExpiresAt &&
      new Date(settings.subscriptionExpiresAt) < new Date()
    ) {
      await BusinessSetting.updateOne(
        { _id: settings._id },
        { $set: { subscriptionStatus: 'overdue' } }
      );
      return res.status(402).json({
        message: 'Your subscription has expired. Please renew to continue.',
        subscriptionStatus: 'overdue',
      });
    }

    if (settings.subscriptionStatus !== 'active') {
      return res.status(402).json({
        message: 'Subscription payment is required to access this section.',
        subscriptionStatus: settings.subscriptionStatus || 'none',
      });
    }

    return next();
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

module.exports = requireActiveSubscription;
