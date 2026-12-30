const mongoose = require('mongoose');

const paymentAccountSchema = new mongoose.Schema({
  id:        { type: String, default: '' },
  name:      { type: String, required: true, trim: true },
  type:      { type: String, enum: ['cash', 'mpesa', 'card', 'bank'], default: 'cash' },
  number:    { type: String, default: '' },
  isDefault: { type: Boolean, default: false },
}, { _id: false });

const businessSettingSchema = new mongoose.Schema({
  businessId:     { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch:         { type: String, required: true },
  businessType:   { type: String, enum: ['supermarket', 'restaurant', 'pharmacy', 'fashion', 'electronics', 'hardware', 'general_retail', 'wholesale', 'salon', 'liquor'], default: null },
  enabledModules: { type: [String], default: undefined },
  rolePermissions: { type: mongoose.Schema.Types.Mixed, default: undefined },
  branchLocation: { type: String, default: '' },
  // Business Information
  name:           { type: String,  default: 'Beauty Park' },
  address:        { type: String,  default: 'Nairobi' },
  phone:          { type: String,  default: '+254 7XX XXX XXX' },
  email:          { type: String,  default: 'info@business.co.ke' },
  kraPin:         { type: String,  default: 'A001234567Z' },
  industry:       { type: String,  default: 'Clothing & Apparel' },
  logoUrl:        { type: String,  default: '' },

  // Tax & Regional
  currency:       { type: String,  default: 'KES' },
  timezone:       { type: String,  default: 'Africa/Nairobi' },
  vatEnabled:     { type: Boolean, default: true },
  vatRate:        { type: Number,  default: 16 },

  // Receipt
  receiptHeader:  { type: String,  default: 'Thank you for shopping with us!' },
  receiptFooter:  { type: String,  default: 'Goods once sold cannot be returned. Thank you!' },
  receiptShowLogo:{ type: Boolean, default: true },

  // Receipt Customization
  receiptPhone:             { type: String,  default: '' },
  receiptAddress:           { type: String,  default: '' },
  receiptFontType:          { type: String,  enum: ['Arial', 'Courier New', 'Georgia', 'Times New Roman', 'Verdana'], default: 'Arial' },
  receiptFontSize:          { type: String,  enum: ['small', 'medium', 'large'], default: 'medium' },
  receiptShowTaxBreakdown:  { type: Boolean, default: false },
  receiptShowServedBy:      { type: Boolean, default: true },
  receiptShowDateTime:      { type: Boolean, default: true },

  // Business Rules
  preventOverselling:          { type: Boolean, default: true },
  requireManagerApprovalRemove:{ type: Boolean, default: false },
  allowDiscounts:              { type: Boolean, default: true },
  requireCustomerOnSale:       { type: Boolean, default: false },
  allowRefunds:                { type: Boolean, default: true },

  // Numbering
  receiptPrefix:   { type: String,  default: 'POS' },
  receiptNextNum:  { type: Number,  default: 1 },

  // Branding / Theme
  brandColor:      { type: String,  default: '#087F5B' },
  brandColorName:  { type: String,  default: 'Duka Emerald' },

  // Payment Gateways — which methods are enabled at checkout
  gatewayMpesa:    { type: Boolean, default: true  },
  gatewayCash:     { type: Boolean, default: true  },
  gatewayCard:     { type: Boolean, default: true  },
  gatewaySplit:    { type: Boolean, default: true  },
  paymentAccounts: { type: [paymentAccountSchema], default: undefined },

  // Subscription
  subscriptionPlan:         { type: String,  enum: ['starter', 'professional', 'enterprise'], default: null },
  subscriptionBillingCycle: { type: String,  enum: ['monthly', 'yearly'], default: null },
  subscriptionStatus:       { type: String,  enum: ['active', 'trialing', 'overdue', 'none'], default: 'none' },
  subscriptionTrialUsed:    { type: Boolean, default: false },
  subscriptionTrialStartedAt:{ type: Date,   default: null },
  subscriptionTrialEndsAt:  { type: Date,    default: null },
  subscriptionPaymentStatus:{ type: String,  enum: ['none', 'pending', 'paid', 'failed', 'cancelled'], default: 'none' },
  subscriptionPaymentRef:   { type: String,  default: '' },
  subscriptionPaymentPhone: { type: String,  default: '' },
  subscriptionPaymentAmount:{ type: Number,  default: 0 },
  subscriptionPaidAt:       { type: Date,    default: null },
  subscriptionExpiresAt:     { type: Date,    default: null },
}, { timestamps: true });

// One settings record per branch per business
businessSettingSchema.index({ businessId: 1, branch: 1 }, { unique: true });

module.exports = mongoose.model('BusinessSetting', businessSettingSchema);
