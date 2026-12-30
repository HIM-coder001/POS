const express = require('express');
const router = express.Router();
const { z } = require('zod');
const Branch = require('../models/Branch');
const Device = require('../models/Device');
const { protect } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { objectId, boolish, searchParam, emptyToUndefined } = require('../validators/common');
const { businessIdOf } = require('../utils/tenant');
const { escapeRegex } = require('../utils/pagination');
const {
  normalizeBranchName,
  branchNameKey,
  generateDeviceCode,
  ensureBranchRecord,
} = require('../utils/branches');
const logger = require('../utils/logger');

const DEVICE_TYPES = ['pos_terminal', 'tablet', 'mobile', 'printer', 'other'];
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

const idParamsSchema = z.object({ id: objectId });
const deviceTypeSchema = z.enum(DEVICE_TYPES);
const branchField = z.preprocess(emptyToUndefined, z.string().trim().min(1).max(120).optional());

const deviceQuerySchema = z.object({
  search: searchParam,
  branch: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['all', 'active', 'disabled']).optional()),
}).strip();

const createDeviceSchema = z.object({
  name: z.string().trim().min(1, 'Device name is required').max(80),
  branch: branchField,
  type: deviceTypeSchema.optional(),
  serialNumber: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
}).strip();

const updateDeviceSchema = z.object({
  name: z.string().trim().min(1, 'Device name cannot be empty').max(80).optional(),
  branch: branchField,
  type: deviceTypeSchema.optional(),
  serialNumber: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
  isActive: boolish.optional(),
}).strip();

const heartbeatSchema = z.object({
  deviceId: objectId,
  code: z.string().trim().min(4, 'Device code is required').max(32).transform((value) => value.toUpperCase()),
}).strip();

const isAdmin = (req) => req.user?.role === 'admin';
const currentBranchKey = (req) => branchNameKey(req.user?.branch || '');

function deviceScope(req) {
  const businessId = businessIdOf(req.user);
  if (isAdmin(req)) return { businessId: businessId ?? null };
  return { businessId: businessId ?? null, branch: req.user.branch || '' };
}

