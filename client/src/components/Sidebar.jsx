import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useState, useEffect } from 'react';
import api from '../services/api';
import {
  Activity, BarChart3, Boxes, ChevronDown, CircleUserRound, CreditCard, Grid2X2,
  Landmark, LayoutDashboard, LogOut, Package, PanelLeftClose, PanelLeftOpen, ReceiptText,
  Settings, ShoppingBag, ShoppingCart, Store, Truck, Users, Wallet, X,
} from 'lucide-react';

const ICONS = { dashboard: LayoutDashboard, point_of_sale: ShoppingBag, receipt_long: ReceiptText, inventory_2: Boxes, warehouse: Package, group: Users, shopping_cart: ShoppingCart, local_shipping: Truck, analytics: BarChart3, account_balance: Landmark, payments: CreditCard, money_off: Wallet, account_circle: CircleUserRound, workspace_premium: Activity, settings: Settings, grid_view: Grid2X2, storefront: Store, logout: LogOut, expand_more: ChevronDown, close: X };
function NavIcon({ name, ...props }) { const Icon = ICONS[name] || Activity; return <Icon aria-hidden="true" {...props} />; }

// ─────────────────────────────────────────────────────────────────────────────
// Nav structure
// ─────────────────────────────────────────────────────────────────────────────
const NAV = [
  {
    title: 'Main',
    items: [
      { to: '/dashboard',    icon: 'dashboard',     label: 'Dashboard',    roles: ['admin', 'manager'] },
      { to: '/checkout',     icon: 'point_of_sale', label: 'POS',          roles: ['admin', 'manager', 'cashier'] },
      { to: '/transactions', icon: 'receipt_long',  label: 'Transactions', roles: ['admin', 'manager', 'cashier'] },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { to: '/products',  icon: 'inventory_2', label: 'Products',  roles: ['admin', 'manager'] },
      { to: '/inventory', icon: 'warehouse',   label: 'Inventory', roles: ['admin', 'manager'] },
    ],
  },
  {
    title: 'People',
    items: [
      { to: '/customers', icon: 'group', label: 'Customers', roles: ['admin', 'manager', 'cashier'] },
      {
        to: '/purchases', icon: 'shopping_cart', label: 'Purchases', roles: ['admin', 'manager'],
        submenu: [
          { to: '/purchases', icon: 'shopping_cart',  label: 'Purchases' },
          { to: '/suppliers', icon: 'local_shipping', label: 'Suppliers'  },
        ],
      },
    ],
  },
  {
    title: 'Finance',
    items: [
      { to: '/finance',  icon: 'account_balance', label: 'Finance',  roles: ['admin', 'manager'] },
      { to: '/reports',  icon: 'analytics', label: 'Reports',  roles: ['admin', 'manager'] },
      { to: '/payments', icon: 'payments',  label: 'Payments', roles: ['admin', 'manager', 'cashier'] },
      { to: '/expenses', icon: 'money_off', label: 'Expenses', roles: ['admin', 'manager'] },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/profile',  icon: 'account_circle',    label: 'Profile',  roles: ['admin', 'manager', 'cashier'] },
      { to: '/plans',    icon: 'workspace_premium', label: 'Plans',    roles: ['admin'] },
      { to: '/settings', icon: 'settings',          label: 'Settings', roles: ['admin', 'manager'] },
    ],
  },
];

// Bottom bar tabs — per role
const BOTTOM_TABS = {
  admin:   [
    { to: '/dashboard',    icon: 'dashboard',     label: 'Home'     },
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales'    },
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true },
    { to: '/customers',    icon: 'group',         label: 'Customers'},
    { to: '__more__',      icon: 'grid_view',     label: 'More'     },
  ],
  manager: [
    { to: '/dashboard',    icon: 'dashboard',     label: 'Home'     },
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales'    },
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true },
    { to: '/customers',    icon: 'group',         label: 'Customers'},
    { to: '__more__',      icon: 'grid_view',     label: 'More'     },
  ],
  cashier: [
    { to: '/transactions', icon: 'receipt_long',  label: 'Sales'    },
    { to: '/customers',    icon: 'group',         label: 'Customers'},
    { to: '/checkout',     icon: 'point_of_sale', label: 'POS', primary: true },
    { to: '/payments',     icon: 'payments',      label: 'Payments' },
    { to: '__more__',      icon: 'grid_view',     label: 'More'     },
  ],
};

const COLLAPSE_KEY = 'duka_sidebar_collapsed';

