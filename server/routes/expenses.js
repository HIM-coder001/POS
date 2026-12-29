const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const { z } = require('zod');
const Expense = require('../models/Expense');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateQuery } = require('../middleware/zodValidate');
const { requiredNumber, dateParam } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2 } = require('../utils/money');
const { dayBoundsEAT } = require('../utils/dates');

const isoDateString = (message) =>
  z.string().trim().min(1, message).max(40)
    .regex(/^\d{4}-\d{2}-\d{2}/, 'Date must be a valid ISO 8601 date')
    .refine((value) => !Number.isNaN(Date.parse(value)), message);

const expenseCreateSchema = z.object({
  category: z.string().trim().min(1, 'Category is required').max(100, 'Category must be at most 100 characters'),
  description: z.string().max(500, 'Description must be at most 500 characters').optional(),
  amount: requiredNumber({
    min: 0.01,
    max: 999999999.99,
    message: 'Amount must be a number between 0.01 and 999999999.99',
  }),
  date: isoDateString('Date is required'),
}).strip();

const expenseUpdateSchema = expenseCreateSchema.partial();

const expenseQuerySchema = z.object({
  from: dateParam,
  to: dateParam,
  dateFrom: dateParam,
  dateTo: dateParam,
  startDate: dateParam,
  endDate: dateParam,
}).strip();

// GET /api/expenses — list all expenses sorted by date descending
router.get('/', protect, requirePermission('expenses'), requireModule('expenses'), validateQuery(expenseQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user);
    const startStr = req.query.from || req.query.dateFrom || req.query.startDate;
    const endStr = req.query.to || req.query.dateTo || req.query.endDate;
    if (startStr || endStr) {
      filter.date = {};
      if (startStr) filter.date.$gte = dayBoundsEAT(startStr.slice(0, 10)).start;
      if (endStr) filter.date.$lte = dayBoundsEAT(endStr.slice(0, 10)).end;
    }
    const expenses = await Expense.find(filter)
      .populate('createdBy', 'name')
      .sort({ date: -1 });
    res.json(expenses);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/expenses — create a new expense (admin/manager only)
router.post(
  '/',
  protect,
  requirePermission('expenses'),
  requireModule('expenses'),
  validateBody(expenseCreateSchema),
  async (req, res) => {
    try {
      const { category, description, amount, date } = req.body;

      const expense = new Expense({
        category,
        description,
        amount: round2(amount),
        date,
        branch: req.user.branch,
        businessId: businessIdOf(req.user),
        createdBy: req.user._id,
      });

      await expense.save();
      await expense.populate('createdBy', 'name');

      res.status(201).json(expense);
    } catch (error) {
      logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// PUT /api/expenses/:id — update an expense (admin/manager only)
router.put('/:id', protect, requirePermission('expenses'), requireModule('expenses'), validateBody(expenseUpdateSchema), async (req, res) => {
  try {
    const updates = {};
    for (const key of ['category', 'description', 'amount', 'date']) {
      if (req.body[key] !== undefined) {
        updates[key] = key === 'amount' ? round2(req.body[key]) : req.body[key];
      }
    }
    const expense = await Expense.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!expense) return res.status(404).json({ message: 'Expense not found' });
    res.json(expense);
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// DELETE /api/expenses/:id — delete an expense by ID (admin/manager only)
router.delete('/:id', protect, requirePermission('expenses'), requireModule('expenses'), async (req, res) => {
  try {
    const expense = await Expense.findOneAndDelete({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!expense) {
      return res.status(404).json({ message: 'Expense not found' });
    }
    res.json({ message: 'Expense deleted' });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
