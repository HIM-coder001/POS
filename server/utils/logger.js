const winston = require('winston');
const path = require('path');
const { isProduction } = require('../config/runtime');

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

const SENSITIVE_KEY = /pass(word|wd)?|token|secret|otp|authorization|cookie|passkey|privatekey|api[-_]?key|credential/i;
const PHONE_KEY = /phone|msisdn/i;
const EMAIL_KEY = /email/i;

const maskEmail = (value) => {
  const text = String(value);
  const [local, domain] = text.split('@');
  if (!domain || !local) return '[REDACTED_EMAIL]';
  return `${local.slice(0, 1)}***@${domain}`;
};

const redactString = (value) => {
  if (typeof value !== 'string') return value;
  return value
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/(\botp\b["'\s:=]+)(\d{4,8})/gi, '$1[REDACTED_OTP]')
    .replace(/(?:\+?254|0)7\d{8}/g, '[REDACTED_PHONE]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, maskEmail);
};

function redactValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message), stack: redactString(value.stack) };
  }
  if (seen.has(value)) return '[Circular]';
  if (depth > 6) return '[MaxDepth]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) out[key] = '[REDACTED]';
    else if (PHONE_KEY.test(key)) out[key] = val ? '[REDACTED_PHONE]' : val;
    else if (EMAIL_KEY.test(key)) out[key] = typeof val === 'string' ? maskEmail(val) : '[REDACTED_EMAIL]';
    else out[key] = redactValue(val, depth + 1, seen);
  }
  return out;
}

const formatMeta = (info) => {
  const meta = {};
  for (const key of Object.keys(info)) {
    if (['level', 'message', 'timestamp', 'stack', Symbol.for('message'), Symbol.for('level')].includes(key)) continue;
    if (typeof key === 'symbol') continue;
    meta[key] = info[key];
  }
  return meta;
};

const redactFormat = winston.format((info) => {
  if (info.message !== undefined) {
    info.message = typeof info.message === 'object' ? redactValue(info.message) : redactString(info.message);
  }
  if (info.stack) info.stack = redactString(info.stack);
  const redactedMeta = redactValue(formatMeta(info));
  Object.assign(info, redactedMeta);
  return info;
});

const devFormat = combine(
  colorize(),
  timestamp({ format: 'HH:mm:ss' }),
  errors({ stack: true }),
  redactFormat(),
  printf((info) => {
    const rest = formatMeta(info);
    const suffix = Object.keys(rest).length ? ` ${JSON.stringify(redactValue(rest))}` : '';
    return `${info.timestamp} [${info.level}]: ${info.stack || (typeof info.message === 'string' ? info.message : JSON.stringify(info.message))}${suffix}`;
  })
);

const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  redactFormat(),
  json()
);

const logger = winston.createLogger({
  level: isProduction() ? 'info' : 'debug',
  format: isProduction() ? prodFormat : devFormat,
  transports: [new winston.transports.Console()],
});

if (isProduction()) {
  logger.add(new winston.transports.File({
    filename: path.join(__dirname, '../logs/error.log'),
    level: 'error',
  }));
  logger.add(new winston.transports.File({
    filename: path.join(__dirname, '../logs/combined.log'),
  }));
}

logger.stream = {
  write: (message) => logger.http(String(message).trim()),
};

module.exports = logger;
module.exports.redactValue = redactValue;
module.exports.redactString = redactString;
