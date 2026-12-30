import { useState, useEffect, useCallback } from 'react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { ErrorBanner, Pagination } from '../components/ui';
import { useSettings } from '../context/SettingsContext';
import { isModuleEnabled } from '../config/industries';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { formatDob } from '../config/liquor';
import toast from 'react-hot-toast';

const PAGE_SIZE = 30;

const TIERS = { Platinum: 'bg-purple-100 text-purple-800', Gold: 'bg-yellow-100 text-yellow-800', Silver: 'bg-gray-100 text-gray-700', Bronze: 'bg-orange-100 text-orange-800' };
const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;

export default function Customers() {
  const { settings } = useSettings();
  const wholesaleEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'wholesale');
  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [tier, setTier] = useState('');
  const [selected, setSelected] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '', dateOfBirth: '', nationalId: '', isWholesale: false, creditLimit: '' });

  const fetchCustomers = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const params = { page, limit: PAGE_SIZE };
      if (search) params.search = search;
      if (tier) params.tier = tier;
      const { data } = await api.get('/customers', { params });
      const list = Array.isArray(data) ? data : (data.customers || []);
      setCustomers(Array.isArray(data) ? list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : list);
      setTotal(Array.isArray(data) ? list.length : (data.total ?? list.length));
      setPages(Array.isArray(data) ? Math.max(1, Math.ceil(list.length / PAGE_SIZE)) : (data.pages || 1));
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to load customers');
      setLoadError(message);
      toast.error(message);
    } finally { setLoading(false); }
  }, [page, search, tier]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchCustomers();
    };
    void run();
    return () => { active = false; };
  }, [fetchCustomers]);

  const viewCustomer = async (id) => {
    try {
      setDetailLoading(true);
      const { data } = await api.get(`/customers/${id}`);
      setSelected(data);
    } catch { toast.error('Failed to load customer'); }
    finally { setDetailLoading(false); }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      const { isWholesale, creditLimit, ...baseForm } = form;
      const payload = {
        ...baseForm,
        dateOfBirth: form.dateOfBirth || undefined,
        nationalId: form.nationalId.trim() || undefined,
      };
      if (wholesaleEnabled && isWholesale) {
        payload.isWholesale = true;
        payload.creditLimit = Number(creditLimit) || 0;
      }
      await api.post('/customers', payload);
      toast.success('Customer added');
      setShowAdd(false);
      setForm({ name: '', phone: '', email: '', notes: '', dateOfBirth: '', nationalId: '', isWholesale: false, creditLimit: '' });
      fetchCustomers();
    } catch (err) { toast.error(err.response?.data?.message || 'Failed'); }
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Customers" subtitle={`${total} registered customers`} />
        <div className="flex-1 flex min-h-0 overflow-hidden pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
            {/* Left: Customer List */}
            <div className={`flex-1 min-w-0 flex flex-col overflow-hidden px-4 sm:px-6 py-5 ${selected ? 'hidden xl:flex' : 'flex'}`}>
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                <div>
                  <h1 className="text-[18px] font-extrabold text-on-surface">Customer Directory</h1>
                  <p className="text-[14px] text-on-surface-variant/60 mt-0.5 tabular-nums">{total} registered customers</p>
                </div>
              <button onClick={() => setShowAdd(true)} className="btn-primary w-full sm:w-auto min-h-12" style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)' }}>
                <span className="material-symbols-outlined text-xl">person_add</span>Add Customer
              </button>
            </div>

              {/* Search + filter */}
              <div className="flex flex-col sm:flex-row gap-3 mb-5">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40" style={{ fontSize: '18px' }}>search</span>
                  <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
                    placeholder="Search by name or phone…" className="input pl-10" />
                </div>
                <select value={tier} onChange={e => { setTier(e.target.value); setPage(1); }} className="input sm:w-36">
                  <option value="">All Tiers</option>
                  {['Platinum','Gold','Silver','Bronze'].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>

              <ErrorBanner message={loadError} onRetry={fetchCustomers} onDismiss={() => setLoadError('')} className="mb-4" />

              {/* Customer list */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {loading ? Array(4).fill(0).map((_, i) => (
                  <div key={i} className="h-20 bg-surface-container-low rounded-2xl animate-pulse" />
                )) : customers.map(c => (
                  <button key={c._id} onClick={() => viewCustomer(c._id)}
                    className={`w-full card p-4 flex items-center gap-3 text-left transition-all hover:shadow-card-hover ${
                      selected?._id === c._id ? 'ring-2 ring-primary/30' : ''}`}>
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center text-on-primary font-bold text-[14px] flex-shrink-0"
                      style={{ background: 'var(--color-primary)' }}>
                      {c.name?.[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-[14px] font-bold text-on-surface truncate">{c.name}</h3>
                        <span className={`badge text-[13px] px-1.5 py-0.5 ${TIERS[c.tier]}`}>{c.tier}</span>
                        {c.isWholesale && (
                          <span className="badge text-[13px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800">Wholesale</span>
                        )}
                      </div>
                      <p className="text-[13.5px] text-on-surface-variant/60 font-mono tabular-nums mt-0.5">{c.phone}</p>
                    </div>
                    <div className="text-right flex-shrink-0 hidden sm:block tabular-nums">
                      <p className="text-[14px] font-bold font-mono tabular-nums text-primary">{fmt(c.totalSpend)}</p>
                      <p className="text-[13px] text-on-surface-variant/55 tabular-nums">{c.totalVisits} visits</p>
                    </div>
                  </button>
                ))}
                {!loading && !customers.length && !loadError && (
                  <div className="text-center py-16 text-on-surface-variant/30">
                    <span className="material-symbols-outlined text-5xl block mb-2">group_off</span>
                    <p className="text-[14px]">No customers found</p>
                  </div>
                )}
              </div>
              {pages > 1 && (
                <div className="flex-shrink-0 pt-2 tabular-nums">
                  <Pagination page={page} pages={pages} total={total} showing={customers.length}
                    onPrev={() => setPage(p => Math.max(1, p - 1))}
                    onNext={() => setPage(p => Math.min(pages, p + 1))} />
                </div>
              )}
            </div>

          {/* Right: Detail Panel */}
          <aside className={`w-full xl:w-[360px] flex-shrink-0 flex flex-col overflow-hidden border-l border-line transition-all ${selected ? '' : 'hidden xl:flex'}`}
            style={{ background: 'var(--color-surface)' }}>
            {!selected ? (
              <div className="flex-1 flex flex-col items-center justify-center text-on-surface-variant p-6">
                <span className="material-symbols-outlined text-6xl mb-4 opacity-20">person</span>
                <p className="text-[14px] text-center">Select a customer to view their details</p>
              </div>
            ) : detailLoading ? (
              <div className="flex-1 flex items-center justify-center"><span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span></div>
            ) : (
              <div className="flex-1 overflow-y-auto">
                <div className="p-6 bg-tint text-ink border-b border-line">
                  <div className="flex items-center gap-4 mb-6">
                    <div className="w-16 h-16 rounded-full bg-primary text-on-primary flex items-center justify-center text-2xl font-bold">
                      {selected.name?.[0]}
                    </div>
                    <div>
                      <h2 className="text-[15px] font-bold">{selected.name}</h2>
                      <p className="text-[13.5px] text-muted font-mono tabular-nums">{selected.phone}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 tabular-nums">
                    <div className="text-center bg-surface border border-line rounded-lg p-3">
                      <p className="text-[13px] text-muted">Loyalty</p>
                      <p className="text-lg font-bold text-primary tabular-nums">{Number(selected.loyaltyPoints || 0).toLocaleString()}</p>
                    </div>
                    <div className="text-center bg-surface border border-line rounded-lg p-3">
                      <p className="text-[13px] text-muted">Total Spend</p>
                      <p className="text-base font-bold text-primary tabular-nums truncate" title={fmt(selected.totalSpend)}>{fmt(selected.totalSpend)}</p>
                    </div>
                    <div className="text-center bg-surface border border-line rounded-lg p-3">
                      <p className="text-[13px] text-muted">Visits</p>
                      <p className="text-lg font-bold text-primary tabular-nums">{selected.totalVisits || 0}</p>
                    </div>
                  </div>
                </div>
                <div className="p-6 space-y-6">
                  {/* Tier badge */}
                  <div className="flex items-center gap-2">
                    <span className={`px-4 py-1 text-[13.5px] font-bold rounded-full ${TIERS[selected.tier]}`}>
                      {selected.tier} Member
                    </span>
                    <span className="text-[13.5px] text-on-surface-variant">
                      {selected.lastPurchase ? `Last: ${new Date(selected.lastPurchase).toLocaleDateString('en-KE')}` : 'No purchases'}
                    </span>
                  </div>
                  {/* Contact */}
                  {selected.email && (
                    <div className="flex items-center gap-2 text-[14px] text-on-surface-variant">
                      <span className="material-symbols-outlined text-[13.5px]">email</span>{selected.email}
                    </div>
                  )}
                  <div className="rounded-lg border border-line bg-surface-container-low p-4 space-y-2 text-[13.5px]">
                    <p className="text-[13px] font-bold uppercase tracking-wide text-muted">Age verification identity</p>
                    <div className="flex justify-between gap-3">
                      <span className="text-on-surface-variant">Date of birth</span>
                      <span className="font-medium text-on-surface tabular-nums">
                        {selected.dateOfBirth ? formatDob(selected.dateOfBirth) : 'Not captured'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-on-surface-variant">National ID</span>
                      <span className="font-mono font-medium text-on-surface">
                        {selected.nationalId || 'Not captured'}
                      </span>
                    </div>
                  </div>
                  {(selected.isWholesale || Number(selected.creditLimit) > 0) && (
                    <div className="rounded-lg border border-line bg-surface-container-low p-4 space-y-2 text-[13.5px]" data-testid="customer-wholesale">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-[13px] font-bold uppercase tracking-wide text-muted">Wholesale credit account</p>
                        <span className="text-[13px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {selected.isWholesale ? 'Wholesale' : 'Credit limit'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-on-surface-variant">Credit limit</span>
                        <span className="font-mono font-medium text-on-surface tabular-nums">{fmt(selected.creditLimit)}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-on-surface-variant">Outstanding</span>
                        <span className="font-mono font-medium text-on-surface tabular-nums">{fmt(Math.max(0, Number(selected.creditBalance) || 0))}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-on-surface-variant">Available credit</span>
                        <span className="font-mono font-medium text-on-surface tabular-nums">
                          {fmt(Math.max(0, Number(selected.creditLimit || 0) - Number(selected.creditBalance || 0)))}
                        </span>
                      </div>
                    </div>
                  )}
                  {selected.creditBalance != null && (
                    <div className="flex items-center justify-between rounded-lg bg-surface-container px-4 py-3 text-[14px]">
                      <span className="text-on-surface-variant">Credit Balance</span>
                      <span className="font-mono font-bold tabular-nums text-primary">{fmt(selected.creditBalance)}</span>
                    </div>
                  )}
                  {/* Purchase History */}
                  <div>
                    <h4 className="text-[14px] font-bold text-on-surface mb-4">Recent Purchases</h4>
                    <div className="space-y-2">
                      {(selected.purchaseHistory || []).slice(-5).reverse().map((h, i) => (
                        <div key={i} className="flex justify-between items-center p-4 bg-surface-container rounded-lg">
                          <div>
                            <p className="text-[14px] font-medium">{h.items?.slice(0, 30) || 'Items'}{h.items?.length > 30 ? '…' : ''}</p>
                            <p className="text-[13.5px] text-on-surface-variant">{new Date(h.date).toLocaleDateString('en-KE')}</p>
                          </div>
                          <span className="font-mono tabular-nums text-[13.5px] font-bold text-primary">{fmt(h.amount)}</span>
                        </div>
                      ))}
                      {!selected.purchaseHistory?.length && (
                        <p className="text-[13.5px] text-on-surface-variant py-4 text-center">No purchase history</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* Add Customer Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/55 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
          <div className="rounded-t-3xl sm:rounded-2xl shadow-overlay w-full max-w-sm p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 animate-fade-in max-h-[92dvh] overflow-y-auto" style={{ background: 'var(--color-surface)' }}>
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-[15px] font-bold">New Customer</h3>
              <button onClick={() => setShowAdd(false)} className="text-on-surface-variant hover:text-primary"><span className="material-symbols-outlined">close</span></button>
            </div>
            <form onSubmit={handleAdd} className="space-y-4">
              <div><label className="label">Full Name</label><input required value={form.name} onChange={e => setForm(p => ({...p, name: e.target.value}))} className="input" /></div>
              <div><label className="label">Phone Number</label><input required value={form.phone} onChange={e => setForm(p => ({...p, phone: e.target.value}))} className="input font-mono tabular-nums" placeholder="+254 7XX XXX XXX" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Date of birth</label><input type="date" value={form.dateOfBirth} onChange={e => setForm(p => ({...p, dateOfBirth: e.target.value}))} className="input tabular-nums" /></div>
                <div><label className="label">National ID</label><input value={form.nationalId} onChange={e => setForm(p => ({...p, nationalId: e.target.value}))} className="input font-mono" placeholder="e.g. 12345678" /></div>
              </div>
              <div><label className="label">Email (Optional)</label><input type="email" value={form.email} onChange={e => setForm(p => ({...p, email: e.target.value}))} className="input" /></div>
              <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm(p => ({...p, notes: e.target.value}))} className="input" rows="2" /></div>
              {wholesaleEnabled && (
                <>
                  <label className="flex items-center gap-2 text-[13.5px] font-semibold text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isWholesale}
                      onChange={e => setForm(p => ({ ...p, isWholesale: e.target.checked }))}
                    />
                    Wholesale customer
                  </label>
                  {form.isWholesale && (
                    <div>
                      <label className="label">Credit limit (KES)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.creditLimit}
                        onChange={e => setForm(p => ({ ...p, creditLimit: e.target.value }))}
                        className="input font-mono tabular-nums"
                      />
                    </div>
                  )}
                </>
              )}
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary flex-1 justify-center min-h-11">Cancel</button>
                <button type="submit" className="btn-primary flex-1 justify-center min-h-11">Add Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
