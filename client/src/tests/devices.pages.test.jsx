import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import Devices from '../pages/Devices';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Nairobi Main Branch' };
let mockDevice = null;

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
  useAuth: () => ({ user: mockUser }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ settings: { name: 'Duka', rolePermissions: {} } }),
}));
vi.mock('../context/DeviceContext', () => ({
  useDevice: () => mockDevice,
}));

const BRANCHES = [
  { _id: 'b-main', name: 'Nairobi Main Branch', isActive: true, isMain: true },
  { _id: 'b-west', name: 'Westlands Branch', isActive: true, isMain: false },
];

function makeDevices() {
  return [
    {
      _id: 'd1',
      name: 'Front Till 1',
      code: 'DEV-AAA111',
      branch: 'Nairobi Main Branch',
      type: 'pos_terminal',
      serialNumber: 'SN-001',
      notes: '',
      isActive: true,
      lastSeenAt: new Date().toISOString(),
      lastSeenByName: 'Admin',
    },
    {
      _id: 'd2',
      name: 'Floor Tablet',
      code: 'DEV-BBB222',
      branch: 'Westlands Branch',
      type: 'tablet',
      serialNumber: '',
      notes: 'Floor orders',
      isActive: true,
      lastSeenAt: null,
    },
    {
      _id: 'd3',
      name: 'Old Printer',
      code: 'DEV-CCC333',
      branch: 'Nairobi Main Branch',
      type: 'printer',
      serialNumber: '',
      notes: '',
      isActive: false,
      lastSeenAt: null,
    },
  ];
}

const STATS = { total: 3, active: 2, disabled: 1, online: 1 };

