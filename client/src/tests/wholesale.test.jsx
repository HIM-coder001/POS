import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  WHOLESALE_TABS,
  creditAvailable,
  creditSaleIssue,
  formatKes,
  normalizeWholesaleTiers,
  resolveWholesaleTier,
  tierSummary,
  wholesaleUnitPrice,
} from '../config/wholesale';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import ReceiptModal from '../components/checkout/ReceiptModal';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('wholesale config', () => {
  it('normalizes tiers by filtering invalid entries, deduping and sorting', () => {
    expect(normalizeWholesaleTiers([
      { minQuantity: 10, price: 1500 },
      { minQuantity: 1, price: 1900 },
      { minQuantity: 5, price: 1700.555 },
      { minQuantity: 5, price: 1800 },
      { minQuantity: 12.9, price: -1 },
      null,
    ])).toEqual([
      { minQuantity: 5, price: 1800 },
      { minQuantity: 10, price: 1500 },
    ]);
    expect(normalizeWholesaleTiers(null)).toEqual([]);
  });

  it('resolves the highest qualifying tier and exposes wholesale unit prices', () => {
    const tiers = [{ minQuantity: 5, price: 1800 }, { minQuantity: 10, price: 1600 }];

    expect(resolveWholesaleTier(2000, tiers, 4)).toBeNull();
    const match = resolveWholesaleTier(2000, tiers, 12);
    expect(match.price).toBe(1600);
    expect(match.tier).toEqual({ minQuantity: 10, price: 1600, basePrice: 2000 });

    expect(wholesaleUnitPrice({ price: 2000, quantity: 6, wholesaleTiers: tiers }, true)).toEqual({
      unitPrice: 1800,
      tier: { minQuantity: 5, price: 1800, basePrice: 2000 },
    });
    expect(wholesaleUnitPrice({ price: 2000, quantity: 6, wholesaleTiers: tiers }, false)).toEqual({
      unitPrice: 2000,
      tier: null,
    });
    expect(wholesaleUnitPrice({ price: 2000, quantity: 2, wholesaleTiers: tiers }, true)).toEqual({
      unitPrice: 2000,
      tier: null,
    });
  });

  it('calculates available credit and flags credit sale issues', () => {
    const customer = {
      name: 'Jane Wanjiku',
      isWholesale: true,
      creditLimit: 15000,
      creditBalance: 2000,
    };

    expect(creditAvailable(customer)).toBe(13000);
    expect(creditAvailable(null)).toBe(0);
    expect(creditSaleIssue(customer, 10800)).toBeNull();

    expect(creditSaleIssue(null, 1000)).toBe('Select a wholesale customer for a credit sale.');
    expect(creditSaleIssue({ ...customer, isWholesale: false }, 1000))
      .toBe('Jane Wanjiku is not a wholesale credit customer.');
    expect(creditSaleIssue({ ...customer, creditLimit: 0 }, 1000))
      .toBe('Jane Wanjiku does not have a credit limit.');
    expect(creditSaleIssue(customer, 13001))
      .toBe('Insufficient credit for Jane Wanjiku. Available: KES 13000.00');
    expect(creditSaleIssue({ ...customer, creditLimit: 500, creditBalance: 800 }, 100))
      .toBe('Insufficient credit for Jane Wanjiku. Available: KES 0.00');
  });

  it('formats tier summaries and exposes wholesale metadata', () => {
    expect(WHOLESALE_TABS.map((tab) => tab.id)).toEqual(['tiers', 'credit']);
    expect(formatKes(1800)).toBe('KES 1,800.00');
    expect(tierSummary([])).toBe('No wholesale tiers');
    expect(tierSummary([{ minQuantity: 10, price: 1600 }, { minQuantity: 5, price: 1800 }]))
      .toBe('5+ @ KES 1,800.00 · 10+ @ KES 1,600.00');
  });

  it('grants wholesale_manage to admins and managers and enables wholesale for the profile', () => {
    expect(ROLE_DEFAULTS.admin).toContain('wholesale_manage');
    expect(ROLE_DEFAULTS.manager).toContain('wholesale_manage');
    expect(ROLE_DEFAULTS.cashier).not.toContain('wholesale_manage');
    expect(normalizeEnabledModules('wholesale', undefined)).toContain('wholesale');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('wholesale');
    expect(normalizeEnabledModules('general_retail', ['pos', 'wholesale'])).toContain('wholesale');
  });
});

