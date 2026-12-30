/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useCallback } from 'react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import api from '../services/api';
import toast from 'react-hot-toast';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts';

// ── Formatters ────────────────────────────────────────────────────────────────
const fmt     = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;
const fmtS    = (n) => Number(n||0).toLocaleString('en-KE');
const fmtDate = (d) => new Date(d).toLocaleDateString('en-KE', { day:'2-digit', month:'short', year:'numeric' });
const fmtDT   = (d) => new Date(d).toLocaleString('en-KE', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });

const TABS = [
  { key:'overview',   label:'Sales Overview', icon:'bar_chart',        color:'indigo',  accent:'#4f46e5' },
  { key:'purchases',  label:'Purchases',      icon:'shopping_bag',     color:'cyan',    accent:'#06b6d4' },
  { key:'expenses',   label:'Expenses',       icon:'receipt_long',     color:'rose',    accent:'#f43f5e' },
  { key:'customers',  label:'Customers',      icon:'group',            color:'amber',   accent:'#f59e0b' },
  { key:'pnl',        label:'P & L',          icon:'account_balance',  color:'emerald', accent:'#10b981' },
  { key:'inventory',  label:'Inventory',      icon:'inventory_2',      color:'violet',  accent:'#8b5cf6' },
  { key:'daily',      label:'Daily Sales',    icon:'today',            color:'amber',   accent:'#f59e0b' },
  { key:'eod',        label:'End of Day',     icon:'nightlight',       color:'blue',    accent:'#3b82f6' },
  { key:'audit',      label:'Audit Trail',    icon:'manage_search',    color:'slate',   accent:'#64748b' },
];

const defaultFrom = () => { const d=new Date(); d.setDate(d.getDate()-30); return d.toISOString().slice(0,10); };
const defaultTo   = () => new Date().toISOString().slice(0,10);

// ── Skeleton ──────────────────────────────────────────────────────────────────
const Sk = ({ h='h-4', w='w-full', r='rounded-lg' }) => (
  <div className={`${h} ${w} ${r} bg-black/[0.05] animate-pulse`} />
);

