import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Pharmacy from '../pages/Pharmacy';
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
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Main' },
    isAuthenticated: true,
  }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      name: 'Duka Pharmacy',
      businessType: 'pharmacy',
      enabledModules: ['pos', 'pharmacy'],
    },
  }),
}));

const ALERTS = {
  windowDays: 30,
  summary: { lowStock: 1, outOfStock: 1, expiringSoon: 1, expired: 1 },
  expired: [{
    _id: 'b-exp',
    productName: 'Cetirizine 10mg',
    batchNumber: 'CET-EXP',
    expiryDate: '2026-12-20T00:00:00.000Z',
    daysUntilExpiry: -9,
    quantity: 2,
    status: 'expired',
  }],
  expiringSoon: [{
    _id: 'b-soon',
    productName: 'Cetirizine 10mg',
    batchNumber: 'CET-SOON',
    expiryDate: '2027-01-08T00:00:00.000Z',
    daysUntilExpiry: 10,
    quantity: 5,
    status: 'expiring_soon',
  }],
  lowStock: [{ _id: 'p-pcm', name: 'Paracetamol 500mg', stock: 3, reorderLevel: 10 }],
  outOfStock: [{ _id: 'p-amox', name: 'Amoxicillin 500mg', stock: 0 }],
};

const BATCHES = [
  {
    _id: 'b-soon',
    product: 'p-cet',
    productName: 'Cetirizine 10mg',
    batchNumber: 'CET-SOON',
    expiryDate: '2027-01-08T00:00:00.000Z',
    quantity: 5,
    costPrice: 22,
    status: 'expiring_soon',
    daysUntilExpiry: 10,
  },
  {
    _id: 'b-far',
    product: 'p-cet',
    productName: 'Cetirizine 10mg',
    batchNumber: 'CET-FAR',
    expiryDate: '2027-03-01T00:00:00.000Z',
    quantity: 20,
    costPrice: 25,
    status: 'ok',
    daysUntilExpiry: 62,
  },
  {
    _id: 'b-exp',
    product: 'p-cet',
    productName: 'Cetirizine 10mg',
    batchNumber: 'CET-EXP',
    expiryDate: '2026-12-20T00:00:00.000Z',
    quantity: 2,
    costPrice: 20,
    status: 'expired',
    daysUntilExpiry: -9,
  },
];

const MEDICINES = [
  {
    _id: 'p-amox',
    name: 'Amoxicillin 500mg',
    sku: 'AMOX-500',
    category: 'Antibiotics',
    stock: 0,
    reorderLevel: 10,
    requiresPrescription: true,
    batchCount: 2,
    batchQuantity: 5,
    expiringSoonQuantity: 2,
    expiredQuantity: 0,
    nextExpiryDate: '2027-01-08T00:00:00.000Z',
  },
  {
    _id: 'p-pcm',
    name: 'Paracetamol 500mg',
    sku: 'PCM-500',
    category: 'Analgesics',
    stock: 3,
    reorderLevel: 10,
    requiresPrescription: false,
    batchCount: 0,
    batchQuantity: 0,
    expiringSoonQuantity: 0,
    expiredQuantity: 0,
    nextExpiryDate: null,
  },
];

function mockLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/pharmacy/alerts') return Promise.resolve({ data: ALERTS });
    if (url === '/pharmacy/batches') return Promise.resolve({ data: { batches: BATCHES, counts: {} } });
    if (url === '/pharmacy/medicines') return Promise.resolve({ data: { medicines: MEDICINES, total: 2, stats: {} } });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('Pharmacy page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoads();
    api.post.mockResolvedValue({ data: { merged: false, batch: { _id: 'b-new' } } });
    api.put.mockResolvedValue({ data: { _id: 'p-pcm', requiresPrescription: true } });
  });

  it('loads alerts, batches and medicines and renders KPI and alert tables', async () => {
    render(<Pharmacy />);

    expect(await screen.findByText('CET-EXP')).toBeTruthy();
    expect(screen.getAllByText('CET-SOON').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Paracetamol 500mg').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Amoxicillin 500mg').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Within 30 days')).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith('/pharmacy/alerts');
    expect(api.get).toHaveBeenCalledWith('/pharmacy/batches');
    expect(api.get).toHaveBeenCalledWith('/pharmacy/medicines');
  });

  it('receives a new batch through the modal and posts the payload', async () => {
    render(<Pharmacy />);
    await screen.findByText('CET-EXP');

    fireEvent.click(screen.getByRole('button', { name: 'Receive batch' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText('Medicine'), { target: { value: 'p-amox' } });
    fireEvent.change(within(dialog).getByLabelText('Batch number'), { target: { value: 'AMOX-NEW' } });
    fireEvent.change(within(dialog).getByLabelText('Quantity'), { target: { value: '12' } });
    fireEvent.change(within(dialog).getByLabelText('Expiry date'), { target: { value: '2027-08-31' } });
    fireEvent.change(within(dialog).getByLabelText('Unit cost (KES, optional)'), { target: { value: '45' } });
    fireEvent.change(within(dialog).getByLabelText('Note (optional)'), { target: { value: ' Delivery 42 ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Receive batch' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/pharmacy/batches', {
        productId: 'p-amox',
        batchNumber: 'AMOX-NEW',
        quantity: 12,
        expiryDate: '2027-08-31',
        costPrice: 45,
        note: 'Delivery 42',
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Batch received'));
  });

  it('adjusts a batch quantity from the Batches tab', async () => {
    render(<Pharmacy />);
    await screen.findByText('CET-EXP');

    fireEvent.click(screen.getByRole('button', { name: /Batches/ }));
    const adjustButtons = await screen.findAllByRole('button', { name: 'Adjust' });
    fireEvent.click(adjustButtons[0]);

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Adjustment quantity'), { target: { value: '-2' } });
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'Damaged stock' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/pharmacy/batches/b-soon/adjust', {
        quantity: -2,
        reason: 'Damaged stock',
      });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Batch written off'));
  });

  it('toggles prescription requirements from the Medicines tab', async () => {
    render(<Pharmacy />);
    await screen.findByText('CET-EXP');

    fireEvent.click(screen.getByRole('button', { name: /Medicines/ }));
    const requireButton = await screen.findByRole('button', { name: 'Require Rx' });
    fireEvent.click(requireButton);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/products/p-pcm', { requiresPrescription: true });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Require Rx' }).disabled).toBe(false);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Remove Rx' }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/products/p-amox', { requiresPrescription: false });
    });
  });
});
