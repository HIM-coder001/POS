import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Wholesale from '../pages/Wholesale';
import Checkout from '../pages/Checkout';
import Customers from '../pages/Customers';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Wholesale',
  businessType: 'wholesale',
  enabledModules: ['pos', 'wholesale'],
  rolePermissions: {},
};
let mockEnabledMethods = [{ id: 'cash', label: 'Cash' }, { id: 'credit', label: 'Credit', icon: 'account_balance_wallet' }];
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

const OVERVIEW = {
  products: [
    {
      _id: 'p-1',
      name: 'Sugar 50kg',
      sku: 'GRO-001',
      price: 4200,
      stock: 20,
      hasVariants: false,
      wholesaleTiers: [{ minQuantity: 10, price: 4000 }, { minQuantity: 5, price: 4100 }],
    },
    {
      _id: 'p-2',
      name: 'Cooking Oil 20L',
      sku: 'GRO-002',
      price: 3200,
      stock: 8,
      hasVariants: false,
      wholesaleTiers: [],
    },
  ],
  accounts: [
    {
      _id: 'c-1',
      name: 'Jane Wanjiku',
      phone: '0711111111',
      isWholesale: true,
      creditLimit: 15000,
      creditBalance: 2000,
    },
    {
      _id: 'c-2',
      name: 'Kip Supermarket',
      phone: '0722222222',
      isWholesale: true,
      creditLimit: 50000,
      creditBalance: 0,
    },
  ],
  customers: [
    { _id: 'c-1', name: 'Jane Wanjiku', phone: '0711111111', isWholesale: true, creditLimit: 15000, creditBalance: 2000 },
    { _id: 'c-2', name: 'Kip Supermarket', phone: '0722222222', isWholesale: true, creditLimit: 50000, creditBalance: 0 },
    { _id: 'c-3', name: 'Walk-in Faith', phone: '0733333333', isWholesale: false, creditLimit: 0, creditBalance: 0 },
  ],
  stats: {
    tieredProducts: 1,
    creditAccounts: 2,
    creditOutstanding: 2000,
    creditLimit: 65000,
    creditAvailable: 63000,
  },
};

