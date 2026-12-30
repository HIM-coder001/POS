function normalizeVariantPart(value, max = 60) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function normalizeVariantParts(input = {}) {
  return {
    size: normalizeVariantPart(input.size),
    color: normalizeVariantPart(input.color),
    style: normalizeVariantPart(input.style),
  };
}

function buildVariantLabel(parts = {}) {
  const { size, color, style } = normalizeVariantParts(parts);
  return [size, color, style].filter(Boolean).join(' / ');
}

function variantSkuSegment(value, max = 8) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, max);
}

function buildVariantSku(productSku, parts = {}) {
  const base = String(productSku || 'VAR').trim().toUpperCase() || 'VAR';
  const suffix = [parts.size, parts.color, parts.style]
    .map((part) => variantSkuSegment(part))
    .filter(Boolean)
    .join('-');
  return suffix ? `${base}-${suffix}` : `${base}-V`;
}

function buildVariantSnapshot(variant) {
  if (!variant) return undefined;
  return {
    variantId: variant._id,
    label: variant.label || buildVariantLabel(variant),
    size: variant.size || '',
    color: variant.color || '',
    style: variant.style || '',
    sku: variant.sku || '',
  };
}

module.exports = {
  normalizeVariantPart,
  normalizeVariantParts,
  buildVariantLabel,
  buildVariantSku,
  buildVariantSnapshot,
};
