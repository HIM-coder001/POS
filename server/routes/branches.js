const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Branch = require('../models/Branch');
const BusinessSetting = require('../models/BusinessSetting');
const User = require('../models/User');
const Device = require('../models/Device');
const { protect } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permissions');
const { validateBody, validateParams } = require('../middleware/zodValidate');
const { objectId, boolish } = require('../validators/common');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { getPlanLimit } = require('../config/subscriptions');
const { resolvePermissions } = require('../config/roles');
const {
  DEFAULT_BRANCH,
  normalizeBranchName,
  branchNameKey,
  ensureBranchRecord,
  sharedBranchSettings,
} = require('../utils/branches');
const logger = require('../utils/logger');

const idParamsSchema = z.object({ id: objectId });

const createBranchSchema = z.object({
  name: z.string().trim().min(1, 'Branch name is required').max(120),
  location: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
}).strip();

const updateBranchSchema = z.object({
  name: z.string().trim().min(1, 'Branch name cannot be empty').max(120).optional(),
  location: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  isActive: boolish.optional(),
}).strip();

const isAdmin = (req) => req.user?.role === 'admin';
const currentBranchKey = (req) => branchNameKey(req.user?.branch || '');

function mapBranch(branch, extra = {}) {
  const plain = typeof branch?.toObject === 'function' ? branch.toObject() : (branch || {});
  return {
    _id: plain._id,
    name: plain.name,
    location: plain.location || '',
    phone: plain.phone || '',
    isMain: plain.isMain === true,
    isActive: plain.isActive !== false,
    deactivatedAt: plain.deactivatedAt || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
    ...extra,
  };
}

async function countActiveBranches(businessId) {
  return Branch.countDocuments({ businessId: businessId ?? null, isActive: true });
}

function resolveBranchLimit(settings) {
  const planKey = settings?.subscriptionPlan;
  if (!planKey) return { plan: null, limit: null };
  const limit = getPlanLimit(planKey, 'branches');
  return { plan: planKey, limit: limit === Infinity ? null : limit };
}

