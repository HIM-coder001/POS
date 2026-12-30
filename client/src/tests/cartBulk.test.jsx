import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { CartProvider, useCart } from '../context/CartContext';
import { buildBulkCartItem } from '../config/bulkUnits';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u-cash', role: 'cashier', branch: 'Main' } }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      preventOverselling: true,
      vatEnabled: false,
      businessType: 'hardware',
      enabledModules: ['bulk_units'],
    },
  }),
}));

const CEMENT = {
  _id: 'p-cement',
  name: 'Cement',
  unit: 'kg',
  price: 80,
  stock: 120,
  bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
};

let cart;

function Harness() {
  const value = useCart();
  useEffect(() => { cart = value; });
  return null;
}

describe('CartContext bulk units', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    cart = null;
  });

  it('enforces pack stock in base units and keeps pack quantities whole', async () => {
    render(<CartProvider><Harness /></CartProvider>);
    act(() => cart.addItem(buildBulkCartItem(CEMENT, 'Bag')));
    expect(cart.items[0].quantity).toBe(1);

    await act(async () => { await cart.updateQty('p-cement::unit:bag', 1.5); });
    expect(cart.items[0].quantity).toBe(1);

    await act(async () => { await cart.updateQty('p-cement::unit:bag', 3); });
    expect(toast.error).toHaveBeenCalledWith('Only 2 Bag in stock for "Cement"');
    expect(cart.items[0].quantity).toBe(1);

    await act(async () => { await cart.updateQty('p-cement::unit:bag', 2); });
    expect(cart.items[0].quantity).toBe(2);
    expect(cart.subtotal).toBe(7000);
  });

  it('allows fractional base quantities and checks stock in base units', async () => {
    render(<CartProvider><Harness /></CartProvider>);
    act(() => cart.addItem(buildBulkCartItem(CEMENT, '')));
    expect(cart.items[0]._id).toBe('p-cement');

    await act(async () => { await cart.updateQty('p-cement', 2.5); });
    expect(cart.items[0].quantity).toBe(2.5);
    expect(cart.subtotal).toBe(200);

    await act(async () => { await cart.updateQty('p-cement', 120.5); });
    expect(toast.error).toHaveBeenCalledWith('Only 120 kg in stock for "Cement"');
    expect(cart.items[0].quantity).toBe(2.5);

    await act(async () => { await cart.updateQty('p-cement', 0); });
    expect(cart.items[0].quantity).toBe(2.5);
  });

  it('keeps base and pack lines as separate cart entries', async () => {
    render(<CartProvider><Harness /></CartProvider>);
    act(() => cart.addItem(buildBulkCartItem(CEMENT, 'Bag')));
    act(() => cart.addItem(buildBulkCartItem(CEMENT, '')));
    expect(cart.items.map(item => item._id)).toEqual(['p-cement::unit:bag', 'p-cement']);
    expect(cart.subtotal).toBe(3580);
  });
});
