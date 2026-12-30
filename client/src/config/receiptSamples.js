import { normalizeIndustryKey } from './industries';
import { round2 } from '../lib/money';

const SAMPLE_RECEIPTS = {
  supermarket: {
    paymentMethod: 'cash',
    items: [
      { _id: 'sm-1', name: 'Rice · 5 kg', quantity: 1, subtotal: 1250 },
      { _id: 'sm-2', name: 'Milk · 500 ml', quantity: 2, subtotal: 220 },
      { _id: 'sm-3', name: 'Bread · White', quantity: 1, subtotal: 180 },
    ],
  },
  restaurant: {
    paymentMethod: 'cash',
    items: [
      { _id: 'rs-1', name: 'Chicken Curry', quantity: 1, subtotal: 850 },
      { _id: 'rs-2', name: 'Chapati', quantity: 2, subtotal: 120 },
      { _id: 'rs-3', name: 'Fresh Mango Juice', quantity: 1, subtotal: 200 },
    ],
  },
  pharmacy: {
    paymentMethod: 'cash',
    items: [
      { _id: 'ph-1', name: 'Amoxicillin 500 mg', quantity: 1, subtotal: 650 },
      { _id: 'ph-2', name: 'Paracetamol 500 mg', quantity: 2, subtotal: 300 },
    ],
    prescription: {
      patientName: 'Jane Wambui',
      prescriberName: 'Dr. Otieno',
      prescriptionNumber: 'RX-2451',
      notes: 'Take Amoxicillin after meals for 5 days.',
    },
  },
  fashion: {
    paymentMethod: 'card',
    items: [
      {
        _id: 'fs-1',
        name: 'Ankara Dress',
        variant: { label: 'Size M / Black' },
        quantity: 1,
        subtotal: 2500,
      },
      {
        _id: 'fs-2',
        name: 'Cotton Scarf',
        variant: { label: 'One Size / Olive' },
        quantity: 1,
        subtotal: 450,
      },
    ],
  },
  electronics: {
    paymentMethod: 'mpesa',
    mpesaRef: 'QK47H8X2LM',
    items: [
      {
        _id: 'el-1',
        name: 'Smart TV 43"',
        quantity: 1,
        subtotal: 28500,
        serials: [{ serial: 'SN-8842-0K7', warrantyEnd: '2027-12-30' }],
      },
      { _id: 'el-2', name: 'HDMI Cable 2 m', quantity: 1, subtotal: 950 },
    ],
  },
  hardware: {
    paymentMethod: 'cash',
    items: [
      {
        _id: 'hw-1',
        name: 'Cement · 50 kg',
        quantity: 2,
        subtotal: 1520,
        bulkUnit: { name: 'bag', baseUnit: 'kg', factor: 50, baseQuantity: 100 },
      },
      {
        _id: 'hw-2',
        name: 'Nails · 2 inch',
        quantity: 2.5,
        subtotal: 450,
        bulkUnit: { name: 'kg', baseUnit: 'kg', factor: 1, baseQuantity: 2.5 },
      },
      {
        _id: 'hw-3',
        name: 'Timber · 2x4',
        quantity: 3,
        subtotal: 900,
        bulkUnit: { name: 'pcs', baseUnit: 'pcs', factor: 1, baseQuantity: 3 },
      },
    ],
  },
  general_retail: {
    paymentMethod: 'cash',
    items: [
      { _id: 'gr-1', name: 'Exercise Book · 200 pg', quantity: 3, subtotal: 240 },
      { _id: 'gr-2', name: 'Detergent · 1 kg', quantity: 1, subtotal: 350 },
      { _id: 'gr-3', name: 'Bar Soap', quantity: 2, subtotal: 190 },
    ],
  },
  wholesale: {
    paymentMethod: 'credit',
    items: [
      { _id: 'wh-1', name: 'Cooking Oil · 20 L', quantity: 2, subtotal: 4800 },
      { _id: 'wh-2', name: 'Sugar · 50 kg', quantity: 5, subtotal: 6250 },
      { _id: 'wh-3', name: 'Wheat Flour · 50 kg', quantity: 3, subtotal: 5400 },
    ],
    creditSale: {
      customerName: 'Grace Wambui',
      balanceBefore: 42000,
      creditLimit: 150000,
    },
  },
  salon: {
    paymentMethod: 'mpesa',
    mpesaRef: 'SK92M1P4ZA',
    items: [
      { _id: 'sl-1', name: 'Box Braids', quantity: 1, subtotal: 2500 },
      { _id: 'sl-2', name: 'Deep Conditioning', quantity: 1, subtotal: 1200 },
      { _id: 'sl-3', name: 'Manicure & Pedicure', quantity: 1, subtotal: 1500 },
    ],
  },
  liquor: {
    paymentMethod: 'card',
    items: [
      { _id: 'lq-1', name: 'Tusker Lager 500 ml', quantity: 2, subtotal: 500 },
      { _id: 'lq-2', name: "Gilbey's Gin 750 ml", quantity: 1, subtotal: 1500 },
    ],
    ageVerification: {
      customerName: 'Peter Kamau',
      dateOfBirth: '1994-05-12',
      ageAtPurchase: 32,
      minimumAge: 18,
      nationalId: '23456789',
      items: [
        { name: 'Tusker Lager 500 ml', quantity: 2 },
        { name: "Gilbey's Gin 750 ml", quantity: 1 },
      ],
      verifiedByName: 'Grace W.',
      verifiedAt: '2026-12-30T10:00:00.000Z',
    },
  },
};

function safeVatRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return 0;
  return rate;
}

export function getReceiptSample(businessType, options = {}) {
  const {
    vatEnabled = true,
    vatRate = 16,
    branch = 'Main Branch',
    createdAt = new Date().toISOString(),
  } = options;
  const key = normalizeIndustryKey(businessType) || 'general_retail';
  const base = SAMPLE_RECEIPTS[key] || SAMPLE_RECEIPTS.general_retail;
  const subtotal = round2((base.items || []).reduce((sum, item) => sum + Number(item.subtotal || 0), 0));
  const rate = vatEnabled ? safeVatRate(vatRate) : 0;
  const vatAmount = round2((subtotal * rate) / 100);
  const grandTotal = round2(subtotal + vatAmount);
  const sample = {
    ...base,
    receiptNumber: 'POS-00042',
    branch,
    cashierName: 'Grace W.',
    createdAt,
    subtotal,
    vatAmount,
    vatRate: rate,
    discount: 0,
    grandTotal,
    splitPayments: [],
  };
  if (base.creditSale) {
    sample.creditSale = {
      ...base.creditSale,
      amount: grandTotal,
      balanceAfter: round2(Number(base.creditSale.balanceBefore || 0) + grandTotal),
    };
  }
  return sample;
}

export const SAMPLE_RECEIPT_KEYS = Object.keys(SAMPLE_RECEIPTS);
