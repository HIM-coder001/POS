const mongoose = require('mongoose');

/**
 * MpesaCallback — persists STK Push payment status to MongoDB.
 * Replaces the in-memory Map in mpesa.js so payment state survives
 * server restarts, crashes, and multi-process deployments.
 *
 * TTL index auto-deletes documents older than 1 hour.
 */
const mpesaCallbackSchema = new mongoose.Schema({
  checkoutRequestId: { type: String, required: true, unique: true, index: true },
  merchantRequestId: { type: String },
  businessId:       { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  user:             { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  branch:           { type: String, required: true, index: true },
  orderId:          { type: String },
  purpose:          { type: String, enum: ['sale', 'subscription', 'other'], default: 'other' },
  requestedAmount:  { type: Number, required: true },
  status: {
    type: String,
    enum: ['pending', 'success', 'failed', 'cancelled'],
    default: 'pending',
  },
  mpesaRef:    { type: String },   // MpesaReceiptNumber on success
  amount:      { type: Number },
  phone:       { type: String },
  resultDesc:  { type: String },
  resultCode:  { type: Number },
  // Consumption markers — prevent replaying one payment for multiple sales/plans
  saleId:                  { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', default: null, index: true },
  consumedAt:              { type: Date, default: null },
  subscriptionActivatedAt: { type: Date, default: null },
  createdAt:   { type: Date, default: Date.now, expires: 30 * 24 * 3600 }, // TTL: 30 days
});

module.exports = mongoose.model('MpesaCallback', mpesaCallbackSchema);
