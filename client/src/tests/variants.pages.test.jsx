import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Variants from '../pages/Variants';
import Checkout from '../pages/Checkout';
import Purchases from '../pages/Purchases';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Fashion',
  businessType: 'fashion',
  enabledModules: ['pos', 'variants'],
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

const VARIANTS = [
  {
    _id: 'v1',
    product: 'p-dress',
    productName: 'Ankara Dress',
    label: 'M / Black',
    size: 'M',
    color: 'Black',
    style: '',
    sku: 'ANK-M-BLK',
    barcode: '123456',
    price: 2500,
    costPrice: 1200,
    stock: 4,
    reorderLevel: 5,
    isActive: true,
  },
  {
    _id: 'v2',
    product: 'p-dress',
    productName: 'Ankara Dress',
    label: 'XL / Navy',
    size: 'XL',
    color: 'Navy',
    style: '',
    sku: 'ANK-XL-NVY',
    barcode: '',
    price: 2600,
    costPrice: 1250,
    stock: 0,
    reorderLevel: 2,
    isActive: false,
  },
];

const PRODUCTS = [
  { _id: 'p-dress', name: 'Ankara Dress', price: 2000, costPrice: 900, stock: 4, hasVariants: true, reorderLevel: 1 },
  { _id: 'p-bag', name: 'Shopping Bag', price: 100, costPrice: 40, stock: 20 },
];

function mockVariantLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/variants') return Promise.resolve({ data: { variants: VARIANTS, total: VARIANTS.length } });
    if (url === '/products') return Promise.resolve({ data: { products: PRODUCTS } });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('Variants page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Fashion',
      businessType: 'fashion',
      enabledModules: ['pos', 'variants'],
      rolePermissions: {},
    };
    mockVariantLoads();
  });

  it('renders KPIs, variant rows and applies status, product and search filters', async () => {
    render(<Variants />);

    const activeRow = (await screen.findByText('ANK-M-BLK')).closest('tr');
    const inactiveRow = screen.getByText('ANK-XL-NVY').closest('tr');
    expect(api.get).toHaveBeenCalledWith('/variants', { params: { includeInactive: 'true' } });
    expect(activeRow.textContent).toContain('Ankara Dress');
    expect(activeRow.textContent).toContain('M / Black');
    expect(activeRow.textContent).toContain('KES 2,500.00');
    expect(activeRow.textContent).toContain('Cost KES 1,200.00');
    expect(activeRow.textContent).toContain('Reorder at 5');
    expect(inactiveRow.textContent).toContain('XL / Navy');
    expect(inactiveRow.textContent).toContain('Inactive');
    expect(screen.getByText('2 of 2 shown')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Variant status filter'), { target: { value: 'inactive' } });
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    expect(screen.getByText('ANK-XL-NVY')).toBeTruthy();
    expect(screen.queryByText('ANK-M-BLK')).toBeNull();

    fireEvent.change(screen.getByLabelText('Variant status filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Search variants'), { target: { value: 'black' } });
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    expect(screen.getByText('ANK-M-BLK')).toBeTruthy();
    expect(screen.queryByText('ANK-XL-NVY')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search variants'), { target: { value: 'nothing-matches' } });
    expect(screen.getByText('Try a different filter or search term.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search variants'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Product filter'), { target: { value: 'p-dress' } });
    expect(screen.getByText('2 of 2 shown')).toBeTruthy();
  });

  it('creates a variant with a normalized payload', async () => {
    api.post.mockResolvedValue({ data: { message: 'Variant created' } });
    render(<Variants />);
    await screen.findByText('ANK-M-BLK');

    fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Product'), { target: { value: 'p-dress' } });
    fireEvent.change(within(dialog).getByLabelText('Size'), { target: { value: ' L ' } });
    fireEvent.change(within(dialog).getByLabelText('Colour'), { target: { value: 'Olive' } });
    fireEvent.change(within(dialog).getByLabelText('Price (KES)'), { target: { value: '2750' } });
    fireEvent.change(within(dialog).getByLabelText('Cost price (KES)'), { target: { value: '1300' } });
    fireEvent.change(within(dialog).getByLabelText('Opening stock'), { target: { value: '6' } });
    fireEvent.change(within(dialog).getByLabelText('Barcode (optional)'), { target: { value: ' 998877 ' } });
    expect(within(dialog).getByText('L / Olive')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create variant' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/variants', {
        size: 'L',
        color: 'Olive',
        style: '',
        barcode: '998877',
        price: 2750,
        costPrice: 1300,
        stock: 6,
        productId: 'p-dress',
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Variant created'));
  });

  it('edits a variant without sending productId or stock', async () => {
    api.put.mockResolvedValue({ data: { message: 'Variant updated' } });
    render(<Variants />);
    await screen.findByText('ANK-M-BLK');

    fireEvent.click(screen.getByRole('button', { name: 'Edit M / Black' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Opening stock')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Price (KES)'), { target: { value: '2700' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/variants/v1', {
        size: 'M',
        color: 'Black',
        style: '',
        barcode: '123456',
        sku: 'ANK-M-BLK',
        price: 2700,
        costPrice: 1200,
        reorderLevel: 5,
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Variant updated'));
  });

  it('adjusts variant stock and rejects zero adjustments', async () => {
    api.post.mockResolvedValue({ data: { message: 'Variant stock adjusted' } });
    render(<Variants />);
    await screen.findByText('ANK-M-BLK');

    fireEvent.click(screen.getByRole('button', { name: 'Adjust M / Black' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Adjustment (units)'), { target: { value: '0' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply adjustment' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Enter a non-zero whole number adjustment'));
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Adjustment (units)'), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'Restock' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply adjustment' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/variants/v1/adjust', { adjustment: 5, reason: 'Restock' });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Variant stock adjusted'));
  });

  it('deactivates active variants and reactivates inactive ones', async () => {
    api.delete.mockResolvedValue({ data: { message: 'Variant deactivated' } });
    api.put.mockResolvedValue({ data: { message: 'Variant reactivated' } });
    render(<Variants />);
    await screen.findByText('ANK-M-BLK');

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate M / Black' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/variants/v1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Variant deactivated'));

    fireEvent.click(screen.getByRole('button', { name: 'Reactivate XL / Navy' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/variants/v2', { isActive: true }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Variant reactivated'));
  });

  it('hides management actions for cashiers', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Main' };
    render(<Variants />);
    await screen.findByText('ANK-M-BLK');

    expect(screen.queryByRole('button', { name: 'Add variant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adjust M / Black' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit M / Black' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deactivate M / Black' })).toBeNull();
  });
});

const baseCheckoutSettings = {
  businessType: 'fashion',
  enabledModules: ['pos', 'variants'],
  rolePermissions: {},
  vatEnabled: false,
  preventOverselling: true,
  allowDiscounts: false,
  requireCustomerOnSale: false,
};

function setupCheckout({ items = [], settings = baseCheckoutSettings } = {}) {
  mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
  mockSettings = settings;
  mockEnabledMethods = [{ id: 'cash', label: 'Cash' }];
  mockCart = {
    items,
    addItem: vi.fn(),
    removeItem: vi.fn(),
    updateQty: vi.fn(),
    clearCart: vi.fn().mockResolvedValue(true),
    subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    vatAmount: 0,
    vatRate: 16,
    discount: 0,
    setDiscount: vi.fn(),
    heldSales: [],
    holdCurrentSale: vi.fn(),
    resumeSale: vi.fn(),
    deleteHeldSale: vi.fn(),
    itemCount: items.length,
    grandTotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
  };
  api.get.mockImplementation((url) => {
    if (url === '/products') return Promise.resolve({ data: { products: PRODUCTS } });
    if (url === '/customers?limit=100') return Promise.resolve({ data: { customers: [] } });
    if (url === '/categories') return Promise.resolve({ data: [] });
    if (url === '/variants/product/p-dress') {
      return Promise.resolve({
        data: {
          variants: [
            { _id: 'v1', label: 'M / Black', sku: 'ANK-M-BLK', price: 2500, costPrice: 1200, stock: 3 },
            { _id: 'v2', label: 'XL / Navy', sku: 'ANK-XL-NVY', price: 2600, costPrice: 1250, stock: 0 },
          ],
        },
      });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.post.mockResolvedValue({
    data: { receiptNumber: 'SR-200', branch: 'Main', items: [], grandTotal: 2500, paymentMethod: 'cash' },
  });
}

describe('Checkout variant selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupCheckout();
  });

  it('opens the variant picker for products with variants and adds the chosen variant', async () => {
    render(<Checkout />);
    await screen.findByText('Ankara Dress');

    fireEvent.click(screen.getByText('Ankara Dress'));
    expect(await screen.findByText('Select variant — Ankara Dress')).toBeTruthy();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/variants/product/p-dress'));
    expect(screen.getByRole('button', { name: 'Select M / Black' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select XL / Navy' }).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Search variants'), { target: { value: 'navy' } });
    expect(screen.queryByRole('button', { name: 'Select M / Black' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search variants'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'Select M / Black' }));
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({
      _id: 'p-dress::v1',
      productId: 'p-dress',
      variantId: 'v1',
      variantLabel: 'M / Black',
      variantSku: 'ANK-M-BLK',
      name: 'Ankara Dress',
      price: 2500,
      costPrice: 1200,
      stock: 3,
    }));
  });

  it('adds products without variants directly', async () => {
    render(<Checkout />);
    await screen.findByText('Shopping Bag');

    fireEvent.click(screen.getByText('Shopping Bag'));
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p-bag' }));
    expect(screen.queryByText('Select variant — Ankara Dress')).toBeNull();
  });

  it('ignores variants when the variants module is disabled', async () => {
    setupCheckout({ settings: { ...baseCheckoutSettings, enabledModules: ['pos'] } });
    api.get.mockImplementation((url) => {
      if (url === '/products') return Promise.resolve({ data: { products: PRODUCTS } });
      if (url === '/customers?limit=100') return Promise.resolve({ data: { customers: [] } });
      if (url === '/categories') return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    render(<Checkout />);
    await screen.findByText('Ankara Dress');

    fireEvent.click(screen.getByText('Ankara Dress'));
    expect(mockCart.addItem).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p-dress' }));
    expect(api.get).not.toHaveBeenCalledWith('/variants/product/p-dress');
  });

  it('sends variantId and the variant price with the sale payload', async () => {
    setupCheckout({
      items: [{
        _id: 'p-dress::v1',
        productId: 'p-dress',
        variantId: 'v1',
        variantLabel: 'M / Black',
        name: 'Ankara Dress',
        price: 2500,
        costPrice: 1200,
        stock: 3,
        quantity: 1,
        hasVariants: true,
      }],
    });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Complete Sale' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/sales',
        expect.objectContaining({
          items: [{ productId: 'p-dress', quantity: 1, variantId: 'v1' }],
          paymentMethod: 'cash',
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sale completed'));
  });
});

describe('Purchases variant restock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettings = baseCheckoutSettings;
    api.get.mockImplementation((url) => {
      if (url === '/purchases') return Promise.resolve({ data: [] });
      if (url === '/suppliers') return Promise.resolve({ data: [{ _id: 's1', name: 'Nairobi Textiles' }] });
      if (url === '/products?limit=500') return Promise.resolve({ data: { products: PRODUCTS } });
      if (url === '/variants/product/p-dress') {
        return Promise.resolve({
          data: { variants: [{ _id: 'v1', label: 'M / Black', stock: 4, costPrice: 1250 }] },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  const openForm = async () => {
    render(<Purchases />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/purchases'));
    fireEvent.click(screen.getAllByRole('button', { name: /New Purchase/i })[0]);
    await screen.findByRole('button', { name: 'Save Purchase' });
  };

  it('requires a variant for received variant products before saving', async () => {
    await openForm();
    fireEvent.change(screen.getByDisplayValue('Select supplier'), { target: { value: 's1' } });
    fireEvent.change(screen.getByPlaceholderText('Search product'), { target: { value: 'Ankara Dress' } });
    const variantSelect = await screen.findByLabelText('Variant for Ankara Dress');

    fireEvent.click(screen.getByRole('button', { name: 'Save Purchase' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Select a variant for "Ankara Dress" before receiving stock.');
    });
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.change(variantSelect, { target: { value: 'v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Purchase' }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/purchases', expect.objectContaining({
        supplier: 's1',
        items: [expect.objectContaining({
          productId: 'p-dress',
          productName: 'Ankara Dress',
          variantId: 'v1',
          quantity: 1,
          quantityReceived: 1,
          unitCost: 1250,
        })],
      }));
    });
  });
});
