import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import Onboarding from '../pages/Onboarding';
import api from '../services/api';
import { defaultModulesFor, normalizeEnabledModules } from '../config/industries';

const authMock = vi.hoisted(() => ({
  user: { role: 'admin', branch: '' },
  updateUser: vi.fn(),
}));

const settingsMock = vi.hoisted(() => ({
  refreshSettings: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: authMock.user,
    updateUser: authMock.updateUser,
  }),
}));

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    refreshSettings: settingsMock.refreshSettings,
  }),
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function renderOnboarding(initialPath = '/onboarding') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/dashboard" element={<div data-testid="dashboard">dashboard</div>} />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        <Route path="/plans" element={<div data-testid="plans">plans</div>} />
      </Routes>
    </MemoryRouter>
  );
}

async function waitForStep(title) {
  await screen.findByRole('heading', { name: title });
}

describe('Onboarding setup flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
    authMock.user = { role: 'admin', branch: '' };
    api.get.mockResolvedValue({ data: {} });
    api.put.mockResolvedValue({ data: {} });
    settingsMock.refreshSettings.mockResolvedValue({});
  });

  it('walks through the full setup without sending a fake staff invite or overwriting the business name', async () => {
    renderOnboarding();
    await waitForStep('What do you sell?');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(toast.error).toHaveBeenCalledWith('Choose the closest business type to continue.');

    fireEvent.click(screen.getByRole('button', { name: /Pharmacy/ }));
    expect(screen.getByRole('checkbox', { name: /Pharmacy & Dispensing/ }).checked).toBe(true);
    expect(screen.getByText('Recommended')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Variants & Sizes/ }));
    expect(screen.getByRole('checkbox', { name: /Variants & Sizes/ }).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Create your first branch.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(toast.error).toHaveBeenCalledWith('Give your first branch a name.');

    fireEvent.change(screen.getByLabelText('Branch name'), { target: { value: 'Westlands Store' } });
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Nairobi, Kenya' } });
    fireEvent.change(screen.getByLabelText('Contact phone'), { target: { value: '+254 700 000 000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/auth/profile', { branch: 'Westlands Store' });
    });
    expect(authMock.updateUser).toHaveBeenCalledWith({ branch: 'Westlands Store' });

    const branchSettingsCall = api.put.mock.calls.find(([url]) => url === '/settings');
    const expectedModules = normalizeEnabledModules('pharmacy', [
      ...defaultModulesFor('pharmacy'),
      'variants',
    ]);
    expect(branchSettingsCall[1]).not.toHaveProperty('name');
    expect(branchSettingsCall[1]).toEqual({
      businessType: 'pharmacy',
      enabledModules: expectedModules,
      branchLocation: 'Nairobi, Kenya',
      address: 'Nairobi, Kenya',
      phone: '+254 700 000 000',
      currency: 'KES',
    });
    expect(settingsMock.refreshSettings).toHaveBeenCalled();

    await waitForStep('Choose how customers pay.');
    const cash = screen.getByRole('checkbox', { name: /^Cash/ });
    expect(cash.checked).toBe(true);
    expect(cash.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Card/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Add your team after setup.');
    expect(api.put).toHaveBeenCalledWith('/settings', {
      gatewayCash: true,
      gatewayCard: true,
      gatewayMpesa: false,
      gatewaySplit: false,
    });
    expect(screen.getByText('Inventory Clerk')).toBeTruthy();
    expect(screen.getByText('Kitchen Staff')).toBeTruthy();
    expect(screen.queryByText(/temporary password/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Send invite/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Skip for now/i })).toBeNull();
    const putCountBeforeStaff = api.put.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(api.put.mock.calls.length).toBe(putCountBeforeStaff);

    await waitForStep('Make receipts feel like yours.');
    const preview = screen.getByRole('complementary', { name: 'Receipt preview' });
    expect(preview.textContent).toContain('Amoxicillin 500 mg');
    expect(preview.textContent).toContain('Prescription');
    expect(preview.textContent).not.toContain('Rice · 5 kg');
    const receiptFooter = screen.getByLabelText('Receipt footer');
    fireEvent.change(receiptFooter, { target: { value: 'Asante kwa kununua nasi!' } });
    expect(preview.textContent).toContain('Asante kwa kununua nasi!');
    fireEvent.change(screen.getByLabelText('Tax rate (%)'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(toast.error).toHaveBeenCalledWith('Enter a tax rate between 0 and 100.');
    expect(api.put.mock.calls.length).toBe(putCountBeforeStaff);

    fireEvent.change(screen.getByLabelText('Tax rate (%)'), { target: { value: '16' } });
    expect(preview.textContent).toContain('VAT (16%)');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep(/Pharmacy is ready to open\./);
    expect(api.put).toHaveBeenCalledWith('/settings', {
      receiptFooter: 'Asante kwa kununua nasi!',
      vatEnabled: true,
      vatRate: 16,
    });
    expect(screen.getByText('Westlands Store')).toBeTruthy();
    expect(screen.getByText('Cash, Card')).toBeTruthy();
    expect(screen.getByText(/Pharmacy workflow selected/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Open my workspace/ }));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard')).toBeTruthy();
    });
    expect(api.put).toHaveBeenCalledWith('/auth/profile', { setupComplete: true });
    expect(authMock.updateUser).toHaveBeenCalledWith({ setupComplete: true, branch: 'Westlands Store' });
    expect(toast.success).toHaveBeenCalledWith('Workspace ready. Welcome to Duka.');
  });

  it('shows hardware goods and bulk conversions in the receipt preview', async () => {
    renderOnboarding();
    await waitForStep('What do you sell?');

    fireEvent.click(screen.getByRole('button', { name: /Hardware/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Create your first branch.');
    fireEvent.change(screen.getByLabelText('Branch name'), { target: { value: 'Nakuru Yard' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Choose how customers pay.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Add your team after setup.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Make receipts feel like yours.');
    const preview = screen.getByRole('complementary', { name: 'Receipt preview' });
    expect(preview.textContent).toContain('Hardware');
    expect(preview.textContent).toContain('Cement · 50 kg');
    expect(preview.textContent).toContain('2 bag');
    expect(preview.textContent).toContain('= 100 kg');
    expect(preview.textContent).toContain('Nails · 2 inch');
    expect(preview.textContent).not.toContain('Rice · 5 kg');
    expect(preview.textContent).not.toContain('Milk · 500 ml');
  });

  it('prefills saved settings and routes to the selected plan after setup', async () => {
    authMock.user = { role: 'cashier', branch: 'Main Branch' };
    api.get.mockResolvedValue({
      data: {
        businessType: 'general_retail',
        enabledModules: defaultModulesFor('general_retail'),
        currency: 'KES',
        phone: '',
        gatewayCash: true,
        gatewayCard: false,
        gatewayMpesa: false,
        gatewaySplit: false,
        receiptFooter: 'Thank you for shopping with us!',
        vatEnabled: true,
        vatRate: 16,
      },
    });
    renderOnboarding('/onboarding?plan=growth');

    await waitForStep('What do you sell?');
    expect(screen.getByRole('button', { name: /General Retail/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Create your first branch.');
    expect(screen.getByLabelText('Branch name').value).toBe('Main Branch');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Choose how customers pay.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Add your team after setup.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Make receipts feel like yours.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep(/General Retail is ready to open\./);
    fireEvent.click(screen.getByRole('button', { name: /Open my workspace/ }));

    await waitFor(() => {
      expect(screen.getByTestId('plans')).toBeTruthy();
    });
  });

  it('starts the selected trial after signup onboarding and opens plans', async () => {
    authMock.user = { role: 'admin', branch: '' };
    api.get.mockResolvedValue({
      data: {
        businessType: 'general_retail',
        enabledModules: defaultModulesFor('general_retail'),
        currency: 'KES',
        phone: '',
        gatewayCash: true,
        gatewayCard: false,
        gatewayMpesa: false,
        gatewaySplit: false,
        receiptFooter: 'Thank you for shopping with us!',
        vatEnabled: true,
        vatRate: 16,
      },
    });
    api.post.mockResolvedValue({ data: {} });
    renderOnboarding('/onboarding?plan=professional&billing=yearly&trial=1');

    await waitForStep('What do you sell?');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Create your first branch.');
    fireEvent.change(screen.getByLabelText('Branch name'), { target: { value: 'Main Branch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Choose how customers pay.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Add your team after setup.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep('Make receipts feel like yours.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitForStep(/General Retail is ready to open\./);
    fireEvent.click(screen.getByRole('button', { name: /Open my workspace/ }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/settings/subscription/trial', {
        plan: 'professional',
        billingCycle: 'yearly',
      });
      expect(screen.getByTestId('plans')).toBeTruthy();
    });
  });
});
