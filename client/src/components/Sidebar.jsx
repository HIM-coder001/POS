import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useTheme } from '../context/ThemeContext';
import { useState, useEffect } from 'react';
import api from '../services/api';
import { Activity, BarChart3, Boxes, ChevronDown, CircleUserRound, CreditCard, Grid2X2, LayoutDashboard, LogOut, Package, ReceiptText, Settings, ShoppingBag, ShoppingCart, Store, Truck, Users, Wallet, X } from 'lucide-react';

const ICONS = { dashboard: LayoutDashboard, point_of_sale: ShoppingBag, receipt_long: ReceiptText, inventory_2: Boxes, warehouse: Package, group: Users, shopping_cart: ShoppingCart, local_shipping: Truck, analytics: BarChart3, payments: CreditCard, money_off: Wallet, account_circle: CircleUserRound, workspace_premium: Activity, settings: Settings, grid_view: Grid2X2, storefront: Store, logout: LogOut, expand_more: ChevronDown, close: X };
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

// ─────────────────────────────────────────────────────────────────────────────
export default function Sidebar() {
  const { user, logout }       = useAuth();
  const { settings }           = useSettings();
  const { brandColor }         = useTheme();
  const navigate               = useNavigate();
  const location               = useLocation();

  const [bizName,       setBizName]       = useState('RetailEdge POS');
  const [purchasesOpen, setPurchasesOpen] = useState(false);
  const [moreOpen,      setMoreOpen]      = useState(false); // bottom-bar "More" sheet

  useEffect(() => {
    if (!user) return;
    api.get('/settings')
      .then(({ data }) => setBizName(data?.name || settings?.name || 'RetailEdge POS'))
      .catch(() => {});
  }, [user, settings?.name]);

  // Lock scroll when More sheet is open
  useEffect(() => {
    if (!moreOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [moreOpen]);

  // Close More sheet on route change
  useEffect(() => { setMoreOpen(false); }, [location.pathname]);

  const shouldExpandPurchases =
    location.pathname === '/purchases' || location.pathname === '/suppliers';

  const role       = user?.role ?? 'cashier';
  const bottomTabs = BOTTOM_TABS[role] ?? BOTTOM_TABS.cashier;

  // ── shared nav link classes ────────────────────────────────────────────────
  const linkBase     = 'relative flex items-center gap-3 px-3 py-2.5 mx-2 text-[13px] font-semibold rounded-xl transition-all duration-150 cursor-pointer w-[calc(100%-16px)]';
  const linkInactive = `${linkBase} text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40`;
  const linkActive   = `${linkBase} font-bold`;

  // ── Desktop sidebar ────────────────────────────────────────────────────────
  const DesktopSidebar = (
    <aside
      className="hidden lg:flex flex-col h-screen w-[272px] flex-shrink-0 sticky top-0 z-30 select-none"
      style={{
        background: 'var(--color-surface)',
        borderRight: '1px solid var(--color-line)',
      }}
    >
      {/* Brand Header */}
      <div className="flex items-center gap-3.5 px-5 py-4 border-b border-line/70">
        <div
          className="w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-sm transition-transform duration-200 hover:scale-105"
          style={{ background: `linear-gradient(135deg, ${brandColor}, ${brandColor}dd)` }}
        >
          <NavIcon name="storefront" className="text-white" size={20} strokeWidth={2.2} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-extrabold text-on-surface tracking-tight leading-tight truncate">{bizName}</p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <p className="text-[11px] font-medium text-on-surface-variant/70 truncate">{user?.branch || 'Main Branch'}</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto no-scrollbar py-3 space-y-4">
        {NAV.map(cat => {
          const visible = cat.items.filter(({ roles }) => !roles || roles.includes(role));
          if (!visible.length) return null;
          return (
            <div key={cat.title}>
              <p className="px-5 pb-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-on-surface-variant/50 select-none">
                {cat.title}
              </p>
              <div className="space-y-0.5">
                {visible.map(({ to, icon, label, submenu }) =>
                  submenu ? (
                    <div key={to}>
                      <button
                        type="button"
                        onClick={() => setPurchasesOpen(v => !v)}
                        className={`${linkBase} ${shouldExpandPurchases || purchasesOpen ? 'text-on-surface bg-surface-container-low/70' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'}`}
                      >
                        <NavIcon name={icon} size={20} />
                        <span className="flex-1 text-left">{label}</span>
                        <NavIcon name="expand_more" size={16} className={`text-on-surface-variant/50 transition-transform ${shouldExpandPurchases || purchasesOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {(shouldExpandPurchases || purchasesOpen) && (
                        <div className="ml-7 pl-3 space-y-0.5 my-1 border-l-2 border-line/50">
                          {submenu.map(item => (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              className={({ isActive }) =>
                                `flex items-center gap-2.5 px-3 py-2 mx-1 text-[12.5px] font-semibold rounded-xl cursor-pointer transition-all duration-150
                                 ${isActive ? 'font-bold' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'}`
                              }
                              style={({ isActive }) => isActive ? {
                                background: `${brandColor}14`,
                                color: brandColor,
                              } : {}}
                            >
                              {({ isActive }) => (
                                <>
                                  <NavIcon name={item.icon} size={17} style={{ color: isActive ? brandColor : undefined }} />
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
                      className={({ isActive }) => isActive ? linkActive : linkInactive}
                      style={({ isActive }) => isActive ? {
                        background: `${brandColor}14`,
                        color: brandColor,
                      } : {}}
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <span
                              className="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-5 rounded-r-full"
                              style={{ background: brandColor }}
                            />
                          )}
                          <NavIcon name={icon} size={20} style={{ color: isActive ? brandColor : undefined }} />
                          <span className="truncate">{label}</span>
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
      <div className="p-3 border-t border-line/70">
        <div className="flex items-center gap-3 p-2 rounded-xl bg-surface-container-low/40 hover:bg-surface-container-low transition-colors">
          <button
            type="button"
            onClick={() => navigate('/profile')}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-extrabold text-[13px] flex-shrink-0 shadow-sm hover:opacity-90 transition-opacity"
            style={{ background: brandColor }}
            title="View Profile"
          >
            {user?.name?.[0]?.toUpperCase() || 'U'}
          </button>
          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate('/profile')}>
            <p className="text-[13px] font-bold text-on-surface truncate leading-tight">{user?.name}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-black/[0.04] text-on-surface-variant/70">
                {user?.role}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { logout(); navigate('/'); }}
            className="p-2 rounded-lg text-on-surface-variant/50 hover:text-error hover:bg-red-500/10 transition-colors"
            title="Sign out"
            aria-label="Logout"
          >
            <NavIcon name="logout" size={18} />
          </button>
        </div>
      </div>
    </aside>
  );

  // ── Mobile / Tablet bottom nav bar ─────────────────────────────────────────
  const MobileBottomNav = (
    <nav
      className="lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around px-2 py-1.5 select-none"
      style={{
        background: 'rgba(var(--color-surface-rgb) / 0.94)',
        borderTop: '1px solid var(--color-line)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 4px)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        boxShadow: '0 -4px 20px rgba(0,0,0,0.06)',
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
          // Center Elevated FAB for POS
          return (
            <div key="pos-fab" className="flex items-center justify-center px-1">
              <button
                type="button"
                onClick={() => { setMoreOpen(false); navigate(tab.to); }}
                className="flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-14 -mt-5 rounded-2xl text-white transition-all duration-200 active:scale-90 hover:scale-105"
                style={{
                  background: `linear-gradient(135deg, ${brandColor}, ${brandColor}dd)`,
                  boxShadow: `0 6px 20px ${brandColor}55`,
                }}
                aria-label={tab.label}
              >
                <NavIcon name={tab.icon} size={24} strokeWidth={2.4} />
                <span className="text-[9.5px] font-bold tracking-tight leading-none mt-0.5">{tab.label}</span>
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
            className="flex-1 flex flex-col items-center justify-center py-1 gap-1 transition-all active:scale-95 min-w-0 min-h-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-xl"
            aria-label={tab.label}
          >
            {/* Active pill indicator */}
            <div
              className="flex items-center justify-center h-7 px-3 rounded-full transition-all duration-200"
              style={{
                background: highlighted ? `${brandColor}18` : 'transparent',
              }}
            >
              <NavIcon name={tab.icon} size={22} style={{ color: highlighted ? brandColor : 'var(--color-muted)' }} />
            </div>
            <span
              className="text-[10px] font-bold leading-none tracking-tight transition-colors duration-200"
              style={{
                color: highlighted ? brandColor : 'var(--color-muted)',
              }}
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
        className={`lg:hidden fixed left-0 right-0 z-[60] rounded-t-3xl overflow-hidden transition-transform duration-300 ease-out
          ${moreOpen ? 'translate-y-0' : 'translate-y-full'}`}
        style={{
          bottom: 'calc(58px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--color-surface)',
          boxShadow: '0 -10px 48px rgba(0,0,0,0.22)',
          maxHeight: '80vh',
        }}
      >
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1 cursor-grab" onClick={() => setMoreOpen(false)}>
          <div className="w-12 h-1.5 rounded-full bg-on-surface-variant/25" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-line/60">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0"
              style={{ background: `linear-gradient(135deg, ${brandColor}, ${brandColor}dd)` }}
            >
              <NavIcon name="storefront" className="text-white" size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-on-surface leading-tight truncate">{bizName}</p>
              <p className="text-[11px] font-medium text-on-surface-variant/65 truncate">{user?.branch || 'Main Branch'} · {user?.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMoreOpen(false)}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low transition-colors"
            aria-label="Close"
          >
            <NavIcon name="close" size={20} />
          </button>
        </div>

        {/* Nav grid */}
        <div className="overflow-y-auto px-4 py-4 space-y-4" style={{ maxHeight: 'calc(80vh - 120px)' }}>
          {NAV.map(cat => {
            const visible = cat.items.filter(({ roles }) => !roles || roles.includes(role));
            if (!visible.length) return null;
            return (
              <div key={cat.title}>
                <p className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-on-surface-variant/50 mb-2 px-1">
                  {cat.title}
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {visible.map(({ to, icon, label, submenu }) => {
                    if (submenu) {
                      return submenu.map(sub => {
                        const isActive = location.pathname === sub.to;
                        return (
                          <button
                            key={sub.to}
                            type="button"
                            onClick={() => { setMoreOpen(false); navigate(sub.to); }}
                            className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl transition-all duration-150 active:scale-95 text-center"
                            style={{
                              background: isActive ? `${brandColor}18` : 'var(--color-surface-low)',
                              border: isActive ? `1.5px solid ${brandColor}40` : '1px solid transparent',
                            }}
                          >
                            <span
                              className={`material-symbols-outlined ${isActive ? 'icon-fill' : ''}`}
                              style={{ fontSize: '22px', color: isActive ? brandColor : 'var(--color-muted)' }}
                            >
                              {sub.icon}
                            </span>
                            <span
                              className="text-[11px] font-bold leading-tight truncate w-full"
                              style={{ color: isActive ? brandColor : 'var(--color-ink)' }}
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
                        className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl transition-all duration-150 active:scale-95 text-center"
                        style={{
                          background: isActive ? `${brandColor}18` : 'var(--color-surface-low)',
                          border: isActive ? `1.5px solid ${brandColor}40` : '1px solid transparent',
                        }}
                      >
                        <span
                          className={`material-symbols-outlined ${isActive ? 'icon-fill' : ''}`}
                          style={{ fontSize: '22px', color: isActive ? brandColor : 'var(--color-muted)' }}
                        >
                          {icon}
                        </span>
                        <span
                          className="text-[11px] font-bold leading-tight truncate w-full"
                          style={{ color: isActive ? brandColor : 'var(--color-ink)' }}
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
          <div className="pt-3 border-t border-line/60 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => { setMoreOpen(false); navigate('/profile'); }}
              className="flex items-center gap-3 min-w-0 text-left hover:opacity-80 transition-opacity"
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-[13px] flex-shrink-0 shadow-sm"
                style={{ background: brandColor }}
              >
                {user?.name?.[0]?.toUpperCase() || 'U'}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-on-surface truncate">{user?.name}</p>
                <p className="text-[11px] text-on-surface-variant/60 capitalize mt-0.5">{user?.role}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { logout(); navigate('/'); }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-bold text-error bg-red-500/10 hover:bg-red-500/20 transition-colors shrink-0"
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




