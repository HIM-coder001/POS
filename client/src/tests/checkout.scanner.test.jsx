import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Checkout from '../pages/Checkout';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Retail',
  businessType: 'supermarket',
  enabledModules: ['pos'],
  rolePermissions: {},
  vatEnabled: false,
  preventOverselling: true,
  allowDiscounts: false,
  requireCustomerOnSale: false,
};
let mockCart = {};

const SUGAR = {
  _id: 'p-sugar',
  name: 'Sugar 1kg',
  sku: 'GRO-001',
  barcode: '6001234567890',
  category: 'Groceries',
  unit: 'unit',
  price: 160,
  costPrice: 140,
  stock: 30,
  reorderLevel: 5,
  hasVariants: false,
  bulkUnits: [],
};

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
vi.mock('../components/checkout/ReceiptModal', () => ({ default: () => null }));
vi.mock('../components/checkout/PaymentMethodBody', () => ({ default: () => null }));
vi.mock('../components/checkout/MobilePOSScreen', () => ({ default: () => null }));
vi.mock('../hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, isAuthenticated: true }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ settings: mockSettings, enabledMethods: [{ id: 'cash', label: 'Cash' }] }),
}));
vi.mock('../context/CartContext', () => ({
  useCart: () => ({ ...mockCart }),
}));

describe('Checkout barcode scanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Retail',
      businessType: 'supermarket',
      enabledModules: ['pos'],
      rolePermissions: {},
      vatEnabled: false,
      preventOverselling: true,
      allowDiscounts: false,
      requireCustomerOnSale: false,
    };
    mockCart = {
      items: [],
      addItem: vi.fn(),
      removeItem: vi.fn(),
      updateQty: vi.fn(),
      clearCart: vi.fn(),
      subtotal: 0,
      vatAmount: 0,
      vatRate: 16,
      discount: 0,
      setDiscount: vi.fn(),
      heldSales: [],
      holdCurrentSale: vi.fn(),
      resumeSale: vi.fn(),
      deleteHeldSale: vi.fn(),
      itemCount: 0,
      grandTotal: 0,
    };
    api.get.mockImplementation((url) => {
      if (url === '/products') return Promise.resolve({ data: { products: [SUGAR] } });
      if (url === '/customers?limit=100') return Promise.resolve({ data: { customers: [] } });
      if (url === '/categories') return Promise.resolve({ data: [] });
      if (url === '/products/scan/6001234567890') {
        return Promise.resolve({ data: { product: SUGAR, matchedBy: 'barcode', inStock: true, stock: SUGAR.stock } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  it('adds a product to the sale from a code scanned in the checkout scanner modal', async () => {
    render(<Checkout />);
    await screen.findAllByText('Sugar 1kg');

    fireEvent.click(screen.getByTitle('Scan a barcode with your camera or enter it manually'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '6001234567890' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    await waitFor(() => expect(mockCart.addItem).toHaveBeenCalledWith(SUGAR));
    expect(api.get).toHaveBeenCalledWith('/products/scan/6001234567890');
    expect(toast.success).toHaveBeenCalledWith('✓ Scanned & added: Sugar 1kg');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
