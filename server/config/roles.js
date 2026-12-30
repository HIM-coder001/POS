const ROLE_KEYS = [
  'admin',
  'manager',
  'cashier',
  'inventory_clerk',
  'waiter',
  'kitchen',
  'pharmacist',
  'stylist',
];

const PERMISSIONS = [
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

const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

const ROLE_DEFAULTS = {
  admin: [...PERMISSION_KEYS],
  manager: PERMISSION_KEYS.filter((key) => key !== 'plans'),
  cashier: ['pos', 'sales_view', 'customers', 'payments_view'],
  inventory_clerk: ['products_view', 'products_edit', 'inventory', 'suppliers', 'purchases', 'serials_manage'],
  waiter: ['pos', 'sales_view', 'customers', 'products_view', 'restaurant_orders', 'restaurant_tables'],
  kitchen: ['sales_view', 'restaurant_kitchen'],
  pharmacist: ['pos', 'sales_view', 'products_view', 'products_edit', 'inventory', 'customers', 'payments_view', 'pharmacy_dispense'],
  stylist: ['pos', 'sales_view', 'customers', 'products_view', 'payments_view', 'services_manage'],
};

function sanitizePermissions(list) {
  if (!Array.isArray(list)) return [];
  const allowed = new Set(list);
  return PERMISSION_KEYS.filter((key) => allowed.has(key));
}

function resolvePermissions(role, overrides) {
  if (role === 'admin') return [...PERMISSION_KEYS];
  const base = Object.prototype.hasOwnProperty.call(ROLE_DEFAULTS, role)
    ? ROLE_DEFAULTS[role]
    : [];
  if (Array.isArray(overrides)) {
    return sanitizePermissions(overrides);
  }
  if (overrides && typeof overrides === 'object' && Array.isArray(overrides[role])) {
    return sanitizePermissions(overrides[role]);
  }
  return [...base];
}

function hasPermission(user, permission) {
  if (!user || !permission) return false;
  return resolvePermissions(user.role, user.permissions).includes(permission);
}

module.exports = {
  ROLE_KEYS,
  PERMISSIONS,
  PERMISSION_KEYS,
  ROLE_DEFAULTS,
  sanitizePermissions,
  resolvePermissions,
  hasPermission,
};
