import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TopNav from '../components/TopNav';
import {
  setMobileSidebarOpen, setSidebarCollapsed,
} from '../components/sidebarStore';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'Jane Admin', email: 'jane@duka.co.ke', role: 'admin' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ mode: 'light', toggleMode: vi.fn() }),
}));

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      subscriptionStatus: 'trialing',
      subscriptionPlan: 'professional',
      subscriptionBillingCycle: 'monthly',
      subscriptionTrialEndsAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
    loaded: true,
  }),
}));

vi.mock('../services/api', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: {} }) },
}));

function setViewport(isDesktop) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: isDesktop,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function renderTopNav() {
  return render(
    <MemoryRouter>
      <TopNav title="Dashboard" subtitle="Today" lowStockCount={0} />
    </MemoryRouter>,
  );
}

describe('TopNav hamburger menu', () => {
  beforeEach(() => {
    localStorage.clear();
    setSidebarCollapsed(false);
    setMobileSidebarOpen(false);
  });

  it('toggles the desktop sidebar collapse state', () => {
    setViewport(true);
    renderTopNav();

    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggle);

    expect(screen.getByRole('button', { name: 'Expand sidebar' }).getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem('duka_sidebar_collapsed')).toBe('1');
  });

  it('opens the mobile navigation drawer on smaller viewports', () => {
    setViewport(false);
    renderTopNav();

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);

    expect(screen.getByRole('button', { name: 'Close navigation menu' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows trial end details and a plans link at the top of the app', () => {
    setViewport(true);
    renderTopNav();

    const notice = screen.getByRole('status', { name: 'Subscription status' });
    expect(notice.textContent).toContain('Free trial · Professional');
    expect(notice.textContent).toContain('3 days left');
    expect(screen.getByRole('link', { name: /Choose a plan/i }).getAttribute('href')).toBe('/plans');
  });
});
