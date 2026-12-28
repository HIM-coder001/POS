const express = require('express');
const axios = require('axios');
const dns = require('dns');
const net = require('net');
const cloudinary = require('../config/cloudinary');
const { protect, requireRole } = require('../middleware/auth');
const { businessIdOf } = require('../utils/tenant');
const logger = require('../utils/logger');

const router = express.Router();

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CLOUDINARY_TIMEOUT_MS = 20000;
const REMOTE_FETCH_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 2;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const isPrivateIpv4 = (ip) => {
  if (net.isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, reserved 240/4, and broadcast
  );
};

const ipv6ToBytes = (rawIpv6) => {
  let value = String(rawIpv6).replace(/^\[|\]$/g, '').split('%')[0];
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    if (lastColon < 0) return null;
    const v4 = value.slice(lastColon + 1);
    if (net.isIP(v4) !== 4) return null;
    const octets = v4.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = value.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const words = [...head, ...Array(missing).fill('0'), ...tail];
  if (words.length !== 8) return null;

  const bytes = [];
  for (const word of words) {
    if (!/^[0-9a-f]{1,4}$/i.test(word)) return null;
    const n = parseInt(word, 16);
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  return bytes;
};

const isPrivateIpv6 = (rawIp) => {
  const clean = String(rawIp).replace(/^\[|\]$/g, '').split('%')[0];
  const bytes = ipv6ToBytes(clean);
  if (!bytes) return false;

  // Unspecified :: and loopback ::1 (plus IPv4-compatible ::/96).
  if (bytes.slice(0, 15).every((byte) => byte === 0)) return true;

  const firstWord = (bytes[0] << 8) | bytes[1];
  if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8 multicast

  // IPv4-compatible ::/96 block and IPv4-mapped IPv6 ::ffff:x.x.x.x.
  if (bytes.slice(0, 12).every((byte) => byte === 0)) return true;
  if (bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isPrivateIpv4(bytes.slice(12).join('.'));
  }
  return false;
};

const isPrivateIp = (ip) => {
  const clean = String(ip || '').trim().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(clean);
  if (version === 4) return isPrivateIpv4(clean);
  if (version === 6) return isPrivateIpv6(clean);
  return false;
};

const cleanHostname = (hostname) => String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();

const parseAndValidateRemoteUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) {
    throw httpError(400, 'Invalid image URL');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw httpError(400, 'Invalid image URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw httpError(400, 'Image URL must use http or https');
  }
  if (parsed.username || parsed.password) {
    throw httpError(400, 'Image URL must not contain embedded credentials');
  }
  if (parsed.port && !['80', '443'].includes(parsed.port)) {
    throw httpError(400, 'Image URL port is not allowed');
  }
  const host = cleanHostname(parsed.hostname);
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw httpError(400, 'Image URL host is not allowed');
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw httpError(400, 'Image URL points to a private network address');
  }
  return parsed;
};

const assertPublicRemoteTarget = async (parsedUrl) => {
  const host = cleanHostname(parsedUrl.hostname);
  let addresses;
  if (net.isIP(host)) {
    addresses = [{ address: host }];
  } else {
    try {
      addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
    } catch {
      throw httpError(400, 'Image URL host could not be resolved');
    }
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw httpError(400, 'Image URL host could not be resolved');
  }
  if (addresses.some((entry) => isPrivateIp(entry.address))) {
    throw httpError(400, 'Image URL resolves to a private or reserved network address');
  }
};

