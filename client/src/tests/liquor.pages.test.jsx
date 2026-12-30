import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import Liquor from '../pages/Liquor';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };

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
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, isAuthenticated: true }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      name: 'Duka Liquor',
      businessType: 'liquor',
      enabledModules: ['pos', 'age_verification'],
    },
  }),
}));

const PRODUCTS = {
  products: [
    { _id: 'p-gin', name: 'Gilbeys Gin 750ml', sku: 'GIN-750', category: 'Spirits', price: 1500, ageRestricted: true },
    { _id: 'p-soda', name: 'Tonic Water 500ml', sku: 'TON-500', category: 'Mixers', price: 120, ageRestricted: false },
  ],
  total: 2,
  stats: { total: 2, restricted: 1 },
};

const VERIFICATIONS = {
  verifications: [
    {
      _id: 'sale-1',
      receiptNumber: 'SR-0001',
      status: 'completed',
      customerName: 'Jane Wanjiku',
      dateOfBirth: '1990-04-12T00:00:00.000Z',
      ageAtPurchase: 36,
      nationalId: 'ID-778899',
      verifiedByName: 'Cashier One',
      verifiedAt: '2026-12-30T10:00:00.000Z',
      items: [{ name: 'Gilbeys Gin 750ml', quantity: 1 }],
    },
  ],
  total: 1,
  page: 1,
  pages: 1,
};

function mockLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/liquor/products') return Promise.resolve({ data: PRODUCTS });
    if (url === '/liquor/verifications') return Promise.resolve({ data: VERIFICATIONS });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('Liquor age verification page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockLoads();
    api.put.mockResolvedValue({ data: { _id: 'p-soda', ageRestricted: true } });
  });

  it('renders KPIs, restricted products and the verification audit trail', async () => {
    render(<Liquor />);

    expect(await screen.findByText('Gilbeys Gin 750ml')).toBeTruthy();
    expect(screen.getByTestId('liquor-kpi-restricted').textContent).toContain('1');
    expect(screen.getByTestId('liquor-kpi-total').textContent).toContain('2');
    expect(screen.getByTestId('liquor-kpi-verifications').textContent).toContain('1');
    const row = await screen.findByTestId('verification-row-SR-0001');
    expect(row.textContent).toContain('Jane Wanjiku');
    expect(row.textContent).toContain('ID-778899');
    expect(row.textContent).toContain('36 yrs');
    expect(row.textContent).toContain('Cashier One');
  });

  it('toggles the 18+ flag through the liquor endpoint', async () => {
    render(<Liquor />);
    await screen.findByText('Gilbeys Gin 750ml');

    const markButton = screen.getByRole('button', { name: 'Mark 18+' });
    fireEvent.click(markButton);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/liquor/products/p-soda', { ageRestricted: true });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Marked Tonic Water 500ml as 18+'));
    expect((await screen.findAllByRole('button', { name: 'Remove 18+' })).length).toBe(2);

    api.put.mockResolvedValueOnce({ data: { _id: 'p-gin', ageRestricted: false } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove 18+' })[0]);
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/liquor/products/p-gin', { ageRestricted: false });
    });
  });

  it('disables restriction changes for roles without products_edit', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Main' };
    render(<Liquor />);
    await screen.findByText('Gilbeys Gin 750ml');

    const buttons = screen.getAllByRole('button', { name: /Mark 18\+|Remove 18\+/ });
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((button) => expect(button.disabled).toBe(true));
    expect(screen.getByText(/requires the product edit permission/i)).toBeTruthy();
  });

  it('sends search and filter params to the server', async () => {
    render(<Liquor />);
    await screen.findByText('Gilbeys Gin 750ml');

    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'gin' } });
    fireEvent.change(screen.getByLabelText('Product filter'), { target: { value: 'restricted' } });
    fireEvent.change(screen.getByLabelText('Search verifications'), { target: { value: 'SR-0001' } });

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/liquor/products', { params: { search: 'gin', filter: 'restricted' } });
    });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/liquor/verifications', { params: { page: 1, limit: 20, search: 'SR-0001' } });
    });
  });
});