// ─────────────────────────────────────────────────────────────────────────────
export default function Sidebar() {
  const { user, logout } = useAuth();
  const { settings }     = useSettings();
  const navigate         = useNavigate();
  const location         = useLocation();

  const [bizName,       setBizName]       = useState('Duka POS');
  const [purchasesOpen, setPurchasesOpen] = useState(false);
  const [moreOpen,      setMoreOpen]      = useState(false); // bottom-bar "More" sheet
  const [collapsed,     setCollapsed]     = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!user) return;
    api.get('/settings')
      .then(({ data }) => setBizName(data?.name || settings?.name || 'Duka POS'))
      .catch(() => {});
  }, [user, settings?.name]);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  }, [collapsed]);

  // Lock scroll when More sheet is open
  useEffect(() => {
    if (!moreOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [moreOpen]);

  const shouldExpandPurchases =
    location.pathname === '/purchases' || location.pathname === '/suppliers';

  const role       = user?.role ?? 'cashier';
  const bottomTabs = BOTTOM_TABS[role] ?? BOTTOM_TABS.cashier;
  const initial    = user?.name?.[0]?.toUpperCase() || 'U';

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  // ── shared nav link classes ────────────────────────────────────────────────
  const linkBase = `relative flex items-center ${collapsed ? 'justify-center' : 'gap-3'} px-3 py-2.5 mx-2 w-[calc(100%-16px)] text-[14px] font-semibold rounded-lg transition-colors duration-150 cursor-pointer`;
  const linkInactive = `${linkBase} text-muted hover:bg-surface-low hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25`;
  const linkActive = `${linkBase} font-bold`;
  const activeStyle = { background: 'var(--color-tint)', color: 'var(--color-primary)' };

  const ActiveBar = () => (
    <span
      className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full"
      style={{ background: 'var(--color-primary)' }}
    />
  );

  // ── Desktop sidebar ────────────────────────────────────────────────────────
  const DesktopSidebar = (
    <aside
      className={`hidden lg:flex flex-col h-screen flex-shrink-0 sticky top-0 z-30 select-none transition-[width] duration-200 ease-out ${
        collapsed ? 'w-[76px]' : 'w-[264px]'
      }`}
      style={{
        background: 'var(--color-surface)',
        borderRight: '1px solid var(--color-line)',
      }}
    >
      {/* Brand Header */}
      <div className={`flex items-center border-b border-line ${collapsed ? 'flex-col gap-2 px-2 py-3' : 'gap-3 px-4 py-4'}`}>
        {collapsed ? (
          <>
            <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-9 w-9 flex-shrink-0" />
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-low hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen size={16} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-9 w-9 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-extrabold leading-tight tracking-tight text-ink">{bizName}</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                <p className="truncate text-[12px] font-medium text-muted">{user?.branch || 'Main Branch'}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-low hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Navigation */}
      <nav className={`no-scrollbar flex-1 overflow-y-auto ${collapsed ? 'space-y-2 px-0 py-3' : 'space-y-4 py-3'}`}>
        {NAV.map((cat, catIndex) => {
          const visible = cat.items.filter(({ roles }) => !roles || roles.includes(role));
          if (!visible.length) return null;
          return (
            <div key={cat.title}>
              {collapsed ? (
                catIndex > 0 && <div className="mx-4 mb-2 border-t border-line" />
              ) : (
                <p className="px-4 pb-1.5 text-[12px] font-extrabold uppercase tracking-[0.14em] text-muted/80 select-none">
                  {cat.title}
                </p>
              )}
              <div className="space-y-1">
                {visible.map(({ to, icon, label, submenu }) =>
                  submenu ? (
                    <div key={to}>
                      <button
                        type="button"
                        onClick={() => {
                          if (collapsed) {
                            navigate('/purchases');
                          } else {
                            setPurchasesOpen(v => !v);
                          }
                        }}
                        className={`${linkBase} ${shouldExpandPurchases || (!collapsed && purchasesOpen) ? 'font-bold' : 'text-muted hover:bg-surface-low hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25'}`}
                        style={shouldExpandPurchases || (!collapsed && purchasesOpen) ? activeStyle : undefined}
                        title={collapsed ? label : undefined}
                        aria-label={collapsed ? label : undefined}
                        aria-expanded={collapsed ? undefined : (shouldExpandPurchases || purchasesOpen)}
                      >
                        {(shouldExpandPurchases || (!collapsed && purchasesOpen)) && <ActiveBar />}
                        <NavIcon name={icon} size={20} style={{ color: shouldExpandPurchases || (!collapsed && purchasesOpen) ? 'var(--color-primary)' : undefined }} />
                        {!collapsed && (
                          <>
                            <span className="flex-1 text-left">{label}</span>
                            <NavIcon name="expand_more" size={16} className={`text-muted transition-transform duration-150 ${shouldExpandPurchases || purchasesOpen ? 'rotate-180' : ''}`} />
                          </>
                        )}
                      </button>
                      {!collapsed && (shouldExpandPurchases || purchasesOpen) && (
                        <div className="my-1 ml-7 space-y-1 border-l border-line pl-3">
                          {submenu.map(item => (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              className={({ isActive }) =>
                                `mx-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-semibold cursor-pointer transition-colors duration-150
                                 ${isActive ? 'font-bold' : 'text-muted hover:bg-surface-low hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25'}`
                              }
                              style={({ isActive }) => isActive ? activeStyle : undefined}
                            >
                              {({ isActive }) => (
                                <>
                                  <NavIcon name={item.icon} size={17} style={{ color: isActive ? 'var(--color-primary)' : undefined }} />
                                  <span>{item.label}</span>
                                </>
                              )}
                            </NavLink>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <NavLink
                      key={to}
                      to={to}
                      title={collapsed ? label : undefined}
                      aria-label={collapsed ? label : undefined}
                      className={({ isActive }) => isActive ? linkActive : linkInactive}
                      style={({ isActive }) => isActive ? activeStyle : undefined}
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && <ActiveBar />}
                          <NavIcon name={icon} size={20} style={{ color: isActive ? 'var(--color-primary)' : undefined }} />
                          {!collapsed && <span className="truncate">{label}</span>}
                        </>
                      )}
                    </NavLink>
                  )
                )}
              </div>
            </div>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className={`border-t border-line ${collapsed ? 'p-2' : 'p-3'}`}>
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-[13px] font-extrabold text-on-primary transition-colors duration-150 hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title={`${user?.name || 'Profile'} — view profile`}
              aria-label="View profile"
            >
              {initial}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title="Sign out"
              aria-label="Sign out"
            >
              <NavIcon name="logout" size={16} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-lg p-1.5 transition-colors duration-150 hover:bg-surface-low">
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-[13px] font-extrabold text-on-primary transition-colors duration-150 hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title="View profile"
              aria-label="View profile"
            >
              {initial}
            </button>
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="min-w-0 flex-1 text-left focus-visible:outline-none"
            >
              <p className="truncate text-[13.5px] font-bold leading-tight text-ink">{user?.name}</p>
              <span className="mt-0.5 inline-flex rounded bg-tint px-1.5 py-0.5 text-[11.5px] font-bold uppercase tracking-wider text-primary">
                {user?.role}
              </span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              title="Sign out"
              aria-label="Sign out"
            >
              <NavIcon name="logout" size={17} />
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
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 4px)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
      }}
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
                className="flex h-12 w-12 -mt-5 flex-col items-center justify-center rounded-xl text-on-primary transition-all duration-150 active:scale-95 hover:opacity-95 sm:h-14 sm:w-14"
                style={{
                  background: 'var(--color-primary)',
                  boxShadow: '0 4px 12px rgba(16,24,40,0.16)',
                }}
                aria-label={tab.label}
              >
                <NavIcon name={tab.icon} size={23} strokeWidth={2.3} />
                <span className="mt-0.5 text-[11.5px] font-bold leading-none tracking-tight">{tab.label}</span>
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
            className="flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1 transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
            aria-label={tab.label}
          >
            <div
              className="flex h-7 items-center justify-center rounded-full px-3 transition-colors duration-150"
              style={{ background: highlighted ? 'var(--color-tint)' : 'transparent' }}
            >
              <NavIcon name={tab.icon} size={21} style={{ color: highlighted ? 'var(--color-primary)' : 'var(--color-muted)' }} />
            </div>
            <span
              className="text-[11.5px] font-bold leading-none tracking-tight transition-colors duration-150"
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
      {/* Backdrop */}
      {moreOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="lg:hidden fixed inset-0 z-[55] bg-black/50 backdrop-blur-sm transition-opacity"
          onClick={() => setMoreOpen(false)}
        />
      )}

      {/* Sheet */}
      <div
        className={`lg:hidden fixed left-0 right-0 z-[60] rounded-t-2xl overflow-hidden transition-transform duration-300 ease-out
          ${moreOpen ? 'translate-y-0' : 'translate-y-full'}`}
        style={{
          bottom: 'calc(58px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--color-surface)',
          borderTop: '1px solid var(--color-line)',
          boxShadow: '0 -8px 32px rgba(16,24,40,0.16)',
          maxHeight: '80vh',
        }}
      >
        {/* Handle */}
        <div className="flex justify-center pb-1 pt-3 cursor-grab" onClick={() => setMoreOpen(false)}>
          <div className="h-1.5 w-12 rounded-full bg-muted/30" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/logo-mark.svg" alt="Duka" className="duka-logo h-10 w-10 flex-shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-extrabold leading-tight text-ink">{bizName}</p>
              <p className="truncate text-[12px] font-medium text-muted">{user?.branch || 'Main Branch'} · {user?.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMoreOpen(false)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
            aria-label="Close"
          >
            <NavIcon name="close" size={20} />
          </button>
        </div>

        {/* Nav grid */}
        <div className="space-y-4 overflow-y-auto px-4 py-4" style={{ maxHeight: 'calc(80vh - 120px)' }}>
          {NAV.map(cat => {
            const visible = cat.items.filter(({ roles }) => !roles || roles.includes(role));
            if (!visible.length) return null;
            return (
              <div key={cat.title}>
                <p className="mb-2 px-1 text-[12px] font-extrabold uppercase tracking-[0.14em] text-muted/80">
                  {cat.title}
                </p>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {visible.map(({ to, icon, label, submenu }) => {
                    if (submenu) {
                      return submenu.map(sub => {
                        const isActive = location.pathname === sub.to;
                        return (
                          <button
                            key={sub.to}
                            type="button"
                            onClick={() => { setMoreOpen(false); navigate(sub.to); }}
                            className="flex flex-col items-center justify-center gap-1.5 rounded-xl p-3 text-center transition-colors duration-150 active:scale-95"
                            style={{
                              background: isActive ? 'var(--color-tint)' : 'var(--color-surface-low)',
                              border: isActive ? '1px solid var(--color-primary)' : '1px solid transparent',
                            }}
                          >
                            <span
                              className={`material-symbols-outlined ${isActive ? 'icon-fill' : ''}`}
                              style={{ fontSize: '22px', color: isActive ? 'var(--color-primary)' : 'var(--color-muted)' }}
                            >
                              {sub.icon}
                            </span>
                            <span
                              className="w-full truncate text-[12px] font-bold leading-tight"
                              style={{ color: isActive ? 'var(--color-primary)' : 'var(--color-ink)' }}
                            >
                              {sub.label}
                            </span>
                          </button>
                        );
                      });
                    }

                    const isActive = to === '/checkout'
                      ? location.pathname === '/checkout'
                      : location.pathname.startsWith(to);

                    return (
                      <button
                        key={to}
                        type="button"
                        onClick={() => { setMoreOpen(false); navigate(to); }}
                        className="flex flex-col items-center justify-center gap-1.5 rounded-xl p-3 text-center transition-colors duration-150 active:scale-95"
                        style={{
                          background: isActive ? 'var(--color-tint)' : 'var(--color-surface-low)',
                          border: isActive ? '1px solid var(--color-primary)' : '1px solid transparent',
                        }}
                      >
                        <span
                          className={`material-symbols-outlined ${isActive ? 'icon-fill' : ''}`}
                          style={{ fontSize: '22px', color: isActive ? 'var(--color-primary)' : 'var(--color-muted)' }}
                        >
                          {icon}
                        </span>
                        <span
                          className="w-full truncate text-[12px] font-bold leading-tight"
                          style={{ color: isActive ? 'var(--color-primary)' : 'var(--color-ink)' }}
                        >
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* User Account Row */}
          <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => { setMoreOpen(false); navigate('/profile'); }}
              className="flex min-w-0 items-center gap-3 text-left transition-opacity hover:opacity-80"
            >
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-[14px] font-extrabold text-on-primary">
                {initial}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold text-ink">{user?.name}</p>
                <p className="mt-0.5 truncate text-[12px] capitalize text-muted">{user?.role}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setMoreOpen(false); handleLogout(); }}
              className="flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-red-50 px-3.5 py-2 text-[13px] font-bold text-red-700 transition-colors duration-150 hover:bg-red-100"
            >
              <NavIcon name="logout" size={16} />
              Sign out
            </button>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <>
      {DesktopSidebar}
      {MobileBottomNav}
      {MoreSheet}
      {/* Spacer so page content isn't hidden behind bottom nav on mobile/tablet */}
      <div
        className="lg:hidden fixed bottom-0 left-0 right-0 pointer-events-none"
        style={{ height: 'calc(60px + env(safe-area-inset-bottom, 0px))' }}
      />
    </>
  );
}
