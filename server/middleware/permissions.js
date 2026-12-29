const { hasPermission } = require('../config/roles');
const { CORE_MODULE_KEYS, MODULE_KEYS, normalizeEnabledModules } = require('../config/industries');
const BusinessSetting = require('../models/BusinessSetting');
const { tenantFilter } = require('../utils/tenant');

const requirePermission = (...required) => (req, res, next) => {
  const missing = required.filter((permission) => !hasPermission(req.user, permission));
  if (missing.length === 0) return next();
  return res.status(403).json({ message: `Access denied: missing permission ${missing.join(', ')}` });
};

const requireAnyPermission = (...allowed) => (req, res, next) => {
  if (allowed.some((permission) => hasPermission(req.user, permission))) return next();
  return res.status(403).json({ message: `Access denied: requires one of ${allowed.join(', ')}` });
};

async function loadBusinessSettings(user) {
  const query = BusinessSetting.findOne(tenantFilter(user));
  if (!query) return null;
  const selected = typeof query.select === 'function'
    ? query.select('businessType enabledModules')
    : query;
  if (selected && typeof selected.lean === 'function') return selected.lean();
  return selected;
}

const requireModule = (moduleKey) => async (req, res, next) => {
  if (!MODULE_KEYS.includes(moduleKey)) {
    return res.status(403).json({ message: `Module ${moduleKey} is not available` });
  }
  if (CORE_MODULE_KEYS.includes(moduleKey)) return next();
  try {
    const settings = await loadBusinessSettings(req.user);
    const enabled = normalizeEnabledModules(settings?.businessType, settings?.enabledModules);
    if (enabled.includes(moduleKey)) return next();
    return res.status(403).json({ message: `Module ${moduleKey} is not enabled for this business` });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  requirePermission,
  requireAnyPermission,
  requireModule,
  loadBusinessSettings,
};
