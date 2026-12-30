export const MODULES = [
  { key: 'pos', label: 'Point of Sale', description: 'Checkout, cart and payments.', kind: 'core' },
  { key: 'transactions', label: 'Transactions', description: 'Sales history, refunds and receipts.', kind: 'core' },
  { key: 'products', label: 'Products', description: 'Product catalogue and pricing.', kind: 'core' },
  { key: 'inventory', label: 'Inventory', description: 'Stock levels and adjustments.', kind: 'core' },
  { key: 'customers', label: 'Customers', description: 'Customer records and balances.', kind: 'core' },
  { key: 'purchases', label: 'Purchases', description: 'Purchase orders and receiving.', kind: 'core' },
  { key: 'suppliers', label: 'Suppliers', description: 'Supplier directory.', kind: 'core' },
  { key: 'finance', label: 'Finance', description: 'Payments, expenses and profit.', kind: 'core' },
  { key: 'reports', label: 'Reports', description: 'Sales and operational reporting.', kind: 'core' },
  { key: 'payments', label: 'Payments', description: 'Payment accounts and reconciliation.', kind: 'core' },
  { key: 'expenses', label: 'Expenses', description: 'Operating expense tracking.', kind: 'core' },
  { key: 'restaurant', label: 'Restaurant & Kitchen', description: 'Menu items, tables, orders and kitchen display.', kind: 'industry' },
  { key: 'pharmacy', label: 'Pharmacy & Dispensing', description: 'Batches, expiry tracking, FEFO and prescriptions.', kind: 'industry' },
  { key: 'variants', label: 'Variants & Sizes', description: 'Size, colour and style variants per product.', kind: 'industry' },
  { key: 'serials', label: 'Serial / IMEI Tracking', description: 'Serial numbers, warranties and device history.', kind: 'industry' },
  { key: 'bulk_units', label: 'Bulk & Fractional Units', description: 'Bulk units, conversions and fractional quantities.', kind: 'industry' },
  { key: 'wholesale', label: 'Wholesale Pricing', description: 'Price tiers, trade credit and bulk customers.', kind: 'industry' },
  { key: 'services', label: 'Services & Appointments', description: 'Services, staff schedules and appointments.', kind: 'industry' },
  { key: 'age_verification', label: 'Age Verification', description: 'Confirm customer age before restricted sales.', kind: 'industry' },
];

export const CORE_MODULE_KEYS = MODULES.filter((m) => m.kind === 'core').map((m) => m.key);
export const INDUSTRY_MODULE_KEYS = MODULES.filter((m) => m.kind === 'industry').map((m) => m.key);
export const MODULE_KEYS = MODULES.map((m) => m.key);

export const INDUSTRIES = [
  { key: 'supermarket', label: 'Supermarket & Grocery', shortLabel: 'Supermarket', description: 'Fast barcode checkout, weighed goods and high-volume retail.', checkoutMode: 'barcode', industryModules: [], icon: 'store' },
  { key: 'restaurant', label: 'Restaurant & Cafe', shortLabel: 'Restaurant', description: 'Menu items, tables, orders and kitchen display.', checkoutMode: 'table', industryModules: ['restaurant'], icon: 'utensils' },
  { key: 'pharmacy', label: 'Pharmacy & Chemist', shortLabel: 'Pharmacy', description: 'Batches, expiry dates, FEFO and prescription dispensing.', checkoutMode: 'prescription', industryModules: ['pharmacy'], icon: 'pill' },
  { key: 'fashion', label: 'Clothing & Fashion', shortLabel: 'Fashion', description: 'Size, colour and style variants for apparel.', checkoutMode: 'variant', industryModules: ['variants'], icon: 'shirt' },
  { key: 'electronics', label: 'Electronics & Appliances', shortLabel: 'Electronics', description: 'Serial numbers, IMEI capture and warranty tracking.', checkoutMode: 'serial', industryModules: ['serials'], icon: 'tv' },
  { key: 'hardware', label: 'Hardware & Building', shortLabel: 'Hardware', description: 'Bulk units, conversions and fractional quantities.', checkoutMode: 'quantity', industryModules: ['bulk_units'], icon: 'hammer' },
  { key: 'general_retail', label: 'General Retail', shortLabel: 'General Retail', description: 'A clean, flexible setup for everyday retail shops.', checkoutMode: 'standard', industryModules: [], icon: 'shoppingBag' },
  { key: 'wholesale', label: 'Wholesale & Distribution', shortLabel: 'Wholesale', description: 'Price tiers, trade credit and bulk customers.', checkoutMode: 'tiered', industryModules: ['wholesale'], icon: 'truck' },
  { key: 'salon', label: 'Salon & Barbershop', shortLabel: 'Salon', description: 'Services, staff schedules and appointments.', checkoutMode: 'service', industryModules: ['services'], icon: 'scissors' },
  { key: 'liquor', label: 'Liquor & Beverages', shortLabel: 'Liquor', description: 'Age-verified sales for restricted beverages.', checkoutMode: 'age_verified', industryModules: ['age_verification'], icon: 'wine' },
];

