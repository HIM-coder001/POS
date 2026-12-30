/**
 * Idempotent branch registry backfill — non-destructive.
 *
 * Run:
 *   npm run migrate:branches
 *
 * Creates a Branch record for every branch string currently present in
 * BusinessSetting, User, and Device collections, and marks one main branch per business.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { getMongoUri } = require('../config/env');
const Branch = require('../models/Branch');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const Device = require('../models/Device');
const { normalizeBranchName, branchNameKey } = require('../utils/branches');

function entryKey(businessId, name) {
  return `${businessId ? String(businessId) : 'legacy'}::${branchNameKey(name)}`;
}

async function main() {
  const uri = getMongoUri();
  if (!uri) throw new Error('Set MONGO_URI (or MONGODB_URI) before running migrations.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to database: ${mongoose.connection.name}`);

  const entries = new Map();
  const mainByBusiness = new Map();

  const adminCursor = User.collection.find({ role: 'admin', branch: { $type: 'string', $ne: '' } });
  for (let user = await adminCursor.next(); user != null; user = await adminCursor.next()) {
    const bizKey = user.businessId ? String(user.businessId) : 'legacy';
    if (!mainByBusiness.has(bizKey)) mainByBusiness.set(bizKey, branchNameKey(user.branch));
  }

  const settingCursor = BusinessSetting.collection.find({ branch: { $type: 'string', $ne: '' } });
  for (let setting = await settingCursor.next(); setting != null; setting = await settingCursor.next()) {
    const clean = normalizeBranchName(setting.branch);
    if (!clean) continue;
    const key = entryKey(setting.businessId, clean);
    if (!entries.has(key)) {
      entries.set(key, {
        businessId: setting.businessId || null,
        name: clean,
        location: setting.branchLocation || '',
        phone: '',
      });
    }
    if (!mainByBusiness.has(setting.businessId ? String(setting.businessId) : 'legacy')) {
      mainByBusiness.set(setting.businessId ? String(setting.businessId) : 'legacy', branchNameKey(clean));
    }
  }

  for (const Model of [User, Device]) {
    const cursor = Model.collection.find({ branch: { $type: 'string', $ne: '' } });
    for (let doc = await cursor.next(); doc != null; doc = await cursor.next()) {
      const clean = normalizeBranchName(doc.branch);
      if (!clean) continue;
      const key = entryKey(doc.businessId, clean);
      if (!entries.has(key)) {
        entries.set(key, {
          businessId: doc.businessId || null,
          name: clean,
          location: '',
          phone: '',
        });
      }
    }
  }

  let created = 0;
  let updated = 0;
  for (const entry of entries.values()) {
    const businessId = entry.businessId ?? null;
    const nameKey = branchNameKey(entry.name);
    const bizKey = businessId ? String(businessId) : 'legacy';
    const shouldBeMain = mainByBusiness.get(bizKey) === nameKey;
    const existing = await Branch.findOne({ businessId, nameKey });
    if (existing) {
      if (shouldBeMain && !existing.isMain) {
        await Branch.updateOne({ _id: existing._id }, { $set: { isMain: true } });
        await Branch.updateMany({ businessId, _id: { $ne: existing._id }, isMain: true }, { $set: { isMain: false } });
        updated += 1;
      }
      continue;
    }
    const count = await Branch.countDocuments({ businessId });
    const isMain = shouldBeMain || count === 0;
    const branch = await Branch.create({
      businessId,
      name: entry.name,
      nameKey,
      location: entry.location,
      phone: entry.phone,
      isMain,
      isActive: true,
    });
    if (isMain) {
      await Branch.updateMany({ businessId, _id: { $ne: branch._id }, isMain: true }, { $set: { isMain: false } });
    }
    created += 1;
  }

  console.log(`  ok  Branch: ${created} created, ${updated} updated`);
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
