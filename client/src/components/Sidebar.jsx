import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useDevice } from '../context/DeviceContext';
import { normalizeEnabledModules, resolveUserPermissions } from '../config/industries';
import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';
import {
  setMobileSidebarOpen, setSidebarCollapsed, useSidebarState,
} from './sidebarStore';
import {
  Activity, ArrowRight, BarChart3, BookOpen, Boxes, Building2, CalendarDays, ChefHat, ChevronDown, CircleUserRound, ClipboardList, Clock,
  CreditCard, Crown, Grid2X2, Landmark, LayoutDashboard, LogOut, MonitorSmartphone, Package, PanelLeftClose, PanelLeftOpen, Pill,
  Plus, QrCode, ReceiptText, Scissors, Settings, Shirt, ShoppingBag, ShoppingCart, Store, Table2, Truck, Users, Wallet, Wine, X,
} from 'lucide-react';

const ICONS = { dashboard: LayoutDashboard, point_of_sale: ShoppingBag, receipt_long: ReceiptText, inventory_2: Boxes, warehouse: Package, group: Users, shopping_cart: ShoppingCart, local_shipping: Truck, analytics: BarChart3, account_balance: Landmark, payments: CreditCard, money_off: Wallet, account_circle: CircleUserRound, workspace_premium: Crown, settings: Settings, grid_view: Grid2X2, storefront: Store, branches: Building2, devices: MonitorSmartphone, restaurant_menu: BookOpen, table_restaurant: Table2, restaurant_orders: ClipboardList, chef_hat: ChefHat, medication: Pill, wine: Wine, event: CalendarDays, content_cut: Scissors, schedule: Clock, shirt: Shirt, qr_code: QrCode, truck: Truck, logout: LogOut, expand_more: ChevronDown, close: X };
function NavIcon({ name, ...props }) { const Icon = ICONS[name] || Activity; return <Icon aria-hidden="true" {...props} />; }

