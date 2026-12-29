const mongoose = require('mongoose');

const diningTableSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch', index: true },
  name: { type: String, required: true, trim: true },
  capacity: { type: Number, default: 4, min: 1 },
  zone: { type: String, default: '', trim: true },
  status: { type: String, enum: ['available', 'occupied', 'reserved'], default: 'available' },
}, { timestamps: true });

diningTableSchema.index(
  { businessId: 1, branch: 1, name: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } }
);

module.exports = mongoose.model('DiningTable', diningTableSchema);