describe('wholesale route guard', () => {
  afterEach(() => vi.restoreAllMocks());

  const mockSession = ({ user, businessType, enabledModules }) => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({ isAuthenticated: true, user });
    vi.spyOn(SettingsContext, 'useSettings').mockReturnValue({
      settings: { subscriptionStatus: 'active', businessType, enabledModules },
      enabledMethods: [],
      loaded: true,
      refreshSettings: vi.fn(),
      setSettings: vi.fn(),
    });
  };

  const renderGuard = () => render(
    <MemoryRouter initialEntries={['/wholesale']}>
      <Routes>
        <Route
          path="/wholesale"
          element={(
            <ProtectedRoute permission="wholesale_manage" module="wholesale">
              <div data-testid="wholesale">wholesale</div>
            </ProtectedRoute>
          )}
        />
        <Route path="/dashboard" element={<div data-testid="dashboard">dashboard</div>} />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
      </Routes>
    </MemoryRouter>
  );

  it('allows an admin into wholesale pricing when the module is enabled', () => {
    mockSession({
      user: { _id: 'u1', name: 'Admin', role: 'admin', setupComplete: true },
      businessType: 'wholesale',
      enabledModules: ['pos', 'wholesale'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(getByTestId('wholesale')).toBeTruthy();
    expect(queryByTestId('checkout')).toBeNull();
  });

  it('allows a manager into wholesale pricing when the module is enabled', () => {
    mockSession({
      user: { _id: 'u2', name: 'Manager', role: 'manager', setupComplete: true },
      businessType: 'general_retail',
      enabledModules: ['pos', 'wholesale'],
    });

    const { getByTestId } = renderGuard();
    expect(getByTestId('wholesale')).toBeTruthy();
  });

  it('blocks a cashier without wholesale_manage', () => {
    mockSession({
      user: { _id: 'u3', name: 'Cash', role: 'cashier', setupComplete: true },
      businessType: 'wholesale',
      enabledModules: ['pos', 'wholesale'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('wholesale')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('blocks wholesale pricing when the module is disabled', () => {
    mockSession({
      user: { _id: 'u4', name: 'Admin', role: 'admin', setupComplete: true },
      businessType: 'general_retail',
      enabledModules: ['pos'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('wholesale')).toBeNull();
    expect(getByTestId('dashboard')).toBeTruthy();
  });
});

describe('ReceiptModal credit account block', () => {
  it('prints credit sale account balances when present', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'WR-900',
          branch: 'Main',
          items: [{ _id: 'i1', name: 'Sugar 50kg', quantity: 6, subtotal: 10800 }],
          grandTotal: 10800,
          paymentMethod: 'credit',
          createdAt: '2026-12-30T10:00:00.000Z',
          creditSale: {
            customerName: 'Jane Wanjiku',
            amount: 10800,
            balanceBefore: 2000,
            balanceAfter: 12800,
            creditLimit: 15000,
          },
        }}
        settings={{ name: 'Duka Wholesale' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    const block = screen.getByTestId('receipt-credit-sale');
    expect(block.textContent).toContain('Jane Wanjiku');
    expect(block.textContent).toContain('KES 10,800');
    expect(block.textContent).toContain('KES 2,000');
    expect(block.textContent).toContain('KES 12,800');
    expect(block.textContent).toContain('KES 15,000');
  });

  it('omits the credit block for non-credit sales', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'WR-901',
          branch: 'Main',
          items: [{ _id: 'i1', name: 'Sugar 50kg', quantity: 1, subtotal: 2000 }],
          grandTotal: 2000,
          paymentMethod: 'cash',
          createdAt: '2026-12-30T10:00:00.000Z',
        }}
        settings={{ name: 'Duka Wholesale' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    expect(screen.queryByTestId('receipt-credit-sale')).toBeNull();
  });
});
