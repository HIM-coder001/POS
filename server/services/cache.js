const crypto = require('crypto');
const { getRedis, isRedisConfigured, isRedisReady } = require('../config/redis');
const logger = require('../utils/logger');

const CHANNEL = 'duka:cache:invalidate';
const LOCAL_MAX = 500;
const localCache = new Map();
const localVersions = new Map();
const initializedVersions = new Set();

let subscriberStarted = false;
let subscriber = null;

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function hashText(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 24);
}

function scopeId(scopeObj) {
  return hashText(stableStringify(scopeObj || {}));
}

function namespaceId(namespace, scopeObj) {
  return `${namespace}:${scopeId(scopeObj)}`;
}

function versionRedisKey(namespace, scopeObj) {
  return `duka:cache:ver:${namespace}:${scopeId(scopeObj)}`;
}

function buildKey(namespace, scopeObj, keyObj) {
  const ver = localVersions.get(namespaceId(namespace, scopeObj)) || 0;
  const keyHash = hashText(stableStringify({ scope: scopeObj || null, key: keyObj || null }));
  return `duka:cache:v1:${namespace}:${ver}:${keyHash}`;
}

function ensureSubscriber() {
  if (subscriberStarted || !isRedisConfigured()) return;
  subscriberStarted = true;
  const base = getRedis();
  if (!base) return;
  subscriber = base.duplicate();
  subscriber.on('error', (err) => logger.warn('Redis cache subscriber error', { error: err.message }));
  subscriber.on('message', (_channel, raw) => {
    try {
      const msg = JSON.parse(raw);
      if (!msg?.nsId) return;
      const current = localVersions.get(msg.nsId) || 0;
      localVersions.set(msg.nsId, Math.max(current, Number(msg.version) || current + 1));
      for (const key of localCache.keys()) {
        if (key.startsWith(`${msg.nsId}|`)) localCache.delete(key);
      }
    } catch {
      // Ignore malformed pub/sub messages.
    }
  });
  subscriber.connect?.().catch(() => {});
  subscriber.subscribe(CHANNEL).catch((err) => logger.warn('Failed to subscribe to cache invalidation channel', { error: err.message }));
}

async function currentVersion(namespace, scopeObj) {
  const nsId = namespaceId(namespace, scopeObj);
  ensureSubscriber();
  if (!initializedVersions.has(nsId) && isRedisReady()) {
    initializedVersions.add(nsId);
    try {
      const v = await getRedis().get(versionRedisKey(namespace, scopeObj));
      localVersions.set(nsId, Number(v || 0));
    } catch {
      // Fall back to local version counter.
    }
  }
  return localVersions.get(nsId) || 0;
}

function enabled() {
  return process.env.NODE_ENV !== 'test' || process.env.CACHE_IN_TESTS === 'true';
}

async function cacheAside(namespace, scopeObj, keyObj, ttlSeconds, loader) {
  if (!enabled()) return loader();
  await currentVersion(namespace, scopeObj);
  const redisKey = buildKey(namespace, scopeObj, keyObj);
  const localKey = namespaceId(namespace, scopeObj) + '|' + redisKey;
  const now = Date.now();

  if (isRedisReady()) {
    try {
      const raw = await getRedis().get(redisKey);
      if (raw) return JSON.parse(raw);
    } catch {
      // Fall through to local cache / loader.
    }
  }

  const localHit = localCache.get(localKey);
  if (localHit && localHit.expiresAt > now) return localHit.value;

  const value = await loader();
  if (value !== undefined) {
    if (localCache.size >= LOCAL_MAX) {
      const oldest = localCache.keys().next().value;
      if (oldest) localCache.delete(oldest);
    }
    localCache.set(localKey, { value, expiresAt: now + ttlSeconds * 1000 });
    if (isRedisReady()) {
      getRedis().set(redisKey, JSON.stringify(value), 'EX', ttlSeconds).catch(() => {});
    }
  }
  return value;
}

async function bumpCacheNamespace(namespace, scopeObj) {
  const nsId = namespaceId(namespace, scopeObj);
  const localNext = (localVersions.get(nsId) || 0) + 1;
  localVersions.set(nsId, localNext);
  initializedVersions.add(nsId);

  for (const key of localCache.keys()) {
    if (key.startsWith(`${nsId}|`)) localCache.delete(key);
  }

  if (isRedisReady()) {
    try {
      const redis = getRedis();
      const nextVer = await redis.incr(versionRedisKey(namespace, scopeObj));
      localVersions.set(nsId, Math.max(nextVer, localNext));
      await redis.publish(CHANNEL, JSON.stringify({ nsId, namespace, version: nextVer }));
    } catch (err) {
      logger.warn('Cache invalidation via Redis failed; local cache invalidated', { error: err.message });
    }
  }
}

async function closeCache() {
  for (const key of localCache.keys()) localCache.delete(key);
  if (subscriber) {
    try {
      await subscriber.unsubscribe(CHANNEL);
      subscriber.disconnect();
    } catch {
      subscriber.disconnect();
    }
    subscriber = null;
  }
  subscriberStarted = false;
}

module.exports = { cacheAside, bumpCacheNamespace, stableStringify, closeCache, CHANNEL };
