export const BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'qr_code',
];

async function createNativeDetector() {
  const NativeDetector = typeof window !== 'undefined' ? window.BarcodeDetector : null;
  if (typeof NativeDetector !== 'function') return null;
  try {
    let formats = BARCODE_FORMATS;
    if (typeof NativeDetector.getSupportedFormats === 'function') {
      const supported = await NativeDetector.getSupportedFormats();
      if (Array.isArray(supported) && supported.length) {
        formats = BARCODE_FORMATS.filter((format) => supported.includes(format));
        if (!formats.length) return null;
      }
    }
    return new NativeDetector({ formats });
  } catch {
    return null;
  }
}

export async function createBarcodeDetector({ skipNative = false } = {}) {
  if (!skipNative) {
    const nativeDetector = await createNativeDetector();
    if (nativeDetector) return nativeDetector;
  }
  const { default: createFallback } = await import('./barcodeFallback');
  return createFallback(BARCODE_FORMATS);
}
