/**
 * Idempotent hardening migration — non-destructive, never drops unknown indexes.
 *
 * Run:
 *   npm run migrate:hardening
 *   npm run migrate:hardening -- --backfill-payments
 *
 * Optional --backfill-payments backfills Payment ledger rows from existing Sales.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { getMongoUri } = require('../config/env');

const Payment = require('../models/Payment');
const RefreshSession = require('../models/RefreshSession');
const Sale = require('../models/Sale');
const MpesaCallback = require('../models/MpesaCallback');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const { Counter } = require('../models/AtomicCounter');

async function createIndexSafe(collection, keys, options, label, warnings) {
  try {
    const name = await collection.createIndex(keys, options);
    console.log(`  ok  ${label}: ${name}`);
    return name;
  } catch (err) {
    const msg = `  FAIL ${label}: ${err.message}`;
    console.error(msg);
    warnings.push(`${label}: ${err.message}`);
    return null;
  }
}

async function syncReceiptCounter() {
  const rows = await Sale.aggregate([
    { $match: { receiptNumber: { $type: 'string', $regex: '^POS-[0-9]+$' } } },
    {
      $project: {
        seq: {
          $convert: {
            input: { $substrBytes: ['$receiptNumber', 4, -1] },
            to: 'long',
            onError: 0,
            onNull: 0,
          },
        },
      },
    },
    { $group: { _id: null, maxSeq: { $max: '$seq' } } },
  ]);
  const maxSeq = Number(rows?.[0]?.maxSeq) || 0;
  if (maxSeq > 0) {
    await Counter.findByIdAndUpdate('receipt', { $max: { seq: maxSeq } }, { upsert: true, new: true });
    console.log(`  ok  receipt Counter raised to >= ${maxSeq}`);
  } else {
    console.log('  ok  receipt Counter unchanged (no numeric POS receipts found)');
  }
}

async function swapMpesaTtlIndex(warnings) {
  const coll = MpesaCallback.collection;
  await createIndexSafe(
    coll,
    { createdAt: 1 },
    {
      name: 'mpesa_unconsumed_ttl',
      expireAfterSeconds: 30 * 24 * 3600,
      partialFilterExpression: { saleId: { $eq: null }, subscriptionActivatedAt: { $eq: null } },
    },
    'MpesaCallback unconsumed-only TTL',
    warnings,
  );

  const existing = await coll.listIndexes().toArray();
  const legacy = existing.find((ix) => (
    ix.name !== 'mpesa_unconsumed_ttl'
    && ix.expireAfterSeconds !== undefined
    && ix.key
    && ix.key.createdAt === 1
    && Object.keys(ix.key).length === 1
    && !ix.partialFilterExpression
  ));
  if (legacy) {
    try {
      await coll.dropIndex(legacy.name);
      console.log(`  ok  dropped legacy global TTL index ${legacy.name} (paid evidence preserved)`);
    } catch (err) {
      warnings.push(`Drop legacy TTL index ${legacy.name}: ${err.message}`);
      console.error(`  WARN could not drop legacy TTL index ${legacy.name}: ${err.message}`);
    }
  }
}

async function ensureUniqueMpesaRef(warnings) {
  const coll = MpesaCallback.collection;
  const duplicates = await coll.aggregate([
    { $match: { mpesaRef: { $type: 'string', $gt: '' } } },
    { $group: { _id: '$mpesaRef', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 25 },
  ]).toArray();

  if (duplicates.length > 0) {
    const refs = duplicates.map((d) => `${d._id} (${d.count}x)`).join(', ');
    const msg = `Skipped unique MpesaCallback.mpesaRef index — legacy duplicates found: ${refs}. Reconcile manually, then re-run.`;
    console.error(`  WARN ${msg}`);
    warnings.push(msg);
    return false;
  }

  const name = await createIndexSafe(
    coll,
    { mpesaRef: 1 },
    { unique: true, name: 'mpesa_ref_unique', partialFilterExpression: { mpesaRef: { $gt: '' } } },
    'MpesaCallback unique mpesaRef (non-empty only)',
    warnings,
  );
  return Boolean(name);
}

async function backfillPayments() {
  console.log('Backfilling Payment ledger from existing Sales...');
  let cursor = Sale.find({}).batchSize(500).cursor();
  let batch = [];
  let inserted = 0;

  const flush = async () => {
    if (!batch.length) return;
    const ops = batch.map((p) => ({
      updateOne: {
        filter: { sale: p.sale, type: p.type },
        update: { $setOnInsert: p },
        upsert: true,
      },
    }));
    const res = await Payment.bulkWrite(ops, { ordered: false });
    inserted += res.upsertedCount || 0;
    batch = [];
  };

  for (let s = await cursor.next(); s != null; s = await cursor.next()) {
    const base = {
      businessId: s.businessId || null,
      branch: s.branch || '',
      sale: s._id,
      method: s.paymentMethod,
      cashier: s.cashier || null,
      cashierName: s.cashierName || '',
      createdAt: s.createdAt || new Date(),
      updatedAt: s.updatedAt || s.createdAt || new Date(),
    };
    batch.push({ ...base, type: 'sale', amount: s.grandTotal, mpesaRef: s.mpesaRef || null, notes: 'Backfilled from Sale' });
    if (s.status === 'refunded') {
      batch.push({ ...base, type: 'refund', amount: s.grandTotal, notes: s.refundReason || 'Backfilled refund from Sale' });
    }
    if (s.status === 'voided') {
      batch.push({ ...base, type: 'void', amount: s.grandTotal, notes: s.refundReason || 'Backfilled void from Sale' });
    }
    if (batch.length >= 1500) await flush();
  }
  await flush();
  console.log(`  ok  backfilled ${inserted} new Payment records (existing rows untouched)`);
}

async function main() {
  const uri = getMongoUri();
  if (!uri) throw new Error('Set MONGO_URI (or MONGODB_URI) before running migrations.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to database: ${mongoose.connection.name}`);
  const warnings = [];

  console.log('1/5 Creating schema model indexes (non-destructive)...');
  for (const Model of [RefreshSession, Payment, Sale, MpesaCallback, Product, StockMovement]) {
    try {
      await Model.createIndexes();
      console.log(`  ok  ${Model.modelName} indexes ensured`);
    } catch (err) {
      warnings.push(`${Model.modelName} createIndexes: ${err.message}`);
      console.error(`  WARN ${Model.modelName}: ${err.message}`);
    }
  }

  console.log('2/5 Replacing MpesaCallback TTL index safely...');
  await swapMpesaTtlIndex(warnings);

  console.log('3/5 Verifying M-Pesa receipt uniqueness...');
  await ensureUniqueMpesaRef(warnings);

  console.log('4/5 Synchronizing numeric receipt counter...');
  await syncReceiptCounter();

  console.log('5/5 Payment ledger backfill...');
  if (process.argv.includes('--backfill-payments')) {
    await backfillPayments();
  } else {
    console.log('  skipped (pass --backfill-payments to populate Payment rows from historical Sales)');
  }

  if (warnings.length) {
    console.warn(`\nMigration completed with ${warnings.length} warning(s):`);
    warnings.forEach((w) => console.warn(` - ${w}`));
  } else {
    console.log('\nMigration completed cleanly.');
  }
  await mongoose.disconnect();
  if (warnings.some((w) => w.startsWith('Skipped unique'))) process.exitCode = 2;
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('Migration failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = { main, syncReceiptCounter, backfillPayments };
