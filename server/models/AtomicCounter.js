const mongoose = require('mongoose');

/**
 * AtomicCounter — provides race-condition-safe, sequential ID generation.
 * Uses MongoDB's $inc operator (atomic) to avoid duplicate IDs under concurrent load.
 *
 * Usage:
 *   const { nextVal } = require('./AtomicCounter');
 *   const seq = await nextVal('receipt');  // → 1, 2, 3 …
 */
const counterSchema = new mongoose.Schema({
  _id:  { type: String, required: true },  // counter name, e.g. 'receipt'
  seq:  { type: Number, default: 0 },
});

const Counter = mongoose.model('Counter', counterSchema);

/**
 * Atomically increments and returns the next value for a named counter.
 * Creates the counter document if it doesn't exist yet (upsert).
 */
const nextVal = async (name, session = null) => {
  const options = { upsert: true, new: true };
  if (session) options.session = session;
  const doc = await Counter.findByIdAndUpdate(name, { $inc: { seq: 1 } }, options);
  return doc.seq;
};

module.exports = { Counter, nextVal };
