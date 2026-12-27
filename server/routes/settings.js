const express = require('express');
const router = express.Router();
const BusinessSetting = require('../models/BusinessSetting');
const MpesaCallback = require('../models/MpesaCallback');
const { protect, adminOnly } = require('../middleware/auth');
const { getPlanPrice, getPlanConfig } = require('../config/subscriptions');
const { tenantFilter, businessIdOf } = require('../utils/tenant');

const SETTINGS_FIELDS = [
  'businessType', 'branchLocation',
  'name', 'address', 'phone', 'email', 'kraPin', 'industry', 'logoUrl',
  'currency', 'timezone', 'vatEnabled', 'vatRate', 'receiptHeader',
  'receiptFooter', 'receiptShowLogo', 'receiptPhone', 'receiptAddress',
  'receiptFontType', 'receiptFontSize', 'receiptShowTaxBreakdown',
  'receiptShowServedBy', 'receiptShowDateTime', 'preventOverselling',
  'requireManagerApprovalRemove', 'allowDiscounts', 'requireCustomerOnSale',
  'allowRefunds', 'receiptPrefix', 'brandColor', 'brandColorName',
  'gatewayMpesa', 'gatewayCash', 'gatewayCard', 'gatewaySplit',
];

const pickSettingsFields = (source) => SETTINGS_FIELDS.reduce((result, field) => {
  if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
  return result;
}, {});

// GET /api/settings — get current business settings
router.get('/', protect, async (req, res) => {
  try {
    let settings = await BusinessSetting.findOne(tenantFilter(req.user));
    if (!settings) {
      // Create default settings if none exist
      settings = await BusinessSetting.create({
        branch: req.user.branch,
        businessId: businessIdOf(req.user),
      });
    }
    res.json(settings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/settings — update business settings (Admin/Manager only)
router.put('/', protect, adminOnly, async (req, res) => {
  try {
    // Strip any huge base64 logo if it exceeds ~1MB to prevent document size errors
    const body = pickSettingsFields(req.body);
    const existingSettings = await BusinessSetting.findOne(tenantFilter(req.user));

    // Validate brandColor format
    if (body.brandColor && !/^#[0-9a-fA-F]{6}$/.test(body.brandColor)) {
      delete body.brandColor; // ignore invalid colour values
    }

    // Warn if logo is very large (base64 images can be huge)
    if (body.logoUrl && body.logoUrl.length > 800_000) {
      return res.status(400).json({
        message: 'Logo image is too large. Please use an image under 500KB or host it externally and use a URL instead.',
      });
    }

    let settings = existingSettings;
    if (!settings) {
      settings = await BusinessSetting.create({
        ...body,
        branch: req.user.branch,
        businessId: businessIdOf(req.user),
      });
    } else {
      settings = await BusinessSetting.findByIdAndUpdate(settings._id, body, {
        new: true,
        runValidators: true,
      });
    }
    res.json(settings);
  } catch (error) {
    console.error('Settings PUT error:', error.message);
    res.status(400).json({ message: error.message });
  }
});

// POST /api/settings/subscription/activate — activate only after a verified payment
router.post('/subscription/activate', protect, adminOnly, async (req, res) => {
  try {
    const { plan, billingCycle = 'monthly', checkoutRequestId } = req.body;
    const planConfig = getPlanConfig(plan);
    if (!planConfig || !['monthly', 'yearly'].includes(billingCycle) || !checkoutRequestId) {
      return res.status(400).json({ message: 'A valid plan, billing cycle, and payment request are required' });
    }

    const expectedAmount = getPlanPrice(plan, billingCycle);
    const expectedOrderPrefix = `SUB-${String(plan).toUpperCase()}-`;

    const payment = await MpesaCallback.findOne({
      checkoutRequestId,
      user: req.user._id,
      ...tenantFilter(req.user),
      status: 'success',
      purpose: 'subscription',
      subscriptionActivatedAt: null,
    });
    if (
      !payment ||
      Number(payment.amount) !== Number(expectedAmount) ||
      !String(payment.orderId || '').toUpperCase().startsWith(expectedOrderPrefix)
    ) {
      return res.status(400).json({ message: 'Payment could not be verified for this plan' });
    }

    // Atomically claim the payment so it can never be replayed for another activation.
    const claimed = await MpesaCallback.findOneAndUpdate(
      { _id: payment._id, status: 'success', subscriptionActivatedAt: null },
      { $set: { subscriptionActivatedAt: new Date() } },
      { new: true }
    );
    if (!claimed) {
      return res.status(400).json({ message: 'This payment has already been used.' });
    }

    const current = await BusinessSetting.findOne(tenantFilter(req.user));
    const now = new Date();
    const baseDate =
      current &&
      current.subscriptionStatus === 'active' &&
      current.subscriptionExpiresAt &&
      new Date(current.subscriptionExpiresAt) > now
        ? new Date(current.subscriptionExpiresAt)
        : now;
    const periodMs = (billingCycle === 'yearly' ? 365 : 30) * 24 * 60 * 60 * 1000;

    const settings = await BusinessSetting.findOneAndUpdate(
      tenantFilter(req.user),
      {
        $set: {
          subscriptionPlan: plan,
          subscriptionBillingCycle: billingCycle,
          subscriptionStatus: 'active',
          subscriptionPaymentStatus: 'paid',
          subscriptionPaymentRef: payment.mpesaRef,
          subscriptionPaymentPhone: payment.phone,
          subscriptionPaymentAmount: payment.amount,
          subscriptionPaidAt: now,
          subscriptionExpiresAt: new Date(baseDate.getTime() + periodMs),
        },
        $setOnInsert: {
          businessId: businessIdOf(req.user),
          branch: req.user.branch,
        },
      },
      { new: true, runValidators: true, upsert: true, setDefaultsOnInsert: true },
    );

    res.json(settings);
  } catch (error) {
    res.status(400).json({ message: 'Unable to activate subscription' });
  }
});

module.exports = router;
