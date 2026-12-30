import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import Checkout from '../pages/Checkout';
import Products from '../pages/Products';
import api from '../services/api';
import { buildBulkCartItem } from '../config/bulkUnits';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Hardware',
  businessType: 'hardware',
  enabledModules: ['pos', 'bulk_units'],
  rolePermissions: {},
};
let mockEnabledMethods = [{ id: 'cash', label: 'Cash' }];
let mockCart = {};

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
  useSettings: () => ({ settings: mockSettings, enabledMethods: mockEnabledMethods }),
}));
vi.mock('../context/CartContext', () => ({
  useCart: () => ({ ...mockCart }),
}));

const CEMENT_PRODUCT = {
  _id: 'p-cement',
  name: 'Cement',
  sku: 'BUI-001',
  category: 'Building',
  unit: 'kg',
  price: 80,
  costPrice: 50,
  stock: 120,
  reorderLevel: 10,
  hasVariants: false,
  bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
};

const SUGAR_PRODUCT = {
  _id: 'p-sugar',
  name: 'Sugar 1kg',
  sku: 'GRO-001',
  category: 'Groceries',
  unit: 'unit',
  price: 160,
  costPrice: 140,
  stock: 30,
  reorderLevel: 5,
  hasVariants: false,
  bulkUnits: [],
};

const baseHardwareSettings = {
  businessType: 'hardware',
  enabledModules: ['pos', 'bulk_units'],
  rolePermissions: {},
  vatEnabled: false,
  preventOverselling: true,
  allowDiscounts: false,
  requireCustomerOnSale: false,
};

