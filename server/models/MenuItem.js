const mongoose = require('mongoose');

const recipeIngredientSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, trim: true, default: '' },
  unit: { type: String, trim: true, default: 'unit' },
  quantity: { type: Number, required: true, min: 0.000001 },
}, { _id: false });

const menuItemSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  branch: { type: String, default: 'Nairobi Main Branch', index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  category: { type: String, default: 'General', trim: true },
  price: { type: Number, required: true, min: 0 },
  available: { type: Boolean, default: true },
  recipe: { type: [recipeIngredientSchema], default: [] },
}, { timestamps: true });

menuItemSchema.index({ businessId: 1, branch: 1, category: 1, name: 1 });

module.exports = mongoose.model('MenuItem', menuItemSchema);
