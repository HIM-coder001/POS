import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  VARIANT_FILTERS,
  VARIANT_STATUS_META,
  buildVariantCartItem,
  buildVariantLabel,
  filterVariants,
  normalizeVariantText,
  variantDisplayName,
  variantStatusMeta,
} from '../config/variants';
import { ROLE_DEFAULTS, normalizeEnabledModules } from '../config/industries';
import ProtectedRoute from '../components/ProtectedRoute';
import ReceiptModal from '../components/checkout/ReceiptModal';
import * as AuthContext from '../context/AuthContext';
import * as SettingsContext from '../context/SettingsContext';

describe('variants config', () => {
  it('normalizes text and builds variant labels', () => {
    expect(normalizeVariantText('  large ')).toBe('large');
    expect(normalizeVariantText(null)).toBe('');
    expect(buildVariantLabel({ size: ' M ', color: 'Black', style: '' })).toBe('M / Black');
    expect(buildVariantLabel({ size: '', color: '', style: 'Slim fit' })).toBe('Slim fit');
    expect(buildVariantLabel({})).toBe('');
    expect(variantDisplayName('Ankara Dress', 'M / Black')).toBe('Ankara Dress (M / Black)');
    expect(variantDisplayName('Ankara Dress', '')).toBe('Ankara Dress');
  });

  it('builds a composite cart item for a variant', () => {
    const product = { _id: 'p1', name: 'Ankara Dress', price: 2000, costPrice: 900, stock: 9 };
    const item = buildVariantCartItem(product, {
      _id: 'v1',
      label: 'M / Black',
      sku: 'ANK-M-BLK',
      price: 2500,
      costPrice: 1200,
      stock: 3,
    });

    expect(item._id).toBe('p1::v1');
    expect(item.productId).toBe('p1');
    expect(item.variantId).toBe('v1');
    expect(item.variantLabel).toBe('M / Black');
    expect(item.variantSku).toBe('ANK-M-BLK');
    expect(item.price).toBe(2500);
    expect(item.costPrice).toBe(1200);
    expect(item.stock).toBe(3);
    expect(item.name).toBe('Ankara Dress');
    expect(item.hasVariants).toBe(true);
  });

  it('falls back to product price and computed label when variant fields are blank', () => {
    const item = buildVariantCartItem(
      { _id: 'p2', name: 'Shirt', price: 1500, costPrice: 700 },
      { _id: 'v2', size: 'XL', color: 'Navy', style: '' }
    );

    expect(item._id).toBe('p2::v2');
    expect(item.variantLabel).toBe('XL / Navy');
    expect(item.price).toBe(1500);
    expect(item.costPrice).toBe(700);
    expect(item.stock).toBe(0);
  });

  it('filters variants by label, components, codes and product name', () => {
    const variants = [
      { _id: 'v1', label: 'M / Black', size: 'M', color: 'Black', sku: 'ANK-M', barcode: '111', productName: 'Ankara Dress' },
      { _id: 'v2', label: 'XL / Navy', size: 'XL', color: 'Navy', sku: 'ANK-XL', barcode: '222', productName: 'Linen Shirt' },
    ];

    expect(filterVariants(variants, '')).toHaveLength(2);
    expect(filterVariants(variants, 'navy').map((v) => v._id)).toEqual(['v2']);
    expect(filterVariants(variants, 'ank-m').map((v) => v._id)).toEqual(['v1']);
    expect(filterVariants(variants, '222').map((v) => v._id)).toEqual(['v2']);
    expect(filterVariants(variants, 'dress').map((v) => v._id)).toEqual(['v1']);
    expect(filterVariants(variants, 'zzz')).toEqual([]);
  });

  it('exposes status metadata and filters', () => {
    expect(VARIANT_STATUS_META.active).toEqual({ label: 'Active', tone: 'success' });
    expect(VARIANT_FILTERS.map((option) => option.value)).toEqual(['all', 'active', 'inactive']);
    expect(variantStatusMeta({ isActive: true })).toEqual(VARIANT_STATUS_META.active);
    expect(variantStatusMeta({ isActive: false })).toEqual({ label: 'Inactive', tone: 'neutral' });
  });

  it('enables variants for fashion and grants product edit permissions', () => {
    expect(normalizeEnabledModules('fashion', undefined)).toContain('variants');
    expect(normalizeEnabledModules('general_retail', undefined)).not.toContain('variants');
    expect(normalizeEnabledModules('general_retail', ['pos', 'variants'])).toContain('variants');
    expect(ROLE_DEFAULTS.admin).toContain('products_edit');
    expect(ROLE_DEFAULTS.inventory_clerk).toContain('products_edit');
    expect(ROLE_DEFAULTS.cashier).not.toContain('products_edit');
  });
});

describe('variants route guard', () => {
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
    <MemoryRouter initialEntries={['/variants']}>
      <Routes>
        <Route
          path="/variants"
          element={(
            <ProtectedRoute permission="products_view" module="variants">
              <div data-testid="variants">variants</div>
            </ProtectedRoute>
          )}
        />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        <Route path="/dashboard" element={<div data-testid="dashboard">dashboard</div>} />
        <Route path="/profile" element={<div data-testid="profile">profile</div>} />
      </Routes>
    </MemoryRouter>
  );

  it('allows an inventory clerk into variants when the module is enabled', () => {
    mockSession({
      user: { _id: 'u1', name: 'Clerk', role: 'inventory_clerk', setupComplete: true },
      businessType: 'fashion',
      enabledModules: ['pos', 'variants'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(getByTestId('variants')).toBeTruthy();
    expect(queryByTestId('checkout')).toBeNull();
  });

  it('blocks a cashier without products_view', () => {
    mockSession({
      user: { _id: 'u2', name: 'Cash', role: 'cashier', setupComplete: true },
      businessType: 'fashion',
      enabledModules: ['pos', 'variants'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('variants')).toBeNull();
    expect(getByTestId('checkout')).toBeTruthy();
  });

  it('blocks the variants page when the module is disabled', () => {
    mockSession({
      user: { _id: 'u3', name: 'Admin', role: 'admin', setupComplete: true },
      businessType: 'general_retail',
      enabledModules: ['pos'],
    });

    const { getByTestId, queryByTestId } = renderGuard();
    expect(queryByTestId('variants')).toBeNull();
    expect(getByTestId('dashboard')).toBeTruthy();
  });
});

describe('ReceiptModal variant lines', () => {
  it('prints the variant label under the product name', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'SR-701',
          branch: 'Main',
          items: [
            {
              _id: 'p1::v1',
              name: 'Ankara Dress',
              variant: { variantId: 'v1', label: 'M / Black' },
              quantity: 1,
              subtotal: 2500,
            },
            { _id: 'p2', name: 'Shopping Bag', quantity: 1, subtotal: 100 },
          ],
          grandTotal: 2600,
          paymentMethod: 'cash',
          createdAt: '2026-12-30T10:00:00.000Z',
        }}
        settings={{ name: 'Duka Fashion' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    expect(screen.getByText('M / Black')).toBeTruthy();
    const rows = screen.getByTestId('receipt-container').querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Ankara Dress');
    expect(rows[0].textContent).toContain('M / Black');
    expect(rows[1].textContent).not.toContain('M / Black');
  });
});
