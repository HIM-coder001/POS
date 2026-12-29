const CORE_MODULES = [
  { key: 'pos', label: 'Point of Sale', description: 'Checkout, cart and payments.' },
  { key: 'transactions', label: 'Transactions', description: 'Sales history, refunds and receipts.' },
  { key: 'products', label: 'Products', description: 'Product catalogue and pricing.' },
  { key: 'inventory', label: 'Inventory', description: 'Stock levels and adjustments.' },
  { key: 'customers', label: 'Customers', description: 'Customer records and balances.' },
  { key: 'purchases', label: 'Purchases', description: 'Purchase orders and receiving.' },
  { key: 'suppliers', label: 'Suppliers', description: 'Supplier directory.' },
  { key: 'finance', label: 'Finance', description: 'Payments, expenses and profit.' },
  { key: 'reports', label: 'Reports', description: 'Sales and operational reporting.' },
  { key: 'payments', label: 'Payments', description: 'Payment accounts and reconciliation.' },
  { key: 'expenses', label: 'Expenses', description: 'Operating expense tracking.' },
];

const INDUSTRY_MODULES = [
  { key: 'restaurant', label: 'Restaurant & Kitchen', description: 'Menu items, tables, orders and kitchen display.', industries: ['restaurant'] },
  { key: 'pharmacy', label: 'Pharmacy & Dispensing', description: 'Batches, expiry tracking, FEFO and prescriptions.', industries: ['pharmacy'] },
  { key: 'variants', label: 'Variants & Sizes', description: 'Size, colour and style variants per product.', industries: ['fashion'] },
  { key: 'serials', label: 'Serial / IMEI Tracking', description: 'Serial numbers, warranties and device history.', industries: ['electronics'] },
  { key: 'bulk_units', label: 'Bulk & Fractional Units', description: 'Bulk units, conversions and fractional quantities.', industries: ['hardware'] },
  { key: 'wholesale', label: 'Wholesale Pricing', description: 'Price tiers, trade credit and bulk customers.', industries: ['wholesale'] },
  { key: 'services', label: 'Services & Appointments', description: 'Services, staff schedules and appointments.', industries: ['salon'] },
  { key: 'age_verification', label: 'Age Verification', description: 'Confirm customer age before restricted sales.', industries: ['liquor'] },
];

const MODULES = [...CORE_MODULES, ...INDUSTRY_MODULES].map(({ key, label, description }) => ({ key, label, description }));
const CORE_MODULE_KEYS = CORE_MODULES.map((m) => m.key);
const INDUSTRY_MODULE_KEYS = INDUSTRY_MODULES.map((m) => m.key);
const MODULE_KEYS = [...CORE_MODULE_KEYS, ...INDUSTRY_MODULE_KEYS];

