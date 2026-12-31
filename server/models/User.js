const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ROLE_KEYS, PERMISSION_KEYS } = require('../config/roles');

const userSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 6 },
  role: { type: String, enum: ROLE_KEYS, default: 'cashier' },
  permissions: { type: [{ type: String, enum: PERMISSION_KEYS }], default: undefined },
  branch: { type: String, default: 'Nairobi Main Branch' },
  avatar: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  emailVerified: { type: Boolean, default: true },
  setupComplete: { type: Boolean, default: false },
  // OTP for 2FA login / signup email verification
  otpHash:       { type: String },
  otpExpires:    { type: Date },
  otpAttempts:   { type: Number, default: 0 },
  trustedDevices: [{
    tokenHash: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, default: Date.now },
  }],
  // Password reset
  passwordResetToken:   { type: String },
  passwordResetExpires: { type: Date   },
}, { timestamps: true });

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare passwords
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
