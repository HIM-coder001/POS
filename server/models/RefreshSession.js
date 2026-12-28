const mongoose = require('mongoose');

const refreshSessionSchema = new mongoose.Schema({
  user:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  businessId:  { type: mongoose.Schema.Types.ObjectId, default: null },
  branch:      { type: String, default: '' },
  tokenHash:   { type: String, required: true, unique: true },
  familyId:    { type: String, required: true, index: true },
  expiresAt:   { type: Date, required: true },
  revokedAt:   { type: Date, default: null },
  replacedByHash: { type: String, default: null },
  revokedReason:  { type: String, default: null },
}, { timestamps: true });

refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshSessionSchema.index({ user: 1, revokedAt: 1 });

module.exports = mongoose.model('RefreshSession', refreshSessionSchema);
