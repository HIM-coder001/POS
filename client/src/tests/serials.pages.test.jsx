import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Serials from '../pages/Serials';
import Checkout from '../pages/Checkout';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
let mockSettings = {
  name: 'Duka Electronics',
  businessType: 'electronics',
  enabledModules: ['pos', 'serials'],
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

const SERIALS = [
  {
    _id: 'se-1',
    serial: 'IMEI-IN-1',
    productName: 'Galaxy A15',
    sku: 'GAL-A15',
    status: 'in_stock',
    warrantyStatus: null,
    warrantyEnd: null,
    warrantyDaysLeft: null,
    warrantyMonths: 0,
    costPrice: 15000,
    receivedAt: '2026-12-01T00:00:00.000Z',
    receivedByName: 'Clerk',
    history: [
      { status: 'in_stock', at: '2026-12-01T00:00:00.000Z', reference: 'PO-1', note: 'Received', byName: 'Clerk' },
    ],
  },
  {
    _id: 'se-2',
    serial: 'IMEI-SOLD-1',
    productName: 'iPhone 13',
    sku: 'IP13',
    status: 'sold',
    warrantyStatus: 'active',
    warrantyEnd: '2027-06-15T00:00:00.000Z',
    warrantyDaysLeft: 167,
    warrantyMonths: 12,
    costPrice: 70000,
    receivedAt: '2026-05-20T00:00:00.000Z',
    receivedByName: 'Clerk',
    receiptNumber: 'RCP-900',
    customerName: 'Jane Wanjiku',
    soldByName: 'Admin',
    history: [
      { status: 'in_stock', at: '2026-05-20T00:00:00.000Z', note: 'Received', byName: 'Clerk' },
      { status: 'sold', at: '2026-06-15T00:00:00.000Z', reference: 'RCP-900', note: 'Sold', byName: 'Admin' },
    ],
  },
];

const COUNTS = {
  total: 2,
  in_stock: 1,
  sold: 1,
  written_off: 0,
  warranty_active: 1,
  warranty_expiring_soon: 0,
  warranty_expired: 0,
};

const PRODUCTS = [
  { _id: 'p-phone', name: 'Galaxy A15', stock: 5, trackSerials: true },
  { _id: 'p-case', name: 'Phone Case', stock: 20, trackSerials: false },
];

function mockSerialLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/serials') return Promise.resolve({ data: { serials: SERIALS, total: 2, counts: COUNTS } });
    if (url === '/products') return Promise.resolve({ data: { products: PRODUCTS } });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('Serials page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
    mockSettings = {
      name: 'Duka Electronics',
      businessType: 'electronics',
      enabledModules: ['pos', 'serials'],
      rolePermissions: {},
    };
    mockSerialLoads();
  });

  it('renders KPIs, serial rows, warranty cover and sale details', async () => {
    render(<Serials />);

    const inStockRow = (await screen.findByText('IMEI-IN-1')).closest('tr');
    const soldRow = screen.getByText('IMEI-SOLD-1').closest('tr');
    expect(api.get).toHaveBeenCalledWith('/serials');
    expect(screen.getAllByText('In stock').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Warranty expiring soon')).toBeTruthy();
    expect(screen.getByText('Warranty expired')).toBeTruthy();
    expect(screen.getByText('2 of 2 shown')).toBeTruthy();

    expect(inStockRow.textContent).toContain('Galaxy A15');
    expect(inStockRow.textContent).toContain('GAL-A15');
    expect(inStockRow.textContent).toContain('Not sold');
    expect(soldRow.textContent).toContain('iPhone 13');
    expect(soldRow.textContent).toContain('Active');
    expect(soldRow.textContent).toContain('15 Jun 2027');
    expect(soldRow.textContent).toContain('167d left');
    expect(soldRow.textContent).toContain('RCP-900');
    expect(soldRow.textContent).toContain('Jane Wanjiku');
  });

  it('filters serials by status, warranty and search text', async () => {
    render(<Serials />);
    await screen.findByText('IMEI-IN-1');

    fireEvent.change(screen.getByLabelText('Serial status filter'), { target: { value: 'sold' } });
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    expect(screen.queryByText('IMEI-IN-1')).toBeNull();
    expect(screen.getByText('IMEI-SOLD-1')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Warranty filter'), { target: { value: 'expired' } });
    expect(screen.getByText('0 of 2 shown')).toBeTruthy();
    expect(screen.getByText('Try a different filter or search term.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Serial status filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Warranty filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Search serials'), { target: { value: 'jane' } });
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    expect(screen.getByText('IMEI-SOLD-1')).toBeTruthy();
    expect(screen.queryByText('IMEI-IN-1')).toBeNull();
  });

  it('receives serials through the modal and posts the normalized payload', async () => {
    api.post.mockResolvedValue({ data: { message: '2 serial unit(s) received' } });
    render(<Serials />);
    await screen.findByText('IMEI-IN-1');

    fireEvent.click(screen.getByRole('button', { name: 'Receive serials' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole('option', { name: /Galaxy A15/ })).toBeTruthy();
    });
    expect(within(dialog).queryByRole('option', { name: /Phone Case/ })).toBeNull();

    fireEvent.change(within(dialog).getByLabelText('Product'), { target: { value: 'p-phone' } });
    fireEvent.change(within(dialog).getByLabelText('Serial numbers'), { target: { value: 'imei-900, imei-901' } });
    fireEvent.change(within(dialog).getByLabelText('Unit cost (KES, optional)'), { target: { value: '14000' } });
    fireEvent.change(within(dialog).getByLabelText('Warranty (months, optional)'), { target: { value: '12' } });
    fireEvent.change(within(dialog).getByLabelText('Purchase reference (optional)'), { target: { value: 'INV-2041' } });
    fireEvent.change(within(dialog).getByLabelText('Note (optional)'), { target: { value: 'Delivery' } });
    expect(within(dialog).getByText(/2 serials detected/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Receive serials' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/serials/receive', {
        productId: 'p-phone',
        serials: ['IMEI-900', 'IMEI-901'],
        costPrice: 14000,
        warrantyMonths: 12,
        purchaseReference: 'INV-2041',
        note: 'Delivery',
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 serial unit(s) received'));
    expect(api.get.mock.calls.filter(([url]) => url === '/serials').length).toBeGreaterThanOrEqual(2);
  });

  it('rejects duplicate serials before posting', async () => {
    render(<Serials />);
    await screen.findByText('IMEI-IN-1');

    fireEvent.click(screen.getByRole('button', { name: 'Receive serials' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole('option', { name: /Galaxy A15/ })).toBeTruthy();
    });

    fireEvent.change(within(dialog).getByLabelText('Product'), { target: { value: 'p-phone' } });
    fireEvent.change(within(dialog).getByLabelText('Serial numbers'), { target: { value: 'A1, a1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Receive serials' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Duplicate serial numbers: A1'));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('writes off an in-stock unit with a reason', async () => {
    api.post.mockResolvedValue({ data: { message: 'Serial unit written off' } });
    render(<Serials />);
    await screen.findByText('IMEI-IN-1');

    fireEvent.click(screen.getByRole('button', { name: 'Write off IMEI-IN-1' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'Damaged screen' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Write off unit' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/serials/se-1/write-off', { reason: 'Damaged screen' });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Serial unit written off'));
  });

  it('shows the unit detail modal with history', async () => {
    render(<Serials />);
    await screen.findByText('IMEI-SOLD-1');

    fireEvent.click(screen.getByRole('button', { name: 'View IMEI-SOLD-1' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('iPhone 13');
    expect(dialog.textContent).toContain('RCP-900');
    expect(dialog.textContent).toContain('Jane Wanjiku');
    expect(dialog.textContent).toContain('KES 70,000.00');
    expect(dialog.textContent).toContain('12 months');
    expect(dialog.textContent).toContain('Sold · RCP-900');
    expect(dialog.textContent).toContain('Received');
  });

  it('hides management actions for cashiers', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Main' };
    render(<Serials />);
    await screen.findByText('IMEI-IN-1');

    expect(screen.queryByRole('button', { name: 'Receive serials' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write off IMEI-IN-1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'View IMEI-IN-1' })).toBeTruthy();
  });
});

const baseCheckoutSettings = {
  businessType: 'electronics',
  enabledModules: ['pos', 'serials'],
  rolePermissions: {},
  vatEnabled: false,
  preventOverselling: false,
  allowDiscounts: false,
  requireCustomerOnSale: false,
};

function setupCheckout({ items, settings = baseCheckoutSettings } = {}) {
  mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' };
  mockSettings = settings;
  mockEnabledMethods = [{ id: 'cash', label: 'Cash' }];
  mockCart = {
    items,
    addItem: vi.fn(),
    removeItem: vi.fn(),
    updateQty: vi.fn(),
    clearCart: vi.fn().mockResolvedValue(true),
    subtotal: 20000,
    vatAmount: 0,
    vatRate: 16,
    discount: 0,
    setDiscount: vi.fn(),
    heldSales: [],
    holdCurrentSale: vi.fn(),
    resumeSale: vi.fn(),
    deleteHeldSale: vi.fn(),
    itemCount: items.length,
    grandTotal: 20000,
  };
  api.get.mockImplementation((url) => {
    if (url === '/products') return Promise.resolve({ data: { products: [] } });
    if (url === '/customers?limit=100') return Promise.resolve({ data: { customers: [] } });
    if (url === '/categories') return Promise.resolve({ data: [] });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.post.mockResolvedValue({
    data: { receiptNumber: 'SR-100', branch: 'Main', items: [], grandTotal: 20000, paymentMethod: 'cash' },
  });
}

describe('Checkout serial capture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupCheckout({
      items: [{ _id: 'p-phone', name: 'Galaxy A15', price: 20000, quantity: 1, stock: 5, trackSerials: true }],
    });
  });

  it('requires a serial per tracked unit and sends serials with the sale', async () => {
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    expect(await screen.findByTestId('serial-capture-card')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Sale' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Select 1 serial number(s) for "Galaxy A15" (0 added).');
    });
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Serial number for Galaxy A15'), { target: { value: ' imei-111 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('IMEI-111')).toBeTruthy();
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.getByText(/1\/1 serial\(s\) added/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Sale' }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/sales',
        expect.objectContaining({
          items: [{ productId: 'p-phone', quantity: 1, serials: ['IMEI-111'] }],
          paymentMethod: 'cash',
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    const [, payload, config] = api.post.mock.calls[0];
    expect(config.headers['Idempotency-Key']).toBe(payload.idempotencyKey);
    await waitFor(() => expect(mockCart.clearCart).toHaveBeenCalledWith(true));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sale completed'));
  });

  it('validates multiple units, rejects duplicates and tracks chip removal', async () => {
    setupCheckout({
      items: [{ _id: 'p-phone', name: 'Galaxy A15', price: 20000, quantity: 2, stock: 5, trackSerials: true }],
    });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    await screen.findByLabelText('Serial number for Galaxy A15');

    const addSerial = (value) => {
      fireEvent.change(screen.getByLabelText('Serial number for Galaxy A15'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    };
    addSerial('imei-1');
    addSerial('imei-1');

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Serial IMEI-1 is already added for "Galaxy A15".');
    });
    addSerial('imei-2');
    expect(screen.getByText(/2\/2 serial\(s\) added/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove IMEI-2' }));
    expect(screen.getByText('Select 2 serial number(s) for "Galaxy A15" (1 added).')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Sale' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Select 2 serial number(s) for "Galaxy A15" (1 added).');
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('skips serial capture when the serials module is disabled', async () => {
    setupCheckout({
      items: [{ _id: 'p-phone', name: 'Galaxy A15', price: 20000, quantity: 1, stock: 5, trackSerials: true }],
      settings: { ...baseCheckoutSettings, enabledModules: ['pos'] },
    });
    render(<Checkout />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/products', expect.any(Object)));

    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));
    expect(screen.queryByTestId('serial-capture-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Sale' }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/sales',
        expect.objectContaining({ items: [{ productId: 'p-phone', quantity: 1 }] }),
        expect.any(Object)
      );
    });
  });
});
