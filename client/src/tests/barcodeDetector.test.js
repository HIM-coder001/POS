import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BARCODE_FORMATS, createBarcodeDetector } from '../lib/barcodeDetector';

const fallbackMock = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock('../lib/barcodeFallback', () => ({
  default: (...args) => fallbackMock.create(...args),
}));

describe('createBarcodeDetector', () => {
  const originalBarcodeDetector = window.BarcodeDetector;

  beforeEach(() => {
    fallbackMock.create.mockReset();
    delete window.BarcodeDetector;
  });

  afterEach(() => {
    if (originalBarcodeDetector === undefined) {
      delete window.BarcodeDetector;
    } else {
      window.BarcodeDetector = originalBarcodeDetector;
    }
  });

  it('uses the native BarcodeDetector with supported retail formats', async () => {
    class NativeDetector {
      constructor(options) {
        this.options = options;
      }

      static async getSupportedFormats() {
        return ['ean_13', 'code_128', 'qr_code'];
      }
    }
    window.BarcodeDetector = NativeDetector;

    const detector = await createBarcodeDetector();

    expect(detector).toBeInstanceOf(NativeDetector);
    expect(detector.options.formats).toEqual(['ean_13', 'code_128', 'qr_code']);
    expect(fallbackMock.create).not.toHaveBeenCalled();
  });

  it('falls back to the ZXing detector when the browser has no native detector', async () => {
    const fallbackDetector = { detect: vi.fn() };
    fallbackMock.create.mockResolvedValue(fallbackDetector);

    const detector = await createBarcodeDetector();

    expect(fallbackMock.create).toHaveBeenCalledWith(BARCODE_FORMATS);
    expect(detector).toBe(fallbackDetector);
  });

  it('falls back when the native detector throws during setup', async () => {
    class BrokenDetector {
      constructor() {
        throw new Error('not supported');
      }
    }
    window.BarcodeDetector = BrokenDetector;
    const fallbackDetector = { detect: vi.fn() };
    fallbackMock.create.mockResolvedValue(fallbackDetector);

    const detector = await createBarcodeDetector();

    expect(fallbackMock.create).toHaveBeenCalledWith(BARCODE_FORMATS);
    expect(detector).toBe(fallbackDetector);
  });

  it('bypasses the native detector when skipNative is requested', async () => {
    class NativeDetector {
      static async getSupportedFormats() {
        return ['ean_13'];
      }
    }
    window.BarcodeDetector = NativeDetector;
    const fallbackDetector = { detect: vi.fn() };
    fallbackMock.create.mockResolvedValue(fallbackDetector);

    const detector = await createBarcodeDetector({ skipNative: true });

    expect(fallbackMock.create).toHaveBeenCalledWith(BARCODE_FORMATS);
    expect(detector).toBe(fallbackDetector);
  });
});
