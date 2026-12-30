const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WARRANTY_ALERT_DAYS = 30;

function normalizeSerial(value) {
  return String(value ?? '').trim().toUpperCase();
}

function normalizeSerialList(list) {
  const seen = new Set();
  const normalized = [];
  const duplicates = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const serial = normalizeSerial(raw);
    if (!serial) continue;
    if (seen.has(serial)) {
      duplicates.push(serial);
      continue;
    }
    seen.add(serial);
    normalized.push(serial);
  }
  return { serials: normalized, duplicates };
}

function addMonthsUtc(date, months) {
  const base = new Date(date);
  if (Number.isNaN(base.getTime())) return null;
  const result = new Date(base.getTime());
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

function computeWarrantyEnd(soldAt, months) {
  const duration = Number(months) || 0;
  if (duration <= 0 || !soldAt) return null;
  return addMonthsUtc(soldAt, duration);
}

function daysUntilWarrantyEnd(unit, now = new Date()) {
  if (!unit?.warrantyEnd) return null;
  const end = new Date(unit.warrantyEnd);
  if (Number.isNaN(end.getTime())) return null;
  return Math.ceil((end.getTime() - new Date(now).getTime()) / MS_PER_DAY);
}

function getWarrantyStatus(unit, now = new Date()) {
  if (!unit || unit.status !== 'sold' || !unit.warrantyEnd) return null;
  const daysLeft = daysUntilWarrantyEnd(unit, now);
  if (daysLeft === null) return null;
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= WARRANTY_ALERT_DAYS) return 'expiring_soon';
  return 'active';
}

function decorateSerial(unit, now = new Date()) {
  if (!unit) return unit;
  const plain = typeof unit.toObject === 'function' ? unit.toObject() : { ...unit };
  const warrantyStatus = getWarrantyStatus(plain, now);
  return {
    ...plain,
    warrantyStatus,
    warrantyDaysLeft: daysUntilWarrantyEnd(plain, now),
  };
}

module.exports = {
  MS_PER_DAY,
  WARRANTY_ALERT_DAYS,
  normalizeSerial,
  normalizeSerialList,
  addMonthsUtc,
  computeWarrantyEnd,
  daysUntilWarrantyEnd,
  getWarrantyStatus,
  decorateSerial,
};
