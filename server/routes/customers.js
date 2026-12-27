const express = require('express');
const router = express.Router();
const Customer = require('../models/Customer');
const { protect } = require('../middleware/auth');
const { tenantFilter, businessIdOf } = require('../utils/tenant');

const CUSTOMER_FIELDS = ['name', 'phone', 'email', 'notes', 'creditLimit'];
const pickCustomerFields = (source) => CUSTOMER_FIELDS.reduce((result, field) => {
  if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
  return result;
}, {});

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/customers
router.get('/', protect, async (req, res) => {
  try {
    const { search, tier } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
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
      .limit(Number(limit))
      .select('-purchaseHistory');

    res.json({ customers, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/customers/:id
router.get('/:id', protect, async (req, res) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/customers
router.post('/', protect, async (req, res) => {
  try {
    const exists = await Customer.findOne(tenantFilter(req.user, { phone: req.body.phone }));
    if (exists) return res.status(400).json({ message: 'Customer with this phone already exists' });
    const customer = await Customer.create({
      ...pickCustomerFields(req.body),
      branch: req.user.branch,
      businessId: businessIdOf(req.user),
    });
    res.status(201).json(customer);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// PUT /api/customers/:id
router.put('/:id', protect, async (req, res) => {
  try {
    const customer = await Customer.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req.user) },
      { $set: pickCustomerFields(req.body) },
      { new: true, runValidators: true },
    );
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// POST /api/customers/:id/credit — add or deduct credit
router.post('/:id/credit', protect, async (req, res) => {
  try {
    const { amount, note } = req.body;
    const delta = Number(amount);
    if (amount === undefined || amount === null || !Number.isFinite(delta) || delta === 0) {
      return res.status(400).json({ message: 'A non-zero numeric amount is required' });
    }
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    customer.creditBalance = (customer.creditBalance || 0) + delta;
    if (note) customer.notes = (customer.notes ? customer.notes + '\n' : '') + `[Credit ${delta > 0 ? '+' : ''}${delta}] ${note}`;
    await customer.save();
    res.json(customer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/customers/:id/statement — purchase history
router.get('/:id/statement', protect, async (req, res) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...tenantFilter(req.user) })
      .populate('purchaseHistory.saleId', 'receiptNumber status');
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/customers/:id
router.delete('/:id', protect, async (req, res) => {
  try {
    await Customer.findOneAndDelete({ _id: req.params.id, ...tenantFilter(req.user) });
    res.json({ message: 'Customer removed' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
