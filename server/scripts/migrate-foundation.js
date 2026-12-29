/**
 * Idempotent foundation migration — non-destructive.
 *
 * Run:
 *   npm run migrate:foundation
 *
 * - Maps legacy businessType values (bookshop/other -> general_retail)
 * - Backfills enabledModules from the industry profile when absent
 * - Backfills User.permissions from role defaults when absent
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { getMongoUri } = require('../config/env');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const {
  INDUSTRY_KEYS,
  defaultModulesFor,
  normalizeEnabledModules,
  normalizeIndustryKey,
} = require('../config/industries');
const { ROLE_KEYS, resolvePermissions } = require('../config/roles');

async function main() {
  const uri = getMongoUri();
  if (!uri) throw new Error('Set MONGO_URI (or MONGODB_URI) before running migrations.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to database: ${mongoose.connection.name}`);

  let settingsUpdated = 0;
  const roleOverridesByBusiness = new Map();

  const cursor = BusinessSetting.collection.find({});
  for (let settings = await cursor.next(); settings != null; settings = await cursor.next()) {
    const updates = {};
    const legacyType = settings.businessType;
    const normalizedType = normalizeIndustryKey(legacyType);

    if (legacyType !== undefined && legacyType !== null && normalizedType !== legacyType) {
      updates.businessType = normalizedType;
    } else if (normalizedType && !INDUSTRY_KEYS.includes(legacyType)) {
      updates.businessType = normalizedType;
    }

    const hasModules = Array.isArray(settings.enabledModules) && settings.enabledModules.length > 0;
    if (!hasModules) {
      const typeForModules = updates.businessType !== undefined ? updates.businessType : legacyType;
      updates.enabledModules = defaultModulesFor(typeForModules);
    } else {
      const typeForModules = updates.businessType !== undefined ? updates.businessType : legacyType;
      const normalized = normalizeEnabledModules(typeForModules, settings.enabledModules);
      const changed = normalized.length !== settings.enabledModules.length
        || normalized.some((key, index) => settings.enabledModules[index] !== key);
      if (changed) updates.enabledModules = normalized;
    }

    if (settings.rolePermissions && typeof settings.rolePermissions === 'object' && settings.businessId) {
      const bizKey = String(settings.businessId);
      if (!roleOverridesByBusiness.has(bizKey)) {
        roleOverridesByBusiness.set(bizKey, settings.rolePermissions);
      }
    }

    if (Object.keys(updates).length > 0) {
      await BusinessSetting.collection.updateOne({ _id: settings._id }, { $set: updates });
      settingsUpdated += 1;
    }
  }

  let usersUpdated = 0;
  const userCursor = User.collection.find({ role: { $in: ROLE_KEYS } });
  for (let user = await userCursor.next(); user != null; user = await userCursor.next()) {
    const hasPermissions = Array.isArray(user.permissions) && user.permissions.length > 0;
    if (hasPermissions || user.role === 'admin') continue;
    const overrides = user.businessId
      ? roleOverridesByBusiness.get(String(user.businessId))
      : null;
    const permissions = resolvePermissions(user.role, overrides);
    await User.collection.updateOne({ _id: user._id }, { $set: { permissions } });
    usersUpdated += 1;
  }

  console.log(`  ok  BusinessSetting: ${settingsUpdated} updated`);
  console.log(`  ok  User: ${usersUpdated} backfilled with default permissions`);
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('Migration failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = { main };
