import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

let configured = false;

export default async function createFallbackBarcodeDetector(formats) {
  if (!configured) {
    prepareZXingModule({
      overrides: {
        locateFile: (file) => (file.endsWith('.wasm') ? wasmUrl : file),
      },
    });
    configured = true;
  }
  return new BarcodeDetector({ formats });
}
