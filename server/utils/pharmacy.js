const MS_PER_DAY = 24 * 60 * 60 * 1000;
const EXPIRY_ALERT_DAYS = 30;

function startOfUtcDay(date = new Date()) {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseUtcDateOnly(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return startOfUtcDay(value);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function daysUntilExpiry(expiryDate, now = new Date()) {
  const expiryDay = parseUtcDateOnly(expiryDate);
  if (!expiryDay) return null;
  const today = startOfUtcDay(now);
  return Math.round((expiryDay.getTime() - today.getTime()) / MS_PER_DAY);
}

function getBatchStatus(batch, now = new Date()) {
  if ((Number(batch?.quantity) || 0) <= 0) return 'depleted';
  const days = daysUntilExpiry(batch?.expiryDate, now);
  if (days === null) return 'ok';
  if (days < 0) return 'expired';
  if (days <= EXPIRY_ALERT_DAYS) return 'expiring_soon';
  return 'ok';
}

function decorateBatch(batch, now = new Date()) {
  const raw = batch && typeof batch.toObject === 'function' ? batch.toObject() : { ...batch };
  const days = raw.expiryDate ? daysUntilExpiry(raw.expiryDate, now) : null;
  return {
    ...raw,
    status: getBatchStatus(raw, now),
    daysUntilExpiry: days,
  };
}

module.exports = {
  MS_PER_DAY,
  EXPIRY_ALERT_DAYS,
  startOfUtcDay,
  parseUtcDateOnly,
  daysUntilExpiry,
  getBatchStatus,
  decorateBatch,
};
