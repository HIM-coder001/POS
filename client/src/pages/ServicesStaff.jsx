import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { PageLayout, Modal, ErrorBanner, EmptyState } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { DAYS_OF_WEEK, dayLabel } from '../config/services';

const DEFAULT_TIMES = { startTime: '09:00', endTime: '17:00' };

function buildDraft(member) {
  const rows = Array.isArray(member?.schedule) ? member.schedule : [];
  const byDay = new Map(rows.map((row) => [Number(row.dayOfWeek), row]));
  const hasSchedule = rows.length > 0;
  return DAYS_OF_WEEK.map((day) => {
    const row = byDay.get(day.value);
    if (row) {
      return {
        dayOfWeek: day.value,
        isOff: row.isOff === true,
        startTime: row.startTime || DEFAULT_TIMES.startTime,
        endTime: row.endTime || DEFAULT_TIMES.endTime,
      };
    }
    return {
      dayOfWeek: day.value,
      isOff: hasSchedule ? true : day.value === 0,
      ...DEFAULT_TIMES,
    };
  });
}

function scheduleSummary(member) {
  const rows = Array.isArray(member?.schedule) ? member.schedule : [];
  if (rows.length === 0) return 'Flexible — no schedule restrictions saved';
  const working = DAYS_OF_WEEK
    .map((day) => {
      const row = rows.find((entry) => Number(entry.dayOfWeek) === day.value);
      if (!row || row.isOff === true) return null;
      return `${day.short} ${row.startTime || ''}–${row.endTime || ''}`;
    })
    .filter(Boolean);
  return working.length > 0 ? working.join(' · ') : 'No working days — bookings blocked';
}

export default function ServicesStaff() {
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState([]);
  const [saving, setSaving] = useState(false);

  const fetchStaff = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await api.get('/services/staff');
      setStaff(Array.isArray(data) ? data : (data.staff || []));
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load staff schedules'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchStaff();
    };
    void run();
    return () => { active = false; };
  }, [fetchStaff]);

  const openEdit = (member) => {
    setEditing(member);
    setDraft(buildDraft(member));
  };

  const closeModal = () => {
    if (saving) return;
    setEditing(null);
  };

  const toggleDay = (dayOfWeek) => {
    setDraft((prev) => prev.map((row) => (
      row.dayOfWeek === dayOfWeek ? { ...row, isOff: !row.isOff } : row
    )));
  };

  const updateTime = (dayOfWeek, field, value) => {
    setDraft((prev) => prev.map((row) => (
      row.dayOfWeek === dayOfWeek ? { ...row, [field]: value } : row
    )));
  };

  const handleSave = async () => {
    if (!editing) return;
    for (const row of draft) {
      if (row.isOff) continue;
      if (!row.startTime || !row.endTime) {
        return toast.error(`${dayLabel(row.dayOfWeek)} needs a start and end time`);
      }
      if (row.startTime >= row.endTime) {
        return toast.error(`${dayLabel(row.dayOfWeek)} end time must be after start time`);
      }
    }

    setSaving(true);
    try {
      await api.put(`/services/staff/${editing._id}/schedule`, {
        days: draft.map((row) => ({
          dayOfWeek: row.dayOfWeek,
          startTime: row.startTime,
          endTime: row.endTime,
          isOff: row.isOff,
        })),
      });
      toast.success('Schedule updated');
      setEditing(null);
      await fetchStaff();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save schedule'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageLayout title="Staff Schedules" subtitle={`${staff.length} staff accepting appointments`}>
      <div>
        <h1 className="text-[18px] font-extrabold text-on-surface">Stylist Schedules</h1>
        <p className="mt-0.5 text-[13.5px] text-on-surface-variant/70">
          Set weekly working hours for each stylist so appointments are only booked when they are on shift.
        </p>
      </div>

      <ErrorBanner message={loadError} onRetry={fetchStaff} onDismiss={() => setLoadError('')} />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {Array(4).fill(0).map((_, index) => (
            <div key={index} className="h-36 animate-pulse rounded-2xl bg-surface-container-low" />
          ))}
        </div>
      ) : staff.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="groups"
            title="No staff can take appointments"
            message="Create a stylist user or grant the services_manage permission to a team member first."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {staff.map((member) => (
            <article key={member._id} data-testid={`staff-card-${member._id}`} className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-[14px] font-extrabold text-ink">{member.name}</h2>
                  <p className="mt-0.5 text-[12.5px] font-medium capitalize text-muted">{member.role}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(member)}
                  aria-label={`Edit schedule for ${member.name}`}
                  className="btn-secondary min-h-9 px-3 text-[12.5px]"
                >
                  <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '16px' }}>schedule</span>
                  Edit schedule
                </button>
              </div>
              <p className="mt-3 border-t border-line pt-3 text-[13px] text-on-surface-variant">
                {scheduleSummary(member)}
              </p>
            </article>
          ))}
        </div>
      )}

      <Modal open={Boolean(editing)} onClose={closeModal} title={`Edit schedule for ${editing?.name || 'staff'}`}>
        <div className="space-y-3">
          <div className="space-y-2">
            {draft.map((row) => {
              const label = dayLabel(row.dayOfWeek);
              return (
                <div
                  key={row.dayOfWeek}
                  data-testid={`schedule-day-${row.dayOfWeek}`}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-line p-3 sm:grid-cols-[110px_1fr_1fr] sm:items-center"
                >
                  <label className="flex items-center gap-2 text-[13px] font-bold text-on-surface">
                    <input
                      type="checkbox"
                      checked={!row.isOff}
                      onChange={() => toggleDay(row.dayOfWeek)}
                      aria-label={`${label} working`}
                      className="h-4 w-4 rounded border-line text-primary"
                    />
                    {label}
                  </label>
                  <input
                    type="time"
                    value={row.startTime}
                    disabled={row.isOff}
                    onChange={(e) => updateTime(row.dayOfWeek, 'startTime', e.target.value)}
                    aria-label={`${label} start time`}
                    className="input"
                  />
                  <input
                    type="time"
                    value={row.endTime}
                    disabled={row.isOff}
                    onChange={(e) => updateTime(row.dayOfWeek, 'endTime', e.target.value)}
                    aria-label={`${label} end time`}
                    className="input"
                  />
                </div>
              );
            })}
          </div>
          <p className="text-[13px] text-muted">
            Untick a day to mark the stylist off. Clients can only be booked inside these hours on ticked days.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeModal} disabled={saving} className="btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Save Schedule'}
            </button>
          </div>
        </div>
      </Modal>
    </PageLayout>
  );
}
