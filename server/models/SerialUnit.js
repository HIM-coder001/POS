const mongoose = require('mongoose');
const { normalizeSerial } = require('../utils/serials');

const serialHistorySchema = new mongoose.Schema({
  status: { type: String, enum: ['in_stock', 'sold', 'written_off'], required: true },
  at: { type: Date, default: Date.now },
  reference: { type: String, trim: true, default: '' },
  note: { type: String, trim: true, default: '' },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: { type: String, trim: true, default: '' },
}, { _id: false });

const serialUnitSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch' },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true },
  serial: {
    type: String,
    required: true,
    trim: true,
    uppercase: true,
    set: normalizeSerial,
  },
  status: { type: String, enum: ['in_stock', 'sold', 'written_off'], default: 'in_stock' },
  costPrice: { type: Number, default: 0, min: 0 },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  warrantyMonths: { type: Number, default: 0, min: 0, max: 120 },
  receivedAt: { type: Date, default: Date.now },
  receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  receivedByName: { type: String, trim: true, default: '' },
  purchase: { type: mongoose.Schema.Types.ObjectId, ref: 'Purchase' },
  purchaseReference: { type: String, trim: true, default: '' },
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
  receiptNumber: { type: String, trim: true, default: '' },
  soldAt: { type: Date },
  soldByName: { type: String, trim: true, default: '' },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customerName: { type: String, trim: true, default: '' },
  warrantyStart: { type: Date },
  warrantyEnd: { type: Date },
  notes: { type: String, trim: true, default: '' },
  lastAdjustedAt: { type: Date },
  lastAdjustReason: { type: String, trim: true, default: '' },
  history: { type: [serialHistorySchema], default: [] },
}, { timestamps: true });

serialUnitSchema.index({ businessId: 1, branch: 1, serial: 1 }, { unique: true });
serialUnitSchema.index({ businessId: 1, branch: 1, product: 1, status: 1 });
serialUnitSchema.index({ businessId: 1, branch: 1, status: 1 });
serialUnitSchema.index({ businessId: 1, branch: 1, warrantyEnd: 1 });

module.exports = mongoose.model('SerialUnit', serialUnitSchema);
