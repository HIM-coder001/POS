import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDown, ArrowUp, BarChart3, Bell, Building2, CalendarDays, ChevronDown, CircleDollarSign, Clock,
  CornerDownLeft, CreditCard, Crown, FileDown, Landmark, LayoutDashboard, Loader2,
  LogOut, Menu, MonitorSmartphone, Moon, Package, PackagePlus, Plus, QrCode, ReceiptText, Scissors, Search, Settings as SettingsIcon, Shirt,
  ShoppingBag, ShoppingCart, Sun, Truck, UserRound, Users, Warehouse, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import api from '../services/api';
import { cloudinaryThumb } from '../lib/image';
import { useMediaQuery } from '../hooks/useMediaQuery';
import SubscriptionNotice from './SubscriptionNotice';
import {
  setMobileSidebarOpen, toggleSidebarCollapsed, useSidebarState,
} from './sidebarStore';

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
  { group: 'Pages', label: 'Finance', hint: 'Cash reconciliation and register audit', icon: 'account_balance', to: '/finance', keywords: 'finance cash reconciliation register till drawer', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Payments', hint: 'Payment records', icon: 'payments', to: '/payments', keywords: 'mpesa cash card transactions', roles: ALL_ROLES },
  { group: 'Pages', label: 'Expenses', hint: 'Track operating expenses', icon: 'money_off', to: '/expenses', keywords: 'costs spending bills', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Profile', hint: 'Your account details', icon: 'account_circle', to: '/profile', keywords: 'account user me', roles: ALL_ROLES },
  { group: 'Pages', label: 'Branches', hint: 'Outlets and branch switching', icon: 'branches', to: '/branches', keywords: 'branch outlets locations switch', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Devices', hint: 'POS terminals and device pairing', icon: 'devices', to: '/devices', keywords: 'device terminal tablet pair heartbeat', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Appointments', hint: 'Salon booking diary and checkout', icon: 'calendar_days', to: '/services/appointments', keywords: 'appointment booking salon schedule client service', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Service Catalog', hint: 'Salon services, durations and pricing', icon: 'scissors', to: '/services/catalog', keywords: 'service catalog salon treatments prices', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Staff Schedules', hint: 'Stylist working hours', icon: 'schedule', to: '/services/staff', keywords: 'staff stylist schedule hours availability', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Serials & Warranty', hint: 'Serial/IMEI registry and warranty lookup', icon: 'qr_code', to: '/serials', keywords: 'serial imei warranty electronics device', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Variants & Sizes', hint: 'Product variants, prices and stock', icon: 'shirt', to: '/variants', keywords: 'variant size colour color style fashion sku barcode', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Wholesale Pricing & Credit', hint: 'Quantity price tiers and trade credit accounts', icon: 'truck', to: '/wholesale', keywords: 'wholesale tier price bulk credit account debt ledger', roles: MANAGER_ROLES },
  { group: 'Pages', label: 'Plans', hint: 'Subscription and billing', icon: 'workspace_premium', to: '/plans', keywords: 'subscription billing plan', roles: ['admin'] },
  { group: 'Pages', label: 'Settings', hint: 'Workspace and store settings', icon: 'settings', to: '/settings', keywords: 'preferences store configuration', roles: MANAGER_ROLES },
];

const PALETTE_FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const RECENT_SEARCH_KEY = 'duka_recent_searches';
const RECENT_SEARCH_LIMIT = 5;
const SEARCH_SUGGESTIONS = ['sale', 'stock', 'report', 'customer'];
const KBD_CLASS = 'inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-surface px-1 text-[10.5px] font-bold leading-none text-muted';

const COMMAND_ICONS = {
  point_of_sale: ShoppingCart,
  add_box: PackagePlus,
  inventory_2: Package,
  download: FileDown,
  dashboard: LayoutDashboard,
  receipt_long: ReceiptText,
  warehouse: Warehouse,
  group: Users,
  shopping_cart: ShoppingBag,
  local_shipping: Truck,
  analytics: BarChart3,
  account_balance: Landmark,
  payments: CreditCard,
  money_off: CircleDollarSign,
  account_circle: UserRound,
  branches: Building2,
  devices: MonitorSmartphone,
  calendar_days: CalendarDays,
  scissors: Scissors,
  schedule: Clock,
  qr_code: QrCode,
  shirt: Shirt,
  truck: Truck,
  workspace_premium: Crown,
  settings: SettingsIcon,
};

const kesFormatter = new Intl.NumberFormat('en-KE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatKes(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `KES ${kesFormatter.format(numeric)}` : '';
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return `${parts[0][0]}${parts[1]?.[0] || ''}`.toUpperCase();
}

function loadRecentSearches() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => typeof item === 'string' && item.trim()).slice(0, RECENT_SEARCH_LIMIT);
  } catch {
    return [];
  }
}

