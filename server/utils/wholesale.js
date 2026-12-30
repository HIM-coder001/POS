const { round2 } = require('./money');

function normalizeWholesaleTiers(tiers) {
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

function resolveWholesaleTier(basePrice, tiers, quantity) {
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

// Positive creditBalance means the customer owes the business.
function creditAvailable(customer) {
  if (!customer) return 0;
  const limit = Number(customer.creditLimit) || 0;
  const owed = Number(customer.creditBalance) || 0;
  return round2(limit - owed);
}

module.exports = {
  normalizeWholesaleTiers,
  resolveWholesaleTier,
  creditAvailable,
};
