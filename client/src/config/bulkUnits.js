import { round2, roundQuantity } from '../lib/money';

export const normalizeBulkUnits = (units) => {
  if (!Array.isArray(units)) return [];
  const seen = new Set();
  const result = [];
  for (const entry of units) {
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name ?? '').trim();
    const key = name.toLowerCase();
    const factor = Number(entry.factor);
    const price = Number(entry.price);
    if (!name || seen.has(key)) continue;
    if (!Number.isFinite(factor) || factor <= 0) continue;
    if (!Number.isFinite(price) || price < 0) continue;
    seen.add(key);
    result.push({ name, factor: roundQuantity(factor), price: round2(price) });
  }
  return result.sort((a, b) => a.factor - b.factor || a.name.localeCompare(b.name));
};

export const hasBulkUnits = (product) => normalizeBulkUnits(product?.bulkUnits).length > 0;

export const bulkUnitOptions = (product) => {
  const baseUnit = String(product?.unit || 'unit').trim() || 'unit';
  const base = {
    name: baseUnit,
    baseUnit,
    factor: 1,
    price: round2(product?.price),
    isBase: true,
  };
  const packs = normalizeBulkUnits(product?.bulkUnits).map((unit) => ({
    name: unit.name,
    baseUnit,
    factor: unit.factor,
    price: unit.price,
    isBase: false,
  }));
  return [base, ...packs];
};

export const resolveSellingUnit = (product, unitName) => {
  const raw = String(unitName ?? '').trim();
  if (!raw) return bulkUnitOptions(product)[0];
  return bulkUnitOptions(product).find(
    (unit) => !unit.isBase && unit.name.toLowerCase() === raw.toLowerCase()
  ) || null;
};

export const toBaseQuantity = (quantity, factor) => roundQuantity(
  (Number(quantity) || 0) * (Number(factor) || 1)
);

export const buildBulkCartItem = (product, unitName) => {
  const unit = resolveSellingUnit(product, unitName) || bulkUnitOptions(product)[0];
  const key = unit.isBase ? String(product._id) : `${product._id}::unit:${unit.name.toLowerCase()}`;
  return {
    ...product,
    _id: key,
    productId: product._id,
    unitName: unit.isBase ? '' : unit.name,
    bulkUnitName: unit.name,
    bulkIsPack: !unit.isBase,
    bulkFactor: unit.factor,
    bulkBaseUnit: unit.baseUnit,
    price: unit.isBase ? product.price : unit.price,
    stock: product.stock,
    quantity: 1,
  };
};

export const isBulkLine = (item) => Boolean(
  item && (item.bulkFactor !== undefined || item.bulkIsPack !== undefined || item.bulkUnitName)
);

export const lineBaseQuantity = (item, quantity = item?.quantity) => {
  if (!item) return 0;
  const factor = isBulkLine(item) ? (Number(item.bulkFactor) || 1) : 1;
  return roundQuantity((Number(quantity) || 0) * factor);
};

export const maxSellableQuantity = (item) => {
  if (!item) return 0;
  const stock = Math.max(0, Number(item.stock) || 0);
  if (!isBulkLine(item) || !item.bulkIsPack) return stock;
  const factor = Number(item.bulkFactor) || 1;
  return Math.floor((stock + 1e-9) / factor);
};

export const bulkUnitsSummary = (product) => normalizeBulkUnits(product?.bulkUnits)
  .map((unit) => `1 ${unit.name} = ${unit.factor} ${String(product?.unit || 'unit').trim() || 'unit'}`)
  .join(' · ');

export const formatBulkQuantity = (quantity) => {
  const value = roundQuantity(quantity);
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
};
