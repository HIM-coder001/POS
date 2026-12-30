import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme, getBrandThemeStyle } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { EmptyState, ErrorBanner, KpiCard, SkeletonCard, SkeletonRows, StatusBadge } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

// ─────────────────────────────────────────────────────────────────────────────
// Constants & formatters
// ─────────────────────────────────────────────────────────────────────────────
const PM = {
  mpesa: { label: 'M-Pesa', icon: 'phone_android', color: '#087F5B' },
  cash:  { label: 'Cash',   icon: 'payments',       color: '#065F46' },
  card:  { label: 'Card',   icon: 'credit_card',    color: '#64748B' },
  split: { label: 'Split',  icon: 'call_split',     color: '#D97706' },
};

const STATUS_META = {
  completed:  { label: 'Completed', tone: 'success' },
  pending:    { label: 'Pending', tone: 'warning' },
  refunded:   { label: 'Refunded', tone: 'danger' },
  partially_refunded: { label: 'Partially refunded', tone: 'warning' },
};

const fmtKES = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;
const fmtShort = (n) => {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000)     return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
};
const fmtTrend = (value) => {
  const rounded = Math.round(Number(value) * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
};
const localDateStr = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const fmtTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' });
};
const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

// ─────────────────────────────────────────────────────────────────────────────
// Chart tooltip
// ─────────────────────────────────────────────────────────────────────────────
function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  const total = row.total ?? payload[0]?.value ?? 0;
  const isDate = typeof label === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(label);
  const heading = isDate
    ? new Date(`${label}T00:00:00`).toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' })
    : label;

  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
      <p className="text-[13px] font-semibold text-muted">{heading}</p>
      <p className="mt-0.5 text-[14px] font-extrabold tabular-nums text-ink">{fmtKES(total)}</p>
      {row.count != null && (
        <p className="mt-0.5 text-[13px] tabular-nums text-muted">
          {row.count} transaction{row.count === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Dashboard
// ─────────────────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();
  const { brandColor, mode = 'light' } = useTheme();
  const chartColor = useMemo(
    () => getBrandThemeStyle(brandColor, mode)['--color-primary'],
    [brandColor, mode],
  );
  const { user } = useAuth();

  // Chart timeframe state (7D comes from /dashboard; Today & 30D reuse /reports)
  const [range, setRange] = useState('7d');
  const [rangeSeries, setRangeSeries] = useState({});
  const [rangeLoading, setRangeLoading] = useState(false);
  const rangeRequest = useRef(0);

  // Quick Restock & Supplier Modal States
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [restockProduct, setRestockProduct] = useState(null);
  const [restockQty, setRestockQty] = useState(10);
  const [restockCost, setRestockCost] = useState(100);
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [restockLoading, setRestockLoading] = useState(false);
  // Quick Add Supplier inline state
  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [newSupplierEmail, setNewSupplierEmail] = useState('');
  const [addingSupplier, setAddingSupplier] = useState(false);

  const fetchDashboard = useCallback(() => {
    return api.get('/dashboard')
      .then(r => { setData(r.data); setLoadError(''); })
      .catch(err => setLoadError(getApiErrorMessage(err, 'Failed to load dashboard')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const selectRange = async (next, force = false) => {
    setRange(next);
    if (next === '7d' || (!force && rangeSeries[next])) return;

    const requestId = ++rangeRequest.current;
    setRangeLoading(true);
    try {
      const today = localDateStr();
      let series = [];

      if (next === 'today') {
        const { data: report } = await api.get('/reports', { params: { from: today, to: today } });
        const byHour = new Map((report?.peakHours || []).map(item => [Number(item._id), item]));
        series = Array.from({ length: 24 }, (_, hour) => ({
          label: `${String(hour).padStart(2, '0')}:00`,
          total: Number(byHour.get(hour)?.revenue || 0),
          count: Number(byHour.get(hour)?.count || 0),
        }));
      } else if (next === '30d') {
        const { data: rows } = await api.get('/reports/daily-sales', {
          params: { from: localDateStr(-29), to: today },
        });
        const list = Array.isArray(rows) ? rows : [];
        series = [...list].reverse().map(row => ({
          label: row._id,
          total: Number(row.totalRevenue || 0),
          count: Number(row.count || 0),
        }));
      }

      if (rangeRequest.current !== requestId) return;
      setRangeSeries(prev => ({ ...prev, [next]: series }));
    } catch {
      if (rangeRequest.current !== requestId) return;
      toast.error('Could not load that sales range');
      setRangeSeries(prev => ({ ...prev, [next]: [] }));
    } finally {
      if (rangeRequest.current === requestId) setRangeLoading(false);
    }
  };

  const openRestockModal = async (product = null) => {
    const target = product || data?.stockAlerts?.[0] || null;
    setRestockProduct(target);
    if (target) {
      const needed = Math.max(1, (target.reorderLevel || 10) - (target.stock || 0));
      setRestockQty(needed > 0 ? needed : 10);
      setRestockCost(target.costPrice || 100);
    }
    setRestockModalOpen(true);

    try {
      const { data: sups } = await api.get('/suppliers');
      const list = Array.isArray(sups) ? sups : [];
      setSuppliers(list);
      if (list.length > 0) {
        setSelectedSupplierId(prev => prev || list[0]._id);
      }
    } catch {
      // fallback if suppliers endpoint unavailable
    }
  };

  const handleCreateSupplier = async (e) => {
    e.preventDefault();
    if (!newSupplierName.trim()) return toast.error('Supplier name is required');
    setAddingSupplier(true);
    try {
      const { data: created } = await api.post('/suppliers', {
        name: newSupplierName.trim(),
        phone: newSupplierPhone.trim(),
        email: newSupplierEmail.trim(),
      });
      toast.success(`Supplier "${created.name}" created!`);
      setSuppliers(prev => [created, ...prev]);
      setSelectedSupplierId(created._id);
      setShowAddSupplier(false);
      setNewSupplierName('');
      setNewSupplierPhone('');
      setNewSupplierEmail('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create supplier');
    } finally {
      setAddingSupplier(false);
    }
  };

  const handleConfirmRestock = async (e) => {
    e.preventDefault();
    if (!restockProduct) return toast.error('Please select a product to restock');
    if (!selectedSupplierId) return toast.error('Please select or register a supplier');
    const qty = Number(restockQty);
    const cost = Number(restockCost);
    if (qty <= 0) return toast.error('Quantity must be at least 1');
    if (cost <= 0) return toast.error('Unit cost must be greater than 0');

    setRestockLoading(true);
    const totalCost = qty * cost;

    try {
      await api.post('/purchases', {
        supplier: selectedSupplierId,
        items: [{
          productId: restockProduct._id,
          productName: restockProduct.name,
          quantity: qty,
          unitCost: cost,
        }],
        purchaseDate: new Date().toISOString(),
        status: 'received',
        paymentStatus: 'paid',
        paidAmount: totalCost,
      });

      toast.success(`Restocked ${qty} units of ${restockProduct.name}`);
      setRestockModalOpen(false);
      fetchDashboard();
      if (range !== '7d') {
        setRangeSeries(prev => {
          const next = { ...prev };
          delete next[range];
          return next;
        });
        selectRange(range, true);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to process restock purchase');
    } finally {
      setRestockLoading(false);
    }
  };

  const kpis = data?.kpis || {};
  const actions = data?.actionsNeeded || {};
  const health = data?.businessHealth || {};
  const stockAlerts = data?.stockAlerts || [];
  const recentSales = data?.recentSales || [];
  const paymentMethods = data?.paymentMethodData || [];
  const categories = data?.categoryData || [];

  const pmTotal = paymentMethods.reduce((sum, item) => sum + Number(item.total || 0), 0);
  const categoryTotal = categories.reduce((sum, item) => sum + Number(item.total || 0), 0);
  const lowStockCount = Number(kpis.lowStockCount || 0);
  const alerts = Number(actions.lowStockCount || 0) + ((actions.totalSupplierLiability || 0) > 0 ? 1 : 0);

  const avgBasket = Number(kpis.todayOrders) > 0
    ? Number(kpis.todaySales || 0) / Number(kpis.todayOrders)
    : 0;
  const yesterdayAvgBasket = Number(kpis.yesterdayOrders) > 0
    ? Number(kpis.yesterdaySales || 0) / Number(kpis.yesterdayOrders)
    : 0;
  const avgBasketTrend = yesterdayAvgBasket > 0
    ? Math.round(((avgBasket - yesterdayAvgBasket) / yesterdayAvgBasket) * 1000) / 10
    : null;

  const repeatRate = Number(health.totalCustomers) > 0
    ? Math.round((Number(health.repeatCustomers || 0) / Number(health.totalCustomers)) * 100)
    : 0;

  const todayStr = new Date().toLocaleDateString('en-KE', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  const chartSeries = useMemo(() => {
    if (range === '7d') {
      return (data?.salesTrend || []).map(item => ({
        label: item._id,
        total: Number(item.total || 0),
        count: Number(item.count || 0),
      }));
    }
    return rangeSeries[range] || [];
  }, [range, data?.salesTrend, rangeSeries]);

  const chartLoading = loading || (range !== '7d' && rangeLoading);
  const chartTotal = chartSeries.reduce((sum, point) => sum + point.total, 0);
  const chartEmpty = !chartLoading && (chartSeries.length === 0 || chartSeries.every(point => point.total === 0));
  const chartTitle = range === 'today'
    ? 'Hourly revenue — today'
    : range === '30d'
      ? 'Daily revenue — last 30 days'
      : 'Daily revenue — last 7 days';
  const chartTotalLabel = range === 'today' ? 'today' : range === '30d' ? '30-day total' : '7-day total';

  const formatTick = (value) => {
    if (range === 'today') return value;
    const parsed = new Date(`${value}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return value;
    return range === '30d'
      ? parsed.toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })
      : parsed.toLocaleDateString('en-KE', { weekday: 'short' });
  };

  const quickActions = [
    { label: 'New Sale', icon: 'point_of_sale', to: '/checkout', primary: true },
    { label: 'Add Product', icon: 'add_box', to: '/products' },
    { label: 'View Low Stock', icon: 'inventory_2', to: '/inventory', alert: lowStockCount > 0 },
    { label: 'Export Report', icon: 'download', to: '/reports' },
  ];

  const healthTiles = [
    {
      label: 'MTD Revenue',
      value: fmtKES(kpis.mtdRevenue),
      note: kpis.mtdVsLastMonth != null ? `${fmtTrend(kpis.mtdVsLastMonth)} vs last month` : null,
      noteTone: kpis.mtdVsLastMonth > 0 ? 'up' : kpis.mtdVsLastMonth < 0 ? 'down' : 'flat',
    },
    {
      label: 'Gross Profit Today',
      value: fmtKES(kpis.todayProfit),
      note: kpis.profitVsYesterday != null ? `${fmtTrend(kpis.profitVsYesterday)} vs yesterday` : null,
      noteTone: kpis.profitVsYesterday > 0 ? 'up' : kpis.profitVsYesterday < 0 ? 'down' : 'flat',
    },
    { label: 'Net Profit MTD', value: fmtKES(health.netProfitMonth) },
    { label: 'Cash Due Today', value: fmtKES(health.todayCashDue) },
    { label: 'Purchases MTD', value: fmtKES(health.totalPurchases) },
    { label: 'Expenses MTD', value: fmtKES(health.totalExpenses) },
    { label: 'Total Customers', value: Number(health.totalCustomers || 0).toLocaleString('en-KE') },
    { label: 'Repeat Rate', value: `${repeatRate}%` },
  ];

  const firstName = user?.name?.split(' ')[0] || 'there';

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopNav
          title="Dashboard"
          subtitle={todayStr}
          lowStockCount={loading ? undefined : lowStockCount}
          stockAlerts={stockAlerts}
          alertsLoading={loading}
          onQuickRestock={openRestockModal}
        />

        <main className="flex-1 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
          <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-6 xl:px-10">

            {/* ── Greeting & quick actions ─────────────────────────────── */}
            <section className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <h1 className="text-[28px] font-extrabold leading-[1.1] tracking-tight text-ink sm:text-[34px]">
                  {greeting()}, {firstName}
                </h1>
                <p className="mt-1.5 text-[15px] text-muted">
                  Here's how your store is performing today.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {quickActions.map(action => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => navigate(action.to)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-[13.5px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1 ${
                      action.primary
                        ? 'border-primary bg-primary text-on-primary hover:border-primary-dark hover:bg-primary-dark'
                        : 'border-line bg-surface text-ink hover:border-primary/30 hover:bg-tint hover:text-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{action.icon}</span>
                    {action.label}
                    {action.alert && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-accent" />}
                  </button>
                ))}
              </div>
            </section>

            <ErrorBanner
              message={loadError}
              onRetry={fetchDashboard}
              onDismiss={() => setLoadError('')}
            />

            {/* ── KPI row ──────────────────────────────────────────────── */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Today's key metrics">
              <KpiCard
                label="Total Sales (Today)"
                value={fmtKES(kpis.todaySales)}
                icon="payments"
                trend={loading ? undefined : (kpis.todayVsYesterday ?? null)}
                loading={loading}
                onClick={() => navigate('/transactions')}
              />
              <KpiCard
                label="Transactions"
                value={Number(kpis.todayOrders || 0).toLocaleString('en-KE')}
                icon="receipt_long"
                trend={loading ? undefined : (kpis.ordersVsYesterday ?? null)}
                loading={loading}
                onClick={() => navigate('/transactions')}
              />
              <KpiCard
                label="Avg. Basket Size"
                value={fmtKES(Math.round(avgBasket))}
                icon="shopping_basket"
                trend={loading ? undefined : avgBasketTrend}
                loading={loading}
                onClick={() => navigate('/reports')}
              />
              <KpiCard
                label="Low Stock Alerts"
                value={lowStockCount.toLocaleString('en-KE')}
                icon="inventory_2"
                tone={lowStockCount > 0 ? 'warning' : 'success'}
                loading={loading}
                onClick={() => navigate('/inventory')}
              >
                {!loading && (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={lowStockCount > 0 ? 'warning' : 'success'}>
                      {lowStockCount > 0 ? 'Needs attention' : 'All stocked'}
                    </StatusBadge>
                    <span className="text-[13px] text-muted">at or below reorder point</span>
                  </div>
                )}
              </KpiCard>
            </section>

            {/* ── Sales overview + Payment breakdown ───────────────────── */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
              <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-3">
                <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Sales Overview</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">{chartTitle}</p>
                  </div>
                  <div className="flex flex-shrink-0 flex-wrap items-center gap-3">
                    <div className="inline-flex items-center rounded-lg border border-line bg-surface-low/70 p-0.5" role="group" aria-label="Chart timeframe">
                      {[['today', 'Today'], ['7d', '7D'], ['30d', '30D']].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => selectRange(key)}
                          aria-pressed={range === key}
                          className={`h-7 rounded-md px-2.5 text-[13px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 ${
                            range === key
                              ? 'bg-tint text-primary'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {!chartLoading && !chartEmpty && (
                      <div className="text-right">
                        <p className="text-[20px] font-extrabold leading-none tabular-nums text-ink">{fmtKES(chartTotal)}</p>
                        <p className="mt-1 text-[13px] text-muted">{chartTotalLabel}</p>
                      </div>
                    )}
                  </div>
                </div>

                {chartLoading ? (
                  <div className="h-[260px] px-5 pb-5 pt-5">
                    <SkeletonCard className="flex h-full items-end gap-2 bg-transparent p-0">
                      {Array(12).fill(0).map((_, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-t-md bg-surface-container"
                          style={{ height: `${20 + ((i * 37 + 11) % 62)}%` }}
                        />
                      ))}
                    </SkeletonCard>
                  </div>
                ) : chartEmpty ? (
                  <div className="flex h-[260px] items-center justify-center px-5">
                    <EmptyState
                      icon="show_chart"
                      title="No sales recorded"
                      message={range === 'today' ? 'Sales made today will appear here hour by hour.' : 'Completed sales for this period will appear here.'}
                    />
                  </div>
                ) : (
                  <div className="h-[260px] px-2 pb-3 pt-4 sm:px-3">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSeries} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="dukaSalesArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--color-tint)" stopOpacity={0.95} />
                            <stop offset="100%" stopColor="var(--color-tint)" stopOpacity={0.2} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="var(--color-line)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tickLine={false}
                          axisLine={false}
                          interval={range === '30d' ? 5 : range === 'today' ? 3 : 0}
                          minTickGap={12}
                          tick={{ fontSize: 14, fill: 'var(--color-muted)' }}
                          tickFormatter={formatTick}
                        />
                        <YAxis
                          tickLine={false}
                          axisLine={false}
                          width={46}
                          tick={{ fontSize: 14, fill: 'var(--color-muted)' }}
                          tickFormatter={fmtShort}
                        />
                        <Tooltip
                          content={<ChartTip />}
                          cursor={{ stroke: 'var(--color-line)', strokeWidth: 1 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="total"
                          stroke={chartColor}
                          strokeWidth={2.25}
                          fill="url(#dukaSalesArea)"
                          dot={chartSeries.length <= 7 ? { r: 3, fill: chartColor, strokeWidth: 0 } : false}
                          activeDot={{ r: 5, fill: chartColor, stroke: 'var(--color-surface)', strokeWidth: 2 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Payment methods + top categories */}
              <div className="rounded-xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Payment Methods</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">This month's breakdown</p>
                  </div>
                  {!loading && pmTotal > 0 && (
                    <span className="rounded-md bg-surface-low px-2 py-1 text-[13px] font-bold tabular-nums text-muted">
                      {fmtShort(pmTotal)}
                    </span>
                  )}
                </div>

                {loading ? (
                  <div className="mt-5 space-y-4">
                    {Array(3).fill(0).map((_, i) => (
                      <div key={i} className="animate-pulse space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="h-3 w-24 rounded bg-surface-container" />
                          <div className="h-3 w-8 rounded bg-surface-container" />
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-surface-container" />
                        <div className="h-2.5 w-32 rounded bg-surface-container" />
                      </div>
                    ))}
                  </div>
                ) : paymentMethods.length > 0 ? (
                  <div className="mt-5 space-y-4">
                    {paymentMethods.map(method => {
                      const meta = PM[method._id] || PM.cash;
                      const pct = pmTotal > 0 ? Math.round((Number(method.total || 0) / pmTotal) * 100) : 0;
                      return (
                        <div key={method._id}>
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-surface-low text-muted">
                                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{meta.icon}</span>
                              </span>
                              <span className="truncate text-[13.5px] font-semibold text-ink">{meta.label}</span>
                            </div>
                            <span className="flex-shrink-0 text-[13.5px] font-bold tabular-nums text-ink">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                            <div
                              className="h-full rounded-full transition-all duration-150"
                              style={{ width: `${pct}%`, background: meta.color }}
                            />
                          </div>
                          <p className="mt-1.5 text-[13px] tabular-nums text-muted">
                            {fmtKES(method.total)} · {method.count} sale{method.count === 1 ? '' : 's'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon="payments"
                    title="No payment data yet"
                    message="Payment totals will appear once sales are completed this month."
                  />
                )}

                {!loading && categories.length > 0 && (
                  <div className="mt-5 border-t border-line pt-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h4 className="text-[15px] font-bold text-ink">Top Categories</h4>
                      <span className="text-[13px] text-muted">Revenue share this month</span>
                    </div>
                    <div className="space-y-2.5">
                      {categories.slice(0, 5).map(category => {
                        const pct = categoryTotal > 0 ? Math.round((Number(category.total || 0) / categoryTotal) * 100) : 0;
                        return (
                          <div key={category._id} className="flex items-center gap-2.5">
                            <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{category._id}</span>
                            <div className="h-1 w-16 overflow-hidden rounded-full bg-surface-container sm:w-24">
                              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="w-8 flex-shrink-0 text-right text-[13px] font-bold tabular-nums text-ink">{pct}%</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* ── Recent transactions + Low stock ──────────────────────── */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
              {/* Recent transactions */}
              <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-3">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div>
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Recent Transactions</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">Latest completed sales</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/transactions')}
                    className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[13.5px] font-bold text-primary transition-colors duration-150 hover:bg-tint hover:text-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                  >
                    View all
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chevron_right</span>
                  </button>
                </div>

                <div className="max-h-[360px] overflow-auto">
                  <table className="tabular-nums w-full min-w-[540px] border-collapse text-left">
                    <thead className="table-head sticky top-0 z-10" style={{ backgroundColor: 'var(--color-surface-low)' }}>
                      <tr>
                        <th scope="col" className="px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Receipt</th>
                        <th scope="col" className="px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Customer</th>
                        <th scope="col" className="px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Method</th>
                        <th scope="col" className="hidden px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted md:table-cell">Time</th>
                        <th scope="col" className="px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Status</th>
                        <th scope="col" className="px-4 py-2.5 text-right text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Amount</th>
                        <th scope="col" className="w-10 px-3 py-2.5"><span className="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {loading ? (
                        <SkeletonRows count={5} cols={7} />
                      ) : recentSales.length === 0 ? (
                        <tr>
                          <td colSpan={7}>
                            <EmptyState
                              icon="receipt_long"
                              title="No transactions yet"
                              message="Completed sales will appear here as soon as you ring up your first order."
                              action={(
                                <button
                                  type="button"
                                  onClick={() => navigate('/checkout')}
                                  className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-[13.5px] font-bold text-on-primary transition-colors duration-150 hover:border-primary-dark hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                >
                                  <span className="material-symbols-outlined" style={{ fontSize: 15 }}>point_of_sale</span>
                                  Open POS
                                </button>
                              )}
                            />
                          </td>
                        </tr>
                      ) : recentSales.map(sale => {
                        const pm = PM[sale.paymentMethod] || PM.cash;
                        const status = STATUS_META[sale.status || 'completed'] || STATUS_META.completed;
                        return (
                          <tr key={sale._id} className="group transition-colors duration-150 hover:bg-surface-low/70">
                            <td className="whitespace-nowrap px-4 py-3">
                              <span className="font-mono tabular-nums text-[13px] font-semibold text-ink">{sale.receiptNumber || '—'}</span>
                            </td>
                            <td className="max-w-[190px] px-4 py-3">
                              <p className="truncate text-[13.5px] font-semibold text-ink">{sale.customerName || 'Walk-in Customer'}</p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span className="inline-flex items-center gap-1.5 text-[13.5px] text-muted">
                                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{pm.icon}</span>
                                {pm.label}
                              </span>
                            </td>
                            <td className="hidden whitespace-nowrap px-4 py-3 text-[13.5px] tabular-nums text-muted md:table-cell">
                              {fmtTime(sale.createdAt)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right text-[13.5px] font-bold tabular-nums text-ink">
                              {fmtKES(sale.grandTotal)}
                            </td>
                            <td className="px-3 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => navigate('/transactions')}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted opacity-100 transition-colors duration-150 hover:bg-tint hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                                title={`View ${sale.receiptNumber || 'transaction'}`}
                                aria-label={`View ${sale.receiptNumber || 'transaction'}`}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>open_in_new</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Low stock alerts */}
              <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-2">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="min-w-0">
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Low Stock Alerts</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">
                      <span className="tabular-nums">{loading ? 'Checking stock levels…' : `${lowStockCount} item${lowStockCount === 1 ? '' : 's'} at or below reorder point`}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/inventory')}
                    className="inline-flex h-8 flex-shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink transition-colors duration-150 hover:border-primary/30 hover:bg-tint hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                    title="View all inventory"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 15 }}>warehouse</span>
                    View all
                  </button>
                </div>

                <div className="max-h-[320px] overflow-auto">
                  <table className="tabular-nums w-full min-w-[320px] border-collapse text-left">
                    <thead className="table-head sticky top-0 z-10" style={{ backgroundColor: 'var(--color-surface-low)' }}>
                      <tr>
                        <th scope="col" className="px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Product</th>
                        <th scope="col" className="px-3 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Stock</th>
                        <th scope="col" className="px-3 py-2.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">Status</th>
                        <th scope="col" className="w-20 px-3 py-2.5"><span className="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {loading ? (
                        <SkeletonRows count={4} cols={4} />
                      ) : stockAlerts.length === 0 ? (
                        <tr>
                          <td colSpan={4}>
                            <EmptyState
                              icon="check_circle"
                              title="All items well stocked"
                              message="No products are currently below their reorder point."
                            />
                          </td>
                        </tr>
                      ) : stockAlerts.map(product => {
                        const outOfStock = product.stock === 0;
                        return (
                          <tr
                            key={product._id}
                            onClick={() => openRestockModal(product)}
                            className="group cursor-pointer transition-colors duration-150 hover:bg-surface-low/70"
                          >
                            <td className="max-w-[170px] px-4 py-3">
                              <p className="truncate text-[13.5px] font-semibold text-ink group-hover:text-primary">{product.name}</p>
                              <p className="mt-0.5 truncate text-[13px] text-muted">{product.category || 'Uncategorised'}</p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-[13.5px] font-bold tabular-nums text-ink">
                              {product.stock}
                              <span className="font-normal text-muted"> / {product.reorderLevel ?? 0}</span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <StatusBadge tone={outOfStock ? 'danger' : 'warning'}>
                                {outOfStock ? 'Out of stock' : 'Low stock'}
                              </StatusBadge>
                            </td>
                            <td className="px-3 py-3 text-right">
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); openRestockModal(product); }}
                                className="inline-flex h-7 items-center gap-0.5 rounded-md border border-line bg-surface px-2 text-[13px] font-bold text-primary transition-colors duration-150 hover:border-primary hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                                aria-label={`Restock ${product.name}`}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
                                Restock
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {!loading && stockAlerts.length > 0 && (
                  <div className="flex items-center gap-2 border-t border-line p-3">
                    <button
                      type="button"
                      onClick={() => openRestockModal(stockAlerts[0])}
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-[13.5px] font-bold text-on-primary transition-colors duration-150 hover:border-primary-dark hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add_shopping_cart</span>
                      Quick Restock
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/inventory')}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors duration-150 hover:border-primary/30 hover:bg-tint hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                      title="Open inventory"
                      aria-label="Open inventory"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>open_in_new</span>
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* ── Business health + Action needed ──────────────────────── */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
              <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-3">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div>
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Business Health</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">Key operating metrics</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/reports')}
                    className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[13.5px] font-bold text-primary transition-colors duration-150 hover:bg-tint hover:text-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                  >
                    Reports
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chevron_right</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
                  {loading
                    ? Array(8).fill(0).map((_, i) => (
                        <div key={i} className="animate-pulse bg-surface p-4">
                          <div className="h-2.5 w-20 rounded bg-surface-container" />
                          <div className="mt-3 h-5 w-28 rounded bg-surface-container" />
                          <div className="mt-2 h-2.5 w-16 rounded bg-surface-container" />
                        </div>
                      ))
                    : healthTiles.map(tile => (
                        <div key={tile.label} className="min-w-0 bg-surface p-4">
                          <p className="truncate text-[13px] font-semibold text-muted">{tile.label}</p>
                          <p className="mt-1.5 truncate text-[14px] font-extrabold leading-tight tabular-nums text-ink">{tile.value}</p>
                          {tile.note && (
                            <p className={`mt-1 truncate text-[13px] font-semibold tabular-nums ${
                              tile.noteTone === 'up'
                                ? 'text-primary'
                                : tile.noteTone === 'down'
                                  ? 'text-red-700'
                                  : 'text-muted'
                            }`}>
                              {tile.note}
                            </p>
                          )}
                        </div>
                      ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)] xl:col-span-2">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div>
                    <h3 className="text-[17px] font-bold tracking-tight text-ink">Action Needed</h3>
                    <p className="mt-0.5 text-[13.5px] text-muted">Needs your attention</p>
                  </div>
                  {!loading && (
                    <StatusBadge tone={alerts > 0 ? 'warning' : 'success'}>
                      {alerts} alert{alerts === 1 ? '' : 's'}
                    </StatusBadge>
                  )}
                </div>

                <div className="divide-y divide-line">
                  {[
                    {
                      path: '/inventory', icon: 'inventory_2', label: 'Low Stock',
                      desc: 'Below reorder point',
                      badge: loading ? null : String(actions.lowStockCount || 0),
                      bad: Number(actions.lowStockCount || 0) > 0,
                    },
                    {
                      path: '/purchases', icon: 'local_shipping', label: 'Supplier Liability',
                      desc: 'Unpaid balance',
                      badge: loading ? null : fmtKES(actions.totalSupplierLiability),
                      bad: Number(actions.totalSupplierLiability || 0) > 0,
                    },
                    {
                      path: '/expenses', icon: 'receipt', label: 'Expenses (30d)',
                      desc: 'Logged in last 30 days',
                      badge: loading ? null : String(actions.recentExpenseCount || 0),
                      bad: false,
                    },
                  ].map(item => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => navigate(item.path)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors duration-150 hover:bg-surface-low/70 focus-visible:bg-surface-low/70 focus-visible:outline-none"
                    >
                      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-low text-muted">
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{item.icon}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold text-ink">{item.label}</span>
                        <span className="mt-0.5 block truncate text-[13px] text-muted">{item.desc}</span>
                      </span>
                      {loading ? (
                        <span className="h-4 w-12 flex-shrink-0 animate-pulse rounded bg-surface-container" />
                      ) : (
                        <span className={`flex-shrink-0 text-[13.5px] font-bold tabular-nums ${item.bad ? 'text-amber-700' : 'text-primary'}`}>
                          {item.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </section>

          </div>
        </main>
      </div>

      {/* Quick Restock & Supplier Modal */}
      {restockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-[0_24px_64px_rgba(16,24,40,0.24)] animate-scale-in"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-tint text-primary">
                  <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>local_shipping</span>
                </div>
                <div>
                  <h3 className="text-[17px] font-extrabold tracking-tight text-ink">Quick Restock & Supplier Order</h3>
                  <p className="mt-0.5 text-[13px] text-muted">Replenish stock & record purchase order</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestockModalOpen(false)}
                className="btn-icon"
                aria-label="Close restock modal"
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>close</span>
              </button>
            </div>

            <form onSubmit={handleConfirmRestock} className="space-y-4">
              {/* Product Selection */}
              <div>
                <label className="mb-1.5 block text-[13.5px] font-bold uppercase tracking-wider text-muted">
                  Product to Restock
                </label>
                {data?.stockAlerts?.length > 1 ? (
                  <select
                    value={restockProduct?._id || ''}
                    onChange={(e) => {
                      const found = data.stockAlerts.find(x => x._id === e.target.value);
                      if (found) {
                        setRestockProduct(found);
                        const needed = Math.max(1, (found.reorderLevel || 10) - (found.stock || 0));
                        setRestockQty(needed > 0 ? needed : 10);
                        setRestockCost(found.costPrice || 100);
                      }
                    }}
                    className="input text-sm font-semibold"
                  >
                    {data.stockAlerts.map(p => (
                      <option key={p._id} value={p._id}>
                        {p.name} (Current: {p.stock} | Reorder: {p.reorderLevel})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-low p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">{restockProduct?.name || 'Selected Item'}</p>
                      <p className="mt-0.5 font-mono text-[13.5px] tabular-nums text-muted">
                        Current: {restockProduct?.stock ?? 0} units · Reorder level: {restockProduct?.reorderLevel ?? 10}
                      </p>
                    </div>
                    <StatusBadge tone="warning">Low Stock</StatusBadge>
                  </div>
                )}
              </div>

              {/* Quantity to Restock */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-[13.5px] font-bold uppercase tracking-wider text-muted">
                    Quantity to Order
                  </label>
                  <div className="flex gap-1">
                    {[5, 10, 20, 50].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRestockQty(n)}
                        className="rounded border border-line bg-surface-container px-2 py-0.5 text-[13px] font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-primary hover:text-on-primary"
                      >
                        +{n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRestockQty(q => Math.max(1, Number(q) - 1))}
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-line bg-surface-container text-lg font-bold text-ink transition-colors duration-150 hover:bg-surface-high"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockQty}
                    onChange={(e) => setRestockQty(Math.max(1, Number(e.target.value)))}
                    className="input text-center font-mono text-base font-bold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setRestockQty(q => Number(q) + 1)}
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-line bg-surface-container text-lg font-bold text-ink transition-colors duration-150 hover:bg-surface-high"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Unit Cost & Total Investment */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-[13.5px] font-bold uppercase tracking-wider text-muted">
                    Unit Cost (KES)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockCost}
                    onChange={(e) => setRestockCost(Math.max(0, Number(e.target.value)))}
                    className="input font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[13.5px] font-bold uppercase tracking-wider text-muted">
                    Total Investment
                  </label>
                  <div className="flex h-11 items-center justify-between rounded-lg border border-primary/20 bg-tint px-3">
                    <span className="text-[13px] font-bold text-primary">KES</span>
                    <span className="font-mono text-base font-extrabold tabular-nums text-primary">
                      {fmtKES(Number(restockQty) * Number(restockCost)).replace('KES ', '')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Supplier Selection */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-[13.5px] font-bold uppercase tracking-wider text-muted">
                    Supplier
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowAddSupplier(v => !v)}
                    className="flex items-center gap-1 rounded text-[13px] font-bold text-primary transition-colors duration-150 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>
                      {showAddSupplier ? 'close' : 'add'}
                    </span>
                    {showAddSupplier ? 'Cancel New Supplier' : 'Add New Supplier'}
                  </button>
                </div>

                {showAddSupplier ? (
                  <div className="space-y-2.5 rounded-lg border border-line bg-surface-low p-3.5 animate-scale-in">
                    <p className="text-[13px] font-bold text-ink">Quick Register Supplier</p>
                    <input
                      type="text"
                      placeholder="Supplier Name *"
                      value={newSupplierName}
                      onChange={(e) => setNewSupplierName(e.target.value)}
                      className="input h-9 text-[13.5px]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="tel"
                        placeholder="Phone Number"
                        value={newSupplierPhone}
                        onChange={(e) => setNewSupplierPhone(e.target.value)}
                        className="input h-9 text-[13.5px]"
                      />
                      <input
                        type="email"
                        placeholder="Email"
                        value={newSupplierEmail}
                        onChange={(e) => setNewSupplierEmail(e.target.value)}
                        className="input h-9 text-[13.5px]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={addingSupplier}
                      onClick={handleCreateSupplier}
                      className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-primary bg-primary text-[13.5px] font-bold text-on-primary transition-colors duration-150 hover:border-primary-dark hover:bg-primary-dark disabled:opacity-50"
                    >
                      {addingSupplier ? 'Creating…' : 'Save & Select Supplier'}
                    </button>
                  </div>
                ) : (
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    required
                    className="input text-sm font-semibold"
                  >
                    {suppliers.length === 0 ? (
                      <option value="">No suppliers found — click "Add New Supplier"</option>
                    ) : (
                      suppliers.map(s => (
                        <option key={s._id} value={s._id}>
                          {s.name} {s.phone ? `(${s.phone})` : ''}
                        </option>
                      ))
                    )}
                  </select>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setRestockModalOpen(false)}
                  className="btn-secondary px-4 py-2 text-[13.5px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restockLoading || !selectedSupplierId}
                  className="inline-flex items-center gap-2 rounded-lg border border-primary bg-primary px-5 py-2 text-[13.5px] font-bold text-on-primary transition-colors duration-150 hover:border-primary-dark hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1 disabled:opacity-50"
                >
                  {restockLoading ? (
                    'Processing…'
                  ) : (
                    <>
                      <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>check_circle</span>
                      Confirm & Restock Stock
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