function mockLoads() {
  api.get.mockImplementation((url) => {
    if (url === '/devices') {
      return Promise.resolve({ data: { devices: makeDevices(), stats: STATS, total: 3 } });
    }
    if (url === '/branches') {
      return Promise.resolve({ data: { branches: BRANCHES } });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

function baseDeviceState(overrides = {}) {
  return {
    pairedDevice: null,
    pairDevice: vi.fn(),
    unpairDevice: vi.fn(),
    lastHeartbeatAt: null,
    isPairedOnline: false,
    heartbeatError: '',
    ...overrides,
  };
}

describe('Devices page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Nairobi Main Branch' };
    mockDevice = baseDeviceState();
    mockLoads();
    api.post.mockResolvedValue({ data: { _id: 'd4', code: 'DEV-NEW444', name: 'Back Till' } });
    api.put.mockResolvedValue({ data: {} });
    window.confirm = vi.fn(() => true);
  });

  it('renders device KPIs, rows and presence states', async () => {
    render(<Devices />);

    const tillRow = await screen.findByTestId('device-row-DEV-AAA111');
    const tabletRow = await screen.findByTestId('device-row-DEV-BBB222');
    const printerRow = await screen.findByTestId('device-row-DEV-CCC333');

    expect(screen.getByTestId('device-kpi-total').textContent).toContain('3');
    expect(screen.getByTestId('device-kpi-online').textContent).toContain('1');
    expect(screen.getByTestId('device-kpi-active').textContent).toContain('2');
    expect(screen.getByTestId('device-kpi-disabled').textContent).toContain('1');

    expect(tillRow.textContent).toContain('Front Till 1');
    expect(tillRow.textContent).toContain('Nairobi Main Branch');
    expect(tillRow.textContent).toContain('POS terminal');
    expect(tillRow.textContent).toContain('Online');
    expect(tillRow.textContent).toContain('SN-001');
    expect(tillRow.textContent).toContain('Admin');

    expect(tabletRow.textContent).toContain('Floor Tablet');
    expect(tabletRow.textContent).toContain('Tablet');
    expect(tabletRow.textContent).toContain('Offline');
    expect(tabletRow.textContent).toContain('Never seen');

    expect(printerRow.textContent).toContain('Old Printer');
    expect(printerRow.textContent).toContain('Disabled');
    expect(screen.queryByTestId('device-paired-banner')).toBeNull();

    expect(api.get).toHaveBeenCalledWith('/devices', { params: {} });
    expect(api.get).toHaveBeenCalledWith('/branches');
  });

  it('reloads with search and filter parameters', async () => {
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    fireEvent.change(screen.getByLabelText('Status filter'), { target: { value: 'disabled' } });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/devices', { params: { status: 'disabled' } });
    });

    fireEvent.change(screen.getByLabelText('Branch filter'), { target: { value: 'Westlands Branch' } });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/devices', {
        params: { branch: 'Westlands Branch', status: 'disabled' },
      });
    });

    fireEvent.change(screen.getByLabelText('Search devices'), { target: { value: 'printer' } });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/devices', {
        params: { search: 'printer', branch: 'Westlands Branch', status: 'disabled' },
      });
    });
  });

  it('registers a device and shows the generated pairing code', async () => {
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    fireEvent.click(screen.getByTestId('devices-add-button'));
    const dialog = screen.getByRole('dialog', { name: 'Register device' });
    fireEvent.change(within(dialog).getByLabelText('Device Name'), { target: { value: 'Back Till' } });
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'tablet' } });
    fireEvent.change(within(dialog).getByLabelText('Serial Number / Asset Tag'), { target: { value: 'SN-9' } });
    fireEvent.change(within(dialog).getByLabelText('Notes'), { target: { value: 'Counter two' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Register Device' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/devices', {
        name: 'Back Till',
        branch: 'Nairobi Main Branch',
        type: 'tablet',
        serialNumber: 'SN-9',
        notes: 'Counter two',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Device registered · DEV-NEW444');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits an existing device', async () => {
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    fireEvent.click(screen.getByLabelText('Edit Front Till 1'));
    const dialog = screen.getByRole('dialog', { name: 'Edit device' });
    expect(within(dialog).getByLabelText('Device Name').value).toBe('Front Till 1');
    fireEvent.change(within(dialog).getByLabelText('Device Name'), { target: { value: 'Counter One' } });
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'tablet' } });
    fireEvent.change(within(dialog).getByLabelText('Branch'), { target: { value: 'Westlands Branch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update Device' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/devices/d1', {
        name: 'Counter One',
        branch: 'Westlands Branch',
        type: 'tablet',
        serialNumber: 'SN-001',
        notes: '',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Device updated');
  });

  it('pairs an active device to this browser and blocks pairing disabled devices', async () => {
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    expect(screen.getByLabelText('Pair Old Printer').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Pair Front Till 1'));

    expect(mockDevice.pairDevice).toHaveBeenCalledWith(expect.objectContaining({
      _id: 'd1',
      code: 'DEV-AAA111',
      name: 'Front Till 1',
    }));
    expect(toast.success).toHaveBeenCalledWith('This browser is now paired to Front Till 1');
  });

  it('shows paired-device heartbeat status and allows unpairing', async () => {
    mockDevice = baseDeviceState({
      pairedDevice: {
        _id: 'd1',
        code: 'DEV-AAA111',
        name: 'Front Till 1',
        branch: 'Nairobi Main Branch',
        type: 'pos_terminal',
      },
      isPairedOnline: true,
      lastHeartbeatAt: new Date().toISOString(),
    });
    render(<Devices />);

    const banner = await screen.findByTestId('device-paired-banner');
    expect(banner.textContent).toContain('Front Till 1');
    expect(banner.textContent).toContain('DEV-AAA111');
    expect(banner.textContent).toContain('Heartbeat healthy');
    const tillRow = await screen.findByTestId('device-row-DEV-AAA111');
    expect(tillRow.textContent).toContain('Paired');
    expect(screen.getByLabelText('Unpair Front Till 1')).toBeTruthy();

    fireEvent.click(within(banner).getByLabelText('Unpair this device'));
    expect(mockDevice.unpairDevice).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Device unpaired from this browser');
  });

  it('disables a device after confirmation and clears its local pairing', async () => {
    mockDevice = baseDeviceState({
      pairedDevice: {
        _id: 'd1',
        code: 'DEV-AAA111',
        name: 'Front Till 1',
        branch: 'Nairobi Main Branch',
        type: 'pos_terminal',
      },
    });
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    fireEvent.click(screen.getByLabelText('Disable Front Till 1'));

    expect(window.confirm).toHaveBeenCalledWith('Disable Front Till 1? This device will stop syncing immediately.');
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/devices/d1', { isActive: false }));
    expect(mockDevice.unpairDevice).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Front Till 1 disabled');
  });

  it('re-enables a disabled device without confirmation', async () => {
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-CCC333');

    fireEvent.click(screen.getByLabelText('Enable Old Printer'));

    expect(window.confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/devices/d3', { isActive: true }));
    expect(toast.success).toHaveBeenCalledWith('Old Printer enabled');
  });

  it('locks non-admin registration to their own branch and hides branch filtering', async () => {
    mockUser = { _id: 'u-mgr', name: 'Manager', role: 'manager', businessId: 'b1', branch: 'Westlands Branch' };
    render(<Devices />);
    await screen.findByTestId('device-row-DEV-AAA111');

    expect(screen.queryByLabelText('Branch filter')).toBeNull();
    fireEvent.click(screen.getByTestId('devices-add-button'));
    const dialog = screen.getByRole('dialog', { name: 'Register device' });
    const branchSelect = within(dialog).getByLabelText('Branch');
    expect(branchSelect.disabled).toBe(true);
    expect(branchSelect.value).toBe('Westlands Branch');
    expect(Array.from(branchSelect.options).map((option) => option.value)).toEqual(['Westlands Branch']);
  });
});
