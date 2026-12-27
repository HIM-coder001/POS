require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const mongoSanitize = require('express-mongo-sanitize');
const connectDB = require('./config/db');
const { validateServerEnv } = require('./config/env');
const requireActiveSubscription = require('./middleware/subscription');
const logger = require('./utils/logger');
const { generalLimiter } = require('./middleware/rateLimiter');
const { getNodeEnv, isProduction } = require('./config/runtime');

try {
  validateServerEnv(logger);
} catch (error) {
  logger.error(error.message);
  process.exit(1);
}

// Connect to MongoDB Atlas
connectDB().then(async () => {
  try {
    const Sale = require('./models/Sale');
    const { Counter } = require('./models/AtomicCounter');
    
    // Find the highest receipt number in database to synchronize counter seq
    const lastSale = await Sale.findOne({}, 'receiptNumber').sort({ receiptNumber: -1 });
    if (lastSale && lastSale.receiptNumber) {
      const match = lastSale.receiptNumber.match(/POS-(\d+)/);
      if (match) {
        const maxSeq = parseInt(match[1], 10);
        const counter = await Counter.findById('receipt');
        if (!counter || counter.seq < maxSeq) {
          await Counter.findByIdAndUpdate(
            'receipt',
            { seq: maxSeq },
            { upsert: true, new: true }
          );
          logger.info(`🔄 Synced receipt counter to match maximum sequence: ${maxSeq}`);
        }
      }
    }
  } catch (err) {
    logger.error(`❌ Counter sync failed: ${err.message}`);
  }
});

const app = express();
app.set('trust proxy', 1);

// ── Security headers ───────────────────────────────────────────────────────────
app.use(helmet());

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = isProduction()
  ? (process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean)
  : null; // null = allow all origins in dev (restricted by regex below)

app.use(cors({
  origin: (origin, callback) => {
    // In production: strict allowlist
    if (isProduction()) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    }
    // In development: allow any localhost port
    if (!origin || /^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

// ── HTTP request logging ───────────────────────────────────────────────────────
app.use(morgan(isProduction() ? 'combined' : 'dev', {
  stream: logger.stream,
}));

// ── Body parsing ───────────────────────────────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// ── NoSQL injection prevention ─────────────────────────────────────────────────
app.use(mongoSanitize());

// ── Gzip compression ───────────────────────────────────────────────────────────
app.use(compression());

// ── General rate limit (all routes) ───────────────────────────────────────────
app.use('/api/', generalLimiter);

// ── Health check (unauthenticated) ────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'RetailEdge POS API running', timestamp: new Date() });
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',           require('./routes/auth'));
app.use('/api/settings',       require('./routes/settings'));
app.use('/api/mpesa',          require('./routes/mpesa'));
app.use('/api/products',       requireActiveSubscription, require('./routes/products'));
app.use('/api/customers',      requireActiveSubscription, require('./routes/customers'));
app.use('/api/sales',          requireActiveSubscription, require('./routes/sales'));
app.use('/api/inventory',      requireActiveSubscription, require('./routes/inventory'));
app.use('/api/dashboard',      requireActiveSubscription, require('./routes/dashboard'));
app.use('/api/reports',        requireActiveSubscription, require('./routes/reports'));
app.use('/api/categories',     requireActiveSubscription, require('./routes/categories'));
app.use('/api/users',          requireActiveSubscription, require('./routes/users'));
app.use('/api/stock-movements',requireActiveSubscription, require('./routes/stockMovements'));
app.use('/api/suppliers',      requireActiveSubscription, require('./routes/suppliers'));
app.use('/api/purchases',      requireActiveSubscription, require('./routes/purchases'));
app.use('/api/upload',         requireActiveSubscription, require('./routes/upload'));
app.use('/api/expenses',       requireActiveSubscription, require('./routes/expenses'));

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.originalUrl} not found` });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  logger.error(`${err.status || 500} — ${err.message} — ${req.originalUrl} — ${req.method} — ${req.ip}`);
  // Never leak stack traces to the client in production
  res.status(err.status || 500).json({
    message: isProduction() ? 'Internal Server Error' : (err.message || 'Internal Server Error'),
    ...(!isProduction() && { stack: err.stack }),
  });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  logger.info(`🚀 RetailEdge POS Server running on http://localhost:${PORT} [${getNodeEnv()}]`);
});
