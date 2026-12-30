const mongoose = require('mongoose');

const branchSchema = new mongoose.Schema({
  businessId:       { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  name:             { type: String, required: true, trim: true },
  nameKey:          { type: String, required: true, trim: true, lowercase: true },
  location:         { type: String, default: '', trim: true },
  phone:            { type: String, default: '', trim: true },
  isMain:           { type: Boolean, default: false },
  isActive:         { type: Boolean, default: true },
  createdBy:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdByName:    { type: String, default: '' },
  deactivatedAt:    { type: Date, default: null },
}, { timestamps: true });

branchSchema.index({ businessId: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model('Branch', branchSchema);
