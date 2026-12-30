const mongoose = require('mongoose');

const serviceItemSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch' },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  category: { type: String, default: 'General', trim: true, maxlength: 60 },
  price: { type: Number, required: true, min: 0 },
  durationMinutes: { type: Number, required: true, min: 5, max: 480 },
  available: { type: Boolean, default: true },
}, { timestamps: true });

serviceItemSchema.index({ businessId: 1, branch: 1, category: 1, name: 1 });

module.exports = mongoose.model('ServiceItem', serviceItemSchema);
