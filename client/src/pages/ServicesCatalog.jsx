import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { PageLayout, Modal, ErrorBanner, EmptyState, StatusBadge } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { SERVICE_CATEGORIES, formatDuration, formatKes } from '../config/services';

const EMPTY_FORM = {
  name: '',
  category: 'Hair',
  price: '',
  durationMinutes: '45',
  description: '',
  available: true,
};

export default function ServicesCatalog() {
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  const fetchServices = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await api.get('/services/catalog');
      setServices(Array.isArray(data) ? data : (data.services || []));
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load services'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchServices();
    };
    void run();
    return () => { active = false; };
  }, [fetchServices]);

  const categories = useMemo(() => {
    const names = new Set(services.map((service) => service.category).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [services]);

  const formCategories = useMemo(
    () => [...new Set([...SERVICE_CATEGORIES, ...categories])],
    [categories]
  );

  const visibleServices = useMemo(() => {
    const query = search.trim().toLowerCase();
    return services.filter((service) => {
      if (categoryFilter !== 'All' && service.category !== categoryFilter) return false;
      if (!query) return true;
      return `${service.name || ''} ${service.description || ''}`.toLowerCase().includes(query);
    });
  }, [services, categoryFilter, search]);

  const availableCount = services.filter((service) => service.available !== false).length;

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (service) => {
    setEditing(service);
    setForm({
      name: service.name || '',
      category: service.category || 'General',
      price: String(service.price ?? ''),
      durationMinutes: String(service.durationMinutes ?? ''),
      description: service.description || '',
      available: service.available !== false,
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
    if (!name) return toast.error('Service name is required');
    const price = Number(form.price);
    if (form.price === '' || !Number.isFinite(price) || price < 0) {
      return toast.error('Enter a valid price');
    }
    const durationMinutes = Number(form.durationMinutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
      return toast.error('Duration must be a whole number between 5 and 480 minutes');
    }

    setSaving(true);
    try {
      const payload = {
        name,
        category: form.category.trim() || 'General',
        price,
        durationMinutes,
        description: form.description.trim(),
        available: form.available,
      };
      if (editing) {
        await api.put(`/services/catalog/${editing._id}`, payload);
        toast.success('Service updated');
      } else {
        await api.post('/services/catalog', payload);
        toast.success('Service added');
      }
      setShowModal(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      await fetchServices();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save service'));
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (service) => {
    const nextAvailable = service.available === false;
    try {
      await api.put(`/services/catalog/${service._id}`, { available: nextAvailable });
      toast.success(nextAvailable ? 'Service marked available' : 'Service marked unavailable');
      await fetchServices();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update availability'));
    }
  };

  const handleDelete = async (service) => {
    if (!window.confirm(`Delete "${service.name}" from the catalog?`)) return;
    setDeletingId(service._id);
    try {
      await api.delete(`/services/catalog/${service._id}`);
      toast.success('Service deleted');
      await fetchServices();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete service'));
    } finally {
      setDeletingId('');
    }
  };

  return (
    <PageLayout title="Service Catalog" subtitle={`${services.length} services · ${availableCount} available`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[18px] font-extrabold text-on-surface">Services &amp; Pricing</h1>
          <p className="mt-0.5 text-[13.5px] text-on-surface-variant/70">
            Treatments, durations and prices offered to clients when booking appointments.
          </p>
        </div>
        <button
          type="button"
          data-testid="service-add-button"
          onClick={openAdd}
          className="btn-primary min-h-12 justify-center sm:w-auto"
        >
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '20px' }}>add</span>
          Add Service
        </button>
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-[1fr_220px]">
        <div className="relative">
          <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40" aria-hidden="true" style={{ fontSize: '18px' }}>search</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search services…"
            aria-label="Search services"
            className="input pl-10"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter services by category"
          className="input"
        >
          <option value="All">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
      </div>

      <ErrorBanner message={loadError} onRetry={fetchServices} onDismiss={() => setLoadError('')} />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array(6).fill(0).map((_, index) => (
            <div key={index} className="h-44 animate-pulse rounded-2xl bg-surface-container-low" />
          ))}
        </div>
      ) : visibleServices.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="spa"
            title={services.length ? 'No services match this view' : 'No services yet'}
            message={services.length ? 'Try a different search or category.' : 'Add haircuts, treatments and other bookable services to start taking appointments.'}
            action={(
              <button type="button" onClick={openAdd} className="btn-primary min-h-10 px-4 text-[13px]">
                Add Service
              </button>
            )}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleServices.map((service) => {
            const available = service.available !== false;
            const busy = deletingId === service._id;
            return (
              <article
                key={service._id}
                data-testid={`service-card-${service._id}`}
                className={`card flex flex-col p-4 sm:p-5 ${available ? '' : 'opacity-75'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-[14px] font-extrabold text-ink">{service.name}</h2>
                    <p className="mt-0.5 text-[12.5px] font-medium text-muted">{service.category || 'General'}</p>
                  </div>
                  <StatusBadge tone={available ? 'success' : 'neutral'}>
                    {available ? 'Available' : 'Unavailable'}
                  </StatusBadge>
                </div>

                {service.description ? (
                  <p className="mt-2 line-clamp-2 text-[13px] text-on-surface-variant">{service.description}</p>
                ) : null}

                <div className="mt-3 flex items-center gap-4 border-t border-line pt-3">
                  <span className="font-mono text-[15px] font-extrabold tabular-nums text-primary">{formatKes(service.price)}</span>
                  <span className="text-[12.5px] font-semibold text-muted">{formatDuration(service.durationMinutes)}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(service)}
                    aria-label={`Edit ${service.name}`}
                    className="btn-secondary min-h-9 px-3 text-[12.5px]"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '16px' }}>edit</span>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAvailability(service)}
                    aria-label={`${available ? 'Mark unavailable' : 'Mark available'} ${service.name}`}
                    className="btn-secondary min-h-9 px-3 text-[12.5px]"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '16px' }}>
                      {available ? 'block' : 'check_circle'}
                    </span>
                    {available ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(service)}
                    disabled={busy}
                    aria-label={`Delete ${service.name}`}
                    className="btn-ghost ml-auto min-h-9 px-2.5 text-[12.5px] text-error hover:bg-red-50"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>delete</span>
                    {busy ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal open={showModal} onClose={closeModal} title={editing ? 'Edit service' : 'Add service'}>
        <form onSubmit={handleSave} className="space-y-4" noValidate>
          <div>
            <label htmlFor="service-name" className="label">Service Name</label>
            <input
              id="service-name"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              className="input"
              placeholder="e.g. Signature Haircut"
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="service-category" className="label">Category</label>
              <input
                id="service-category"
                list="service-categories"
                value={form.category}
                onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                className="input"
                placeholder="Hair"
              />
              <datalist id="service-categories">
                {formCategories.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="service-duration" className="label">Duration (minutes)</label>
              <input
                id="service-duration"
                type="number"
                min="5"
                max="480"
                step="5"
                value={form.durationMinutes}
                onChange={(e) => setForm((prev) => ({ ...prev, durationMinutes: e.target.value }))}
                className="input"
                required
              />
            </div>
            <div>
              <label htmlFor="service-price" className="label">Price</label>
              <input
                id="service-price"
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                className="input"
                placeholder="0"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="service-description" className="label">Description</label>
            <textarea
              id="service-description"
              rows={2}
              maxLength={500}
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              className="input"
              placeholder="What the service includes…"
            />
          </div>
          <label className="flex items-center gap-2.5 text-[13px] font-semibold text-on-surface">
            <input
              type="checkbox"
              checked={form.available}
              onChange={(e) => setForm((prev) => ({ ...prev, available: e.target.checked }))}
              className="h-4 w-4 rounded border-line text-primary"
            />
            Available for booking
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeModal} disabled={saving} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : editing ? 'Update Service' : 'Add Service'}
            </button>
          </div>
        </form>
      </Modal>
    </PageLayout>
  );
}
