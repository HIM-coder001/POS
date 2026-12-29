const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Category = require('../models/Category');
const Product = require('../models/Product');
const { protect } = require('../middleware/auth');
const { requirePermission, requireAnyPermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateQuery } = require('../middleware/zodValidate');
const { searchParam } = require('../validators/common');
const { businessFilter, businessIdOf, tenantFilter } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(100),
  description: z.string().max(500).optional(),
}).strip();

const categoryUpdateSchema = categoryCreateSchema.partial();

const categoryQuerySchema = z.object({
  search: searchParam,
}).strip();

const requireCategoryName = (req, res, next) => {
  if (!req.body || typeof req.body.name !== 'string' || !req.body.name.trim()) {
    return res.status(400).json({ message: 'Category name is required' });
  }
  return next();
};

// GET /api/categories — list all active categories with product count
router.get('/', protect, requireModule('products'), requireAnyPermission('products_view', 'pos', 'inventory'), validateQuery(categoryQuerySchema), async (req, res) => {
  try {
    const filter = businessFilter(req.user, { isActive: true });
    if (req.query.search) {
      filter.name = { $regex: escapeRegex(req.query.search), $options: 'i' };
    }
    const categories = await Category.find(filter).sort({ name: 1 });

    // Attach product count to each category (current branch)
    const withCounts = await Promise.all(
      categories.map(async (cat) => {
        const count = await Product.countDocuments(tenantFilter(req.user, { category: cat.name, isActive: true }));
        return { ...cat.toJSON(), productCount: count };
      })
    );

    res.json(withCounts);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/categories — create a new category
router.post('/', protect, requireModule('products'), requirePermission('products_edit'), requireCategoryName, validateBody(categoryCreateSchema), async (req, res) => {
  try {
    const { description } = req.body;
    const cleanName = req.body.name.trim();

    const existing = await Category.findOne(businessFilter(req.user, {
      name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' },
    }));
    if (existing) return res.status(400).json({ message: 'Category already exists' });

    const category = await Category.create({
      name: cleanName,
      description,
      businessId: businessIdOf(req.user),
    });
    res.status(201).json(category);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/categories/:id — update category name/description
router.put('/:id', protect, requireModule('products'), requirePermission('products_edit'), validateBody(categoryUpdateSchema), async (req, res) => {
  try {
    const { name, description } = req.body;
    const category = await Category.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!category) return res.status(404).json({ message: 'Category not found' });

    const oldName = category.name;

    // If name changed, update all products with the old name (across this business)
    if (name && name.trim() !== oldName) {
      const cleanName = name.trim();
      const duplicate = await Category.findOne(businessFilter(req.user, {
        name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' },
        _id: { $ne: category._id },
      }));
      if (duplicate) return res.status(400).json({ message: 'Another category with this name already exists' });

      await Product.updateMany(
        businessFilter(req.user, { category: oldName }),
        { $set: { category: cleanName } }
      );
      category.name = cleanName;
    }

    if (description !== undefined) category.description = description;
    await category.save();

    res.json(category);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE /api/categories/:id — soft delete, only if no products use it
router.delete('/:id', protect, requireModule('products'), requirePermission('products_delete'), async (req, res) => {
  try {
    const category = await Category.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!category) return res.status(404).json({ message: 'Category not found' });

    const count = await Product.countDocuments(businessFilter(req.user, { category: category.name, isActive: true }));
    if (count > 0) {
      return res.status(400).json({
        message: `Cannot delete: ${count} product(s) still use this category. Reassign them first.`,
      });
    }

    category.isActive = false;
    await category.save();
    res.json({ message: 'Category deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
