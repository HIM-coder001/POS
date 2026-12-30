const mongoose = require('mongoose');
const { nextVal } = require('./AtomicCounter');

const appointmentItemSchema = new mongoose.Schema({
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceItem', required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  durationMinutes: { type: Number, required: true, min: 1 },
  quantity: { type: Number, required: true, min: 1, default: 1 },
  subtotal: { type: Number, required: true, min: 0 },
});

const appointmentSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  appointmentNumber: { type: String, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
  customerName: { type: String, default: 'Walk-in', trim: true, maxlength: 120 },
  customerPhone: { type: String, default: '', trim: true, maxlength: 40 },
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  staffName: { type: String, default: '', trim: true },
  items: [appointmentItemSchema],
  subtotal: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  totalDuration: { type: Number, required: true, min: 1 },
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  notes: { type: String, default: '', trim: true, maxlength: 500 },
  status: {
    type: String,
    enum: ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'],
    default: 'scheduled',
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdByName: String,
  confirmedAt: Date,
  startedAt: Date,
  completedAt: Date,
  cancelledAt: Date,
  noShowAt: Date,
  paymentStatus: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
  paymentMethod: { type: String, enum: ['cash', 'card', 'mpesa'], default: null },
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', default: null },
  receiptNumber: { type: String, default: '' },
  mpesaRef: { type: String, default: '' },
  settledAt: Date,
  settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  settledByName: { type: String, default: '' },
  branch: { type: String, default: 'Nairobi Main Branch' },
}, { timestamps: true });

appointmentSchema.index({ businessId: 1, branch: 1, startAt: 1 });
appointmentSchema.index({ businessId: 1, branch: 1, staff: 1, startAt: 1 });
appointmentSchema.index({ businessId: 1, branch: 1, status: 1, startAt: 1 });
appointmentSchema.index({ businessId: 1, branch: 1, createdAt: -1, _id: -1 });

appointmentSchema.pre('save', async function (next) {
  if (!this.appointmentNumber) {
    try {
      const seq = await nextVal('appointment', this.$session());
      this.appointmentNumber = `APT-${String(seq).padStart(5, '0')}`;
    } catch (err) {
      return next(err);
    }
  }
  next();
});

module.exports = mongoose.model('Appointment', appointmentSchema);
