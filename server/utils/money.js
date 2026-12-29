const round2 = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

// Recipe/stock quantities may be fractional (e.g. 0.25 kg); keep six decimals.
const roundQuantity = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000000) / 1000000;
};

// STK Push only accepts whole-shilling amounts.
const expectedStkAmount = (total) => Math.max(1, Math.ceil(round2(total)));

// Integer-cent arithmetic keeps KES Number API fields while avoiding float drift.
const toCents = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100);
};

const fromCents = (cents) => Math.round(Number(cents) || 0) / 100;

const percentOfCents = (cents, percent) =>
  Math.round((Number(cents) || 0) * (Number(percent) || 0) / 100);

const multiplyCents = (unitCents, quantity) =>
  Math.round(Number(unitCents) || 0) * Math.trunc(Number(quantity) || 0);

const sumCents = (centsList) =>
  (Array.isArray(centsList) ? centsList : []).reduce((acc, c) => acc + Math.round(Number(c) || 0), 0);

module.exports = {
  round2,
  roundQuantity,
  expectedStkAmount,
  toCents,
  fromCents,
  percentOfCents,
  multiplyCents,
  sumCents,
};
