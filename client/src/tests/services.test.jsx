import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  ACTIVE_APPOINTMENT_STATUSES,
  APPOINTMENT_STATUS_META,
  DAYS_OF_WEEK,
  SERVICE_CATEGORIES,
  SETTLEABLE_APPOINTMENT_STATUSES,
  dayLabel,
  formatAppointmentSlot,
  formatDuration,
  formatEatDateInput,
  formatEatTimeInput,
  formatKes,
  toEatIso,
} from '../config/services';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('services config', () => {
  it('defines catalog categories, weekdays and appointment status metadata', () => {
    expect(SERVICE_CATEGORIES).toEqual(expect.arrayContaining(['Hair', 'Beards', 'Nails']));
    expect(DAYS_OF_WEEK.map((day) => day.value)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(dayLabel(1)).toBe('Monday');
    expect(dayLabel(0)).toBe('Sunday');
    expect(dayLabel(9)).toBe('Day');
    expect(Object.keys(APPOINTMENT_STATUS_META)).toEqual(
      expect.arrayContaining(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'])
    );
    expect(ACTIVE_APPOINTMENT_STATUSES).toEqual(['scheduled', 'confirmed', 'in_progress']);
    expect(SETTLEABLE_APPOINTMENT_STATUSES).toEqual(['scheduled', 'confirmed', 'in_progress']);
  });

  it('formats KES amounts and durations', () => {
    expect(formatKes(1500)).toBe('KES 1,500.00');
    expect(formatKes(0)).toBe('KES 0.00');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(90)).toBe('1h 30m');
  });

  it('converts between EAT inputs and UTC instants', () => {
    expect(toEatIso('2026-12-31', '09:00')).toBe('2026-12-31T06:00:00.000Z');
    expect(toEatIso('2026-12-31', '9:00')).toBe('');
    expect(toEatIso('bad', '09:00')).toBe('');

    // 21:30 UTC is 00:30 the next day in EAT (UTC+3)
    expect(formatEatDateInput('2026-12-30T21:30:00.000Z')).toBe('2026-12-31');
    expect(formatEatTimeInput('2026-12-30T21:30:00.000Z')).toBe('00:30');
    expect(formatEatDateInput('')).toBe('');
    expect(formatEatTimeInput(null)).toBe('');
  });

  it('formats appointment slots in EAT', () => {
    expect(formatAppointmentSlot('2026-12-31T06:00:00.000Z', '2026-12-31T06:45:00.000Z'))
      .toBe('Thu 31 Dec · 09:00–09:45');
    expect(formatAppointmentSlot('2026-12-31T06:00:00.000Z', null))
      .toBe('Thu 31 Dec · 09:00');
    expect(formatAppointmentSlot(null, null)).toBe('—');
  });

  it('grants services_manage to stylists only among service roles', () => {
    expect(ROLE_DEFAULTS.stylist).toEqual(expect.arrayContaining(['services_manage']));
    expect(ROLE_DEFAULTS.cashier).not.toContain('services_manage');
    expect(ROLE_DEFAULTS.admin).toEqual(expect.arrayContaining(['services_manage']));
    expect(normalizeEnabledModules('salon', undefined)).toContain('services');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('services');
    expect(normalizeEnabledModules('general_retail', ['pos', 'services'])).toContain('services');
  });
});

describe('services route guard', () => {
  afterEach(() => vi.restoreAllMocks());

  const mockSession = ({ user, businessType, enabledModules }) => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({ isAuthenticated: true, user });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings: { subscriptionStatus: 'active', businessType, enabledModules },
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });
  };

  it('allows a stylist into appointments when the services module is enabled', () => {
    mockSession({
      user: { _id: 'u1', name: 'Jane', role: 'stylist', setupComplete: true },
      businessType: 'salon',
      enabledModules: ['pos', 'services'],
    });

    const { getByTestId, queryByTestId } = render(
      <MemoryRouter initialEntries={['/services/catalog']}>
        <Routes>
          <Route
            path="/services/catalog"
            element={(
              <ProtectedRoute permission="services_manage" module="services">
                <div data-testid="catalog">catalog</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/services/appointments" element={<div data-testid="appointments">appointments</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(getByTestId('catalog')).toBeTruthy();
    expect(queryByTestId('appointments')).toBeNull();
  });

  it('sends a stylist to appointments when they land on a page they cannot open', () => {
    mockSession({
      user: { _id: 'u1', name: 'Jane', role: 'stylist', setupComplete: true },
      businessType: 'salon',
      enabledModules: ['pos', 'services'],
    });

    const { getByTestId, queryByTestId } = render(
      <MemoryRouter initialEntries={['/reports']}>
        <Routes>
          <Route
            path="/reports"
            element={(
              <ProtectedRoute permission="reports" module="reports">
                <div data-testid="reports">reports</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/services/appointments" element={<div data-testid="appointments">appointments</div>} />
          <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(getByTestId('appointments')).toBeTruthy();
    expect(queryByTestId('reports')).toBeNull();
  });

  it('blocks the services pages when the services module is disabled', () => {
    mockSession({
      user: { _id: 'u1', name: 'Jane', role: 'stylist', setupComplete: true },
      businessType: 'general_retail',
      enabledModules: ['pos'],
    });

    const { getByTestId, queryByTestId } = render(
      <MemoryRouter initialEntries={['/services/appointments']}>
        <Routes>
          <Route
            path="/services/appointments"
            element={(
              <ProtectedRoute permission="services_manage" module="services">
                <div data-testid="appointments">appointments</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(queryByTestId('appointments')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('blocks a cashier without services_manage from the catalog', () => {
    mockSession({
      user: { _id: 'u2', name: 'Cash', role: 'cashier', setupComplete: true },
      businessType: 'salon',
      enabledModules: ['pos', 'services'],
    });

    const { getByTestId, queryByTestId } = render(
      <MemoryRouter initialEntries={['/services/catalog']}>
        <Routes>
          <Route
            path="/services/catalog"
            element={(
              <ProtectedRoute permission="services_manage" module="services">
                <div data-testid="catalog">catalog</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(queryByTestId('catalog')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });
});
