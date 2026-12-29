import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  ACTIVE_ORDER_STATUSES,
  KITCHEN_COLUMNS,
  MENU_CATEGORIES,
  ORDER_STATUS_META,
  TABLE_STATUS_META,
  elapsedLabel,
  formatKes,
} from '../config/restaurant';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('restaurant config', () => {
  it('defines metadata for every order, table, and kitchen status', () => {
    expect(MENU_CATEGORIES).toEqual(expect.arrayContaining(['Mains', 'Drinks']));
    expect(Object.keys(ORDER_STATUS_META)).toEqual(
      expect.arrayContaining(['open', 'pending', 'preparing', 'ready', 'served', 'completed', 'cancelled'])
    );
    expect(Object.keys(TABLE_STATUS_META)).toEqual(
      expect.arrayContaining(['available', 'occupied', 'reserved'])
    );
    expect(KITCHEN_COLUMNS.map((column) => column.key)).toEqual(['pending', 'preparing', 'ready']);
    expect(KITCHEN_COLUMNS[0].nextStatus).toBe('preparing');
    expect(KITCHEN_COLUMNS[1].nextStatus).toBe('ready');
    expect(KITCHEN_COLUMNS[2].nextStatus).toBeNull();
    expect(ACTIVE_ORDER_STATUSES).toEqual(['open', 'pending', 'preparing', 'ready', 'served']);
  });

  it('formats KES amounts and elapsed kitchen times', () => {
    expect(formatKes(1250)).toMatch(/^KES 1,250\.00$/);
    expect(formatKes(0)).toBe('KES 0.00');

    const now = new Date('2026-12-29T12:00:00Z').getTime();
    expect(elapsedLabel(null, now)).toBe('just now');
    expect(elapsedLabel('2026-12-29T11:59:30Z', now)).toBe('just now');
    expect(elapsedLabel('2026-12-29T11:45:00Z', now)).toBe('15m ago');
    expect(elapsedLabel('2026-12-29T10:30:00Z', now)).toBe('1h 30m ago');
    expect(elapsedLabel('2026-12-29T12:05:00Z', now)).toBe('just now');
  });

  it('keeps restaurant permissions on restaurant roles only', () => {
    expect(ROLE_DEFAULTS.waiter).toEqual(expect.arrayContaining(['restaurant_orders', 'restaurant_tables']));
    expect(ROLE_DEFAULTS.kitchen).toEqual(expect.arrayContaining(['restaurant_kitchen']));
    expect(ROLE_DEFAULTS.cashier).not.toEqual(expect.arrayContaining(['restaurant_orders']));
    expect(ROLE_DEFAULTS.cashier).not.toContain('restaurant_kitchen');
    expect(ROLE_DEFAULTS.cashier).not.toContain('restaurant_tables');
  });

  it('enables the restaurant module only for restaurant profiles or explicit selection', () => {
    expect(normalizeEnabledModules('restaurant', undefined)).toContain('restaurant');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('restaurant');
    expect(normalizeEnabledModules('general_retail', ['pos', 'restaurant'])).toContain('restaurant');
  });
});

describe('restaurant route guard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends a kitchen user away from a waiter route to the kitchen display', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      isAuthenticated: true,
      user: { _id: 'k1', name: 'Cook', role: 'kitchen', setupComplete: true },
    });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings: {
        subscriptionStatus: 'active',
        businessType: 'restaurant',
        enabledModules: ['pos', 'restaurant'],
      },
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });

    const { getByTestId, queryByTestId } = render(
      <MemoryRouter initialEntries={['/restaurant/orders']}>
        <Routes>
          <Route
            path="/restaurant/orders"
            element={(
              <ProtectedRoute permission="restaurant_orders" module="restaurant">
                <div data-testid="orders">orders</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/restaurant/kitchen" element={<div data-testid="kitchen">kitchen</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(getByTestId('kitchen')).toBeTruthy();
    expect(queryByTestId('orders')).toBeNull();
  });

  it('blocks the kitchen display when the restaurant module is disabled', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      isAuthenticated: true,
      user: { _id: 'k1', name: 'Cook', role: 'kitchen', setupComplete: true },
    });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings: {
        subscriptionStatus: 'active',
        businessType: 'general_retail',
        enabledModules: ['pos'],
      },
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });

    const { queryByTestId, getByTestId } = render(
      <MemoryRouter initialEntries={['/restaurant/kitchen']}>
        <Routes>
          <Route
            path="/restaurant/kitchen"
            element={(
              <ProtectedRoute permission="restaurant_kitchen" module="restaurant">
                <div data-testid="kitchen">kitchen</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/profile" element={<div data-testid="profile">profile</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(queryByTestId('kitchen')).toBeNull();
    expect(getByTestId('profile')).toBeTruthy();
  });
});
