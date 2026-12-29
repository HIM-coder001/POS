export const MENU_CATEGORIES = ['Breakfast', 'Starters', 'Mains', 'Grills', 'Sides', 'Desserts', 'Drinks'];

export const ORDER_STATUS_META = {
  open: { label: 'Open', tone: 'neutral' },
  pending: { label: 'New', tone: 'warning' },
  preparing: { label: 'Preparing', tone: 'info' },
  ready: { label: 'Ready', tone: 'success' },
  served: { label: 'Served', tone: 'info' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const TABLE_STATUS_META = {
  available: { label: 'Available', tone: 'success' },
  occupied: { label: 'Occupied', tone: 'warning' },
  reserved: { label: 'Reserved', tone: 'info' },
};

export const KITCHEN_COLUMNS = [
  { key: 'pending', label: 'New orders', hint: 'Sent from the floor', accent: 'border-l-amber-500', actionLabel: 'Start preparing', nextStatus: 'preparing' },
  { key: 'preparing', label: 'Preparing', hint: 'On the line', accent: 'border-l-blue-500', actionLabel: 'Mark ready', nextStatus: 'ready' },
  { key: 'ready', label: 'Ready to serve', hint: 'Waiting for pickup', accent: 'border-l-primary', actionLabel: null, nextStatus: null },
];

export const ACTIVE_ORDER_STATUSES = ['open', 'pending', 'preparing', 'ready', 'served'];

export function formatKes(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
}

export function elapsedLabel(value, now = Date.now()) {
  if (!value) return 'just now';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return 'just now';
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}
