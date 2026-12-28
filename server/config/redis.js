const Redis = require('ioredis');
const logger = require('../utils/logger');

let client = null;
let connectAttempted = false;

function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL) && !(process.env.NODE_ENV === 'test' && process.env.REDIS_IN_TESTS !== 'true');
}

function getRedisUrl() {
  return process.env.REDIS_URL || '';
}

function createBullConnection() {
  if (!process.env.REDIS_URL) return null;
  return new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 200, 5000),
  });
}

function getRedis() {
  if (!isRedisConfigured()) return null;
  if (!client) {
    client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 5000,
      commandTimeout: 2000,
      retryStrategy: (times) => (times > 20 ? null : Math.min(times * 200, 5000)),
    });
    client.on('error', (err) => {
      logger.warn('Redis connection error; continuing with local fallback', { error: err.message });
    });
  }
  if (!connectAttempted) {
    connectAttempted = true;
    client.connect().catch((err) => {
      logger.warn('Initial Redis connection failed; using fallback mode', { error: err.message });
    });
  }
  return client;
}

function isRedisReady() {
  return Boolean(client && client.status === 'ready');
}

async function closeRedis() {
  if (!client) return;
  const current = client;
  client = null;
  connectAttempted = false;
  try {
    if (current.status === 'ready') await current.quit();
    else current.disconnect();
  } catch {
    current.disconnect();
  }
}

module.exports = { getRedis, isRedisReady, isRedisConfigured, createBullConnection, closeRedis, getRedisUrl };
