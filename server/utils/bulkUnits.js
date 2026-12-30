const { round2, roundQuantity } = require('./money');

const normalizeBulkUnits = (units) => {
  if (!Array.isArray(units)) return [];
  const seen = new Set();
  const result = [];
  for (const entry of units) {
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name ?? '').trim();
    const key = name.toLowerCase();
    const factorRaw = Number(entry.factor);
    const priceRaw = Number(entry.price);
    if (!name || seen.has(key)) continue;
    if (!Number.isFinite(factorRaw) || factorRaw <= 0) continue;
    if (!Number.isFinite(priceRaw) || priceRaw < 0) continue;
    seen.add(key);
    result.push({ name, factor: roundQuantity(factorRaw), price: round2(priceRaw) });
  }
  return result.sort((a, b) => a.factor - b.factor || a.name.localeCompare(b.name));
};

const resolveSellingUnit = (product, unitName) => {
  const baseUnit = String(product?.unit || 'unit').trim() || 'unit';
  const raw = String(unitName ?? '').trim();
  if (!raw) {
    return {
      name: baseUnit,
      baseUnit,
      factor: 1,
      price: round2(product?.price),
      isBase: true,
    };
  }
  const match = normalizeBulkUnits(product?.bulkUnits)
    .find((unit) => unit.name.toLowerCase() === raw.toLowerCase());
  if (!match) return null;
  return {
    name: match.name,
    baseUnit,
    factor: match.factor,
    price: match.price,
    isBase: false,
  };
};

const toBaseQuantity = (quantity, factor) => roundQuantity(
  (Number(quantity) || 0) * (Number(factor) || 1)
);

module.exports = { normalizeBulkUnits, resolveSellingUnit, toBaseQuantity };
