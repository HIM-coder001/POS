const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null },
  branch:     { type: String, default: '' },
  sale:       { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true },
  type:       { type: String, enum: ['sale', 'refund', 'void'], required: true },
  method:     { type: String, enum: ['cash', 'card', 'mpesa', 'split', 'credit'], required: true },
  amount:     { type: Number, required: true },
  mpesaRef:   { type: String, default: null },
  checkoutRequestId: { type: String, default: null },
  cashier:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cashierName:{ type: String, default: '' },
  notes:      { type: String, default: '' },
}, { timestamps: true });

paymentSchema.index({ sale: 1, type: 1 }, { unique: true });
paymentSchema.index({ businessId: 1, branch: 1, createdAt: -1, _id: -1 });
paymentSchema.index({ mpesaRef: 1 }, { partialFilterExpression: { mpesaRef: { $type: 'string' } } });

module.exports = mongoose.model('Payment', paymentSchema);
