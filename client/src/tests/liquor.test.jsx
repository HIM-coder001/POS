import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  MIN_AGE_YEARS,
  calculateAge,
  dateOfBirthInput,
  formatDob,
  getAgeVerificationIssue,
  isOfLegalAge,
} from '../config/liquor';
import ReceiptModal from '../components/checkout/ReceiptModal';

describe('liquor age config', () => {
  it('normalizes date of birth inputs', () => {
    expect(dateOfBirthInput('2000-05-10T00:00:00.000Z')).toBe('2000-05-10');
    expect(dateOfBirthInput(new Date('1990-01-02T00:00:00.000Z'))).toBe('1990-01-02');
    expect(dateOfBirthInput('')).toBe('');
    expect(dateOfBirthInput(null)).toBe('');
  });

  it('calculates age on the East Africa Time calendar boundary', () => {
    // 2026-12-30T20:59:59Z is still Dec 30 in EAT
    expect(calculateAge('2008-12-31', new Date('2026-12-30T20:59:59Z'))).toBe(17);
    expect(isOfLegalAge('2008-12-31', MIN_AGE_YEARS, new Date('2026-12-30T20:59:59Z'))).toBe(false);
    // 2026-12-30T21:00:00Z is Dec 31 in EAT: exact 18th birthday
    expect(calculateAge('2008-12-31', new Date('2026-12-30T21:00:00Z'))).toBe(18);
    expect(isOfLegalAge('2008-12-31', MIN_AGE_YEARS, new Date('2026-12-30T21:00:00Z'))).toBe(true);
  });

  it('formats DOB and validates identity requirements', () => {
    expect(formatDob('2000-05-10')).toBe('10 May 2000');
    expect(formatDob('bad')).toBe('—');
    expect(getAgeVerificationIssue(null)).toMatch(/customer/i);
    expect(getAgeVerificationIssue({ dateOfBirth: '', nationalId: '123' })).toMatch(/date of birth/i);
    expect(getAgeVerificationIssue({ dateOfBirth: '2000-01-01', nationalId: '' }, new Date('2026-06-01T09:00:00Z'))).toMatch(/national ID/i);
    expect(getAgeVerificationIssue({ dateOfBirth: '2000-01-01', nationalId: '123' }, new Date('2026-06-01T09:00:00Z'))).toBeNull();
    expect(getAgeVerificationIssue({ dateOfBirth: '2015-01-01', nationalId: '123' }, new Date('2026-06-01T09:00:00Z'))).toMatch(/at least 18/i);
  });
});

describe('ReceiptModal age verification audit block', () => {
  it('prints the age verification snapshot', () => {
    render(
      <ReceiptModal
        completedSaleData={{
          receiptNumber: 'SR-001',
          branch: 'Main',
          items: [{ _id: 'i1', name: 'Gilbeys Gin 750ml', quantity: 1, subtotal: 1500 }],
          grandTotal: 1500,
          paymentMethod: 'cash',
          createdAt: '2026-12-30T10:00:00.000Z',
          ageVerification: {
            customerName: 'Jane Wanjiku',
            dateOfBirth: '1990-04-12T00:00:00.000Z',
            ageAtPurchase: 36,
            minimumAge: 18,
            nationalId: 'ID-778899',
            items: [{ name: 'Gilbeys Gin 750ml', quantity: 1 }],
            verifiedByName: 'Cashier One',
            verifiedAt: '2026-12-30T10:00:00.000Z',
          },
        }}
        settings={{ name: 'Duka Liquor' }}
        onClose={() => {}}
        onPrint={() => {}}
      />
    );

    const block = screen.getByTestId('receipt-age-verification');
    expect(block.textContent).toContain('Jane Wanjiku');
    expect(block.textContent).toContain('12 Apr 1990');
    expect(block.textContent).toContain('36');
    expect(block.textContent).toContain('ID-778899');
    expect(block.textContent).toContain('Gilbeys Gin 750ml');
    expect(block.textContent).toContain('Cashier One');
  });
});
