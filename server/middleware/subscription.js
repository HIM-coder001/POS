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
  /^\/healthz$/,
  /^\/readyz$/,
];

const isPaidMpesaCompletion = (req) => {
  if (req.method !== 'POST') return false;
  const path = (req.originalUrl || '').split('?')[0];
  if (path !== '/api/sales' && path !== '/api/sales/') return false;
  if (req.body?.mpesaCheckoutRequestId) return true;
  return Array.isArray(req.body?.splitPayments)
    && req.body.splitPayments.some((p) => p?.method === 'mpesa' && p?.checkoutRequestId);
};

const requireActiveSubscription = async (req, res, next) => {
  if (isDevelopment()) {
    return next();
  }

  // Money already captured on a live Safaricom STK push must be allowed to settle into a Sale.
  if (isPaidMpesaCompletion(req)) {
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
    if (!decoded.id || decoded.purpose) {
      return res.status(401).json({ message: 'Not authorized, invalid token scope' });
    }

    const user = await User.findById(decoded.id).select('businessId branch isActive');
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Not authorized' });
    }

    const settings = await BusinessSetting.findOne(tenantFilter(user))
      .select('subscriptionStatus subscriptionExpiresAt subscriptionTrialEndsAt');
    if (!settings) {
      return res.status(402).json({
        message: 'Subscription payment is required to access this section.',
        subscriptionStatus: 'none',
      });
    }

    const status = settings.subscriptionStatus || 'none';
    const expiry = status === 'trialing'
      ? (settings.subscriptionTrialEndsAt || settings.subscriptionExpiresAt)
      : settings.subscriptionExpiresAt;
    const trialEnded = status === 'trialing' && (!expiry || new Date(expiry) < new Date());

    if (
      ((status === 'active' || status === 'trialing') && expiry && new Date(expiry) < new Date())
      || trialEnded
    ) {
      await BusinessSetting.updateOne(
        { _id: settings._id },
        { $set: { subscriptionStatus: 'overdue' } }
      );
      return res.status(402).json({
        message: status === 'trialing'
          ? 'Your 7-day free trial has ended. Choose a plan to continue.'
          : 'Your subscription has expired. Please renew to continue.',
        subscriptionStatus: 'overdue',
      });
    }

    if (status !== 'active' && status !== 'trialing') {
      return res.status(402).json({
        message: status === 'overdue'
          ? 'Your subscription has expired. Please renew to continue.'
          : 'Subscription payment is required to access this section.',
        subscriptionStatus: status,
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = requireActiveSubscription;