const downloadRemoteImage = async (initialUrl) => {
  let currentUrl = parseAndValidateRemoteUrl(initialUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    // eslint-disable-next-line no-await-in-loop
    await assertPublicRemoteTarget(currentUrl);

    let response;
    try {
      // eslint-disable-next-line no-await-in-loop
      response = await axios.get(currentUrl.toString(), {
        responseType: 'arraybuffer',
        timeout: REMOTE_FETCH_TIMEOUT_MS,
        maxRedirects: 0,
        maxContentLength: MAX_IMAGE_BYTES,
        maxBodyLength: MAX_IMAGE_BYTES,
        headers: { Accept: 'image/*' },
        validateStatus: (status) => (status >= 200 && status < 400),
      });
    } catch (err) {
      if (err?.statusCode) throw err;
      if (err?.code === 'ECONNABORTED' || /maxContentLength/i.test(err?.message || '')) {
        throw httpError(413, 'Image must be smaller than 5MB');
      }
      throw httpError(400, 'Unable to fetch remote image URL');
    }

    const status = response.status;
    if (status >= 300 && status < 400) {
      if (hop === MAX_REDIRECTS) throw httpError(400, 'Image URL has too many redirects');
      const location = response.headers?.location || response.headers?.Location;
      if (!location) throw httpError(400, 'Invalid image URL redirect');
      try {
        currentUrl = parseAndValidateRemoteUrl(new URL(String(location), currentUrl).toString());
      } catch (redirectErr) {
        if (redirectErr?.statusCode) throw redirectErr;
        throw httpError(400, 'Invalid image URL redirect');
      }
      continue;
    }

    const contentType = String(response.headers?.['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!contentType.startsWith('image/') || !ALLOWED_MIME_TYPES.has(contentType)) {
      throw httpError(400, 'Remote file must be a JPEG, PNG, WebP, GIF, or AVIF image');
    }

    const contentLength = Number(response.headers?.['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
      throw httpError(413, 'Image must be smaller than 5MB');
    }

    const buffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || '');
    if (!buffer.length) throw httpError(400, 'Remote image is empty');
    if (buffer.length > MAX_IMAGE_BYTES) throw httpError(413, 'Image must be smaller than 5MB');

    return { dataUri: `data:${contentType};base64,${buffer.toString('base64')}`, contentType, size: buffer.length };
  }

  throw httpError(400, 'Image URL has too many redirects');
};

const parseBase64Image = (data) => {
  if (typeof data !== 'string' || !data.startsWith('data:image/')) {
    throw httpError(400, 'Invalid image data. Must be a base64 data URL.');
  }
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(data);
  const mime = match ? match[1].toLowerCase() : '';
  if (!match || !ALLOWED_MIME_TYPES.has(mime)) {
    throw httpError(400, 'Image must be a JPEG, PNG, WebP, GIF, or AVIF');
  }
  const base64 = match[2].replace(/\s/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) {
    throw httpError(400, 'Invalid base64 image data');
  }
  if (Math.floor((base64.length * 3) / 4) > MAX_IMAGE_BYTES + 4) {
    throw httpError(413, 'Image must be smaller than 5MB');
  }
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) throw httpError(400, 'Invalid base64 image data');
  if (buffer.length > MAX_IMAGE_BYTES) throw httpError(413, 'Image must be smaller than 5MB');
  return `data:${mime};base64,${base64}`;
};

const isAllowedPublicId = (publicId, user) => {
  if (typeof publicId !== 'string' || !publicId || publicId.length > 300) return false;
  if (!/^duka\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(publicId)) return false;
  const segments = publicId.split('/');
  if (segments.some((segment) => segment === '.' || segment === '..')) return false;
  const owner = businessIdOf(user);
  if (owner) return publicId.startsWith(`duka/${owner}/`);
  return publicId.startsWith('duka/');
};

const uploadOptionsFor = (folder) => ({
  folder,
  resource_type: 'image',
  timeout: CLOUDINARY_TIMEOUT_MS,
  transformation: [
    { width: 800, height: 800, crop: 'limit' },
    { quality: 'auto:good' },
    { fetch_format: 'auto' },
  ],
});

// POST /api/upload/image
// Body: { data: "data:image/jpeg;base64,..." } OR { url: "https://..." }
// Returns: { url, publicId, width, height }
router.post('/image', protect, async (req, res) => {
  try {
    const { data, url } = req.body || {};
    const folder = `duka/${businessIdOf(req.user) || 'legacy'}`;
    const options = uploadOptionsFor(folder);

    let payload;
    if (data) {
      payload = parseBase64Image(data);
    } else if (url) {
      const remote = await downloadRemoteImage(url);
      payload = remote.dataUri;
    } else {
      return res.status(400).json({ message: 'Provide either data (base64) or url.' });
    }

    const result = await cloudinary.uploader.upload(payload, options);

    return res.json({
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
    });
  } catch (err) {
    if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    logger.error('Cloudinary upload failed', { error: err?.message || 'Unknown error' });
    return res.status(500).json({ message: 'Image upload failed' });
  }
});

// DELETE /api/upload/image/:publicId — remove own-tenant image from Cloudinary
const deleteRoleGuard = typeof requireRole === 'function'
  ? requireRole('admin', 'manager')
  : (req, res, next) => next();

router.delete('/image/:publicId', protect, deleteRoleGuard, async (req, res) => {
  try {
    const rawParam = String(req.params.publicId || '');
    let publicId = rawParam;
    if (rawParam.includes('%')) {
      try {
        publicId = decodeURIComponent(rawParam);
      } catch {
        return res.status(400).json({ message: 'Invalid public ID' });
      }
    }

    if (!isAllowedPublicId(publicId, req.user)) {
      return res.status(400).json({ message: 'Invalid public ID for this business' });
    }

    await cloudinary.uploader.destroy(publicId, { invalidate: true, timeout: CLOUDINARY_TIMEOUT_MS });
    return res.json({ message: 'Image deleted' });
  } catch (err) {
    logger.error('Cloudinary destroy failed', { error: err?.message || 'Unknown error' });
    return res.status(500).json({ message: 'Image delete failed' });
  }
});

module.exports = router;
module.exports.isPrivateIp = isPrivateIp;
module.exports.parseAndValidateRemoteUrl = parseAndValidateRemoteUrl;
module.exports.assertPublicRemoteTarget = assertPublicRemoteTarget;
module.exports.downloadRemoteImage = downloadRemoteImage;
module.exports.isAllowedPublicId = isAllowedPublicId;
module.exports.ALLOWED_MIME_TYPES = ALLOWED_MIME_TYPES;
