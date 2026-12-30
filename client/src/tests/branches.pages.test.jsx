import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import Branches from '../pages/Branches';
import api from '../services/api';

let mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Nairobi Main Branch' };
let mockSettings = { name: 'Duka', rolePermissions: {} };
const mockUpdateUser = vi.fn();
const mockRefreshSettings = vi.fn();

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
  useAuth: () => ({ user: mockUser, updateUser: mockUpdateUser }),
}));
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: mockSettings,
    refreshSettings: mockRefreshSettings,
  }),
}));

const BRANCHES = [
  {
    _id: 'b-main',
    name: 'Nairobi Main Branch',
    location: 'Tom Mboya St, Nairobi',
    phone: '+254 700 000 001',
    isMain: true,
    isActive: true,
    isCurrent: true,
    userCount: 2,
    deviceCount: 3,
  },
  {
    _id: 'b-west',
    name: 'Westlands Branch',
    location: 'Westlands, Nairobi',
    phone: '+254 700 000 002',
    isMain: false,
    isActive: true,
    isCurrent: false,
    userCount: 1,
    deviceCount: 1,
  },
];

function mockLoads(overrides = {}) {
  api.get.mockImplementation((url) => {
    if (url === '/branches') {
      return Promise.resolve({
        data: {
          branches: BRANCHES,
          plan: 'professional',
          limit: 3,
          used: 2,
          currentBranch: 'Nairobi Main Branch',
          ...overrides,
        },
      });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/branches']}>
      <Routes>
        <Route path="/branches" element={<Branches />} />
        <Route path="/dashboard" element={<div>Dashboard route</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Branches page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'u-admin', name: 'Admin', role: 'admin', businessId: 'b1', branch: 'Nairobi Main Branch' };
    mockSettings = { name: 'Duka', rolePermissions: {} };
    mockLoads();
    api.post.mockResolvedValue({ data: { _id: 'b-eld', name: 'Eldoret Branch' } });
    api.put.mockResolvedValue({ data: {} });
    window.confirm = vi.fn(() => true);
  });

  it('renders KPIs, branch rows and current/main badges', async () => {
    renderPage();

    const mainRow = await screen.findByTestId('branch-row-Nairobi Main Branch');
    const westRow = await screen.findByTestId('branch-row-Westlands Branch');
    expect(screen.getByTestId('branches-kpi-active').textContent).toContain('2');
    expect(screen.getByTestId('branches-kpi-limit').textContent).toContain('3');
    expect(screen.getByTestId('branches-kpi-limit').textContent).toContain('professional');
    expect(screen.getByTestId('branches-kpi-current').textContent).toContain('Nairobi Main Branch');
    expect(screen.getByTestId('branches-kpi-managed').textContent).toContain('2');

    expect(mainRow.textContent).toContain('Main');
    expect(mainRow.textContent).toContain('Current branch');
    expect(mainRow.textContent).toContain('Tom Mboya St, Nairobi');
    expect(mainRow.textContent).toContain('2 active users');
    expect(mainRow.textContent).toContain('3 active devices');
    expect(westRow.textContent).toContain('Westlands Branch');
    expect(westRow.textContent).toContain('1 active user · 1 active device');
    expect(screen.getByTestId('branches-add-button').disabled).toBe(false);
  });

  it('disables adding branches and warns once the plan limit is reached', async () => {
    mockLoads({ plan: 'starter', limit: 1, used: 1 });
    renderPage();

    await screen.findByTestId('branch-row-Nairobi Main Branch');
    expect(screen.getByTestId('branches-add-button').disabled).toBe(true);
    expect(screen.getByText(/plan allows 1 active branches/i)).toBeTruthy();
  });

  it('creates a branch through the modal and refreshes the directory', async () => {
    renderPage();
    await screen.findByTestId('branch-row-Nairobi Main Branch');

    fireEvent.click(screen.getByTestId('branches-add-button'));
    const dialog = screen.getByRole('dialog', { name: 'Add branch' });
    fireEvent.change(within(dialog).getByLabelText('Branch Name'), { target: { value: 'Eldoret Branch' } });
    fireEvent.change(within(dialog).getByLabelText('Location'), { target: { value: 'Kenyatta St, Eldoret' } });
    fireEvent.change(within(dialog).getByLabelText('Phone'), { target: { value: '+254 700 000 003' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Branch' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/branches', {
        name: 'Eldoret Branch',
        location: 'Kenyatta St, Eldoret',
        phone: '+254 700 000 003',
      });
    });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenCalledWith('Branch created');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits branch details without submitting the immutable name', async () => {
    renderPage();
    await screen.findByTestId('branch-row-Westlands Branch');

    fireEvent.click(screen.getByLabelText('Edit Westlands Branch'));
    const dialog = screen.getByRole('dialog', { name: 'Edit branch' });
    const nameInput = within(dialog).getByLabelText('Branch Name');
    expect(nameInput.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Location'), { target: { value: 'Museum Hill, Nairobi' } });
    fireEvent.change(within(dialog).getByLabelText('Phone'), { target: { value: '0712345678' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update Branch' }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/branches/b-west', {
        location: 'Museum Hill, Nairobi',
        phone: '0712345678',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Branch updated');
  });

  it('switches the active branch and refreshes settings', async () => {
    api.post.mockResolvedValue({
      data: {
        _id: 'u-admin',
        branch: 'Westlands Branch',
        permissions: ['branches', 'devices'],
      },
    });
    renderPage();
    await screen.findByTestId('branch-row-Westlands Branch');

    fireEvent.click(screen.getByLabelText('Switch to Westlands Branch'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/branches/b-west/switch');
    });
    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({
        branch: 'Westlands Branch',
        permissions: ['branches', 'devices'],
      });
    });
    expect(mockRefreshSettings).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Switched to Westlands Branch');
    expect(await screen.findByText('Dashboard route')).toBeTruthy();
  });

  it('confirms before disabling a non-main branch and never offers disabling main', async () => {
    renderPage();
    await screen.findByTestId('branch-row-Westlands Branch');

    expect(screen.queryByLabelText('Disable Nairobi Main Branch')).toBeNull();
    fireEvent.click(screen.getByLabelText('Disable Westlands Branch'));

    expect(window.confirm).toHaveBeenCalledWith('Disable Westlands Branch? Devices on this branch will be signed out.');
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/branches/b-west', { isActive: false });
    });
    expect(toast.success).toHaveBeenCalledWith('Westlands Branch disabled');
  });

  it('hides management actions when the user lacks the branches permission', async () => {
    mockUser = { _id: 'u-cashier', name: 'Cashier', role: 'cashier', businessId: 'b1', branch: 'Nairobi Main Branch' };
    mockSettings = { name: 'Duka', rolePermissions: { cashier: ['pos'] } };
    mockLoads();
    renderPage();

    await screen.findByTestId('branch-row-Nairobi Main Branch');
    expect(screen.getByText(/Managing them requires the branch management permission/i)).toBeTruthy();
    expect(screen.getByTestId('branches-add-button').disabled).toBe(true);
    expect(screen.getByLabelText('Edit Nairobi Main Branch').disabled).toBe(true);
  });
});
