import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import RestaurantOrders from '../pages/RestaurantOrders';
import RestaurantMenu from '../pages/RestaurantMenu';
import KitchenDisplay from '../pages/KitchenDisplay';
import api from '../services/api';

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
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      name: 'Duka',
      requireCustomerOnSale: false,
      receiptShowTaxBreakdown: true,
      receiptShowDateTime: true,
      receiptShowServedBy: true,
    },
    enabledMethods: [
      { id: 'cash', label: 'Cash' },
      { id: 'card', label: 'Card' },
      { id: 'mpesa', label: 'M-Pesa' },
      { id: 'split', label: 'Split' },
    ],
  }),
}));

const MENU = [
  { _id: 'm1', name: 'Ugali', category: 'Mains', price: 100, available: true },
  { _id: 'm2', name: 'Soda', category: 'Drinks', price: 60, available: false },
];
const TABLES = [{ _id: 't1', name: 'T1', capacity: 4, status: 'available' }];

describe('RestaurantOrders page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/restaurant/orders') return Promise.resolve({ data: { orders: [] } });
      if (url === '/restaurant/menu') return Promise.resolve({ data: { items: MENU } });
      if (url === '/restaurant/tables') return Promise.resolve({ data: { tables: TABLES } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { _id: 'o1', orderNumber: 'ORD-00001' } });
    api.patch.mockResolvedValue({ data: { _id: 'o1', status: 'pending' } });
  });

  it('creates a dine-in order and sends it to the kitchen', async () => {
    render(<RestaurantOrders />);

    await screen.findByRole('button', { name: /Ugali/ });
    expect(screen.getByRole('button', { name: /Soda/ }).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Table'), { target: { value: 't1' } });
    fireEvent.click(screen.getByRole('button', { name: /Ugali/ }));
    fireEvent.change(screen.getByLabelText('Order note'), { target: { value: 'No salt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create & send to kitchen' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/restaurant/orders', {
        orderType: 'dine_in',
        tableId: 't1',
        items: [{ menuItemId: 'm1', quantity: 1 }],
        notes: 'No salt',
      });
    });
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/restaurant/orders/o1/status', { status: 'pending' });
    });
  });

  it('edits an open order then sends it to the kitchen', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/restaurant/orders') {
        return Promise.resolve({
          data: {
            orders: [{
              _id: 'o1',
              orderNumber: 'ORD-00001',
              orderType: 'dine_in',
              table: 't1',
              tableName: 'T1',
              status: 'open',
              total: 100,
              items: [{ menuItem: 'm1', name: 'Ugali', price: 100, quantity: 1, notes: '' }],
            }],
          },
        });
      }
      if (url === '/restaurant/menu') return Promise.resolve({ data: { items: MENU } });
      if (url === '/restaurant/tables') return Promise.resolve({ data: { tables: TABLES } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.put.mockResolvedValue({ data: { _id: 'o1', orderNumber: 'ORD-00001' } });

    render(<RestaurantOrders />);

    await screen.findByRole('button', { name: 'Edit order' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit order' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Ugali' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & send to kitchen' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/restaurant/orders/o1', {
        items: [{ menuItemId: 'm1', quantity: 2 }],
        notes: '',
      });
    });
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/restaurant/orders/o1/status', { status: 'pending' });
    });
  });

  it('settles a served order with cash and shows the receipt', async () => {
    const servedOrder = {
      _id: 'o1',
      orderNumber: 'ORD-00001',
      orderType: 'dine_in',
      table: 't1',
      tableName: 'T1',
      status: 'served',
      paymentStatus: 'unpaid',
      total: 200,
      items: [{ menuItem: 'm1', name: 'Ugali', price: 100, quantity: 2, subtotal: 200 }],
    };
    api.get.mockImplementation((url) => {
      if (url === '/restaurant/orders') return Promise.resolve({ data: { orders: [servedOrder] } });
      if (url === '/restaurant/menu') return Promise.resolve({ data: { items: MENU } });
      if (url === '/restaurant/tables') return Promise.resolve({ data: { tables: TABLES } });
      if (url === '/customers') return Promise.resolve({ data: { customers: [] } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({
      data: {
        order: { ...servedOrder, status: 'completed', paymentStatus: 'paid', paymentMethod: 'cash' },
        sale: {
          _id: 's1',
          receiptNumber: 'POS-00009',
          items: [{ _id: 'i1', name: 'Ugali', quantity: 2, subtotal: 200 }],
          subtotal: 200,
          vatAmount: 0,
          discount: 0,
          grandTotal: 200,
          paymentMethod: 'cash',
          cashierName: 'Waiter',
          branch: 'Main',
          createdAt: '2026-12-29T12:00:00.000Z',
        },
      },
    });

    render(<RestaurantOrders />);

    fireEvent.click(await screen.findByRole('button', { name: 'Collect payment' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Amount due')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Record Cash payment' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/restaurant/orders/o1/settle', { paymentMethod: 'cash' });
    });
    await screen.findAllByText('POS-00009');
  });

  it('starts an M-Pesa STK push for a served order', async () => {
    const servedOrder = {
      _id: 'o1',
      orderNumber: 'ORD-00001',
      orderType: 'dine_in',
      table: 't1',
      tableName: 'T1',
      status: 'served',
      paymentStatus: 'unpaid',
      total: 200,
      items: [{ menuItem: 'm1', name: 'Ugali', price: 100, quantity: 2, subtotal: 200 }],
    };
    api.get.mockImplementation((url) => {
      if (url === '/restaurant/orders') return Promise.resolve({ data: { orders: [servedOrder] } });
      if (url === '/restaurant/menu') return Promise.resolve({ data: { items: MENU } });
      if (url === '/restaurant/tables') return Promise.resolve({ data: { tables: TABLES } });
      if (url === '/customers') return Promise.resolve({ data: { customers: [] } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { checkoutRequestId: 'ws_CO_ui', success: true } });

    const { unmount } = render(<RestaurantOrders />);

    fireEvent.click(await screen.findByRole('button', { name: 'Collect payment' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'M-Pesa' }));
    fireEvent.change(screen.getByLabelText('M-Pesa phone'), { target: { value: '0712345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Send M-Pesa request/ }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/mpesa/stk-push',
        expect.objectContaining({
          phone: '0712345678',
          amount: 200,
          orderId: expect.stringMatching(/^RST-/),
          idempotencyKey: expect.any(String),
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    expect(await screen.findByText('Waiting for PIN')).toBeTruthy();
    unmount();
  });
});

describe('RestaurantMenu page', () => {
  const MENU_ITEM = {
    _id: 'm1',
    name: 'Chicken Stew',
    category: 'Mains',
    price: 400,
    description: 'Slow-cooked chicken',
    available: true,
    recipe: [{ product: 'p1', name: 'Chicken', unit: 'kg', quantity: 0.25 }],
  };
  const INGREDIENTS = [
    { _id: 'p1', name: 'Chicken', unit: 'kg', stock: 10 },
    { _id: 'p2', name: 'Cooking Oil', unit: 'litre', stock: 5 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/restaurant/menu') return Promise.resolve({ data: { items: [MENU_ITEM] } });
      if (url === '/restaurant/ingredients') return Promise.resolve({ data: { ingredients: INGREDIENTS } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.put.mockResolvedValue({ data: MENU_ITEM });
  });

  it('shows recipe ingredients and saves recipe changes', async () => {
    render(<RestaurantMenu />);

    expect(await screen.findByText(/0.25 kg Chicken/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Chicken Stew' }));
    await screen.findByRole('option', { name: /Cooking Oil/ });

    fireEvent.click(screen.getByRole('button', { name: 'Add ingredient' }));
    fireEvent.change(screen.getByLabelText('Ingredient 2'), { target: { value: 'p2' } });
    fireEvent.change(screen.getByLabelText('Quantity for ingredient 2'), { target: { value: '0.1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/restaurant/menu/m1', expect.objectContaining({
        recipe: [
          { productId: 'p1', quantity: 0.25 },
          { productId: 'p2', quantity: 0.1 },
        ],
      }));
    });
  });

  it('blocks saving a recipe row without an ingredient or positive quantity', async () => {
    render(<RestaurantMenu />);

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Chicken Stew' }));
    await screen.findByRole('option', { name: /Cooking Oil/ });
    fireEvent.click(screen.getByRole('button', { name: 'Add ingredient' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(api.put).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Select an ingredient for row 2');

    fireEvent.change(screen.getByLabelText('Ingredient 2'), { target: { value: 'p2' } });
    fireEvent.change(screen.getByLabelText('Quantity for ingredient 2'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(api.put).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Enter a quantity greater than 0 for ingredient 2');
  });
});

describe('KitchenDisplay page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves a new ticket to preparing and then to ready', async () => {
    let status = 'pending';
    api.get.mockImplementation(() => Promise.resolve({
      data: {
        orders: [{
          _id: 'o1',
          orderNumber: 'ORD-00001',
          orderType: 'dine_in',
          tableName: 'T1',
          status,
          sentAt: '2026-12-29T12:00:00Z',
          items: [{ menuItem: 'm1', name: 'Ugali', quantity: 2, notes: 'No salt' }],
        }],
      },
    }));
    api.patch.mockImplementation((url, body) => {
      status = body.status;
      return Promise.resolve({ data: { _id: 'o1', status } });
    });

    render(<KitchenDisplay />);

    await screen.findByText('ORD-00001');
    expect(screen.getByText(/No salt/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Start preparing' }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/restaurant/orders/o1/status', { status: 'preparing' });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Mark ready' }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/restaurant/orders/o1/status', { status: 'ready' });
    });
  });
});
