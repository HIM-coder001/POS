const mongoose = require('mongoose');

/**
 * MpesaCallback — persists STK Push payment state so callbacks, polling, and
 * reconciliation survive restarts and multi-process deployments.
 *
 * Retention: only unconsumed payment records expire after 30 days. Once a record
 * is linked to a sale or subscription activation it is kept as payment evidence.
 */
const mpesaCallbackSchema = new mongoose.Schema({
  checkoutRequestId: { type: String, required: true, unique: true },
  merchantRequestId: { type: String },
  businessId:       { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  user:             { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  branch:           { type: String, required: true, index: true },
  orderId:          { type: String },
  idempotencyKey:   { type: String },
  purpose:          { type: String, enum: ['sale', 'subscription', 'other'], default: 'other' },
  requestedAmount:  { type: Number, required: true },
  status: {
    type: String,
    enum: ['pending', 'success', 'failed', 'cancelled'],
    default: 'pending',
  },
  mpesaRef:    { type: String },
  amount:      { type: Number },
  phone:       { type: String },
  resultDesc:  { type: String },
  resultCode:  { type: Number },
  lastCheckedAt: { type: Date },
  saleId:                  { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', default: null, index: true },
  consumedAt:              { type: Date, default: null },
  subscriptionActivatedAt: { type: Date, default: null },
  createdAt:   { type: Date, default: Date.now },
});

mpesaCallbackSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $gt: '' } } }
);
mpesaCallbackSchema.index({ businessId: 1, branch: 1, status: 1, createdAt: -1 });
mpesaCallbackSchema.index(
  { createdAt: 1 },
  {
    name: 'mpesa_unconsumed_ttl',
    expireAfterSeconds: 30 * 24 * 3600,
    partialFilterExpression: { saleId: { $eq: null }, subscriptionActivatedAt: { $eq: null } },
  }
);

module.exports = mongoose.model('MpesaCallback', mpesaCallbackSchema);
