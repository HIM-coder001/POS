const express = require('express');
const { z } = require('zod');
const router = express.Router();
const BusinessSetting = require('../models/BusinessSetting');
const MpesaCallback = require('../models/MpesaCallback');
const { protect } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { validateBody } = require('../middleware/zodValidate');
const { optionalNumber, boolish } = require('../validators/common');
const {
  FREE_TRIAL_DAYS,
  TRIAL_DURATION_MS,
  getPlanPrice,
  getPlanConfig,
} = require('../config/subscriptions');
const {
  INDUSTRY_KEYS,
  MODULE_KEYS,
  normalizeIndustryKey,
  normalizeEnabledModules,
  defaultModulesFor,
} = require('../config/industries');
const { ROLE_KEYS, PERMISSION_KEYS, resolvePermissions } = require('../config/roles');
const User = require('../models/User');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { cacheAside, bumpCacheNamespace } = require('../services/cache');
const logger = require('../utils/logger');

const DEFAULT_BRANCH = 'Nairobi Main Branch';

const FONT_TYPES = ['Arial', 'Courier New', 'Georgia', 'Times New Roman', 'Verdana'];
const FONT_SIZES = ['small', 'medium', 'large'];

const isAllowedLogoValue = (value) => {
  if (!value) return true;
  if (/^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const businessTypeSchema = z.preprocess((value) => {
  if (value === null || value === undefined || value === '') return null;
  return normalizeIndustryKey(value) || value;
}, z.enum(INDUSTRY_KEYS).nullable().optional());

const rolePermissionsSchema = z.object(
  Object.fromEntries(
    ROLE_KEYS.filter((role) => role !== 'admin').map((role) => [
      role,
      z.array(z.enum(PERMISSION_KEYS)).max(PERMISSION_KEYS.length).optional(),
    ])
  )
).partial().strip().optional();

const paymentAccountSchema = z.object({
  id: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1, 'Account name is required').max(120),
  type: z.enum(['cash', 'mpesa', 'card', 'bank']).default('cash'),
  number: z.string().trim().max(80).optional().default(''),
  isDefault: z.boolean().optional().default(false),
}).strict();

// Exact allowlist from the legacy SETTINGS_FIELDS list; .strip() drops anything else.
const settingsUpdateSchema = z.object({
  businessType: businessTypeSchema,
  enabledModules: z.array(z.enum(MODULE_KEYS)).max(MODULE_KEYS.length).optional(),
  rolePermissions: rolePermissionsSchema,
  branchLocation: z.string().max(200).optional(),
  name: z.string().max(200).optional(),
  address: z.string().max(500).optional(),
  phone: z.string().max(40).optional(),
  email: z.string().max(200).optional(),
  kraPin: z.string().max(40).optional(),
  industry: z.string().max(120).optional(),
  logoUrl: z.string().max(800_000).refine(isAllowedLogoValue, 'Logo URL must use http(s) or a supported image data URL').optional(),
  currency: z.string().max(12).optional(),
  timezone: z.string().max(100).optional(),
  vatEnabled: boolish.optional(),
  vatRate: optionalNumber({ min: 0, max: 100, message: 'VAT rate must be between 0 and 100' }),
  receiptHeader: z.string().max(500).optional(),
  receiptFooter: z.string().max(1000).optional(),
  receiptShowLogo: boolish.optional(),
  receiptPhone: z.string().max(40).optional(),
  receiptAddress: z.string().max(500).optional(),
  receiptFontType: z.enum(FONT_TYPES).optional(),
  receiptFontSize: z.enum(FONT_SIZES).optional(),
  receiptShowTaxBreakdown: boolish.optional(),
  receiptShowServedBy: boolish.optional(),
  receiptShowDateTime: boolish.optional(),
  preventOverselling: boolish.optional(),
  requireManagerApprovalRemove: boolish.optional(),
  allowDiscounts: boolish.optional(),
  requireCustomerOnSale: boolish.optional(),
  allowRefunds: boolish.optional(),
  receiptPrefix: z.string().max(20).optional(),
  brandColor: z.string().max(20).optional(),
  brandColorName: z.string().max(80).optional(),
  gatewayMpesa: boolish.optional(),
  gatewayCash: boolish.optional(),
  gatewayCard: boolish.optional(),
  gatewaySplit: boolish.optional(),
  paymentAccounts: z.array(paymentAccountSchema).max(20).optional(),
}).partial().strip();

const settingsCacheScope = (user) => ({
  businessId: String(businessIdOf(user) || ''),
  branch: user?.branch || '',
});

// GET /api/settings — get current business settings
router.get('/', protect, async (req, res) => {
  try {
    const settings = await cacheAside('settings', settingsCacheScope(req.user), 'default', 30, async () => {
      let current = await BusinessSetting.findOne(tenantFilter(req.user));
      if (!current) {
        current = await BusinessSetting.create({
          branch: req.user.branch || DEFAULT_BRANCH,
          businessId: businessIdOf(req.user),
        });
      }
      return current;
    });
    res.json(settings);
  } catch (error) {
    logger.error('Settings GET failed', { error: error.message });
    res.status(500).json({ message: 'Unable to load settings' });
  }
});

// PUT /api/settings — update business settings (Admin/Manager only)
router.put('/', protect, requirePermission('settings'), validateBody(settingsUpdateSchema), async (req, res) => {
  try {
    const body = { ...req.body };
    const existingSettings = await BusinessSetting.findOne(tenantFilter(req.user));

    if (body.brandColor && !/^#[0-9a-fA-F]{6}$/.test(body.brandColor)) {
      delete body.brandColor;
    }

    const effectiveBusinessType = body.businessType !== undefined
      ? body.businessType
      : existingSettings?.businessType;
    if (body.enabledModules !== undefined) {
      body.enabledModules = normalizeEnabledModules(effectiveBusinessType, body.enabledModules);
    } else if (
      body.businessType !== undefined &&
      body.businessType !== (existingSettings?.businessType ?? null)
    ) {
      body.enabledModules = defaultModulesFor(body.businessType);
    }

    let rolePermissionsUpdate = null;
    if (body.rolePermissions !== undefined) {
      const sanitized = {};
      for (const [role, perms] of Object.entries(body.rolePermissions || {})) {
        if (role === 'admin' || !ROLE_KEYS.includes(role) || !Array.isArray(perms)) continue;
        sanitized[role] = resolvePermissions(role, perms);
      }
      body.rolePermissions = sanitized;
      rolePermissionsUpdate = sanitized;
    }

    if (body.paymentAccounts !== undefined) {
      let defaultSeen = false;
      const accounts = body.paymentAccounts.map((account, index) => {
        const isDefault = Boolean(account.isDefault) && !defaultSeen;
        if (isDefault) defaultSeen = true;
        return {
          ...account,
          id: account.id || `acct-${index + 1}`,
          number: account.number || '',
          isDefault,
        };
      });
      if (accounts.length && !defaultSeen) accounts[0].isDefault = true;
      body.paymentAccounts = accounts;
    }

    let settings = existingSettings;
    if (!settings) {
      settings = await BusinessSetting.create({
        ...body,
        branch: req.user.branch || DEFAULT_BRANCH,
        businessId: businessIdOf(req.user),
      });
    } else {
      settings = await BusinessSetting.findByIdAndUpdate(settings._id, body, {
        new: true,
        runValidators: true,
      });
    }

    if (rolePermissionsUpdate) {
      const tenant = { businessId: businessIdOf(req.user) ?? null };
      for (const [role, permissions] of Object.entries(rolePermissionsUpdate)) {
        await User.updateMany({ ...tenant, role }, { $set: { permissions } });
      }
    }

    await bumpCacheNamespace('settings', settingsCacheScope(req.user));
    res.json(settings);
  } catch (error) {
    logger.error('Settings PUT failed', { error: error.message });
    res.status(400).json({ message: error.message });
  }
});

// POST /api/settings/subscription/trial — start a one-time 7-day free trial
router.post('/subscription/trial', protect, requirePermission('settings'), async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ message: 'Only admins can start a free trial' });
    }
    const { plan = 'starter', billingCycle = 'monthly' } = req.body || {};
    const planConfig = getPlanConfig(plan);
    if (!planConfig || !['monthly', 'yearly'].includes(billingCycle)) {
      return res.status(400).json({ message: 'A valid plan and billing cycle are required' });
    }

    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + TRIAL_DURATION_MS);
    const current = await BusinessSetting.findOne(tenantFilter(req.user));

    if (current?.subscriptionStatus === 'active') {
      return res.status(400).json({ message: 'Your subscription is already active.' });
    }
    if (current?.subscriptionTrialUsed) {
      return res.status(400).json({
        message: `Your ${FREE_TRIAL_DAYS}-day free trial has already been used. Choose a plan to continue.`,
      });
    }

    const trialFields = {
      subscriptionPlan: plan,
      subscriptionBillingCycle: billingCycle,
      subscriptionStatus: 'trialing',
      subscriptionTrialUsed: true,
      subscriptionTrialStartedAt: now,
      subscriptionTrialEndsAt: trialEndsAt,
      subscriptionExpiresAt: trialEndsAt,
      subscriptionPaymentStatus: 'none',
      subscriptionPaymentRef: '',
      subscriptionPaymentPhone: '',
      subscriptionPaymentAmount: 0,
      subscriptionPaidAt: null,
    };

    let settings;
    if (!current) {
      settings = await BusinessSetting.create({
        ...trialFields,
        branch: req.user.branch || DEFAULT_BRANCH,
        businessId: businessIdOf(req.user),
      });
    } else {
      settings = await BusinessSetting.findOneAndUpdate(
        {
          _id: current._id,
          subscriptionTrialUsed: { $ne: true },
          subscriptionStatus: { $in: ['none', 'overdue'] },
        },
        { $set: trialFields },
        { new: true, runValidators: true },
      );
      if (!settings) {
        return res.status(400).json({
          message: `Your ${FREE_TRIAL_DAYS}-day free trial is no longer available. Choose a plan to continue.`,
        });
      }
    }

    if (businessIdOf(req.user)) {
      await BusinessSetting.updateMany(
        { businessId: businessIdOf(req.user), _id: { $ne: settings?._id } },
        { $set: trialFields }
      );
    }

    await bumpCacheNamespace('settings', settingsCacheScope(req.user));
    res.json(settings);
  } catch (error) {
    logger.error('Trial start failed', { error: error.message });
    res.status(400).json({ message: 'Unable to start free trial' });
  }
});

