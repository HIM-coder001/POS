const mongoose = require('mongoose');

const DEVICE_TYPES = ['pos_terminal', 'tablet', 'mobile', 'printer', 'other'];

const deviceSchema = new mongoose.Schema({
  businessId:       { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch:           { type: String, required: true, trim: true },
  name:             { type: String, required: true, trim: true },
  code:             { type: String, required: true, trim: true, uppercase: true },
  type:             { type: String, enum: DEVICE_TYPES, default: 'pos_terminal' },
  serialNumber:     { type: String, default: '', trim: true },
  notes:            { type: String, default: '', trim: true },
  isActive:         { type: Boolean, default: true },
  lastSeenAt:       { type: Date, default: null },
  lastSeenBy:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastSeenByName:   { type: String, default: '' },
  registeredBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  registeredByName: { type: String, default: '' },
  revokedAt:        { type: Date, default: null },
  revokedBy:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  revokedByName:    { type: String, default: '' },
}, { timestamps: true });

deviceSchema.index({ businessId: 1, branch: 1, isActive: 1 });
deviceSchema.index({ businessId: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Device', deviceSchema);
module.exports.DEVICE_TYPES = DEVICE_TYPES;
