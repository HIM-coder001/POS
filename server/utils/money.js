const round2 = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

// STK Push only accepts whole-shilling amounts.
const expectedStkAmount = (total) => Math.max(1, Math.ceil(round2(total)));

module.exports = { round2, expectedStkAmount };
