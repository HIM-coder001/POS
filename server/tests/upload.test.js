let mockCurrentUser = {
  _id: 'user-upload-1',
  businessId: 'biz-upload-1',
  role: 'admin',
};

jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = mockCurrentUser;
    next();
  },
  requireRole: (...roles) => (req, res, next) => {
    if (roles.includes(req.user?.role)) return next();
    return res.status(403).json({ message: 'Forbidden' });
  },
}));

jest.mock('../config/cloudinary', () => ({
  uploader: {
    upload: jest.fn(),
    destroy: jest.fn(),
  },
}));

jest.mock('axios', () => ({
  get: jest.fn(),
}));

jest.mock('../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const dns = require('dns');
const axios = require('axios');
const cloudinary = require('../config/cloudinary');
const uploadModule = require('../routes/upload');

const router = uploadModule;
const { isPrivateIp, parseAndValidateRemoteUrl } = uploadModule;

const app = express();
app.use(express.json({ limit: '3mb' }));
app.use('/api/upload', router);

const PNG_BASE64 = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');

describe('upload SSRF and image validation helpers', () => {
  it('identifies private, loopback, link-local, reserved, and IPv4-mapped IPv6 addresses', () => {
    const privateIps = [
      '0.0.0.0',
      '10.1.2.3',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.1',
      '192.168.1.10',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      'fc00::1',
      'fdff::1234',
      'fe80::1',
      'ff02::1',
      '::ffff:10.0.0.1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
    ];
    for (const ip of privateIps) expect(isPrivateIp(ip)).toBe(true);

    const publicIps = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.63.255.255', '2001:4860:4860::8888'];
    for (const ip of publicIps) expect(isPrivateIp(ip)).toBe(false);
    expect(isPrivateIp('not-an-ip')).toBe(false);
  });

  it('rejects non-http protocols, credentials, bad ports, localhost, and private IP literals', () => {
    const invalidUrls = [
      'file:///etc/passwd',
      'ftp://example.com/a.png',
      'http://user:pass@example.com/a.png',
      'http://example.com:8080/a.png',
      'http://localhost/a.png',
      'http://127.0.0.1/a.png',
      'http://[::1]/a.png',
    ];
    for (const url of invalidUrls) {
      expect(() => parseAndValidateRemoteUrl(url)).toThrow();
    }
  });
});

describe('upload routes', () => {
  let lookupSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentUser = { _id: 'user-upload-1', businessId: 'biz-upload-1', role: 'admin' };
    cloudinary.uploader.upload.mockResolvedValue({
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/duka/p1.png',
      public_id: 'duka/biz-upload-1/p1',
      width: 100,
      height: 100,
    });
    cloudinary.uploader.destroy.mockResolvedValue({ result: 'ok' });
    lookupSpy = jest.spyOn(dns.promises, 'lookup');
    lookupSpy.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  });

  afterEach(() => {
    lookupSpy.mockRestore();
  });

  it('rejects a remote URL resolving to a private IP before any HTTP or Cloudinary call', async () => {
    lookupSpy.mockResolvedValue([{ address: '10.0.0.8', family: 4 }]);

    const res = await request(app).post('/api/upload/image').send({ url: 'http://images.example.com/a.png' });

    expect(res.status).toBe(400);
    expect(axios.get).not.toHaveBeenCalled();
    expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
  });

  it('blocks a redirect from a public host to a private IP', async () => {
    axios.get.mockResolvedValueOnce({
      status: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data' },
    });

    const res = await request(app).post('/api/upload/image').send({ url: 'http://images.example.com/a.png' });

    expect(res.status).toBe(400);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
  });

  it('downloads a safe remote image, verifies image content-type, and uploads to tenant folder', async () => {
    axios.get.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'image/png', 'content-length': String(Buffer.from(PNG_BASE64, 'base64').length) },
      data: Buffer.from(PNG_BASE64, 'base64'),
    });

    const res = await request(app).post('/api/upload/image').send({ url: 'https://cdn.example.com/a.png' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/duka/p1.png',
      publicId: 'duka/biz-upload-1/p1',
      width: 100,
      height: 100,
    });
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining('cdn.example.com'),
      expect.objectContaining({ maxRedirects: 0, timeout: 10000 })
    );
    expect(cloudinary.uploader.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/png;base64,/),
      expect.objectContaining({ folder: 'duka/biz-upload-1', timeout: 20000 })
    );
  });

  it('rejects remote responses whose content-type is not an allowed image type', async () => {
    axios.get.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'text/html' },
      data: Buffer.from('<html></html>'),
    });

    const res = await request(app).post('/api/upload/image').send({ url: 'https://cdn.example.com/page' });

    expect(res.status).toBe(400);
    expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
  });

  it('accepts valid base64 images and rejects disallowed mime types', async () => {
    const ok = await request(app).post('/api/upload/image').send({
      data: `data:image/png;base64,${PNG_BASE64}`,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.publicId).toBe('duka/biz-upload-1/p1');

    const badMime = await request(app).post('/api/upload/image').send({
      data: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });
    expect(badMime.status).toBe(400);

    const notDataUrl = await request(app).post('/api/upload/image').send({ data: 'hello' });
    expect(notDataUrl.status).toBe(400);
  });

  it('restricts deletes to own-tenant duka/ prefix without traversal and requires admin/manager role', async () => {
    const traversal = await request(app)
      .delete(`/api/upload/image/${encodeURIComponent('duka/biz-upload-1/../secret')}`);
    expect(traversal.status).toBe(400);

    const outsidePrefix = await request(app)
      .delete(`/api/upload/image/${encodeURIComponent('other_folder/pic')}`);
    expect(outsidePrefix.status).toBe(400);

    const otherTenant = await request(app)
      .delete(`/api/upload/image/${encodeURIComponent('duka/other-biz/pic')}`);
    expect(otherTenant.status).toBe(400);
    expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();

    const allowed = await request(app)
      .delete(`/api/upload/image/${encodeURIComponent('duka/biz-upload-1/pic')}`);
    expect(allowed.status).toBe(200);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
      'duka/biz-upload-1/pic',
      expect.objectContaining({ timeout: 20000 })
    );

    mockCurrentUser = { ...mockCurrentUser, role: 'cashier' };
    const cashierDelete = await request(app)
      .delete(`/api/upload/image/${encodeURIComponent('duka/biz-upload-1/pic2')}`);
    expect(cashierDelete.status).toBe(403);
  });
});
