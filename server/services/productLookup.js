const logger = require('../utils/logger');

const API_BASE = 'https://world.openfoodfacts.org/api/v2/product';
const REQUEST_TIMEOUT_MS = 7000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const FIELDS = [
  'product_name', 'product_name_en', 'generic_name', 'generic_name_en',
  'brands', 'categories', 'categories_tags',
  'image_front_url', 'image_url',
  'quantity', 'product_quantity', 'product_quantity_unit',
].join(',');

const cache = new Map();

const cleanText = (value, max) => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max).trim() : text;
};

const normalizeTokens = (value) => cleanText(value, 2000)
  .toLowerCase()
  .replace(/\ben:/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const CATEGORY_RULES = [
  {
    category: 'Personal Care',
    terms: ['personal care', 'cosmetics', 'cosmetic', 'hygiene', 'shampoo', 'shampoos', 'soap', 'soaps', 'toothpaste', 'toothpastes', 'deodorant', 'deodorants', 'skin care', 'hair care', 'oral care', 'shaving', 'lotion', 'lotions', 'body care'],
  },
  {
    category: 'Household',
    terms: ['household', 'households', 'cleaning', 'cleaner', 'cleaners', 'detergent', 'detergents', 'laundry', 'dishwash', 'dishwashing', 'air freshener', 'air fresheners', 'paper products'],
  },
  {
    category: 'Dairy',
    terms: ['dairy', 'dairies', 'dairy products', 'milk', 'milks', 'cheese', 'cheeses', 'yogurt', 'yogurts', 'yoghurt', 'yoghurts', 'butter', 'butters', 'cream', 'creams', 'kefir'],
  },
  {
    category: 'Bakery',
    terms: ['bakery', 'bread', 'breads', 'baguette', 'baguettes', 'croissant', 'croissants', 'pastry', 'pastries', 'cake', 'cakes', 'rusk', 'rusks'],
  },
  {
    category: 'Grains',
    terms: ['cereal', 'cereals', 'grain', 'grains', 'grain products', 'rice', 'rices', 'flour', 'flours', 'pasta', 'pastas', 'pasta products', 'noodle', 'noodles', 'maize', 'cornmeal', 'corn meal', 'couscous', 'oat', 'oats'],
  },
  {
    category: 'Snacks',
    terms: ['snack', 'snacks', 'sweet snacks', 'salty snacks', 'crisps', 'chips', 'chocolate', 'chocolates', 'candy', 'candies', 'sweets', 'confectionery', 'biscuit', 'biscuits', 'cookies', 'nuts', 'popcorn'],
  },
  {
    category: 'Beverages',
    terms: ['beverage', 'beverages', 'drink', 'drinks', 'water', 'waters', 'juice', 'juices', 'soda', 'sodas', 'soft drink', 'soft drinks', 'tea', 'teas', 'coffee', 'coffees', 'squash', 'syrup', 'syrups', 'lemonade', 'plant based milk alternatives'],
  },
  {
    category: 'Groceries',
    terms: ['grocery', 'groceries', 'food', 'foods', 'condiment', 'condiments', 'sauce', 'sauces', 'oil', 'oils', 'spice', 'spices', 'canned', 'meat', 'meats', 'fish', 'seafood', 'vegetable', 'vegetables', 'fruit', 'fruits', 'egg', 'eggs', 'soup', 'soups', 'jam', 'jams', 'honey', 'sugar', 'salt'],
  },
];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const mapCategory = (product) => {
  const tags = Array.isArray(product?.categories_tags) ? product.categories_tags.join(' ') : '';
  const haystack = normalizeTokens(`${product?.categories || ''} ${tags}`);
  if (!haystack) return '';

  let best = null;
  for (const rule of CATEGORY_RULES) {
    let score = 0;
    for (const term of rule.terms) {
      const re = new RegExp(`(?:^| )${escapeRegex(term)}(?= |$)`, 'g');
      const matches = haystack.match(re);
      if (matches) score += matches.length;
    }
    if (score > 0 && (!best || score > best.score)) best = { category: rule.category, score };
  }
  return best?.category || '';
};

const UNIT_ALIASES = {
  kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gr: 'g', gram: 'g', grams: 'g',
  l: 'litre', ltr: 'litre', litre: 'litre', litres: 'litre', liter: 'litre', liters: 'litre',
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml',
  cl: 'cl', centilitre: 'cl', centilitres: 'cl', centiliter: 'cl', centiliters: 'cl',
  pack: 'pack', packs: 'pack',
  box: 'box', boxes: 'box',
  dozen: 'dozen', dozens: 'dozen',
};

const normalizeUnit = (value, rawUnit) => {
  const valueNumber = Number(value);
  if (!Number.isFinite(valueNumber) || valueNumber <= 0) return '';
  const unit = UNIT_ALIASES[rawUnit];
  if (!unit) return '';
  if (unit === 'kg') return valueNumber < 1 ? 'g' : 'kg';
  if (unit === 'g') return valueNumber >= 1000 ? 'kg' : 'g';
  if (unit === 'litre') return valueNumber < 1 ? 'ml' : 'litre';
  if (unit === 'ml') return valueNumber >= 1000 ? 'litre' : 'ml';
  if (unit === 'cl') {
    const ml = valueNumber * 10;
    return ml >= 1000 ? 'litre' : 'ml';
  }
  return unit;
};

const mapUnit = (product) => {
  const quantity = cleanText(product?.quantity, 100).toLowerCase();
  if (quantity) {
    const multipack = quantity.match(/(?:^|[^0-9])(\d+)\s*[x×]\s*(?=\d)/);
    if (multipack && Number(multipack[1]) > 1) return 'pack';

    const match = quantity.match(/(\d+(?:[.,]\d+)?)\s*(kilograms?|kg|grams?|gr|g|litres?|liters?|ltr|l|millilitres?|milliliters?|ml|centilitres?|centiliters?|cl|packs?|box(?:es)?|dozens?)\b/);
    if (match) {
      const mapped = normalizeUnit(match[1].replace(',', '.'), match[2]);
      if (mapped) return mapped;
    }
  }

  const productQuantity = Number(product?.product_quantity);
  const productQuantityUnit = cleanText(product?.product_quantity_unit, 20).toLowerCase();
  if (Number.isFinite(productQuantity) && productQuantity > 0 && productQuantityUnit) {
    const mapped = normalizeUnit(productQuantity, productQuantityUnit);
    if (mapped) return mapped;
  }
  return '';
};

const safeImageUrl = (value) => {
  const raw = cleanText(value, 2000);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
};

function normalizeOpenFoodFactsProduct(product) {
  if (!product || typeof product !== 'object') return null;

  const name = cleanText(
    product.product_name || product.product_name_en || product.generic_name || product.generic_name_en,
    200,
  );
  const brandsRaw = Array.isArray(product.brands)
    ? product.brands.join(',')
    : (typeof product.brands === 'string' ? product.brands : '');
  const brand = cleanText(brandsRaw.split(/[,;]/).map((part) => part.trim()).find(Boolean) || '', 100);
  const category = mapCategory(product);
  const image = safeImageUrl(product.image_front_url || product.image_url);
  const unit = mapUnit(product);

  if (!name && !brand && !category && !image) return null;
  return { name, brand, category, image, unit };
}

const readCache = (code) => {
  const entry = cache.get(code);
  if (!entry) return { hit: false, value: null };
  if (entry.expiresAt <= Date.now()) {
    cache.delete(code);
    return { hit: false, value: null };
  }
  return { hit: true, value: entry.value };
};

const writeCache = (code, value, ttlMs) => {
  if (cache.has(code)) cache.delete(code);
  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(code, { value, expiresAt: Date.now() + ttlMs });
};

async function fetchFromOpenFoodFacts(code) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE}/${encodeURIComponent(code)}.json?fields=${FIELDS}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': process.env.OPEN_FOOD_FACTS_USER_AGENT || 'DukaPOS/1.0 (product lookup)',
      },
      signal: controller.signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Open Food Facts responded with ${response.status}`);
    const data = await response.json();
    if (Number(data?.status) !== 1 || !data?.product) return null;
    return normalizeOpenFoodFactsProduct(data.product);
  } finally {
    clearTimeout(timer);
  }
}

async function lookupProductByBarcode(code) {
  const cached = readCache(code);
  if (cached.hit) return cached.value;

  try {
    const product = await fetchFromOpenFoodFacts(code);
    writeCache(code, product, product ? CACHE_TTL_MS : MISS_TTL_MS);
    return product;
  } catch (error) {
    logger.warn('Open Food Facts lookup failed', { code, error: error?.message || 'Unknown error' });
    throw error;
  }
}

function clearLookupCache() {
  cache.clear();
}

module.exports = {
  lookupProductByBarcode,
  normalizeOpenFoodFactsProduct,
  mapCategory,
  mapUnit,
  clearLookupCache,
};
