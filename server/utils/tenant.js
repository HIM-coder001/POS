const DEFAULT_TENANT_KEY = null;

const businessIdOf = (user) => (user && user.businessId ? user.businessId : DEFAULT_TENANT_KEY);

// `businessId: null` also matches legacy documents where the field is missing.
const businessFilter = (user, extra = {}) => ({
  businessId: businessIdOf(user),
  ...extra,
});

const tenantFilter = (user, extra = {}) => {
  const filter = { ...businessFilter(user), ...extra };
  if (user && user.branch) filter.branch = user.branch;
  return filter;
};

module.exports = { businessIdOf, businessFilter, tenantFilter };