function HighlightMatch({ text, query }) {
  const value = String(text ?? '');
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return value;
  const index = value.toLowerCase().indexOf(needle);
  if (index === -1) return value;
  return (
    <>
      {value.slice(0, index)}
      <mark className="rounded-[3px] bg-accent/30 px-0.5 text-inherit">
        {value.slice(index, index + needle.length)}
      </mark>
      {value.slice(index + needle.length)}
    </>
  );
}

function ResultGlyph({ item, active }) {
  if (item.type === 'product' && item.data.image) {
    return (
      <span className={`h-9 w-9 flex-shrink-0 overflow-hidden rounded-xl border bg-surface-low ${
        active ? 'border-primary/30' : 'border-line'
      }`}>
        <img src={cloudinaryThumb(item.data.image, 96)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      </span>
    );
  }
  if (item.type === 'customer') {
    return (
      <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold ${
        active ? 'bg-primary text-on-primary' : 'bg-tint text-primary'
      }`}>
        {getInitials(item.data.name)}
      </span>
    );
  }
  const Icon = item.type === 'command'
    ? (COMMAND_ICONS[item.data.icon] || Search)
    : item.type === 'recent'
      ? Clock
      : Package;
  return (
    <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl transition-colors duration-100 ${
      active ? 'bg-primary text-on-primary' : 'bg-surface-low text-muted group-hover:text-ink'
    }`}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </span>
  );
}

function ResultMeta({ item, active }) {
  if (item.type === 'product') {
    const price = formatKes(item.data.price);
    const stock = Number(item.data.stock) || 0;
    const reorderLevel = Number(item.data.reorderLevel) || 0;
    const low = stock > 0 && stock <= reorderLevel;
    return (
      <span className="flex flex-shrink-0 flex-col items-end gap-0.5 pl-2 text-right">
        {price && (
          <span className={`font-mono text-[13px] font-bold tabular-nums ${active ? 'text-primary' : 'text-ink'}`}>
            {price}
          </span>
        )}
        {stock === 0 ? (
          <span className="text-[11px] font-bold text-red-600">Out of stock</span>
        ) : low ? (
          <span className="text-[11px] font-bold text-amber-700 tabular-nums">{stock} left · Low</span>
        ) : (
          <span className="text-[11px] font-medium text-muted tabular-nums">{stock} in stock</span>
        )}
      </span>
    );
  }
  if (item.type === 'customer') {
    const points = Number(item.data.loyaltyPoints) || 0;
    if (!points) return null;
    return (
      <span className="flex-shrink-0 rounded-full bg-surface-low px-2 py-0.5 text-[11px] font-bold text-muted tabular-nums">
        {points.toLocaleString()} pts
      </span>
    );
  }
  if (active) {
    return (
      <span className="hidden flex-shrink-0 items-center gap-1 rounded-lg border border-primary/25 bg-surface px-1.5 py-1 text-[11px] font-bold text-primary sm:inline-flex">
        <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
        Open
      </span>
    );
  }
  return null;
}

// ── Search overlay ────────────────────────────────────────────────────────────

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
  const location = useLocation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const { collapsed, mobileOpen } = useSidebarState();
  const menuOpen = isDesktop ? !collapsed : mobileOpen;
  const menuLabel = isDesktop
    ? (collapsed ? 'Expand sidebar' : 'Collapse sidebar')
    : (mobileOpen ? 'Close navigation menu' : 'Open navigation menu');

  const toggleNavigationMenu = () => {
    if (isDesktop) toggleSidebarCollapsed();
    else setMobileSidebarOpen(!mobileOpen);
  };

  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveResults, setLiveResults] = useState({ products: [], customers: [] });
  const [liveLoading, setLiveLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState(loadRecentSearches);
  const [focusTick, setFocusTick] = useState(0);
  const [selfAlerts, setSelfAlerts] = useState([]);
  const [selfLoaded, setSelfLoaded] = useState(false);

  const [isMac] = useState(() => {
    if (typeof navigator === 'undefined') return false;
    const probe = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
    return /Mac|iPhone|iPad|iPod/i.test(probe);
  });
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const searchInputRef = useRef(null);
  const paletteRef = useRef(null);
  const paletteListRef = useRef(null);
  const lastTriggerRef = useRef(null);
  const reqIdRef = useRef(0);
  const prevPathRef = useRef(location.pathname);

  const role = user?.role || 'cashier';
  const canFetchStock = user?.role === 'admin' || user?.role === 'manager';
  const shouldSelfFetchStock = lowStockCount === undefined && canFetchStock;
  const hasStockData = lowStockCount !== undefined && lowStockCount !== null;
  const effectiveAlerts = stockAlerts.length > 0 ? stockAlerts : selfAlerts;
  const lowStockTotal = Number(lowStockCount != null ? lowStockCount : selfAlerts.length) || 0;
  const effectiveAlertsLoading = alertsLoading || (shouldSelfFetchStock && !selfLoaded);
  const canManageSettings = MANAGER_ROLES.includes(role);
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);

  // ── Low-stock self fetch (when parent doesn't supply lowStockCount) ─────────
  useEffect(() => {
    if (!shouldSelfFetchStock) return undefined;
    let active = true;

    const fetchLowStock = () => {
      api.get('/products/low-stock')
        .then(({ data }) => {
          if (!active) return;
          const items = Array.isArray(data)
            ? data
            : Array.isArray(data?.products) ? data.products : [];
          setSelfAlerts(items);
          setSelfLoaded(true);
        })
        .catch(() => {
          if (active) setSelfLoaded(true);
        });
    };

    fetchLowStock();
    const interval = window.setInterval(fetchLowStock, 60000);
    window.addEventListener('focus', fetchLowStock);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', fetchLowStock);
    };
  }, [shouldSelfFetchStock]);

  const openSearch = useCallback((event) => {
    const trigger = event?.currentTarget || (typeof document !== 'undefined' ? document.activeElement : null);
    if (trigger && trigger !== document.body) lastTriggerRef.current = trigger;
    setQuery('');
    setActiveIndex(0);
    setShowNotifs(false);
    setShowProfileMenu(false);
    setSearchOpen(true);
  }, []);

  const closeSearch = useCallback(({ restoreFocus = false } = {}) => {
    setSearchOpen(false);
    setQuery('');
    if (restoreFocus && lastTriggerRef.current) {
      const target = lastTriggerRef.current;
      window.setTimeout(() => target?.isConnected !== false && target?.focus?.(), 0);
    }
  }, []);

  const saveRecentSearch = useCallback((term) => {
    const value = String(term || '').trim();
    if (value.length < 2) return;
    const next = [
      value,
      ...recentSearches.filter(item => item.toLowerCase() !== value.toLowerCase()),
    ].slice(0, RECENT_SEARCH_LIMIT);
    setRecentSearches(next);
    try {
      localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }, [recentSearches]);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCH_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // ── Global Ctrl/Cmd+K shortcut (toggles the palette) ────────────────────────
  useEffect(() => {
    const handler = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (searchOpen) closeSearch({ restoreFocus: true });
        else openSearch();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openSearch, closeSearch, searchOpen]);

  useEffect(() => {
    if (searchOpen) return undefined;
    const handler = (event) => {
      if (event.key === 'Escape') {
        setShowNotifs(false);
        setShowProfileMenu(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [searchOpen]);

  useEffect(() => {
    const handler = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) setShowNotifs(false);
      if (profileRef.current && !profileRef.current.contains(event.target)) setShowProfileMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Lock scroll & focus input while palette is open
  useEffect(() => {
    if (!searchOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
    };
  }, [searchOpen]);

  // Close palette on route change
  useEffect(() => {
    if (prevPathRef.current === location.pathname) return undefined;
    prevPathRef.current = location.pathname;
    const timer = window.setTimeout(() => {
      setSearchOpen(false);
      setQuery('');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMMANDS.filter(command => {
      if (!command.roles.includes(role)) return false;
      if (!q) return true;
      return `${command.label} ${command.hint} ${command.keywords}`.toLowerCase().includes(q);
    });
  }, [query, role]);

  // ── Debounced live search for products & customers ─────────────────────────
  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!searchOpen || trimmedQuery.length < 2) {
      const timer = window.setTimeout(() => {
        setLiveResults({ products: [], customers: [] });
        setLiveLoading(false);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(async () => {
      const reqId = ++reqIdRef.current;
      setLiveLoading(true);
      const [prodRes, custRes] = await Promise.all([
        api.get('/products', { params: { search: trimmedQuery, limit: 5 } }).catch(() => null),
        api.get('/customers', { params: { search: trimmedQuery, limit: 5 } }).catch(() => null),
      ]);
      if (reqIdRef.current !== reqId) return;
      const prodData = prodRes?.data;
      const custData = custRes?.data;
      const products = Array.isArray(prodData)
        ? prodData
        : Array.isArray(prodData?.products) ? prodData.products : [];
      const customers = Array.isArray(custData)
        ? custData
        : Array.isArray(custData?.customers) ? custData.customers : [];
      setLiveResults({ products: products.slice(0, 5), customers: customers.slice(0, 5) });
      setLiveLoading(false);
    }, 250);

    return () => {
      window.clearTimeout(timer);
      reqIdRef.current += 1;
    };
  }, [trimmedQuery, searchOpen]);

  const sections = useMemo(() => {
    const result = [];
    if (!trimmedQuery && recentSearches.length) {
      result.push({
        label: 'Recent searches',
        kind: 'recent',
        items: recentSearches.map(term => ({ key: `recent-${term}`, type: 'recent', data: term })),
      });
    }
    for (const group of ['Quick actions', 'Pages']) {
      const cmds = filteredCommands.filter(command => command.group === group);
      if (cmds.length) {
        result.push({
          label: group,
          items: cmds.map(command => ({ key: `cmd-${group}-${command.label}`, type: 'command', data: command })),
        });
      }
    }
    if (trimmedQuery.length >= 2) {
      if (liveResults.products.length) {
        result.push({
          label: 'Products',
          items: liveResults.products.map(p => ({ key: `prod-${p._id}`, type: 'product', data: p })),
        });
      }
      if (liveResults.customers.length) {
        result.push({
          label: 'Customers',
          items: liveResults.customers.map(c => ({ key: `cust-${c._id}`, type: 'customer', data: c })),
        });
      }
    }
    return result;
  }, [filteredCommands, trimmedQuery, liveResults, recentSearches]);

  const flatItems = useMemo(() => sections.flatMap(section => section.items), [sections]);
  const safeActiveIndex = flatItems.length ? Math.min(activeIndex, flatItems.length - 1) : 0;

  // Keep highlighted option visible
  useEffect(() => {
    if (!searchOpen) return;
    const activeEl = paletteListRef.current?.querySelector('[data-active="true"]');
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [safeActiveIndex, searchOpen, flatItems.length]);

  useEffect(() => {
    if (!searchOpen || focusTick === 0) return;
    searchInputRef.current?.focus();
  }, [focusTick, searchOpen]);

  const runItem = useCallback((item) => {
    if (!item) return;
    if (item.type === 'recent') {
      setQuery(item.data);
      setActiveIndex(0);
      setFocusTick(tick => tick + 1);
      return;
    }
    if (item.type === 'product' || item.type === 'customer') saveRecentSearch(trimmedQuery);
    setSearchOpen(false);
    setQuery('');
    if (item.type === 'command') navigate(item.data.to);
    else if (item.type === 'product') navigate(canManageSettings ? '/products' : '/checkout');
    else navigate('/customers');
  }, [canManageSettings, navigate, saveRecentSearch, trimmedQuery]);

  const handlePaletteKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      const panel = paletteRef.current;
      if (!panel) return;
      const focusables = Array.from(panel.querySelectorAll(PALETTE_FOCUSABLE))
        .filter(el => !el.hidden);
      if (!focusables.length) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (!flatItems.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex - 1 + flatItems.length) % flatItems.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runItem(flatItems[safeActiveIndex] || flatItems[0]);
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

  let flatCursor = -1;

  return (
    <>
      <header
        className="sticky top-0 z-40 w-full backdrop-blur-md"
        style={{
          background: 'rgba(var(--color-surface-rgb) / 0.92)',
          borderBottom: '1px solid var(--color-line)',
        }}
      >
        <div className="flex min-h-[68px] items-center justify-between gap-3 px-4 sm:min-h-[72px] sm:gap-4 sm:px-6 xl:px-8">

          {/* Menu toggle + title */}
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleNavigationMenu}
              className="btn-icon flex-shrink-0 focus-visible:ring-2 focus-visible:ring-primary/30"
              aria-label={menuLabel}
              aria-controls={isDesktop ? 'app-sidebar' : 'mobile-navigation-drawer'}
              aria-expanded={menuOpen}
              title={menuLabel}
            >
              <Menu className="h-[19px] w-[19px]" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[16px] font-extrabold leading-tight tracking-tight text-ink sm:text-[18px]">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-1 truncate text-[12px] font-medium text-muted">{subtitle}</p>
              )}
            </div>
          </div>

          {/* Right controls */}
          <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">

            {/* Global search trigger */}
            <button
              type="button"
              onClick={openSearch}
              className="group hidden h-11 w-[220px] items-center gap-2.5 rounded-2xl border border-line bg-surface-low/80 pl-3.5 pr-2 text-[13px] text-muted shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:border-primary/40 hover:bg-surface hover:text-ink hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 md:flex lg:w-[300px]"
              aria-label={`Search products, customers and pages (${shortcutLabel})`}
              aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
            >
              <Search className="h-[18px] w-[18px] flex-shrink-0 transition-colors group-hover:text-primary" aria-hidden="true" />
              <span className="flex-1 truncate text-left">Search products, customers…</span>
              <kbd className="hidden items-center rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-bold leading-none text-muted shadow-sm lg:inline-flex">
                {shortcutLabel}
              </kbd>
            </button>
            <button
              type="button"
              onClick={openSearch}
              className="btn-icon focus-visible:ring-2 focus-visible:ring-primary/30 md:hidden"
              aria-label={`Search (${shortcutLabel})`}
              aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
              title={`Search (${shortcutLabel})`}
            >
              <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            {/* New Sale */}
            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="hidden h-11 items-center gap-2 rounded-xl border border-primary bg-primary px-4 text-[13px] font-bold text-on-primary shadow-sm transition-all duration-150 hover:border-primary-dark hover:bg-primary-dark hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2 sm:inline-flex"
            >
              <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
              New Sale
            </button>

            {/* Online indicator */}
            <div className="mr-1 hidden items-center gap-2 rounded-full border border-line bg-surface-low/60 px-3 py-2 text-[13px] font-bold text-muted xl:flex">
              <span className="h-2 w-2 rounded-full bg-primary" />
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
                className="btn-icon relative focus-visible:ring-2 focus-visible:ring-primary/30"
                aria-label={lowStockTotal > 0 ? `Notifications, ${lowStockTotal} low stock alerts` : 'Notifications, no low stock alerts'}
                aria-haspopup="true"
                aria-expanded={showNotifs}
              >
                <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
                {lowStockTotal > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-extrabold leading-none text-[#1F2937] tabular-nums ring-2 ring-surface">
                    {lowStockTotal > 99 ? '99+' : lowStockTotal}
                  </span>
                )}
              </button>

              {showNotifs && (
                <div
                  className="absolute right-[-72px] top-full z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-line bg-surface animate-scale-in sm:right-0"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                    <span className="text-[13px] font-bold text-ink">Notifications</span>
                    {lowStockTotal > 0 || hasStockData ? (
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-bold tabular-nums ${
                        lowStockTotal > 0 ? 'bg-amber-50 text-amber-800' : 'bg-surface-low text-muted'
                      }`}>
                        {lowStockTotal > 0 && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                        {lowStockTotal} low stock
                      </span>
                    ) : (
                      <span className="text-[12px] text-muted">Stock watch</span>
                    )}
                  </div>

                  {effectiveAlertsLoading ? (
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
                  ) : effectiveAlerts.length > 0 ? (
                    <div className="max-h-[248px] overflow-y-auto py-1">
                      {effectiveAlerts.slice(0, 4).map(product => {
                        const outOfStock = product.stock === 0;
                        return (
                          <button
                            key={product._id}
                            type="button"
                            onClick={() => handleAlertClick(product)}
                            className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${outOfStock ? 'bg-red-500' : 'bg-accent'}`} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12px] font-semibold text-ink">{product.name}</span>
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
                        {lowStockTotal === 0 && (hasStockData || selfLoaded) ? 'check_circle' : 'notifications_none'}
                      </span>
                      <p className="text-[12px] font-semibold text-ink">
                        {lowStockTotal === 0 && (hasStockData || selfLoaded) ? 'All stock levels look healthy.' : 'Nothing new right now.'}
                      </p>
                    </div>
                  )}

                  <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => { setShowNotifs(false); navigate('/inventory'); }}
                      className="flex-1 rounded-md px-2 py-1.5 text-[12px] font-bold text-primary transition-colors duration-150 hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                    >
                      View low stock
                    </button>
                    {onQuickRestock && effectiveAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleAlertClick(effectiveAlerts[0])}
                        className="flex-1 rounded-md bg-primary px-2 py-1.5 text-[12px] font-bold text-on-primary transition-colors duration-150 hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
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
              className="btn-icon hidden focus-visible:ring-2 focus-visible:ring-primary/30 sm:inline-flex"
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
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-[13px] font-extrabold text-on-primary">
                  {user?.name?.[0]?.toUpperCase() || 'U'}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted sm:block" aria-hidden="true" />
              </button>

              {showProfileMenu && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-line bg-surface p-1.5 animate-scale-in"
                >
                  <div className="mb-1 border-b border-line px-2.5 py-2">
                    <p className="truncate text-[12px] font-bold text-ink">{user?.name || 'Account'}</p>
                    {user?.email && <p className="mt-0.5 truncate text-[12px] text-muted">{user.email}</p>}
                    <span className="mt-1.5 inline-flex rounded bg-tint px-1.5 py-0.5 text-[12px] font-bold uppercase tracking-wider text-primary">
                      {roleLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setShowProfileMenu(false); navigate('/profile'); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none"
                  >
                    <UserRound className="h-4 w-4 text-muted" aria-hidden="true" />
                    Profile
                  </button>
                  {canManageSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setShowProfileMenu(false); navigate('/settings'); }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-low focus-visible:bg-surface-low focus-visible:outline-none"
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
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] font-semibold text-red-700 transition-colors duration-150 hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline-none"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <SubscriptionNotice />
      </header>

      {/* Global command + live search */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-[#0B1F1A]/55 px-4 pt-[10vh] backdrop-blur-sm sm:pt-[12vh]"
          onMouseDown={event => { if (event.target === event.currentTarget) closeSearch(); }}
        >
          <div
            ref={paletteRef}
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
            onKeyDown={handlePaletteKeyDown}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_28px_80px_-16px_rgba(0,0,0,0.45)] animate-scale-in"
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
                <Search className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <input
                ref={searchInputRef}
                value={query}
                onChange={event => { setQuery(event.target.value); setActiveIndex(0); }}
                placeholder="Search products, customers, pages…"
                aria-label="Search products, customers, pages and actions"
                role="combobox"
                aria-expanded="true"
                aria-controls="global-search-listbox"
                aria-autocomplete="list"
                aria-activedescendant={flatItems[safeActiveIndex] ? `option-${flatItems[safeActiveIndex].key}` : undefined}
                className="h-11 min-w-0 flex-1 bg-transparent text-[14px] font-medium text-ink outline-none placeholder:text-muted/60"
              />
              {liveLoading && trimmedQuery.length >= 2 && (
                <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-primary" aria-hidden="true" />
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => { setQuery(''); setActiveIndex(0); searchInputRef.current?.focus(); }}
                  aria-label="Clear search"
                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-low hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <kbd className="hidden flex-shrink-0 items-center rounded-lg border border-line bg-surface-low px-2 py-1 text-[12px] font-bold text-muted sm:inline-flex">
                Esc
              </kbd>
            </div>

            <div ref={paletteListRef} id="global-search-listbox" role="listbox" aria-label="Search results" className="max-h-[min(420px,55vh)] overflow-y-auto p-2">
              {liveLoading && trimmedQuery.length >= 2 && (
                <div role="presentation" className="flex items-center gap-2.5 px-3 pb-2 pt-1 text-[13px] font-medium text-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                  Searching products and customers…
                </div>
              )}

              {flatItems.length === 0 ? (
                liveLoading && trimmedQuery.length >= 2 ? null : (
                  <div className="flex flex-col items-center px-6 py-10 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-tint">
                      <Search className="h-5 w-5 text-primary" aria-hidden="true" />
                    </div>
                    <p className="mt-3 text-[13px] font-bold text-ink">No matches for “{trimmedQuery}”</p>
                    <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-muted">
                      Check the spelling or try one of these searches.
                    </p>
                    <div className="mt-3.5 flex flex-wrap justify-center gap-1.5">
                      {SEARCH_SUGGESTIONS.map(term => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => { setQuery(term); setActiveIndex(0); searchInputRef.current?.focus(); }}
                          className="rounded-full border border-line bg-surface-low px-3 py-1 text-[12px] font-bold text-ink transition-colors hover:border-primary/40 hover:bg-tint hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                sections.map(section => (
                  <div key={section.label} className="mb-1.5 last:mb-0">
                    <div className="flex items-center justify-between px-2.5 pb-1.5 pt-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                        {section.label}
                        <span className="rounded-full bg-surface-low px-1.5 text-[11px] font-bold leading-[18px] text-muted tabular-nums">
                          {section.items.length}
                        </span>
                      </p>
                      {section.kind === 'recent' && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={event => event.preventDefault()}
                          onClick={clearRecentSearches}
                          className="rounded-md px-1.5 py-0.5 text-[12px] font-bold text-muted transition-colors hover:bg-surface-low hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      {section.items.map(item => {
                        flatCursor += 1;
                        const index = flatCursor;
                        const active = index === safeActiveIndex;
                        const titleText = item.type === 'command'
                          ? item.data.label
                          : item.type === 'recent'
                            ? item.data
                            : item.data.name || 'Untitled';
                        let subText = '';
                        if (item.type === 'command') {
                          subText = item.data.hint || '';
                        } else if (item.type === 'recent') {
                          subText = 'Search again';
                        } else if (item.type === 'product') {
                          const bits = [item.data.sku, item.data.category].filter(Boolean);
                          subText = bits.length ? bits.join(' · ') : 'Product';
                        } else if (item.type === 'customer') {
                          subText = item.data.phone || item.data.email || 'Customer';
                        }

                        return (
                          <div
                            key={item.key}
                            id={`option-${item.key}`}
                            role="option"
                            aria-selected={active}
                            data-active={active ? 'true' : 'false'}
                            onMouseEnter={() => setActiveIndex(index)}
                            onClick={() => runItem(item)}
                            className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors duration-100 ${
                              active
                                ? 'border-primary/25 bg-tint'
                                : 'border-transparent hover:bg-surface-low'
                            }`}
                          >
                            <ResultGlyph item={item} active={active} />
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate text-[13px] font-bold ${active ? 'text-primary' : 'text-ink'}`}>
                                <HighlightMatch text={titleText} query={item.type === 'recent' ? '' : trimmedQuery} />
                              </span>
                              {subText && (
                                <span className="mt-0.5 block truncate text-[12px] text-muted">{subText}</span>
                              )}
                            </span>
                            <ResultMeta item={item} active={active} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-low/70 px-4 py-2.5 text-[12px] text-muted">
              <div className="flex items-center gap-3.5">
                <span className="flex items-center gap-1">
                  <kbd className={KBD_CLASS}><ArrowUp className="h-3 w-3" aria-hidden="true" /></kbd>
                  <kbd className={KBD_CLASS}><ArrowDown className="h-3 w-3" aria-hidden="true" /></kbd>
                  <span className="ml-1">Navigate</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className={KBD_CLASS}><CornerDownLeft className="h-3 w-3" aria-hidden="true" /></kbd>
                  Open
                </span>
                <span className="hidden items-center gap-1.5 sm:flex">
                  <kbd className={KBD_CLASS}>Esc</kbd>
                  Close
                </span>
              </div>
              <span className="font-bold text-primary">Duka</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
