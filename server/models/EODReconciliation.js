const mongoose = require('mongoose');

/**
 * EODReconciliation — persists end-of-day cash reconciliation records.
 * Previously these were computed and returned but never saved, so every
 * reconciliation was lost on page refresh.
 */
const eodReconciliationSchema = new mongoose.Schema({
  businessId:   { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  date:         { type: String, required: true, index: true }, // 'YYYY-MM-DD'
  branch:       { type: String, default: 'Nairobi Main Branch' },
  closedBy:     { type: String },
  closedByUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // System-calculated expected totals (from sales)
  expected: {
    cash:  { type: Number, default: 0 },
    card:  { type: Number, default: 0 },
    mpesa: { type: Number, default: 0 },
  },

  // Cashier-entered physical count
  physical: {
    cash:  { type: Number, default: 0 },
    card:  { type: Number, default: 0 },
    mpesa: { type: Number, default: 0 },
  },

  // Variance (physical - expected)
  discrepancies: {
    cash:  { type: Number, default: 0 },
    card:  { type: Number, default: 0 },
    mpesa: { type: Number, default: 0 },
  },

  totalExpected:    { type: Number, default: 0 },
  totalPhysical:    { type: Number, default: 0 },
  totalDiscrepancy: { type: Number, default: 0 },

  notes:    { type: String, default: '' },
  closedAt: { type: Date, default: Date.now },
}, { timestamps: true });

// One reconciliation per date per branch per business
eodReconciliationSchema.index({ businessId: 1, date: 1, branch: 1 }, { unique: true });

module.exports = mongoose.model('EODReconciliation', eodReconciliationSchema);
