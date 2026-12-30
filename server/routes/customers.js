const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const { z } = require('zod');
const Customer = require('../models/Customer');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateQuery } = require('../middleware/zodValidate');
const { emptyToUndefined, optionalNumber, pageParam, limitParam, searchParam, requiredNumber, boolish } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');
const { escapeRegex } = require('../utils/pagination');
const { parseDateOfBirth, isFutureDateOfBirth } = require('../utils/age');

const BASE_CUSTOMER_FIELDS = ['name', 'phone', 'email', 'notes', 'creditLimit', 'dateOfBirth', 'nationalId', 'isWholesale'];
const ADMIN_CREDIT_FIELDS = ['creditBalance', 'loyaltyPoints'];
const MANAGER_ROLES = new Set(['admin', 'manager']);

const optionalEmail = z.preprocess(
  emptyToUndefined,
  z.string().trim().email('Invalid email address').max(200).optional()
);

const optionalDateOfBirth = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.union([z.string(), z.date()]).optional()
).transform((value, ctx) => {
  if (value === undefined) return undefined;
  const dob = parseDateOfBirth(value);
  if (!dob) {
    ctx.addIssue({ code: 'custom', message: 'Date of birth must be a valid date (YYYY-MM-DD)' });
    return z.NEVER;
  }
  if (isFutureDateOfBirth(dob)) {
    ctx.addIssue({ code: 'custom', message: 'Date of birth cannot be in the future' });
    return z.NEVER;
  }
  if (dob.getUTCFullYear() < 1900) {
    ctx.addIssue({ code: 'custom', message: 'Date of birth is out of range' });
    return z.NEVER;
  }
  return dob;
});

const optionalNationalId = z.preprocess(
  emptyToUndefined,
  z.string().trim().max(50, 'National ID must be at most 50 characters').optional()
);

const customerCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  phone: z.string().trim().min(1, 'Phone is required').max(50),
  email: optionalEmail,
  dateOfBirth: optionalDateOfBirth,
  nationalId: optionalNationalId,
  notes: z.string().trim().max(1000).optional(),
  creditLimit: optionalNumber({ min: 0, max: 1e12 }),
  isWholesale: boolish.optional(),
  creditBalance: optionalNumber({ max: 1e12 }),
  loyaltyPoints: optionalNumber({ min: 0, max: 1e9 }),
}).strip();

const customerUpdateSchema = customerCreateSchema.partial();

const customerQuerySchema = z.object({
  search: searchParam,
  tier: z.preprocess(emptyToUndefined, z.string().trim().max(50).optional()),
  page: pageParam(1),
  limit: limitParam(100, 20),
}).strip();

const creditSchema = z.object({
  amount: requiredNumber(),
  note: z.string().trim().max(300).optional(),
}).strip().refine((data) => data.amount !== 0, { message: 'A non-zero numeric amount is required', path: ['amount'] });

const checkCreditAmount = (req, res, next) => {
  const { amount } = req.body || {};
  const delta = Number(amount);
  if (amount === undefined || amount === null || !Number.isFinite(delta) || delta === 0) {
    return res.status(400).json({ message: 'A non-zero numeric amount is required' });
  }
  return next();
};

const pickCustomerFields = (source, fields) => fields.reduce((result, field) => {
  if (source[field] !== undefined) result[field] = source[field];
  return result;
}, {});

// Cashiers can create/edit customers at checkout, but only admin/manager may set credit or points directly.
const guardDirectCredit = (req, res, next) => {
  if (!MANAGER_ROLES.has(req.user?.role)
    && (req.body?.creditBalance !== undefined || req.body?.loyaltyPoints !== undefined)) {
    return res.status(403).json({ message: 'Only admin or manager can set credit balance or loyalty points directly' });
  }
  return next();
};

// GET /api/customers
router.get('/', protect, requireModule('customers'), requirePermission('customers'), validateQuery(customerQuerySchema), async (req, res) => {
  try {
    const { search, tier, page, limit } = req.query;
    const query = tenantFilter(req.user);
    if (search) {
      const safe = escapeRegex(search);
      query.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { phone: { $regex: safe, $options: 'i' } },
      ];
    }
    if (tier) query.tier = tier;

    const total = await Customer.countDocuments(query);
    const customers = await Customer.find(query)
      .sort({ totalSpend: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-purchaseHistory');

    res.json({ customers, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/customers/:id
router.get('/:id', protect, requireModule('customers'), requirePermission('customers'), async (req, res) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/customers
router.post('/', protect, requireModule('customers'), requirePermission('customers'), validateBody(customerCreateSchema), guardDirectCredit, async (req, res) => {
  try {
    const exists = await Customer.findOne(tenantFilter(req.user, { phone: req.body.phone }));
    if (exists) return res.status(400).json({ message: 'Customer with this phone already exists' });
    const isManager = MANAGER_ROLES.has(req.user.role);
    const fields = pickCustomerFields(
      req.body,
      isManager ? [...BASE_CUSTOMER_FIELDS, ...ADMIN_CREDIT_FIELDS] : BASE_CUSTOMER_FIELDS
    );
    const customer = await Customer.create({
      ...fields,
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
    });
    res.status(201).json(customer);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// PUT /api/customers/:id
router.put('/:id', protect, requireModule('customers'), requirePermission('customers'), validateBody(customerUpdateSchema), guardDirectCredit, async (req, res) => {
  try {
    const isManager = MANAGER_ROLES.has(req.user.role);
    const fields = pickCustomerFields(
      req.body,
      isManager ? [...BASE_CUSTOMER_FIELDS, ...ADMIN_CREDIT_FIELDS] : BASE_CUSTOMER_FIELDS
    );
    const customer = await Customer.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: fields },
      { new: true, runValidators: true },
    );
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// POST /api/customers/:id/credit — add or deduct credit
router.post('/:id/credit', protect, requireModule('customers'), requirePermission('customers'), checkCreditAmount, validateBody(creditSchema), async (req, res) => {
  try {
    const { amount, note } = req.body;
    const delta = round2(amount);
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    customer.creditBalance = round2((customer.creditBalance || 0) + delta);
    if (note) customer.notes = (customer.notes ? customer.notes + '\n' : '') + `[Credit ${delta > 0 ? '+' : ''}${delta}] ${note}`;
    await customer.save();
    res.json(customer);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/customers/:id/statement — purchase history
router.get('/:id/statement', protect, requireModule('customers'), requirePermission('customers'), async (req, res) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) })
      .populate('purchaseHistory.saleId', 'receiptNumber status');
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// DELETE /api/customers/:id
router.delete('/:id', protect, requireModule('customers'), requirePermission('customers'), async (req, res) => {
  try {
    const deleted = await Customer.findOneAndDelete({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!deleted) return res.status(404).json({ message: 'Customer not found' });
    res.json({ message: 'Customer removed' });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