export const INDUSTRY_KEYS = INDUSTRIES.map((i) => i.key);
export const LEGACY_INDUSTRY_MAP = { bookshop: 'general_retail', other: 'general_retail' };

export function normalizeIndustryKey(value) {
  if (value === null || value === undefined) return null;
  const key = String(value).trim().toLowerCase();
  if (!key) return null;
  if (LEGACY_INDUSTRY_MAP[key]) return LEGACY_INDUSTRY_MAP[key];
  return INDUSTRY_KEYS.includes(key) ? key : null;
}

export function getIndustryProfile(businessType) {
  const key = normalizeIndustryKey(businessType);
  return INDUSTRIES.find((industry) => industry.key === key) || null;
}

export function defaultModulesFor(businessType) {
  const profile = getIndustryProfile(businessType);
  return [...CORE_MODULE_KEYS, ...(profile?.industryModules || [])];
}

export function normalizeEnabledModules(businessType, enabledModules) {
  const provided = Array.isArray(enabledModules)
    ? enabledModules.filter((key) => MODULE_KEYS.includes(key))
    : [];
  if (provided.length === 0) return defaultModulesFor(businessType);
  const enabled = new Set([
    ...CORE_MODULE_KEYS,
    ...provided.filter((key) => INDUSTRY_MODULE_KEYS.includes(key)),
  ]);
  return MODULE_KEYS.filter((key) => enabled.has(key));
}

export function isModuleEnabled(businessType, enabledModules, moduleKey) {
  return normalizeEnabledModules(businessType, enabledModules).includes(moduleKey);
}

export const ROLE_KEYS = ['admin', 'manager', 'cashier', 'inventory_clerk', 'waiter', 'kitchen', 'pharmacist', 'stylist'];

export const PERMISSIONS = [
  { key: 'dashboard', label: 'View Dashboard', group: 'Overview' },
  { key: 'pos', label: 'POS Checkout', group: 'Sales' },
  { key: 'sales_view', label: 'View Transactions', group: 'Sales' },
  { key: 'sales_refund', label: 'Process Refunds', group: 'Sales' },
  { key: 'sales_discount', label: 'Apply Discounts', group: 'Sales' },
  { key: 'products_view', label: 'View Products', group: 'Products' },
  { key: 'products_edit', label: 'Add / Edit Products', group: 'Products' },
  { key: 'products_delete', label: 'Delete Products', group: 'Products' },
  { key: 'inventory', label: 'Manage Inventory', group: 'Products' },
  { key: 'customers', label: 'View & Edit Customers', group: 'CRM' },
  { key: 'suppliers', label: 'Manage Suppliers', group: 'Supply' },
  { key: 'purchases', label: 'Manage Purchases', group: 'Supply' },
  { key: 'expenses', label: 'Manage Expenses', group: 'Finance' },
  { key: 'finance', label: 'View Finance', group: 'Finance' },
  { key: 'payments_view', label: 'View Payments', group: 'Finance' },
  { key: 'reports', label: 'View Reports', group: 'Reports' },
  { key: 'reports_export', label: 'Export Reports', group: 'Reports' },
  { key: 'restaurant_orders', label: 'Take Restaurant Orders', group: 'Industry' },
  { key: 'restaurant_tables', label: 'Manage Tables', group: 'Industry' },
  { key: 'restaurant_kitchen', label: 'Kitchen Display', group: 'Industry' },
  { key: 'pharmacy_dispense', label: 'Dispense & Prescriptions', group: 'Industry' },
  { key: 'services_manage', label: 'Manage Services & Appointments', group: 'Industry' },
  { key: 'serials_manage', label: 'Manage Device Serials', group: 'Industry' },
  { key: 'wholesale_manage', label: 'Manage Wholesale Pricing & Credit', group: 'Industry' },
  { key: 'settings', label: 'Access Settings', group: 'System' },
  { key: 'users', label: 'Manage Users', group: 'System' },
  { key: 'branches', label: 'Manage Branches', group: 'System' },
  { key: 'devices', label: 'Manage Devices', group: 'System' },
  { key: 'plans', label: 'Manage Subscription Plans', group: 'System' },
];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