// ── Stat card ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, icon, accent, loading }) {
  return (
    <div className="card p-4 sm:p-5 flex gap-3 sm:gap-4 items-start hover:shadow-card-hover transition-shadow duration-200">
      <div className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0" style={{background: `${accent}18`}}>
        <span className="material-symbols-outlined icon-fill text-[20px] leading-none" style={{color: accent}}>{icon}</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-bold text-on-surface-variant/55 uppercase tracking-[0.09em] leading-none mb-[6px] truncate">{label}</p>
        {loading ? <><Sk h="h-6" w="w-28" /><Sk h="h-3" w="w-16" r="rounded mt-[6px]" /></> : (
          <>
            <p className="text-[19px] font-extrabold text-on-surface leading-tight truncate tabular-nums">{value ?? '—'}</p>
            {sub && <p className="text-[13px] text-on-surface-variant/50 mt-[4px] truncate tabular-nums">{sub}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ── Chart card wrapper ────────────────────────────────────────────────────────
function ChartCard({ title, sub, children, action }) {
  return (
    <div className="card overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-line/80 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[13.5px] font-bold text-on-surface">{title}</h3>
          {sub && <p className="text-[13px] text-on-surface-variant/55 mt-[2px]">{sub}</p>}
        </div>
        {action}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

// ── Custom chart tooltip ───────────────────────────────────────────────────────
const ChartTip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface border border-line rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.14)] px-[14px] py-[10px] text-[13.5px] tabular-nums">
      <p className="font-semibold text-on-surface-variant/70 mb-[6px]">{label}</p>
      {payload.map((p, idx) => (
        <div key={p.dataKey ?? idx} className="flex items-center gap-[8px] mb-[2px]">
          <div className="w-[8px] h-[8px] rounded-full flex-shrink-0" style={{background: p.color}} />
          <span className="text-on-surface-variant/70">{p.name}:</span>
          <span className="font-bold" style={{color: p.color}}>
            {p.name?.toLowerCase().includes('count') || p.name?.toLowerCase().includes('tx') || p.name?.toLowerCase().includes('qty') ? p.value : `KES ${Number(p.value||0).toLocaleString('en-KE')}`}
          </span>
        </div>
      ))}
    </div>
  );
};

// ── Progress bar row ──────────────────────────────────────────────────────────
function ProgressRow({ label, pct, value, color, icon, sub }) {
  return (
    <div>
      <div className="flex items-center gap-[8px] mb-[4px]">
        {icon && <span className="material-symbols-outlined icon-fill flex-shrink-0" style={{fontSize: '16px', color}}>{icon}</span>}
        <span className="text-[13.5px] font-medium text-on-surface flex-1 min-w-0 truncate">{label}</span>
        {sub && <span className="text-[13px] text-on-surface-variant/50 flex-shrink-0 tabular-nums">{sub}</span>}
        <span className="text-[13px] font-bold text-on-surface-variant/60 flex-shrink-0 w-[32px] text-right tabular-nums">{pct}%</span>
        <span className="text-[13.5px] font-bold font-mono tabular-nums text-on-surface flex-shrink-0 w-[140px] text-right">{value}</span>
      </div>
      <div className="h-[5px] rounded-full bg-black/[0.05]">
        <div className="h-full rounded-full transition-all duration-700 ease-out" style={{width:`${Math.max(2,pct)}%`, background: color}} />
      </div>
    </div>
  );
}

export default function Reports() {
  const { brandColor } = useTheme();
  const { user } = useAuth();
  const { settings } = useSettings();
  const canExport = resolveUserPermissions(user, settings).includes('reports_export');
  const colors = [brandColor, '#06b6d4', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#f43f5e', '#14b8a6'];
  const [activeTab, setActiveTab] = useState('overview');
  const [from, setFrom]           = useState(defaultFrom());
  const [to,   setTo]             = useState(defaultTo());

  const [overview,  setOverview]  = useState(null);
  const [purchases, setPurchases] = useState(null);
  const [expenses,  setExpenses]  = useState(null);
  const [customers, setCustomers] = useState(null);
  const [pnl,       setPnl]       = useState(null);
  const [daily,     setDaily]     = useState([]);
  const [eodDate,   setEodDate]   = useState(defaultTo());
  const [eod,       setEod]       = useState(null);
  const [inv,       setInv]       = useState({ products:[], total:0, pages:1 });
  const [audit,     setAudit]     = useState({ entries:[], total:0, pages:1 });

  const [loading, setLoading]     = useState({});
  const setL = (tab, v) => setLoading(p => ({...p, [tab]:v}));

  const [invSearch,   setInvSearch]   = useState('');
  const [invPage,     setInvPage]     = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage,   setAuditPage]   = useState(1);

  const fetchOverview  = useCallback(async () => { setL('overview',true);  try { const {data:d} = await api.get('/reports', {params:{from,to}}); setOverview(d); } catch { toast.error('Failed to load overview'); } finally { setL('overview',false); } }, [from,to]);
  const fetchPurchases = useCallback(async () => { setL('purchases',true); try { const {data:d} = await api.get('/reports/purchases', {params:{from,to}}); setPurchases(d); } catch { toast.error('Failed to load purchases'); } finally { setL('purchases',false); } }, [from,to]);
  const fetchExpenses  = useCallback(async () => { setL('expenses',true);  try { const {data:d} = await api.get('/reports/expenses', {params:{from,to}}); setExpenses(d); } catch { toast.error('Failed to load expenses'); } finally { setL('expenses',false); } }, [from,to]);
  const fetchCustomers = useCallback(async () => { setL('customers',true); try { const {data:d} = await api.get('/reports/customers', {params:{from,to}}); setCustomers(d); } catch { toast.error('Failed to load customers'); } finally { setL('customers',false); } }, [from,to]);
  const fetchPnl       = useCallback(async () => { setL('pnl',true);       try { const {data:d} = await api.get('/reports/pnl', {params:{from,to}}); setPnl(d); } catch { toast.error('Failed to load P&L'); } finally { setL('pnl',false); } }, [from,to]);
  const fetchDaily     = useCallback(async () => { setL('daily',true);     try { const {data:d} = await api.get('/reports/daily-sales', {params:{from,to}}); setDaily(d); } catch { toast.error('Failed to load daily sales'); } finally { setL('daily',false); } }, [from,to]);
  const fetchEod       = useCallback(async () => { setL('eod',true);       try { const {data:d} = await api.get('/reports/end-of-day', {params:{date:eodDate}}); setEod(d); } catch { toast.error('Failed to load end of day'); } finally { setL('eod',false); } }, [eodDate]);
  const fetchInv       = useCallback(async () => { setL('inventory',true); try { const {data:d} = await api.get('/reports/inventory', {params:{search:invSearch,page:invPage}}); setInv(d); } catch { toast.error('Failed to load inventory'); } finally { setL('inventory',false); } }, [invSearch,invPage]);
  const fetchAudit     = useCallback(async () => { setL('audit',true);     try { const {data:d} = await api.get('/reports/audit-trail', {params:{from,to,search:auditSearch,page:auditPage}}); setAudit(d); } catch { toast.error('Failed to load audit trail'); } finally { setL('audit',false); } }, [from,to,auditSearch,auditPage]);

  useEffect(() => {
    if (activeTab==='overview')  fetchOverview();
    if (activeTab==='purchases') fetchPurchases();
    if (activeTab==='expenses')  fetchExpenses();
    if (activeTab==='customers') fetchCustomers();
    if (activeTab==='pnl')       fetchPnl();
    if (activeTab==='daily')     fetchDaily();
    if (activeTab==='eod')       fetchEod();
    if (activeTab==='inventory') fetchInv();
    if (activeTab==='audit')     fetchAudit();
  }, [activeTab, fetchOverview, fetchPurchases, fetchExpenses, fetchCustomers, fetchPnl, fetchDaily, fetchEod, fetchInv, fetchAudit]);

  const exportCSV = (rows, headers, filename) => {
    if (!canExport) { toast.error('You do not have permission to export reports.'); return; }
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    toast.success('Exported!');
  };

  const isLoading = loading[activeTab];
  const activeTabObj = TABS.find(t => t.key === activeTab);

  const QUICK = [{label:'Today',days:0},{label:'7d',days:7},{label:'30d',days:30},{label:'90d',days:90},{label:'1yr',days:365}];

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <TopNav title="Reports & Analytics" />

        <main className="flex flex-1 flex-col lg:flex-row px-4 sm:px-6 xl:px-8 py-5 sm:py-6 gap-5 min-h-0">

          {/* ── Left sidebar nav ── */}
          <div className="w-full lg:w-[200px] flex-shrink-0 flex flex-col gap-3">
            <div className="card overflow-hidden">
              <div className="px-3 pt-3 pb-1">
                <p className="text-[13px] font-bold text-on-surface-variant/40 uppercase tracking-[0.12em]">Reports</p>
              </div>
              <nav className="flex lg:block overflow-x-auto no-scrollbar px-2 pb-2">
                {TABS.map(tab => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                      className={`shrink-0 lg:w-full flex items-center gap-2.5 text-left px-3 py-2.5 text-[14px] rounded-xl my-0.5 transition-all duration-150 mx-0.5
                        ${isActive
                          ? 'font-semibold'
                          : 'text-on-surface-variant/75 hover:bg-primary hover:text-on-primary font-medium'
                        }`}
                      style={isActive ? { background: `${brandColor}14`, color: brandColor } : {}}>
                      <span className="material-symbols-outlined flex-shrink-0" style={{
                        fontSize: '16px',
                        fontVariationSettings: isActive ? "'FILL' 1" : "'FILL' 0",
                        color: isActive ? brandColor : undefined,
                      }}>{tab.icon}</span>
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>

          {/* ── Right content ── */}
          <div className="flex-1 min-w-0 lg:overflow-y-auto">

            {/* Date range — sticky */}
            <div className="sticky top-0 z-10 bg-canvas pb-4">
              <div className="card px-4 py-3 flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{background: `${brandColor}18`}}>
                    <span className="material-symbols-outlined icon-fill" style={{fontSize: '16px', color: brandColor}}>{activeTabObj?.icon}</span>
                  </div>
                  <span className="text-[13.5px] font-bold text-on-surface-variant/60 hidden sm:block">{activeTabObj?.label}</span>
                </div>
                <div className="w-px h-4 bg-line hidden sm:block" />
                <div className="flex items-center gap-2 bg-surface-container-low rounded-xl px-3 py-2">
                  <span className="material-symbols-outlined text-on-surface-variant/40" style={{fontSize: '15px'}}>calendar_today</span>
                  <input type="date" aria-label="Start date" value={from} onChange={e => setFrom(e.target.value)}
                    className="text-[13.5px] text-on-surface bg-transparent outline-none cursor-pointer font-mono tabular-nums min-w-0" />
                  <span className="text-on-surface-variant/30 text-[13px] font-bold">→</span>
                  <input type="date" aria-label="End date" value={to} onChange={e => setTo(e.target.value)}
                    className="text-[13.5px] text-on-surface bg-transparent outline-none cursor-pointer font-mono tabular-nums min-w-0" />
                </div>
                <div className="flex items-center gap-0.5">
                  {QUICK.map(p => (
                    <button key={p.label} onClick={() => {
                      const d=new Date(); const f=new Date(); f.setDate(f.getDate()-p.days);
                      setFrom(f.toISOString().slice(0,10)); setTo(d.toISOString().slice(0,10));
                    }} className="text-[13px] font-bold text-on-surface-variant hover:text-primary hover:bg-primary/[0.06] px-2 py-1 rounded-lg transition-colors whitespace-nowrap">
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-[16px] pb-[32px]">

          {/* ══ OVERVIEW ══════════════════════════════════════════════════ */}
          {activeTab==='overview' && (() => {
            const rs = overview?.revenueStats || {};
            const grossProfit = rs.grossProfit ?? ((rs.exVatRevenue||0) - (rs.totalCost||0));
            const margin = rs.exVatRevenue ? ((grossProfit/rs.exVatRevenue)*100).toFixed(1) : '0.0';
            return (
              <div className="space-y-[16px] animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[12px]">
                  <StatCard label="Total Revenue"   value={fmt(rs.totalRevenue)}   sub={`${rs.txCount||0} transactions`}  icon="payments"       accent={brandColor} loading={isLoading} />
                  <StatCard label="Gross Profit"    value={fmt(grossProfit)}        sub={`${margin}% margin`}              icon="trending_up"    accent="#10b981" loading={isLoading} />
                  <StatCard label="Total Discounts" value={fmt(rs.totalDiscount)}   sub="given to customers"               icon="price_cut"      accent="#f59e0b" loading={isLoading} />
                  <StatCard label="Avg Transaction" value={fmt(rs.avgTransaction)}  sub="per sale"                         icon="shopping_cart"  accent="#8b5cf6" loading={isLoading} />
                </div>

                <ChartCard title="Revenue vs Profit Trend" sub="Daily breakdown for selected period"
                  action={<button disabled={!canExport} onClick={() => exportCSV((overview?.dailyTrend||[]).map(r=>`${r._id},${r.revenue},${r.profit}`),['Date','Revenue','Profit'],`revenue_${from}_${to}.csv`)} className="btn-secondary text-[13px] py-[5px]"><span className="material-symbols-outlined" style={{fontSize: '15px'}}>download</span>CSV</button>}>
                  {isLoading ? <Sk h="h-[200px]" /> : overview?.dailyTrend?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={210}>
                      <AreaChart data={overview.dailyTrend} margin={{top:4,right:4,left:0,bottom:0}}>
                        <defs>
                          <linearGradient id="revG" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={brandColor} stopOpacity={0.18}/>
                            <stop offset="100%" stopColor={brandColor} stopOpacity={0}/>
                          </linearGradient>
                          <linearGradient id="profG" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#10b981" stopOpacity={0.18}/>
                            <stop offset="100%" stopColor="#10b981" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="_id" tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false}
                          tickFormatter={v=>new Date(v).toLocaleDateString('en-KE',{day:'numeric',month:'short'})} />
                        <YAxis tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false} width={44} tickFormatter={fmtS} />
                        <Tooltip content={<ChartTip />} />
                        <Legend iconType="circle" iconSize={8} wrapperStyle={{fontSize: '14px',paddingTop:'8px'}} />
                        <Area type="monotone" dataKey="revenue" name="Revenue" stroke={brandColor} strokeWidth={2} fill="url(#revG)" dot={false} />
                        <Area type="monotone" dataKey="profit"  name="Profit"  stroke="#10b981" strokeWidth={2} fill="url(#profG)" dot={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : <div className="h-[200px] flex flex-col items-center justify-center text-on-surface-variant/30 gap-[8px]"><span className="material-symbols-outlined" style={{fontSize:'32px'}}>bar_chart</span><span className="text-[14px]">No data for this period</span></div>}
                </ChartCard>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px]">
                  <ChartCard title="Revenue by Category">
                    {isLoading ? <Sk h="h-[160px]" /> : overview?.categoryBreakdown?.length > 0 ? (
                      <div className="space-y-[10px]">
                        {(() => { const tot=overview.categoryBreakdown.reduce((s,c)=>s+c.total,0); return overview.categoryBreakdown.map((c,i) => {
                          const pct=tot>0?Math.round((c.total/tot)*100):0;
                          return <ProgressRow key={c._id} label={c._id||'Uncategorised'} pct={pct} value={fmt(c.total)} color={colors[i%colors.length]} />;
                        })})()}
                      </div>
                    ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No category data</p>}
                  </ChartCard>

                  <ChartCard title="Payment Methods">
                    {isLoading ? <Sk h="h-[160px]" /> : overview?.paymentBreakdown?.length > 0 ? (
                      <div className="space-y-[10px]">
                        {(() => { const tot=overview.paymentBreakdown.reduce((s,p)=>s+p.total,0); return overview.paymentBreakdown.map((p) => {
                          const pct=tot>0?Math.round((p.total/tot)*100):0;
                          const meta={mpesa:{icon:'phone_android',color:'#10b981'},cash:{icon:'payments',color:brandColor},card:{icon:'credit_card',color:'#8b5cf6'}};
                          const m=meta[p._id]||{icon:'payments',color:'#9ca3af'};
                          return <ProgressRow key={p._id} label={p._id?.charAt(0).toUpperCase()+p._id?.slice(1)} pct={pct} value={fmt(p.total)} color={m.color} icon={m.icon} sub={`${p.count||''} sales`} />;
                        })})()}
                      </div>
                    ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No data</p>}
                  </ChartCard>
                </div>

                <ChartCard title="Best Selling Products"
                  action={<button disabled={!canExport} onClick={()=>exportCSV((overview?.bestSellers||[]).map(p=>`"${p.name}",${p.unitsSold},${p.revenue}`),['Product','Units Sold','Revenue'],`bestsellers_${from}_${to}.csv`)} className="btn-secondary text-[13px] py-[5px]"><span className="material-symbols-outlined" style={{fontSize: '15px'}}>download</span>CSV</button>}>
                  <div className="w-full overflow-x-auto">
                    <table className="tabular-nums w-full text-left whitespace-nowrap">
                      <thead><tr className="text-[13px] font-bold text-on-surface-variant/50 uppercase tracking-[0.08em] border-b border-black/[0.05]">
                        <th className="pb-[8px] px-[4px]">Product</th>
                        <th className="pb-[8px] px-[4px] text-right">Units Sold</th>
                        <th className="pb-[8px] px-[4px] text-right">Revenue</th>
                      </tr></thead>
                      <tbody className="divide-y divide-black/[0.04]">
                        {isLoading ? Array(5).fill(0).map((_,i)=>(<tr key={i}><td colSpan={3} className="py-[12px]"><Sk /></td></tr>))
                          : (overview?.bestSellers||[]).map((p,i)=>(
                          <tr key={i} className="hover:bg-[#fafbff] transition-colors">
                            <td className="py-[11px] px-[4px] text-[14px] font-medium text-on-surface flex items-center gap-[8px]">
                              <span className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[13px] font-bold text-white flex-shrink-0" style={{background:colors[i%colors.length]}}>{i+1}</span>
                              {p.name}
                            </td>
                            <td className="py-[11px] px-[4px] text-right font-mono tabular-nums font-bold text-[14px]">{p.unitsSold}</td>
                            <td className="py-[11px] px-[4px] text-right font-mono tabular-nums font-bold text-[14px] text-indigo-600">{fmt(p.revenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </ChartCard>
              </div>
            );
          })()}

          {/* ══ PURCHASES ══════════════════════════════════════════════════ */}
          {activeTab==='purchases' && (() => {
            const s = purchases?.summary || {};
            return (
              <div className="space-y-[16px] animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[12px]">
                  <StatCard label="Purchase Total" value={fmt(s.totalPurchases)}  sub={`${s.count||0} purchase orders`} icon="shopping_bag" accent="#06b6d4" loading={isLoading} />
                  <StatCard label="Amount Paid"    value={fmt(s.totalPaid)}       sub="settled to suppliers"           icon="payments"     accent="#10b981" loading={isLoading} />
                  <StatCard label="Balance Due"    value={fmt(s.totalDue)}       sub="outstanding liabilities"        icon="pending_actions" accent="#f59e0b" loading={isLoading} />
                  <StatCard label="Avg Ticket"     value={fmt(s.avgTicket)}      sub="average purchase value"         icon="receipt_long" accent="#8b5cf6" loading={isLoading} />
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px]">
                  <ChartCard title="Purchases by Supplier" sub="Largest supplier liabilities">
                    {isLoading ? <Sk h="h-[180px]" /> : purchases?.bySupplier?.length > 0 ? (
                      <div className="space-y-[10px]">
                        {(() => { const tot=purchases.bySupplier.reduce((s,c)=>s+c.total,0); return purchases.bySupplier.map((c,i) => {
                          const pct=tot>0?Math.round((c.total/tot)*100):0;
                          return <ProgressRow key={c.supplierName || c._id} label={c.supplierName || 'Unknown supplier'} pct={pct} value={fmt(c.total)} color={colors[i%colors.length]} sub={`${c.count} orders`} />;
                        })})()}
                      </div>
                    ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No purchase data</p>}
                  </ChartCard>

                  <ChartCard title="Purchase Status" sub="Draft, ordered, received, and cancelled">
                    {isLoading ? <Sk h="h-[180px]" /> : purchases?.byStatus?.length > 0 ? (
                      <div className="space-y-[10px]">
                        {(() => { const tot=purchases.byStatus.reduce((s,c)=>s+c.count,0); return purchases.byStatus.map((c,i) => {
                          const pct=tot>0?Math.round((c.count/tot)*100):0;
                          return <ProgressRow key={c._id} label={c._id || 'Unknown'} pct={pct} value={`${c.count} purchase(s)`} color={colors[i%colors.length]} sub={fmt(c.total)} />;
                        })})()}
                      </div>
                    ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No status data</p>}
                  </ChartCard>
                </div>

                <ChartCard title="Recent Purchases" sub={`${purchases?.movementStats?.totalUnitsReceived || 0} units received in range`}>
                  <div className="w-full overflow-x-auto">
                    <table className="tabular-nums w-full text-left whitespace-nowrap">
                      <thead><tr className="text-[13px] font-bold text-on-surface-variant/50 uppercase tracking-[0.08em] border-b border-black/[0.05]">
                        <th className="pb-[8px] px-[4px]">Reference</th>
                        <th className="pb-[8px] px-[4px]">Supplier</th>
                        <th className="pb-[8px] px-[4px]">Date</th>
                        <th className="pb-[8px] px-[4px] text-right">Items</th>
                        <th className="pb-[8px] px-[4px] text-right">Total</th>
                        <th className="pb-[8px] px-[4px] text-right">Balance</th>
                      </tr></thead>
                      <tbody className="divide-y divide-black/[0.04]">
                        {isLoading ? Array(5).fill(0).map((_,i)=>(<tr key={i}><td colSpan={6} className="py-[12px]"><Sk /></td></tr>))
                          : (purchases?.purchases||[]).map((p, i) => (
                            <tr key={p._id} className="hover:bg-[#fafbff] transition-colors">
                              <td className="py-[11px] px-[4px] text-[14px] font-medium text-on-surface">{p.referenceNumber || p.supplierInvoiceNumber || `PO-${i + 1}`}</td>
                              <td className="py-[11px] px-[4px] text-[14px] text-on-surface-variant">{p.supplier?.name || 'Unknown'}</td>
                              <td className="py-[11px] px-[4px] text-[13.5px] text-on-surface-variant/70">{fmtDate(p.purchaseDate)}</td>
                              <td className="py-[11px] px-[4px] text-right font-mono tabular-nums text-[14px]">{p.items?.length || 0}</td>
                              <td className="py-[11px] px-[4px] text-right font-mono tabular-nums font-bold text-indigo-600 text-[14px]">{fmt(p.totalCost)}</td>
                              <td className="py-[11px] px-[4px] text-right font-mono tabular-nums text-[14px]">{fmt(p.balanceDue)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </ChartCard>
              </div>
            );
          })()}

          {/* ══ EXPENSES ═══════════════════════════════════════════════════ */}
          {activeTab==='expenses' && (() => {
            const t = expenses?.totals || {};
            return (
              <div className="space-y-[16px] animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[12px]">
                  <StatCard label="Total Expenses" value={fmt(t.totalExpenses)} sub={`${t.count||0} expense records`} icon="receipt_long" accent="#f43f5e" loading={isLoading} />
                  <StatCard label="Average Expense" value={fmt(t.avgExpense)} sub="per transaction" icon="payments" accent="#f59e0b" loading={isLoading} />
                  <StatCard label="Top Category" value={expenses?.byCategory?.[0]?._id || '—'} sub={fmt(expenses?.byCategory?.[0]?.total)} icon="category" accent="#8b5cf6" loading={isLoading} />
                  <StatCard label="Recent Items" value={`${expenses?.recent?.length || 0}`} sub="shown in table" icon="list_alt" accent="#10b981" loading={isLoading} />
                </div>

                <ChartCard title="Expense Categories" sub="Actual expense records by category">
                  {isLoading ? <Sk h="h-[160px]" /> : expenses?.byCategory?.length > 0 ? (
                    <div className="space-y-[12px]">
                      {(() => { const tot=expenses.byCategory.reduce((s,c)=>s+c.total,0); return expenses.byCategory.map((item, i) => {
                        const pct = tot > 0 ? Math.round((item.total / tot) * 100) : 0;
                        return <ProgressRow key={item._id} label={item._id || 'Uncategorised'} pct={pct} value={fmt(item.total)} color={colors[i%colors.length]} sub={`${item.count} entries`} />;
                      })})()}
                    </div>
                  ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No expense data for this period</p>}
                </ChartCard>

                <ChartCard title="Monthly Spend Trend">
                  {isLoading ? <Sk h="h-[180px]" /> : expenses?.monthly?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={190}>
                      <BarChart data={expenses.monthly} barSize={12} barGap={2}>
                        <XAxis dataKey="_id" tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false}
                          tickFormatter={v=>v} />
                        <YAxis tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false} width={70} tickFormatter={fmtS} />
                        <Tooltip content={<ChartTip />} />
                        <Legend iconType="circle" iconSize={8} wrapperStyle={{fontSize: '14px',paddingTop:'8px'}} />
                        <Bar dataKey="total" name="Spend" fill="#f43f5e" radius={[4,4,0,0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[32px]">No data</p>}
                </ChartCard>

                <ChartCard title="Recent Expenses">
                  <div className="w-full overflow-x-auto">
                    <table className="tabular-nums w-full text-left whitespace-nowrap">
                      <thead><tr className="text-[13px] font-bold text-on-surface-variant/50 uppercase tracking-[0.08em] border-b border-black/[0.05]">
                        <th className="pb-[8px] px-[4px]">Date</th><th className="pb-[8px] px-[4px]">Category</th><th className="pb-[8px] px-[4px]">Description</th><th className="pb-[8px] px-[4px] text-right">Amount</th><th className="pb-[8px] px-[4px]">By</th>
                      </tr></thead>
                      <tbody className="divide-y divide-black/[0.04]">
                        {isLoading ? Array(5).fill(0).map((_,i)=>(<tr key={i}><td colSpan={5} className="py-[12px]"><Sk /></td></tr>))
                          : (expenses?.recent||[]).map((p)=>(
                          <tr key={p._id} className="hover:bg-[#fafbff] transition-colors">
                            <td className="py-[11px] px-[4px] text-[13.5px] text-on-surface-variant/70">{fmtDate(p.date)}</td>
                            <td className="py-[11px] px-[4px] text-[14px] font-bold text-on-surface">{p.category}</td>
                            <td className="py-[11px] px-[4px] text-[13.5px] text-on-surface-variant max-w-[260px] truncate">{p.description || '—'}</td>
                            <td className="py-[11px] px-[4px] text-right font-mono tabular-nums font-bold text-[14px] text-rose-600">{fmt(p.amount)}</td>
                            <td className="py-[11px] px-[4px] text-[13.5px] text-on-surface-variant/70">{p.createdBy?.name || 'Unknown'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </ChartCard>
              </div>
            );
          })()}

          {/* ══ P&L ═══════════════════════════════════════════════════════ */}
          {activeTab==='pnl' && (() => {
            const s = pnl?.summary || {};
            const isProfit = (s.netProfit||0) >= 0;
            return (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px] items-start animate-fade-in">
                <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden flex flex-col">
                  <div className={`px-[24px] py-[16px] border-b border-black/[0.05] ${isProfit ? 'bg-emerald-50' : 'bg-rose-50'}`}>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-[14px] font-bold text-on-surface">Profit & Loss Statement</h3>
                        <p className="text-[13.5px] text-on-surface-variant/55 mt-[2px]">{fmtDate(from)} — {fmtDate(to)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[13px] font-bold text-on-surface-variant/50 uppercase tracking-wider">Net Profit</p>
                        <p className={`text-[23px] font-extrabold font-mono tabular-nums ${isProfit?'text-emerald-700':'text-rose-600'}`}>{fmt(s.netProfit||0)}</p>
                      </div>
                    </div>
                  </div>
                  <div className="p-[24px] space-y-[0px]">
                    {isLoading ? <div className="space-y-[10px]">{Array(8).fill(0).map((_,i)=><Sk key={i} h="h-8" />)}</div> : [
                      { label:'Gross Revenue',   value:s.grossRevenue,   indent:0, bold:false, color:'text-on-surface'     },
                      { label:'VAT Collected',   value:-(s.totalVAT||0),  indent:1, bold:false, color:'text-violet-600'    },
                      { label:'Revenue (excl. VAT)', value:s.exVatRevenue, indent:0, bold:true, color:'text-on-surface', border:true },
                      { label:'Cost of Goods Sold', value:-(s.totalCOGS||0), indent:1, bold:false, color:'text-rose-600'   },
                      { label:'Gross Profit',    value:s.grossProfit,    indent:0, bold:true,  color:'text-on-surface', border:true },
                      { label:'Operating Expenses', value:-(s.operatingExpenses||0), indent:1, bold:false, color:'text-amber-600' },
                      { label:'Net Profit',      value:s.netProfit,      indent:0, bold:true,  color:isProfit?'text-emerald-700':'text-rose-600', border:true, large:true },
                      { label:'Net Margin',      value:null,             indent:0, bold:false, color:'text-on-surface-variant/60', sub:`${s.margin}%` },
                      { label:'Total Sales',     value:null,             indent:0, bold:false, color:'text-on-surface-variant/60', sub:`${s.txCount||0} transactions` },
                    ].map((row,i) => (
                      <div key={i} className={`flex items-center gap-[12px] py-[10px] ${row.border?'border-t-2 border-black/[0.07] mt-[4px]':''}`}
                        style={{paddingLeft: row.indent ? `${row.indent*24}px` : '0'}}>
                        {row.indent > 0 && <div className="w-[3px] h-[14px] rounded-full bg-black/[0.08] flex-shrink-0 -ml-[12px]" />}
                        <span className={`text-[14px] flex-1 min-w-0 truncate ${row.bold?'font-bold text-on-surface':'text-on-surface-variant'}`}>{row.label}</span>
                        <span className={`font-mono tabular-nums flex-shrink-0 ${row.large?'text-[18px]':'text-[13.5px]'} font-bold ${row.color}`}>
                          {row.sub ?? fmt(row.value||0)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="h-full flex flex-col">
                  <ChartCard title="Monthly Revenue vs Net Profit" sub="Month-by-month breakdown">
                    {isLoading ? <Sk h="h-[300px]" /> : pnl?.monthly?.length > 0 ? (
                      <ResponsiveContainer width="100%" height={360}>
                      <BarChart data={pnl.monthly} barSize={18} barGap={4}>
                        <XAxis dataKey="_id" tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false} />
                        <YAxis tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false} width={70} tickFormatter={fmtS} />
                        <Tooltip content={<ChartTip />} />
                        <Legend iconType="circle" iconSize={8} wrapperStyle={{fontSize: '14px',paddingTop:'8px'}} />
                        <Bar dataKey="revenue"   name="Revenue"    fill={brandColor} radius={[5,5,0,0]} />
                        <Bar dataKey="netProfit" name="Net Profit" fill="#10b981" radius={[5,5,0,0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : <p className="text-[14px] text-on-surface-variant/40 text-center py-[64px]">No monthly data for this period</p>}
                  </ChartCard>
                </div>
              </div>
            );
          })()}

          {/* ══ CUSTOMERS ════════════════════════════════════════════════ */}
          {activeTab==='customers' && (() => {
            const s = customers?.summary || {};
            return (
              <div className="space-y-[16px] animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[12px]">
                  <StatCard label="Total Customers" value={s.totalCustomers || 0} sub="registered customers" icon="group" accent="#f59e0b" loading={isLoading} />
                  <StatCard label="Total Spend" value={fmt(s.totalSpend)} sub="across the customer base" icon="payments" accent="#10b981" loading={isLoading} />
                  <StatCard label="Loyalty Points" value={fmtS(s.totalPoints)} sub="combined points" icon="loyalty" accent={brandColor} loading={isLoading} />
                  <StatCard label="Repeat Customers" value={customers?.repeatCustomers || 0} sub="2+ visits" icon="repeat" accent="#8b5cf6" loading={isLoading} />
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px]">
                  <ChartCard title="Top Customers" sub="Highest spenders in the selected range">
                    <div className="w-full overflow-x-auto">
                      <table className="tabular-nums w-full text-left whitespace-nowrap">
                        <thead><tr className="text-[13px] font-bold text-on-surface-variant/50 uppercase tracking-[0.08em] border-b border-black/[0.05]">
                          <th className="pb-[8px] px-[4px]">Customer</th>
                          <th className="pb-[8px] px-[4px]">Phone</th>
                          <th className="pb-[8px] px-[4px] text-right">Spend</th>
                          <th className="pb-[8px] px-[4px] text-right">Visits</th>
                          <th className="pb-[8px] px-[4px] text-right">Points</th>
                        </tr></thead>
                        <tbody className="divide-y divide-black/[0.04]">
                          {isLoading ? Array(5).fill(0).map((_,i)=>(<tr key={i}><td colSpan={5} className="py-[12px]"><Sk /></td></tr>))
                            : (customers?.topCustomers || []).map((c) => (
                              <tr key={c._id || c.name} className="hover:bg-[#fafbff] transition-colors">
                                <td className="py-[11px] px-[4px] text-[14px] font-medium text-on-surface">{c.name}</td>
                                <td className="py-[11px] px-[4px] text-[13.5px] text-on-surface-variant/70">{c.phone || '—'}</td>
                                <td className="py-[11px] px-[4px] text-right font-mono tabular-nums font-bold text-[14px] text-indigo-600">{fmt(c.totalSpend || c.spend)}</td>
                                <td className="py-[11px] px-[4px] text-right font-mono tabular-nums text-[14px]">{c.totalVisits || c.visits || 0}</td>
                                <td className="py-[11px] px-[4px] text-right font-mono tabular-nums text-[14px]">{c.loyaltyPoints || c.points || 0}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </ChartCard>

                  <ChartCard title="Outstanding Balances" sub="Customers that owe money or have credit">
                    <div className="space-y-[10px]">
                      {isLoading ? Array(5).fill(0).map((_,i)=>(<Sk key={i} />))
                        : (customers?.balances || []).map((c) => (
                          <div key={c._id || c.name} className="flex items-center justify-between rounded-xl border border-black/[0.06] px-[14px] py-[10px]">
                            <div>
                              <p className="text-[14px] font-semibold text-on-surface">{c.name}</p>
                              <p className="text-[13px] text-on-surface-variant/60">{c.phone || 'No phone'}</p>
                            </div>
                            <div className="text-right">
                              <p className="font-mono tabular-nums font-bold text-[14px]">{fmt(c.creditBalance)}</p>
                              <p className="text-[13px] text-on-surface-variant/60">{c.tier}</p>
                            </div>
                          </div>
                        ))}
                    </div>
                  </ChartCard>
                </div>
              </div>
            );
          })()}

          {/* ══ INVENTORY ════════════════════════════════════════════════ */}
          {activeTab==='inventory' && (
            <div className="space-y-[16px] animate-fade-in">
              <div className="flex gap-[10px] items-center">
                <div className="relative flex-1 max-w-sm">
                  <span className="material-symbols-outlined absolute left-[12px] top-1/2 -translate-y-1/2 text-on-surface-variant/40" style={{fontSize:'18px'}}>search</span>
                  <input value={invSearch} onChange={e=>{setInvSearch(e.target.value);setInvPage(1);}}
                    placeholder="Search products…" className="input pl-[38px]" />
                </div>
                <span className="text-[13.5px] text-on-surface-variant/60">{inv.total} items</span>
                <button disabled={!canExport} onClick={()=>exportCSV(inv.products.map(p=>`"${p.name}","${p.sku}","${p.category}",${p.stock},${p.reorderLevel},${p.price}`),['Name','SKU','Category','Stock','Reorder','Price'],`inventory_${new Date().toISOString().slice(0,10)}.csv`)} className="btn-secondary text-[13.5px] py-[7px]">
                  <span className="material-symbols-outlined" style={{fontSize:'15px'}}>download</span>CSV
                </button>
              </div>
              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden">
                <div className="w-full overflow-x-auto">
                  <table className="tabular-nums w-full text-left whitespace-nowrap">
                    <thead className="table-head"><tr>
                      <th className="px-[20px] py-[11px]">Product</th>
                      <th className="px-[20px] py-[11px]">SKU</th>
                      <th className="px-[20px] py-[11px]">Category</th>
                      <th className="px-[20px] py-[11px] text-right">Stock</th>
                      <th className="px-[20px] py-[11px] text-right">Reorder</th>
                      <th className="px-[20px] py-[11px] text-right">Stock Value</th>
                      <th className="px-[20px] py-[11px]">Status</th>
                    </tr></thead>
                    <tbody className="divide-y divide-black/[0.04]">
                      {isLoading ? Array(8).fill(0).map((_,i)=>(<tr key={i}><td colSpan={7} className="px-[20px] py-[12px]"><Sk /></td></tr>))
                        : inv.products.map(p=>(
                        <tr key={p._id} className="hover:bg-[#fafbff] transition-colors">
                          <td className="px-[20px] py-[12px] text-[14px] font-semibold text-on-surface">{p.name}</td>
                          <td className="px-[20px] py-[12px] font-mono tabular-nums text-[13px] text-on-surface-variant/60">{p.sku}</td>
                          <td className="px-[20px] py-[12px]"><span className="badge badge-blue">{p.category}</span></td>
                          <td className="px-[20px] py-[12px] text-right">
                            <span className={`font-mono tabular-nums font-extrabold text-[13.5px] ${p.stock===0?'text-red-600':p.stock<=p.reorderLevel?'text-amber-600':'text-on-surface'}`}>{p.stock}</span>
                          </td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums text-[14px] text-on-surface-variant/60">{p.reorderLevel}</td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums font-bold text-indigo-600 text-[14px]">{fmt(p.price*p.stock)}</td>
                          <td className="px-[20px] py-[12px]">
                            <span className={`badge ${p.stock===0?'badge-red':p.stock<=p.reorderLevel?'badge-amber':'badge-green'}`}>
                              {p.stock===0?'Out of Stock':p.stock<=p.reorderLevel?'Low Stock':'In Stock'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {inv.pages > 1 && (
                  <div className="flex items-center justify-between px-[20px] py-[10px] border-t border-black/[0.05] bg-[#fafafa] text-[13.5px]">
                    <span className="text-on-surface-variant/60">Page {invPage} of {inv.pages}</span>
                    <div className="flex gap-[6px]">
                      <button disabled={invPage<=1} onClick={()=>setInvPage(p=>p-1)} className="px-[12px] py-[5px] rounded-lg border border-black/[0.08] bg-white hover:bg-surface-container-low disabled:opacity-40">Prev</button>
                      <span className="px-[12px] py-[5px] rounded-lg bg-primary text-on-primary font-bold">{invPage}</span>
                      <button disabled={invPage>=inv.pages} onClick={()=>setInvPage(p=>p+1)} className="px-[12px] py-[5px] rounded-lg border border-black/[0.08] bg-white hover:bg-surface-container-low disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══ DAILY SALES ══════════════════════════════════════════════ */}
          {activeTab==='daily' && (
            <div className="space-y-[16px] animate-fade-in">
              {daily.length > 0 && (
                <ChartCard title="Daily Revenue" sub="Trend for selected period">
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={daily} barSize={14}>
                      <XAxis dataKey="_id" tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false}
                        tickFormatter={v=>new Date(v).toLocaleDateString('en-KE',{day:'numeric',month:'short'})} />
                      <YAxis tick={{fontSize: 14,fill:'#9ca3af'}} tickLine={false} axisLine={false} width={70} tickFormatter={fmtS} />
                      <Tooltip content={<ChartTip />} />
                      <Bar dataKey="totalRevenue" name="Revenue" fill="#f59e0b" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              )}
              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden">
                <div className="px-[20px] py-[14px] border-b border-black/[0.05] flex items-center justify-between">
                  <h3 className="text-[13.5px] font-bold text-on-surface">Daily Breakdown</h3>
                  <button disabled={!canExport} onClick={()=>exportCSV(daily.map(r=>`${r._id},${r.count},${r.totalRevenue},${r.totalDiscount},${r.totalVat}`),['Date','Transactions','Revenue','Discount','VAT'],`daily_${from}_${to}.csv`)} className="btn-secondary text-[13.5px] py-[7px]">
                    <span className="material-symbols-outlined" style={{fontSize:'15px'}}>download</span>CSV
                  </button>
                </div>
                <div className="w-full overflow-x-auto">
                  <table className="tabular-nums w-full text-left whitespace-nowrap">
                    <thead className="table-head"><tr>
                      <th className="px-[20px] py-[11px]">Date</th>
                      <th className="px-[20px] py-[11px] text-right">Transactions</th>
                      <th className="px-[20px] py-[11px] text-right">Revenue</th>
                      <th className="px-[20px] py-[11px] text-right">Discount</th>
                      <th className="px-[20px] py-[11px] text-right">VAT</th>
                      <th className="px-[20px] py-[11px] text-right">Avg Ticket</th>
                    </tr></thead>
                    <tbody className="divide-y divide-black/[0.04]">
                      {isLoading ? Array(7).fill(0).map((_,i)=>(<tr key={i}><td colSpan={6} className="px-[20px] py-[12px]"><Sk /></td></tr>))
                        : daily.length===0
                        ? (<tr><td colSpan={6} className="px-[20px] py-[48px] text-center text-on-surface-variant/40 text-[14px]">No sales in this period</td></tr>)
                        : daily.map(r=>(
                        <tr key={r._id} className="hover:bg-[#fafbff] transition-colors">
                          <td className="px-[20px] py-[12px] text-[14px] font-bold text-on-surface">{fmtDate(r._id)}</td>
                          <td className="px-[20px] py-[12px] text-right">
                            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-amber-50 text-amber-700 font-bold text-[13.5px]">{r.count}</span>
                          </td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums font-bold text-amber-700 text-[14px]">{fmt(r.totalRevenue)}</td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums text-rose-600 text-[14px]">{fmt(r.totalDiscount)}</td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums text-on-surface-variant/60 text-[14px]">{fmt(r.totalVat)}</td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums text-[14px]">{fmt(r.avgTransaction)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══ END OF DAY ════════════════════════════════════════════════ */}
          {activeTab==='eod' && (
            <div className="space-y-[16px] animate-fade-in">
              <div className="flex items-center gap-[12px] bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] px-[16px] py-[12px]">
                <span className="material-symbols-outlined text-on-surface-variant/40" style={{fontSize:'16px'}}>calendar_today</span>
                <label className="text-[14px] font-semibold text-on-surface-variant">Select Date:</label>
                <input type="date" value={eodDate} onChange={e=>setEodDate(e.target.value)} className="input w-auto" />
              </div>
              {isLoading ? <Sk h="h-[200px]" /> : eod ? (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px]">
                  <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden">
                    <div className="px-[20px] py-[14px] border-b border-black/[0.05] bg-blue-50">
                      <h3 className="text-[13.5px] font-bold text-on-surface">Summary — {fmtDate(eod.date)}</h3>
                    </div>
                    <div className="p-[20px] space-y-[0px]">
                      {[
                        ['Total Revenue',    fmt(eod.summary.totalRevenue),  'payments',      'text-indigo-600'],
                        ['Transactions',     eod.summary.count||0,            'receipt',       'text-on-surface'],
                        ['Total Discounts',  fmt(eod.summary.totalDiscount), 'discount',      'text-amber-600'],
                        ['VAT Collected',    fmt(eod.summary.totalVat),      'percent',       'text-violet-600'],
                        ['Avg Transaction',  fmt(eod.summary.avgTransaction),'shopping_cart', 'text-on-surface'],
                      ].map(([label,val,icon,tc])=>(
                        <div key={label} className="flex items-center gap-[10px] py-[10px] border-b border-black/[0.04] last:border-0">
                          <span className="material-symbols-outlined text-on-surface-variant/40 flex-shrink-0" style={{fontSize:'16px'}}>{icon}</span>
                          <span className="text-[14px] text-on-surface-variant flex-1 min-w-0 truncate">{label}</span>
                          <span className={`font-mono tabular-nums font-bold text-[13.5px] flex-shrink-0 ${tc}`}>{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden">
                    <div className="px-[20px] py-[14px] border-b border-black/[0.05]">
                      <h3 className="text-[13.5px] font-bold text-on-surface">Payment Methods</h3>
                    </div>
                    <div className="p-[20px]">
                      {eod.byPayment.map(p=>(
                        <div key={p._id} className="flex items-center gap-[10px] py-[10px] border-b border-black/[0.04] last:border-0">
                          <span className="text-[14px] font-bold text-on-surface capitalize flex-1 min-w-0 truncate">{p._id}</span>
                          <div className="text-right flex-shrink-0">
                            <p className="font-mono tabular-nums font-bold text-indigo-600 text-[13.5px]">{fmt(p.total)}</p>
                            <p className="text-[13px] text-on-surface-variant/50">{p.count} transactions</p>
                          </div>
                        </div>
                      ))}
                      {eod.topProducts?.length > 0 && (
                        <div className="mt-[14px] pt-[14px] border-t border-black/[0.05]">
                          <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-on-surface-variant/50 mb-[10px]">Top Products</p>
                          {eod.topProducts.map((p,i)=>(
                            <div key={i} className="flex justify-between text-[13.5px] py-[5px]">
                              <span className="text-on-surface flex items-center gap-[6px]">
                                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[12.5px] font-bold text-white" style={{background:colors[i%colors.length]}}>{i+1}</span>
                                {p.name}
                              </span>
                              <span className="font-mono tabular-nums font-bold text-on-surface-variant/60">{p.qty} sold</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : <div className="bg-white rounded-2xl border border-black/[0.06] p-[48px] text-center">
                <span className="material-symbols-outlined text-on-surface-variant/20 block mb-[8px]" style={{fontSize:'40px'}}>nightlight</span>
                <p className="text-[14px] text-on-surface-variant/40">No data for selected date</p>
              </div>}
            </div>
          )}

          {/* ══ AUDIT TRAIL ══════════════════════════════════════════════ */}
          {activeTab==='audit' && (
            <div className="space-y-[16px] animate-fade-in">
              <div className="flex gap-[10px] flex-wrap items-center">
                <div className="relative flex-1 min-w-[200px]">
                  <span className="material-symbols-outlined absolute left-[12px] top-1/2 -translate-y-1/2 text-on-surface-variant/40" style={{fontSize:'18px'}}>search</span>
                  <input value={auditSearch} onChange={e=>{setAuditSearch(e.target.value);setAuditPage(1);}}
                    placeholder="Search user, receipt…" className="input pl-[38px]" />
                </div>
                <span className="text-[13.5px] text-on-surface-variant/60 ml-auto">{audit.total} entries</span>
                <button disabled={!canExport} onClick={()=>exportCSV(
                  audit.entries.map(e=>`"${fmtDT(e.date)}","${e.user}","${e.action}","${e.description.replace(/"/g,'""')}","${e.ref}"`),
                  ['Date','User','Action','Description','Receipt'],
                  `audit_${from}_${to}.csv`
                )} className="btn-secondary text-[13.5px] py-[7px]">
                  <span className="material-symbols-outlined" style={{fontSize:'15px'}}>download</span>CSV
                </button>
              </div>

              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.06)] overflow-hidden">
                <div className="w-full overflow-x-auto">
                  <table className="tabular-nums w-full text-left whitespace-nowrap">
                    <thead className="table-head"><tr>
                      <th className="px-[20px] py-[11px]">Date & Time</th>
                      <th className="px-[20px] py-[11px]">User</th>
                      <th className="px-[20px] py-[11px]">Action</th>
                      <th className="px-[20px] py-[11px]">Description</th>
                      <th className="px-[20px] py-[11px] text-right">Receipt</th>
                    </tr></thead>
                    <tbody className="divide-y divide-black/[0.04]">
                      {isLoading ? Array(5).fill(0).map((_,i)=>(<tr key={i}><td colSpan={5} className="px-[20px] py-[12px]"><Sk /></td></tr>))
                        : audit.entries.length===0
                        ? (<tr><td colSpan={5} className="px-[20px] py-[48px] text-center text-on-surface-variant/40 text-[14px]">No entries found</td></tr>)
                        : audit.entries.map((e,i)=>(
                        <tr key={i} className="hover:bg-[#fafbff] transition-colors">
                          <td className="px-[20px] py-[12px] text-[13px] font-mono tabular-nums text-on-surface-variant/60">{fmtDT(e.date)}</td>
                          <td className="px-[20px] py-[12px] text-[14px] font-bold text-on-surface">{e.user}</td>
                          <td className="px-[20px] py-[12px]">
                            <span className={`badge ${e.action==='Sale'?'badge-green':e.action==='Refund'?'badge-red':'badge-amber'}`}>{e.action}</span>
                          </td>
                          <td className="px-[20px] py-[12px] text-[13.5px] text-on-surface-variant max-w-[280px] truncate">{e.description}</td>
                          <td className="px-[20px] py-[12px] text-right font-mono tabular-nums text-[13px] text-on-surface-variant/60">{e.ref}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {audit.pages > 1 && (
                  <div className="flex items-center justify-between px-[20px] py-[10px] border-t border-black/[0.05] bg-[#fafafa] text-[13.5px]">
                    <span className="text-on-surface-variant/60">Page {auditPage} of {audit.pages}</span>
                    <div className="flex gap-[6px]">
                      <button disabled={auditPage<=1} onClick={()=>setAuditPage(p=>p-1)} className="px-[12px] py-[5px] rounded-lg border border-black/[0.08] bg-white hover:bg-surface-container-low disabled:opacity-40">Prev</button>
                      <span className="px-[12px] py-[5px] rounded-lg bg-primary text-on-primary font-bold">{auditPage}</span>
                      <button disabled={auditPage>=audit.pages} onClick={()=>setAuditPage(p=>p+1)} className="px-[12px] py-[5px] rounded-lg border border-black/[0.08] bg-white hover:bg-surface-container-low disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

            </div>{/* end space-y */}
          </div>{/* end right overflow-y-auto */}
        </main>
      </div>{/* end flex-col */}
    </div>
  );
}

