require('dotenv').config();
const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const mongoSanitize = require('express-mongo-sanitize');

const connectDB = require('./config/db');
const { getTopologyInfo } = require('./config/db');
const { validateServerEnv, getAllowedOrigins } = require('./config/env');
const { isProduction, getNodeEnv } = require('./config/runtime');
const requireActiveSubscription = require('./middleware/subscription');
const { generalLimiter, refreshLimiter, importLimiter } = require('./middleware/rateLimiter');
const { getRedis, isRedisReady, closeRedis } = require('./config/redis');
const { closeCache } = require('./services/cache');
const { closeJobs } = require('./services/jobs');
const logger = require('./utils/logger');

const JSON_BODY_LIMIT = process.env.JSON_BODY_LIMIT || '100kb';
const LARGE_BODY_LIMIT = process.env.LARGE_BODY_LIMIT || '3mb';
const LARGE_BODY_PATHS = ['/api/upload', '/api/products/bulk-import', '/api/settings'];

function corsOrigin(origin, callback) {
  const allowed = getAllowedOrigins();
  if (isProduction()) {
    if (!origin || allowed.includes(origin)) return callback(null, true);
    const err = new Error('Origin is not allowed by CORS policy');
    err.status = 403;
    err.expose = true;
    return callback(err);
  }
  if (!origin || /^https?:\/\/localhost(:\d+)?$/.test(origin) || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) {
    return callback(null, true);
  }
  const err = new Error('Origin is not allowed by CORS policy');
  err.status = 403;
  err.expose = true;
  return callback(err);
}

function requestIdMiddleware(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && /^[A-Za-z0-9_.-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
}

function cleanRequestPath(req) {
  const rawPath = (req.originalUrl || '').split('?')[0];
  return rawPath.replace(/(\/reset-password\/)[^/]+/, '$1[REDACTED]');
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));

  app.use(requestIdMiddleware);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    frameguard: { action: 'deny' },
  }));

  app.use(cors({
    origin: corsOrigin,
    credentials: true,
  }));

  app.use(morgan((tokens, req, res) => (
    `${tokens.method(req, res)} ${cleanRequestPath(req)} ${tokens.status(req, res)} `
    + `${tokens.res(req, res, 'content-length') || '-'}B - ${tokens['response-time'](req, res)}ms req=${req.id}`
  ), { stream: logger.stream }));

  // Route-scoped larger payloads must run before the global 100kb parser.
  app.use(LARGE_BODY_PATHS, express.json({ limit: LARGE_BODY_LIMIT }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(express.urlencoded({ extended: false, limit: JSON_BODY_LIMIT }));
  app.use(mongoSanitize());
  app.use(compression());
  app.use('/api/', generalLimiter);
  app.use('/api/auth/refresh', refreshLimiter);
  app.use('/api/products/bulk-import', importLimiter);

  const liveHandler = (req, res) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
  };
  app.get('/healthz', liveHandler);
  app.get('/api/healthz', liveHandler);

  const readyHandler = (req, res) => {
    const mongoUp = mongoose.connection.readyState === 1;
    const redisConfigured = Boolean(process.env.REDIS_URL);
    const redisStatus = redisConfigured ? (isRedisReady() ? 'up' : 'degraded') : 'disabled';
    const topology = getTopologyInfo();
    res.status(mongoUp ? 200 : 503).json({
      status: mongoUp ? 'ready' : 'not_ready',
      checks: {
        mongo: mongoUp ? 'up' : 'down',
        redis: redisStatus,
        replicaSet: Boolean(topology.replicaSet),
      },
      timestamp: new Date().toISOString(),
    });
  };
  app.get('/readyz', readyHandler);
  app.get('/api/readyz', readyHandler);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', message: 'Duka POS API running', timestamp: new Date() });
  });

  // Pre-warm cache Redis client lazily (never blocks request pipeline if Redis is down).
  if (process.env.REDIS_URL && process.env.NODE_ENV !== 'test') {
    getRedis().catch((err) => logger.warn('Cache Redis warmup failed', { error: err.message }));
  }

  const jobsRouter = require('./routes/jobs');
  jobsRouter.registerJobWorkers();

  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/settings', require('./routes/settings'));
  app.use('/api/mpesa', require('./routes/mpesa'));
  app.use('/api/products', requireActiveSubscription, require('./routes/products'));
  app.use('/api/customers', requireActiveSubscription, require('./routes/customers'));
  app.use('/api/sales', requireActiveSubscription, require('./routes/sales'));
  app.use('/api/inventory', requireActiveSubscription, require('./routes/inventory'));
  app.use('/api/dashboard', requireActiveSubscription, require('./routes/dashboard'));
  app.use('/api/reports', requireActiveSubscription, require('./routes/reports'));
  app.use('/api/categories', requireActiveSubscription, require('./routes/categories'));
  app.use('/api/users', requireActiveSubscription, require('./routes/users'));
  app.use('/api/stock-movements', requireActiveSubscription, require('./routes/stockMovements'));
  app.use('/api/suppliers', requireActiveSubscription, require('./routes/suppliers'));
  app.use('/api/purchases', requireActiveSubscription, require('./routes/purchases'));
  app.use('/api/upload', requireActiveSubscription, require('./routes/upload'));
  app.use('/api/expenses', requireActiveSubscription, require('./routes/expenses'));
  app.use('/api/restaurant', requireActiveSubscription, require('./routes/restaurant'));
  app.use('/api/pharmacy', requireActiveSubscription, require('./routes/pharmacy'));
  app.use('/api/liquor', requireActiveSubscription, require('./routes/liquor'));
  app.use('/api/services', requireActiveSubscription, require('./routes/services'));
  app.use('/api/serials', requireActiveSubscription, require('./routes/serials'));
  app.use('/api/variants', requireActiveSubscription, require('./routes/variants'));
  app.use('/api/wholesale', requireActiveSubscription, require('./routes/wholesale'));
  app.use('/api/branches', requireActiveSubscription, require('./routes/branches'));
  app.use('/api/devices', requireActiveSubscription, require('./routes/devices'));
  app.use('/api/jobs', requireActiveSubscription, jobsRouter);

  app.use((req, res) => {
    res.status(404).json({ message: 'Route not found', requestId: req.id });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = Number(err.statusCode || err.status) || 500;
    let message = err.message || 'Internal Server Error';
    if (err.type === 'entity.too.large') {
      status = 413;
      message = 'Request payload is too large';
    } else if (err.type === 'entity.parse.failed') {
      status = 400;
      message = 'Invalid JSON payload';
    } else if (err.name === 'CastError') {
      status = 400;
      message = 'Invalid identifier format';
    } else if (err.name === 'ValidationError' && status < 500) {
      status = 422;
    } else if (err.code === 11000 || err.code === 11001) {
      status = 409;
      message = 'Resource already exists';
    }
    if (status < 400 || status > 599) status = 500;

    logger.error('Unhandled request error', {
      status,
      error: err.message,
      stack: status >= 500 ? err.stack : undefined,
      path: cleanRequestPath(req),
      method: req.method,
      requestId: req.id,
    });

    const safeMessage = status >= 500
      ? (isProduction() ? 'Internal Server Error' : (err.expose ? message : 'Internal Server Error'))
      : message;
    res.status(status).json({ message: safeMessage, requestId: req.id });
  });

  return app;
}

