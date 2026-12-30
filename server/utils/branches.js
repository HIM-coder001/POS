const crypto = require('crypto');
const Branch = require('../models/Branch');

const DEFAULT_BRANCH = 'Nairobi Main Branch';

const DEVICE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const SHARED_SETTING_FIELDS = [
  'businessType',
  'enabledModules',
  'rolePermissions',
  'name',
  'address',
  'phone',
  'email',
  'kraPin',
  'industry',
  'logoUrl',
  'currency',
  'timezone',
  'vatEnabled',
  'vatRate',
  'receiptHeader',
  'receiptFooter',
  'receiptShowLogo',
  'receiptPhone',
  'receiptAddress',
  'receiptFontType',
  'receiptFontSize',
  'receiptShowTaxBreakdown',
  'receiptShowServedBy',
  'receiptShowDateTime',
  'preventOverselling',
  'requireManagerApprovalRemove',
  'allowDiscounts',
  'requireCustomerOnSale',
  'allowRefunds',
  'receiptPrefix',
  'brandColor',
  'brandColorName',
  'gatewayMpesa',
  'gatewayCash',
  'gatewayCard',
  'gatewaySplit',
  // Subscription state inherits so new branches stay usable under the tenant's plan.
  'subscriptionPlan',
  'subscriptionBillingCycle',
  'subscriptionStatus',
  'subscriptionTrialUsed',
  'subscriptionTrialStartedAt',
  'subscriptionTrialEndsAt',
  'subscriptionPaymentStatus',
  'subscriptionPaymentRef',
  'subscriptionPaymentPhone',
  'subscriptionPaymentAmount',
  'subscriptionPaidAt',
  'subscriptionExpiresAt',
];

const normalizeBranchName = (value) => String(value || '').trim().replace(/\s+/g, ' ');
const branchNameKey = (value) => normalizeBranchName(value).toLowerCase();

function generateDeviceCode() {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += DEVICE_CODE_ALPHABET[crypto.randomInt(DEVICE_CODE_ALPHABET.length)];
  }
  return `DEV-${suffix}`;
}

async function ensureBranchRecord({
  businessId = null,
  name,
  location = '',
  phone = '',
  isMain = false,
  createdBy = null,
  createdByName = '',
}) {
  const clean = normalizeBranchName(name);
  if (!clean) return null;
  const nameKey = branchNameKey(clean);
  const scope = { businessId: businessId ?? null };

  const existing = await Branch.findOne({ ...scope, nameKey });
  if (existing) return existing;

  const existingCount = await Branch.countDocuments(scope);
  const doc = {
    businessId: businessId ?? null,
    name: clean,
    nameKey,
    location: location || '',
    phone: phone || '',
    isMain: Boolean(isMain) || existingCount === 0,
    createdBy: createdBy || null,
    createdByName: createdByName || '',
  };

  try {
    const branch = await Branch.create(doc);
    if (doc.isMain) {
      await Branch.updateMany(
        { ...scope, _id: { $ne: branch._id }, isMain: true },
        { $set: { isMain: false } }
      );
    }
    return branch;
  } catch (err) {
    if (err && err.code === 11000) {
      return Branch.findOne({ ...scope, nameKey });
    }
    throw err;
  }
}

function sharedBranchSettings(source, { businessId, branch, location = '' }) {
  const plain = typeof source?.toObject === 'function' ? source.toObject() : (source || {});
  const seed = { businessId: businessId ?? null, branch };
  for (const field of SHARED_SETTING_FIELDS) {
    if (plain[field] !== undefined) seed[field] = plain[field];
  }
  seed.branchLocation = location || '';
  return seed;
}

const branchSettingsFilter = (businessId, branch) => ({
  businessId: businessId ?? null,
  branch,
});

module.exports = {
  DEFAULT_BRANCH,
  SHARED_SETTING_FIELDS,
  normalizeBranchName,
  branchNameKey,
  generateDeviceCode,
  ensureBranchRecord,
  sharedBranchSettings,
  branchSettingsFilter,
};