function SidebarTooltip({ label, visible }) {
  if (!visible) return null;
  return (
    <span
      role="tooltip"
      className="sidebar-tip pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-bold text-white opacity-0 shadow-xl transition-opacity duration-150"
      style={{ background: '#102A22' }}
    >
      {label}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Nav structure — routes and role visibility are contract-preserved
// ─────────────────────────────────────────────────────────────────────────────
const NAV = [
  {
    title: 'Overview',
    items: [
      { to: '/dashboard',    icon: 'dashboard',     label: 'Dashboard',    permission: 'dashboard' },
      { to: '/checkout',     icon: 'point_of_sale', label: 'POS',          permission: 'pos', module: 'pos' },
      { to: '/transactions', icon: 'receipt_long',  label: 'Transactions', permission: 'sales_view', module: 'transactions' },
    ],
  },
  {
    title: 'Restaurant',
    items: [
      { to: '/restaurant/orders',  icon: 'restaurant_orders', label: 'Orders',  permission: 'restaurant_orders',  module: 'restaurant' },
      { to: '/restaurant/menu',    icon: 'restaurant_menu',   label: 'Menu',    permission: 'products_edit',      module: 'restaurant' },
      { to: '/restaurant/tables',  icon: 'table_restaurant',  label: 'Tables',  permission: 'restaurant_tables',  module: 'restaurant' },
      { to: '/restaurant/kitchen', icon: 'chef_hat',          label: 'Kitchen', permission: 'restaurant_kitchen', module: 'restaurant' },
    ],
  },
  {
    title: 'Pharmacy',
    items: [
      { to: '/pharmacy', icon: 'medication', label: 'Medicines & Batches', permission: 'pharmacy_dispense', module: 'pharmacy' },
    ],
  },
  {
    title: 'Liquor',
    items: [
      { to: '/liquor', icon: 'wine', label: 'Age Verification', permission: 'sales_view', module: 'age_verification' },
    ],
  },
  {
    title: 'Services & Appointments',
    items: [
      { to: '/services/appointments', icon: 'event', label: 'Appointments', permission: 'services_manage', module: 'services' },
      { to: '/services/catalog', icon: 'content_cut', label: 'Services', permission: 'services_manage', module: 'services' },
      { to: '/services/staff', icon: 'schedule', label: 'Staff Schedules', permission: 'services_manage', module: 'services' },
    ],
  },
  {
    title: 'Serials & Warranty',
    items: [
      { to: '/serials', icon: 'qr_code', label: 'Serial Registry', permission: 'serials_manage', module: 'serials' },
    ],
  },
  {
    title: 'Variants & Sizes',
    items: [
      { to: '/variants', icon: 'shirt', label: 'Variants', permission: 'products_view', module: 'variants' },
    ],
  },
  {
    title: 'Wholesale',
    items: [
      { to: '/wholesale', icon: 'truck', label: 'Price Tiers & Credit', permission: 'wholesale_manage', module: 'wholesale' },
    ],
  },
  {
    title: 'Catalog & Stock',
    items: [
      { to: '/products',  icon: 'inventory_2', label: 'Products',  permission: 'products_view', module: 'products' },
      { to: '/inventory', icon: 'warehouse',   label: 'Inventory', permission: 'inventory', module: 'inventory' },
    ],
  },
  {
    title: 'People & Supply',
    items: [
      { to: '/customers', icon: 'group', label: 'Customers', permission: 'customers', module: 'customers' },
      {
        to: '/purchases', icon: 'shopping_cart', label: 'Purchases', permission: 'purchases', module: 'purchases',
        submenu: [
          { to: '/purchases', icon: 'shopping_cart',  label: 'Purchases', permission: 'purchases', module: 'purchases' },
          { to: '/suppliers', icon: 'local_shipping', label: 'Suppliers', permission: 'suppliers', module: 'suppliers' },
        ],
      },
    ],
  },
  {
    title: 'Finance',
    items: [
      { to: '/finance',  icon: 'account_balance', label: 'Finance',  permission: 'finance', module: 'finance' },
      { to: '/reports',  icon: 'analytics', label: 'Reports',  permission: 'reports', module: 'reports' },
      { to: '/payments', icon: 'payments',  label: 'Payments', permission: 'payments_view', module: 'payments' },
      { to: '/expenses', icon: 'money_off', label: 'Expenses', permission: 'expenses', module: 'expenses' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/profile',  icon: 'account_circle',    label: 'Profile' },
      { to: '/branches', icon: 'branches',          label: 'Branches', permission: 'branches' },
      { to: '/devices',  icon: 'devices',           label: 'Devices',  permission: 'devices' },
      { to: '/plans',    icon: 'workspace_premium', label: 'Plans',    permission: 'plans' },
      { to: '/settings', icon: 'settings',          label: 'Settings', permission: 'settings' },
    ],
  },
];

const BOTTOM_TABS = {
  admin: [
    { to: '/dashboard',    icon: 'dashboard',     label: 'Home',      permission: 'dashboard' },
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales',     permission: 'sales_view' },
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true, permission: 'pos' },
    { to: '/customers',    icon: 'group',         label: 'Customers', permission: 'customers' },
    { to: '__more__',      icon: 'grid_view',     label: 'More'      },
  ],
  manager: [
    { to: '/dashboard',    icon: 'dashboard',     label: 'Home',      permission: 'dashboard' },
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales',     permission: 'sales_view' },
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true, permission: 'pos' },
    { to: '/customers',    icon: 'group',         label: 'Customers', permission: 'customers' },
    { to: '__more__',      icon: 'grid_view',     label: 'More'      },
  ],
  cashier: [
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales',     permission: 'sales_view' },
    { to: '/customers',    icon: 'group',         label: 'Customers', permission: 'customers' },
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true, permission: 'pos' },
    { to: '/payments',     icon: 'payments',      label: 'Payments',  permission: 'payments_view' },
    { to: '__more__',      icon: 'grid_view',     label: 'More'      },
  ],
  waiter: [
    { to: '/restaurant/orders', icon: 'restaurant_orders', label: 'Orders', primary: true, permission: 'restaurant_orders', module: 'restaurant' },
    { to: '/restaurant/tables', icon: 'table_restaurant',  label: 'Tables', permission: 'restaurant_tables', module: 'restaurant' },
    { to: '/checkout',          icon: 'point_of_sale',     label: 'POS',    permission: 'pos', module: 'pos' },
    { to: '/customers',         icon: 'group',             label: 'Customers', permission: 'customers' },
    { to: '__more__',           icon: 'grid_view',         label: 'More' },
  ],
  kitchen: [
    { to: '/restaurant/kitchen', icon: 'chef_hat',      label: 'Kitchen', primary: true, permission: 'restaurant_kitchen', module: 'restaurant' },
    { to: '/transactions',       icon: 'receipt_long',  label: 'Sales',   permission: 'sales_view', module: 'transactions' },
    { to: '/profile',            icon: 'account_circle', label: 'Profile' },
    { to: '__more__',            icon: 'grid_view',     label: 'More' },
  ],
  pharmacist: [
    { to: '/pharmacy',     icon: 'medication',     label: 'Pharmacy', primary: true, permission: 'pharmacy_dispense', module: 'pharmacy' },
    { to: '/checkout',     icon: 'point_of_sale',  label: 'POS',      permission: 'pos', module: 'pos' },
    { to: '/transactions', icon: 'receipt_long',   label: 'Sales',    permission: 'sales_view', module: 'transactions' },
    { to: '/products',     icon: 'inventory_2',    label: 'Products', permission: 'products_view', module: 'products' },
    { to: '__more__',      icon: 'grid_view',      label: 'More' },
  ],
  stylist: [
    { to: '/services/appointments', icon: 'event',         label: 'Appointments', primary: true, permission: 'services_manage', module: 'services' },
    { to: '/services/catalog',      icon: 'content_cut',   label: 'Services',     permission: 'services_manage', module: 'services' },
    { to: '/services/staff',        icon: 'schedule',      label: 'Staff',        permission: 'services_manage', module: 'services' },
    { to: '/profile',               icon: 'account_circle', label: 'Profile' },
    { to: '__more__',               icon: 'grid_view',     label: 'More' },
  ],
};

