export const DEVICE_ONLINE_WINDOW_MS = 5 * 60 * 1000;

export const DEVICE_TYPES = [
  { key: 'pos_terminal', label: 'POS terminal', description: 'Counter till or desktop register.' },
  { key: 'tablet', label: 'Tablet', description: 'Mobile ordering or floor tablet.' },
  { key: 'mobile', label: 'Mobile phone', description: 'Handheld checkout or stock device.' },
  { key: 'printer', label: 'Receipt printer', description: 'Shared branch receipt printer.' },
  { key: 'other', label: 'Other', description: 'Any other registered device.' },
];

export const DEVICE_TYPE_LABELS = Object.fromEntries(
  DEVICE_TYPES.map((type) => [type.key, type.label])
);

export function isDeviceOnline(device, now = Date.now()) {
  if (!device || device.isActive === false || !device.lastSeenAt) return false;
  const seenAt = new Date(device.lastSeenAt).getTime();
  if (Number.isNaN(seenAt)) return false;
  return now - seenAt <= DEVICE_ONLINE_WINDOW_MS;
}

export function devicePresence(device, now = Date.now()) {
  if (!device) return 'offline';
  if (device.isActive === false) return 'disabled';
  return isDeviceOnline(device, now) ? 'online' : 'offline';
}

export function formatLastSeen(lastSeenAt, now = Date.now()) {
  if (!lastSeenAt) return 'Never seen';
  const seenAt = new Date(lastSeenAt).getTime();
  if (Number.isNaN(seenAt)) return 'Never seen';
  const diff = Math.max(0, now - seenAt);
  if (diff < 60 * 1000) return 'Just now';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  return new Date(lastSeenAt).toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatBranchLimit(limit) {
  return limit === null || limit === undefined ? 'Unlimited' : String(limit);
}
