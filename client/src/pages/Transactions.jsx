/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect } from 'react';
import { PageLayout, SearchInput, Pagination, EmptyState, SkeletonRows } from '../components/ui';
import api from '../services/api';
import toast from 'react-hot-toast';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';

const PAYMENT_STYLE = {
  mpesa:  { bg: 'bg-emerald-50', text: 'text-emerald-700', icon: 'phone_android', label: 'M-Pesa' },
  cash:   { bg: 'bg-blue-50',   text: 'text-blue-700',   icon: 'payments',      label: 'Cash'   },
  card:   { bg: 'bg-violet-50', text: 'text-violet-700', icon: 'credit_card',   label: 'Card'   },
  split:  { bg: 'bg-amber-50',  text: 'text-amber-700',  icon: 'call_split',    label: 'Split'  },
};

const STATUS_STYLE = {
  completed: { bg: 'bg-emerald-50', text: 'text-emerald-700', label: 'Completed' },
  refunded:  { bg: 'bg-red-50',     text: 'text-red-700',     label: 'Refunded'  },
  voided:    { bg: 'bg-gray-100',   text: 'text-gray-600',    label: 'Voided'    },
};

const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

export default function Transactions() {
  const { settings } = useSettings();
  const { user } = useAuth();
  const canRefund = ['admin', 'manager'].includes(user?.role) && settings?.allowRefunds !== false;
  const [sales, setSales]             = useState([]);
  const [total, setTotal]             = useState(0);
  const [page, setPage]               = useState(1);
  const [pages, setPages]             = useState(1);
  const [search, setSearch]           = useState('');
  const [date, setDate]               = useState('');
  const [loading, setLoading]         = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [refundModal, setRefundModal] = useState(null);
  const [refundReason, setRefundReason] = useState('');
  const [refunding, setRefunding]     = useState(false);

  const fetchSales = async () => {
    setLoading(true);
    try {
      const params = { page, limit: 15 };
      if (date) params.date = date;
      const { data } = await api.get('/sales', { params });
      setSales(data.sales || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch { toast.error('Failed to load transactions'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchSales(); }, [page, date]);

  const handleRefund = async () => {
    if (!refundModal) return;
    if (!refundReason.trim()) return toast.error('Please enter a reason for the refund');
    setRefunding(true);
    try {
      await api.post(`/sales/${refundModal._id}/refund`, { refundReason });
      toast.success(`Sale ${refundModal.receiptNumber} refunded`);
      setRefundModal(null);
      setRefundReason('');
      fetchSales();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Refund failed');
    } finally { setRefunding(false); }
  };

  const filteredSales = sales.filter(s =>
    s.receiptNumber?.toLowerCase().includes(search.toLowerCase()) ||
    s.customerName?.toLowerCase().includes(search.toLowerCase()) ||
    s.cashierName?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
    <PageLayout title="Transactions" subtitle={`${total} total records`}>
      {/* Filters */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-[1fr_220px_auto] gap-3 items-end">
        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-on-surface-variant/60 uppercase tracking-wider mb-1.5">Search</label>
          <SearchInput value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Receipt number, cashier, or customer" />
        </div>
        <div>
          <label htmlFor="transactions-date-filter" className="block text-[11px] font-semibold text-on-surface-variant/60 uppercase tracking-wider mb-1.5">Date</label>
          <input id="transactions-date-filter" type="date" value={date}
            onChange={e => { setDate(e.target.value); setPage(1); }} className="input h-11" />
        </div>
        {date && (
          <button onClick={() => { setDate(''); setPage(1); }} className="btn-secondary h-11 justify-center px-4 self-end">
            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>close</span>Clear
          </button>
        )}
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="table-head">
              <tr>
                {['Receipt', 'Customer', 'Cashier', 'Method', 'Total', 'Status', 'Date', ''].map(h => (
                  <th key={h} className="px-4 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {loading ? <SkeletonRows count={8} cols={8} /> : filteredSales.map(sale => {
                const ps = PAYMENT_STYLE[sale.paymentMethod] || PAYMENT_STYLE.cash;
                const ss = STATUS_STYLE[sale.status] || STATUS_STYLE.completed;
                return (
                  <tr key={sale._id} className={`table-row ${sale.status === 'refunded' ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3 font-mono text-[12px] text-primary font-semibold">{sale.receiptNumber}</td>
                    <td className="px-4 py-3 text-[13px] font-medium text-on-surface">{sale.customerName || 'Walk-in'}</td>
                    <td className="px-4 py-3 text-[13px] text-on-surface-variant">{sale.cashierName || sale.cashier?.name}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-[4px] px-2 py-1 rounded-full text-[11px] font-semibold ${ps.bg} ${ps.text}`}>
                        <span className="material-symbols-outlined icon-fill" style={{ fontSize: '12px' }}>{ps.icon}</span>
                        {ps.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-on-surface">{fmt(sale.grandTotal)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-1 rounded-full text-[11px] font-semibold ${ss.bg} ${ss.text}`}>
                        {ss.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[12px] text-on-surface-variant/70">
                      {new Date(sale.createdAt).toLocaleString('en-KE')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-[6px] justify-end">
                        <button onClick={() => setSelectedSale(sale)} className="btn-ghost text-[12px] py-[5px] px-2">
                          View <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>receipt</span>
                        </button>
                        {canRefund && sale.status === 'completed' && (
                          <button onClick={() => { setRefundModal(sale); setRefundReason(''); }}
                            className="btn-ghost text-[12px] py-[5px] px-2 text-error hover:bg-red-50">
                            Refund <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>undo</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && !filteredSales.length && (
                <tr><td colSpan={8} className="py-0">
                  <EmptyState icon="receipt_long" title="No transactions found" message="Try adjusting your search or date filter." />
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} total={total} showing={filteredSales.length}
          onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
      </div>
    </PageLayout>

    {/* Receipt Modal */}
    {selectedSale && (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto">
        <div className="rounded-2xl shadow-overlay w-full max-w-md p-6 animate-scale-in flex flex-col my-8"
          style={{ background: 'var(--color-surface)' }}>
          <div className="flex justify-between items-center mb-5 border-b border-line/60 pb-4">
            <div>
              <h3 className="text-[17px] font-bold text-on-surface">Receipt — {selectedSale.receiptNumber}</h3>
              {selectedSale.status === 'refunded' && (
                <span className="badge badge-red mt-[4px]">Refunded</span>
              )}
            </div>
            <div className="flex gap-2">
              <button onClick={() => window.print()} className="btn-ghost text-[13px] py-2 px-4">
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>print</span>Print
              </button>
              <button onClick={() => setSelectedSale(null)} className="btn-icon">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
          </div>
          <div id="print-receipt-container" className="bg-white text-black font-mono text-xs space-y-2">
            <div className="text-center space-y-1">
              {settings?.logoUrl && settings?.receiptShowLogo !== false && (
                <img src={settings.logoUrl} alt={`${settings?.name || 'Business'} logo`} className="w-12 h-12 object-contain mx-auto" />
              )}
              <h2 className="text-[15px] font-black uppercase">{settings?.name || 'RetailEdge POS'}</h2>
              <p className="text-[10px] text-gray-500">{selectedSale.branch}</p>
            </div>
            <div className="border-t border-dashed border-black/30" />
            <div className="space-y-1 text-[11px]">
              {[['Receipt', selectedSale.receiptNumber], ['Date', new Date(selectedSale.createdAt).toLocaleString('en-KE')], ['Cashier', selectedSale.cashierName || selectedSale.cashier?.name], ['Customer', selectedSale.customerName || 'Walk-in']].map(([k, v]) => (
                <div key={k} className="flex justify-between"><span>{k}:</span><span className="font-bold">{v}</span></div>
              ))}
            </div>
            <div className="border-t border-dashed border-black/30" />
            <table className="w-full text-[11px]">
              <thead><tr className="border-b border-dashed border-black/30">
                <th className="pb-1 font-bold text-left">Item</th>
                <th className="pb-1 text-center font-bold">Qty</th>
                <th className="pb-1 text-right font-bold">Total</th>
              </tr></thead>
              <tbody>
                {selectedSale.items.map(item => (
                  <tr key={item._id}>
                    <td className="py-1 truncate max-w-[150px]">{item.name}</td>
                    <td className="py-1 text-center">{item.quantity}</td>
                    <td className="py-1 text-right font-mono">{fmt(item.price * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-dashed border-black/30" />
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between"><span>Subtotal:</span><span>{fmt(selectedSale.subtotal)}</span></div>
              <div className="flex justify-between"><span>VAT ({selectedSale.vatRate ?? settings?.vatRate ?? 0}%):</span><span>{fmt(selectedSale.vatAmount)}</span></div>
              {selectedSale.discount > 0 && <div className="flex justify-between text-red-600 font-bold"><span>Discount:</span><span>- {fmt(selectedSale.discount)}</span></div>}
              <div className="flex justify-between font-black text-[13px] border-t border-dashed border-black/30 pt-1 mt-1">
                <span>GRAND TOTAL:</span><span>{fmt(selectedSale.grandTotal)}</span>
              </div>
            </div>
            <div className="border-t border-dashed border-black/30" />
            <div className="flex justify-between text-[11px]">
              <span>Payment:</span><span className="font-bold uppercase">{selectedSale.paymentMethod}</span>
            </div>
            {selectedSale.status === 'refunded' && (
              <div className="border-t border-dashed border-red-300 pt-1 text-red-600 font-bold text-center">
                *** REFUNDED ***
                {selectedSale.refundReason && <p className="font-normal text-[10px]">{selectedSale.refundReason}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    )}

    {/* Refund Modal */}
    {refundModal && (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
        <div className="rounded-2xl shadow-overlay w-full max-w-sm p-6 animate-scale-in space-y-4"
          style={{ background: 'var(--color-surface)' }}>
          <div className="flex justify-between items-start">
            <div>
              <h3 className="text-title-md font-bold text-on-surface">Process Refund</h3>
              <p className="text-[12px] text-on-surface-variant/60 mt-[2px]">{refundModal.receiptNumber} · {fmt(refundModal.grandTotal)}</p>
            </div>
            <button onClick={() => setRefundModal(null)} className="btn-icon">
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>

          <div className="bg-amber-50 border border-amber-200/60 rounded-xl p-4 flex items-start gap-2">
            <span className="material-symbols-outlined icon-fill text-amber-500 flex-shrink-0 mt-[1px]" style={{fontSize:'16px'}}>warning</span>
            <div className="text-[12px] text-amber-800">
              <p className="font-bold mb-[2px]">This action cannot be undone.</p>
              <p>Stock will be restored for all {refundModal.items?.length} item(s). Loyalty points earned will be deducted.</p>
            </div>
          </div>

          <div>
            <label className="label">Refund Reason <span className="text-error">*</span></label>
            <textarea
              rows={3}
              value={refundReason}
              onChange={e => setRefundReason(e.target.value)}
              placeholder="e.g. Customer returned defective item, wrong product delivered…"
              className="input resize-none"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button onClick={() => setRefundModal(null)} className="btn-secondary flex-1 justify-center">Cancel</button>
            <button onClick={handleRefund} disabled={refunding || !refundReason.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-semibold text-[13px] bg-error text-white hover:brightness-110 active:scale-[0.97] transition-all disabled:opacity-40">
              {refunding
                ? <><span className="material-symbols-outlined animate-spin" style={{fontSize:'16px'}}>progress_activity</span>Processing…</>
                : <><span className="material-symbols-outlined" style={{fontSize:'16px'}}>undo</span>Confirm Refund</>}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
