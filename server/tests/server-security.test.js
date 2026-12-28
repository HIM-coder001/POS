process.env.NODE_ENV = 'test';
const mongoose = require('mongoose');
const request = require('supertest');
const RefreshSession = require('../models/RefreshSession');
const { cacheAside, bumpCacheNamespace, closeCache } = require('../services/cache');
const { enqueueJob, registerWorker, getJobStatus, flushMemoryJobs, closeJobs } = require('../services/jobs');
const { redactValue, redactString } = require('../utils/logger');

const app = require('../server');
const { createApp } = require('../server');

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.ALLOWED_ORIGINS;
});

afterAll(async () => {
  process.env.CACHE_IN_TESTS = 'false';
  await closeCache();
  await closeJobs();
});

describe('HTTP security envelope', () => {
  test('helmet headers and x-request-id are set; valid incoming request id is echoed', async () => {
    const res = await request(app).get('/healthz').set('x-request-id', 'trace_abc-123').expect(200);
    expect(res.headers['x-request-id']).toBe('trace_abc-123');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.body.status).toBe('ok');
  });

  test('unsafe incoming request id is replaced with a generated id', async () => {
    const res = await request(app).get('/healthz').set('x-request-id', 'bad id with spaces <script>').expect(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('global JSON body limit rejects payloads over 100kb with 413 JSON (no stack leak)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'x'.repeat(120000) })
      .expect(413);
    expect(res.body.message).toBe('Request payload is too large');
    expect(res.body.requestId).toBeTruthy();
    expect(res.body.stack).toBeUndefined();
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
  });

  test('route-scoped large limit allows >100kb bodies through to auth on settings/upload/bulk-import', async () => {
    const big = 'x'.repeat(150000);
    for (const [method, url] of [['put', '/api/settings'], ['post', '/api/upload/image'], ['post', '/api/products/bulk-import']]) {
      const res = await request(app)[method](url).send({ padding: big });
      expect(res.status).not.toBe(413);
      expect(res.status).toBeLessThan(500);
    }
  });

  test('malformed JSON returns structured 400 rather than stack trace', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{not-valid-json')
      .expect(400);
    expect(res.body).toEqual(expect.objectContaining({ message: 'Invalid JSON payload' }));
    expect(res.body.stack).toBeUndefined();
  });

  test('CORS rejects non-allowlisted origins with 403 JSON in dev and strict prod allowlist', async () => {
    const devBad = await request(app).get('/healthz').set('Origin', 'https://evil.example.com').expect(403);
    expect(devBad.body.requestId).toBeTruthy();

    const devGood = await request(app).get('/healthz').set('Origin', 'http://localhost:5173').expect(200);
    expect(devGood.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(devGood.headers['access-control-allow-credentials']).toBe('true');

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    process.env.ALLOWED_ORIGINS = 'https://pos.example.co.ke, https://shop.example.co.ke';
    try {
      await request(app).get('/healthz').set('Origin', 'https://pos.example.co.ke').expect(200);
      await request(app).get('/healthz').set('Origin', 'https://evil.example.com').expect(403);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  test('health, readiness and legacy health contracts', async () => {
    const legacy = await request(app).get('/api/health').expect(200);
    expect(legacy.body.status).toBe('OK');

    const prevReadyState = mongoose.connection.readyState;
    try {
      mongoose.connection.readyState = 0;
      const down = await request(app).get('/readyz').expect(503);
      expect(down.body.status).toBe('not_ready');
      expect(down.body.checks.mongo).toBe('down');

      mongoose.connection.readyState = 1;
      const up = await request(app).get('/readyz').expect(200);
      expect(up.body.status).toBe('ready');
      expect(up.body.checks.mongo).toBe('up');
    } finally {
      mongoose.connection.readyState = prevReadyState;
    }
  });

  test('404 handler returns generic message without reflecting query strings', async () => {
    const res = await request(app).get('/api/not-a-route?secret=querysecretvalue').expect(404);
    expect(res.body.message).toBe('Route not found');
    expect(JSON.stringify(res.body)).not.toContain('querysecretvalue');
  });

  test('unexpected 5xx from next(err) is masked without stack or internal details and includes requestId', async () => {
    jest.spyOn(RefreshSession, 'findOne').mockRejectedValue(new Error('ECONNREFUSED 10.1.2.3:27017 secret backend topology'));
    const token = 'a'.repeat(43);
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `duka_refresh_token=${token}`)
      .send({});
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Internal Server Error');
    expect(res.body.requestId).toBeTruthy();
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('10.1.2.3');
  });

  test('createApp returns an isolated express handler', () => {
    expect(typeof createApp).toBe('function');
    expect(typeof createApp()).toBe('function');
  });
});

describe('PII and secret redaction in logger helpers', () => {
  test('redactString masks JWTs, phone numbers and emails', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue12345';
    const out = redactString(`auth ${jwt} phone 0712345678 alt +254798765432 mail johndoe@example.com`);
    expect(out).not.toContain(jwt);
    expect(out).not.toContain('0712345678');
    expect(out).not.toContain('johndoe@example.com');
    expect(out).toContain('[REDACTED_JWT]');
    expect(out).toContain('[REDACTED_PHONE]');
    expect(out).toContain('j***@example.com');
  });

  test('redactValue redacts sensitive keys recursively and handles circular refs', () => {
    const obj = {
      password: 'supersecret',
      refreshToken: 'tok-value',
      apiKey: 'key-value',
      nested: { phone: '0712345678', email: 'buyer@example.com', items: [{ otp: 123456, note: 'ok' }] },
    };
    obj.self = obj;
    const out = redactValue(obj);
    expect(out.password).toBe('[REDACTED]');
    expect(out.refreshToken).toBe('[REDACTED]');
    expect(out.apiKey).toBe('[REDACTED]');
    expect(out.nested.phone).toBe('[REDACTED_PHONE]');
    expect(out.nested.email).toBe('b***@example.com');
    expect(out.nested.items[0].otp).toBe('[REDACTED]');
    expect(out.nested.items[0].note).toBe('ok');
    expect(out.self).toBe('[Circular]');
  });
});

describe('Cache-aside local invalidation and memory background jobs', () => {
  test('cacheAside caches locally and bumpCacheNamespace invalidates the namespace', async () => {
    process.env.CACHE_IN_TESTS = 'true';
    try {
      const ns = `test_products_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const scope = { businessId: 'biz-test-1', branch: 'Main' };
      let calls = 0;
      const loader = jest.fn(async () => ({ count: ++calls }));

      const first = await cacheAside(ns, scope, { page: 1 }, 30, loader);
      const second = await cacheAside(ns, scope, { page: 1 }, 30, loader);
      expect(first).toEqual({ count: 1 });
      expect(second).toEqual({ count: 1 });
      expect(loader).toHaveBeenCalledTimes(1);

      await bumpCacheNamespace(ns, scope);
      const third = await cacheAside(ns, scope, { page: 1 }, 30, loader);
      expect(third).toEqual({ count: 2 });
      expect(loader).toHaveBeenCalledTimes(2);
    } finally {
      delete process.env.CACHE_IN_TESTS;
    }
  });

  test('memory job queue runs registered worker, tracks completed and failed statuses', async () => {
    const queueName = `test-jobs-${Date.now()}`;
    registerWorker(queueName, async (job) => {
      if (job.data.fail) throw new Error('worker exploded');
      return { doubled: job.data.n * 2 };
    });

    const okJob = await enqueueJob(queueName, 'double', { n: 21 });
    const badJob = await enqueueJob(queueName, 'fail', { fail: true });
    expect(okJob.mode).toBe('memory');

    await flushMemoryJobs();

    const okStatus = await getJobStatus(queueName, okJob.id);
    expect(okStatus.status).toBe('completed');
    expect(okStatus.result).toEqual({ doubled: 42 });

    const badStatus = await getJobStatus(queueName, badJob.id);
    expect(badStatus.status).toBe('failed');
    expect(badStatus.error).toContain('worker exploded');
  });
});
