const mongoose = require('mongoose');

const productVariantSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch' },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, default: '', trim: true },
  productSku: { type: String, default: '', trim: true, uppercase: true },
  label: { type: String, required: true, trim: true },
  size: { type: String, default: '', trim: true },
  color: { type: String, default: '', trim: true },
  style: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true, uppercase: true },
  barcode: { type: String, default: '', trim: true },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, default: 0, min: 0 },
  stock: { type: Number, default: 0, min: 0 },
  reorderLevel: { type: Number, default: 5, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

productVariantSchema.index({ businessId: 1, branch: 1, sku: 1 }, { unique: true, partialFilterExpression: { sku: { $gt: '' } } });
productVariantSchema.index({ businessId: 1, branch: 1, barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $gt: '' } } });
productVariantSchema.index(
  { businessId: 1, branch: 1, product: 1, label: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
productVariantSchema.index({ businessId: 1, branch: 1, product: 1, isActive: 1 });

module.exports = mongoose.model('ProductVariant', productVariantSchema);
