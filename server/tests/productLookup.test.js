jest.mock('../utils/logger', () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }));

const {
  lookupProductByBarcode,
  normalizeOpenFoodFactsProduct,
  clearLookupCache,
} = require('../services/productLookup');

const realFetch = global.fetch;
const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
});

afterAll(() => {
  global.fetch = realFetch;
});

beforeEach(() => {
  clearLookupCache();
  global.fetch = jest.fn();
});

describe('normalizeOpenFoodFactsProduct', () => {
  it('normalizes name, first brand, category, https image and unit', () => {
    const result = normalizeOpenFoodFactsProduct({
      product_name: '  Brookside Fresh Milk 500ml ',
      brands: 'Brookside, Brookside Dairy',
      categories: 'Dairies, Milks',
      categories_tags: ['en:dairies', 'en:milks'],
      image_front_url: 'https://images.openfoodfacts.org/images/products/front.jpg',
      quantity: '500 ml',
    });

    expect(result).toEqual({
      name: 'Brookside Fresh Milk 500ml',
      brand: 'Brookside',
      category: 'Dairy',
      image: 'https://images.openfoodfacts.org/images/products/front.jpg',
      unit: 'ml',
    });
  });

  it('returns null when nothing useful can be extracted or the image is not https', () => {
    expect(normalizeOpenFoodFactsProduct({})).toBeNull();
    expect(normalizeOpenFoodFactsProduct({ image_front_url: 'http://example.com/a.jpg' })).toBeNull();
  });

  it.each([
    ['Chocolate bars, Sweet snacks', 'Snacks'],
    ['Laundry detergents, Household cleaning products', 'Household'],
    ['Shampoos, Personal care', 'Personal Care'],
    ['Breads, Bakery products', 'Bakery'],
    ['Rice, Cereal grains', 'Grains'],
    ['Soft drinks, Beverages', 'Beverages'],
    ['Cooking oils, Groceries', 'Groceries'],
    ['Miscellaneous items', ''],
  ])('maps OFF categories %s to %s', (categories, expected) => {
    const result = normalizeOpenFoodFactsProduct({ product_name: 'Test', categories });
    expect(result.category).toBe(expected);
  });

  it.each([
    [{ quantity: '1 kg' }, 'kg'],
    [{ quantity: '500g' }, 'g'],
    [{ quantity: '0.5 kg' }, 'g'],
    [{ quantity: '1.5 l' }, 'litre'],
    [{ quantity: '500 ml' }, 'ml'],
    [{ quantity: '2 l' }, 'litre'],
    [{ quantity: '1 x 500 ml' }, 'ml'],
    [{ quantity: '6 x 330 ml' }, 'pack'],
    [{ quantity: '1 box' }, 'box'],
    [{ quantity: '1 dozen' }, 'dozen'],
    [{ product_quantity: 1000, product_quantity_unit: 'g' }, 'kg'],
    [{ product_quantity: 1500, product_quantity_unit: 'ml' }, 'litre'],
    [{}, ''],
  ])('maps package data %j to unit %s', (extra, expected) => {
    const result = normalizeOpenFoodFactsProduct({ product_name: 'Test', ...extra });
    expect(result.unit).toBe(expected);
  });
});

describe('lookupProductByBarcode', () => {
  it('queries Open Food Facts and caches a normalized product', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({
      status: 1,
      product: {
        product_name: 'Brookside Fresh Milk 500ml',
        brands: 'Brookside',
        categories_tags: ['en:dairies'],
        image_front_url: 'https://images.openfoodfacts.org/front.jpg',
        quantity: '500 ml',
      },
    }));

    const first = await lookupProductByBarcode('5000112637922');
    const second = await lookupProductByBarcode('5000112637922');

    expect(first).toEqual({
      name: 'Brookside Fresh Milk 500ml',
      brand: 'Brookside',
      category: 'Dairy',
      image: 'https://images.openfoodfacts.org/front.jpg',
      unit: 'ml',
    });
    expect(second).toEqual(first);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toContain('https://world.openfoodfacts.org/api/v2/product/5000112637922.json');
    expect(url).toContain('fields=');
    expect(options.headers['User-Agent']).toMatch(/^DukaPOS\//);
  });

  it('caches products that are not found', async () => {
    global.fetch.mockResolvedValue(jsonResponse({ status: 0, status_verbose: 'product not found' }));

    expect(await lookupProductByBarcode('5000112637923')).toBeNull();
    expect(await lookupProductByBarcode('5000112637923')).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('throws on upstream failures without caching them', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({}, { ok: false, status: 503 }));
    await expect(lookupProductByBarcode('5000112637924')).rejects.toThrow('503');

    global.fetch.mockResolvedValueOnce(jsonResponse({
      status: 1,
      product: { product_name: 'Recovered', brands: 'Brand' },
    }));
    expect(await lookupProductByBarcode('5000112637924')).toMatchObject({ name: 'Recovered' });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
