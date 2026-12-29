const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const { z } = require('zod');
const Supplier = require('../models/Supplier');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateQuery } = require('../middleware/zodValidate');
const { emptyToUndefined, optionalNumber, searchParam } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');

const SUPPLIER_FIELDS = ['name', 'contact', 'email', 'phone', 'address', 'reliabilityScore'];

const supplierCreateSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(200),
  contact: z.string().trim().max(200).optional(),
  email: z.preprocess(emptyToUndefined, z.string().trim().email('Invalid email address').max(200).optional()),
  phone: z.string().trim().max(50).optional(),
  address: z.string().max(500).optional(),
  reliabilityScore: optionalNumber({ min: 0, max: 100 }),
}).strip();

const supplierUpdateSchema = supplierCreateSchema.partial();

const supplierQuerySchema = z.object({
  search: searchParam,
}).strip();

const requireSupplierName = (req, res, next) => {
  if (!req.body || typeof req.body.name !== 'string' || !req.body.name.trim()) {
    return res.status(400).json({ message: 'Supplier name is required' });
  }
  return next();
};

const pickSupplierFields = (source) => SUPPLIER_FIELDS.reduce((result, field) => {
  if (source[field] !== undefined) result[field] = source[field];
  return result;
}, {});

// GET /api/suppliers — list all active suppliers
router.get('/', protect, requirePermission('suppliers'), requireModule('suppliers'), validateQuery(supplierQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user, { isActive: true });
    if (req.query.search) {
      filter.name = { $regex: escapeRegex(req.query.search), $options: 'i' };
    }
    const suppliers = await Supplier.find(filter).sort({ name: 1 });
    res.json(suppliers);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/suppliers — create a new supplier
router.post('/', protect, requirePermission('suppliers'), requireModule('suppliers'), requireSupplierName, validateBody(supplierCreateSchema), async (req, res) => {
  try {
    const supplier = await Supplier.create({
      ...pickSupplierFields(req.body),
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
    });
    res.status(201).json(supplier);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/suppliers/:id — update a supplier
router.put('/:id', protect, requirePermission('suppliers'), requireModule('suppliers'), validateBody(supplierUpdateSchema), async (req, res) => {
  try {
    const supplier = await Supplier.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: pickSupplierFields(req.body) },
      { new: true, runValidators: true }
    );
    if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
    res.json(supplier);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// DELETE /api/suppliers/:id — soft delete (set isActive = false)
router.delete('/:id', protect, requirePermission('suppliers'), requireModule('suppliers'), async (req, res) => {
  try {
    const supplier = await Supplier.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: { isActive: false } },
      { new: true }
    );
    if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
    res.json({ message: 'Supplier deactivated', supplier });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
