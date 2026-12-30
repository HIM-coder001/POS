import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import ServicesCatalog from '../pages/ServicesCatalog';
import ServicesStaff from '../pages/ServicesStaff';
import ServicesAppointments from '../pages/ServicesAppointments';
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
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: {
      name: 'Duka Salon',
      requireCustomerOnSale: false,
      receiptShowTaxBreakdown: true,
      receiptShowDateTime: true,
      receiptShowServedBy: true,
    },
    enabledMethods: [
      { id: 'cash', label: 'Cash' },
      { id: 'card', label: 'Card' },
      { id: 'mpesa', label: 'M-Pesa' },
    ],
  }),
}));

const SERVICES = [
  {
    _id: 's1',
    name: 'Signature Haircut',
    category: 'Hair',
    price: 1500,
    durationMinutes: 45,
    description: 'Cut and finish',
    available: true,
  },
  {
    _id: 's2',
    name: 'Beard Trim',
    category: 'Beards',
    price: 500,
    durationMinutes: 20,
    description: '',
    available: true,
  },
  {
    _id: 's3',
    name: 'Spa Pedicure',
    category: 'Nails',
    price: 2500,
    durationMinutes: 60,
    description: '',
    available: false,
  },
];

const STAFF = [
  { _id: 'u1', name: 'Jane Wanjiku', role: 'stylist', schedule: [] },
];

const APPOINTMENT_BASE = {
  _id: 'a1',
  appointmentNumber: 'APT-00001',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  staff: 'u1',
  staffName: 'Jane Wanjiku',
  customerName: 'Mary Wambui',
  customerPhone: '0712000000',
  startAt: '2026-12-31T07:00:00.000Z',
  endAt: '2026-12-31T07:45:00.000Z',
  total: 1500,
  items: [
    { _id: 'i1', service: 's1', name: 'Signature Haircut', price: 1500, durationMinutes: 45, quantity: 1, subtotal: 1500 },
  ],
  notes: '',
};

