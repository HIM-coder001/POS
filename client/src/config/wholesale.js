import { round2 } from '../lib/money';

export const WHOLESALE_TABS = [
  { id: 'tiers', label: 'Price tiers' },
  { id: 'credit', label: 'Credit accounts' },
];

export const formatKes = (value) => `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

export function normalizeWholesaleTiers(tiers) {
  if (!Array.isArray(tiers)) return [];
  const byQuantity = new Map();
  for (const tier of tiers) {
    const minQuantity = Math.trunc(Number(tier?.minQuantity));
    const price = round2(tier?.price);
    if (!Number.isFinite(minQuantity) || minQuantity < 2) continue;
    if (!Number.isFinite(price) || price < 0) continue;
    byQuantity.set(minQuantity, { minQuantity, price });
  }
  return Array.from(byQuantity.values()).sort((a, b) => a.minQuantity - b.minQuantity);
}

export function resolveWholesaleTier(basePrice, tiers, quantity) {
  const qty = Math.trunc(Number(quantity) || 0);
  if (qty <= 0) return null;
  const normalized = normalizeWholesaleTiers(tiers);
  let matched = null;
  for (const tier of normalized) {
    if (tier.minQuantity <= qty) matched = tier;
    else break;
  }
  if (!matched) return null;
  return {
    price: matched.price,
    tier: {
      minQuantity: matched.minQuantity,
      price: matched.price,
      basePrice: round2(basePrice),
    },
  };
}

export function wholesaleUnitPrice(item, enabled) {
  const basePrice = round2(item?.price ?? 0);
  if (!enabled) return { unitPrice: basePrice, tier: null };
  const match = resolveWholesaleTier(basePrice, item?.wholesaleTiers, item?.quantity);
  if (!match) return { unitPrice: basePrice, tier: null };
  return { unitPrice: match.price, tier: match.tier };
}

// Positive creditBalance means the customer owes the business.
export function creditAvailable(customer) {
  if (!customer) return 0;
  const limit = Number(customer.creditLimit) || 0;
  const owed = Number(customer.creditBalance) || 0;
  return round2(limit - owed);
}

export function creditSaleIssue(customer, amount) {
  if (!customer) return 'Select a wholesale customer for a credit sale.';
  const name = customer.name || 'Customer';
  if (customer.isWholesale !== true) return `${name} is not a wholesale credit customer.`;
  const creditLimit = round2(Number(customer.creditLimit) || 0);
  if (creditLimit <= 0) return `${name} does not have a credit limit.`;
  const available = creditAvailable(customer);
  if (available + 0.005 < round2(amount)) {
    return `Insufficient credit for ${name}. Available: KES ${Math.max(0, available).toFixed(2)}`;
  }
  return null;
}

export function tierSummary(tiers) {
  const normalized = normalizeWholesaleTiers(tiers);
  if (normalized.length === 0) return 'No wholesale tiers';
  return normalized
    .map((tier) => `${tier.minQuantity}+ @ ${formatKes(tier.price)}`)
    .join(' · ');
}
