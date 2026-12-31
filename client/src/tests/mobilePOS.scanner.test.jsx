import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createRef } from 'react';
import MobilePOSScreen from '../components/checkout/MobilePOSScreen';

vi.mock('../pages/Checkout', () => ({
  fmt: (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`,
}));

function renderMobile(overrides = {}) {
  const props = {
    items: [],
    addItem: vi.fn(),
    clearCart: vi.fn(),
    itemCount: 0,
    grandTotal: 0,
    products: [],
    loading: false,
    search: '',
    setSearch: vi.fn(),
    searchRef: createRef(),
    categories: ['All'],
    category: 'All',
    setCategory: vi.fn(),
    handleSearchKeyDown: vi.fn(),
    executeBarcodeScan: vi.fn(),
    lastScanned: null,
    setPaymentModal: vi.fn(),
    settings: { name: 'Test Store', logoUrl: '' },
    user: { name: 'Test User', branch: 'Main Branch' },
    ...overrides,
  };
  return render(
    <MemoryRouter>
      <MobilePOSScreen {...props} />
    </MemoryRouter>
  );
}

describe('MobilePOSScreen scanner entry', () => {
  it('opens the barcode scanner from the mobile search bar icon', () => {
    const onOpenScanner = vi.fn();
    renderMobile({ onOpenScanner });

    fireEvent.click(screen.getByRole('button', { name: 'Open barcode scanner' }));

    expect(onOpenScanner).toHaveBeenCalledTimes(1);
  });
});
