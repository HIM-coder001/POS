import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, ChevronDown, LogOut, Moon, Plus, Search, Settings as SettingsIcon,
  Sun, UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const ALL_ROLES = ['admin', 'manager', 'cashier'];
const MANAGER_ROLES = ['admin', 'manager'];

const COMMANDS = [
  { group: 'Quick actions', label: 'New Sale', hint: 'Open the Point of Sale', icon: 'point_of_sale', to: '/checkout', keywords: 'pos sell checkout cart ring up sale', roles: ALL_ROLES },
  { group: 'Quick actions', label: 'Add Product', hint: 'Create a new catalogue item', icon: 'add_box', to: '/products', keywords: 'product item catalogue new stock', roles: MANAGER_ROLES },
  { group: 'Quick actions', label: 'View Low Stock', hint: 'Review items below reorder point', icon: 'inventory_2', to: '/inventory', keywords: 'low stock alerts reorder inventory', roles: MANAGER_ROLES },
  { group: 'Quick actions', label: 'Export Report', hint: 'Open reports and export sales data', icon: 'download', to: '/reports', keywords: 'report export csv analytics sales', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Dashboard', hint: 'Store overview and KPIs', icon: 'dashboard', to: '/dashboard', keywords: 'home overview kpi stats', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'POS', hint: 'Ring up a sale', icon: 'point_of_sale', to: '/checkout', keywords: 'checkout till sell', roles: ALL_ROLES },
  { group: 'Pages', label: 'Transactions', hint: 'Sales history and receipts', icon: 'receipt_long', to: '/transactions', keywords: 'sales receipts orders history', roles: ALL_ROLES },
  { group: 'Pages', label: 'Products', hint: 'Manage product catalogue', icon: 'inventory_2', to: '/products', keywords: 'catalogue items prices', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Inventory', hint: 'Stock levels and adjustments', icon: 'warehouse', to: '/inventory', keywords: 'stock warehouse low reorder', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Customers', hint: 'Customer directory and loyalty', icon: 'group', to: '/customers', keywords: 'clients loyalty people', roles: ALL_ROLES },
  { group: 'Pages', label: 'Purchases', hint: 'Purchase orders and receiving', icon: 'shopping_cart', to: '/purchases', keywords: 'purchase orders suppliers receiving', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Suppliers', hint: 'Supplier directory', icon: 'local_shipping', to: '/suppliers', keywords: 'vendors suppliers', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Reports', hint: 'Sales and inventory analytics', icon: 'analytics', to: '/reports', keywords: 'analytics export insights', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Payments', hint: 'Payment records', icon: 'payments', to: '/payments', keywords: 'mpesa cash card transactions', roles: ALL_ROLES },
  { group: 'Pages', label: 'Expenses', hint: 'Track operating expenses', icon: 'money_off', to: '/expenses', keywords: 'costs spending bills', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Profile', hint: 'Your account details', icon: 'account_circle', to: '/profile', keywords: 'account user me', roles: ALL_ROLES },
  { group: 'Pages', label: 'Plans', hint: 'Subscription and billing', icon: 'workspace_premium', to: '/plans', keywords: 'subscription billing plan', roles: ['admin'] },
  { group: 'Pages', label: 'Settings', hint: 'Workspace and store settings', icon: 'settings', to: '/settings', keywords: 'preferences store configuration', roles: MANAGER_ROLES },
];

export default function TopNav({
  title,
  subtitle,
  actions = [],
  lowStockCount,
  stockAlerts = [],
  alertsLoading = false,
  onQuickRestock,
}) {
  const { user, logout } = useAuth();
  const { mode, toggleMode } = useTheme();
  const navigate = useNavigate();

  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const searchInputRef = useRef(null);

  const role = user?.role || 'cashier';
  const hasStockData = lowStockCount !== undefined && lowStockCount !== null;
  const lowStockTotal = Number(lowStockCount || 0);
  const canManageSettings = MANAGER_ROLES.includes(role);
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);

  // ── Keyboard shortcuts ──────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuery('');
        setActiveIndex(0);
        setShowNotifs(false);
        setShowProfileMenu(false);
        setSearchOpen(true);
        return;
      }
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setShowNotifs(false);
        setShowProfileMenu(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    const handler = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) setShowNotifs(false);
      if (profileRef.current && !profileRef.current.contains(event.target)) setShowProfileMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!searchOpen) return undefined;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMMANDS.filter(command => {
      if (!command.roles.includes(role)) return false;
      if (!q) return true;
      return `${command.label} ${command.hint} ${command.keywords}`.toLowerCase().includes(q);
    });
  }, [query, role]);

  const openSearch = () => {
    setQuery('');
    setActiveIndex(0);
    setShowNotifs(false);
    setShowProfileMenu(false);
    setSearchOpen(true);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  const runCommand = (command) => {
    closeSearch();
    navigate(command.to);
  };

  const handleSearchKeyDown = (event) => {
    if (!filteredCommands.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(index => Math.min(index + 1, filteredCommands.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(index => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = filteredCommands[activeIndex] || filteredCommands[0];
      if (command) runCommand(command);
    }
  };

  const handleAlertClick = (product) => {
    setShowNotifs(false);
    if (onQuickRestock) onQuickRestock(product);
    else navigate('/inventory');
  };

  const handleLogout = () => {
    setShowProfileMenu(false);
    logout();
    navigate('/');
  };

  return (
    <>
      <header
        className="sticky top-0 z-40 w-full backdrop-blur-md"
        style={{
          background: 'rgba(var(--color-surface-rgb) / 0.92)',
          borderBottom: '1px solid var(--color-line)',
        }}
      >
        <div className="flex min-h-[60px] items-center justify-between gap-3 px-4 sm:min-h-[64px] sm:gap-4 sm:px-6 xl:px-10">

          {/* Title */}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-extrabold leading-tight tracking-tight text-ink sm:text-[20px]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-[12px] text-muted">{subtitle}</p>
            )}
          </div>

          {/* Right controls */}
          <div className="flex flex-shrink-0 items-center gap-1 sm:gap-1.5">

            {/* Global search trigger */}
            <button
              type="button"
              onClick={openSearch}
              className="hidden h-9 w-[200px] items-center gap-2 rounded-lg border border-line bg-surface-low/60 px-3 text-[13.5px] text-muted transition-colors duration-150 hover:border-primary/30 hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 md:flex lg:w-[260px]"
              aria-label="Search or jump to (Ctrl+K)"
            >
              <Search className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate text-left">Search or jump to…</span>
              <kbd className="hidden items-center rounded border border-line bg-surface px-1.5 py-0.5 text-[12px] font-bold leading-none text-muted lg:inline-flex">
                ⌘K
              </kbd>
            </button>
            <button
              type="button"
              onClick={openSearch}
              className="btn-icon md:hidden"
              aria-label="Search"
              title="Search (Ctrl+K)"
            >
              <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            {/* New Sale */}
            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3.5 text-[13.5px] font-bold text-on-primary transition-colors duration-150 hover:border-primary-dark hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2 sm:inline-flex"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Sale
            </button>

            {/* Online indicator */}
            <div className="mr-1 hidden items-center gap-1.5 rounded-full border border-line bg-surface-low/60 px-2.5 py-1.5 text-[12px] font-bold text-muted xl:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Online
            </div>

            {/* Notifications / low stock */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setShowNotifs(v => !v);
                  setShowProfileMenu(false);
                }}
                className="btn-icon relative"
                aria-label={lowStockTotal > 0 ? `Notifications, ${lowStockTotal} low stock alerts` : 'Notifications'}
                aria-haspopup="true"
                aria-expanded={showNotifs}
              >
                <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
                {lowStockTotal > 0 && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent ring-2 ring-surface" />
                )}
              </button>

              {showNotifs && (
                <div
                  className="absolute right-[-72px] top-full z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-[0_16px_40px_rgba(16,24,40,0.14)] animate-scale-in sm:right-0"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                    <span className="text-[14px] font-bold text-ink">Notifications</span>
                    {hasStockData && lowStockTotal > 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[12.5px] font-bold text-amber-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                        {lowStockTotal} low stock
                      </span>
                    ) : (
                      <span className="text-[12px] text-muted">Stock watch</span>
                    )}
                  </div>

                  {alertsLoading ? (
                    <div className="space-y-3 px-4 py-4">
                      {Array(3).fill(0).map((_, i) => (
                        <div key={i} className="flex items-center gap-3 animate-pulse">
                          <div className="h-2 w-2 rounded-full bg-surface-container" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3 w-32 rounded bg-surface-container" />
                            <div className="h-2.5 w-20 rounded bg-surface-container" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : stockAlerts.length > 0 ? (
                    <div className="max-h-[248px] overflow-y-auto py-1">
                      {stockAlerts.slice(0, 4).map(product => {
                        const outOfStock = product.stock === 0;
                        return (
                          <button
                            key={product._id}
                            type="button"
                            onClick={() => handleAlertClick(product)}
                            className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none"
                          >
                            <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${outOfStock ? 'bg-red-500' : 'bg-accent'}`} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px] font-semibold text-ink">{product.name}</span>
                              <span className="mt-0.5 block text-[12px] text-muted tabular-nums">
                                {outOfStock ? 'Out of stock' : `${product.stock} left`} · reorder at {product.reorderLevel ?? 0}
                              </span>
                            </span>
                            <span className={`mt-0.5 flex-shrink-0 rounded-full px-1.5 py-0.5 text-[12px] font-bold ${
                              outOfStock ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'
                            }`}>
                              {outOfStock ? 'Out' : 'Low'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 px-4 py-7 text-center">
                      <span className="material-symbols-outlined text-primary/70" style={{ fontSize: 26 }}>
                        {hasStockData && lowStockTotal === 0 ? 'check_circle' : 'notifications_none'}
                      </span>
                      <p className="text-[13.5px] font-semibold text-ink">
                        {hasStockData && lowStockTotal === 0 ? 'All stock levels look healthy.' : 'Nothing new right now.'}
                      </p>
                      {hasStockData && lowStockTotal > 0 && (
                        <p className="text-[12px] text-muted">{lowStockTotal} low stock item{lowStockTotal === 1 ? '' : 's'} need attention.</p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => { setShowNotifs(false); navigate('/inventory'); }}
                      className="flex-1 rounded-md px-2 py-1.5 text-[12.5px] font-bold text-primary transition-colors duration-150 hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                    >
                      View low stock
                    </button>
                    {onQuickRestock && stockAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleAlertClick(stockAlerts[0])}
                        className="flex-1 rounded-md bg-primary px-2 py-1.5 text-[12.5px] font-bold text-on-primary transition-colors duration-150 hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                      >
                        Quick restock
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Dark mode toggle */}
            <button
              type="button"
              onClick={toggleMode}
              className="btn-icon hidden sm:inline-flex"
              title={mode === 'dark' ? 'Light mode' : 'Dark mode'}
              aria-label={mode === 'dark' ? 'Use light theme' : 'Use dark theme'}
            >
              {mode === 'dark'
                ? <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
                : <Moon className="h-[18px] w-[18px]" aria-hidden="true" />}
            </button>

            {/* Extra actions */}
            {actions.length > 0 && (
              <div className="hidden items-center gap-2 md:flex">{actions}</div>
            )}

            {/* Profile menu */}
            <div className="relative ml-0.5 sm:ml-1" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(v => !v);
                  setShowNotifs(false);
                }}
                className="flex items-center gap-1 rounded-lg p-0.5 pr-0.5 transition-colors duration-150 hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 sm:pr-1.5"
                aria-label="Open profile menu"
                aria-haspopup="menu"
                aria-expanded={showProfileMenu}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-[13px] font-bold text-on-primary">
                  {user?.name?.[0]?.toUpperCase() || 'U'}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted sm:block" aria-hidden="true" />
              </button>

              {showProfileMenu && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-line bg-surface p-1.5 shadow-[0_16px_40px_rgba(16,24,40,0.14)] animate-scale-in"
                >
                  <div className="mb-1 border-b border-line px-2.5 py-2">
                    <p className="truncate text-[13.5px] font-bold text-ink">{user?.name || 'Account'}</p>
                    {user?.email && <p className="mt-0.5 truncate text-[12px] text-muted">{user.email}</p>}
                    <span className="mt-1.5 inline-flex rounded bg-tint px-1.5 py-0.5 text-[12px] font-bold uppercase tracking-wider text-primary">
                      {roleLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setShowProfileMenu(false); navigate('/profile'); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none"
                  >
                    <UserRound className="h-4 w-4 text-muted" aria-hidden="true" />
                    Profile
                  </button>
                  {canManageSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setShowProfileMenu(false); navigate('/settings'); }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none"
                    >
                      <SettingsIcon className="h-4 w-4 text-muted" aria-hidden="true" />
                      Settings
                    </button>
                  )}
                  <div className="my-1 border-t border-line" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-semibold text-red-700 transition-colors duration-150 hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline-none"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Global command search */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[2px]"
          onMouseDown={event => { if (event.target === event.currentTarget) closeSearch(); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
            className="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface shadow-[0_24px_64px_rgba(16,24,40,0.22)] animate-scale-in"
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search className="h-4 w-4 flex-shrink-0 text-muted" aria-hidden="true" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={event => { setQuery(event.target.value); setActiveIndex(0); }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search pages and actions…"
                aria-label="Search pages and actions"
                className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted/60"
              />
              <kbd className="flex-shrink-0 rounded border border-line bg-surface-low px-1.5 py-0.5 text-[12px] font-bold text-muted">
                Esc
              </kbd>
            </div>

            <div className="max-h-[340px] overflow-y-auto p-2">
              {filteredCommands.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-[14px] font-bold text-ink">No matches for “{query}”</p>
                  <p className="mt-1 text-[13px] text-muted">Try “sale”, “stock”, “report”, or “customer”.</p>
                </div>
              ) : (
                ['Quick actions', 'Pages'].map(group => {
                  const groupItems = filteredCommands.filter(command => command.group === group);
                  if (!groupItems.length) return null;
                  return (
                    <div key={group} className="mb-1.5 last:mb-0">
                      <p className="px-2 pb-1 pt-1.5 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">
                        {group}
                      </p>
                      <div className="space-y-0.5">
                        {groupItems.map(command => {
                          const index = filteredCommands.indexOf(command);
                          const active = index === activeIndex;
                          return (
                            <button
                              key={`${command.group}-${command.label}`}
                              type="button"
                              onMouseEnter={() => setActiveIndex(index)}
                              onClick={() => runCommand(command)}
                              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none ${
                                active ? 'bg-tint' : 'hover:bg-surface-low'
                              }`}
                            >
                              <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${
                                active ? 'bg-surface text-primary' : 'bg-surface-low text-muted'
                              }`}>
                                <span className="material-symbols-outlined" style={{ fontSize: 17 }}>{command.icon}</span>
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate text-[13.5px] font-bold ${active ? 'text-primary' : 'text-ink'}`}>
                                  {command.label}
                                </span>
                                <span className="block truncate text-[12px] text-muted">{command.hint}</span>
                              </span>
                              {active && (
                                <span className="material-symbols-outlined flex-shrink-0 text-primary/70" style={{ fontSize: 16 }}>
                                  subdirectory_arrow_left
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-low/60 px-3.5 py-2 text-[12px] text-muted">
              <span>↑↓ to navigate · Enter to open · Esc to close</span>
              <span className="font-bold text-primary">Duka</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
