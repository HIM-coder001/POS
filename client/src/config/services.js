export const SERVICE_CATEGORIES = [
  'Hair',
  'Beards',
  'Braids & Weaves',
  'Nails',
  'Skin & Facials',
  'Makeup',
  'Spa & Massage',
  'Other',
];

export const DAYS_OF_WEEK = [
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
  { value: 0, label: 'Sunday', short: 'Sun' },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export const APPOINTMENT_STATUS_META = {
  scheduled: { label: 'Scheduled', tone: 'info' },
  confirmed: { label: 'Confirmed', tone: 'neutral' },
  in_progress: { label: 'In service', tone: 'warning' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  no_show: { label: 'No-show', tone: 'danger' },
};

export const ACTIVE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress'];
export const SETTLEABLE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress'];

export const APPOINTMENT_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

export function dayLabel(value) {
  const match = DAYS_OF_WEEK.find((day) => day.value === Number(value));
  return match ? match.label : 'Day';
}

export function formatKes(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
}

export function formatDuration(totalMinutes) {
  const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function eatShifted(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + EAT_OFFSET_MS);
}

export function eatDateString(now = new Date()) {
  const shifted = eatShifted(now);
  return shifted ? shifted.toISOString().slice(0, 10) : '';
}

export function toEatIso(dateStr, timeStr) {
  const date = String(dateStr || '').trim();
  const time = String(timeStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return '';
  const parsed = new Date(`${date}T${time}:00+03:00`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

export function formatEatDateInput(value) {
  const shifted = eatShifted(value);
  return shifted ? shifted.toISOString().slice(0, 10) : '';
}

export function formatEatTimeInput(value) {
  const shifted = eatShifted(value);
  return shifted ? shifted.toISOString().slice(11, 16) : '';
}

export function formatEatDate(value) {
  const shifted = eatShifted(value);
  if (!shifted) return '—';
  const day = shifted.getUTCDate();
  const month = MONTHS[shifted.getUTCMonth()];
  const year = shifted.getUTCFullYear();
  return `${DAY_LABELS[shifted.getUTCDay()]} ${day} ${month} ${year}`;
}

export function formatEatTime(value) {
  const shifted = eatShifted(value);
  return shifted ? shifted.toISOString().slice(11, 16) : '—';
}

export function formatAppointmentSlot(startAt, endAt) {
  if (!startAt) return '—';
  const start = eatShifted(startAt);
  if (!start) return '—';
  const dateLabel = `${DAY_LABELS[start.getUTCDay()]} ${start.getUTCDate()} ${MONTHS[start.getUTCMonth()]}`;
  const startTime = start.toISOString().slice(11, 16);
  const endTime = endAt ? formatEatTime(endAt) : '';
  return endTime ? `${dateLabel} · ${startTime}–${endTime}` : `${dateLabel} · ${startTime}`;
}
