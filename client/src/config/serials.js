export const WARRANTY_WINDOW_DAYS = 30;

export const SERIAL_STATUS_META = {
  in_stock: { label: 'In stock', tone: 'success' },
  sold: { label: 'Sold', tone: 'info' },
  written_off: { label: 'Written off', tone: 'neutral' },
};

export const WARRANTY_STATUS_META = {
  active: { label: 'Active', tone: 'success' },
  expiring_soon: { label: 'Expiring soon', tone: 'warning' },
  expired: { label: 'Expired', tone: 'danger' },
  none: { label: 'No warranty', tone: 'neutral' },
};

export const SERIAL_FILTERS = [
  { value: 'all', label: 'All serials' },
  { value: 'in_stock', label: 'In stock' },
  { value: 'sold', label: 'Sold' },
  { value: 'written_off', label: 'Written off' },
];

export const WARRANTY_FILTERS = [
  { value: 'all', label: 'Any warranty' },
  { value: 'active', label: 'Active warranty' },
  { value: 'expiring_soon', label: 'Expiring soon' },
  { value: 'expired', label: 'Expired' },
  { value: 'none', label: 'No warranty' },
];

export function formatKes(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
}

export function formatSerialDate(value) {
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

export function normalizeSerial(value) {
  return String(value ?? '').trim().toUpperCase();
}

export function warrantyLabel(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return '—';
  const days = Number(daysLeft);
  if (!Number.isFinite(days)) return '—';
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Ends today';
  return `${days}d left`;
}

export function parseSerialInput(text) {
  const parts = String(text ?? '')
    .split(/[\n,;]+/)
    .map(normalizeSerial)
    .filter(Boolean);
  const seen = new Set();
  const serials = [];
  const duplicates = [];
  for (const part of parts) {
    if (seen.has(part)) duplicates.push(part);
    else {
      seen.add(part);
      serials.push(part);
    }
  }
  return { serials, duplicates };
}