function setupCheckout({ items = [], settings = baseHardwareSettings, products = [CEMENT_PRODUCT, SUGAR_PRODUCT] } = {}) {
  mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
  mockSettings = settings;
  mockEnabledMethods = [{ id: 'cash', label: 'Cash' }];
  const subtotal = items.reduce((sum, build) => sum + build.price * build.quantity, 0);
  mockCart = {
    items,
    addItem: vi.fn(),
    removeItem: vi.fn(),
    updateQty: vi.fn(),
    clearCart: vi.fn().mockResolvedValue(true),
    subtotal,
    vatAmount: 0,
    vatRate: 16,
    discount: 0,
    setDiscount: vi.fn(),
    heldSales: [],
    holdCurrentSale: vi.fn(),
    resumeSale: vi.fn(),
    deleteHeldSale: vi.fn(),
    itemCount: items.length,
    grandTotal: subtotal,
  };
  api.get.mockImplementation((url) => {
    if (url === '/products') return Promise.resolve({ data: { products } });
    if (url === '/customers?limit=100') return Promise.resolve({ data: { customers: [] } });
    if (url === '/categories') return Promise.resolve({ data: [] });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.post.mockResolvedValue({
    data: { receiptNumber: 'POS-100', branch: 'Main', items: [], grandTotal: subtotal, paymentMethod: 'cash' },
  });
}

describe('Checkout bulk units', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupCheckout();
  });

  it('opens the selling unit picker for bulk products and adds the chosen pack', async () => {
    render(<Checkout />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByText('Cement'));
    expect(await screen.findByText('Select selling unit — Cement')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select kg' })).toBeTruthy();
    const bagButton = screen.getByRole('button', { name: 'Select Bag' });
    expect(bagButton.textContent).toContain('1 Bag = 50 kg');
    expect(bagButton.textContent).toContain('KES 3,500.00');
    expect(bagButton.textContent).toContain('2 Bag available');

    fireEvent.click(bagButton);
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({
      _id: 'p-cement::unit:bag',
      productId: 'p-cement',
      unitName: 'Bag',
      bulkUnitName: 'Bag',
      bulkIsPack: true,
      bulkFactor: 50,
      price: 3500,
      stock: 120,
      quantity: 1,
    }));
    expect(screen.queryByText('Select selling unit — Cement')).toBeNull();
  });

  it('adds the base unit when chosen and disables packs whose factor exceeds stock', async () => {
    setupCheckout({ products: [{ ...CEMENT_PRODUCT, stock: 40 }] });
    render(<Checkout />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByText('Cement'));
    const bagButton = await screen.findByRole('button', { name: 'Select Bag' });
    expect(bagButton.disabled).toBe(true);
    const baseButton = screen.getByRole('button', { name: 'Select kg' });
    expect(baseButton.disabled).toBe(false);

    fireEvent.click(baseButton);
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({
      _id: 'p-cement',
      productId: 'p-cement',
      unitName: '',
      bulkUnitName: 'kg',
      bulkIsPack: false,
      bulkFactor: 1,
      price: 80,
    }));
  });

  it('adds non-bulk products directly', async () => {
    render(<Checkout />);
    await screen.findByText('Sugar 1kg');
    fireEvent.click(screen.getByText('Sugar 1kg'));
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p-sugar' }));
  });

  it('ignores bulk units when the module is disabled', async () => {
    setupCheckout({ settings: { ...baseHardwareSettings, enabledModules: ['pos'] } });
    render(<Checkout />);
    await screen.findByText('Cement');
    fireEvent.click(screen.getByText('Cement'));
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p-cement' }));
    expect(screen.queryByText('Select selling unit — Cement')).toBeNull();
  });

  it('renders pack and fractional base lines with unit labels and editable fraction quantity', async () => {
    const packItem = { ...buildBulkCartItem(CEMENT_PRODUCT, 'Bag'), quantity: 2 };
    const baseItem = { ...buildBulkCartItem(CEMENT_PRODUCT, ''), quantity: 2.5 };
    setupCheckout({ items: [packItem, baseItem] });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    expect(screen.getAllByTestId('bulk-unit-badge').length).toBe(2);
    expect(screen.getByText('= 100 kg stock')).toBeTruthy();
    expect(screen.getAllByText('KES 3,500.00 / Bag').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('KES 80.00 / kg')).toBeTruthy();
    expect(screen.getAllByText('KES 7,000.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('KES 200.00').length).toBeGreaterThanOrEqual(1);

    const fractionInput = screen.getByLabelText('Quantity in kg for Cement');
    expect(fractionInput.value).toBe('2.5');
    fireEvent.change(fractionInput, { target: { value: '3.5' } });
    expect(mockCart.updateQty).toHaveBeenCalledWith('p-cement', 3.5);
    expect(screen.queryByLabelText('Quantity in Bag for Cement')).toBeNull();
  });

  it('sends unitName for pack lines and base quantities with the sale payload', async () => {
    const packItem = { ...buildBulkCartItem(CEMENT_PRODUCT, 'Bag'), quantity: 2 };
    const baseItem = { ...buildBulkCartItem(CEMENT_PRODUCT, ''), quantity: 2.5 };
    setupCheckout({ items: [packItem, baseItem] });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Complete Sale' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/sales',
        expect.objectContaining({
          items: [
            { productId: 'p-cement', quantity: 2, unitName: 'Bag' },
            { productId: 'p-cement', quantity: 2.5 },
          ],
          paymentMethod: 'cash',
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sale completed'));
  });
});

describe('Products bulk units form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Hardware',
      businessType: 'hardware',
      enabledModules: ['pos', 'bulk_units'],
      rolePermissions: {},
    };
    api.get.mockImplementation((url) => {
      if (url === '/products') {
        return Promise.resolve({ data: { products: [CEMENT_PRODUCT], total: 1, page: 1, pages: 1, hasMore: false } });
      }
      if (url === '/categories') return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { _id: 'p-new' } });
    api.put.mockResolvedValue({ data: { _id: 'p-cement' } });
  });

  it('creates a product with validated bulk unit rows', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByRole('button', { name: 'Add a new product' }));
    expect(await screen.findByText('New Product')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('e.g. Maize flour 2kg'), { target: { value: 'Cement' } });
    fireEvent.change(screen.getByText('Sell Price (KES)').parentElement.querySelector('input'), { target: { value: '80' } });
    fireEvent.change(screen.getByText('Stock Qty').parentElement.querySelector('input'), { target: { value: '120' } });
    fireEvent.change(screen.getByText('Unit').parentElement.querySelector('select'), { target: { value: 'kg' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add unit' }));
    fireEvent.change(screen.getByLabelText('Unit name'), { target: { value: ' Bag ' } });
    fireEvent.change(screen.getByLabelText('Factor (kg per unit)'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Price (KES)'), { target: { value: '3500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/products', expect.objectContaining({
        name: 'Cement',
        price: 80,
        stock: 120,
        unit: 'kg',
        bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
      }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Product created'));
  });

  it('loads existing bulk units on edit and persists removed rows', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByTitle('Edit product'));
    expect(await screen.findByText('Edit Product')).toBeTruthy();
    expect(screen.getByLabelText('Unit name').value).toBe('Bag');
    expect(screen.getByLabelText('Factor (kg per unit)').value).toBe('50');
    expect(screen.getByLabelText('Price (KES)').value).toBe('3500');

    fireEvent.click(screen.getByRole('button', { name: 'Remove unit 1' }));
    expect(screen.getByText('No pack units configured.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/products/p-cement', expect.objectContaining({
        bulkUnits: [],
      }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Product updated'));
  });

  it('hides the bulk units section when the module is disabled', async () => {
    mockSettings = {
      name: 'Duka Retail',
      businessType: 'general_retail',
      enabledModules: ['pos'],
      rolePermissions: {},
    };
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByRole('button', { name: 'Add a new product' }));
    await screen.findByText('New Product');
    expect(screen.queryByTestId('bulk-units-section')).toBeNull();
  });
});
