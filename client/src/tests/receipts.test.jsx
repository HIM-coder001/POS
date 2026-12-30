import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import ReceiptModal from '../components/checkout/ReceiptModal';
import { INDUSTRY_KEYS } from '../config/industries';
import { getReceiptSample, SAMPLE_RECEIPT_KEYS } from '../config/receiptSamples';

describe('industry receipt samples', () => {
  it('provides distinct sample goods for every supported business type', () => {
    expect([...SAMPLE_RECEIPT_KEYS].sort()).toEqual([...INDUSTRY_KEYS].sort());

    const firstItems = new Set();
    for (const key of INDUSTRY_KEYS) {
      const sample = getReceiptSample(key, { vatEnabled: true, vatRate: 16 });
      expect(sample.items.length).toBeGreaterThan(0);
      expect(sample.subtotal).toBeGreaterThan(0);
      expect(sample.grandTotal).toBeGreaterThanOrEqual(sample.subtotal);
      firstItems.add(sample.items[0].name);
    }
    expect(firstItems.size).toBe(INDUSTRY_KEYS.length);
  });

  it('calculates tax, respects disabled VAT, and updates wholesale balances', () => {
    const taxed = getReceiptSample('supermarket', { vatEnabled: true, vatRate: 16 });
    expect(taxed.subtotal).toBe(1650);
    expect(taxed.vatAmount).toBe(264);
    expect(taxed.grandTotal).toBe(1914);

    const untaxed = getReceiptSample('supermarket', { vatEnabled: false, vatRate: 16 });
    expect(untaxed.vatAmount).toBe(0);
    expect(untaxed.grandTotal).toBe(1650);

    const wholesale = getReceiptSample('wholesale', { vatEnabled: false, vatRate: 16 });
    expect(wholesale.creditSale.amount).toBe(wholesale.grandTotal);
    expect(wholesale.creditSale.balanceAfter).toBe(42000 + wholesale.grandTotal);
  });

  it('falls back to general retail for unknown business types', () => {
    const sample = getReceiptSample('unknown-business');
    expect(sample.items[0].name).toBe('Exercise Book · 200 pg');
  });
});

describe('ReceiptModal configured appearance', () => {
  it('prints the configured header, footer, currency, and refund status', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'SR-1',
          branch: 'Main',
          createdAt: '2026-12-30T10:00:00.000Z',
          items: [],
          subtotal: 0,
          vatAmount: 0,
          grandTotal: 0,
          paymentMethod: 'cash',
          status: 'refunded',
          refundReason: 'Wrong item',
        }}
        settings={{
          name: 'Duka Test',
          currency: 'USD',
          receiptHeader: 'Karibu tena',
          receiptFooter: 'No refunds after 7 days.',
        }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    expect(screen.getByText('Karibu tena')).toBeTruthy();
    expect(screen.getByText('No refunds after 7 days.')).toBeTruthy();
    expect(screen.getByTestId('receipt-refunded').textContent).toContain('Wrong item');
    expect(screen.getByTestId('receipt-container').textContent).toContain('USD 0');
  });
});
