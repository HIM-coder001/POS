import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';
import api from '../services/api';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../context/ThemeContext', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTheme: () => ({
      theme: 'light',
      setTheme: vi.fn(),
      toggleTheme: vi.fn(),
    }),
  };
});

import Plans from '../pages/Plans';

const DAY_MS = 24 * 60 * 60 * 1000;

function mockAuth(role = 'admin') {
  vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
    isAuthenticated: true,
    user: { _id: 'u1', name: 'Test User', role },
  });
}

function mockSettings(overrides = {}) {
  const refreshSettings = vi.fn().mockResolvedValue();
  vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
    settings: {
      subscriptionStatus: 'none',
      subscriptionPlan: null,
      subscriptionBillingCycle: null,
      subscriptionTrialUsed: false,
      ...overrides,
    },
    enabledMethods: [],
    loaded: true,
    refreshSettings,
    setSettings: vi.fn(),
  });
  return refreshSettings;
}

describe('Plans 7-day free trial', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('shows the trial offer and starts a trial with the selected plan', async () => {
    mockAuth('admin');
    const refreshSettings = mockSettings();

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    expect(screen.getByText(/Try Duka free for 7 days/i)).toBeTruthy();
    expect(screen.getByText(/Try Starter free for 7 days/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Start 7-day free trial/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/settings/subscription/trial', {
        plan: 'starter',
        billingCycle: 'monthly',
      });
    });
    await waitFor(() => expect(refreshSettings).toHaveBeenCalled());
  });

  it('uses the selected plan and billing cycle when starting the trial', async () => {
    mockAuth('admin');
    mockSettings();

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Yearly/i }));
    fireEvent.click(screen.getByRole('heading', { name: 'Professional' }).closest('button'));
    fireEvent.click(screen.getByRole('button', { name: /Start 7-day free trial/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/settings/subscription/trial', {
        plan: 'professional',
        billingCycle: 'yearly',
      });
    });
  });

  it('does not offer another trial once the trial has been used', () => {
    mockAuth('admin');
    mockSettings({ subscriptionStatus: 'overdue', subscriptionTrialUsed: true });

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    expect(screen.getByText(/Your 7-day free trial has ended/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start 7-day free trial/i })).toBeNull();
  });

  it('disables trial start for non-admin users', () => {
    mockAuth('manager');
    mockSettings();

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    const button = screen.getByRole('button', { name: /Start 7-day free trial/i });
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Only admins can change plans/i)).toBeTruthy();
  });

  it('shows remaining trial days and blocks nothing while the trial is active', () => {
    mockAuth('admin');
    mockSettings({
      subscriptionStatus: 'trialing',
      subscriptionPlan: 'professional',
      subscriptionBillingCycle: 'monthly',
      subscriptionTrialUsed: true,
      subscriptionTrialEndsAt: new Date(Date.now() + 3 * DAY_MS).toISOString(),
      subscriptionExpiresAt: new Date(Date.now() + 3 * DAY_MS).toISOString(),
    });

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    expect(screen.getByText(/Free trial active — 3 days left/i)).toBeTruthy();
    expect(screen.getByText(/Trial ends/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start 7-day free trial/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Pay & Activate/i }).disabled).toBe(false);
  });

  it('explains that payment is required when the trial is active but the user did not pay', () => {
    mockAuth('admin');
    mockSettings({
      subscriptionStatus: 'trialing',
      subscriptionPlan: 'starter',
      subscriptionBillingCycle: 'monthly',
      subscriptionTrialUsed: true,
      subscriptionTrialEndsAt: new Date(Date.now() + 1 * DAY_MS).toISOString(),
    });

    render(
      <MemoryRouter>
        <Plans />
      </MemoryRouter>
    );

    expect(screen.getByText(/to keep access/i, { selector: 'p' })).toBeTruthy();
  });
});
