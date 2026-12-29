import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RestaurantOrders from '../pages/RestaurantOrders';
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
