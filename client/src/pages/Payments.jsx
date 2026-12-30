import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageLayout, EmptyState, SkeletonRows, ErrorBanner } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { useAuth } from '../context/AuthContext';

const METHODS = {
  cash: { label: 'Cash', icon: 'payments', tone: 'bg-blue-50 text-blue-700' },
  card: { label: 'Card', icon: 'credit_card', tone: 'bg-violet-50 text-violet-700' },
  mpesa: { label: 'M-Pesa', icon: 'phone_android', tone: 'bg-emerald-50 text-emerald-700' },
  split: { label: 'Split', icon: 'call_split', tone: 'bg-amber-50 text-amber-700' },
};
const fmt = value => `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

export default function Payments() {
  const { user } = useAuth();
  const canReviewPayments = ['admin', 'manager'].includes(user?.role);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [period, setPeriod] = useState('today');
  const [reloadToken, setReloadToken] = useState(0);
  const [unclaimed, setUnclaimed] = useState([]);

  const refetch = useCallback(() => setReloadToken(value => value + 1), []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setLoadError('');
      const date = period === 'today' ? new Date().toISOString().slice(0, 10) : '';
      try {
        const { data } = await api.get('/sales', { params: { limit: 100, ...(date ? { date } : {}) } });
        if (active) setSales(data.sales || []);
      } catch (err) {
        if (active) setLoadError(getApiErrorMessage(err, 'Failed to load payment activity'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [period, reloadToken]);

  useEffect(() => {
    if (!canReviewPayments) return undefined;
    let active = true;
    api.get('/mpesa/unclaimed')
      .then(({ data }) => { if (active) setUnclaimed(Array.isArray(data) ? data : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [canReviewPayments, period]);

  const completed = useMemo(() => sales.filter(sale => sale.status === 'completed'), [sales]);
  const total = completed.reduce((sum, sale) => sum + Number(sale.grandTotal || 0), 0);
  const breakdown = useMemo(() => Object.entries(METHODS).map(([key, method]) => {
    const rows = completed.filter(sale => sale.paymentMethod === key);
    return { key, ...method, count: rows.length, amount: rows.reduce((sum, sale) => sum + Number(sale.grandTotal || 0), 0) };
  }), [completed]);

  return <PageLayout title="Payments" subtitle="Track money collected across every checkout">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-[13px] uppercase tracking-[0.12em] text-on-surface-variant/55 font-bold">Collection overview</p>
        <p className="text-[14px] text-on-surface-variant mt-0.5">{period === 'today' ? "Today's settled payments" : 'Recent settled payments'}</p>
      </div>
      <div className="flex gap-1 rounded-xl bg-surface-container-low p-1">
        <button onClick={() => setPeriod('today')} className={`px-3.5 py-1.5 rounded-lg text-[14px] font-semibold transition-all ${period === 'today' ? 'bg-surface text-primary shadow-sm' : 'text-on-surface-variant'}`}>Today</button>
        <button onClick={() => setPeriod('recent')} className={`px-3.5 py-1.5 rounded-lg text-[14px] font-semibold transition-all ${period === 'recent' ? 'bg-surface text-primary shadow-sm' : 'text-on-surface-variant'}`}>Recent</button>
      </div>
    </div>

    <ErrorBanner message={loadError} onRetry={refetch} onDismiss={() => setLoadError('')} />

    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="card p-5 md:col-span-2">
        <p className="text-[13px] uppercase tracking-[0.1em] text-on-surface-variant/55 font-bold">Total collected</p>
        <div className="flex items-end justify-between mt-3">
          <strong className="font-mono tabular-nums text-[25px] text-on-surface font-extrabold">{fmt(total)}</strong>
          <span className="badge badge-green"><span className="material-symbols-outlined" style={{ fontSize: '14px' }}>verified</span> Settled</span>
        </div>
        <div className="h-1.5 rounded-full bg-surface-container-low mt-4 overflow-hidden">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, total ? 100 : 0)}%` }} />
        </div>
        <p className="text-[13.5px] text-on-surface-variant/55 mt-2 tabular-nums">{completed.length} completed transactions</p>
      </div>
      <div className="card p-5">
        <p className="text-[13px] uppercase tracking-[0.1em] text-on-surface-variant/55 font-bold">Average payment</p>
        <strong className="block font-mono tabular-nums text-[21px] text-on-surface font-extrabold mt-3">{fmt(completed.length ? total / completed.length : 0)}</strong>
        <p className="text-[13.5px] text-on-surface-variant/55 mt-2">per completed sale</p>
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {breakdown.map(method => (
        <div className="card p-5" key={method.key}>
          <div className="flex items-center justify-between">
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${method.tone}`}>
              <span className="material-symbols-outlined icon-fill" style={{ fontSize: '18px' }}>{method.icon}</span>
            </span>
            <span className="text-[13px] text-on-surface-variant/55 font-medium tabular-nums">{method.count} sales</span>
          </div>
          <p className="text-[14px] text-on-surface-variant mt-4">{method.label}</p>
          <strong className="block font-mono tabular-nums text-[16px] text-on-surface mt-1 font-bold">{fmt(method.amount)}</strong>
        </div>
      ))}
    </div>

    {canReviewPayments && unclaimed.length > 0 && (
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-line/70">
          <h3 className="text-[14px] font-bold text-on-surface">Unclaimed M-Pesa payments</h3>
          <p className="text-[13.5px] text-on-surface-variant/55 mt-0.5">
            Payments confirmed by Safaricom that are not linked to a sale yet.
          </p>
        </div>
        <div className="table-sticky overflow-auto max-h-[70vh]">
          <table className="w-full text-left tabular-nums">
            <thead className="table-head"><tr>{['Checkout ID', 'M-Pesa Ref', 'Phone', 'Amount', 'Confirmed'].map(label => <th key={label} className="px-md py-md">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-black/[0.04]">
              {unclaimed.map(entry => (
                <tr className="table-row" key={entry._id}>
                  <td className="px-md py-md font-mono tabular-nums text-[13px] text-on-surface-variant">{entry.checkoutRequestId}</td>
                  <td className="px-md py-md font-mono tabular-nums text-[13px] font-semibold text-primary">{entry.mpesaRef || 'Pending receipt'}</td>
                  <td className="px-md py-md font-mono tabular-nums text-[13.5px]">{entry.phone}</td>
                  <td className="px-md py-md font-mono tabular-nums font-bold text-on-surface">{fmt(entry.amount ?? entry.requestedAmount)}</td>
                  <td className="px-md py-md text-[13.5px] text-on-surface-variant">{new Date(entry.createdAt).toLocaleString('en-KE')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )}

    <div className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-line/70 flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-bold text-on-surface">Payment ledger</h3>
          <p className="text-[13.5px] text-on-surface-variant/55 mt-0.5">References and settlement details from sales</p>
        </div>
        <button onClick={refetch} className="btn-secondary py-2 text-[13.5px]">
          <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>refresh</span>Refresh
        </button>
      </div><div className="table-sticky overflow-auto max-h-[70vh]"><table className="w-full text-left tabular-nums"><thead className="table-head"><tr>{['Receipt', 'Method', 'Reference', 'Cashier', 'Amount', 'Settled'].map(label => <th key={label} className="px-md py-md">{label}</th>)}</tr></thead><tbody className="divide-y divide-black/[0.04]">{loading ? <SkeletonRows count={6} cols={6} /> : completed.map(sale => { const method = METHODS[sale.paymentMethod] || METHODS.cash; return <tr className="table-row" key={sale._id}><td className="px-md py-md font-mono text-[13.5px] font-semibold text-primary">{sale.receiptNumber}</td><td className="px-md py-md"><span className="inline-flex items-center gap-1.5 text-body-sm text-on-surface"><span className="material-symbols-outlined" style={{ fontSize: '15px' }}>{method.icon}</span>{method.label}</span></td><td className="px-md py-md font-mono text-[13px] text-on-surface-variant">{sale.mpesaRef || (sale.paymentMethod === 'cash' ? 'Cash drawer' : sale.paymentMethod === 'card' ? 'Card terminal' : 'Multiple methods')}</td><td className="px-md py-md text-body-sm text-on-surface-variant">{sale.cashierName || sale.cashier?.name || '—'}</td><td className="px-md py-md font-mono font-bold text-on-surface">{fmt(sale.grandTotal)}</td><td className="px-md py-md text-[13.5px] text-on-surface-variant">{new Date(sale.createdAt).toLocaleString('en-KE')}</td></tr>; })}{!loading && !completed.length && <tr><td colSpan={6}><EmptyState icon="payments" title="No settled payments" message="Completed sales will appear here once a payment is collected." /></td></tr>}</tbody></table></div></div>
  </PageLayout>;
}