const DEFAULT_BOTTOM_TABS = [
  { to: '/transactions', icon: 'receipt_long',  label: 'Sales',     permission: 'sales_view' },
  { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true, permission: 'pos' },
  { to: '/customers',    icon: 'group',         label: 'Customers', permission: 'customers' },
  { to: '__more__',      icon: 'grid_view',     label: 'More'      },
];

const ICON_TILE_ACTIVE_STYLE = {
  boxShadow: '0 6px 14px -6px rgb(var(--color-primary-rgb) / 0.65)',
};

// ─────────────────────────────────────────────────────────────────────────────
export default function Sidebar() {
  const { user, logout, updateUser } = useAuth();
  const { settings, refreshSettings } = useSettings();
  const { pairedDevice, isPairedOnline, heartbeatError } = useDevice();
  const navigate         = useNavigate();
  const location         = useLocation();

  const [bizName,       setBizName]       = useState('Duka POS');
  const [branches,      setBranches]      = useState([]);
  const [switchingBranch, setSwitchingBranch] = useState(false);
  const [purchasesOpen, setPurchasesOpen] = useState(() =>
    location.pathname === '/purchases' || location.pathname === '/suppliers'
  );
  const [moreOpen,      setMoreOpen]      = useState(false);
  const [now,           setNow]           = useState(() => new Date());
  const { collapsed, mobileOpen } = useSidebarState();
  const drawerCloseRef = useRef(null);

  const shouldExpandPurchases =
    location.pathname === '/purchases' || location.pathname === '/suppliers';

  useEffect(() => {
    if (!user) return;
    api.get('/settings')
      .then(({ data }) => setBizName(data?.name || settings?.name || 'Duka POS'))
      .catch(() => {});
  }, [user, settings?.name]);

  const canSwitchBranch = user?.role === 'admin' && resolveUserPermissions(user, settings).includes('branches');

  useEffect(() => {
    if (!user || !canSwitchBranch) return undefined;
    let active = true;
    api.get('/branches')
      .then(({ data }) => {
        if (active) setBranches(Array.isArray(data?.branches) ? data.branches : []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [user, canSwitchBranch]);

  const handleSwitchBranch = async (branchId) => {
    if (!branchId || switchingBranch) return;
    setSwitchingBranch(true);
    try {
      const { data } = await api.post(`/branches/${branchId}/switch`);
      updateUser({ branch: data.branch, permissions: data.permissions });
      await refreshSettings();
      toast.success(`Switched to ${data.branch}`);
      navigate('/dashboard');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to switch branch'));
    } finally {
      setSwitchingBranch(false);
    }
  };

  const [prevPath, setPrevPath] = useState(location.pathname);
  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname);
    if (shouldExpandPurchases) setPurchasesOpen(true);
    if (moreOpen) setMoreOpen(false);
  }

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => drawerCloseRef.current?.focus(), 0);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [mobileOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Lock scroll and bind Escape while More sheet is open
  useEffect(() => {
    if (!moreOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const role       = user?.role ?? 'cashier';
  const permissions = resolveUserPermissions(user, settings);
  const enabledModules = normalizeEnabledModules(settings?.businessType, settings?.enabledModules);
  const canSeeItem = (item) => (
    (!item.module || enabledModules.includes(item.module))
    && (!item.permission || permissions.includes(item.permission))
  );
  const baseTabs   = BOTTOM_TABS[role] ?? DEFAULT_BOTTOM_TABS;
  const bottomTabs = baseTabs.filter((tab) => tab.to === '__more__' || canSeeItem(tab));
  const initial    = user?.name?.[0]?.toUpperCase() || 'U';
  const branchName = user?.branch || 'Main Branch';
  const activeBranchOptions = branches.filter((branch) => branch.isActive !== false);
  const selectedBranchId = (
    activeBranchOptions.find((branch) => branch.name === branchName)
    || activeBranchOptions.find((branch) => branch.isCurrent)
    || activeBranchOptions[0]
  )?._id || '';
  const canSeeSettings = permissions.includes('settings');
  const canUsePos = canSeeItem({ permission: 'pos', module: 'pos' });
  const clockLabel = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const onCheckout = location.pathname === '/checkout';

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const purchasesHighlighted = shouldExpandPurchases || (!collapsed && purchasesOpen);

  const activeRowStyle = {
    backgroundColor: 'rgb(var(--color-primary-rgb) / 0.10)',
    borderColor: 'rgb(var(--color-primary-rgb) / 0.22)',
    color: 'var(--color-primary)',
  };

  const linkBase = `sidebar-nav-item group relative flex items-center ${collapsed ? 'justify-center px-2' : 'gap-3.5 px-3'} py-2.5 min-h-[52px] mx-3 w-[calc(100%-24px)] text-[13px] rounded-2xl border border-transparent transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30`;
  const linkInactive = `${linkBase} font-semibold text-ink/80 hover:bg-surface-container/70 hover:text-ink`;
  const linkActive = `${linkBase} font-bold`;

  const renderTooltip = (label) => <SidebarTooltip label={label} visible={collapsed} />;

  const renderNewSaleCta = (isCollapsed) => {
    const inner = (
      <>
        <span
          className={`flex items-center justify-center rounded-xl ${
            isCollapsed ? 'h-full w-full' : 'h-7 w-7 bg-white/15'
          }`}
          style={isCollapsed ? undefined : { background: 'rgba(255,255,255,0.16)' }}
        >
          <ShoppingBag size={isCollapsed ? 21 : 16} strokeWidth={2.4} />
        </span>
        {!isCollapsed && (
          <>
            <span className="flex-1 text-left text-[13px] font-bold tracking-tight">New Sale</span>
            <ArrowRight size={17} strokeWidth={2.4} className="opacity-85 transition-transform duration-150 group-hover:translate-x-0.5" />
          </>
        )}
      </>
    );

    return (
      <div className={isCollapsed ? 'px-3 pt-4 pb-2' : 'px-4 pt-4 pb-2'}>
        <button
          type="button"
          onClick={() => { setMoreOpen(false); navigate('/checkout'); }}
          className={`group relative flex w-full items-center ${
            isCollapsed
              ? 'mx-auto h-12 w-12 justify-center rounded-2xl'
              : 'h-[52px] gap-3 rounded-2xl px-4'
          } transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2`}
          style={{
            background: 'linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%)',
            color: 'var(--color-on-primary)',
            boxShadow: onCheckout
              ? '0 0 0 2px var(--color-surface), 0 0 0 4px rgb(var(--color-primary-rgb) / 0.35)'
              : '0 10px 22px -10px rgb(var(--color-primary-rgb) / 0.65)',
          }}
          aria-label="New Sale"
          aria-current={onCheckout ? 'page' : undefined}
        >
          {inner}
          {renderTooltip('New Sale · Open POS')}
        </button>
      </div>
    );
  };

  // ── Desktop sidebar ────────────────────────────────────────────────────────
  const DesktopSidebar = (
    <aside
      id="app-sidebar"
      className={`hidden lg:flex flex-col h-screen flex-shrink-0 sticky top-0 z-30 select-none transition-[width] duration-200 ease-out ${
        collapsed ? 'w-[88px]' : 'w-[280px]'
      }`}
      style={{
        background: 'linear-gradient(180deg, var(--color-surface) 0%, var(--color-surface) 45%, var(--color-surface-low) 100%)',
        borderRight: '1px solid var(--color-line)',
      }}
    >
      {/* Brand Header */}
      <div className={`flex items-center ${collapsed ? 'flex-col gap-2.5 px-2 pt-5 pb-2' : 'gap-3 px-4 pt-5 pb-2'}`}>
        <div
          className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-line p-1.5 shadow-sm"
          style={{ background: 'var(--color-surface)' }}
        >
          <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-full w-full object-contain" />
        </div>
        {!collapsed && (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-extrabold leading-tight tracking-tight text-ink">{bizName}</p>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="h-2 w-2 flex-shrink-0 rounded-full bg-primary" />
                {canSwitchBranch && activeBranchOptions.length > 1 ? (
                  <select
                    aria-label="Switch branch"
                    value={selectedBranchId}
                    disabled={switchingBranch}
                    onChange={(e) => handleSwitchBranch(e.target.value)}
                    className="min-w-0 max-w-[150px] truncate rounded-md border border-line bg-surface px-1 py-0.5 text-[12px] font-semibold text-muted focus:outline-none focus:ring-2 focus:ring-primary/30"
                    title="Switch active branch"
                  >
                    {activeBranchOptions.map((branch) => (
                      <option key={branch._id} value={branch._id}>{branch.name}</option>
                    ))}
                  </select>
                ) : (
                  <p className="truncate text-[13px] font-semibold text-muted">{branchName}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-muted transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose size={18} aria-hidden="true" />
            </button>
          </>
        )}
        {collapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Primary POS launch action */}
      {canUsePos && renderNewSaleCta(collapsed)}

      {/* Navigation */}
      <nav
        className={`no-scrollbar flex-1 overflow-y-auto ${collapsed ? 'space-y-3 py-3' : 'space-y-5 px-0 py-3'}`}
        aria-label="Primary navigation"
      >
        {NAV.map((cat, catIndex) => {
          const visible = cat.items
            .map((item) => (item.submenu
              ? { ...item, submenu: item.submenu.filter(canSeeItem) }
              : item))
            .filter((item) => canSeeItem(item) && (!item.submenu || item.submenu.length > 0));
          if (!visible.length) return null;
          return (
            <div key={cat.title}>
              {collapsed ? (
                catIndex > 0 && (
                  <div className="mx-auto mb-3 w-8 border-t border-line" aria-hidden="true" />
                )
              ) : (
                <div className="mb-1.5 flex items-center gap-2 px-5">
                  <p className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-muted select-none">
                    {cat.title}
                  </p>
                </div>
              )}
              <div className="space-y-1">
                {visible.map(({ to, icon, label, submenu }) => {
                  if (submenu) {
                    return (
                      <div key={to}>
                        <button
                          type="button"
                          onClick={() => {
                            if (collapsed) navigate('/purchases');
                            else setPurchasesOpen(v => !v);
                          }}
                          className={purchasesHighlighted ? linkActive : linkInactive}
                          style={purchasesHighlighted ? activeRowStyle : undefined}
                          aria-label={collapsed ? label : undefined}
                          aria-expanded={collapsed ? undefined : purchasesOpen}
                          aria-haspopup={collapsed ? undefined : 'menu'}
                        >
                          <span
                            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl transition-all duration-150 ${
                              purchasesHighlighted ? 'bg-primary text-on-primary' : 'bg-surface-low text-muted group-hover:bg-surface-container group-hover:text-ink'
                            }`}
                            style={purchasesHighlighted ? ICON_TILE_ACTIVE_STYLE : undefined}
                          >
                            <NavIcon name={icon} size={19} strokeWidth={purchasesHighlighted ? 2.3 : 2} />
                          </span>
                          {!collapsed && (
                            <>
                              <span className="flex-1 text-left">{label}</span>
                              <ChevronDown
                                size={17}
                                className={`text-muted transition-transform duration-200 ${purchasesOpen ? 'rotate-180' : ''}`}
                                aria-hidden="true"
                              />
                            </>
                          )}
                          {renderTooltip(label)}
                        </button>
                        {!collapsed && purchasesOpen && (
                          <div className="my-1.5 ml-[38px] space-y-1 border-l-2 pl-3" style={{ borderColor: 'rgb(var(--color-primary-rgb) / 0.2)' }}>
                            {submenu.map(item => (
                              <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                  `flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                                    isActive ? 'font-bold' : 'text-muted hover:bg-surface-container/70 hover:text-ink'
                                  }`
                                }
                                style={({ isActive }) => isActive ? { backgroundColor: 'rgb(var(--color-primary-rgb) / 0.10)', color: 'var(--color-primary)' } : undefined}
                              >
                                <NavIcon name={item.icon} size={17} />
                                <span>{item.label}</span>
                              </NavLink>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <NavLink
                      key={to}
                      to={to}
                      aria-label={collapsed ? label : undefined}
                      className={({ isActive }) => isActive ? linkActive : linkInactive}
                      style={({ isActive }) => isActive ? activeRowStyle : undefined}
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl transition-all duration-150 ${
                              isActive ? 'bg-primary text-on-primary' : 'bg-surface-low text-muted group-hover:bg-surface-container group-hover:text-ink'
                            }`}
                            style={isActive ? ICON_TILE_ACTIVE_STYLE : undefined}
                          >
                            <NavIcon name={icon} size={19} strokeWidth={isActive ? 2.3 : 2} />
                          </span>
                          {!collapsed && <span className="flex-1 truncate">{label}</span>}
                          {!collapsed && isActive && (
                            <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: 'var(--color-primary)' }} />
                          )}
                          {renderTooltip(label)}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Till status + User Footer */}
      <div className={`${collapsed ? 'p-3' : 'p-4'} border-t border-line`} style={{ borderColor: 'var(--color-line)' }}>
        {!collapsed && (
          <div
            className="mb-3 rounded-2xl border border-line p-3.5"
            style={{ background: 'rgb(var(--color-surface-rgb) / 0.75)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[12px] font-bold text-ink">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: 'var(--color-primary)' }} />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: 'var(--color-primary)' }} />
                </span>
                Till Online
              </span>
              <span className="font-mono text-[12px] font-semibold text-muted tabular-nums">{clockLabel}</span>
            </div>
            <p className="mt-1.5 truncate text-[12px] font-medium text-muted">
              {pairedDevice
                ? `${pairedDevice.name} · ${pairedDevice.code}`
                : `${branchName} · Ready to serve`}
            </p>
            {pairedDevice && (
              <p className="mt-0.5 truncate text-[12px] font-medium text-muted">
                {heartbeatError || (isPairedOnline ? 'Device heartbeat online' : 'Device heartbeat offline')}
              </p>
            )}
          </div>
        )}

        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="sidebar-nav-item group relative flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-[13px] font-extrabold text-on-primary transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              aria-label="View profile"
            >
              {initial}
              {renderTooltip(`${user?.name || 'Profile'} — view profile`)}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="sidebar-nav-item group relative flex h-10 w-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              aria-label="Sign out"
            >
              <LogOut size={18} aria-hidden="true" />
              {renderTooltip('Sign out')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl p-1.5 transition-colors duration-150 hover:bg-surface-container/50">
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-[13px] font-extrabold transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              style={{
                background: 'rgb(var(--color-primary-rgb) / 0.14)',
                color: 'var(--color-primary)',
                boxShadow: 'inset 0 0 0 1.5px rgb(var(--color-primary-rgb) / 0.3)',
              }}
              aria-label="View profile"
            >
              {initial}
            </button>
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-lg"
              aria-label="View profile details"
            >
              <p className="truncate text-[13px] font-bold leading-tight text-ink">{user?.name || 'User'}</p>
              <span className="mt-1 inline-flex rounded-md px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider" style={{ background: 'rgb(var(--color-primary-rgb) / 0.10)', color: 'var(--color-primary)' }}>
                {user?.role}
              </span>
            </button>
            {canSeeSettings && (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-muted transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={18} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-muted transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );

  // ── Mobile / Tablet bottom nav bar ─────────────────────────────────────────
  const MobileBottomNav = (
    <nav
      className="lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around px-2 py-1.5 select-none"
      style={{
        background: 'rgba(var(--color-surface-rgb) / 0.96)',
        borderTop: '1px solid var(--color-line)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 6px)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
      }}
      aria-label="Mobile navigation"
    >
      {bottomTabs.map(tab => {
        const isMore    = tab.to === '__more__';
        const isActive  = !isMore && (
          tab.to === '/checkout'
            ? location.pathname === '/checkout'
            : location.pathname.startsWith(tab.to)
        );
        const isMoreActive = isMore && moreOpen;
        const highlighted  = isActive || isMoreActive;

        if (tab.primary) {
          return (
            <div key="pos-fab" className="flex items-center justify-center px-1">
              <button
                type="button"
                onClick={() => { setMoreOpen(false); navigate(tab.to); }}
                className="flex h-14 w-14 -mt-6 flex-col items-center justify-center rounded-2xl text-on-primary transition-transform duration-150 active:scale-95 hover:-translate-y-0.5"
                style={{
                  background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-dark))',
                  boxShadow: '0 10px 22px -8px rgb(var(--color-primary-rgb) / 0.7)',
                }}
                aria-label={tab.label}
              >
                <NavIcon name={tab.icon} size={22} strokeWidth={2.4} />
                <span className="mt-0.5 text-[11px] font-extrabold leading-none tracking-tight">{tab.label}</span>
              </button>
            </div>
          );
        }

        return (
          <button
            key={tab.to}
            type="button"
            onClick={() => {
              if (isMore) { setMoreOpen(v => !v); }
              else { setMoreOpen(false); navigate(tab.to); }
            }}
            className="flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label={tab.label}
            aria-expanded={isMore ? moreOpen : undefined}
          >
            <div
              className="flex h-7 items-center justify-center rounded-full px-3.5 transition-colors duration-150"
              style={{ background: highlighted ? 'rgb(var(--color-primary-rgb) / 0.12)' : 'transparent' }}
            >
              <NavIcon name={tab.icon} size={21} style={{ color: highlighted ? 'var(--color-primary)' : 'var(--color-muted)' }} />
            </div>
            <span
              className="text-[12px] font-bold leading-none tracking-tight transition-colors duration-150"
              style={{ color: highlighted ? 'var(--color-primary)' : 'var(--color-muted)' }}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );

  // ── More bottom sheet ──────────────────────────────────────────────────────
  const MoreSheet = (
    <>
      {moreOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="lg:hidden fixed inset-0 z-[55] bg-black/50 backdrop-blur-sm transition-opacity"
          onClick={() => setMoreOpen(false)}
        />
      )}

      <div
        role="dialog"
        aria-modal={moreOpen ? 'true' : undefined}
        aria-label="All navigation"
        aria-hidden={!moreOpen}
        className={`lg:hidden fixed left-0 right-0 z-[60] rounded-t-3xl overflow-hidden transition-transform duration-300 ease-out
          ${moreOpen ? 'translate-y-0' : 'translate-y-full pointer-events-none'}`}
        style={{
          bottom: 'calc(64px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--color-surface)',
          borderTop: '1px solid var(--color-line)',
          boxShadow: '0 -12px 40px rgba(16,24,40,0.2)',
          maxHeight: '80vh',
        }}
      >
        <div className="flex justify-center pb-1 pt-3 cursor-grab" onClick={() => setMoreOpen(false)}>
          <div className="h-1.5 w-12 rounded-full bg-muted/30" />
        </div>

        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl border border-line p-1.5">
              <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-extrabold leading-tight text-ink">{bizName}</p>
              <p className="truncate text-[13px] font-medium capitalize text-muted">{branchName} · {user?.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMoreOpen(false)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label="Close"
          >
            <X size={21} />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-4 py-4" style={{ maxHeight: 'calc(80vh - 124px)' }}>
          {canUsePos && (
            <button
              type="button"
              onClick={() => { setMoreOpen(false); navigate('/checkout'); }}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-bold"
              style={{
                background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-dark))',
                color: 'var(--color-on-primary)',
              }}
            >
              <Plus size={19} strokeWidth={2.6} />
              New Sale — Open POS
            </button>
          )}

          {NAV.map(cat => {
            const visible = cat.items
              .map((item) => (item.submenu
                ? { ...item, submenu: item.submenu.filter(canSeeItem) }
                : item))
              .filter((item) => canSeeItem(item) && (!item.submenu || item.submenu.length > 0));
            if (!visible.length) return null;
            return (
              <div key={cat.title}>
                <p className="mb-2.5 px-1 text-[12px] font-extrabold uppercase tracking-[0.12em] text-muted">
                  {cat.title}
                </p>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {visible.map(({ to, icon, label, submenu }) => {
                    const entries = submenu || [{ to, icon, label }];
                    return entries.map(entry => {
                      const isActive = entry.to === '/checkout'
                        ? location.pathname === '/checkout'
                        : location.pathname.startsWith(entry.to);
                      return (
                        <button
                          key={entry.to}
                          type="button"
                          onClick={() => { setMoreOpen(false); navigate(entry.to); }}
                          className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl border p-3 text-center transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          style={{
                            background: isActive ? 'rgb(var(--color-primary-rgb) / 0.10)' : 'var(--color-surface-low)',
                            borderColor: isActive ? 'rgb(var(--color-primary-rgb) / 0.4)' : 'transparent',
                          }}
                        >
                          <span
                            className={`flex h-10 w-10 items-center justify-center rounded-xl ${isActive ? 'bg-primary text-on-primary' : ''}`}
                            style={isActive ? undefined : { background: 'var(--color-surface)', color: 'var(--color-ink)' }}
                          >
                            <NavIcon name={entry.icon} size={20} />
                          </span>
                          <span
                            className="w-full truncate text-[13px] font-bold leading-tight"
                            style={{ color: isActive ? 'var(--color-primary)' : 'var(--color-ink)' }}
                          >
                            {entry.label}
                          </span>
                        </button>
                      );
                    });
                  })}
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-3 border-t border-line pt-4 pb-2">
            <button
              type="button"
              onClick={() => { setMoreOpen(false); navigate('/profile'); }}
              className="flex min-w-0 items-center gap-3 text-left"
            >
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-primary text-[13px] font-extrabold text-on-primary">
                {initial}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-ink">{user?.name}</p>
                <p className="mt-0.5 truncate text-[13px] capitalize text-muted">{user?.role}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setMoreOpen(false); handleLogout(); }}
              className="flex flex-shrink-0 items-center gap-1.5 rounded-xl bg-red-50 px-4 py-2.5 text-[13px] font-bold text-red-700 transition-colors duration-150 hover:bg-red-100"
            >
              <LogOut size={17} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    </>
  );

  // ── Mobile off-canvas navigation drawer ────────────────────────────────────
  const closeMobileDrawer = () => setMobileSidebarOpen(false);

  const MobileDrawer = (
    <>
      <button
        type="button"
        aria-label="Close navigation menu"
        aria-hidden={!mobileOpen}
        tabIndex={mobileOpen ? 0 : -1}
        className={`lg:hidden fixed inset-0 z-[75] bg-black/50 backdrop-blur-sm transition-opacity duration-200 ${
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={closeMobileDrawer}
      />

      <aside
        id="mobile-navigation-drawer"
        role="dialog"
        aria-modal={mobileOpen ? 'true' : undefined}
        aria-label="Navigation menu"
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={`lg:hidden fixed inset-y-0 left-0 z-[80] flex w-[min(86vw,320px)] flex-col transition-transform duration-200 ease-out ${
          mobileOpen ? 'translate-x-0' : 'pointer-events-none -translate-x-full'
        }`}
        style={{
          background: 'var(--color-surface)',
          borderRight: '1px solid var(--color-line)',
          boxShadow: '12px 0 40px rgba(16,24,40,0.22)',
        }}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl border border-line p-1.5">
              <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-extrabold leading-tight tracking-tight text-ink">{bizName}</p>
              <p className="mt-0.5 truncate text-[12px] font-medium capitalize text-muted">{branchName} · {user?.role}</p>
            </div>
          </div>
          <button
            ref={drawerCloseRef}
            type="button"
            onClick={closeMobileDrawer}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label="Close navigation menu"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="no-scrollbar flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
          {canUsePos && (
            <button
              type="button"
              onClick={() => { closeMobileDrawer(); navigate('/checkout'); }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-bold transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2"
              style={{
                background: 'linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%)',
                color: 'var(--color-on-primary)',
              }}
            >
              <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
              New Sale — Open POS
            </button>
          )}

          {NAV.map((cat) => {
            const visible = cat.items
              .map((item) => (item.submenu
                ? { ...item, submenu: item.submenu.filter(canSeeItem) }
                : item))
              .filter((item) => canSeeItem(item) && (!item.submenu || item.submenu.length > 0));
            if (!visible.length) return null;
            return (
              <div key={cat.title}>
                <p className="mb-2 px-2 text-[11px] font-extrabold uppercase tracking-[0.12em] text-muted">
                  {cat.title}
                </p>
                <div className="space-y-1">
                  {visible.flatMap((entry) => entry.submenu || [entry]).map((entry) => (
                    <NavLink
                      key={`${cat.title}-${entry.to}`}
                      to={entry.to}
                      onClick={closeMobileDrawer}
                      className={({ isActive }) =>
                        `flex min-h-[44px] items-center gap-3 rounded-xl border border-transparent px-2.5 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                          isActive ? 'font-bold' : 'font-semibold text-ink/80 hover:bg-surface-low hover:text-ink'
                        }`
                      }
                      style={({ isActive }) => (isActive ? activeRowStyle : undefined)}
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg transition-colors ${
                              isActive ? 'bg-primary text-on-primary' : 'bg-surface-low text-muted'
                            }`}
                          >
                            <NavIcon name={entry.icon} size={17} strokeWidth={isActive ? 2.3 : 2} />
                          </span>
                          <span className="flex-1 truncate">{entry.label}</span>
                          {isActive && <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: 'var(--color-primary)' }} />}
                        </>
                      )}
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-line px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { closeMobileDrawer(); navigate('/profile'); }}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary text-[13px] font-extrabold text-on-primary">
                {initial}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-bold text-ink">{user?.name || 'User'}</span>
                <span className="mt-0.5 block truncate text-[12px] capitalize text-muted">{user?.role}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => { closeMobileDrawer(); handleLogout(); }}
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );

  return (
    <>
      {DesktopSidebar}
      {MobileDrawer}
      {MobileBottomNav}
      {MoreSheet}
    </>
  );
}
