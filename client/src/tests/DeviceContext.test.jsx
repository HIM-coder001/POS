import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { DEVICE_STORAGE_KEY, DeviceProvider, useDevice } from '../context/DeviceContext';

let mockUser = { token: null };

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}));

function Consumer() {
  const {
    pairedDevice,
    pairDevice,
    unpairDevice,
    isPairedOnline,
    heartbeatError,
  } = useDevice();
  return (
    <div>
      <span data-testid="paired">{pairedDevice?.name || 'none'}</span>
      <span data-testid="paired-branch">{pairedDevice?.branch || ''}</span>
      <span data-testid="online">{String(isPairedOnline)}</span>
      <span data-testid="heartbeat-error">{heartbeatError}</span>
      <button type="button" onClick={() => pairDevice({ _id: 'd1', code: 'DEV-ABC123', name: 'Front Till 1', branch: 'Main', type: 'pos_terminal' })}>
        pair
      </button>
      <button type="button" onClick={() => unpairDevice()}>
        unpair
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <DeviceProvider>
      <Consumer />
    </DeviceProvider>
  );
}

describe('DeviceContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUser = { token: null };
  });

  it('pairs and unpairs a device through localStorage', () => {
    renderProvider();

    expect(screen.getByTestId('paired').textContent).toBe('none');
    fireEvent.click(screen.getByText('pair'));

    expect(screen.getByTestId('paired').textContent).toBe('Front Till 1');
    expect(screen.getByTestId('paired-branch').textContent).toBe('Main');
    const stored = JSON.parse(localStorage.getItem(DEVICE_STORAGE_KEY));
    expect(stored).toMatchObject({
      _id: 'd1',
      code: 'DEV-ABC123',
      name: 'Front Till 1',
      branch: 'Main',
      type: 'pos_terminal',
    });
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('unpair'));
    expect(screen.getByTestId('paired').textContent).toBe('none');
    expect(localStorage.getItem(DEVICE_STORAGE_KEY)).toBeNull();
  });

  it('sends a heartbeat for a stored device and syncs metadata from the response', async () => {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({
      _id: 'd1',
      code: 'DEV-ABC123',
      name: 'Front Till 1',
      branch: 'Main',
      type: 'pos_terminal',
    }));
    mockUser = { token: 'jwt-token' };
    api.post.mockResolvedValue({
      data: {
        ok: true,
        online: true,
        device: {
          _id: 'd1',
          name: 'Front Till 1',
          branch: 'Westlands Branch',
          type: 'tablet',
          lastSeenAt: '2026-12-30T10:00:00.000Z',
        },
      },
    });

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('online').textContent).toBe('true'));
    expect(api.post).toHaveBeenCalledWith('/devices/heartbeat', {
      deviceId: 'd1',
      code: 'DEV-ABC123',
    });
    expect(screen.getByTestId('paired-branch').textContent).toBe('Westlands Branch');
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem(DEVICE_STORAGE_KEY))).toMatchObject({
        branch: 'Westlands Branch',
        type: 'tablet',
      });
    });
  });

  it('clears pairing when the device has been disabled', async () => {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({
      _id: 'd1',
      code: 'DEV-ABC123',
      name: 'Front Till 1',
      branch: 'Main',
      type: 'pos_terminal',
    }));
    mockUser = { token: 'jwt-token' };
    api.post.mockRejectedValue({
      response: {
        status: 403,
        data: { message: 'This device has been disabled by an administrator' },
      },
    });

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('paired').textContent).toBe('none'));
    expect(localStorage.getItem(DEVICE_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('online').textContent).toBe('false');
    expect(screen.getByTestId('heartbeat-error').textContent).toContain('disabled');
    expect(toast.error).toHaveBeenCalledWith('Paired device was disabled. Pairing cleared.');
  });

  it('clears pairing when the device no longer exists', async () => {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({
      _id: 'd-missing',
      code: 'DEV-GONE01',
      name: 'Old Till',
      branch: 'Main',
      type: 'pos_terminal',
    }));
    mockUser = { token: 'jwt-token' };
    api.post.mockRejectedValue({
      response: { status: 404, data: { message: 'Device not found' } },
    });

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('paired').textContent).toBe('none'));
    expect(localStorage.getItem(DEVICE_STORAGE_KEY)).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Paired device no longer exists. Pairing cleared.');
  });

  it('marks the device offline on transient heartbeat failures without clearing pairing', async () => {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({
      _id: 'd1',
      code: 'DEV-ABC123',
      name: 'Front Till 1',
      branch: 'Main',
      type: 'pos_terminal',
    }));
    mockUser = { token: 'jwt-token' };
    api.post.mockRejectedValue({ response: { status: 500 } });

    renderProvider();

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(screen.getByTestId('paired').textContent).toBe('Front Till 1');
    expect(screen.getByTestId('online').textContent).toBe('false');
    expect(localStorage.getItem(DEVICE_STORAGE_KEY)).not.toBeNull();
  });
});
