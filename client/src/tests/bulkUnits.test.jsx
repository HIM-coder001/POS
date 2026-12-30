import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  buildBulkCartItem,
  bulkUnitOptions,
  bulkUnitsSummary,
  formatBulkQuantity,
  hasBulkUnits,
  lineBaseQuantity,
  maxSellableQuantity,
  normalizeBulkUnits,
  resolveSellingUnit,
  toBaseQuantity,
} from '../config/bulkUnits';
import ReceiptModal from '../components/checkout/ReceiptModal';

const CEMENT = {
  _id: 'p-cement',
  name: 'Cement',
  unit: 'kg',
  price: 80,
  stock: 120,
  bulkUnits: [{ name: 'Bag', factor: 50, price: 3500 }],
};

describe('bulk unit helpers', () => {
  it('normalizes units by filtering invalid entries, deduping and sorting by factor', () => {
    expect(normalizeBulkUnits([
      { name: 'Bag', factor: 50, price: 3500 },
      { name: 'kg', factor: 1, price: 80 },
      { name: 'bag', factor: 25, price: 1800 },
      { name: 'Crate', factor: 0, price: 500 },
      { name: 'Pallet', factor: 100, price: -1 },
      null,
    ])).toEqual([
      { name: 'kg', factor: 1, price: 80 },
      { name: 'Bag', factor: 50, price: 3500 },
    ]);
    expect(normalizeBulkUnits(null)).toEqual([]);
    expect(hasBulkUnits(CEMENT)).toBe(true);
    expect(hasBulkUnits({ bulkUnits: [] })).toBe(false);
  });

  it('lists base and pack selling unit options and resolves by name', () => {
    expect(bulkUnitOptions(CEMENT)).toEqual([
      { name: 'kg', baseUnit: 'kg', factor: 1, price: 80, isBase: true },
      { name: 'Bag', baseUnit: 'kg', factor: 50, price: 3500, isBase: false },
    ]);
    expect(resolveSellingUnit(CEMENT, '')).toEqual({
      name: 'kg', baseUnit: 'kg', factor: 1, price: 80, isBase: true,
    });
    expect(resolveSellingUnit(CEMENT, 'bag')).toEqual({
      name: 'Bag', baseUnit: 'kg', factor: 50, price: 3500, isBase: false,
    });
    expect(resolveSellingUnit(CEMENT, 'Crate')).toBeNull();
    expect(toBaseQuantity(2, 50)).toBe(100);
    expect(toBaseQuantity(0.1, 3)).toBe(0.3);
    expect(bulkUnitsSummary(CEMENT)).toBe('1 Bag = 50 kg');
    expect(formatBulkQuantity(2)).toBe('2');
    expect(formatBulkQuantity(2.5)).toBe('2.5');
  });

  it('builds pack and base cart items with stock limits in base units', () => {
    const pack = buildBulkCartItem(CEMENT, 'Bag');
    expect(pack).toEqual(expect.objectContaining({
      _id: 'p-cement::unit:bag',
      productId: 'p-cement',
      unitName: 'Bag',
      bulkUnitName: 'Bag',
      bulkIsPack: true,
      bulkFactor: 50,
      bulkBaseUnit: 'kg',
      price: 3500,
      stock: 120,
      quantity: 1,
    }));
    expect(lineBaseQuantity(pack, 2)).toBe(100);
    expect(maxSellableQuantity(pack)).toBe(2);
    expect(maxSellableQuantity({ ...pack, stock: 49 })).toBe(0);

    const base = buildBulkCartItem(CEMENT, '');
    expect(base).toEqual(expect.objectContaining({
      _id: 'p-cement',
      productId: 'p-cement',
      unitName: '',
      bulkUnitName: 'kg',
      bulkIsPack: false,
      bulkFactor: 1,
      price: 80,
    }));
    expect(lineBaseQuantity(base, 2.5)).toBe(2.5);
    expect(maxSellableQuantity(base)).toBe(120);

    expect(maxSellableQuantity({ _id: 'plain', name: 'Sugar', stock: 7, quantity: 1 })).toBe(7);
  });
});

describe('ReceiptModal bulk quantities', () => {
  it('renders bulk unit names and base quantities for pack lines', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'POS-00001',
          branch: 'Main',
          grandTotal: 7200,
          items: [
            {
              _id: 'i1',
              name: 'Cement',
              quantity: 2,
              subtotal: 7000,
              bulkUnit: { name: 'Bag', baseUnit: 'kg', factor: 50, baseQuantity: 100 },
            },
            {
              _id: 'i2',
              name: 'Cement',
              quantity: 2.5,
              subtotal: 200,
              bulkUnit: { name: 'kg', baseUnit: 'kg', factor: 1, baseQuantity: 2.5 },
            },
          ],
        }}
        settings={{ name: 'Duka Hardware' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    expect(screen.getByText('2 Bag')).toBeTruthy();
    expect(screen.getByText('= 100 kg')).toBeTruthy();
    expect(screen.getByText('2.5 kg')).toBeTruthy();
  });
});
