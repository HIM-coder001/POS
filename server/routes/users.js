const express = require('express');
const router = express.Router();
const { z } = require('zod');
const User = require('../models/User');
const { protect, adminOnly } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { validateBody } = require('../middleware/zodValidate');
const { emptyToUndefined, boolish } = require('../validators/common');
const BusinessSetting = require('../models/BusinessSetting');
const { getPlanLimit } = require('../config/subscriptions');
const { ROLE_KEYS, resolvePermissions } = require('../config/roles');
const { businessFilter, tenantFilter, businessIdOf } = require('../utils/tenant');

const SAFE_USER_EXCLUSIONS = '-password -otpHash -passwordResetToken -passwordResetExpires -trustedDevices';
const roleSchema = z.enum(ROLE_KEYS);
const branchSchema = z.preprocess(emptyToUndefined, z.string().trim().min(1).max(120).optional());

const userCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Valid email is required').transform(value => value.toLowerCase()),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: roleSchema.optional(),
  branch: branchSchema,
}).strip();

const userUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Name cannot be empty').max(120).optional(),
  email: z.string().trim().email('Valid email is required').transform(value => value.toLowerCase()).optional(),
  password: z.preprocess(emptyToUndefined, z.string().min(6, 'Password must be at least 6 characters').optional()),
  role: roleSchema.optional(),
  branch: branchSchema,
  isActive: boolish.optional(),
}).strip();

const isManager = (req) => req.user && req.user.role === 'manager';
const outsideManagerBranch = (req, branch) =>
  isManager(req) && Boolean(req.user.branch) && Boolean(branch) && branch !== req.user.branch;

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

// GET /api/users — admins see business users; branch managers see their branch
router.get('/', protect, adminOnly, requirePermission('users'), async (req, res) => {
  try {
    const scope = isManager(req) && req.user.branch
      ? tenantFilter(req.user)
      : businessFilter(req.user);
    const users = await User.find(scope).select(SAFE_USER_EXCLUSIONS).sort({ createdAt: -1 });
    res.json(users);
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// POST /api/users — create user
router.post('/', protect, adminOnly, requirePermission('users'), validateBody(userCreateSchema), async (req, res) => {
  try {
    const { name, email, password, role, branch } = req.body;
    if (isManager(req)) {
      if (role === 'admin') {
        return res.status(403).json({ message: 'Managers cannot create admin accounts' });
      }
      if (outsideManagerBranch(req, branch)) {
        return res.status(403).json({ message: 'Managers can only assign users to their own branch' });
      }
    }
    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Email already in use' });
    const userBranch = branch || req.user.branch;
    const businessId = businessIdOf(req.user);
    await ensureUserSeatAvailable(userBranch, businessId);
    const assignedRole = role || 'cashier';
    const user = await User.create({
      name,
      email,
      password,
      role: assignedRole,
      permissions: resolvePermissions(assignedRole),
      branch: userBranch,
      businessId,
    });
    res.status(201).json({ _id: user._id, name: user.name, email: user.email, role: user.role, branch: user.branch, isActive: user.isActive, createdAt: user.createdAt });
  } catch (err) { res.status(err.statusCode || 400).json({ message: err.message }); }
});

// PUT /api/users/:id
router.put('/:id', protect, adminOnly, requirePermission('users'), validateBody(userUpdateSchema), async (req, res) => {
  try {
    const { name, email, role, branch, isActive, password } = req.body;
    const user = await User.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (isManager(req)) {
      if (user.role === 'admin') {
        return res.status(403).json({ message: 'Managers cannot modify admin accounts' });
      }
      if (role === 'admin') {
        return res.status(403).json({ message: 'Managers cannot promote users to admin' });
      }
      if (outsideManagerBranch(req, user.branch) || outsideManagerBranch(req, branch)) {
        return res.status(403).json({ message: 'Managers can only manage users in their own branch' });
      }
    }
    if (name) user.name = name;
    if (email) user.email = email;
    if (role) {
      user.role = role;
      user.permissions = resolvePermissions(role);
    }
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
router.delete('/:id', protect, adminOnly, requirePermission('users'), async (req, res) => {
  try {
    if (String(req.user._id) === String(req.params.id)) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    const user = await User.findOne(businessFilter(req.user, { _id: req.params.id }));
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (isManager(req) && (user.role === 'admin' || outsideManagerBranch(req, user.branch))) {
      return res.status(403).json({ message: 'Managers can only deactivate non-admin users in their own branch' });
    }
    user.isActive = false;
    await user.save();
    res.json({ message: 'User deactivated' });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

module.exports = router;