// GET /api/branches — branch registry with per-branch user/device counts
router.get(
  '/',
  protect,
  requireAnyPermission('branches', 'settings', 'users', 'devices'),
  async (req, res) => {
    try {
      const businessId = businessIdOf(req.user);
      if (req.user.branch) {
        await ensureBranchRecord({
          businessId,
          name: req.user.branch,
          createdBy: req.user._id,
          createdByName: req.user.name,
        });
      }

      const scope = isAdmin(req) || !req.user.branch
        ? { businessId: businessId ?? null }
        : { businessId: businessId ?? null, nameKey: currentBranchKey(req) };

      const branches = await Branch.find(scope).sort({ isMain: -1, name: 1 }).lean();
      const [settings, userCounts, deviceCounts] = await Promise.all([
        BusinessSetting.findOne(tenantFilter(req.user)),
        User.aggregate([
          { $match: { businessId: businessId ?? null, isActive: true } },
          { $group: { _id: '$branch', count: { $sum: 1 } } },
        ]),
        Device.aggregate([
          { $match: { businessId: businessId ?? null, isActive: true } },
          { $group: { _id: '$branch', count: { $sum: 1 } } },
        ]),
      ]);

      const userCountMap = new Map((userCounts || []).map((row) => [row._id, row.count]));
      const deviceCountMap = new Map((deviceCounts || []).map((row) => [row._id, row.count]));
      const { plan, limit } = resolveBranchLimit(settings);
      const used = await countActiveBranches(businessId);

      res.json({
        branches: (branches || []).map((branch) => mapBranch(branch, {
          userCount: userCountMap.get(branch.name) || 0,
          deviceCount: deviceCountMap.get(branch.name) || 0,
          isCurrent: branchNameKey(branch.name) === currentBranchKey(req),
        })),
        currentBranch: req.user.branch || '',
        plan,
        limit,
        used,
      });
    } catch (err) {
      logger.error('List branches failed', { error: err.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/branches — create a branch and clone shared business settings
router.post('/', protect, requirePermission('branches'), validateBody(createBranchSchema), async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: 'Only admins can create branches' });
    }
    const businessId = businessIdOf(req.user);
    const name = normalizeBranchName(req.body.name);
    const nameKey = branchNameKey(name);
    if (!name) return res.status(400).json({ message: 'Branch name is required' });

    if (req.user.branch) {
      await ensureBranchRecord({
        businessId,
        name: req.user.branch,
        createdBy: req.user._id,
        createdByName: req.user.name,
      });
    }

    const source = await BusinessSetting.findOne(tenantFilter(req.user));
    const { plan, limit } = resolveBranchLimit(source);
    if (limit !== null) {
      const used = await countActiveBranches(businessId);
      if (used >= limit) {
        return res.status(403).json({
          message: `Your ${plan} plan allows up to ${limit} active branch${limit === 1 ? '' : 'es'}. Upgrade to add more branches.`,
        });
      }
    }

    const existing = await Branch.findOne({ businessId: businessId ?? null, nameKey });
    if (existing) {
      return res.status(409).json({ message: 'A branch with that name already exists' });
    }

    const branch = await Branch.create({
      businessId: businessId ?? null,
      name,
      nameKey,
      location: req.body.location || '',
      phone: req.body.phone || '',
      isMain: false,
      isActive: true,
      createdBy: req.user._id,
      createdByName: req.user.name || '',
    });

    try {
      await BusinessSetting.create(
        sharedBranchSettings(source, { businessId, branch: name, location: req.body.location || '' })
      );
    } catch (err) {
      await Branch.deleteOne({ _id: branch._id }).catch(() => {});
      throw err;
    }

    res.status(201).json(mapBranch(branch, {
      userCount: 0,
      deviceCount: 0,
      isCurrent: false,
    }));
  } catch (err) {
    logger.error('Create branch failed', { error: err.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/branches/:id — update branch metadata or active state
router.put(
  '/:id',
  protect,
  requirePermission('branches'),
  validateParams(idParamsSchema),
  validateBody(updateBranchSchema),
  async (req, res) => {
    try {
      const businessId = businessIdOf(req.user);
      const branch = await Branch.findOne({ _id: req.params.id, businessId: businessId ?? null });
      if (!branch) return res.status(404).json({ message: 'Branch not found' });

      if (!isAdmin(req) && branch.nameKey !== currentBranchKey(req)) {
        return res.status(403).json({ message: 'Managers can only manage their own branch' });
      }

      if (req.body.name !== undefined) {
        const requested = normalizeBranchName(req.body.name);
        if (requested !== branch.name) {
          return res.status(400).json({ message: 'Branch names cannot be changed after creation' });
        }
      }

      const deactivating = req.body.isActive === false && branch.isActive !== false;
      if (deactivating) {
        if (branch.isMain) {
          return res.status(400).json({ message: 'The main branch cannot be disabled' });
        }
        if (branch.nameKey === currentBranchKey(req)) {
          return res.status(400).json({ message: 'Switch to another branch before disabling this branch' });
        }
        const activeUsers = await User.countDocuments({
          businessId: businessId ?? null,
          branch: branch.name,
          isActive: true,
        });
        if (activeUsers > 0) {
          return res.status(400).json({
            message: 'Reassign or deactivate this branch’s users before disabling it',
          });
        }
      }

      if (req.body.location !== undefined) branch.location = req.body.location;
      if (req.body.phone !== undefined) branch.phone = req.body.phone;
      if (req.body.isActive !== undefined) {
        branch.isActive = Boolean(req.body.isActive);
        branch.deactivatedAt = branch.isActive ? null : new Date();
      }

      await branch.save();

      if (deactivating) {
        const now = new Date();
        await Device.updateMany(
          { businessId: businessId ?? null, branch: branch.name, isActive: true },
          {
            $set: {
              isActive: false,
              revokedAt: now,
              revokedBy: req.user._id,
              revokedByName: req.user.name || '',
            },
          }
        );
      }

      if (req.body.location !== undefined) {
        await BusinessSetting.updateOne(
          { businessId: businessId ?? null, branch: branch.name },
          { $set: { branchLocation: req.body.location } }
        );
      }

      res.json(mapBranch(branch));
    } catch (err) {
      logger.error('Update branch failed', { error: err.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/branches/:id/switch — move the authenticated admin to another branch
router.post(
  '/:id/switch',
  protect,
  requirePermission('branches'),
  validateParams(idParamsSchema),
  async (req, res) => {
    try {
      const businessId = businessIdOf(req.user);
      const branch = await Branch.findOne({ _id: req.params.id, businessId: businessId ?? null });
      if (!branch) return res.status(404).json({ message: 'Branch not found' });

      if (!isAdmin(req) && branch.nameKey !== currentBranchKey(req)) {
        return res.status(403).json({ message: 'Only admins can switch branches' });
      }
      if (branch.isActive === false) {
        return res.status(400).json({ message: 'Cannot switch to a disabled branch' });
      }

      await User.findByIdAndUpdate(req.user._id, { $set: { branch: branch.name } });

      res.json({
        _id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        branch: branch.name,
        avatar: req.user.avatar,
        setupComplete: req.user.setupComplete,
        permissions: resolvePermissions(req.user.role, req.user.permissions),
      });
    } catch (err) {
      logger.error('Switch branch failed', { error: err.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

module.exports = router;
module.exports.DEFAULT_BRANCH = DEFAULT_BRANCH;
