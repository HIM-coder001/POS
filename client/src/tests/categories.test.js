import { describe, it, expect } from 'vitest';
import { INDUSTRY_KEYS } from '../config/industries';
import {
  CATEGORY_PRESETS,
  getCategoryPresets,
  getCategoryFilters,
} from '../config/categories';

const SUPERMARKET_ONLY = ['Groceries', 'Dairy', 'Bakery', 'FMCG', 'Grains'];

describe('business-type category presets', () => {
  it('defines a non-empty preset for every supported business type', () => {
    for (const key of INDUSTRY_KEYS) {
      expect(CATEGORY_PRESETS[key], key).toBeTruthy();
      expect(CATEGORY_PRESETS[key].length, key).toBeGreaterThanOrEqual(4);
    }
  });

  it('does not show supermarket categories for hardware or other non-supermarket businesses', () => {
    for (const key of INDUSTRY_KEYS) {
      if (key === 'supermarket') continue;
      const presets = getCategoryPresets(key);
      for (const groceryCategory of SUPERMARKET_ONLY) {
        expect(presets, `${key} should not include ${groceryCategory}`).not.toContain(groceryCategory);
      }
    }
  });

  it('returns trade-specific filters for hardware', () => {
    const filters = getCategoryFilters('hardware');
    expect(filters[0]).toBe('All');
    expect(filters).toEqual(expect.arrayContaining(['Cement & Concrete', 'Plumbing', 'Electrical', 'Paint & Finishes']));
    expect(filters).not.toContain('Dairy');
  });

  it('returns industry-specific filters for other business types', () => {
    expect(getCategoryFilters('pharmacy')).toEqual(expect.arrayContaining(['Prescription', 'Antibiotics']));
    expect(getCategoryFilters('restaurant')).toEqual(expect.arrayContaining(['Mains', 'Drinks']));
    expect(getCategoryFilters('fashion')).toEqual(expect.arrayContaining(['Men', 'Women', 'Footwear']));
    expect(getCategoryFilters('electronics')).toEqual(expect.arrayContaining(['Phones & Tablets', 'Home Appliances']));
    expect(getCategoryFilters('liquor')).toEqual(expect.arrayContaining(['Beer', 'Wine', 'Spirits']));
    expect(getCategoryFilters('salon')).toEqual(expect.arrayContaining(['Hair Services', 'Nails']));
    expect(getCategoryFilters('wholesale')).toEqual(expect.arrayContaining(['Bulk Food', 'Wholesale Lots']));
  });

  it('falls back to neutral general retail categories for unknown or unset business types', () => {
    expect(getCategoryFilters(null)).toEqual(getCategoryFilters('general_retail'));
    expect(getCategoryFilters(null)).not.toContain('Dairy');
    expect(getCategoryFilters('unknown-type')).toEqual(getCategoryFilters('general_retail'));
  });

  it('prefers saved categories when provided and removes duplicates', () => {
    const filters = getCategoryFilters('hardware', ['Plumbing', 'plumbing', 'Tools & Fasteners']);
    expect(filters).toEqual(['All', 'Plumbing', 'Tools & Fasteners']);
  });
});
