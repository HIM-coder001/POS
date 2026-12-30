import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { PageLayout, Modal, ErrorBanner, EmptyState, StatusBadge } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { TABLE_STATUS_META } from '../config/restaurant';

const EMPTY_FORM = { name: '', capacity: '4', zone: '', status: 'available' };

export default function RestaurantTables() {
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  const fetchTables = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await api.get('/restaurant/tables');
      setTables(Array.isArray(data) ? data : (data.tables || []));
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load tables'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchTables();
    };
    void run();
    return () => { active = false; };
  }, [fetchTables]);

  const counts = useMemo(() => tables.reduce((acc, table) => {
    const status = table.status || 'available';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {}), [tables]);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (table) => {
    setEditing(table);
    setForm({
      name: table.name || '',
      capacity: String(table.capacity ?? 4),
      zone: table.zone || '',
      status: table.status === 'reserved' ? 'reserved' : 'available',
    });
    setShowModal(true);
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditing(null);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return toast.error('Table name is required');
    const capacity = Number(form.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) {
      return toast.error('Capacity must be a whole number between 1 and 50');
    }

    const payload = {
      name,
      capacity,
      zone: form.zone.trim(),
      ...(editing?.status === 'occupied' ? {} : { status: form.status }),
    };

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/restaurant/tables/${editing._id}`, payload);
        toast.success('Table updated');
      } else {
        await api.post('/restaurant/tables', payload);
        toast.success('Table added');
      }
      setShowModal(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      await fetchTables();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save table'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (table) => {
    if (!window.confirm(`Delete table "${table.name}"?`)) return;
    setDeletingId(table._id);
    try {
      await api.delete(`/restaurant/tables/${table._id}`);
      toast.success('Table deleted');
      await fetchTables();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete table'));
    } finally {
      setDeletingId('');
    }
  };

  const stats = [
    { label: 'Total tables', value: tables.length, icon: 'table_restaurant' },
    { label: 'Available', value: counts.available || 0, icon: 'check_circle' },
    { label: 'Occupied', value: counts.occupied || 0, icon: 'groups' },
    { label: 'Reserved', value: counts.reserved || 0, icon: 'event_seat' },
  ];

  return (
    <PageLayout title="Tables" subtitle={`${tables.length} tables in the dining area`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[18px] font-extrabold text-on-surface">Dining Tables</h1>
          <p className="mt-0.5 text-[13.5px] text-on-surface-variant/70">
            Set up tables and track which ones are open for service.
          </p>
        </div>
        <button type="button" onClick={openAdd} className="btn-primary min-h-12 justify-center sm:w-auto">
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '20px' }}>add</span>
          Add Table
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="card flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
              <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '20px' }}>{stat.icon}</span>
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-bold uppercase tracking-wider text-muted">{stat.label}</p>
              <p className="text-[20px] font-extrabold leading-tight tabular-nums text-ink">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <ErrorBanner message={loadError} onRetry={fetchTables} onDismiss={() => setLoadError('')} />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array(6).fill(0).map((_, index) => (
            <div key={index} className="h-36 animate-pulse rounded-2xl bg-surface-container-low" />
          ))}
        </div>
      ) : tables.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="table_restaurant"
            title="No tables yet"
            message="Add your dining tables so waiters can attach dine-in orders to them."
            action={(
              <button type="button" onClick={openAdd} className="btn-primary mt-2">
                Add Table
              </button>
            )}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tables.map((table) => {
            const meta = TABLE_STATUS_META[table.status] || TABLE_STATUS_META.available;
            return (
              <article key={table._id} className="card flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-primary text-[15px] font-extrabold text-on-primary">
                      {String(table.name || '?').slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-[15px] font-bold text-ink">{table.name}</h2>
                      <p className="truncate text-[13px] text-muted">
                        {table.zone || 'Main floor'} · {table.capacity} seats
                      </p>
                    </div>
                  </div>
                  <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                </div>

                <div className="flex items-center justify-end gap-1.5 border-t border-line pt-3">
                  <button type="button" onClick={() => openEdit(table)} className="btn-ghost px-2 py-1 text-[12.5px]">
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>edit</span>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(table)}
                    disabled={deletingId === table._id}
                    className="btn-ghost px-2 py-1 text-[12.5px] text-error hover:bg-red-50 disabled:opacity-40"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>delete</span>
                    Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal open={showModal} onClose={closeModal} title={editing ? 'Edit Table' : 'Add Table'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="table-name" className="label">Table name</label>
              <input
                id="table-name"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                className="input"
                placeholder="e.g. T1 or VIP 2"
                maxLength={40}
                required
              />
            </div>
            <div>
              <label htmlFor="table-capacity" className="label">Seats</label>
              <input
                id="table-capacity"
                type="number"
                min="1"
                max="50"
                step="1"
                value={form.capacity}
                onChange={(e) => setForm((prev) => ({ ...prev, capacity: e.target.value }))}
                className="input"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="table-zone" className="label">Zone / section</label>
            <input
              id="table-zone"
              value={form.zone}
              onChange={(e) => setForm((prev) => ({ ...prev, zone: e.target.value }))}
              className="input"
              placeholder="Indoor, terrace, VIP…"
              maxLength={60}
            />
          </div>

          {editing?.status === 'occupied' ? (
            <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] font-medium text-amber-800">
              This table has an active order. Its status returns to available when the order is closed.
            </p>
          ) : (
            <div>
              <label htmlFor="table-status" className="label">Status</label>
              <select
                id="table-status"
                value={form.status}
                onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
                className="input"
              >
                <option value="available">Available</option>
                <option value="reserved">Reserved</option>
              </select>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={closeModal} disabled={saving} className="btn-secondary justify-center">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary justify-center">
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Table'}
            </button>
          </div>
        </form>
      </Modal>
    </PageLayout>
  );
}