function mockOverviewLoad() {
  api.get.mockImplementation((url) => {
    if (url === '/wholesale/overview') return Promise.resolve({ data: OVERVIEW });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('Wholesale page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Wholesale',
      businessType: 'wholesale',
      enabledModules: ['pos', 'wholesale'],
      rolePermissions: {},
    };
    mockOverviewLoad();
  });

  it('renders KPIs, price tiers and filters products', async () => {
    render(<Wholesale />);

    await screen.findByText('Sugar 50kg');
    expect(api.get).toHaveBeenCalledWith('/wholesale/overview');
    expect(screen.getByText('Tiered products')).toBeTruthy();
    expect(screen.getAllByText('Credit accounts').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('KES 2,000.00')).toBeTruthy();
    expect(screen.getByText('KES 63,000.00')).toBeTruthy();
    expect(screen.getByText('2 of 2 shown')).toBeTruthy();
    expect(screen.getByText('5+ @ KES 4,100.00 · 10+ @ KES 4,000.00')).toBeTruthy();
    expect(screen.getByText('No wholesale tiers')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Price tiers' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.change(screen.getByLabelText('Search tiered products'), { target: { value: 'oil' } });
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    expect(screen.queryByText('Sugar 50kg')).toBeNull();
    expect(screen.getByText('Cooking Oil 20L')).toBeTruthy();
  });

  it('validates and saves edited price tiers', async () => {
    api.put.mockResolvedValue({ data: { message: 'Wholesale price tiers updated' } });
    render(<Wholesale />);
    await screen.findByText('Sugar 50kg');

    fireEvent.click(screen.getByRole('button', { name: 'Edit tiers for Sugar 50kg' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Edit price tiers — Sugar 50kg');
    expect(within(dialog).getByLabelText('Minimum quantity 1').value).toBe('5');
    expect(within(dialog).getByLabelText('Tier price 1').value).toBe('4100');
    expect(within(dialog).getByLabelText('Minimum quantity 2').value).toBe('10');
    expect(within(dialog).getByLabelText('Tier price 2').value).toBe('4000');

    fireEvent.change(within(dialog).getByLabelText('Minimum quantity 1'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save tiers' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Minimum quantity must be a whole number of at least 2'));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Minimum quantity 1'), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText('Minimum quantity 2'), { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save tiers' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Duplicate minimum quantities are not allowed'));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Minimum quantity 2'), { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add tier' }));
    fireEvent.change(within(dialog).getByLabelText('Minimum quantity 3'), { target: { value: '20' } });
    fireEvent.change(within(dialog).getByLabelText('Tier price 3'), { target: { value: '3900' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save tiers' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/wholesale/products/p-1/tiers', {
        tiers: [
          { minQuantity: 5, price: 4100 },
          { minQuantity: 10, price: 4000 },
          { minQuantity: 20, price: 3900 },
        ],
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Wholesale price tiers updated'));
    expect(api.get.mock.calls.filter(([url]) => url === '/wholesale/overview').length).toBeGreaterThanOrEqual(2);
  });

  it('adds a customer credit account', async () => {
    api.put.mockResolvedValue({ data: { message: 'Wholesale credit account updated' } });
    render(<Wholesale />);
    await screen.findByText('Sugar 50kg');

    fireEvent.click(screen.getByRole('tab', { name: 'Credit accounts' }));
    expect(await screen.findByText('Kip Supermarket')).toBeTruthy();
    expect(screen.getByText('of KES 65,000.00 in limits')).toBeTruthy();
    expect(screen.getByText('KES 13,000.00')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add credit account' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Select a customer'));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Customer'), { target: { value: 'c-3' } });
    fireEvent.change(within(dialog).getByLabelText('Credit limit (KES)'), { target: { value: '25000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/wholesale/customers/c-3/account', {
        isWholesale: true,
        creditLimit: 25000,
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Wholesale credit account updated'));
  });

  it('edits an account and records credit payments with validation', async () => {
    api.put.mockResolvedValue({ data: { message: 'Wholesale credit account updated' } });
    api.post.mockResolvedValue({ data: { message: 'Credit payment recorded' } });
    render(<Wholesale />);
    await screen.findByText('Sugar 50kg');

    fireEvent.click(screen.getByRole('tab', { name: 'Credit accounts' }));
    await screen.findByText('Kip Supermarket');

    expect(screen.getByRole('button', { name: 'Record payment for Kip Supermarket' }).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Edit account for Jane Wanjiku' }));
    let dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Edit credit account — Jane Wanjiku');
    fireEvent.click(within(dialog).getByLabelText('Wholesale credit customer'));
    fireEvent.change(within(dialog).getByLabelText('Credit limit (KES)'), { target: { value: '20000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save account' }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/wholesale/customers/c-1/account', {
        isWholesale: false,
        creditLimit: 20000,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Record payment for Jane Wanjiku' }));
    dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Record credit payment — Jane Wanjiku');
    expect(dialog.textContent).toContain('KES 2,000.00');

    fireEvent.change(within(dialog).getByLabelText('Payment amount (KES)'), { target: { value: '3000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Payment exceeds outstanding balance (KES 2000.00)'));
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Payment amount (KES)'), { target: { value: '500' } });
    fireEvent.change(within(dialog).getByLabelText('Note (optional)'), { target: { value: 'M-Pesa ref QWE' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/wholesale/customers/c-1/payment', {
        amount: 500,
        note: 'M-Pesa ref QWE',
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Credit payment recorded'));
  });

  it('hides management actions for cashiers', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Main' };
    render(<Wholesale />);
    await screen.findByText('Sugar 50kg');

    expect(screen.queryByRole('button', { name: 'Edit tiers for Sugar 50kg' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Credit accounts' }));
    await screen.findByText('Kip Supermarket');
    expect(screen.queryByRole('button', { name: 'Add credit account' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record payment for Jane Wanjiku' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit account for Jane Wanjiku' })).toBeNull();
  });

  it('shows an error banner when overview loading fails', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 503, data: { message: 'Wholesale service unavailable' } } });
    render(<Wholesale />);
    expect(await screen.findByText('Wholesale service unavailable')).toBeTruthy();
  });
});

const baseWholesaleSettings = {
  name: 'Duka Wholesale',
  businessType: 'wholesale',
  enabledModules: ['pos', 'wholesale'],
  rolePermissions: {},
  vatEnabled: false,
  preventOverselling: false,
  allowDiscounts: false,
  requireCustomerOnSale: false,
};

function setupCheckout({ customers = OVERVIEW.customers, items, settings = baseWholesaleSettings } = {}) {
  mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
  mockSettings = settings;
  mockEnabledMethods = [
    { id: 'cash', label: 'Cash', icon: 'payments' },
    { id: 'credit', label: 'Credit', icon: 'account_balance_wallet' },
  ];
  const subtotal = (items || []).reduce((sum, item) => {
    const bestTier = [...(item.wholesaleTiers || [])]
      .filter((tier) => tier.minQuantity <= item.quantity)
      .sort((a, b) => b.minQuantity - a.minQuantity)[0];
    return sum + (bestTier ? bestTier.price : item.price) * item.quantity;
  }, 0);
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
    itemCount: (items || []).length,
    grandTotal: subtotal,
  };
  api.get.mockImplementation((url) => {
    if (url === '/products') return Promise.resolve({ data: { products: [] } });
    if (url === '/customers?limit=100') return Promise.resolve({ data: { customers } });
    if (url === '/categories') return Promise.resolve({ data: [] });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.post.mockResolvedValue({
    data: {
      receiptNumber: 'WR-100',
      branch: 'Main',
      items: [],
      grandTotal: subtotal,
      paymentMethod: 'credit',
    },
  });
}

const SUGAR_CART_ITEM = {
  _id: 'p-1',
  productId: 'p-1',
  name: 'Sugar 50kg',
  price: 4200,
  quantity: 6,
  stock: 20,
  wholesaleTiers: [{ minQuantity: 5, price: 4100 }, { minQuantity: 10, price: 4000 }],
};

async function selectCheckoutCustomer(search, name) {
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/customers?limit=100'));
  fireEvent.change(screen.getByPlaceholderText('Link customer...'), { target: { value: search } });
  fireEvent.click(await screen.findByText(name));
}

describe('Checkout wholesale pricing and credit sales', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows tier unit prices, savings and wholesale line totals in the cart', async () => {
    setupCheckout({ items: [SUGAR_CART_ITEM] });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    const badge = screen.getByTestId('wholesale-tier-badge');
    expect(badge.textContent).toBe('5+ wholesale');
    expect(screen.getByText('KES 4,100.00')).toBeTruthy();
    expect(screen.getByText('KES 4,200.00')).toBeTruthy();
    expect(screen.getAllByText('KES 24,600.00').length).toBeGreaterThanOrEqual(1);
  });

  it('blocks a credit sale when the selected customer lacks available credit', async () => {
    setupCheckout({ items: [SUGAR_CART_ITEM] });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));
    await selectCheckoutCustomer('jane', 'Jane Wanjiku');

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Credit/ }));

    const panel = await screen.findByTestId('credit-sale-panel');
    expect(panel.textContent).toContain('Jane Wanjiku');
    expect(panel.textContent).toContain('KES 15,000.00');
    expect(panel.textContent).toContain('KES 2,000.00');
    expect(panel.textContent).toContain('KES 13,000.00');
    expect(within(panel).getByRole('alert').textContent)
      .toBe('Insufficient credit for Jane Wanjiku. Available: KES 13000.00');
    expect(screen.getByRole('button', { name: 'Complete Sale' }).disabled).toBe(true);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('requires a wholesale customer before a credit sale', async () => {
    setupCheckout({ items: [SUGAR_CART_ITEM] });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Credit/ }));
    const panel = await screen.findByTestId('credit-sale-panel');
    expect(within(panel).getByRole('alert').textContent)
      .toBe('Select a wholesale customer for a credit sale.');
    expect(screen.getByRole('button', { name: 'Complete Sale' }).disabled).toBe(true);
  });

  it('blocks a non-wholesale customer from a credit sale', async () => {
    setupCheckout({
      customers: [
        { _id: 'c-3', name: 'Walk-in Faith', phone: '0733333333', isWholesale: false, creditLimit: 0, creditBalance: 0 },
      ],
      items: [SUGAR_CART_ITEM],
    });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));
    await selectCheckoutCustomer('faith', 'Walk-in Faith');

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Credit/ }));
    const panel = await screen.findByTestId('credit-sale-panel');
    expect(within(panel).getByRole('alert').textContent)
      .toBe('Walk-in Faith is not a wholesale credit customer.');
    expect(screen.getByRole('button', { name: 'Complete Sale' }).disabled).toBe(true);
  });

  it('completes a credit sale when the wholesale account has available credit', async () => {
    setupCheckout({
      customers: [
        { _id: 'c-2', name: 'Kip Supermarket', phone: '0722222222', isWholesale: true, creditLimit: 50000, creditBalance: 0 },
      ],
      items: [SUGAR_CART_ITEM],
    });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));
    await selectCheckoutCustomer('kip', 'Kip Supermarket');

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Credit/ }));
    const panel = await screen.findByTestId('credit-sale-panel');
    expect(within(panel).queryByRole('alert')).toBeNull();
    expect(panel.textContent).toContain('Kip Supermarket');
    expect(panel.textContent).toContain('Balance after sale');
    expect(panel.textContent).toContain('KES 24,600.00');
    expect(panel.textContent).toContain('KES 50,000.00');

    const completeButton = screen.getByRole('button', { name: 'Complete Sale' });
    expect(completeButton.disabled).toBe(false);
    fireEvent.click(completeButton);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/sales',
        expect.objectContaining({
          items: [{ productId: 'p-1', quantity: 6 }],
          paymentMethod: 'credit',
          customerId: 'c-2',
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sale completed'));
  });
});

