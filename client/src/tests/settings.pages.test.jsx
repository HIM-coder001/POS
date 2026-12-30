import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import Settings from '../pages/Settings';
import api from '../services/api';
import { defaultModulesFor } from '../config/industries';

const mockRefreshSettings = vi.fn();
const mockSetThemeColor = vi.fn();

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../components/Sidebar', () => ({ default: () => null }));
vi.mock('../components/TopNav', () => ({ default: () => null }));
vi.mock('../components/checkout/ReceiptPaper', () => ({
  default: () => <div data-testid="receipt-preview" />,
}));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), loading: vi.fn() },
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-admin', name: 'Admin', role: 'admin', branch: 'Nairobi Main Branch' },
  }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ refreshSettings: mockRefreshSettings }),
}));
vi.mock('../context/ThemeContext', () => {
  const presets = [
    { name: 'Duka Emerald', hex: '#087F5B' },
    { name: 'Navy Blue', hex: '#0F172A' },
  ];
  return {
    useTheme: () => ({ setThemeColor: mockSetThemeColor }),
    COLOR_PRESETS: presets,
    resolveColorName: (hex) =>
      presets.find((preset) => preset.hex.toLowerCase() === String(hex).toLowerCase())?.name || 'Custom',
    normalizeBrand: (hex) => /^#[0-9a-fA-F]{6}$/.test(String(hex)) ? hex : '#087F5B',
    normalizeBrandName: (name) => name || '',
  };
});

const SETTINGS = {
  _id: 'settings-1',
  name: 'Kijani Cafe',
  businessType: 'restaurant',
  enabledModules: defaultModulesFor('restaurant'),
  vatEnabled: true,
  vatRate: 16,
  businessTypeNote: 'ignored field',
  paymentAccounts: [
    { id: 'acct-1', name: 'Main Till', type: 'mpesa', number: '123456', isDefault: true },
  ],
  rolePermissions: {},
  brandColor: '#087F5B',
  brandColorName: 'Duka Emerald',
};

const USERS = [
  { _id: 'u-admin', name: 'Admin', email: 'admin@duka.test', role: 'admin', branch: 'Nairobi Main Branch', isActive: true },
  { _id: 'u-jane', name: 'Jane Doe', email: 'jane@duka.test', role: 'cashier', branch: 'Nairobi Main Branch', isActive: false },
];

function mockLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/settings') return Promise.resolve({ data: SETTINGS });
    if (url === '/branches') return Promise.resolve({ data: { branches: [] } });
    if (url === '/users') return Promise.resolve({ data: USERS });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.put.mockResolvedValue({ data: {} });
}

function renderSettings() {
  return render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>
  );
}

describe('Settings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoads();
    window.confirm = vi.fn(() => true);
  });

  it('keeps VAT edits local until Save Changes is clicked', async () => {
    renderSettings();

    const vatInput = await screen.findByLabelText('VAT Rate (%)');
    fireEvent.change(vatInput, { target: { value: '18' } });

    expect(api.put).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith(
        '/settings',
        expect.objectContaining({ vatEnabled: true, vatRate: 18 })
      );
    });
    expect(toast.success).toHaveBeenCalledWith('Settings saved');
  });

  it('adds a payment account and persists it with Save Changes', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');

    fireEvent.click(screen.getByRole('button', { name: /Payment Accounts/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Add Account/i }));

    const dialog = screen.getByRole('dialog', { name: 'Add payment account' });
    fireEvent.change(within(dialog).getByLabelText('Account Name'), { target: { value: 'Hilton Till' } });
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'mpesa' } });
    fireEvent.change(within(dialog).getByLabelText('Account / Till Number'), { target: { value: '654321' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Account' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Hilton Till')).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith('Account added — save changes to keep it');

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      const putCall = api.put.mock.calls.find(([url]) => url === '/settings');
      expect(putCall).toBeTruthy();
      expect(putCall[1].paymentAccounts).toEqual([
        { id: 'acct-1', name: 'Main Till', type: 'mpesa', number: '123456', isDefault: true },
        expect.objectContaining({
          name: 'Hilton Till',
          type: 'mpesa',
          number: '654321',
          isDefault: false,
        }),
      ]);
    });
  });

  it('reactivates an inactive user from the Users section', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');

    fireEvent.click(screen.getByRole('button', { name: /Users/i }));
    const reactivate = await screen.findByLabelText('Reactivate Jane Doe');
    fireEvent.click(reactivate);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/users/u-jane', { isActive: true });
    });
    expect(toast.success).toHaveBeenCalledWith('User reactivated');
  });

  it('points the Business Type Change action at the Modules section', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));

    expect(screen.getByRole('heading', { name: 'Business Type & Modules' })).toBeTruthy();
    expect(screen.getByText(/Switching business type resets the active module list/i)).toBeTruthy();
  });

  it('applies preset and custom brand colours live and saves them', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');
    await waitFor(() => expect(mockSetThemeColor).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /Branding/i }));

    const hexInput = screen.getByLabelText('Brand colour hex code');
    fireEvent.click(screen.getByRole('button', { name: 'Navy Blue' }));

    expect(mockSetThemeColor).toHaveBeenLastCalledWith('#0F172A', 'Navy Blue');
    expect(hexInput.value).toBe('0F172A');

    fireEvent.change(hexInput, { target: { value: 'ff0000' } });

    expect(mockSetThemeColor).toHaveBeenLastCalledWith('#ff0000', 'Custom');
    expect(hexInput.value).toBe('ff0000');

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith(
        '/settings',
        expect.objectContaining({ brandColor: '#ff0000', brandColorName: 'Custom' })
      );
    });
  });

  it('auto-saves brand colour selections so they survive a refresh', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');
    await waitFor(() => expect(mockSetThemeColor).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /Branding/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Navy Blue' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/settings', {
        brandColor: '#0F172A',
        brandColorName: 'Navy Blue',
      });
    });
    expect(mockRefreshSettings).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Brand colour saved');
  });

  it('auto-saves custom colour input once a full hex is typed', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');
    await waitFor(() => expect(mockSetThemeColor).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /Branding/i }));
    fireEvent.change(screen.getByLabelText('Brand colour hex code'), { target: { value: '1e40af' } });

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/settings', {
        brandColor: '#1e40af',
        brandColorName: 'Custom',
      });
    });
  });

  it('keeps incomplete hex drafts from corrupting the active brand colour', async () => {
    renderSettings();
    await screen.findByLabelText('VAT Rate (%)');
    await waitFor(() => expect(mockSetThemeColor).toHaveBeenCalled());
    mockSetThemeColor.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Branding/i }));
    const hexInput = screen.getByLabelText('Brand colour hex code');

    fireEvent.change(hexInput, { target: { value: '12' } });

    expect(hexInput.value).toBe('12');
    expect(mockSetThemeColor).not.toHaveBeenCalled();

    fireEvent.blur(hexInput);

    expect(hexInput.value).toBe('087F5B');
    expect(mockSetThemeColor).not.toHaveBeenCalled();
  });
});
