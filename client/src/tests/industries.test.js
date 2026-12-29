import { describe, it, expect } from 'vitest';
import {
  CORE_MODULE_KEYS,
  INDUSTRY_KEYS,
  INDUSTRIES,
  MODULE_KEYS,
  PERMISSION_KEYS,
  ROLE_DEFAULTS,
  ROLE_KEYS,
  defaultModulesFor,
  getIndustryProfile,
  hasPermission,
  isModuleEnabled,
  normalizeEnabledModules,
  normalizeIndustryKey,
  resolveUserPermissions,
} from '../config/industries';

describe('industries config', () => {
  it('defines ten industry profiles with unique keys', () => {
    expect(INDUSTRY_KEYS).toHaveLength(10);
    expect(new Set(INDUSTRY_KEYS).size).toBe(10);
    INDUSTRIES.forEach((profile) => {
      expect(profile.label).toBeTruthy();
      expect(profile.shortLabel).toBeTruthy();
      expect(profile.checkoutMode).toBeTruthy();
    });
  });

  it('maps legacy industry keys to general retail', () => {
    expect(normalizeIndustryKey('bookshop')).toBe('general_retail');
    expect(normalizeIndustryKey(' OTHER ')).toBe('general_retail');
    expect(normalizeIndustryKey('restaurant')).toBe('restaurant');
    expect(normalizeIndustryKey('unknown')).toBeNull();
    expect(normalizeIndustryKey(null)).toBeNull();
  });

  it('resolves profiles and default modules', () => {
    expect(getIndustryProfile('pharmacy').industryModules).toContain('pharmacy');
    const defaults = defaultModulesFor('restaurant');
    expect(defaults).toEqual(expect.arrayContaining([...CORE_MODULE_KEYS, 'restaurant']));
    expect(defaultModulesFor('general_retail')).toEqual(CORE_MODULE_KEYS);
    expect(defaultModulesFor('bogus')).toEqual(CORE_MODULE_KEYS);
  });

  it('keeps core modules always enabled and filters invalid modules', () => {
    const modules = normalizeEnabledModules('supermarket', ['pos', 'restaurant', 'bogus']);
    expect(modules).toEqual(expect.arrayContaining([...CORE_MODULE_KEYS, 'restaurant']));
    expect(modules).not.toContain('bogus');
    expect(modules.every((key) => MODULE_KEYS.includes(key))).toBe(true);
  });

  it('uses industry defaults when enabled modules are empty or missing', () => {
    expect(normalizeEnabledModules('pharmacy', [])).toEqual(
      expect.arrayContaining([...CORE_MODULE_KEYS, 'pharmacy'])
    );
    expect(normalizeEnabledModules('pharmacy', undefined)).toEqual(
      expect.arrayContaining([...CORE_MODULE_KEYS, 'pharmacy'])
    );
  });

  it('respects an explicit core-only selection', () => {
    const selected = normalizeEnabledModules('restaurant', [...CORE_MODULE_KEYS]);
    expect(selected).toEqual(CORE_MODULE_KEYS);
    expect(isModuleEnabled('restaurant', [...CORE_MODULE_KEYS], 'restaurant')).toBe(false);
  });

  it('defines default permissions for every role', () => {
    ROLE_KEYS.forEach((role) => {
      expect(Array.isArray(ROLE_DEFAULTS[role])).toBe(true);
    });
    expect(ROLE_DEFAULTS.admin).toEqual(PERMISSION_KEYS);
    expect(ROLE_DEFAULTS.manager).not.toContain('plans');
    expect(ROLE_DEFAULTS.cashier).toEqual(['pos', 'sales_view', 'customers', 'payments_view']);
  });

  it('resolves permissions with admin, overrides, user permissions and defaults', () => {
    expect(resolveUserPermissions({ role: 'admin' }, { rolePermissions: { admin: [] } })).toEqual(PERMISSION_KEYS);
    expect(resolveUserPermissions({ role: 'cashier' }, { rolePermissions: { admin: [] } })).toEqual(ROLE_DEFAULTS.cashier);
    expect(resolveUserPermissions({ role: 'cashier' }, { rolePermissions: { cashier: ['pos', 'bogus'] } })).toEqual(['pos']);
    expect(resolveUserPermissions({ role: 'cashier', permissions: ['customers'] }, {})).toEqual(['customers']);
    expect(resolveUserPermissions({ role: 'kitchen' }, {})).toEqual(ROLE_DEFAULTS.kitchen);
    expect(resolveUserPermissions(null, {})).toEqual([]);
  });

  it('checks permissions via hasPermission', () => {
    expect(hasPermission({ role: 'admin' }, 'plans', {})).toBe(true);
    expect(hasPermission({ role: 'cashier' }, 'users', {})).toBe(false);
    expect(hasPermission({ role: 'cashier' }, null, {})).toBe(true);
  });
});
