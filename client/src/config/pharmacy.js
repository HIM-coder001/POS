export const EXPIRY_WINDOW_DAYS = 30;

export const BATCH_STATUS_META = {
  ok: { label: 'OK', tone: 'success' },
  expiring_soon: { label: 'Expiring soon', tone: 'warning' },
  expired: { label: 'Expired', tone: 'danger' },
  depleted: { label: 'Depleted', tone: 'neutral' },
};

export const MEDICINE_FILTERS = [
  { value: 'all', label: 'All medicines' },
  { value: 'low_stock', label: 'Low stock' },
  { value: 'out_of_stock', label: 'Out of stock' },
  { value: 'expiring', label: 'Expiring soon' },
  { value: 'expired', label: 'Expired batches' },
  { value: 'rx', label: 'Prescription required' },
];

export const BATCH_FILTERS = [
  { value: 'all', label: 'All batches' },
  { value: 'active', label: 'Active' },
  { value: 'expiring_soon', label: 'Expiring soon' },
  { value: 'expired', label: 'Expired' },
  { value: 'ok', label: 'OK' },
  { value: 'depleted', label: 'Depleted' },
];

export function formatKes(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
}

export function formatPharmacyDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function expiryLabel(daysUntilExpiry) {
  const days = Number(daysUntilExpiry);
  if (!Number.isFinite(days)) return '—';
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Expires today';
  return `${days}d left`;
}

export function todayDateInput(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}