async function syncReceiptCounter() {
  try {
    const Sale = require('./models/Sale');
    const { Counter } = require('./models/AtomicCounter');
    const rows = await Sale.aggregate([
      { $match: { receiptNumber: { $type: 'string', $regex: '^POS-[0-9]+$' } } },
      {
        $project: {
          seq: {
            $convert: {
              input: { $substrBytes: ['$receiptNumber', 4, -1] },
              to: 'long',
              onError: 0,
              onNull: 0,
            },
          },
        },
      },
      { $group: { _id: null, maxSeq: { $max: '$seq' } } },
    ]);
    const maxSeq = Number(rows?.[0]?.maxSeq) || 0;
    if (maxSeq > 0) {
      await Counter.findByIdAndUpdate('receipt', { $max: { seq: maxSeq } }, { upsert: true, new: true });
      logger.info('Synced receipt counter with highest numeric receipt', { maxSeq });
    }
  } catch (err) {
    logger.error('Receipt counter sync failed', { error: err.message });
  }
}

function attachGracefulShutdown(server, getReconcileTimer) {
  let shuttingDown = false;
  const timeoutMs = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000;

  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Graceful shutdown started', { signal });

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, timeoutMs);
    forceTimer.unref?.();

    const timer = getReconcileTimer();
    if (timer) clearInterval(timer);

    server.close(async () => {
      try {
        await closeJobs();
        await closeCache();
        await closeRedis();
        await mongoose.disconnect();
        clearTimeout(forceTimer);
        logger.info('Graceful shutdown complete');
        process.exit(0);
      } catch (err) {
        clearTimeout(forceTimer);
        logger.error('Error during graceful shutdown', { error: err.message });
        process.exit(1);
      }
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function startServer() {
  validateServerEnv(logger);
  await connectDB();
  await syncReceiptCounter();

  const app = sharedApp || createApp();
  const port = Number(process.env.PORT) || 5000;
  const server = http.createServer(app);

  let reconcileTimer = null;
  let reconcileRunning = false;
  if (process.env.NODE_ENV !== 'test' && process.env.MPESA_RECONCILE_ENABLED !== 'false') {
    const intervalMs = Number(process.env.MPESA_RECONCILE_INTERVAL_MS) || 60000;
    reconcileTimer = setInterval(async () => {
      if (reconcileRunning || mongoose.connection.readyState !== 1) return;
      reconcileRunning = true;
      try {
        const { reconcilePendingMpesa } = require('./services/reconciler');
        const stats = await reconcilePendingMpesa({ olderThanMs: 60000, limit: 25 });
        if (stats && (stats.updated > 0 || stats.checked > 0)) {
          logger.info('M-Pesa reconciliation pass', stats);
        }
      } catch (err) {
        logger.error('M-Pesa reconciliation pass failed', { error: err.message });
      } finally {
        reconcileRunning = false;
      }
    }, intervalMs);
    reconcileTimer.unref?.();
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve());
  });

  attachGracefulShutdown(server, () => reconcileTimer);
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { error: reason?.message || String(reason) });
  });

  logger.info(`Duka POS server listening on port ${port} [${getNodeEnv()}]`);
  return server;
}

const sharedApp = createApp();

if (require.main === module) {
  startServer().catch((err) => {
    logger.error('Fatal startup error', { error: err.message });
    process.exit(1);
  });
}

module.exports = sharedApp;
module.exports.createApp = createApp;
module.exports.startServer = startServer;
module.exports.syncReceiptCounter = syncReceiptCounter;
