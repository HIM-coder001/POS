const mongoose = require('mongoose');
const { nextVal } = require('./AtomicCounter');

const orderItemSchema = new mongoose.Schema({
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  notes: { type: String, default: '', trim: true, maxlength: 300 },
  subtotal: { type: Number, required: true, min: 0 },
});

const restaurantOrderSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  orderNumber: { type: String, unique: true },
  orderType: { type: String, enum: ['dine_in', 'takeaway'], default: 'dine_in' },
  table: { type: mongoose.Schema.Types.ObjectId, ref: 'DiningTable', default: null },
  tableName: { type: String, default: '' },
  items: [orderItemSchema],
  subtotal: { type: Number, required: true },
  total: { type: Number, required: true },
  notes: { type: String, default: '', trim: true, maxlength: 500 },
  status: {
    type: String,
    enum: ['open', 'pending', 'preparing', 'ready', 'served', 'completed', 'cancelled'],
    default: 'open',
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdByName: String,
  paymentStatus: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
  paymentMethod: { type: String, enum: ['cash', 'card', 'mpesa'], default: null },
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', default: null },
  receiptNumber: { type: String, default: '' },
  mpesaRef: { type: String, default: '' },
  settledAt: Date,
  settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  settledByName: { type: String, default: '' },
  sentAt: Date,
  readyAt: Date,
  servedAt: Date,
  completedAt: Date,
  cancelledAt: Date,
  branch: { type: String, default: 'Nairobi Main Branch' },
}, { timestamps: true });

restaurantOrderSchema.index({ businessId: 1, branch: 1, status: 1, createdAt: -1 });
restaurantOrderSchema.index({ businessId: 1, branch: 1, table: 1, status: 1 });
restaurantOrderSchema.index({ businessId: 1, branch: 1, createdAt: -1, _id: -1 });

restaurantOrderSchema.pre('save', async function (next) {
  if (!this.orderNumber) {
    try {
      const seq = await nextVal('restaurantOrder', this.$session());
      this.orderNumber = `ORD-${String(seq).padStart(5, '0')}`;
    } catch (err) {
      return next(err);
    }
  }
  next();
});

module.exports = mongoose.model('RestaurantOrder', restaurantOrderSchema);
