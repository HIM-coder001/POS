import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import BarcodeScannerModal from '../components/BarcodeScannerModal';

const detectorMock = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock('../lib/barcodeDetector', () => ({
  createBarcodeDetector: (...args) => detectorMock.create(...args),
}));

function setCoarsePointer(coarse) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes('pointer: coarse') ? coarse : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function setSecureContext(value) {
  Object.defineProperty(window, 'isSecureContext', {
    configurable: true,
    value,
  });
}

function setMediaDevices(getUserMedia) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

describe('BarcodeScannerModal', () => {
  const originalIsSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalReadyState = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState');
  let rafId;
  let rafCallbacks;
  let playSpy;
  let pauseSpy;

  beforeEach(() => {
    vi.clearAllMocks();
    detectorMock.create.mockReset();
    setCoarsePointer(false);
    setSecureContext(true);
    rafId = 0;
    rafCallbacks = new Map();
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
      rafId += 1;
      rafCallbacks.set(rafId, callback);
      return rafId;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn((id) => {
      rafCallbacks.delete(id);
    }));
    playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 4,
    });
  });

  afterEach(() => {
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    if (originalIsSecureContext) {
      Object.defineProperty(window, 'isSecureContext', originalIsSecureContext);
    } else {
      delete window.isSecureContext;
    }
    if (originalMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
    } else {
      delete navigator.mediaDevices;
    }
    if (originalReadyState) {
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', originalReadyState);
    } else {
      delete HTMLMediaElement.prototype.readyState;
    }
    vi.unstubAllGlobals();
  });

  it('accepts a barcode entered manually', () => {
    setMediaDevices(vi.fn());
    const onDetected = vi.fn();
    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={onDetected} />);

    fireEvent.change(screen.getByLabelText('Enter barcode manually'), {
      target: { value: '  6001234567890 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use' }));

    expect(onDetected).toHaveBeenCalledWith('6001234567890');
  });

  it('asks for a code before submitting an empty manual entry', () => {
    setMediaDevices(vi.fn());
    const onDetected = vi.fn();
    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={onDetected} />);

    fireEvent.click(screen.getByRole('button', { name: 'Use' }));

    expect(screen.getByRole('alert').textContent).toContain('Enter a barcode to continue.');
    expect(onDetected).not.toHaveBeenCalled();
  });

  it('explains the HTTPS requirement when the camera cannot be used', () => {
    setCoarsePointer(true);
    setSecureContext(false);
    const getUserMedia = vi.fn();
    setMediaDevices(getUserMedia);

    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={vi.fn()} />);

    expect(screen.getByText(/secure HTTPS connection/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Scan with camera/i })).toBeNull();
    expect(screen.getByLabelText('Enter barcode manually')).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('reports camera permission errors and keeps manual entry available', async () => {
    setMediaDevices(vi.fn().mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' })));

    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Scan with camera/i }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/permission was denied/i);
    expect(screen.getByLabelText('Enter barcode manually')).toBeTruthy();
  });

  it('auto-starts the camera on touch devices', async () => {
    setCoarsePointer(true);
    const stopTrack = vi.fn();
    const track = { stop: stopTrack, getCapabilities: () => ({ torch: true }), applyConstraints: vi.fn() };
    const mediaStream = { getTracks: () => [track], getVideoTracks: () => [track] };
    const getUserMedia = vi.fn().mockResolvedValue(mediaStream);
    setMediaDevices(getUserMedia);
    detectorMock.create.mockResolvedValue({ detect: vi.fn().mockResolvedValue([]) });

    const { unmount } = render(<BarcodeScannerModal onClose={vi.fn()} onDetected={vi.fn()} />);

    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Stop camera' })).toBeTruthy();
    unmount();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('decodes a camera frame, stops the stream, and returns the code', async () => {
    const stopTrack = vi.fn();
    const track = { stop: stopTrack, getCapabilities: () => ({}), applyConstraints: vi.fn() };
    const mediaStream = { getTracks: () => [track], getVideoTracks: () => [track] };
    setMediaDevices(vi.fn().mockResolvedValue(mediaStream));
    const detect = vi.fn().mockResolvedValue([{ rawValue: '1234567890123' }]);
    detectorMock.create.mockResolvedValue({ detect });
    const onDetected = vi.fn();

    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={onDetected} />);
    fireEvent.click(screen.getByRole('button', { name: /Scan with camera/i }));

    await waitFor(() => expect(requestAnimationFrame).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop camera' })).toBeTruthy());

    const pending = [...rafCallbacks.entries()].at(-1);
    expect(pending).toBeTruthy();
    rafCallbacks.delete(pending[0]);
    await act(async () => {
      await pending[1](500);
    });

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('1234567890123'));
    expect(detect).toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('switches to the bundled ZXing fallback when native detection throws', async () => {
    const track = { stop: vi.fn(), getCapabilities: () => ({}), applyConstraints: vi.fn() };
    const mediaStream = { getTracks: () => [track], getVideoTracks: () => [track] };
    setMediaDevices(vi.fn().mockResolvedValue(mediaStream));
    const nativeDetect = vi.fn().mockRejectedValue(new Error('native detector failed'));
    const fallbackDetect = vi.fn().mockResolvedValue([{ rawValue: '777888999' }]);
    detectorMock.create
      .mockResolvedValueOnce({ detect: nativeDetect })
      .mockResolvedValueOnce({ detect: fallbackDetect });
    const onDetected = vi.fn();

    render(<BarcodeScannerModal onClose={vi.fn()} onDetected={onDetected} />);
    fireEvent.click(screen.getByRole('button', { name: /Scan with camera/i }));

    await waitFor(() => expect(requestAnimationFrame).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop camera' })).toBeTruthy());

    const first = [...rafCallbacks.entries()].at(-1);
    rafCallbacks.delete(first[0]);
    await act(async () => {
      await first[1](500);
    });

    await waitFor(() => expect(rafCallbacks.size).toBeGreaterThan(0));
    const next = [...rafCallbacks.entries()].at(-1);
    rafCallbacks.delete(next[0]);
    await act(async () => {
      await next[1](1000);
    });

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('777888999'));
    expect(detectorMock.create).toHaveBeenLastCalledWith({ skipNative: true });
    expect(nativeDetect).toHaveBeenCalled();
    expect(fallbackDetect).toHaveBeenCalled();
  });
});
