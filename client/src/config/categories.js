import { normalizeIndustryKey } from './industries';

export const CATEGORY_PRESETS = {
  supermarket: [
    'Groceries',
    'Dairy',
    'Beverages',
    'Bakery',
    'Grains',
    'FMCG',
    'Snacks',
    'Household',
    'Personal Care',
  ],
  restaurant: [
    'Breakfast',
    'Starters',
    'Mains',
    'Grills',
    'Sides',
    'Desserts',
    'Drinks',
  ],
  pharmacy: [
    'Prescription',
    'Pain Relief',
    'Antibiotics',
    'Vitamins & Supplements',
    'First Aid',
    'Baby Care',
    'Personal Care',
    'Chronic Care',
  ],
  fashion: [
    'Men',
    'Women',
    'Kids',
    'Footwear',
    'Accessories',
    'Sportswear',
    'Fabrics',
  ],
  electronics: [
    'Phones & Tablets',
    'Laptops & Computers',
    'TVs & Audio',
    'Home Appliances',
    'Cables & Chargers',
    'Accessories',
    'Gaming',
  ],
  hardware: [
    'Cement & Concrete',
    'Bricks & Blocks',
    'Timber & Boards',
    'Plumbing',
    'Electrical',
    'Paint & Finishes',
    'Tools & Fasteners',
    'Roofing',
    'Tiles & Flooring',
    'Doors & Windows',
  ],
  general_retail: [
    'Household',
    'Personal Care',
    'Stationery',
    'Cleaning Supplies',
    'Food & Drinks',
    'Baby & Kids',
    'Electronics',
    'Other',
  ],
  wholesale: [
    'Bulk Food',
    'Bulk Beverages',
    'Household Supplies',
    'Personal Care',
    'Hardware',
    'Stationery',
    'Wholesale Lots',
  ],
  salon: [
    'Hair Services',
    'Beard & Grooming',
    'Nails',
    'Skincare & Facials',
    'Massage & Spa',
    'Hair Products',
  ],
  liquor: [
    'Beer',
    'Wine',
    'Spirits',
    'Whisky',
    'Vodka',
    'Gin',
    'Rum',
    'Mixers & Soft Drinks',
  ],
};

export const FALLBACK_CATEGORIES = CATEGORY_PRESETS.general_retail;

export function getCategoryPresets(businessType) {
  const key = normalizeIndustryKey(businessType);
  return CATEGORY_PRESETS[key] || FALLBACK_CATEGORIES;
}

export function getCategoryFilters(businessType, names = []) {
  const source = Array.isArray(names) && names.length ? names : getCategoryPresets(businessType);
  const seen = new Set();
  const unique = [];
  for (const name of source) {
    const clean = String(name || '').trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    unique.push(clean);
  }
  return ['All', ...unique];
}