function mapDevice(device) {
  const plain = typeof device?.toObject === 'function' ? device.toObject() : (device || {});
  return {
    _id: plain._id,
    name: plain.name,
    code: plain.code,
    branch: plain.branch,
    type: plain.type || 'pos_terminal',
    serialNumber: plain.serialNumber || '',
    notes: plain.notes || '',
    isActive: plain.isActive !== false,
    lastSeenAt: plain.lastSeenAt || null,
    lastSeenByName: plain.lastSeenByName || '',
    registeredByName: plain.registeredByName || '',
    revokedAt: plain.revokedAt || null,
    revokedByName: plain.revokedByName || '',
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function isOnline(device, now = Date.now()) {
  if (device.isActive === false || !device.lastSeenAt) return false;
  return now - new Date(device.lastSeenAt).getTime() <= ONLINE_WINDOW_MS;
}

async function resolveActiveBranch(req, requestedBranch) {
  const businessId = businessIdOf(req.user);
  const desired = normalizeBranchName(requestedBranch);
  if (!desired) return { error: 'Branch is required' };

  const branch = await Branch.findOne({ businessId: businessId ?? null, nameKey: branchNameKey(desired) });
  if (branch) {
    if (branch.isActive === false) return { error: 'Cannot use a disabled branch' };
    return { branch };
  }

  const isCurrent = branchNameKey(desired) === currentBranchKey(req);
  if (!isCurrent) return { error: 'Branch not found' };

  const created = await ensureBranchRecord({
    businessId,
    name: desired,
    createdBy: req.user._id,
    createdByName: req.user.name,
  });
  if (!created || created.isActive === false) return { error: 'Cannot use a disabled branch' };
  return { branch: created };
}

// GET /api/devices — registered devices with live/revoked state
router.get(
  '/',
  protect,
  requirePermission('devices'),
  validateQuery(deviceQuerySchema),
  async (req, res) => {
    try {
      const filter = { ...deviceScope(req) };
      if (req.query.branch && isAdmin(req)) {
        filter.branch = req.query.branch;
      }
      if (req.query.status === 'active') filter.isActive = true;
      if (req.query.status === 'disabled') filter.isActive = false;
      if (req.query.search) {
        const regex = { $regex: escapeRegex(req.query.search), $options: 'i' };
        filter.$or = [
          { name: regex },
          { code: regex },
          { branch: regex },
          { serialNumber: regex },
        ];
      }

      const devices = await Device.find(filter).sort({ createdAt: -1, _id: -1 }).lean();
      const now = Date.now();
      const mapped = (devices || []).map(mapDevice);
      const stats = {
        total: mapped.length,
        active: mapped.filter((d) => d.isActive).length,
        disabled: mapped.filter((d) => !d.isActive).length,
        online: mapped.filter((d) => isOnline(d, now)).length,
      };

      res.json({ devices: mapped, total: mapped.length, stats, onlineWindowSeconds: ONLINE_WINDOW_MS / 1000 });
    } catch (err) {
      logger.error('List devices failed', { error: err.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

// POST /api/devices/heartbeat — paired terminal check-in (active device required)
router.post('/heartbeat', protect, validateBody(heartbeatSchema), async (req, res) => {
  try {
    const businessId = businessIdOf(req.user);
    const device = await Device.findOne({
      _id: req.body.deviceId,
      code: req.body.code,
      businessId: businessId ?? null,
    });
    if (!device) {
      return res.status(404).json({ message: 'Device not found', code: 'DEVICE_NOT_FOUND' });
    }
    if (device.isActive === false) {
      return res.status(403).json({
        message: 'This device has been disabled by an administrator',
        code: 'DEVICE_DISABLED',
      });
    }

    device.lastSeenAt = new Date();
    device.lastSeenBy = req.user._id;
    device.lastSeenByName = req.user.name || '';
    await device.save();

    res.json({ ok: true, online: true, device: mapDevice(device) });
  } catch (err) {
    logger.error('Device heartbeat failed', { error: err.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// POST /api/devices — register a device and receive its pairing code
router.post('/', protect, requirePermission('devices'), validateBody(createDeviceSchema), async (req, res) => {
  try {
    const requestedBranch = isAdmin(req) && req.body.branch ? req.body.branch : req.user.branch;
    const resolved = await resolveActiveBranch(req, requestedBranch);
    if (resolved.error) return res.status(400).json({ message: resolved.error });

    const branchName = resolved.branch.name;
    const type = req.body.type || 'pos_terminal';
    const base = {
      businessId: businessIdOf(req.user) ?? null,
      branch: branchName,
      name: req.body.name,
      type,
      serialNumber: req.body.serialNumber || '',
      notes: req.body.notes || '',
      isActive: true,
      registeredBy: req.user._id,
      registeredByName: req.user.name || '',
    };

    let device = null;
    let lastError = null;
    for (let attempt = 0; attempt < 5 && !device; attempt += 1) {
      try {
        device = await Device.create({ ...base, code: generateDeviceCode() });
      } catch (err) {
        if (err && err.code === 11000) {
          lastError = err;
          continue;
        }
        throw err;
      }
    }
    if (!device) {
      logger.error('Device code generation exhausted', { error: lastError?.message });
      return res.status(500).json({ message: 'Unable to generate a unique device code' });
    }

    res.status(201).json(mapDevice(device));
  } catch (err) {
    logger.error('Register device failed', { error: err.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// PUT /api/devices/:id — update metadata, move branch, disable or restore
router.put(
  '/:id',
  protect,
  requirePermission('devices'),
  validateParams(idParamsSchema),
  validateBody(updateDeviceSchema),
  async (req, res) => {
    try {
      const device = await Device.findOne({ _id: req.params.id, ...deviceScope(req) });
      if (!device) return res.status(404).json({ message: 'Device not found' });

      if (req.body.branch !== undefined) {
        const requested = normalizeBranchName(req.body.branch);
        if (branchNameKey(requested) !== branchNameKey(device.branch)) {
          if (!isAdmin(req)) {
            return res.status(403).json({ message: 'Only admins can move devices between branches' });
          }
          const resolved = await resolveActiveBranch(req, requested);
          if (resolved.error) return res.status(400).json({ message: resolved.error });
          device.branch = resolved.branch.name;
        }
      }
      if (req.body.name !== undefined) device.name = req.body.name;
      if (req.body.type !== undefined) device.type = req.body.type;
      if (req.body.serialNumber !== undefined) device.serialNumber = req.body.serialNumber;
      if (req.body.notes !== undefined) device.notes = req.body.notes;
      if (req.body.isActive !== undefined) {
        const nextActive = Boolean(req.body.isActive);
        if (!nextActive && device.isActive !== false) {
          device.isActive = false;
          device.revokedAt = new Date();
          device.revokedBy = req.user._id;
          device.revokedByName = req.user.name || '';
        } else if (nextActive && device.isActive === false) {
          device.isActive = true;
          device.revokedAt = null;
          device.revokedBy = null;
          device.revokedByName = '';
        }
      }

      await device.save();
      res.json(mapDevice(device));
    } catch (err) {
      logger.error('Update device failed', { error: err.message, path: req.originalUrl });
      res.status(500).json({ message: 'Internal Server Error' });
    }
  }
);

module.exports = router;
