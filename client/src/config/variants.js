export const VARIANT_STATUS_META = {
  active: { label: 'Active', tone: 'success' },
  inactive: { label: 'Inactive', tone: 'neutral' },
};

export const VARIANT_FILTERS = [
  { value: 'all', label: 'All variants' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export function normalizeVariantText(value) {
  return String(value ?? '').trim();
}

export function buildVariantLabel({ size, color, style } = {}) {
  return [size, color, style].map(normalizeVariantText).filter(Boolean).join(' / ');
}

export function variantStatusMeta(variant) {
  return variant?.isActive === false ? VARIANT_STATUS_META.inactive : VARIANT_STATUS_META.active;
}

export function variantDisplayName(productName, label) {
  const name = normalizeVariantText(productName) || 'Product';
  const suffix = normalizeVariantText(label);
  return suffix ? `${name} (${suffix})` : name;
}

export function buildVariantCartItem(product, variant) {
  const variantId = variant?._id;
  const label = normalizeVariantText(variant?.label) || buildVariantLabel(variant);
  return {
    ...product,
    _id: `${product._id}::${variantId}`,
    productId: product._id,
    variantId,
    variantLabel: label,
    variantSku: variant?.sku || '',
    name: product.name,
    price: Number(variant?.price ?? product.price ?? 0),
    costPrice: Number(variant?.costPrice ?? product.costPrice ?? 0),
    stock: Number(variant?.stock ?? 0),
    hasVariants: true,
  };
}

export function filterVariants(variants, search) {
  const needle = String(search ?? '').trim().toLowerCase();
  if (!needle) return variants || [];
  return (variants || []).filter((variant) => (
    [variant.label, variant.size, variant.color, variant.style, variant.sku, variant.barcode, variant.productName]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle))
  ));
}
