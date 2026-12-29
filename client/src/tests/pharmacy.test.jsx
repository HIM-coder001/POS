import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  BATCH_FILTERS,
  BATCH_STATUS_META,
  EXPIRY_WINDOW_DAYS,
  MEDICINE_FILTERS,
  expiryLabel,
  formatKes,
  formatPharmacyDate,
  todayDateInput,
} from '../config/pharmacy';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('pharmacy config', () => {
  it('exposes batch status metadata, alert window and filters', () => {
    expect(EXPIRY_WINDOW_DAYS).toBe(30);
    expect(Object.keys(BATCH_STATUS_META)).toEqual(
      expect.arrayContaining(['ok', 'expiring_soon', 'expired', 'depleted'])
    );
    expect(MEDICINE_FILTERS.map((filter) => filter.value)).toEqual(
      expect.arrayContaining(['all', 'low_stock', 'out_of_stock', 'expiring', 'expired', 'rx'])
    );
    expect(BATCH_FILTERS.map((filter) => filter.value)).toEqual(
      expect.arrayContaining(['all', 'active', 'expiring_soon', 'expired', 'ok', 'depleted'])
    );
  });

  it('formats KES, expiry labels and pharmacy dates', () => {
    expect(formatKes(1250)).toBe('KES 1,250.00');
    expect(formatKes(0)).toBe('KES 0.00');

    expect(expiryLabel(-3)).toBe('3d overdue');
    expect(expiryLabel(0)).toBe('Expires today');
    expect(expiryLabel(12)).toBe('12d left');
    expect(expiryLabel(undefined)).toBe('—');

    expect(formatPharmacyDate(null)).toBe('—');
    expect(formatPharmacyDate('2027-01-08T00:00:00.000Z')).toMatch(/2027/);
    expect(formatPharmacyDate('not-a-date')).toBe('—');
    expect(todayDateInput(new Date('2026-12-29T23:59:00.000Z'))).toBe('2026-12-29');
  });

  it('keeps pharmacy permissions on pharmacist and enables the pharmacy profile module', () => {
    expect(ROLE_DEFAULTS.pharmacist).toEqual(expect.arrayContaining(['pharmacy_dispense', 'pos']));
    expect(ROLE_DEFAULTS.cashier).not.toContain('pharmacy_dispense');
    expect(normalizeEnabledModules('pharmacy', undefined)).toContain('pharmacy');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('pharmacy');
    expect(normalizeEnabledModules('general_retail', ['pos', 'pharmacy'])).toContain('pharmacy');
  });
});

describe('pharmacy route guard', () => {
  afterEach(() => vi.restoreAllMocks());

  const mockSession = (overrides = {}) => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      isAuthenticated: true,
      user: {
        _id: 'p1',
        name: 'Pharmacist',
        role: 'pharmacist',
        setupComplete: true,
        ...overrides.user,
      },
    });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings: {
        subscriptionStatus: 'active',
        businessType: 'pharmacy',
        enabledModules: ['pos', 'pharmacy'],
        ...overrides.settings,
      },
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });
  };

  const renderRoutes = (initialPath) => render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route
          path="/dashboard"
          element={(
            <ProtectedRoute permission="dashboard">
              <div data-testid="dashboard">dashboard</div>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/pharmacy"
          element={(
            <ProtectedRoute permission="pharmacy_dispense" module="pharmacy">
              <div data-testid="pharmacy">pharmacy</div>
            </ProtectedRoute>
          )}
        />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
      </Routes>
    </MemoryRouter>
  );

  it('sends a pharmacist away from a dashboard route to the pharmacy console', () => {
    mockSession();

    const { getByTestId, queryByTestId } = renderRoutes('/dashboard');

    expect(getByTestId('pharmacy')).toBeTruthy();
    expect(queryByTestId('dashboard')).toBeNull();
  });

  it('blocks the pharmacy console when the pharmacy module is disabled', () => {
    mockSession({
      settings: {
        businessType: 'general_retail',
        enabledModules: ['pos'],
      },
    });

    const { getByTestId, queryByTestId } = renderRoutes('/pharmacy');

    expect(queryByTestId('pharmacy')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('blocks cashiers from the pharmacy console', () => {
    mockSession({ user: { role: 'cashier', name: 'Cashier' } });

    const { getByTestId, queryByTestId } = renderRoutes('/pharmacy');

    expect(queryByTestId('pharmacy')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('renders the pharmacy console for an authorised pharmacist', () => {
    mockSession();

    const { getByTestId, queryByTestId } = renderRoutes('/pharmacy');

    expect(getByTestId('pharmacy')).toBeTruthy();
    expect(queryByTestId('dashboard')).toBeNull();
  });
});
