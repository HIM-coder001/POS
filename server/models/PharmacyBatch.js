const mongoose = require('mongoose');

const pharmacyBatchSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch', index: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  productName: { type: String, trim: true, default: '' },
  batchNumber: { type: String, required: true, trim: true },
  quantity: { type: Number, required: true, min: 0, default: 0 },
  initialQuantity: { type: Number, required: true, min: 0, default: 0 },
  expiryDate: { type: Date, required: true, index: true },
  costPrice: { type: Number, default: 0, min: 0 },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  receivedByName: { type: String, trim: true, default: '' },
  receivedAt: { type: Date, default: Date.now },
  lastAdjustedAt: { type: Date },
  lastAdjustReason: { type: String, trim: true, maxlength: 300 },
}, { timestamps: true });

pharmacyBatchSchema.index({ businessId: 1, branch: 1, product: 1, expiryDate: 1 });
pharmacyBatchSchema.index(
  { businessId: 1, branch: 1, product: 1, batchNumber: 1, expiryDate: 1 },
  { unique: true }
);
pharmacyBatchSchema.index({ businessId: 1, branch: 1, expiryDate: 1, quantity: 1 });

module.exports = mongoose.model('PharmacyBatch', pharmacyBatchSchema);
