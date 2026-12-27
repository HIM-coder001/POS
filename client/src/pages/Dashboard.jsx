import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getBrandThemeStyle, useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import api from '../services/api';
import toast from 'react-hot-toast';
import {
  XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area,
} from 'recharts';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const PM = {
  mpesa: { label: 'M-Pesa', icon: 'phone_android', color: '#10b981', light: '#d1fae5', dark: '#065f46' },
  cash:  { label: 'Cash',   icon: 'payments',       color: '#3b82f6', light: '#dbeafe', dark: '#1e40af' },
  card:  { label: 'Card',   icon: 'credit_card',    color: '#8b5cf6', light: '#ede9fe', dark: '#5b21b6' },
  split: { label: 'Split',  icon: 'call_split',     color: '#f59e0b', light: '#fef3c7', dark: '#92400e' },
};

const fmtKES   = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;
const fmtShort = (n) => {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000)     return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return { text: 'Good morning', emoji: '☀️' };
  if (h < 17) return { text: 'Good afternoon', emoji: '👋' };
  return { text: 'Good evening', emoji: '🌙' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Micro-components
// ─────────────────────────────────────────────────────────────────────────────
const Sk = ({ h = 'h-4', w = 'w-full', r = 'rounded-lg' }) => (
  <div className={`${h} ${w} ${r} bg-white/30 animate-pulse`} />
);

const SkDark = ({ h = 'h-4', w = 'w-full' }) => (
  <div className={`${h} ${w} rounded-lg bg-black/[0.06] animate-pulse`} />
);

function Delta({ pct, suffix = 'vs yesterday' }) {
  if (pct == null) return <p className="text-[11px] text-white/50 mt-1">No prior data</p>;
  const up = pct >= 0, flat = pct === 0;
  return (
    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
      <span className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded-full
        ${flat ? 'bg-white/20 text-white/80' : up ? 'bg-emerald-400/20 text-emerald-200' : 'bg-red-400/20 text-red-200'}`}>
        {!flat && <span className="material-symbols-outlined" style={{ fontSize: 11 }}>{up ? 'trending_up' : 'trending_down'}</span>}
        {flat ? '—' : `${up ? '+' : ''}${pct}%`}
      </span>
      <span className="text-[11px] text-white/50">{suffix}</span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Gradient KPI card
// ─────────────────────────────────────────────────────────────────────────────
function KpiCard({ label, value, pct, suffix, icon, gradient, loading, children, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative overflow-hidden rounded-2xl p-4 sm:p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 w-full backdrop-blur-md border border-white/20 group cursor-pointer"
      style={{ background: gradient }}
    >
      {/* decorative circles */}
      <div className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-white/[0.08] transition-transform duration-300 group-hover:scale-110" />
      <div className="pointer-events-none absolute -bottom-8 right-10 h-20 w-20 rounded-full bg-white/[0.05]" />

      <div className="relative">
        <div className="flex items-center justify-between mb-3.5">
          <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center transition-transform duration-200 group-hover:scale-105 shadow-sm">
            <span className="material-symbols-outlined icon-fill text-white" style={{ fontSize: 20 }}>{icon}</span>
          </div>
          <span className="material-symbols-outlined text-white/40 group-hover:text-white/80 transition-colors" style={{ fontSize: 16 }}>arrow_outward</span>
        </div>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/75 mb-1.5">{label}</p>
        {loading ? (
          <div className="space-y-2"><Sk h="h-8" w="w-32" /><Sk h="h-3" w="w-20" /></div>
        ) : (
          <>
            <p className="text-[22px] sm:text-[26px] font-extrabold text-white leading-tight tracking-tight truncate">{value}</p>
            {children ?? <Delta pct={pct} suffix={suffix} />}
          </>
        )}
      </div>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Chart tooltip
// ─────────────────────────────────────────────────────────────────────────────
const Tip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#1a2332] rounded-xl px-3.5 py-2.5 shadow-2xl border border-white/10">
      <p className="text-[11px] font-semibold text-white/60 mb-1">
        {new Date(label).toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' })}
      </p>
      <p className="text-[14px] font-extrabold text-white">KES {Number(payload[0]?.value || 0).toLocaleString('en-KE')}</p>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Dashboard
// ─────────────────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate   = useNavigate();
  const { brandColor } = useTheme();
  const { user }   = useAuth();
  const brandStyle = getBrandThemeStyle(brandColor);
  const { text: greetText, emoji: greetEmoji } = greeting();

  const pieColors = useMemo(() => [brandColor, '#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444'], [brandColor]);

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

  const fetchDashboard = () => {
    return api.get('/dashboard')
      .then(r => setData(r.data))
      .catch(() => toast.error('Failed to load dashboard'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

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

      toast.success(`🎉 Restocked ${qty} units of ${restockProduct.name}!`);
      setRestockModalOpen(false);
      fetchDashboard();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to process restock purchase');
    } finally {
      setRestockLoading(false);
    }
  };

  const kpis    = data?.kpis           || {};
  const actions = data?.actionsNeeded  || {};
  const health  = data?.businessHealth || {};
  const pmTotal = (data?.paymentMethodData || []).reduce((s, x) => s + x.total, 0);
  const alerts  = (actions.lowStockCount || 0) + ((actions.totalSupplierLiability || 0) > 0 ? 1 : 0);
  const todayStr = new Date().toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Dashboard" subtitle={todayStr} />

        <main className="flex-1 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">

          {/* ── HERO ──────────────────────────────────────────────────────── */}
          <div
            className="relative overflow-hidden px-4 sm:px-6 xl:px-10 pt-6 sm:pt-8 pb-8 sm:pb-10"
            style={{ background: `linear-gradient(135deg, ${brandColor} 0%, ${brandColor}ee 55%, ${brandColor}aa 100%)` }}
          >
            {/* background shapes */}
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-white/[0.07]" />
              <div className="absolute right-40 bottom-[-60px] w-56 h-56 rounded-full bg-white/[0.05]" />
              <div className="absolute left-1/3 top-0 w-px h-full bg-white/[0.05]" />
            </div>

            {/* greeting row */}
            <div className="relative flex flex-col sm:flex-row sm:items-end gap-4 sm:justify-between mb-6 sm:mb-8">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <p className="text-white/70 text-[11px] font-extrabold uppercase tracking-[0.16em]">{todayStr}</p>
                </div>
                <h1 className="text-[24px] sm:text-[32px] font-extrabold text-white tracking-tight leading-tight">
                  {greetText}, {user?.name?.split(' ')[0] || 'there'} {greetEmoji}
                </h1>
                <p className="text-white/70 text-[13px] mt-1 font-medium">Here's what's happening with your business today.</p>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                {!loading && alerts > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/inventory')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[12px] font-bold transition-all backdrop-blur-sm border border-white/20 active:scale-95"
                  >
                    <span className="material-symbols-outlined icon-fill text-amber-300" style={{ fontSize: 16 }}>warning</span>
                    {alerts} alert{alerts !== 1 ? 's' : ''}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/checkout')}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white font-extrabold text-[13px] shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                  style={{ color: brandColor }}
                >
                  <span className="material-symbols-outlined icon-fill" style={{ fontSize: 18 }}>point_of_sale</span>
                  Open POS
                </button>
              </div>
            </div>

            {/* ── KPI cards inside hero ── */}
            <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <KpiCard
                label="Today's Revenue"
                value={loading ? '—' : fmtKES(kpis.todaySales)}
                pct={kpis.todayVsYesterday}
                suffix="vs yesterday"
                icon="payments"
                loading={loading}
                onClick={() => navigate('/transactions')}
                gradient="linear-gradient(135deg,rgba(255,255,255,0.18),rgba(255,255,255,0.08))"
              />
              <KpiCard
                label="Month Revenue"
                value={loading ? '—' : fmtKES(kpis.mtdRevenue)}
                pct={kpis.mtdVsLastMonth}
                suffix="vs last month"
                icon="account_balance_wallet"
                loading={loading}
                onClick={() => navigate('/reports')}
                gradient="linear-gradient(135deg,rgba(255,255,255,0.14),rgba(255,255,255,0.06))"
              />
              <KpiCard
                label="Today's Profit"
                value={loading ? '—' : fmtKES(kpis.todayProfit)}
                pct={kpis.profitVsYesterday}
                suffix="vs yesterday"
                icon="trending_up"
                loading={loading}
                onClick={() => navigate('/finance')}
                gradient="linear-gradient(135deg,rgba(255,255,255,0.14),rgba(255,255,255,0.06))"
              />
              <KpiCard
                label="Low Stock Items"
                value={loading ? '—' : String(kpis.lowStockCount ?? 0)}
                icon="inventory_2"
                loading={loading}
                onClick={() => navigate('/inventory')}
                gradient="linear-gradient(135deg,rgba(255,255,255,0.14),rgba(255,255,255,0.06))"
              >
                {!loading && (
                  <div className="flex items-center gap-1.5 mt-2">
                    <span className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-full
                      ${kpis.lowStockCount > 0 ? 'bg-red-400/25 text-red-200' : 'bg-emerald-400/20 text-emerald-200'}`}>
                      <span className="material-symbols-outlined icon-fill" style={{ fontSize: 12 }}>
                        {kpis.lowStockCount > 0 ? 'warning' : 'check_circle'}
                      </span>
                      {kpis.lowStockCount > 0 ? 'Needs attention' : 'All stocked'}
                    </span>
                  </div>
                )}
              </KpiCard>
            </div>
          </div>

          {/* ── BODY ──────────────────────────────────────────────────────── */}
          <div className="px-4 sm:px-6 xl:px-10 py-6 space-y-6 pb-28 lg:pb-10">

            {/* Quick actions */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { icon: 'point_of_sale', label: 'POS', desc: 'New sale', color: brandColor, path: '/checkout' },
                { icon: 'analytics',     label: 'Reports',   desc: 'Analytics',     color: '#8b5cf6', path: '/reports' },
                { icon: 'warehouse',     label: 'Inventory', desc: 'Stock levels',  color: '#f59e0b', path: '/inventory' },
                { icon: 'group',         label: 'Customers', desc: 'Customer list', color: '#3b82f6', path: '/customers' },
              ].map(q => (
                <button key={q.path} onClick={() => navigate(q.path)}
                  className="card flex items-center gap-3 p-3.5 sm:p-4 text-left hover:shadow-card-hover hover:-translate-y-0.5 transition-all duration-200 group">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-110"
                    style={{ background: `${q.color}18` }}>
                    <span className="material-symbols-outlined icon-fill" style={{ fontSize: 20, color: q.color }}>{q.icon}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-on-surface truncate">{q.label}</p>
                    <p className="text-[11px] text-on-surface-variant/55 truncate">{q.desc}</p>
                  </div>
                  <span className="material-symbols-outlined text-on-surface-variant/20 ml-auto shrink-0 group-hover:text-on-surface-variant/50 transition-colors" style={{ fontSize: 16 }}>chevron_right</span>
                </button>
              ))}
            </div>

            {/* Main grid */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">

              {/* ── LEFT 2/3 ── */}
              <div className="xl:col-span-2 space-y-5">

                {/* Revenue chart */}
                <div className="card overflow-hidden">
                  <div className="px-5 pt-5 pb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-on-surface">Revenue Trend</h3>
                      <p className="text-[12px] text-on-surface-variant/55 mt-0.5">Daily revenue — last 7 days</p>
                    </div>
                    {!loading && data?.salesTrend?.length > 0 && (
                      <div className="shrink-0 text-right">
                        <p className="text-[15px] font-bold text-on-surface">
                          {fmtKES(data.salesTrend.reduce((s, d) => s + d.total, 0))}
                        </p>
                        <p className="text-[11px] text-on-surface-variant/50">7-day total</p>
                      </div>
                    )}
                  </div>

                  {loading ? (
                    <div className="h-[220px] flex items-end gap-1.5 px-5 pb-5">
                      {Array(7).fill(0).map((_, i) => (
                        <div key={i} className="flex-1 rounded-t-xl animate-pulse"
                          style={{ height: `${22 + ((i * 37 + 11) % 60)}%`, background: `${brandColor}25` }} />
                      ))}
                    </div>
                  ) : data?.salesTrend?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={220}>
                      <AreaChart data={data.salesTrend} margin={{ top: 4, right: 20, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%"   stopColor={brandColor} stopOpacity={0.22} />
                            <stop offset="100%" stopColor={brandColor} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="_id" tickLine={false} axisLine={false}
                          tick={{ fontSize: 11, fill: 'rgba(102,115,111,0.75)' }}
                          tickFormatter={v => new Date(v).toLocaleDateString('en-KE', { weekday: 'short' })} />
                        <YAxis tickLine={false} axisLine={false} width={44}
                          tick={{ fontSize: 11, fill: 'rgba(102,115,111,0.75)' }}
                          tickFormatter={fmtShort} />
                        <Tooltip content={<Tip />} cursor={{ stroke: `${brandColor}30`, strokeWidth: 1 }} />
                        <Area dataKey="total" stroke={brandColor} strokeWidth={2.5}
                          fill="url(#g1)"
                          dot={{ fill: brandColor, r: 3.5, strokeWidth: 0 }}
                          activeDot={{ r: 5.5, fill: brandColor, strokeWidth: 2, stroke: 'white' }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-[220px] flex flex-col items-center justify-center gap-2 text-on-surface-variant/25 px-5">
                      <span className="material-symbols-outlined" style={{ fontSize: 48 }}>show_chart</span>
                      <p className="text-[13px]">No sales data this week</p>
                    </div>
                  )}
                </div>

                {/* Health metrics — 3×2 mini stat tiles */}
                <div>
                  <h3 className="text-[14px] font-bold text-on-surface-variant/60 uppercase tracking-[0.1em] mb-3">Business Health</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      { icon: 'account_balance',  color: brandColor,   label: 'Cash Due Today',  val: loading ? null : fmtKES(health.todayCashDue),        big: true },
                      { icon: 'trending_up',       color: Number(health.netProfitMonth||0)>=0?'#10b981':'#ef4444', label: 'Net Profit MTD', val: loading ? null : fmtKES(health.netProfitMonth), big: true },
                      { icon: 'receipt_long',      color: '#8b5cf6',   label: "Today's Orders",  val: loading ? null : fmtShort(kpis.todayOrders) },
                      { icon: 'shopping_cart',     color: '#f59e0b',   label: 'Purchases MTD',   val: loading ? null : fmtKES(health.totalPurchases) },
                      { icon: 'money_off',         color: '#ef4444',   label: 'Expenses MTD',    val: loading ? null : fmtKES(health.totalExpenses) },
                      { icon: 'group',             color: '#3b82f6',   label: 'Total Customers', val: loading ? null : fmtShort(health.totalCustomers) },
                      { icon: 'repeat',            color: '#10b981',   label: 'Repeat Rate',     val: loading ? null : (health.totalCustomers > 0 ? `${Math.round((health.repeatCustomers / health.totalCustomers) * 100)}%` : '0%') },
                    ].map(m => (
                      <div key={m.label}
                        className={`card p-4 flex flex-col gap-2.5 hover:shadow-card-hover transition-shadow duration-200 ${m.big ? 'col-span-2 sm:col-span-1' : ''}`}>
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                            style={{ background: `${m.color}18` }}>
                            <span className="material-symbols-outlined icon-fill" style={{ fontSize: 15, color: m.color }}>{m.icon}</span>
                          </div>
                          <p className="text-[11px] font-semibold text-on-surface-variant/60 leading-tight truncate">{m.label}</p>
                        </div>
                        {loading
                          ? <SkDark h="h-6" w="w-28" />
                          : <p className="text-[17px] font-extrabold text-on-surface leading-none truncate" style={{ color: m.big ? m.color : undefined }}>{m.val}</p>
                        }
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recent transactions */}
                <div className="card overflow-hidden">
                  <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-black/[0.05]">
                    <div>
                      <h3 className="text-[15px] font-bold text-on-surface">Recent Transactions</h3>
                      <p className="text-[12px] text-on-surface-variant/55 mt-0.5">Latest completed sales</p>
                    </div>
                    <button onClick={() => navigate('/transactions')}
                      className="flex items-center gap-0.5 text-[12px] font-bold text-primary hover:underline shrink-0">
                      View all <span className="material-symbols-outlined" style={{ fontSize: 14 }}>chevron_right</span>
                    </button>
                  </div>

                  <div className="divide-y divide-black/[0.04]">
                    {loading
                      ? Array(5).fill(0).map((_, i) => (
                          <div key={i} className="flex items-center gap-3 px-5 py-3.5">
                            <SkDark h="h-10" w="w-10" />
                            <div className="flex-1 space-y-2"><SkDark h="h-3" w="w-36" /><SkDark h="h-2.5" w="w-24" /></div>
                            <div className="space-y-2"><SkDark h="h-3.5" w="w-24" /><SkDark h="h-2.5" w="w-16" /></div>
                          </div>
                        ))
                      : (data?.recentSales || []).length === 0
                        ? (
                            <div className="flex flex-col items-center gap-2 py-14 text-on-surface-variant/25">
                              <span className="material-symbols-outlined" style={{ fontSize: 40 }}>receipt_long</span>
                              <p className="text-[13px]">No transactions yet today</p>
                            </div>
                          )
                        : data.recentSales.map((s, idx) => {
                            const pm = PM[s.paymentMethod] || PM.cash;
                            return (
                              <div key={s._id}
                                className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-container-low/60 transition-colors"
                                style={{ animationDelay: `${idx * 40}ms` }}>
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm"
                                  style={{ background: `${pm.color}1c` }}>
                                  <span className="material-symbols-outlined icon-fill" style={{ fontSize: 18, color: pm.color }}>{pm.icon}</span>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-[13px] font-bold text-on-surface truncate">{s.customerName || 'Walk-in Customer'}</p>
                                  <p className="text-[11px] font-medium text-on-surface-variant/60 mt-0.5 truncate">{s.receiptNumber}</p>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="text-[13.5px] font-extrabold text-on-surface tracking-tight">{fmtKES(s.grandTotal)}</p>
                                  <span className="inline-flex mt-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full"
                                    style={{ background: `${pm.color}1c`, color: pm.color }}>
                                    {pm.label}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                  </div>
                </div>

              </div>{/* /left col */}

              {/* ── RIGHT 1/3 ── */}
              <div className="space-y-5">

                {/* Action needed */}
                <div className="card overflow-hidden">
                  <div className="px-5 py-4 flex items-start justify-between gap-2 border-b border-black/[0.05]">
                    <div>
                      <h3 className="text-[15px] font-bold text-on-surface">Action Needed</h3>
                      <p className="text-[12px] text-on-surface-variant/55 mt-0.5">Needs your attention</p>
                    </div>
                    {!loading && (
                      <span className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full shrink-0 mt-0.5
                        ${alerts > 0 ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}>
                        {alerts} alert{alerts !== 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <div className="p-3 space-y-1.5">
                    {[
                      { path: '/inventory', icon: 'inventory_2', label: 'Low Stock',
                        desc: 'Below reorder point', badge: String(actions.lowStockCount || 0), bad: (actions.lowStockCount || 0) > 0,
                        accent: '#ef4444' },
                      { path: '/purchases', icon: 'local_shipping', label: 'Supplier Liability',
                        desc: 'Unpaid balance', badge: `KES ${Number(actions.totalSupplierLiability || 0).toLocaleString('en-KE')}`,
                        bad: (actions.totalSupplierLiability || 0) > 0, accent: '#f59e0b' },
                      { path: '/expenses', icon: 'receipt', label: 'Expenses (30d)',
                        desc: 'Logged in last 30 days', badge: String(actions.recentExpenseCount || 0),
                        bad: false, accent: '#8b5cf6' },
                    ].map(item => (
                      <button key={item.path} onClick={() => navigate(item.path)}
                        className="flex items-center gap-3 w-full rounded-xl px-3.5 py-3 hover:bg-surface-container-low/60 transition-colors text-left group">
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                          style={{ background: `${item.accent}15` }}>
                          <span className="material-symbols-outlined icon-fill" style={{ fontSize: 16, color: item.accent }}>{item.icon}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-semibold text-on-surface leading-tight">{item.label}</p>
                          <p className="text-[11px] text-on-surface-variant/50 mt-0.5">{item.desc}</p>
                        </div>
                        {loading
                          ? <SkDark h="h-4" w="w-10" />
                          : <span className="text-[13px] font-extrabold shrink-0 tabular-nums"
                              style={{ color: item.bad ? item.accent : '#10b981' }}>
                              {item.badge}
                            </span>
                        }
                      </button>
                    ))}
                  </div>
                </div>

                {/* Payment methods */}
                <div className="card p-5">
                  <h3 className="text-[15px] font-bold text-on-surface mb-0.5">Payment Methods</h3>
                  <p className="text-[12px] text-on-surface-variant/55 mb-4">This month's breakdown</p>
                  {loading ? (
                    <div className="space-y-3.5">{Array(3).fill(0).map((_, i) => <SkDark key={i} h="h-10" />)}</div>
                  ) : (data?.paymentMethodData || []).length > 0 ? (
                    <div className="space-y-4">
                      {data.paymentMethodData.map(pm => {
                        const meta = PM[pm._id] || PM.cash;
                        const pct  = pmTotal > 0 ? Math.round((pm.total / pmTotal) * 100) : 0;
                        return (
                          <div key={pm._id}>
                            <div className="flex items-center gap-2.5 mb-2">
                              <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                                style={{ background: meta.light }}>
                                <span className="material-symbols-outlined icon-fill" style={{ fontSize: 15, color: meta.dark }}>{meta.icon}</span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1 mb-1.5">
                                  <span className="text-[12px] font-semibold text-on-surface">{meta.label}</span>
                                  <span className="text-[12px] font-bold text-on-surface tabular-nums">{pct}%</span>
                                </div>
                                <div className="h-1.5 rounded-full bg-black/[0.05]">
                                  <div className="h-full rounded-full transition-all duration-700"
                                    style={{ width: `${pct}%`, background: meta.color }} />
                                </div>
                              </div>
                            </div>
                            <p className="text-[10px] text-on-surface-variant/40 text-right tabular-nums">
                              KES {Number(pm.total).toLocaleString('en-KE')} · {pm.count} sale{pm.count !== 1 ? 's' : ''}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 py-8 text-on-surface-variant/25">
                      <span className="material-symbols-outlined" style={{ fontSize: 36 }}>payments</span>
                      <p className="text-[13px]">No payment data yet</p>
                    </div>
                  )}
                </div>

                {/* Category donut */}
                <div className="card p-5">
                  <h3 className="text-[15px] font-bold text-on-surface mb-0.5">Category Split</h3>
                  <p className="text-[12px] text-on-surface-variant/55 mb-4">Revenue share this month</p>
                  {loading ? (
                    <div className="flex justify-center py-8">
                      <div className="w-32 h-32 rounded-full bg-black/[0.05] animate-pulse" />
                    </div>
                  ) : data?.categoryData?.length > 0 ? (() => {
                    const grand = data.categoryData.reduce((s, c) => s + c.total, 0);
                    return (
                      <>
                        <div className="h-[148px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie data={data.categoryData} dataKey="total" nameKey="_id"
                                cx="50%" cy="50%" innerRadius={38} outerRadius={62}
                                paddingAngle={3} strokeWidth={0}>
                                {data.categoryData.map((_, i) => <Cell key={i} fill={pieColors[i % pieColors.length]} />)}
                              </Pie>
                              <Tooltip
                                formatter={v => [`KES ${Number(v).toLocaleString()}`, '']}
                                contentStyle={{ borderRadius: 10, fontSize: 12, border: 'none', boxShadow: '0 8px 24px rgba(0,0,0,0.14)' }} />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="mt-3 space-y-2">
                          {data.categoryData.map((c, i) => {
                            const pct = grand > 0 ? Math.round((c.total / grand) * 100) : 0;
                            return (
                              <div key={c._id} className="flex items-center gap-2">
                                <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: pieColors[i % pieColors.length] }} />
                                <span className="text-[12px] text-on-surface flex-1 truncate">{c._id}</span>
                                <span className="text-[12px] font-bold text-on-surface tabular-nums">{pct}%</span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    );
                  })() : (
                    <div className="flex flex-col items-center gap-2 py-8 text-on-surface-variant/25">
                      <span className="material-symbols-outlined" style={{ fontSize: 36 }}>donut_large</span>
                      <p className="text-[13px]">No category data</p>
                    </div>
                  )}
                </div>

                {/* Stock alerts */}
                <div className="card overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-black/[0.05]">
                    <div>
                      <h3 className="text-[15px] font-bold text-on-surface">Stock Alerts</h3>
                      <p className="text-[12px] text-on-surface-variant/55 mt-0.5">
                        {loading ? '…' : `${kpis.lowStockCount || 0} item${kpis.lowStockCount !== 1 ? 's' : ''} low`}
                      </p>
                    </div>
                    <button onClick={() => navigate('/inventory')} className="btn-icon shrink-0">
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>open_in_new</span>
                    </button>
                  </div>

                  <div className="p-3 space-y-1.5">
                    {loading
                      ? Array(3).fill(0).map((_, i) => (
                          <div key={i} className="flex items-center gap-3 p-2.5 rounded-xl bg-black/[0.03] animate-pulse">
                            <SkDark h="h-8" w="w-8" />
                            <div className="flex-1 space-y-1.5"><SkDark h="h-3" w="w-3/4" /><SkDark h="h-2.5" w="w-1/2" /></div>
                          </div>
                        ))
                      : (data?.stockAlerts || []).length === 0
                        ? (
                            <div className="flex flex-col items-center gap-2 py-8 text-on-surface-variant/25">
                              <span className="material-symbols-outlined icon-fill" style={{ fontSize: 32, color: '#10b981' }}>check_circle</span>
                              <p className="text-[12px]">All items well stocked</p>
                            </div>
                          )
                        : data.stockAlerts.map(p => {
                            const oos = p.stock === 0;
                            return (
                              <div
                                key={p._id}
                                onClick={() => openRestockModal(p)}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all hover:bg-surface-container-low/80 cursor-pointer active:scale-[0.99] group"
                                title="Click to quick restock this item"
                                style={{ background: oos ? 'rgba(239, 68, 68, 0.08)' : 'rgba(245, 158, 11, 0.08)' }}
                              >
                                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm"
                                  style={{ background: oos ? 'rgba(239, 68, 68, 0.16)' : 'rgba(245, 158, 11, 0.16)' }}>
                                  <span className="material-symbols-outlined icon-fill" style={{ fontSize: 16, color: oos ? '#ef4444' : '#f59e0b' }}>inventory_2</span>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between">
                                    <p className="text-[12.5px] font-bold text-on-surface truncate group-hover:text-primary transition-colors">{p.name}</p>
                                    <span className="text-[10px] font-bold text-primary">Restock ›</span>
                                  </div>
                                  <p className="text-[11px] mt-0.5 font-semibold" style={{ color: oos ? '#ef4444' : '#f59e0b' }}>
                                    {oos ? 'Out of stock' : `${p.stock} left — min ${p.reorderLevel}`}
                                  </p>
                                </div>
                                <span className="w-2 h-2 rounded-full shrink-0 animate-pulse"
                                  style={{ background: oos ? '#ef4444' : '#f59e0b' }} />
                              </div>
                            );
                          })
                    }
                  </div>

                  {!loading && !!data?.stockAlerts?.length && (
                    <div className="px-3 pb-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => openRestockModal(data.stockAlerts[0])}
                        className="btn-primary flex-1 text-[12px] py-2 flex items-center justify-center gap-1.5 font-bold shadow-sm"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add_shopping_cart</span>
                        Quick Restock
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/inventory')}
                        className="btn-secondary text-[12px] py-2 px-3 flex items-center justify-center font-bold"
                        title="View full inventory"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>warehouse</span>
                      </button>
                    </div>
                  )}
                </div>

              </div>{/* /right col */}
            </div>
          </div>

        </main>
      </div>

      {/* Quick Restock & Supplier Modal */}
      {restockModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div
            className="rounded-2xl shadow-2xl w-full max-w-lg p-6 animate-scale-in space-y-4 max-h-[90vh] overflow-y-auto"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-line/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined icon-fill" style={{ fontSize: '20px' }}>local_shipping</span>
                </div>
                <div>
                  <h3 className="text-[15px] font-extrabold text-on-surface">Quick Restock & Supplier Order</h3>
                  <p className="text-[11px] text-on-surface-variant/70 mt-0.5">Replenish stock & record purchase order</p>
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
                <label className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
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
                  <div className="p-3 rounded-xl bg-surface-container-low border border-line flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-on-surface">{restockProduct?.name || 'Selected Item'}</p>
                      <p className="text-xs text-on-surface-variant/70 mt-0.5 font-mono">
                        Current: {restockProduct?.stock ?? 0} units · Reorder level: {restockProduct?.reorderLevel ?? 10}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600">
                      Low Stock
                    </span>
                  </div>
                )}
              </div>

              {/* Quantity to Restock */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Quantity to Order
                  </label>
                  <div className="flex gap-1">
                    {[5, 10, 20, 50].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRestockQty(n)}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-surface-container hover:bg-primary hover:text-white transition-colors border border-line"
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
                    className="w-10 h-10 rounded-xl bg-surface-container hover:bg-surface-container-high font-bold text-lg flex items-center justify-center shrink-0 border border-line transition-colors"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockQty}
                    onChange={(e) => setRestockQty(Math.max(1, Number(e.target.value)))}
                    className="input text-center text-base font-bold font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setRestockQty(q => Number(q) + 1)}
                    className="w-10 h-10 rounded-xl bg-surface-container hover:bg-surface-container-high font-bold text-lg flex items-center justify-center shrink-0 border border-line transition-colors"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Unit Cost & Total Investment */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                    Unit Cost (KES)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockCost}
                    onChange={(e) => setRestockCost(Math.max(0, Number(e.target.value)))}
                    className="input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                    Total Investment
                  </label>
                  <div className="h-11 px-3 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-primary">KES</span>
                    <span className="font-mono text-base font-extrabold text-primary">
                      {fmtKES(Number(restockQty) * Number(restockCost)).replace('KES ', '')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Supplier Selection */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Supplier
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowAddSupplier(v => !v)}
                    className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
                      {showAddSupplier ? 'close' : 'add'}
                    </span>
                    {showAddSupplier ? 'Cancel New Supplier' : '+ Add New Supplier'}
                  </button>
                </div>

                {showAddSupplier ? (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-line space-y-2.5 animate-scale-in">
                    <p className="text-[11px] font-bold text-on-surface">Quick Register Supplier</p>
                    <input
                      type="text"
                      placeholder="Supplier Name *"
                      value={newSupplierName}
                      onChange={(e) => setNewSupplierName(e.target.value)}
                      className="input text-xs h-9"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="tel"
                        placeholder="Phone Number"
                        value={newSupplierPhone}
                        onChange={(e) => setNewSupplierPhone(e.target.value)}
                        className="input text-xs h-9"
                      />
                      <input
                        type="email"
                        placeholder="Email"
                        value={newSupplierEmail}
                        onChange={(e) => setNewSupplierEmail(e.target.value)}
                        className="input text-xs h-9"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={addingSupplier}
                      onClick={handleCreateSupplier}
                      className="btn-primary w-full text-xs py-1.5 font-bold justify-center"
                    >
                      {addingSupplier ? 'Creating...' : 'Save & Select Supplier'}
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
                      <option value="">No suppliers found — click "+ Add New Supplier"</option>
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
              <div className="pt-2 border-t border-line/70 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRestockModalOpen(false)}
                  className="btn-secondary text-xs px-4 py-2 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restockLoading || !selectedSupplierId}
                  className="btn-primary text-xs px-5 py-2 font-bold flex items-center gap-2 shadow-sm disabled:opacity-50"
                >
                  {restockLoading ? (
                    <>
                      <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                      Processing Order...
                    </>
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


