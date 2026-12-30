const mongoose = require('mongoose');

const purchaseItemSchema = new mongoose.Schema({
  product:    { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  variant:    { type: mongoose.Schema.Types.ObjectId, ref: 'ProductVariant' },
  variantLabel: { type: String, default: '', trim: true },
  productName: { type: String, required: true, trim: true },
  quantity:    { type: Number, required: true, min: 1 },
  unitCost:    { type: Number, required: true, min: 0.01 },
  quantityReceived: { type: Number, default: 0, min: 0 },
  batchNumber: { type: String, default: '', trim: true },
  expiryDate:   { type: Date },
  serials:      { type: [String], default: undefined },
  subtotal:    { type: Number }, // computed pre-save: quantity * unitCost
});

const purchaseSchema = new mongoose.Schema({
  businessId:   { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  supplier:     { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  branch:       { type: String, default: 'Nairobi Main Branch' },
  referenceNumber: { type: String, trim: true, default: '' },
  warehouse:    { type: String, trim: true, default: '' },
  expectedDeliveryDate: { type: Date },
  status:       { type: String, enum: ['draft', 'sent', 'partial', 'received', 'cancelled'], default: 'received' },
  paymentStatus:{ type: String, enum: ['unpaid', 'part_paid', 'paid'], default: 'unpaid' },
  paymentMethod:{ type: String, enum: ['cash', 'bank', 'mobile_money', 'card', 'credit', 'mixed'], default: 'credit' },
  dueDate:      { type: Date },
  paidAmount:   { type: Number, default: 0, min: 0 },
  subtotal:     { type: Number, default: 0 },
  taxAmount:    { type: Number, default: 0 },
  shippingCost: { type: Number, default: 0 },
  additionalCharges: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  amountReceived: { type: Number, default: 0 },
  location:     { type: String, trim: true, default: '' },
  supplierInvoiceNumber: { type: String, trim: true, default: '' },
  notes:        { type: String, default: '' },
  internalNotes:{ type: String, default: '' },
  attachments:  [{
    name: { type: String, trim: true },
    url:  { type: String, trim: true },
    type: { type: String, trim: true },
  }],
  items:        {
    type: [purchaseItemSchema],
    validate: {
      validator: (v) => v.length >= 1,
      message: 'A purchase must have at least one item.',
    },
  },
  purchaseDate: { type: Date, required: true },
  totalCost:    { type: Number, required: true }, // sum of item subtotals, computed pre-save
  balanceDue:   { type: Number, default: 0 },
  receivedAt:   { type: Date },
  createdBy:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

purchaseSchema.index({ businessId: 1, branch: 1, purchaseDate: -1 });

// Pre-save hook: compute each item's subtotal, then derive totalCost
purchaseSchema.pre('save', function (next) {
  this.items.forEach((item) => {
    item.subtotal = item.quantity * item.unitCost;
  });
  this.subtotal = this.items.reduce((sum, item) => sum + item.subtotal, 0);
  const charges = Number(this.taxAmount || 0)
    + Number(this.shippingCost || 0)
    + Number(this.additionalCharges || 0)
    - Number(this.discountAmount || 0);
  this.totalCost = Math.max(0, this.subtotal + charges);
  this.balanceDue = Math.max(0, this.totalCost - (Number(this.paidAmount) || 0));
  if ((this.status === 'received' || this.status === 'partial') && !this.receivedAt) {
    this.receivedAt = new Date();
  }
  next();
});

module.exports = mongoose.model('Purchase', purchaseSchema);
