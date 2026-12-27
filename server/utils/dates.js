const TZ = 'Africa/Nairobi';
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

// Kenya has no DST, so a fixed +03:00 offset is exact.
const eatDateString = (d = new Date()) =>
  new Date(d.getTime() + EAT_OFFSET_MS).toISOString().slice(0, 10);

const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const dayBoundsEAT = (dateInput = new Date()) => {
  const date = typeof dateInput === 'string' ? dateInput.slice(0, 10) : eatDateString(dateInput);
  return {
    date,
    start: new Date(`${date}T00:00:00.000+03:00`),
    end: new Date(`${date}T23:59:59.999+03:00`),
  };
};

const monthBoundsEAT = (d = new Date()) => {
  const eat = new Date(d.getTime() + EAT_OFFSET_MS);
  const y = eat.getUTCFullYear();
  const m = eat.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m, 1) - EAT_OFFSET_MS),
    end: new Date(Date.UTC(y, m + 1, 1) - EAT_OFFSET_MS - 1),
  };
};

const lastMonthBoundsEAT = (d = new Date()) => {
  const eat = new Date(d.getTime() + EAT_OFFSET_MS);
  const y = eat.getUTCFullYear();
  const m = eat.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m - 1, 1) - EAT_OFFSET_MS),
    end: new Date(Date.UTC(y, m, 1) - EAT_OFFSET_MS - 1),
  };
};

module.exports = {
  TZ,
  eatDateString,
  addDays,
  dayBoundsEAT,
  monthBoundsEAT,
  lastMonthBoundsEAT,
};