const MANAGER_PERMISSIONS = PERMISSION_KEYS.filter((key) => key !== 'plans');

export const ROLE_DEFAULTS = {
  admin: [...PERMISSION_KEYS],
  manager: [...MANAGER_PERMISSIONS],
  cashier: ['pos', 'sales_view', 'customers', 'payments_view'],
  inventory_clerk: ['products_view', 'products_edit', 'inventory', 'suppliers', 'purchases', 'serials_manage'],
  waiter: ['pos', 'sales_view', 'customers', 'products_view', 'restaurant_orders', 'restaurant_tables'],
  kitchen: ['sales_view', 'restaurant_kitchen'],
  pharmacist: ['pos', 'sales_view', 'products_view', 'products_edit', 'inventory', 'customers', 'payments_view', 'pharmacy_dispense'],
  stylist: ['pos', 'sales_view', 'customers', 'products_view', 'payments_view', 'services_manage'],
};

export const ROLE_META = {
  admin: { label: 'Admin', desc: 'Full access to all features and settings.', icon: 'shield', badge: 'badge-red', iconBg: 'bg-red-50', iconColor: 'text-red-600' },
  manager: { label: 'Manager', desc: 'Day-to-day operations management.', icon: 'manage_accounts', badge: 'badge-blue', iconBg: 'bg-blue-50', iconColor: 'text-blue-600' },
  cashier: { label: 'Cashier', desc: 'POS checkout and customer support.', icon: 'point_of_sale', badge: 'badge-green', iconBg: 'bg-green-50', iconColor: 'text-green-600' },
  inventory_clerk: { label: 'Inventory Clerk', desc: 'Stock, purchasing and supplier records.', icon: 'inventory_2', badge: 'badge-amber', iconBg: 'bg-amber-50', iconColor: 'text-amber-600' },
  waiter: { label: 'Waiter', desc: 'Table orders and counter service.', icon: 'room_service', badge: 'badge-blue', iconBg: 'bg-blue-50', iconColor: 'text-blue-600' },
  kitchen: { label: 'Kitchen Staff', desc: 'Kitchen display and order preparation.', icon: 'skillet', badge: 'badge-amber', iconBg: 'bg-amber-50', iconColor: 'text-amber-600' },
  pharmacist: { label: 'Pharmacist', desc: 'Dispensing, prescriptions and stock control.', icon: 'medication', badge: 'badge-green', iconBg: 'bg-green-50', iconColor: 'text-green-600' },
  stylist: { label: 'Stylist', desc: 'Services, appointments and customer care.', icon: 'content_cut', badge: 'badge-purple', iconBg: 'bg-violet-50', iconColor: 'text-violet-600' },
};

export function sanitizePermissions(list) {
  if (!Array.isArray(list)) return [];
  return PERMISSION_KEYS.filter((key) => list.includes(key));
}

/** Resolve effective permissions for a user, preferring tenant role overrides. */
export function resolveUserPermissions(user, settings) {
  if (!user) return [];
  if (user.role === 'admin') return [...PERMISSION_KEYS];
  const overrides = settings?.rolePermissions;
  if (overrides && Array.isArray(overrides[user.role])) {
    return sanitizePermissions(overrides[user.role]);
  }
  if (Array.isArray(user.permissions)) {
    return sanitizePermissions(user.permissions);
  }
  return [...(ROLE_DEFAULTS[user.role] || [])];
}

export function hasPermission(user, permission, settings) {
  if (!permission) return true;
  return resolveUserPermissions(user, settings).includes(permission);
}
