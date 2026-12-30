const mongoose = require('mongoose');
const { nextVal } = require('./AtomicCounter');

const saleItemSerialSchema = new mongoose.Schema({
  serialUnit: { type: mongoose.Schema.Types.ObjectId, ref: 'SerialUnit', required: true },
  serial: { type: String, required: true, trim: true },
  warrantyEnd: { type: Date, default: null },
}, { _id: false });

const saleItemVariantSchema = new mongoose.Schema({
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductVariant', required: true },
  label: { type: String, default: '', trim: true },
  size: { type: String, default: '', trim: true },
  color: { type: String, default: '', trim: true },
  style: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true },
}, { _id: false });

const saleItemWholesaleTierSchema = new mongoose.Schema({
  minQuantity: { type: Number, required: true },
  price: { type: Number, required: true },
  basePrice: { type: Number, default: 0 },
}, { _id: false });

const creditSaleSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  customerName: { type: String, default: '', trim: true },
  amount: { type: Number, required: true, min: 0 },
  balanceBefore: { type: Number, default: 0 },
  balanceAfter: { type: Number, default: 0 },
  creditLimit: { type: Number, default: 0 },
}, { _id: false });

const saleItemBulkUnitSchema = new mongoose.Schema({
  name: { type: String, default: '', trim: true },
  baseUnit: { type: String, default: '', trim: true },
  factor: { type: Number, default: 1 },
  baseQuantity: { type: Number, default: 0 },
}, { _id: false });

const saleItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', default: null },
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceItem', default: null },
  name: String,
  sku: String,
  price: Number,
  costPrice: Number, // unit cost snapshot at time of sale (for accurate COGS)
  quantity: { type: Number, required: true, min: 0.000001 },
  subtotal: Number,
  serials: { type: [saleItemSerialSchema], default: undefined },
  variant: { type: saleItemVariantSchema, default: undefined },
  wholesaleTier: { type: saleItemWholesaleTierSchema, default: undefined },
  bulkUnit: { type: saleItemBulkUnitSchema, default: undefined },
});

const ingredientUsageSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, default: '' },
  unit: { type: String, default: 'unit' },
  quantity: { type: Number, required: true, min: 0.000001 },
}, { _id: false });

const batchUsageSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, default: '' },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'PharmacyBatch', required: true },
  batchNumber: { type: String, default: '' },
  expiryDate: { type: Date },
  quantity: { type: Number, required: true, min: 0.000001 },
  costPrice: { type: Number, default: 0 },
}, { _id: false });

const prescriptionSchema = new mongoose.Schema({
  patientName: { type: String, required: true, trim: true },
  prescriberName: { type: String, required: true, trim: true },
  prescriptionNumber: { type: String, required: true, trim: true },
  notes: { type: String, trim: true, default: '' },
}, { _id: false });

const ageVerificationItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, default: '' },
  quantity: { type: Number, required: true, min: 0.000001 },
}, { _id: false });

const ageVerificationSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  customerName: { type: String, default: '' },
  dateOfBirth: { type: Date, required: true },
  nationalId: { type: String, required: true, trim: true },
  ageAtPurchase: { type: Number, required: true, min: 0 },
  minimumAge: { type: Number, default: 18 },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  verifiedByName: { type: String, default: '' },
  verifiedAt: { type: Date, default: Date.now },
  items: { type: [ageVerificationItemSchema], default: [] },
}, { _id: false });

const saleSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  receiptNumber: { type: String, unique: true },
  items: [saleItemSchema],
  subtotal:    { type: Number, required: true },
  vatAmount:   { type: Number, default: 0 },
  vatRate:     { type: Number, default: 16 },
  discount:    { type: Number, default: 0 },
  pointsRedeemed: { type: Number, default: 0 },
  grandTotal:  { type: Number, required: true },
  paymentMethod: {
    type: String,
    enum: ['cash', 'card', 'mpesa', 'split', 'credit'],
    required: true,
  },
  mpesaRef: { type: String },
  splitPayments: [{
    method: { type: String, enum: ['cash', 'card', 'mpesa'] },
    amount: { type: Number, required: true },
    ref:    { type: String },
  }],
  cashier:      { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  cashierName:  String,
  customer:     { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customerName: String,
  branch:  { type: String, default: 'Nairobi Main Branch' },
  source:  { type: String, enum: ['pos', 'restaurant', 'service'], default: 'pos' },
  restaurantOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'RestaurantOrder', default: null },
  appointment: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', default: null },
  ingredientUsage: { type: [ingredientUsageSchema], default: [] },
  batchUsage: { type: [batchUsageSchema], default: [] },
  prescription: { type: prescriptionSchema, default: undefined },
  ageVerification: { type: ageVerificationSchema, default: undefined },
  creditSale: { type: creditSaleSchema, default: undefined },
  status:  { type: String, enum: ['completed', 'refunded', 'voided'], default: 'completed' },
  refundedAt:   { type: Date },
  refundReason: { type: String },
  // Additive hardening fields: idempotent checkout & explicit STK whole-shilling rounding audit.
  idempotencyKey:  { type: String },
  idempotencyHash: { type: String },
  mpesaChargedAmount: { type: Number, default: null },
  roundingAdjustment: { type: Number, default: 0 },
}, { timestamps: true });

saleSchema.index({ businessId: 1, branch: 1, createdAt: -1, _id: -1 });
saleSchema.index({ businessId: 1, branch: 1, status: 1, createdAt: -1, _id: -1 });
saleSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $gt: '' } } }
);
saleSchema.index(
  { restaurantOrder: 1 },
  { unique: true, partialFilterExpression: { restaurantOrder: { $type: 'objectId' } } }
);
saleSchema.index(
  { appointment: 1 },
  { unique: true, partialFilterExpression: { appointment: { $type: 'objectId' } } }
);

/**
 * Auto-generate receipt number using an atomic MongoDB counter.
 * Replaces the old countDocuments() approach which had a race condition
 * that could produce duplicate receipt numbers under concurrent load.
 */
saleSchema.pre('save', async function (next) {
  if (!this.receiptNumber) {
    const seq = await nextVal('receipt', this.$session());
    this.receiptNumber = `POS-${String(seq).padStart(5, '0')}`;
  }
  next();
});

module.exports = mongoose.model('Sale', saleSchema);