// POST /api/settings/subscription/activate — activate only after a verified payment
router.post('/subscription/activate', protect, requirePermission('settings'), async (req, res) => {
  try {
    const { plan, billingCycle = 'monthly', checkoutRequestId } = req.body || {};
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
      ['active', 'trialing'].includes(current.subscriptionStatus) &&
      current.subscriptionExpiresAt &&
      new Date(current.subscriptionExpiresAt) > now
        ? new Date(current.subscriptionExpiresAt)
        : now;
    const periodMs = (billingCycle === 'yearly' ? 365 : 30) * 24 * 60 * 60 * 1000;

    const subscriptionFields = {
      subscriptionPlan: plan,
      subscriptionBillingCycle: billingCycle,
      subscriptionStatus: 'active',
      subscriptionPaymentStatus: 'paid',
      subscriptionPaymentRef: payment.mpesaRef,
      subscriptionPaymentPhone: payment.phone,
      subscriptionPaymentAmount: payment.amount,
      subscriptionPaidAt: now,
      subscriptionExpiresAt: new Date(baseDate.getTime() + periodMs),
    };

    const settings = await BusinessSetting.findOneAndUpdate(
      tenantFilter(req.user),
      {
        $set: subscriptionFields,
        $setOnInsert: {
          businessId: businessIdOf(req.user),
          branch: req.user.branch || DEFAULT_BRANCH,
        },
      },
      { new: true, runValidators: true, upsert: true, setDefaultsOnInsert: true },
    );

    // Keep sibling branches on the same paid plan so they stay unlocked.
    if (businessIdOf(req.user)) {
      await BusinessSetting.updateMany(
        { businessId: businessIdOf(req.user), _id: { $ne: settings?._id } },
        { $set: subscriptionFields }
      );
    }

    await bumpCacheNamespace('settings', settingsCacheScope(req.user));
    res.json(settings);
  } catch (error) {
    logger.error('Subscription activation failed', { error: error.message });
    res.status(400).json({ message: 'Unable to activate subscription' });
  }
});

module.exports = router;
