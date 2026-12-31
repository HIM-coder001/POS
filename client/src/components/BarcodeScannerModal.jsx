import { useCallback, useEffect, useRef, useState } from 'react';
import { createBarcodeDetector } from '../lib/barcodeDetector';
import { useMediaQuery } from '../hooks/useMediaQuery';

const SCAN_INTERVAL_MS = 220;

function cameraErrorMessage(error) {
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow camera access in your browser settings, or enter the barcode manually.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'No usable camera was found on this device. Enter the barcode manually.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'The camera is already in use by another app. Close it and try again.';
  }
  return 'Camera scanning failed. Enter the barcode manually or try again.';
}

function playSuccessTone() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.06, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.12);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.12);
    oscillator.onended = () => {
      context.close().catch(() => {});
    };
  } catch {
    // Audio feedback is optional.
  }
}

export default function BarcodeScannerModal({
  title = 'Scan product barcode',
  subtitle = 'Use a USB scanner or your device camera.',
  onClose,
  onDetected,
}) {
  const isCoarsePointer = useMediaQuery('(pointer: coarse)');
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState('');
  const [cameraStatus, setCameraStatusState] = useState('idle');
  const cameraStatusRef = useRef('idle');
  const [cameraError, setCameraError] = useState('');
  const [stream, setStream] = useState(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const detectorRef = useRef(null);
  const rafRef = useRef(null);
  const startAttemptRef = useRef(0);
  const lastHandledRef = useRef({ code: '', at: 0 });
  const onCloseRef = useRef(onClose);
  const onDetectedRef = useRef(onDetected);

  const setCameraStatus = useCallback((nextStatus) => {
    cameraStatusRef.current = nextStatus;
    setCameraStatusState(nextStatus);
  }, []);

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext !== false;
  const hasCameraApi = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
  const cameraSupported = isSecure && hasCameraApi;
  const cameraUnavailableMessage = !isSecure
    ? 'Camera scanning needs a secure HTTPS connection. Use a USB scanner or enter the barcode manually.'
    : !hasCameraApi
      ? 'This browser cannot access a camera. Use a USB scanner or enter the barcode manually.'
      : '';

  useEffect(() => {
    onCloseRef.current = onClose;
    onDetectedRef.current = onDetected;
  }, [onClose, onDetected]);

  const releaseStream = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const activeStream = streamRef.current;
    streamRef.current = null;
    activeStream?.getTracks?.().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => () => {
    startAttemptRef.current += 1;
    releaseStream();
    detectorRef.current = null;
  }, [releaseStream]);

  const stopCamera = useCallback(() => {
    startAttemptRef.current += 1;
    releaseStream();
    detectorRef.current = null;
    setStream(null);
    setCameraStatus('idle');
    setCameraError('');
    setTorchAvailable(false);
    setTorchOn(false);
  }, [releaseStream, setCameraStatus]);

  const startCamera = useCallback(async () => {
    if (cameraStatusRef.current === 'starting' || cameraStatusRef.current === 'active') return;
    setCameraError('');
    setManualError('');
    if (!cameraSupported) {
      setCameraStatus('error');
      setCameraError(cameraUnavailableMessage || 'Camera scanning is unavailable on this device.');
      return;
    }

    const attempt = ++startAttemptRef.current;
    releaseStream();
    detectorRef.current = null;
    setCameraStatus('starting');

    let mediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (error) {
      if (attempt !== startAttemptRef.current) return;
      setCameraStatus('error');
      setCameraError(cameraErrorMessage(error));
      return;
    }

    if (attempt !== startAttemptRef.current) {
      mediaStream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = mediaStream;

    let detector;
    try {
      detector = await createBarcodeDetector();
    } catch {
      if (attempt !== startAttemptRef.current) {
        releaseStream();
        return;
      }
      releaseStream();
      setCameraStatus('error');
      setCameraError('The barcode scanner could not start. Enter the barcode manually or try again.');
      return;
    }

    if (attempt !== startAttemptRef.current) {
      releaseStream();
      return;
    }

    detectorRef.current = detector;
    const track = mediaStream.getVideoTracks?.()[0];
    const capabilities = track?.getCapabilities?.();
    setTorchAvailable(Boolean(capabilities?.torch));
    setTorchOn(false);
    setStream(mediaStream);
    setCameraStatus('active');
  }, [cameraSupported, cameraUnavailableMessage, releaseStream, setCameraStatus]);

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return undefined;
    video.srcObject = stream;
    const playPromise = video.play();
    if (playPromise?.catch) playPromise.catch(() => {});
    return () => {
      video.pause();
      video.srcObject = null;
    };
  }, [stream]);

  const handleDetected = useCallback((rawValue) => {
    const code = String(rawValue || '').trim();
    if (!code) return;
    const now = Date.now();
    const last = lastHandledRef.current;
    if (last.code === code && now - last.at < 1500) return;
    lastHandledRef.current = { code, at: now };

    try {
      navigator.vibrate?.(60);
    } catch {
      // Vibration is optional.
    }
    playSuccessTone();
    stopCamera();
    onDetectedRef.current?.(code);
  }, [stopCamera]);

  useEffect(() => {
    if (cameraStatus !== 'active' || !stream) return undefined;
    let cancelled = false;
    let lastScanAt = 0;

    const scanFrame = async (timestamp) => {
      if (cancelled) return;
      const video = videoRef.current;
      const detector = detectorRef.current;
      if (video && detector && video.readyState >= 2 && timestamp - lastScanAt >= SCAN_INTERVAL_MS) {
        lastScanAt = timestamp;
        try {
          const codes = await detector.detect(video);
          if (cancelled) return;
          const rawValue = codes?.find((item) => item?.rawValue?.trim())?.rawValue;
          if (rawValue) {
            handleDetected(rawValue);
            return;
          }
        } catch {
          // Unreadable frames are normal while the camera is moving.
        }
      }
      if (!cancelled) rafRef.current = requestAnimationFrame(scanFrame);
    };

    rafRef.current = requestAnimationFrame(scanFrame);
    return () => {
      cancelled = true;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraStatus, stream, handleDetected]);

  useEffect(() => {
    if (isCoarsePointer) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [isCoarsePointer]);

  useEffect(() => {
    if (!isCoarsePointer || !cameraSupported) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) void startCamera();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isCoarsePointer, cameraSupported, startCamera]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleManualSubmit = (event) => {
    event.preventDefault();
    const code = manualCode.trim();
    if (!code) {
      setManualError('Enter a barcode to continue.');
      inputRef.current?.focus();
      return;
    }
    setManualError('');
    handleDetected(code);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: nextTorch }] });
      setTorchOn(nextTorch);
    } catch {
      setCameraError('This camera does not support the torch.');
    }
  };

  const showVideo = cameraStatus === 'starting' || cameraStatus === 'active';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="barcode-scanner-title"
        className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-surface-container-lowest shadow-overlay pb-[env(safe-area-inset-bottom)] sm:max-w-lg sm:rounded-2xl sm:pb-0"
      >
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/30 px-5 py-4 sm:px-6">
          <div>
            <h3 id="barcode-scanner-title" className="text-title-md font-bold text-on-surface">{title}</h3>
            <p className="mt-1 text-body-sm text-on-surface-variant">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-outline hover:bg-surface-container-low hover:text-primary" aria-label="Close scanner">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {showVideo && (
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-outline-variant/30 bg-black sm:aspect-video">
              <video
                ref={videoRef}
                className="h-full w-full object-cover"
                muted
                playsInline
                autoPlay
              />
              {cameraStatus === 'active' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                  <div className="aspect-[2/1] w-full max-w-[280px] rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                </div>
              )}
              {cameraStatus === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-white">
                  <span className="material-symbols-outlined animate-spin">progress_activity</span>
                  <span className="text-[13px] font-medium">Starting camera…</span>
                </div>
              )}
              {cameraStatus === 'active' && (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-8 text-white">
                  <span className="text-[12px] font-medium">Hold the barcode inside the frame</span>
                  {torchAvailable && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      aria-label={torchOn ? 'Turn torch off' : 'Turn torch on'}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur hover:bg-white/30"
                    >
                      <span className="material-symbols-outlined text-xl">{torchOn ? 'flash_off' : 'flash_on'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {cameraError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {cameraError}
            </p>
          )}

          {!cameraSupported && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
              {cameraUnavailableMessage}
            </p>
          )}

          <div>
            <label className="label" htmlFor="barcode-scanner-input">Enter barcode manually</label>
            <form onSubmit={handleManualSubmit} className="mt-xs flex gap-sm">
              <input
                ref={inputRef}
                id="barcode-scanner-input"
                autoComplete="off"
                spellCheck="false"
                enterKeyHint="done"
                value={manualCode}
                onChange={(event) => {
                  setManualCode(event.target.value);
                  if (manualError) setManualError('');
                }}
                className="input min-w-0 flex-1 font-mono tabular-nums"
                placeholder="Type a code or scan with a USB scanner"
              />
              <button type="submit" className="btn-primary min-h-11 shrink-0 px-4">Use</button>
            </form>
            {manualError && <p role="alert" className="mt-xs text-[13px] text-error">{manualError}</p>}
            <p className="mt-xs text-[12px] text-on-surface-variant">
              USB and Bluetooth scanners work like a keyboard: keep this field focused, then scan.
            </p>
          </div>

          <div className="flex flex-wrap gap-sm">
            {cameraSupported && (cameraStatus === 'idle' || cameraStatus === 'error') && (
              <button type="button" onClick={startCamera} className="btn-primary min-h-11 flex-1 justify-center">
                <span className="material-symbols-outlined text-lg">photo_camera</span>
                {cameraStatus === 'error' ? 'Try camera again' : 'Scan with camera'}
              </button>
            )}
            {cameraStatus === 'active' && (
              <button type="button" onClick={stopCamera} className="btn-secondary min-h-11 flex-1 justify-center">
                Stop camera
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-secondary min-h-11 flex-1 justify-center">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
