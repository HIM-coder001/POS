const crypto = require('crypto');
const { Queue, Worker } = require('bullmq');
const { createBullConnection } = require('../config/redis');
const logger = require('../utils/logger');

const useBull = () =>
  Boolean(process.env.REDIS_URL) &&
  process.env.ENABLE_QUEUES !== 'false' &&
  process.env.NODE_ENV !== 'test';

const queues = new Map();
const workers = new Map();
const memoryHandlers = new Map();
const memoryChains = new Map();
const memoryJobs = new Map();
const MEMORY_JOB_MAX = 200;

function getQueue(queueName) {
  if (!queues.has(queueName)) {
    const connection = createBullConnection();
    connection.on('error', (err) => logger.warn('BullMQ queue connection error', { queueName, error: err.message }));
    queues.set(queueName, new Queue(queueName, { connection }));
  }
  return queues.get(queueName);
}

function recordMemoryJob(id, patch) {
  const prev = memoryJobs.get(id) || { id };
  memoryJobs.set(id, { ...prev, ...patch, updatedAt: new Date() });
  if (memoryJobs.size > MEMORY_JOB_MAX) {
    const first = memoryJobs.keys().next().value;
    if (first) memoryJobs.delete(first);
  }
}

function runMemoryJob(queueName, job) {
  const handler = memoryHandlers.get(queueName);
  const prev = memoryChains.get(queueName) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      if (!handler) throw new Error(`No worker registered for queue ${queueName}`);
      recordMemoryJob(job.id, { status: 'active' });
      try {
        const result = await handler(job);
        recordMemoryJob(job.id, { status: 'completed', result: result ?? null });
      } catch (err) {
        recordMemoryJob(job.id, { status: 'failed', error: String(err.message || err).slice(0, 500) });
        logger.error(`Background job failed in ${queueName}`, { jobId: job.id, error: err.message });
      }
    });
  memoryChains.set(queueName, next);
  return next;
}

async function enqueueJob(queueName, jobName, payload = {}, options = {}) {
  if (useBull()) {
    const queue = getQueue(queueName);
    const added = await queue.add(jobName, payload, {
      attempts: options.attempts || 3,
      backoff: { type: 'exponential', delay: options.backoffMs || 2000 },
      removeOnComplete: { count: 100, age: 3600 },
      removeOnFail: { count: 200, age: 86400 },
      jobId: options.jobId,
    });
    return { id: String(added.id), mode: 'redis' };
  }

  const id = `mem_${crypto.randomUUID()}`;
  recordMemoryJob(id, { status: 'queued', queueName, jobName, createdAt: new Date() });
  runMemoryJob(queueName, { id, name: jobName, data: payload }).catch((err) => {
    logger.error(`Memory queue chain error in ${queueName}`, { error: err.message });
  });
  return { id, mode: 'memory' };
}

function registerWorker(queueName, handler, options = {}) {
  if (useBull()) {
    if (workers.has(queueName)) return workers.get(queueName);
    const connection = createBullConnection();
    connection.on('error', (err) => logger.warn('BullMQ worker connection error', { queueName, error: err.message }));
    const worker = new Worker(queueName, handler, {
      connection,
      concurrency: options.concurrency || 2,
    });
    worker.on('failed', (job, err) => {
      logger.error(`Background job ${job?.id || 'unknown'} failed in ${queueName}`, { error: err?.message });
    });
    workers.set(queueName, worker);
    return worker;
  }

  memoryHandlers.set(queueName, handler);
  return { queueName, mode: 'memory' };
}

async function getJobStatus(queueName, id) {
  if (useBull()) {
    const job = await getQueue(queueName).getJob(id);
    if (!job) return null;
    const state = await job.getState();
    return {
      id: String(job.id),
      status: state,
      result: job.returnvalue ?? null,
      error: job.failedReason || null,
    };
  }
  return memoryJobs.get(String(id)) || null;
}

async function flushMemoryJobs() {
  await Promise.all(Array.from(memoryChains.values()).map((p) => p.catch(() => {})));
}

async function closeJobs() {
  await Promise.allSettled(Array.from(memoryChains.values()));
  const closing = [];
  for (const worker of workers.values()) closing.push(worker.close().catch(() => {}));
  for (const queue of queues.values()) {
    closing.push(queue.close().catch(() => {}));
  }
  await Promise.all(closing);
  workers.clear();
  queues.clear();
  memoryHandlers.clear();
  memoryChains.clear();
}

module.exports = {
  enqueueJob,
  registerWorker,
  getJobStatus,
  closeJobs,
  flushMemoryJobs,
  isBullMode: useBull,
};
