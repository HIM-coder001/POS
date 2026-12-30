import { useState, useEffect, useCallback } from 'react';
import { Wine } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { ErrorBanner } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  MIN_AGE_YEARS,
  formatDob,
  formatVerifiedAt,
} from '../config/liquor';
import toast from 'react-hot-toast';

const PAGE_SIZE = 20;

const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

export default function Liquor() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canEdit = permissions.includes('products_edit');

  const [products, setProducts] = useState([]);
  const [stats, setStats] = useState({ total: 0, restricted: 0 });
  const [productSearch, setProductSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [productsLoading, setProductsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [togglingId, setTogglingId] = useState(null);

  const [verifications, setVerifications] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [verificationSearch, setVerificationSearch] = useState('');
  const [verificationsLoading, setVerificationsLoading] = useState(true);

  const fetchProducts = useCallback(async () => {
    try {
      setProductsLoading(true);
      setLoadError('');
      const params = {};
      if (productSearch.trim()) params.search = productSearch.trim();
      if (filter !== 'all') params.filter = filter;
      const { data } = await api.get('/liquor/products', { params });
      setProducts(Array.isArray(data.products) ? data.products : []);
      setStats(data.stats || { total: 0, restricted: 0 });
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to load products');
      setLoadError(message);
      toast.error(message);
    } finally {
      setProductsLoading(false);
    }
  }, [productSearch, filter]);

  const fetchVerifications = useCallback(async () => {
    try {
      setVerificationsLoading(true);
      const params = { page, limit: PAGE_SIZE };
      if (verificationSearch.trim()) params.search = verificationSearch.trim();
      const { data } = await api.get('/liquor/verifications', { params });
      setVerifications(Array.isArray(data.verifications) ? data.verifications : []);
      setTotal(data.total ?? 0);
      setPages(Math.max(1, data.pages ?? 1));
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to load verification log');
      setLoadError(message);
      toast.error(message);
    } finally {
      setVerificationsLoading(false);
    }
  }, [page, verificationSearch]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchProducts();
    };
    void run();
    return () => { active = false; };
  }, [fetchProducts]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchVerifications();
    };
    void run();
    return () => { active = false; };
  }, [fetchVerifications]);

  const toggleRestriction = async (product) => {
    if (!canEdit || togglingId) return;
    const nextValue = !(product.ageRestricted === true);
    try {
      setTogglingId(product._id);
      const { data } = await api.put(`/liquor/products/${product._id}`, { ageRestricted: nextValue });
      const applied = data?.ageRestricted === true;
      setProducts(prev => prev.map((p) => (p._id === product._id ? { ...p, ageRestricted: applied } : p)));
      setStats(prev => ({
        ...prev,
        restricted: Math.max(0, prev.restricted + (applied ? 1 : -1)),
      }));
      toast.success(applied ? `Marked ${product.name} as 18+` : `Removed 18+ restriction from ${product.name}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update age restriction'));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Liquor & Age Verification" subtitle="Restricted products and checkout verification log" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8 space-y-6">
          <ErrorBanner message={loadError} onRetry={fetchProducts} onDismiss={() => setLoadError('')} />

          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <Wine className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[18px] font-extrabold text-on-surface">Age-restricted sales</h1>
              <p className="text-[13.5px] text-on-surface-variant/70 mt-0.5">
                Restricted products require a customer with date of birth and national ID at checkout. Every verified sale is logged.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4" data-testid="liquor-kpi-restricted">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Restricted products</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.restricted}</p>
            </div>
            <div className="card p-4" data-testid="liquor-kpi-total">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Products tracked</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.total}</p>
            </div>
            <div className="card p-4" data-testid="liquor-kpi-verifications">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Verifications logged</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{total}</p>
            </div>
            <div className="card p-4" data-testid="liquor-kpi-min-age">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Minimum age</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{MIN_AGE_YEARS}+</p>
            </div>
          </div>

          <section className="card overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-on-surface">Restricted products</h2>
                <p className="text-[13px] text-muted">Mark products that can only be sold to verified customers aged {MIN_AGE_YEARS}+.</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  aria-label="Search products"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search products…"
                  className="input sm:w-56"
                />
                <select
                  aria-label="Product filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="input sm:w-40"
                >
                  <option value="all">All products</option>
                  <option value="restricted">Restricted only</option>
                </select>
              </div>
            </div>

            {productsLoading ? (
              <div className="p-4 space-y-2">
                {Array(3).fill(0).map((_, i) => <div key={i} className="h-14 rounded-lg bg-surface-container-low animate-pulse" />)}
              </div>
            ) : products.length === 0 ? (
              <div className="p-10 text-center text-muted">
                <p className="text-[13.5px]">No products match this view.</p>
              </div>
            ) : (
              <div className="divide-y divide-line/70">
                {products.map((product) => {
                  const restricted = product.ageRestricted === true;
                  return (
                    <div key={product._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-[13.5px] font-bold text-on-surface truncate">{product.name}</p>
                          {restricted && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-bold text-amber-800 ring-1 ring-inset ring-amber-500/20">
                              18+ restricted
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-muted font-mono mt-0.5">
                          {[product.sku, product.category].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <span className="text-[13px] text-muted tabular-nums">{fmt(product.price)}</span>
                        <button
                          type="button"
                          onClick={() => toggleRestriction(product)}
                          disabled={!canEdit || togglingId === product._id}
                          className={restricted ? 'btn-secondary min-h-9 px-3 text-[13px]' : 'btn-primary min-h-9 px-3 text-[13px]'}
                          title={canEdit ? undefined : 'Requires product edit permission'}
                        >
                          {togglingId === product._id ? 'Saving…' : restricted ? 'Remove 18+' : 'Mark 18+'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!canEdit && (
              <p className="px-4 sm:px-5 py-3 text-[13px] text-muted border-t border-line/70">
                You can view restrictions; changing them requires the product edit permission.
              </p>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-on-surface">Verification log</h2>
                <p className="text-[13px] text-muted">Audit trail of verified age-restricted checkouts.</p>
              </div>
              <input
                aria-label="Search verifications"
                value={verificationSearch}
                onChange={(e) => { setVerificationSearch(e.target.value); setPage(1); }}
                placeholder="Search receipt, customer or ID…"
                className="input sm:w-72"
              />
            </div>

            {verificationsLoading ? (
              <div className="p-4 space-y-2">
                {Array(3).fill(0).map((_, i) => <div key={i} className="h-14 rounded-lg bg-surface-container-low animate-pulse" />)}
              </div>
            ) : verifications.length === 0 ? (
              <div className="p-10 text-center text-muted">
                <p className="text-[13.5px]">No age verification records yet.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-surface-container-low text-muted uppercase text-[12px] tracking-wide">
                    <tr>
                      <th className="px-4 py-2.5 font-bold">Receipt</th>
                      <th className="px-4 py-2.5 font-bold">Date</th>
                      <th className="px-4 py-2.5 font-bold">Customer</th>
                      <th className="px-4 py-2.5 font-bold">DOB / Age</th>
                      <th className="px-4 py-2.5 font-bold">National ID</th>
                      <th className="px-4 py-2.5 font-bold">Restricted items</th>
                      <th className="px-4 py-2.5 font-bold">Verified by</th>
                      <th className="px-4 py-2.5 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {verifications.map((entry) => (
                      <tr key={entry._id || entry.saleId} data-testid={`verification-row-${entry.receiptNumber}`}>
                        <td className="px-4 py-3 font-mono font-bold text-primary whitespace-nowrap">{entry.receiptNumber}</td>
                        <td className="px-4 py-3 text-muted whitespace-nowrap">{formatVerifiedAt(entry.verifiedAt || entry.createdAt)}</td>
                        <td className="px-4 py-3 font-semibold text-on-surface whitespace-nowrap">{entry.customerName || '—'}</td>
                        <td className="px-4 py-3 text-on-surface whitespace-nowrap">
                          {formatDob(entry.dateOfBirth)} <span className="text-muted">({entry.ageAtPurchase} yrs)</span>
                        </td>
                        <td className="px-4 py-3 font-mono text-on-surface whitespace-nowrap">{entry.nationalId || '—'}</td>
                        <td className="px-4 py-3 text-on-surface">
                          {(entry.items || []).map((item) => `${item.name} ×${item.quantity}`).join(', ') || '—'}
                        </td>
                        <td className="px-4 py-3 text-muted whitespace-nowrap">{entry.verifiedByName || '—'}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold capitalize ${
                            entry.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : entry.status === 'refunded'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-700'
                          }`}>{entry.status || 'completed'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {pages > 1 && (
              <div className="p-3 border-t border-line/70 flex items-center justify-between text-[13px] text-muted tabular-nums">
                <span>Page {page} of {pages} · {total} verifications</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="btn-secondary min-h-9 px-3 text-[13px]"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pages, p + 1))}
                    disabled={page >= pages}
                    className="btn-secondary min-h-9 px-3 text-[13px]"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
