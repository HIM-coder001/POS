import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProtectedRoute from '../components/ProtectedRoute';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';
import { hasSubscriptionAccess, isTrialActive, getTrialDaysLeft } from '../lib/subscriptions';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('subscription trial helpers', () => {
  it('allows access during an active trial', () => {
    const settings = {
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() + 2 * DAY_MS).toISOString(),
    };
    expect(isTrialActive(settings)).toBe(true);
    expect(hasSubscriptionAccess(settings)).toBe(true);
    expect(getTrialDaysLeft(settings)).toBe(2);
  });

  it('denies access when the trial has expired', () => {
    const settings = {
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() - 1000).toISOString(),
    };
    expect(isTrialActive(settings)).toBe(false);
    expect(hasSubscriptionAccess(settings)).toBe(false);
    expect(getTrialDaysLeft(settings)).toBe(0);
  });

  it('keeps active paid subscriptions unlocked regardless of trial fields', () => {
    expect(hasSubscriptionAccess({ subscriptionStatus: 'active' })).toBe(true);
  });
});

describe('ProtectedRoute during trial', () => {
  afterEach(() => vi.restoreAllMocks());

  const setup = (settings) => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      isAuthenticated: true,
      user: { _id: 'u1', role: 'admin', setupComplete: true },
    });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings,
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });
  };

  const renderAt = (path) => render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="*"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <div data-testid="child">child-content</div>
            </ProtectedRoute>
          }
        />
        <Route path="/plans" element={<div data-testid="plans">plans-page</div>} />
      </Routes>
    </MemoryRouter>
  );

  it('renders protected pages during an active trial', () => {
    setup({
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() + 5 * DAY_MS).toISOString(),
    });
    const { queryByTestId } = renderAt('/dashboard');
    expect(queryByTestId('child')).toBeTruthy();
    expect(queryByTestId('plans')).toBeNull();
  });

  it('redirects to plans after the trial expires', () => {
    setup({
      subscriptionStatus: 'trialing',
      subscriptionTrialEndsAt: new Date(Date.now() - DAY_MS).toISOString(),
    });
    const { queryByTestId } = renderAt('/dashboard');
    expect(queryByTestId('child')).toBeNull();
    expect(queryByTestId('plans')).toBeTruthy();
  });

  it('allows the plans page while overdue', () => {
    setup({ subscriptionStatus: 'overdue', subscriptionTrialUsed: true });
    const { queryByTestId } = renderAt('/plans');
    expect(queryByTestId('plans')).toBeTruthy();
  });
});
