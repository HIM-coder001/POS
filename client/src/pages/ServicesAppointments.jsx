import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useSettings } from '../context/SettingsContext';
import ReceiptModal from '../components/checkout/ReceiptModal';
import AppointmentSettleModal from '../components/AppointmentSettleModal';
import { PageLayout, ErrorBanner, EmptyState, StatusBadge } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import {
  ACTIVE_APPOINTMENT_STATUSES,
  APPOINTMENT_FILTERS,
  APPOINTMENT_STATUS_META,
  eatDateString,
  formatAppointmentSlot,
  formatDuration,
  formatEatDateInput,
  formatEatTimeInput,
  formatKes,
  toEatIso,
} from '../config/services';

const PAYMENT_METHOD_LABELS = {
  cash: 'Cash',
  card: 'Card',
  mpesa: 'M-Pesa',
};

const STATUS_TOASTS = {
  confirmed: (label) => `${label} confirmed`,
  in_progress: (label) => `${label} started`,
  cancelled: (label) => `${label} cancelled`,
  no_show: (label) => `${label} marked no-show`,
};

export default function ServicesAppointments() {
  const { settings } = useSettings();
  const [appointments, setAppointments] = useState([]);
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [serviceSearch, setServiceSearch] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState([]);
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState(() => eatDateString());
  const [startTime, setStartTime] = useState('09:00');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [editingAppointment, setEditingAppointment] = useState(null);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');
  const [settleAppointment, setSettleAppointment] = useState(null);
  const [receiptSale, setReceiptSale] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [appointmentsRes, catalogRes, staffRes] = await Promise.all([
        api.get('/services/appointments'),
        api.get('/services/catalog'),
        api.get('/services/staff'),
      ]);
      setAppointments(appointmentsRes.data.appointments || []);
      setServices(catalogRes.data.services || []);
      setStaff(staffRes.data.staff || []);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load appointments'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchAll();
    };
    void run();
    return () => { active = false; };
  }, [fetchAll]);

  const visibleAppointments = useMemo(() => {
    if (statusFilter === 'active') {
      return appointments.filter((appointment) => ACTIVE_APPOINTMENT_STATUSES.includes(appointment.status));
    }
    if (statusFilter === 'completed') {
      return appointments.filter((appointment) => appointment.status === 'completed');
    }
    if (statusFilter === 'cancelled') {
      return appointments.filter((appointment) => ['cancelled', 'no_show'].includes(appointment.status));
    }
    return appointments;
  }, [appointments, statusFilter]);

  const filteredServices = useMemo(() => {
    const query = serviceSearch.trim().toLowerCase();
    return services.filter((service) => {
      if (!query) return true;
      return `${service.name || ''} ${service.category || ''}`.toLowerCase().includes(query);
    });
  }, [services, serviceSearch]);

  const selectedServices = useMemo(() => (
    selectedServiceIds.map((id) => {
      const found = services.find((service) => service._id === id);
      if (found) return found;
      const item = (editingAppointment?.items || [])
        .find((entry) => String(entry.service?._id || entry.service || '') === id);
      if (!item) return null;
      return {
        _id: id,
        name: item.name,
        price: Number(item.price) || 0,
        durationMinutes: Number(item.durationMinutes) || 0,
        available: true,
      };
    }).filter(Boolean)
  ), [selectedServiceIds, services, editingAppointment]);

  const draftTotal = useMemo(
    () => selectedServices.reduce((sum, service) => sum + (Number(service.price) || 0), 0),
    [selectedServices]
  );
  const draftDuration = useMemo(
    () => selectedServices.reduce((sum, service) => sum + (Number(service.durationMinutes) || 0), 0),
    [selectedServices]
  );

  const resetForm = () => {
    setSelectedServiceIds([]);
    setStaffId('');
    setDate(eatDateString());
    setStartTime('09:00');
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setServiceSearch('');
    setEditingAppointment(null);
  };

  const toggleService = (service) => {
    if (service.available === false) return;
    setSelectedServiceIds((prev) => {
      if (prev.includes(service._id)) return prev.filter((id) => id !== service._id);
      if (prev.length >= 10) {
        toast.error('Up to 10 services can be booked per appointment');
        return prev;
      }
      return [...prev, service._id];
    });
  };

  const startEdit = (appointment) => {
    setEditingAppointment(appointment);
    setStaffId(String(appointment.staff?._id || appointment.staff || ''));
    setDate(formatEatDateInput(appointment.startAt));
    setStartTime(formatEatTimeInput(appointment.startAt));
    setSelectedServiceIds((appointment.items || []).map((item) => (
      String(item.service?._id || item.service || '')
    )).filter(Boolean));
    setCustomerName(appointment.customerName && appointment.customerName !== 'Walk-in' ? appointment.customerName : '');
    setCustomerPhone(appointment.customerPhone || '');
    setNotes(appointment.notes || '');
    setServiceSearch('');
  };

  const submitBooking = async () => {
    if (!staffId) return toast.error('Choose a stylist for this appointment');
    if (selectedServiceIds.length === 0) return toast.error('Add at least one service');
    if (!date || !startTime) return toast.error('Choose a date and start time');
    const startAt = toEatIso(date, startTime);
    if (!startAt) return toast.error('Choose a valid date and start time');

    const payload = {
      staffId,
      startAt,
      items: selectedServiceIds.map((serviceId) => ({ serviceId, quantity: 1 })),
      customerName: customerName.trim() || 'Walk-in',
      customerPhone: customerPhone.trim(),
      notes: notes.trim(),
    };

    setSaving(true);
    try {
      if (editingAppointment) {
        const { data } = await api.put(`/services/appointments/${editingAppointment._id}`, payload);
        toast.success(`${data.appointmentNumber || 'Appointment'} updated`);
      } else {
        const { data } = await api.post('/services/appointments', payload);
        toast.success(`${data.appointmentNumber || 'Appointment'} booked`);
      }
      resetForm();
      await fetchAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, editingAppointment ? 'Could not update appointment' : 'Could not book appointment'));
    } finally {
      setSaving(false);
    }
  };

  const moveStatus = async (appointment, nextStatus) => {
    const label = appointment.appointmentNumber || 'This appointment';
    if (nextStatus === 'cancelled' && !window.confirm(`Cancel ${label}?`)) return;
    if (nextStatus === 'no_show' && !window.confirm(`Mark ${label} as a no-show?`)) return;
    setActingId(appointment._id);
    try {
      await api.patch(`/services/appointments/${appointment._id}/status`, { status: nextStatus });
      toast.success((STATUS_TOASTS[nextStatus] || (() => 'Appointment updated'))(label));
      if (editingAppointment?._id === appointment._id && ['cancelled', 'no_show'].includes(nextStatus)) {
        resetForm();
      }
      await fetchAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update appointment status'));
    } finally {
      setActingId('');
    }
  };

  return (
    <PageLayout title="Appointments" subtitle={`${appointments.length} appointments booked`}>
      <div>
        <h1 className="text-[20px] font-extrabold text-on-surface">Appointments</h1>
        <p className="mt-0.5 text-[15px] text-on-surface-variant/70">
          Book clients into stylist schedules, track them on the floor, and collect payment at checkout.
        </p>
      </div>

      <ErrorBanner message={loadError} onRetry={fetchAll} onDismiss={() => setLoadError('')} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {APPOINTMENT_FILTERS.map((filter) => (
              <button
                key={filter.key}
                type="button"
                onClick={() => setStatusFilter(filter.key)}
                className={`rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors ${
                  statusFilter === filter.key
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-ink'
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array(4).fill(0).map((_, index) => (
                <div key={index} className="h-36 animate-pulse rounded-2xl bg-surface-container-low" />
              ))}
            </div>
          ) : visibleAppointments.length === 0 ? (
            <div className="card">
              <EmptyState
                icon="event"
                title={appointments.length ? 'No appointments in this view' : 'No appointments yet'}
                message={appointments.length
                  ? 'Try another status filter.'
                  : 'Pick a stylist, add services and book the first client on the right.'}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {visibleAppointments.map((appointment) => {
                const meta = APPOINTMENT_STATUS_META[appointment.status] || APPOINTMENT_STATUS_META.scheduled;
                const busy = actingId === appointment._id;
                const editable = ['scheduled', 'confirmed'].includes(appointment.status);
                const active = ACTIVE_APPOINTMENT_STATUSES.includes(appointment.status);
                return (
                  <article
                    key={appointment._id}
                    data-testid={`appointment-card-${appointment._id}`}
                    className="card p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-mono text-[17px] font-extrabold text-ink">
                            {appointment.appointmentNumber || 'Appointment'}
                          </h2>
                          <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                          {appointment.status === 'completed' && appointment.paymentMethod ? (
                            <span className="text-[13px] font-semibold text-muted">
                              Paid · {PAYMENT_METHOD_LABELS[appointment.paymentMethod] || appointment.paymentMethod}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[14px] text-muted">
                          {formatAppointmentSlot(appointment.startAt, appointment.endAt)}
                          {' · '}
                          {appointment.staffName || 'Unassigned'}
                        </p>
                        <p className="mt-0.5 text-[14px] text-on-surface-variant">
                          {appointment.customerName || 'Walk-in'}
                          {appointment.customerPhone ? ` · ${appointment.customerPhone}` : ''}
                        </p>
                      </div>
                      <p className="font-mono text-[18px] font-extrabold tabular-nums text-primary">
                        {formatKes(appointment.total)}
                      </p>
                    </div>

                    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[14.5px]">
                      {(appointment.items || []).map((item, index) => (
                        <li key={item._id || index} className="text-on-surface-variant">
                          <span className="font-bold text-ink">{item.quantity}×</span> {item.name}
                          {item.durationMinutes ? (
                            <span className="text-muted"> · {formatDuration(item.durationMinutes)}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>

                    {appointment.notes ? (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[13.5px] font-medium text-amber-800">
                        Note: {appointment.notes}
                      </p>
                    ) : null}

                    {appointment.receiptNumber && appointment.status === 'completed' ? (
                      <p className="mt-2 text-[13px] text-muted">
                        Receipt <span className="font-mono font-semibold text-on-surface-variant">{appointment.receiptNumber}</span>
                      </p>
                    ) : null}

                    {active || editable ? (
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                        {appointment.status === 'scheduled' ? (
                          <button
                            type="button"
                            onClick={() => moveStatus(appointment, 'confirmed')}
                            disabled={busy}
                            className="btn-secondary px-3 py-1.5 text-[13.5px]"
                          >
                            Confirm
                          </button>
                        ) : null}
                        {['scheduled', 'confirmed'].includes(appointment.status) ? (
                          <button
                            type="button"
                            onClick={() => moveStatus(appointment, 'in_progress')}
                            disabled={busy}
                            className="btn-secondary px-3 py-1.5 text-[13.5px]"
                          >
                            Start service
                          </button>
                        ) : null}
                        {editable ? (
                          <button
                            type="button"
                            onClick={() => startEdit(appointment)}
                            disabled={busy}
                            className="btn-secondary px-3 py-1.5 text-[13.5px]"
                          >
                            Edit
                          </button>
                        ) : null}
                        {active ? (
                          <button
                            type="button"
                            onClick={() => setSettleAppointment(appointment)}
                            disabled={busy}
                            className="btn-primary px-3 py-1.5 text-[13.5px]"
                          >
                            Collect payment
                          </button>
                        ) : null}
                        {['scheduled', 'confirmed'].includes(appointment.status) ? (
                          <button
                            type="button"
                            onClick={() => moveStatus(appointment, 'no_show')}
                            disabled={busy}
                            className="btn-ghost px-2.5 py-1.5 text-[13.5px] text-muted hover:bg-surface-container"
                          >
                            No-show
                          </button>
                        ) : null}
                        {active ? (
                          <button
                            type="button"
                            onClick={() => moveStatus(appointment, 'cancelled')}
                            disabled={busy}
                            className="btn-ghost ml-auto px-2.5 py-1.5 text-[13.5px] text-error hover:bg-red-50"
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="card h-fit p-4 sm:p-5 xl:sticky xl:top-24">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-extrabold text-ink">
                {editingAppointment ? `Reschedule ${editingAppointment.appointmentNumber || 'appointment'}` : 'New appointment'}
              </h2>
              <p className="mt-0.5 text-[14px] text-muted">
                {editingAppointment
                  ? 'Change the time, stylist or services, then save.'
                  : 'Pick a stylist and time, then add the services the client booked.'}
              </p>
            </div>
            {editingAppointment ? (
              <button type="button" onClick={resetForm} disabled={saving} className="btn-ghost px-2 py-1 text-[13px]">
                Discard
              </button>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="appointment-staff" className="label">Stylist</label>
              <select
                id="appointment-staff"
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                className="input"
              >
                <option value="">Select stylist…</option>
                {staff.map((member) => (
                  <option key={member._id} value={member._id}>
                    {member.name} · {member.role}
                  </option>
                ))}
              </select>
              {staff.length === 0 ? (
                <p className="mt-1.5 text-[13px] text-amber-700">
                  No eligible staff yet. Create a stylist user or grant the services permission first.
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="appointment-date" className="label">Date</label>
                <input
                  id="appointment-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="appointment-start-time" className="label">Start time</label>
                <input
                  id="appointment-start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="input"
                />
              </div>
            </div>

            <div>
              <label htmlFor="appointment-service-search" className="label">Services</label>
              <input
                id="appointment-service-search"
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                placeholder="Search services…"
                className="input"
              />
              <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {filteredServices.length === 0 ? (
                  <p className="rounded-xl bg-surface-container-low px-3 py-4 text-center text-[14px] text-muted">
                    {services.length === 0 ? 'No services in the catalog yet.' : 'No services match this search.'}
                  </p>
                ) : filteredServices.map((service) => {
                  const unavailable = service.available === false;
                  const selected = selectedServiceIds.includes(service._id);
                  return (
                    <button
                      key={service._id}
                      type="button"
                      onClick={() => toggleService(service)}
                      disabled={unavailable}
                      aria-pressed={selected}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        selected ? 'border-primary bg-tint' : 'border-line hover:border-primary/40'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[14.5px] font-bold text-ink">{service.name}</span>
                        <span className="block text-[13px] text-muted">
                          {formatDuration(service.durationMinutes)}{unavailable ? ' · Unavailable' : ''}
                        </span>
                      </span>
                      <span className="flex flex-shrink-0 items-center gap-2">
                        <span className="font-mono text-[13.5px] font-bold tabular-nums text-primary">
                          {formatKes(service.price)}
                        </span>
                        {selected ? (
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-on-primary">
                            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '16px' }}>check</span>
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-line p-3">
              <div className="flex items-center justify-between">
                <p className="text-[13.5px] font-bold uppercase tracking-wider text-muted">Selected services</p>
                <span className="text-[13px] text-muted">{selectedServices.length} selected</span>
              </div>
              {selectedServices.length === 0 ? (
                <p className="py-3 text-center text-[14px] text-muted">Tap services to add them to the appointment.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {selectedServices.map((service) => (
                    <li key={service._id} className="flex items-center gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14.5px] font-semibold text-ink">{service.name}</p>
                        <p className="font-mono text-[12.5px] text-muted">
                          {formatDuration(service.durationMinutes)} · {formatKes(service.price)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleService(service)}
                        aria-label={`Remove ${service.name}`}
                        className="btn-icon h-8 w-8 text-error hover:bg-red-50"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>close</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2.5">
                <span className="text-[14px] font-bold text-ink">
                  Total{draftDuration ? ` · ${formatDuration(draftDuration)}` : ''}
                </span>
                <span className="font-mono text-[18px] font-extrabold tabular-nums text-primary">{formatKes(draftTotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="appointment-customer-name" className="label">Customer name</label>
                <input
                  id="appointment-customer-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  maxLength={120}
                  placeholder="Walk-in"
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="appointment-customer-phone" className="label">Customer phone</label>
                <input
                  id="appointment-customer-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  maxLength={40}
                  placeholder="0712345678"
                  className="input"
                />
              </div>
            </div>

            <div>
              <label htmlFor="appointment-notes" className="label">Notes</label>
              <textarea
                id="appointment-notes"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input"
                placeholder="Style preferences, allergies, arrival notes…"
              />
            </div>

            <button
              type="button"
              onClick={submitBooking}
              disabled={saving}
              className="btn-primary min-h-11 w-full justify-center"
            >
              {saving ? 'Saving…' : editingAppointment ? 'Save changes' : 'Book appointment'}
            </button>
          </div>
        </aside>
      </div>

      {settleAppointment ? (
        <AppointmentSettleModal
          appointment={settleAppointment}
          onClose={() => {
            setSettleAppointment(null);
            fetchAll();
          }}
          onSettled={(appointment, sale) => {
            setSettleAppointment(null);
            setReceiptSale(sale || null);
            fetchAll();
          }}
        />
      ) : null}

      {receiptSale ? (
        <ReceiptModal
          completedSaleData={receiptSale}
          settings={settings}
          onClose={() => setReceiptSale(null)}
          onPrint={() => window.print()}
        />
      ) : null}
    </PageLayout>
  );
}
