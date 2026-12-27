const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
    index: true,
  },
  branch: {
    type: String,
    default: 'Nairobi Main Branch',
  },
  category: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  description: {
    type: String,
    default: '',
    trim: true,
    maxlength: 500,
  },
  amount: {
    type: Number,
    required: true,
    min: 0.01,
    max: 999999999.99,
  },
  date: {
    type: Date,
    required: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
}, { timestamps: true });

expenseSchema.index({ businessId: 1, branch: 1, date: -1 });

module.exports = mongoose.model('Expense', expenseSchema);
