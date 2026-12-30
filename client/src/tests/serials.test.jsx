import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  SERIAL_FILTERS,
  SERIAL_STATUS_META,
  WARRANTY_FILTERS,
  WARRANTY_STATUS_META,
  formatKes,
  formatSerialDate,
  normalizeSerial,
  parseSerialInput,
  warrantyLabel,
} from '../config/serials';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import ReceiptModal from '../components/checkout/ReceiptModal';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('serials config', () => {
  it('normalizes and parses serial number input', () => {
    expect(normalizeSerial('  imei-356789012345678 ')).toBe('IMEI-356789012345678');
    expect(normalizeSerial(null)).toBe('');

    const parsed = parseSerialInput('imei-1, imei-2\nIMEI-1; imei-3');
    expect(parsed.serials).toEqual(['IMEI-1', 'IMEI-2', 'IMEI-3']);
    expect(parsed.duplicates).toEqual(['IMEI-1']);

    expect(parseSerialInput('   ')).toEqual({ serials: [], duplicates: [] });
  });

  it('formats dates, money and warranty labels', () => {
    expect(formatSerialDate('2027-12-30T00:00:00.000Z')).toBe('30 Dec 2027');
    expect(formatSerialDate('not-a-date')).toBe('—');
    expect(formatSerialDate(null)).toBe('—');
    expect(formatKes(1250)).toBe('KES 1,250.00');
    expect(warrantyLabel(null)).toBe('—');
    expect(warrantyLabel('abc')).toBe('—');
    expect(warrantyLabel(-3)).toBe('3d overdue');
    expect(warrantyLabel(0)).toBe('Ends today');
    expect(warrantyLabel(12)).toBe('12d left');
  });

  it('defines serial, warranty and filter metadata', () => {
    expect(Object.keys(SERIAL_STATUS_META)).toEqual(['in_stock', 'sold', 'written_off']);
    expect(Object.keys(WARRANTY_STATUS_META)).toEqual(['active', 'expiring_soon', 'expired', 'none']);
    expect(SERIAL_FILTERS.map((option) => option.value)).toEqual(['all', 'in_stock', 'sold', 'written_off']);
    expect(WARRANTY_FILTERS.map((option) => option.value)).toEqual(['all', 'active', 'expiring_soon', 'expired', 'none']);
  });

  it('grants serials_manage to inventory clerks and enables serials for electronics', () => {
    expect(ROLE_DEFAULTS.inventory_clerk).toContain('serials_manage');
    expect(ROLE_DEFAULTS.cashier).not.toContain('serials_manage');
    expect(ROLE_DEFAULTS.admin).toContain('serials_manage');
    expect(normalizeEnabledModules('electronics', undefined)).toContain('serials');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('serials');
    expect(normalizeEnabledModules('general_retail', ['pos', 'serials'])).toContain('serials');
  });
});

describe('serials route guard', () => {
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
    <MemoryRouter initialEntries={['/serials']}>
      <Routes>
        <Route
          path="/serials"
          element={(
            <ProtectedRoute permission="serials_manage" module="serials">
              <div data-testid="serials">serials</div>
            </ProtectedRoute>
          )}
        />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        <Route path="/profile" element={<div data-testid="profile">profile</div>} />
      </Routes>
    </MemoryRouter>
  );

  it('allows an inventory clerk into the serial registry when serials are enabled', () => {
    mockSession({
      user: { _id: 'u1', name: 'Clerk', role: 'inventory_clerk', setupComplete: true },
      businessType: 'electronics',
      enabledModules: ['pos', 'serials'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(getByTestId('serials')).toBeTruthy();
    expect(queryByTestId('checkout')).toBeNull();
  });

  it('blocks a cashier without serials_manage', () => {
    mockSession({
      user: { _id: 'u2', name: 'Cash', role: 'cashier', setupComplete: true },
      businessType: 'electronics',
      enabledModules: ['pos', 'serials'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('serials')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('blocks the serial registry when the serials module is disabled', () => {
    mockSession({
      user: { _id: 'u3', name: 'Clerk', role: 'inventory_clerk', setupComplete: true },
      businessType: 'general_retail',
      enabledModules: ['pos'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('serials')).toBeNull();
    expect(getByTestId('profile')).toBeTruthy();
  });
});

describe('ReceiptModal serial block', () => {
  it('prints sold serial numbers and warranty end dates', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'SR-501',
          branch: 'Main',
          items: [
            {
              _id: 'i1',
              name: 'Galaxy A15',
              quantity: 1,
              subtotal: 20000,
              serials: [{ serial: 'IMEI-111', warrantyEnd: '2027-12-30T00:00:00.000Z' }],
            },
            { _id: 'i2', name: 'Phone Case', quantity: 1, subtotal: 500 },
          ],
          grandTotal: 20500,
          paymentMethod: 'cash',
          createdAt: '2026-12-30T10:00:00.000Z',
        }}
        settings={{ name: 'Duka Electronics' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    const block = screen.getByTestId('receipt-serials');
    expect(block.textContent).toContain('Galaxy A15');
    expect(block.textContent).toContain('IMEI-111');
    expect(block.textContent).toContain('Warranty until 30 Dec 2027');
    expect(block.textContent).not.toContain('Phone Case');
  });

  it('omits the serial block when no sold items carry serials', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'SR-502',
          branch: 'Main',
          items: [{ _id: 'i1', name: 'Phone Case', quantity: 1, subtotal: 500 }],
          grandTotal: 500,
          paymentMethod: 'cash',
          createdAt: '2026-12-30T10:00:00.000Z',
        }}
        settings={{ name: 'Duka Electronics' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    expect(screen.queryByTestId('receipt-serials')).toBeNull();
  });
});
