const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { protect, adminOnly } = require('../middleware/auth');
const BusinessSetting = require('../models/BusinessSetting');
const { getPlanLimit } = require('../config/subscriptions');
const { businessFilter, businessIdOf } = require('../utils/tenant');

async function ensureUserSeatAvailable(branch, businessId) {
  const settings = await BusinessSetting.findOne({ businessId: businessId ?? null, branch })
    .select('subscriptionPlan subscriptionStatus');
  const planKey = settings?.subscriptionPlan;
  const activeStatus = settings?.subscriptionStatus;
  if (!planKey || activeStatus !== 'active') return;

  const limit = getPlanLimit(planKey, 'users');
  if (limit === Infinity || limit === null) return;

  const activeUsers = await User.countDocuments({ businessId: businessId ?? null, branch, isActive: true });
  if (activeUsers >= limit) {
    const err = new Error(`Your ${planKey} plan allows up to ${limit} active user accounts. Upgrade to add more users.`);
    err.statusCode = 403;
    throw err;
  }
}

// GET /api/users
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const users = await User.find(businessFilter(req.user)).select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// POST /api/users — create user
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const { name, email, password, role, branch } = req.body;
    if (!name || !email || !password) return res.status(400).json({ message: 'Name, email and password are required' });
    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Email already in use' });
    const userBranch = branch || req.user.branch;
    const businessId = businessIdOf(req.user);
    await ensureUserSeatAvailable(userBranch, businessId);
    const user = await User.create({
      name,
      email,
      password,
      role: role || 'cashier',
      branch: userBranch,
      businessId,
    });
    res.status(201).json({ _id: user._id, name: user.name, email: user.email, role: user.role, branch: user.branch, isActive: user.isActive, createdAt: user.createdAt });
  } catch (err) { res.status(err.statusCode || 400).json({ message: err.message }); }
});

// PUT /api/users/:id
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const { name, email, role, branch, isActive, password } = req.body;
    const user = await User.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (name) user.name = name;
    if (email) user.email = email;
    if (role) user.role = role;
    if (branch) user.branch = branch;
    if (isActive !== undefined) {
      if (isActive && !user.isActive) {
        await ensureUserSeatAvailable(user.branch, businessIdOf(req.user));
      }
      user.isActive = isActive;
    }
    if (password) user.password = password;
    const updated = await user.save();
    res.json({ _id: updated._id, name: updated.name, email: updated.email, role: updated.role, branch: updated.branch, isActive: updated.isActive });
  } catch (err) { res.status(err.statusCode || 400).json({ message: err.message }); }
});

// DELETE /api/users/:id — soft deactivate
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    if (String(req.user._id) === String(req.params.id)) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    const user = await User.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!user) return res.status(404).json({ message: 'User not found' });
    user.isActive = false;
    await user.save();
    res.json({ message: 'User deactivated' });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

module.exports = router;
