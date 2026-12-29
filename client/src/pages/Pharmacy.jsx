import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageLayout, Modal, ErrorBanner, EmptyState, KpiCard, StatusBadge, StockBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  BATCH_FILTERS,
  BATCH_STATUS_META,
  MEDICINE_FILTERS,
  expiryLabel,
  formatKes,
  formatPharmacyDate,
  todayDateInput,
} from '../config/pharmacy';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';

const EMPTY_ALERTS = {
  summary: { lowStock: 0, outOfStock: 0, expiringSoon: 0, expired: 0 },
  lowStock: [],
  outOfStock: [],
  expiringSoon: [],
  expired: [],
};

const emptyReceiveForm = () => ({
  productId: '',
  batchNumber: '',
  quantity: '',
  expiryDate: '',
  costPrice: '',
  note: '',
});

function SectionCard({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="text-[16px] font-bold text-ink">{title}</h2>
        {hint ? <span className="text-[13px] font-medium text-muted">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

export default function Pharmacy() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canManageBatches = permissions.includes('inventory') || permissions.includes('pharmacy_dispense');
  const canEditProducts = permissions.includes('products_edit');

  const [activeTab, setActiveTab] = useState('alerts');
  const [alerts, setAlerts] = useState(EMPTY_ALERTS);
  const [batches, setBatches] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [batchFilter, setBatchFilter] = useState('all');
  const [batchSearch, setBatchSearch] = useState('');
  const [medicineFilter, setMedicineFilter] = useState('all');
  const [medicineSearch, setMedicineSearch] = useState('');

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState(emptyReceiveForm);
  const [receiveSubmitting, setReceiveSubmitting] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  const [rxSavingId, setRxSavingId] = useState('');

  const loadPharmacy = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [alertsRes, batchesRes, medicinesRes] = await Promise.all([
        api.get('/pharmacy/alerts'),
        api.get('/pharmacy/batches'),
        api.get('/pharmacy/medicines'),
      ]);
      setAlerts({ ...EMPTY_ALERTS, ...(alertsRes.data || {}) });
      setBatches(batchesRes.data?.batches || []);
      setMedicines(medicinesRes.data?.medicines || []);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load pharmacy data'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadPharmacy();
    };
    void run();
    return () => { active = false; };
  }, [loadPharmacy]);

  const alertTotal = useMemo(
    () => Number(alerts.summary?.lowStock || 0) + Number(alerts.summary?.outOfStock || 0)
      + Number(alerts.summary?.expiringSoon || 0) + Number(alerts.summary?.expired || 0),
    [alerts.summary]
  );

  const filteredBatches = useMemo(() => {
    const needle = batchSearch.trim().toLowerCase();
    return batches.filter((batch) => {
      const status = batch.status;
      if (batchFilter === 'active') {
        if (status !== 'expiring_soon' && status !== 'ok') return false;
      } else if (batchFilter !== 'all' && status !== batchFilter) {
        return false;
      }
      if (!needle) return true;
      return [batch.productName, batch.batchNumber]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [batches, batchFilter, batchSearch]);

  const filteredMedicines = useMemo(() => {
    const needle = medicineSearch.trim().toLowerCase();
    return medicines.filter((medicine) => {
      if (medicineFilter === 'low_stock' && !medicine.lowStock) return false;
      if (medicineFilter === 'out_of_stock' && !medicine.outOfStock) return false;
      if (medicineFilter === 'expiring' && !medicine.hasExpiringSoon) return false;
      if (medicineFilter === 'expired' && !medicine.hasExpired) return false;
      if (medicineFilter === 'rx' && !medicine.requiresPrescription) return false;
      if (!needle) return true;
      return [medicine.name, medicine.sku, medicine.barcode, medicine.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [medicines, medicineFilter, medicineSearch]);

  const openReceiveModal = () => {
    const next = emptyReceiveForm();
    if (medicines.length > 0) next.productId = medicines[0]._id;
    setReceiveForm(next);
    setReceiveOpen(true);
  };

  const handleReceiveBatch = async (e) => {
    e.preventDefault();
    if (!receiveForm.productId || !receiveForm.batchNumber.trim() || !receiveForm.quantity || !receiveForm.expiryDate) {
      toast.error('Select a medicine and enter batch number, quantity and expiry date');
      return;
    }
    const quantity = Number(receiveForm.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      toast.error('Quantity must be a whole number of at least 1');
      return;
    }
    const payload = {
      productId: receiveForm.productId,
      batchNumber: receiveForm.batchNumber.trim(),
      quantity,
      expiryDate: receiveForm.expiryDate,
    };
    if (receiveForm.costPrice !== '') {
      const costPrice = Number(receiveForm.costPrice);
      if (!Number.isFinite(costPrice) || costPrice < 0) {
        toast.error('Unit cost must be a non-negative number');
        return;
      }
      payload.costPrice = costPrice;
    }
    if (receiveForm.note.trim()) payload.note = receiveForm.note.trim();

    setReceiveSubmitting(true);
    try {
      const { data } = await api.post('/pharmacy/batches', payload);
      toast.success(data?.merged ? 'Batch quantity updated' : 'Batch received');
      setReceiveOpen(false);
      setReceiveForm(emptyReceiveForm());
      await loadPharmacy();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to receive batch'));
    } finally {
      setReceiveSubmitting(false);
    }
  };

  const openAdjustModal = (batch) => {
    setAdjustTarget(batch);
    setAdjustQty('');
    setAdjustReason('');
  };

  const handleAdjustBatch = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const quantity = Number(adjustQty);
    if (!Number.isInteger(quantity) || quantity === 0) {
      toast.error('Adjustment must be a non-zero whole number');
      return;
    }
    setAdjustSubmitting(true);
    try {
      const reason = adjustReason.trim() || (quantity < 0 ? 'Write-off' : 'Stock addition');
      await api.post(`/pharmacy/batches/${adjustTarget._id}/adjust`, { quantity, reason });
      toast.success(quantity < 0 ? 'Batch written off' : 'Batch quantity increased');
      setAdjustTarget(null);
      setAdjustQty('');
      setAdjustReason('');
      await loadPharmacy();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to adjust batch'));
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const togglePrescription = async (medicine) => {
    if (!canEditProducts || rxSavingId) return;
    const next = !medicine.requiresPrescription;
    setRxSavingId(medicine._id);
    try {
      await api.put(`/products/${medicine._id}`, { requiresPrescription: next });
      toast.success(`${medicine.name} ${next ? 'now requires' : 'no longer requires'} a prescription`);
      await loadPharmacy();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update prescription requirement'));
    } finally {
      setRxSavingId('');
    }
  };

  const tabs = [
    { key: 'alerts', label: 'Alerts', count: alertTotal },
    { key: 'batches', label: 'Batches', count: batches.length },
    { key: 'medicines', label: 'Medicines', count: medicines.length },
  ];

  return (
    <PageLayout title="Pharmacy" subtitle="Batches, expiry tracking, alerts and prescription medicines">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-ink">Pharmacy &amp; Dispensing</h1>
          <p className="mt-1 text-[14px] text-muted">Track medicine batches, expiry risk and prescription-only products.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadPharmacy} className="btn-secondary" disabled={loading}>
            Refresh
          </button>
          {canManageBatches && (
            <button type="button" onClick={openReceiveModal} className="btn-primary">
              Receive batch
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <ErrorBanner
          message={loadError}
          onRetry={loadPharmacy}
          onDismiss={() => setLoadError('')}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label="Expired batches"
          value={alerts.summary?.expired ?? 0}
          icon="event_busy"
          loading={loading}
          tone={(alerts.summary?.expired ?? 0) > 0 ? 'warning' : 'default'}
          hint="Excluded from dispensing"
        />
        <KpiCard
          label="Expiring soon"
          value={alerts.summary?.expiringSoon ?? 0}
          icon="event_note"
          loading={loading}
          tone={(alerts.summary?.expiringSoon ?? 0) > 0 ? 'warning' : 'default'}
          hint="Within 30 days"
        />
        <KpiCard
          label="Low stock"
          value={alerts.summary?.lowStock ?? 0}
          icon="inventory_2"
          loading={loading}
          tone={(alerts.summary?.lowStock ?? 0) > 0 ? 'warning' : 'default'}
          hint="At or below reorder level"
        />
        <KpiCard
          label="Out of stock"
          value={alerts.summary?.outOfStock ?? 0}
          icon="production_quantity_limits"
          loading={loading}
          tone={(alerts.summary?.outOfStock ?? 0) > 0 ? 'warning' : 'default'}
          hint="Needs restocking"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-sm">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-bold transition-colors ${
                active
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-muted hover:bg-surface-container hover:text-ink'
              }`}
            >
              {tab.label}
              <span className={`rounded-full px-2 py-0.5 text-[12px] tabular-nums ${
                active ? 'bg-white/20 text-on-primary' : 'bg-surface-container text-muted'
              }`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-[14px] text-muted">
          Loading pharmacy data…
        </div>
      ) : activeTab === 'alerts' ? (
        <div className="space-y-5">
          <SectionCard title="Expired batches" hint={`${alerts.expired.length} batch${alerts.expired.length === 1 ? '' : 'es'}`}>
            {alerts.expired.length === 0 ? (
              <EmptyState icon="check_circle" title="No expired batches" message="All recorded batches are still within their expiry window." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[14px]">
                  <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Medicine</th>
                      <th className="px-5 py-2.5 font-bold">Batch</th>
                      <th className="px-5 py-2.5 font-bold">Expiry</th>
                      <th className="px-5 py-2.5 font-bold">Status</th>
                      <th className="px-5 py-2.5 text-right font-bold">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {alerts.expired.map((batch) => (
                      <tr key={batch._id}>
                        <td className="px-5 py-3 font-semibold text-ink">{batch.productName || 'Medicine'}</td>
                        <td className="px-5 py-3 font-mono text-[13px] text-muted">{batch.batchNumber}</td>
                        <td className="px-5 py-3 text-muted">{formatPharmacyDate(batch.expiryDate)}</td>
                        <td className="px-5 py-3">
                          <div className="flex flex-col gap-1">
                            <StatusBadge tone="danger">Expired</StatusBadge>
                            <span className="text-[12.5px] text-muted">{expiryLabel(batch.daysUntilExpiry)}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-ink">{batch.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Expiring soon" hint={`Next ${alerts.windowDays || 30} days`}>
            {alerts.expiringSoon.length === 0 ? (
              <EmptyState icon="event_available" title="No batches expiring soon" message="No active batches expire in the alert window." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[14px]">
                  <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Medicine</th>
                      <th className="px-5 py-2.5 font-bold">Batch</th>
                      <th className="px-5 py-2.5 font-bold">Expiry</th>
                      <th className="px-5 py-2.5 font-bold">Status</th>
                      <th className="px-5 py-2.5 text-right font-bold">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {alerts.expiringSoon.map((batch) => (
                      <tr key={batch._id}>
                        <td className="px-5 py-3 font-semibold text-ink">{batch.productName || 'Medicine'}</td>
                        <td className="px-5 py-3 font-mono text-[13px] text-muted">{batch.batchNumber}</td>
                        <td className="px-5 py-3 text-muted">{formatPharmacyDate(batch.expiryDate)}</td>
                        <td className="px-5 py-3">
                          <div className="flex flex-col gap-1">
                            <StatusBadge tone="warning">Expiring soon</StatusBadge>
                            <span className="text-[12.5px] text-muted">{expiryLabel(batch.daysUntilExpiry)}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-ink">{batch.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <SectionCard title="Low stock medicines" hint={`${alerts.lowStock.length} medicine${alerts.lowStock.length === 1 ? '' : 's'}`}>
              {alerts.lowStock.length === 0 ? (
                <EmptyState icon="inventory_2" title="Stock levels healthy" message="No medicines are at or below their reorder level." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-left text-[14px]">
                    <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-5 py-2.5 font-bold">Medicine</th>
                        <th className="px-5 py-2.5 text-right font-bold">Stock</th>
                        <th className="px-5 py-2.5 text-right font-bold">Reorder at</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {alerts.lowStock.map((medicine) => (
                        <tr key={medicine._id}>
                          <td className="px-5 py-3 font-semibold text-ink">{medicine.name}</td>
                          <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-amber-700">{medicine.stock}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-muted">{medicine.reorderLevel ?? 10}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <SectionCard title="Out of stock" hint={`${alerts.outOfStock.length} medicine${alerts.outOfStock.length === 1 ? '' : 's'}`}>
              {alerts.outOfStock.length === 0 ? (
                <EmptyState icon="check_circle" title="Nothing out of stock" message="All active medicines currently have stock available." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[320px] text-left text-[14px]">
                    <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-5 py-2.5 font-bold">Medicine</th>
                        <th className="px-5 py-2.5 text-right font-bold">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {alerts.outOfStock.map((medicine) => (
                        <tr key={medicine._id}>
                          <td className="px-5 py-3 font-semibold text-ink">{medicine.name}</td>
                          <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-red-700">0</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      ) : activeTab === 'batches' ? (
        <SectionCard title="Medicine batches" hint={`${filteredBatches.length} of ${batches.length} shown`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <select
              aria-label="Batch status filter"
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="input max-w-[200px]"
            >
              {BATCH_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <input
              aria-label="Search batches"
              value={batchSearch}
              onChange={(e) => setBatchSearch(e.target.value)}
              placeholder="Search medicine or batch number"
              className="input max-w-xs"
            />
          </div>
          {filteredBatches.length === 0 ? (
            <EmptyState
              icon="inventory_2"
              title="No batches found"
              message={batches.length === 0 ? 'Receive a batch to start tracking medicine stock and expiry dates.' : 'Try a different status or search term.'}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[14px]">
                <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-bold">Medicine</th>
                    <th className="px-5 py-2.5 font-bold">Batch</th>
                    <th className="px-5 py-2.5 font-bold">Expiry</th>
                    <th className="px-5 py-2.5 font-bold">Status</th>
                    <th className="px-5 py-2.5 text-right font-bold">Quantity</th>
                    <th className="px-5 py-2.5 text-right font-bold">Unit cost</th>
                    {canManageBatches && <th className="px-5 py-2.5 text-right font-bold">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredBatches.map((batch) => {
                    const meta = BATCH_STATUS_META[batch.status] || BATCH_STATUS_META.ok;
                    return (
                      <tr key={batch._id}>
                        <td className="px-5 py-3 font-semibold text-ink">{batch.productName || 'Medicine'}</td>
                        <td className="px-5 py-3 font-mono text-[13px] text-muted">{batch.batchNumber}</td>
                        <td className="px-5 py-3">
                          <div className="text-ink">{formatPharmacyDate(batch.expiryDate)}</div>
                          <div className="text-[12.5px] text-muted">{expiryLabel(batch.daysUntilExpiry)}</div>
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-ink">{batch.quantity}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-muted">
                          {formatKes(batch.costPrice || 0)}
                        </td>
                        {canManageBatches && (
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openAdjustModal(batch)}
                              className="btn-secondary px-3 py-1.5 text-[13px]"
                            >
                              Adjust
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : (
        <SectionCard title="Medicines" hint={`${filteredMedicines.length} of ${medicines.length} shown`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <select
              aria-label="Medicine filter"
              value={medicineFilter}
              onChange={(e) => setMedicineFilter(e.target.value)}
              className="input max-w-[220px]"
            >
              {MEDICINE_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <input
              aria-label="Search medicines"
              value={medicineSearch}
              onChange={(e) => setMedicineSearch(e.target.value)}
              placeholder="Search name, SKU, barcode"
              className="input max-w-xs"
            />
          </div>
          {filteredMedicines.length === 0 ? (
            <EmptyState
              icon="medication"
              title="No medicines found"
              message={medicines.length === 0 ? 'Add products in the catalogue to manage them here.' : 'Try a different filter or search term.'}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[14px]">
                <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-bold">Medicine</th>
                    <th className="px-5 py-2.5 font-bold">Stock</th>
                    <th className="px-5 py-2.5 font-bold">Batches</th>
                    <th className="px-5 py-2.5 font-bold">Next expiry</th>
                    <th className="px-5 py-2.5 font-bold">Prescription</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredMedicines.map((medicine) => (
                    <tr key={medicine._id}>
                      <td className="px-5 py-3">
                        <div className="font-semibold text-ink">{medicine.name}</div>
                        <div className="text-[12.5px] text-muted">
                          {[medicine.sku, medicine.category].filter(Boolean).join(' · ') || 'No SKU'}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StockBadge stock={medicine.stock} reorderLevel={medicine.reorderLevel ?? 10} />
                          <span className="font-mono text-[12.5px] tabular-nums text-muted">{medicine.stock} units</span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-muted">
                        {medicine.batchCount > 0 ? (
                          <>
                            <div>{medicine.batchCount} lot{medicine.batchCount === 1 ? '' : 's'} · {medicine.batchQuantity} units</div>
                            {medicine.expiringSoonQuantity > 0 && (
                              <div className="text-[12.5px] font-semibold text-amber-700">
                                {medicine.expiringSoonQuantity} expiring soon
                              </div>
                            )}
                            {medicine.expiredQuantity > 0 && (
                              <div className="text-[12.5px] font-semibold text-red-700">
                                {medicine.expiredQuantity} expired
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-[13px]">No batches tracked</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-muted">
                        {medicine.nextExpiryDate ? formatPharmacyDate(medicine.nextExpiryDate) : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {medicine.requiresPrescription ? (
                            <StatusBadge tone="info">Rx</StatusBadge>
                          ) : (
                            <span className="text-[13px] text-muted">OTC</span>
                          )}
                          {canEditProducts && (
                            <button
                              type="button"
                              onClick={() => togglePrescription(medicine)}
                              disabled={rxSavingId === medicine._id}
                              className="btn-secondary px-2.5 py-1 text-[12.5px] disabled:opacity-50"
                            >
                              {medicine.requiresPrescription ? 'Remove Rx' : 'Require Rx'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      <Modal open={receiveOpen} onClose={() => setReceiveOpen(false)} title="Receive batch">
        <form onSubmit={handleReceiveBatch} className="space-y-4">
          <div>
            <label htmlFor="rx-batch-product" className="label">Medicine</label>
            <select
              id="rx-batch-product"
              value={receiveForm.productId}
              onChange={(e) => setReceiveForm((prev) => ({ ...prev, productId: e.target.value }))}
              className="input"
              required
            >
              <option value="">Select medicine</option>
              {medicines.map((medicine) => (
                <option key={medicine._id} value={medicine._id}>
                  {medicine.name} ({medicine.stock} in stock)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rx-batch-number" className="label">Batch number</label>
              <input
                id="rx-batch-number"
                value={receiveForm.batchNumber}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, batchNumber: e.target.value }))}
                className="input"
                placeholder="e.g. PCM-2401"
                required
              />
            </div>
            <div>
              <label htmlFor="rx-batch-qty" className="label">Quantity</label>
              <input
                id="rx-batch-qty"
                type="number"
                min="1"
                step="1"
                value={receiveForm.quantity}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, quantity: e.target.value }))}
                className="input tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="rx-batch-expiry" className="label">Expiry date</label>
              <input
                id="rx-batch-expiry"
                type="date"
                min={todayDateInput()}
                value={receiveForm.expiryDate}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, expiryDate: e.target.value }))}
                className="input"
                required
              />
            </div>
            <div>
              <label htmlFor="rx-batch-cost" className="label">Unit cost (KES, optional)</label>
              <input
                id="rx-batch-cost"
                type="number"
                min="0"
                step="0.01"
                value={receiveForm.costPrice}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, costPrice: e.target.value }))}
                className="input tabular-nums"
                placeholder="0.00"
              />
            </div>
          </div>
          <div>
            <label htmlFor="rx-batch-note" className="label">Note (optional)</label>
            <input
              id="rx-batch-note"
              value={receiveForm.note}
              onChange={(e) => setReceiveForm((prev) => ({ ...prev, note: e.target.value }))}
              className="input"
              placeholder="Supplier delivery reference or comment"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setReceiveOpen(false)} className="btn-secondary justify-center">
              Cancel
            </button>
            <button type="submit" disabled={receiveSubmitting} className="btn-primary justify-center disabled:opacity-60">
              {receiveSubmitting ? 'Receiving…' : 'Receive batch'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(adjustTarget)} onClose={() => setAdjustTarget(null)} title="Adjust batch stock">
        {adjustTarget && (
          <form onSubmit={handleAdjustBatch} className="space-y-4">
            <div className="rounded-xl border border-line bg-surface-low px-4 py-3 text-[14px]">
              <p className="font-bold text-ink">{adjustTarget.productName || 'Medicine'}</p>
              <p className="mt-0.5 text-muted">
                Batch {adjustTarget.batchNumber} · current quantity {adjustTarget.quantity} · expires {formatPharmacyDate(adjustTarget.expiryDate)}
              </p>
            </div>
            <div>
              <label htmlFor="rx-adjust-qty" className="label">Adjustment quantity</label>
              <input
                id="rx-adjust-qty"
                type="number"
                step="1"
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="input tabular-nums"
                placeholder="Positive to add, negative to write off"
                required
              />
              <p className="mt-1.5 text-[13px] text-muted">Use a negative number to write off damaged, expired or lost units.</p>
            </div>
            <div>
              <label htmlFor="rx-adjust-reason" className="label">Reason (optional)</label>
              <input
                id="rx-adjust-reason"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="input"
                placeholder="e.g. Damaged stock write-off"
              />
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setAdjustTarget(null)} className="btn-secondary justify-center">
                Cancel
              </button>
              <button type="submit" disabled={adjustSubmitting} className="btn-primary justify-center disabled:opacity-60">
                {adjustSubmitting ? 'Saving…' : 'Save adjustment'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </PageLayout>
  );
}
