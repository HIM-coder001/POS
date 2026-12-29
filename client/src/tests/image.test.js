import { describe, expect, it } from 'vitest';
import { cloudinaryCard, cloudinaryThumb, extractCloudinaryPublicId, resizeImageFile } from '../lib/image';

const CLOUD_URL = 'https://res.cloudinary.com/dza/image/upload/w_800,h_800,c_limit/q_auto:good/f_auto/v1720000000/duka/shop-1/milk-123.png';
const RAW_CLOUD_URL = 'https://res.cloudinary.com/dza/image/upload/v1720000000/duka/shop-1/milk-123.png';
const EXTERNAL_URL = 'https://cdn.example.com/products/milk.jpg';

describe('cloudinary URL helpers', () => {
  it('builds small square thumbnails and replaces existing leading transforms', () => {
    const thumb = cloudinaryThumb(CLOUD_URL, 96);
    expect(thumb).toBe('https://res.cloudinary.com/dza/image/upload/w_96,h_96,c_fill,f_auto,q_auto/v1720000000/duka/shop-1/milk-123.png');
  });

  it('builds width-limited card URLs without forced upscaling', () => {
    const card = cloudinaryCard(RAW_CLOUD_URL, 400);
    expect(card).toBe('https://res.cloudinary.com/dza/image/upload/w_400,h_400,c_limit,f_auto,q_auto/v1720000000/duka/shop-1/milk-123.png');
  });

  it('returns non-Cloudinary URLs unchanged and handles empty input', () => {
    expect(cloudinaryThumb(EXTERNAL_URL, 96)).toBe(EXTERNAL_URL);
    expect(cloudinaryCard(EXTERNAL_URL, 400)).toBe(EXTERNAL_URL);
    expect(cloudinaryThumb('')).toBe('');
    expect(cloudinaryThumb(undefined)).toBe('');
  });

  it('extracts publicIds for legacy and current Cloudinary URLs', () => {
    expect(extractCloudinaryPublicId(CLOUD_URL)).toBe('duka/shop-1/milk-123');
    expect(extractCloudinaryPublicId(RAW_CLOUD_URL)).toBe('duka/shop-1/milk-123');
    expect(extractCloudinaryPublicId(EXTERNAL_URL)).toBe('');
  });

  it('refuses to derive traversal publicIds', () => {
    expect(extractCloudinaryPublicId('https://res.cloudinary.com/dza/image/upload/v1/duka/../secret.png')).toBe('');
  });
});

describe('resizeImageFile validation', () => {
  it('rejects non-image files before touching canvas', async () => {
    await expect(resizeImageFile(new File(['hello'], 'notes.txt', { type: 'text/plain' })))
      .rejects.toThrow(/image file/i);
  });

  it('rejects unsupported image formats', async () => {
    await expect(resizeImageFile(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })))
      .rejects.toThrow(/Only JPG/i);
  });

  it('rejects oversized animated GIFs so base64 stays within body limits', async () => {
    const gif = new File(['x'], 'big.gif', { type: 'image/gif' });
    Object.defineProperty(gif, 'size', { value: 3 * 1024 * 1024 });
    await expect(resizeImageFile(gif)).rejects.toThrow(/under 2 MB/i);
  });
});