describe('Customers wholesale account fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Wholesale',
      businessType: 'wholesale',
      enabledModules: ['pos', 'wholesale'],
      rolePermissions: {},
    };
    api.get.mockImplementation((url) => {
      if (url === '/customers') {
        return Promise.resolve({
          data: {
            customers: [
              {
                _id: 'c-1',
                name: 'Jane Wanjiku',
                phone: '0711111111',
                tier: 'Gold',
                totalSpend: 10000,
                totalVisits: 3,
                isWholesale: true,
              },
            ],
            total: 1,
            pages: 1,
          },
        });
      }
      if (url === '/customers/c-1') {
        return Promise.resolve({
          data: {
            _id: 'c-1',
            name: 'Jane Wanjiku',
            phone: '0711111111',
            tier: 'Gold',
            totalSpend: 10000,
            totalVisits: 3,
            isWholesale: true,
            creditLimit: 15000,
            creditBalance: 2000,
            purchaseHistory: [],
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { _id: 'c-new', name: 'Trade Buyers' } });
  });

  it('shows wholesale details and submits the wholesale flag with credit limit', async () => {
    render(<Customers />);
    const row = await screen.findByText('Jane Wanjiku');
    expect(screen.getByText('Wholesale')).toBeTruthy();

    fireEvent.click(row.closest('button'));
    const detail = await screen.findByTestId('customer-wholesale');
    expect(detail.textContent).toContain('KES 15,000');
    expect(detail.textContent).toContain('KES 2,000');
    expect(detail.textContent).toContain('KES 13,000');

    fireEvent.click(screen.getByRole('button', { name: /Add Customer/ }));
    const modal = screen.getByText('New Customer').closest('.fixed');
    const textInputs = modal.querySelectorAll('input[type="text"], input:not([type])');
    fireEvent.change(textInputs[0], { target: { value: 'Trade Buyers' } });
    fireEvent.change(within(modal).getByPlaceholderText('+254 7XX XXX XXX'), { target: { value: '0744444444' } });
    fireEvent.click(within(modal).getByLabelText('Wholesale customer'));
    const creditLimitLabel = within(modal).getByText('Credit limit (KES)');
    fireEvent.change(creditLimitLabel.parentElement.querySelector('input'), { target: { value: '25000' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Add Customer' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/customers', expect.objectContaining({
        name: 'Trade Buyers',
        phone: '0744444444',
        isWholesale: true,
        creditLimit: 25000,
      }));
    });
  });
});
