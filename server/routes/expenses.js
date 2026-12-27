const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const Expense = require('../models/Expense');
const { protect, adminOnly } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { tenantFilter, businessIdOf } = require('../utils/tenant');

// GET /api/expenses — list all expenses sorted by date descending
router.get('/', protect, async (req, res) => {
  try {
    const expenses = await Expense.find(tenantFilter(req.user))
      .populate('createdBy', 'name')
      .sort({ date: -1 });
    res.json(expenses);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/expenses — create a new expense (admin/manager only)
router.post(
  '/',
  protect,
  adminOnly,
  [
    body('category')
      .notEmpty().withMessage('Category is required')
      .isString().withMessage('Category must be a string')
      .isLength({ max: 100 }).withMessage('Category must be at most 100 characters'),
    body('description')
      .optional()
      .isString().withMessage('Description must be a string')
      .isLength({ max: 500 }).withMessage('Description must be at most 500 characters'),
    body('amount')
      .notEmpty().withMessage('Amount is required')
      .isFloat({ min: 0.01, max: 999999999.99 }).withMessage('Amount must be a number between 0.01 and 999999999.99'),
    body('date')
      .notEmpty().withMessage('Date is required')
      .isISO8601().withMessage('Date must be a valid ISO 8601 date'),
  ],
  validate,
  async (req, res) => {
    try {
      const { category, description, amount, date } = req.body;

      const expense = new Expense({
        category,
        description,
        amount,
        date,
        branch: req.user.branch,
        businessId: businessIdOf(req.user),
        createdBy: req.user._id,
      });

      await expense.save();
      await expense.populate('createdBy', 'name');

      res.status(201).json(expense);
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/expenses/:id — delete an expense by ID (admin/manager only)
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const expense = await Expense.findOneAndDelete({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!expense) {
      return res.status(404).json({ message: 'Expense not found' });
    }
    res.json({ message: 'Expense deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
