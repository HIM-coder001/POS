const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

categorySchema.index({ businessId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Category', categorySchema);
