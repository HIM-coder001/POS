import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageLayout, Modal, ErrorBanner, EmptyState, KpiCard, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  SERIAL_FILTERS,
  SERIAL_STATUS_META,
  WARRANTY_FILTERS,
  WARRANTY_STATUS_META,
  formatKes,
  formatSerialDate,
  parseSerialInput,
  warrantyLabel,
} from '../config/serials';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';

const EMPTY_COUNTS = {
  total: 0,
  in_stock: 0,
  sold: 0,
  written_off: 0,
  warranty_active: 0,
  warranty_expiring_soon: 0,
  warranty_expired: 0,
};

const emptyReceiveForm = () => ({
  productId: '',
  serialsText: '',
  costPrice: '',
  warrantyMonths: '',
  purchaseReference: '',
  note: '',
});

function SectionCard({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="text-[14px] font-bold text-ink">{title}</h2>
        {hint ? <span className="text-[13px] font-medium text-muted">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

export default function Serials() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canManage = permissions.includes('inventory') || permissions.includes('serials_manage');

  const [serials, setSerials] = useState([]);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [statusFilter, setStatusFilter] = useState('all');
  const [warrantyFilter, setWarrantyFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [trackedProducts, setTrackedProducts] = useState([]);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState(emptyReceiveForm);
  const [receiveSubmitting, setReceiveSubmitting] = useState(false);

  const [detailTarget, setDetailTarget] = useState(null);
  const [writeOffTarget, setWriteOffTarget] = useState(null);
  const [writeOffReason, setWriteOffReason] = useState('');
  const [writeOffSubmitting, setWriteOffSubmitting] = useState(false);

  const loadSerials = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/serials');
      setSerials(data?.serials || []);
      setCounts({ ...EMPTY_COUNTS, ...(data?.counts || {}) });
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load serial registry'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadSerials();
    };
    void run();
    return () => { active = false; };
  }, [loadSerials]);

  const loadTrackedProducts = useCallback(async () => {
    try {
      const { data } = await api.get('/products', { params: { limit: 100 } });
      setTrackedProducts((data?.products || []).filter((product) => product.trackSerials === true));
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load serial-tracked products'));
    }
  }, []);

  const filteredSerials = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return serials.filter((unit) => {
      if (statusFilter !== 'all' && unit.status !== statusFilter) return false;
      if (warrantyFilter === 'none') {
        if (unit.warrantyStatus) return false;
      } else if (warrantyFilter !== 'all' && unit.warrantyStatus !== warrantyFilter) {
        return false;
      }
      if (!needle) return true;
      return [unit.serial, unit.productName, unit.sku, unit.receiptNumber, unit.customerName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [serials, statusFilter, warrantyFilter, search]);

  const parsedSerials = useMemo(() => parseSerialInput(receiveForm.serialsText), [receiveForm.serialsText]);

  const openReceiveModal = async () => {
    setReceiveForm(emptyReceiveForm());
    setReceiveOpen(true);
    await loadTrackedProducts();
  };

  const handleReceive = async (e) => {
    e.preventDefault();
    if (!receiveForm.productId) {
      toast.error('Select a serial-tracked product');
      return;
    }
    const { serials: serialList, duplicates } = parseSerialInput(receiveForm.serialsText);
    if (serialList.length === 0) {
      toast.error('Enter at least one serial number');
      return;
    }
    if (duplicates.length > 0) {
      toast.error(`Duplicate serial numbers: ${duplicates.join(', ')}`);
      return;
    }
    const payload = { productId: receiveForm.productId, serials: serialList };
    if (receiveForm.costPrice !== '') {
      const costPrice = Number(receiveForm.costPrice);
      if (!Number.isFinite(costPrice) || costPrice < 0) {
        toast.error('Unit cost must be a non-negative number');
        return;
      }
      payload.costPrice = costPrice;
    }
    if (receiveForm.warrantyMonths !== '') {
      const warrantyMonths = Number(receiveForm.warrantyMonths);
      if (!Number.isInteger(warrantyMonths) || warrantyMonths < 0 || warrantyMonths > 120) {
        toast.error('Warranty must be a whole number of months between 0 and 120');
        return;
      }
      payload.warrantyMonths = warrantyMonths;
    }
    if (receiveForm.purchaseReference.trim()) payload.purchaseReference = receiveForm.purchaseReference.trim();
    if (receiveForm.note.trim()) payload.note = receiveForm.note.trim();

    setReceiveSubmitting(true);
    try {
      const { data } = await api.post('/serials/receive', payload);
      toast.success(data?.message || `${serialList.length} serial unit(s) received`);
      setReceiveOpen(false);
      setReceiveForm(emptyReceiveForm());
      await loadSerials();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to receive serials'));
    } finally {
      setReceiveSubmitting(false);
    }
  };

  const openWriteOffModal = (unit) => {
    setWriteOffTarget(unit);
    setWriteOffReason('');
  };

  const handleWriteOff = async (e) => {
    e.preventDefault();
    if (!writeOffTarget) return;
    setWriteOffSubmitting(true);
    try {
      const reason = writeOffReason.trim() || 'Written off';
      await api.post(`/serials/${writeOffTarget._id}/write-off`, { reason });
      toast.success('Serial unit written off');
      setWriteOffTarget(null);
      setWriteOffReason('');
      await loadSerials();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to write off serial unit'));
    } finally {
      setWriteOffSubmitting(false);
    }
  };

  const renderWarranty = (unit) => {
    if (!unit.warrantyEnd) return <span className="text-[13px] text-muted">—</span>;
    const meta = WARRANTY_STATUS_META[unit.warrantyStatus] || WARRANTY_STATUS_META.none;
    return (
      <div className="flex flex-col items-start gap-1">
        {unit.warrantyStatus ? <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge> : null}
        <span className="text-[12.5px] text-muted">
          {formatSerialDate(unit.warrantyEnd)} · {warrantyLabel(unit.warrantyDaysLeft)}
        </span>
      </div>
    );
  };

  return (
    <PageLayout title="Serials & Warranty" subtitle="Serial / IMEI registry, warranty status and device history">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-extrabold tracking-tight text-ink">Serials &amp; Warranty</h1>
          <p className="mt-1 text-[13px] text-muted">Register device serials, track stock and sold units, and check warranty cover.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadSerials} className="btn-secondary" disabled={loading}>
            Refresh
          </button>
          {canManage && (
            <button type="button" onClick={openReceiveModal} className="btn-primary">
              Receive serials
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <ErrorBanner
          message={loadError}
          onRetry={loadSerials}
          onDismiss={() => setLoadError('')}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label="In stock"
          value={counts.in_stock}
          icon="inventory_2"
          loading={loading}
          hint="Unsold units"
        />
        <KpiCard
          label="Sold"
          value={counts.sold}
          icon="point_of_sale"
          loading={loading}
          hint="Units with device history"
        />
        <KpiCard
          label="Warranty expiring soon"
          value={counts.warranty_expiring_soon}
          icon="event_note"
          loading={loading}
          tone={counts.warranty_expiring_soon > 0 ? 'warning' : 'default'}
          hint="Within 30 days"
        />
        <KpiCard
          label="Warranty expired"
          value={counts.warranty_expired}
          icon="event_busy"
          loading={loading}
          tone={counts.warranty_expired > 0 ? 'warning' : 'default'}
          hint="Cover ended"
        />
      </div>

      <SectionCard title="Serial units" hint={`${filteredSerials.length} of ${serials.length} shown`}>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
          <select
            aria-label="Serial status filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input max-w-[190px]"
          >
            {SERIAL_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <select
            aria-label="Warranty filter"
            value={warrantyFilter}
            onChange={(e) => setWarrantyFilter(e.target.value)}
            className="input max-w-[190px]"
          >
            {WARRANTY_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <input
            aria-label="Search serials"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search serial, product, receipt or customer"
            className="input max-w-sm"
          />
        </div>

        {loading ? (
          <div className="p-8 text-center text-[13px] text-muted">Loading serial registry…</div>
        ) : filteredSerials.length === 0 ? (
          <EmptyState
            icon="qr_code_2"
            title="No serial units found"
            message={serials.length === 0
              ? 'Receive serials to start tracking devices, warranties and sales history.'
              : 'Try a different filter or search term.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[13px]">
              <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-bold">Serial</th>
                  <th className="px-5 py-2.5 font-bold">Product</th>
                  <th className="px-5 py-2.5 font-bold">Status</th>
                  <th className="px-5 py-2.5 font-bold">Warranty</th>
                  <th className="px-5 py-2.5 font-bold">Sale</th>
                  <th className="px-5 py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredSerials.map((unit) => {
                  const statusMeta = SERIAL_STATUS_META[unit.status] || SERIAL_STATUS_META.in_stock;
                  return (
                    <tr key={unit._id}>
                      <td className="px-5 py-3 font-mono text-[13px] font-semibold text-ink">{unit.serial}</td>
                      <td className="px-5 py-3">
                        <div className="font-semibold text-ink">{unit.productName || 'Product'}</div>
                        <div className="text-[12.5px] text-muted">{unit.sku || 'No SKU'}</div>
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                      </td>
                      <td className="px-5 py-3">{renderWarranty(unit)}</td>
                      <td className="px-5 py-3">
                        {unit.receiptNumber ? (
                          <>
                            <div className="font-mono text-[13px] text-ink">{unit.receiptNumber}</div>
                            <div className="text-[12.5px] text-muted">{unit.customerName || 'Walk-in'}</div>
                          </>
                        ) : (
                          <span className="text-[13px] text-muted">Not sold</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(unit)}
                            aria-label={`View ${unit.serial}`}
                            className="btn-secondary px-3 py-1.5 text-[13px]"
                          >
                            View
                          </button>
                          {canManage && unit.status === 'in_stock' && (
                            <button
                              type="button"
                              onClick={() => openWriteOffModal(unit)}
                              aria-label={`Write off ${unit.serial}`}
                              className="btn-secondary px-3 py-1.5 text-[13px]"
                            >
                              Write off
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal open={receiveOpen} onClose={() => setReceiveOpen(false)} title="Receive serials">
        <form onSubmit={handleReceive} className="space-y-4">
          <div>
            <label htmlFor="serial-receive-product" className="label">Product</label>
            <select
              id="serial-receive-product"
              value={receiveForm.productId}
              onChange={(e) => setReceiveForm((prev) => ({ ...prev, productId: e.target.value }))}
              className="input"
              required
            >
              <option value="">Select serial-tracked product</option>
              {trackedProducts.map((product) => (
                <option key={product._id} value={product._id}>
                  {product.name} ({product.stock} in stock)
                </option>
              ))}
            </select>
            {trackedProducts.length === 0 && (
              <p className="mt-1.5 text-[13px] text-muted">
                No products are marked as serial-tracked yet. Enable &quot;Track serials&quot; on a product first.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="serial-receive-list" className="label">Serial numbers</label>
            <textarea
              id="serial-receive-list"
              rows={4}
              value={receiveForm.serialsText}
              onChange={(e) => setReceiveForm((prev) => ({ ...prev, serialsText: e.target.value }))}
              className="input font-mono text-[13px]"
              placeholder={'One serial per line, e.g.\nIMEI-356789012345678'}
              required
            />
            <p className="mt-1.5 text-[13px] text-muted">
              {parsedSerials.serials.length} serial{parsedSerials.serials.length === 1 ? '' : 's'} detected
              {parsedSerials.duplicates.length > 0
                ? ` · duplicate: ${parsedSerials.duplicates.join(', ')}`
                : ''}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="serial-receive-cost" className="label">Unit cost (KES, optional)</label>
              <input
                id="serial-receive-cost"
                type="number"
                min="0"
                step="0.01"
                value={receiveForm.costPrice}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, costPrice: e.target.value }))}
                className="input tabular-nums"
                placeholder="Uses product cost if blank"
              />
            </div>
            <div>
              <label htmlFor="serial-receive-warranty" className="label">Warranty (months, optional)</label>
              <input
                id="serial-receive-warranty"
                type="number"
                min="0"
                max="120"
                step="1"
                value={receiveForm.warrantyMonths}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, warrantyMonths: e.target.value }))}
                className="input tabular-nums"
                placeholder="Uses product warranty if blank"
              />
            </div>
            <div>
              <label htmlFor="serial-receive-reference" className="label">Purchase reference (optional)</label>
              <input
                id="serial-receive-reference"
                value={receiveForm.purchaseReference}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, purchaseReference: e.target.value }))}
                className="input"
                placeholder="e.g. INV-2041"
              />
            </div>
            <div>
              <label htmlFor="serial-receive-note" className="label">Note (optional)</label>
              <input
                id="serial-receive-note"
                value={receiveForm.note}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, note: e.target.value }))}
                className="input"
                placeholder="Delivery comment"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setReceiveOpen(false)} className="btn-secondary justify-center">
              Cancel
            </button>
            <button type="submit" disabled={receiveSubmitting} className="btn-primary justify-center disabled:opacity-60">
              {receiveSubmitting ? 'Receiving…' : 'Receive serials'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detailTarget)} onClose={() => setDetailTarget(null)} title={detailTarget ? `Serial ${detailTarget.serial}` : 'Serial unit'}>
        {detailTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-surface-low px-4 py-3 text-[13px]">
              <p className="font-bold text-ink">{detailTarget.productName || 'Product'}</p>
              <p className="mt-0.5 font-mono text-[13px] text-muted">{detailTarget.serial}{detailTarget.sku ? ` · ${detailTarget.sku}` : ''}</p>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Status</dt>
                <dd className="mt-1">
                  <StatusBadge tone={(SERIAL_STATUS_META[detailTarget.status] || SERIAL_STATUS_META.in_stock).tone}>
                    {(SERIAL_STATUS_META[detailTarget.status] || SERIAL_STATUS_META.in_stock).label}
                  </StatusBadge>
                </dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Warranty</dt>
                <dd className="mt-1">{renderWarranty(detailTarget)}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Unit cost</dt>
                <dd className="mt-1 font-mono tabular-nums text-ink">{formatKes(detailTarget.costPrice || 0)}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Warranty term</dt>
                <dd className="mt-1 text-ink">{Number(detailTarget.warrantyMonths) > 0 ? `${detailTarget.warrantyMonths} months` : 'None'}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Received</dt>
                <dd className="mt-1 text-ink">{formatSerialDate(detailTarget.receivedAt)}{detailTarget.receivedByName ? ` · ${detailTarget.receivedByName}` : ''}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Purchase reference</dt>
                <dd className="mt-1 text-ink">{detailTarget.purchaseReference || '—'}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Receipt</dt>
                <dd className="mt-1 font-mono text-[13px] text-ink">{detailTarget.receiptNumber || '—'}</dd>
              </div>
              <div>
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Customer</dt>
                <dd className="mt-1 text-ink">{detailTarget.customerName || '—'}</dd>
              </div>
            </dl>
            {Array.isArray(detailTarget.history) && detailTarget.history.length > 0 && (
              <div>
                <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-muted">History</h3>
                <ul className="space-y-2">
                  {detailTarget.history.map((entry, index) => (
                    <li key={`${entry.status}-${entry.at}-${index}`} className="flex items-start justify-between gap-3 rounded-lg border border-line px-3 py-2 text-[13px]">
                      <div>
                        <div className="font-semibold text-ink">
                          {(SERIAL_STATUS_META[entry.status] || SERIAL_STATUS_META.in_stock).label}
                          {entry.reference ? ` · ${entry.reference}` : ''}
                        </div>
                        <div className="text-muted">{entry.note || '—'}{entry.byName ? ` · ${entry.byName}` : ''}</div>
                      </div>
                      <span className="shrink-0 text-muted">{formatSerialDate(entry.at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(writeOffTarget)} onClose={() => setWriteOffTarget(null)} title="Write off serial unit">
        {writeOffTarget && (
          <form onSubmit={handleWriteOff} className="space-y-4">
            <div className="rounded-xl border border-line bg-surface-low px-4 py-3 text-[13px]">
              <p className="font-bold text-ink">{writeOffTarget.productName || 'Product'}</p>
              <p className="mt-0.5 font-mono text-[13px] text-muted">{writeOffTarget.serial}</p>
              <p className="mt-1 text-[13px] text-muted">Writing off removes this unit from sellable stock.</p>
            </div>
            <div>
              <label htmlFor="serial-writeoff-reason" className="label">Reason (optional)</label>
              <input
                id="serial-writeoff-reason"
                value={writeOffReason}
                onChange={(e) => setWriteOffReason(e.target.value)}
                className="input"
                placeholder="e.g. Damaged screen, dead on arrival"
              />
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setWriteOffTarget(null)} className="btn-secondary justify-center">
                Cancel
              </button>
              <button type="submit" disabled={writeOffSubmitting} className="btn-primary justify-center disabled:opacity-60">
                {writeOffSubmitting ? 'Writing off…' : 'Write off unit'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </PageLayout>
  );
}
