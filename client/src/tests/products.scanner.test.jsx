import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Products from '../pages/Products';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Hardware',
  businessType: 'hardware',
  enabledModules: ['pos'],
  rolePermissions: {},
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
  useSettings: () => ({ settings: mockSettings }),
}));

const PRODUCT = {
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
  bulkUnits: [],
  barcode: '4001234567890',
};

describe('Products barcode scanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Hardware',
      businessType: 'hardware',
      enabledModules: ['pos'],
      rolePermissions: {},
    };
    api.get.mockImplementation((url) => {
      if (url === '/products') {
        return Promise.resolve({ data: { products: [PRODUCT], total: 1, page: 1, pages: 1, hasMore: false } });
      }
      if (url === '/categories') return Promise.resolve({ data: [] });
      if (url === '/products/scan/4001234567890') {
        return Promise.resolve({ data: { product: PRODUCT, matchedBy: 'barcode', inStock: true } });
      }
      if (url === '/products/scan/9999999999999') {
        return Promise.reject(Object.assign(new Error('Not found'), { response: { status: 404 } }));
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { _id: 'p-new' } });
  });

  it('fills the product barcode from the scanner opened inside the Add Product form', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByRole('button', { name: 'Add a new product' }));
    await screen.findByText('New Product');
    fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: ' 4001234567890 ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByPlaceholderText('Scan or enter barcode').value).toBe('4001234567890');
    expect(toast.success).toHaveBeenCalledWith('Barcode added to product');
  });

  it('searches the catalog for a barcode scanned from the page header', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByTitle('Scan a barcode to find or add a product'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '4001234567890' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search by name, SKU, or barcode...').value).toBe('4001234567890');
    });
    expect(api.get).toHaveBeenCalledWith('/products/scan/4001234567890');
    expect(toast.success).toHaveBeenCalledWith('Found Cement');
  });

  it('opens the Add Product form with the scanned barcode when no product matches', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByTitle('Scan a barcode to find or add a product'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '9999999999999' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    expect(await screen.findByText('New Product')).toBeTruthy();
    expect(screen.getByPlaceholderText('Scan or enter barcode').value).toBe('9999999999999');
    expect(toast.success).toHaveBeenCalledWith('Barcode captured — add the product details to save it.');
  });

  it('fills the form barcode when scanning again after an unmatched header scan opened the form', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByTitle('Scan a barcode to find or add a product'));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '9999999999999' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));
    await screen.findByText('New Product');

    fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Scan product barcode')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '1112223334445' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByPlaceholderText('Scan or enter barcode').value).toBe('1112223334445');
    expect(toast.success).toHaveBeenCalledWith('Barcode added to product');
    expect(api.get).not.toHaveBeenCalledWith('/products/scan/1112223334445');
  });

  it('shows a permission error instead of opening Add Product for read-only users', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Hardware',
      businessType: 'hardware',
      enabledModules: ['pos'],
      rolePermissions: { cashier: ['pos'] },
    };
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByTitle('Scan a barcode to find or add a product'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Enter barcode manually'), {
      target: { value: '9999999999999' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search by name, SKU, or barcode...').value).toBe('9999999999999');
    });
    expect(screen.queryByText('New Product')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('No product found for that barcode, and you do not have permission to add products.');
  });

  it('does not submit the product form when Enter is pressed in the barcode field', async () => {
    render(<Products />);
    await screen.findByText('Cement');

    fireEvent.click(screen.getByRole('button', { name: 'Add a new product' }));
    await screen.findByText('New Product');
    const barcodeInput = screen.getByPlaceholderText('Scan or enter barcode');
    fireEvent.change(barcodeInput, { target: { value: '4001234567890' } });
    fireEvent.keyDown(barcodeInput, { key: 'Enter', code: 'Enter' });

    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByText('New Product')).toBeTruthy();
  });
});