const INDUSTRIES = {
  supermarket: {
    key: 'supermarket',
    label: 'Supermarket & Grocery',
    description: 'Fast barcode checkout, weighed goods and high-volume retail.',
    checkoutMode: 'barcode',
    industryModules: [],
  },
  restaurant: {
    key: 'restaurant',
    label: 'Restaurant & Cafe',
    description: 'Menu items, tables, orders and kitchen display.',
    checkoutMode: 'table',
    industryModules: ['restaurant'],
  },
  pharmacy: {
    key: 'pharmacy',
    label: 'Pharmacy & Chemist',
    description: 'Batches, expiry dates, FEFO and prescription dispensing.',
    checkoutMode: 'prescription',
    industryModules: ['pharmacy'],
  },
  fashion: {
    key: 'fashion',
    label: 'Clothing & Fashion',
    description: 'Size, colour and style variants for apparel.',
    checkoutMode: 'variant',
    industryModules: ['variants'],
  },
  electronics: {
    key: 'electronics',
    label: 'Electronics & Appliances',
    description: 'Serial numbers, IMEI capture and warranty tracking.',
    checkoutMode: 'serial',
    industryModules: ['serials'],
  },
  hardware: {
    key: 'hardware',
    label: 'Hardware & Building',
    description: 'Bulk units, conversions and fractional quantities.',
    checkoutMode: 'quantity',
    industryModules: ['bulk_units'],
  },
  general_retail: {
    key: 'general_retail',
    label: 'General Retail',
    description: 'A clean, flexible setup for everyday retail shops.',
    checkoutMode: 'standard',
    industryModules: [],
  },
  wholesale: {
    key: 'wholesale',
    label: 'Wholesale & Distribution',
    description: 'Price tiers, trade credit and bulk customers.',
    checkoutMode: 'tiered',
    industryModules: ['wholesale'],
  },
  salon: {
    key: 'salon',
    label: 'Salon & Barbershop',
    description: 'Services, staff schedules and appointments.',
    checkoutMode: 'service',
    industryModules: ['services'],
  },
  liquor: {
    key: 'liquor',
    label: 'Liquor & Beverages',
    description: 'Age-verified sales for restricted beverages.',
    checkoutMode: 'age_verified',
    industryModules: ['age_verification'],
  },
};

const INDUSTRY_KEYS = Object.keys(INDUSTRIES);
const INDUSTRY_LIST = INDUSTRY_KEYS.map((key) => {
  const industry = INDUSTRIES[key];
  return {
    ...industry,
    defaultModules: [...CORE_MODULE_KEYS, ...industry.industryModules],
    optionalModules: INDUSTRY_MODULE_KEYS.filter((moduleKey) => !industry.industryModules.includes(moduleKey)),
  };
});

const LEGACY_INDUSTRY_MAP = {
  bookshop: 'general_retail',
  other: 'general_retail',
};

function normalizeIndustryKey(value) {
  if (value === null || value === undefined) return null;
  const key = String(value).trim().toLowerCase();
  if (!key) return null;
  if (LEGACY_INDUSTRY_MAP[key]) return LEGACY_INDUSTRY_MAP[key];
  return INDUSTRIES[key] ? key : null;
}

function defaultModulesFor(businessType) {
  const key = normalizeIndustryKey(businessType);
  if (!key) return [...CORE_MODULE_KEYS];
  return [...CORE_MODULE_KEYS, ...INDUSTRIES[key].industryModules];
}

function isValidModuleKey(key) {
  return MODULE_KEYS.includes(key);
}

function normalizeEnabledModules(businessType, enabledModules) {
  const provided = Array.isArray(enabledModules)
    ? enabledModules.filter(isValidModuleKey)
    : [];
  if (provided.length === 0) return defaultModulesFor(businessType);
  const enabled = new Set([
    ...CORE_MODULE_KEYS,
    ...provided.filter((key) => INDUSTRY_MODULE_KEYS.includes(key)),
  ]);
  return MODULE_KEYS.filter((key) => enabled.has(key));
}

function getIndustryConfig(businessType) {
  const key = normalizeIndustryKey(businessType);
  if (!key) {
    return {
      key: null,
      label: 'General',
      checkoutMode: 'standard',
      industryModules: [],
      defaultModules: [...CORE_MODULE_KEYS],
    };
  }
  return INDUSTRIES[key];
}

function isModuleEnabled(businessType, enabledModules, moduleKey) {
  return normalizeEnabledModules(businessType, enabledModules).includes(moduleKey);
}

module.exports = {
  CORE_MODULE_KEYS,
  INDUSTRY_MODULE_KEYS,
  MODULE_KEYS,
  MODULES,
  INDUSTRIES,
  INDUSTRY_KEYS,
  INDUSTRY_LIST,
  LEGACY_INDUSTRY_MAP,
  normalizeIndustryKey,
  defaultModulesFor,
  normalizeEnabledModules,
  getIndustryConfig,
  isValidModuleKey,
  isModuleEnabled,
};
