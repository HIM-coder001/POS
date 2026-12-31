const mongoose = require('mongoose');
const { nextVal } = require('./AtomicCounter');

const CATEGORY_PREFIX_MAP = {
  beverages: 'BEV',
  bakery: 'BAK',
  dairy: 'DAI',
  electronics: 'ELE',
  fmcg: 'FMC',
  groceries: 'GRO',
  grains: 'GRA',
  snacks: 'SNA',
  household: 'HOU',
  cosmetics: 'COS',
  stationery: 'STA',
};

function getCategorySkuPrefix(category) {
  const raw = String(category || 'GEN').trim();
  const normalized = raw.toLowerCase();

  if (CATEGORY_PREFIX_MAP[normalized]) {
    return CATEGORY_PREFIX_MAP[normalized];
  }

  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return 'GEN';

  if (cleaned.length >= 3) {
    return cleaned.slice(0, 3);
  }

  return cleaned.padEnd(3, 'X');
}

const wholesaleTierSchema = new mongoose.Schema({
  minQuantity: { type: Number, required: true, min: 2 },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const bulkUnitSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  factor: { type: Number, required: true, min: 0.000001 },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const productSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },

  // ── Identifiers ───────────────────────────────────────────────────────────
  // productId: human-readable marketplace-style ID (e.g. RE-GRC-00042)
  productId: { type: String, trim: true },
  // sku: internal inventory tracking code (e.g. GRO-00042)
  sku:       { type: String, uppercase: true, trim: true },
  // barcode: EAN/UPC for scanning (e.g. 5000112637922)
  barcode:   { type: String, default: '', trim: true },

  // ── Product details ───────────────────────────────────────────────────────
  name:          { type: String, required: true, trim: true },
  brand:         { type: String, default: '', trim: true, maxlength: 100 },
  category:      { type: String, required: true, trim: true },
  price:         { type: Number, required: true, min: 0 },
  costPrice:     { type: Number, default: 0 },
  image:         { type: String, default: '' },
  imagePublicId: { type: String, default: '', trim: true },
  unit:          { type: String, default: 'unit' }, // unit | kg | g | litre | ml | pack | box | dozen
  vatApplicable: { type: Boolean, default: true },
  requiresPrescription: { type: Boolean, default: false },
  ageRestricted: { type: Boolean, default: false },
  trackSerials: { type: Boolean, default: false },
  warrantyMonths: { type: Number, default: 0, min: 0, max: 120 },
  hasVariants: { type: Boolean, default: false },
  wholesaleTiers: { type: [wholesaleTierSchema], default: [] },
  bulkUnits: { type: [bulkUnitSchema], default: [] },
  isActive:      { type: Boolean, default: true },

  // ── Stock ─────────────────────────────────────────────────────────────────
  stock:        { type: Number, default: 0, min: 0 },
  reorderLevel: { type: Number, default: 10 },
  supplier:     { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  branch:       { type: String, default: 'Nairobi Main Branch' },
}, { timestamps: true });

// ── Indexes ───────────────────────────────────────────────────────────────────
productSchema.index({ name: 'text', sku: 'text', barcode: 'text' });
productSchema.index({ businessId: 1, productId: 1 }, { unique: true, partialFilterExpression: { productId: { $type: 'string' } } });
productSchema.index({ businessId: 1, branch: 1, sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: 'string' } } });
productSchema.index({ businessId: 1, branch: 1, barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $gt: '' } } });
productSchema.index({ businessId: 1, branch: 1, isActive: 1, createdAt: -1 });
productSchema.index({ businessId: 1, branch: 1, isActive: 1, createdAt: -1, _id: -1 });
productSchema.index({ businessId: 1, branch: 1, isActive: 1, category: 1 });

// ── Virtual: stock status ─────────────────────────────────────────────────────
productSchema.virtual('stockStatus').get(function () {
  if (this.stock === 0)               return 'out_of_stock';
  if (this.stock <= this.reorderLevel) return 'low_stock';
  return 'in_stock';
});

// ── Auto-generate productId / SKU before first save ───────────────────────────
productSchema.pre('save', async function (next) {
  const businessKey = this.businessId ? String(this.businessId) : 'legacy';
  const branchKey = this.branch || 'default';
  const cat = getCategorySkuPrefix(this.category);

  if (!this.productId) {
    // Format: RE-<CATEGORY_3CHARS>-<5 digit number>
    try {
      const seq = await nextVal(`productId:${businessKey}:${cat}`);
      this.productId = `RE-${cat}-${String(seq).padStart(5, '0')}`;
    } catch (err) { return next(err); }
  }

  if (!this.sku) {
    try {
      const seq = await nextVal(`sku:${businessKey}:${branchKey}:${cat}`);
      this.sku = `${cat}-${String(seq).padStart(5, '0')}`;
    } catch (err) { return next(err); }
  }

  next();
});

productSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.model('Product', productSchema);
