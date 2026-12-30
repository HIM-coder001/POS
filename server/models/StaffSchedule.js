const mongoose = require('mongoose');

const staffScheduleSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch' },
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  staffName: { type: String, default: '', trim: true },
  dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
  startTime: { type: String, default: '09:00' },
  endTime: { type: String, default: '17:00' },
  isOff: { type: Boolean, default: false },
}, { timestamps: true });

staffScheduleSchema.index(
  { businessId: 1, branch: 1, staff: 1, dayOfWeek: 1 },
  { unique: true }
);

module.exports = mongoose.model('StaffSchedule', staffScheduleSchema);