describe('ServicesCatalog page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/services/catalog') return Promise.resolve({ data: { services: SERVICES, total: SERVICES.length } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  it('renders the catalog and adds a new service', async () => {
    api.post.mockResolvedValue({ data: { _id: 's4', name: 'Beard Trim' } });

    render(<ServicesCatalog />);

    expect(await screen.findByText('Signature Haircut')).toBeTruthy();
    expect(screen.getByText('KES 1,500.00')).toBeTruthy();
    expect(screen.getByText('45 min')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add Service' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Service Name'), { target: { value: 'Hot Towel Shave' } });
    fireEvent.change(within(dialog).getByLabelText('Category'), { target: { value: 'Beards' } });
    fireEvent.change(within(dialog).getByLabelText('Duration (minutes)'), { target: { value: '30' } });
    fireEvent.change(within(dialog).getByLabelText('Price'), { target: { value: '700' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Service' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/services/catalog', {
        name: 'Hot Towel Shave',
        category: 'Beards',
        price: 700,
        durationMinutes: 30,
        description: '',
        available: true,
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Service added');
  });

  it('pauses availability and deletes a service', async () => {
    api.put.mockResolvedValue({ data: { ...SERVICES[0], available: false } });
    api.delete.mockResolvedValue({ data: { message: 'Service deleted' } });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<ServicesCatalog />);
    await screen.findByText('Signature Haircut');

    fireEvent.click(screen.getByRole('button', { name: 'Mark unavailable Signature Haircut' }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/services/catalog/s1', { available: false });
    });

    await screen.findByRole('button', { name: 'Delete Signature Haircut' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Signature Haircut' }));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith('/services/catalog/s1');
    });
    expect(toast.success).toHaveBeenCalledWith('Service deleted');
    confirmSpy.mockRestore();
  });
});

describe('ServicesStaff page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/services/staff') {
        return Promise.resolve({
          data: {
            staff: [{
              ...STAFF[0],
              schedule: [{ dayOfWeek: 1, startTime: '09:00', endTime: '17:00', isOff: false }],
            }],
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
    api.put.mockResolvedValue({ data: { staffId: 'u1', schedule: [] } });
  });

  it('shows the current schedule and saves updated weekly hours', async () => {
    render(<ServicesStaff />);

    expect(await screen.findByText('Jane Wanjiku')).toBeTruthy();
    expect(screen.getByText('Mon 09:00–17:00')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule for Jane Wanjiku' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.click(within(dialog).getByLabelText('Tuesday working'));
    fireEvent.change(within(dialog).getByLabelText('Tuesday start time'), { target: { value: '10:00' } });
    fireEvent.change(within(dialog).getByLabelText('Tuesday end time'), { target: { value: '16:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Schedule' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/services/staff/u1/schedule', {
        days: [
          { dayOfWeek: 1, startTime: '09:00', endTime: '17:00', isOff: false },
          { dayOfWeek: 2, startTime: '10:00', endTime: '16:00', isOff: false },
          { dayOfWeek: 3, startTime: '09:00', endTime: '17:00', isOff: true },
          { dayOfWeek: 4, startTime: '09:00', endTime: '17:00', isOff: true },
          { dayOfWeek: 5, startTime: '09:00', endTime: '17:00', isOff: true },
          { dayOfWeek: 6, startTime: '09:00', endTime: '17:00', isOff: true },
          { dayOfWeek: 0, startTime: '09:00', endTime: '17:00', isOff: true },
        ],
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Schedule updated');
  });

  it('rejects a working day whose end time is before its start time', async () => {
    render(<ServicesStaff />);
    await screen.findByText('Jane Wanjiku');

    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule for Jane Wanjiku' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('Tuesday working'));
    fireEvent.change(within(dialog).getByLabelText('Tuesday start time'), { target: { value: '16:00' } });
    fireEvent.change(within(dialog).getByLabelText('Tuesday end time'), { target: { value: '10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Schedule' }));

    expect(api.put).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Tuesday end time must be after start time');
  });
});

describe('ServicesAppointments page', () => {
  const mockAppointments = (appointments) => {
    api.get.mockImplementation((url) => {
      if (url === '/services/appointments') return Promise.resolve({ data: { appointments, total: appointments.length } });
      if (url === '/services/catalog') return Promise.resolve({ data: { services: SERVICES, total: SERVICES.length } });
      if (url === '/services/staff') return Promise.resolve({ data: { staff: STAFF, total: STAFF.length } });
      if (url === '/customers') return Promise.resolve({ data: { customers: [] } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAppointments([]);
  });

  it('books an appointment with the selected stylist, time and services', async () => {
    api.post.mockResolvedValue({ data: { _id: 'a1', appointmentNumber: 'APT-00001' } });

    render(<ServicesAppointments />);

    const serviceButton = await screen.findByRole('button', { name: /Signature Haircut/ });
    expect(screen.getByRole('button', { name: /Spa Pedicure/ }).disabled).toBe(true);
    fireEvent.click(serviceButton);
    fireEvent.change(screen.getByLabelText('Stylist'), { target: { value: 'u1' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-31' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Mary Wambui' } });
    fireEvent.change(screen.getByLabelText('Customer phone'), { target: { value: '0712000000' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Silk press finish' } });
    fireEvent.click(screen.getByRole('button', { name: 'Book appointment' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/services/appointments', {
        staffId: 'u1',
        startAt: '2026-12-31T07:00:00.000Z',
        items: [{ serviceId: 's1', quantity: 1 }],
        customerName: 'Mary Wambui',
        customerPhone: '0712000000',
        notes: 'Silk press finish',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('APT-00001 booked');
  });

  it('reschedules a scheduled appointment with an extra service', async () => {
    mockAppointments([APPOINTMENT_BASE]);
    api.put.mockResolvedValue({ data: { ...APPOINTMENT_BASE, appointmentNumber: 'APT-00001' } });

    render(<ServicesAppointments />);

    await screen.findByText('APT-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialogTitle = await screen.findByText('Reschedule APT-00001');
    expect(dialogTitle).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Beard Trim/ }));
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '11:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/services/appointments/a1', {
        staffId: 'u1',
        startAt: '2026-12-31T08:00:00.000Z',
        items: [{ serviceId: 's1', quantity: 1 }, { serviceId: 's2', quantity: 1 }],
        customerName: 'Mary Wambui',
        customerPhone: '0712000000',
        notes: '',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('APT-00001 updated');
  });

  it('starts a confirmed appointment and settles it with cash', async () => {
    const confirmed = { ...APPOINTMENT_BASE, status: 'confirmed' };
    mockAppointments([confirmed]);
    api.patch.mockResolvedValue({ data: { ...confirmed, status: 'in_progress' } });
    api.post.mockResolvedValue({
      data: {
        appointment: { ...confirmed, status: 'completed', paymentStatus: 'paid', paymentMethod: 'cash' },
        sale: {
          _id: 'sale1',
          receiptNumber: 'POS-00009',
          items: [{ _id: 'i1', name: 'Signature Haircut', quantity: 1, subtotal: 1500 }],
          subtotal: 1500,
          vatAmount: 0,
          discount: 0,
          grandTotal: 1500,
          paymentMethod: 'cash',
          cashierName: 'Jane Wanjiku',
          branch: 'Main',
          createdAt: '2026-12-31T07:10:00.000Z',
        },
      },
    });

    render(<ServicesAppointments />);

    await screen.findByText('APT-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Start service' }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/services/appointments/a1/status', { status: 'in_progress' });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Collect payment' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Amount due')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Record Cash payment' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/services/appointments/a1/settle', { paymentMethod: 'cash' });
    });
    await screen.findAllByText('POS-00009');
  });

  it('starts an M-Pesa STK push with an appointment order id', async () => {
    mockAppointments([{ ...APPOINTMENT_BASE, status: 'confirmed' }]);
    api.post.mockResolvedValue({ data: { checkoutRequestId: 'ws_CO_ui', success: true } });

    const { unmount } = render(<ServicesAppointments />);

    await screen.findByText('APT-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Collect payment' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'M-Pesa' }));
    fireEvent.change(screen.getByLabelText('M-Pesa phone'), { target: { value: '0712345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Send M-Pesa request/ }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/mpesa/stk-push',
        expect.objectContaining({
          phone: '0712345678',
          amount: 1500,
          orderId: expect.stringMatching(/^APT-/),
          idempotencyKey: expect.any(String),
        }),
        expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) })
      );
    });
    expect(await screen.findByText('Waiting for PIN')).toBeTruthy();
    unmount();
  });

  it('cancels a scheduled appointment after confirmation', async () => {
    mockAppointments([APPOINTMENT_BASE]);
    api.patch.mockResolvedValue({ data: { ...APPOINTMENT_BASE, status: 'cancelled' } });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<ServicesAppointments />);

    await screen.findByText('APT-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/services/appointments/a1/status', { status: 'cancelled' });
    });
    expect(toast.success).toHaveBeenCalledWith('APT-00001 cancelled');
    confirmSpy.mockRestore();
  });
});
