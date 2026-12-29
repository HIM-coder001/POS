const CLOUDINARY_URL_RE = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;
const TRANSFORM_SEGMENT_RE = /^(?:w|h|c|q|f|g|fl|d|e|u|l|o|r|b|t|ar|co|x|y)_/;
const VERSION_SEGMENT_RE = /^v\d+$/;

const RESIZABLE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const PASS_THROUGH_MIMES = new Set(['image/gif']);
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_GIF_BYTES = 2 * 1024 * 1024;

function parseCloudinaryUrl(url) {
  if (typeof url !== 'string') return null;
  const match = url.match(CLOUDINARY_URL_RE);
  if (!match) return null;

  const segments = match[2].split('/');
  let version = '';
  while (segments.length > 1 && (TRANSFORM_SEGMENT_RE.test(segments[0]) || VERSION_SEGMENT_RE.test(segments[0]))) {
    const seg = segments.shift();
    if (VERSION_SEGMENT_RE.test(seg) && !version) version = seg;
  }
  return { base: match[1], version, rest: segments.join('/') };
}

export function cloudinaryThumb(url, size = 96) {
  const parsed = parseCloudinaryUrl(url);
  if (!parsed) return url || '';
  const dim = Math.max(16, Math.round(Number(size) || 96));
  const versionPart = parsed.version ? `${parsed.version}/` : '';
  return `${parsed.base}w_${dim},h_${dim},c_fill,f_auto,q_auto/${versionPart}${parsed.rest}`;
}

export function cloudinaryCard(url, width = 400) {
  const parsed = parseCloudinaryUrl(url);
  if (!parsed) return url || '';
  const dim = Math.max(64, Math.round(Number(width) || 400));
  const versionPart = parsed.version ? `${parsed.version}/` : '';
  return `${parsed.base}w_${dim},h_${dim},c_limit,f_auto,q_auto/${versionPart}${parsed.rest}`;
}

export function extractCloudinaryPublicId(url) {
  const parsed = parseCloudinaryUrl(url);
  if (!parsed || !parsed.rest) return '';
  const publicId = parsed.rest.replace(/\.[a-zA-Z0-9]{2,5}$/, '');
  if (publicId.split('/').includes('..')) return '';
  return publicId;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await createImageBitmap(file);
    }
    if (bitmap) {
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This image file could not be opened.'));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, cleanup: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function resizeImageFile(file, { maxDimension = 800, quality = 0.82 } = {}) {
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }
  const mime = file.type.toLowerCase();
  if (!RESIZABLE_MIMES.has(mime) && !PASS_THROUGH_MIMES.has(mime)) {
    throw new Error('Only JPG, PNG, WEBP, AVIF or GIF images are supported.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image is too large (maximum 20 MB).');
  }
  if (mime === 'image/gif') {
    if (file.size > MAX_GIF_BYTES) {
      throw new Error('Animated GIFs must be under 2 MB. Use a still JPG, PNG or WEBP for larger photos.');
    }
    return { dataUrl: await readFileAsDataUrl(file), width: 0, height: 0 };
  }

  const { source, width, height, cleanup } = await loadImageSource(file);
  try {
    const longest = Math.max(width || maxDimension, height || maxDimension);
    const scale = Math.min(1, maxDimension / longest);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image resizing is not available in this browser.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    return { dataUrl, width: targetW, height: targetH };
  } finally {
    cleanup?.();
  }
}
