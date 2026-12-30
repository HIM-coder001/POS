const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permissions');
const { mpesaLimiter, stkQueryLimiter } = require('../middleware/rateLimiter');
const { validateBody, validateParams } = require('../middleware/zodValidate');
const { requiredNumber } = require('../validators/common');
const MpesaCallback = require('../models/MpesaCallback');
const daraja = require('../services/daraja');
const { applyStkQueryResult, mapStkQueryResult } = require('../services/reconciler');
const logger = require('../utils/logger');
const { tenantFilter, businessIdOf, businessFilter } = require('../utils/tenant');
const { round2 } = require('../utils/money');

const CALLBACK_ACK = { ResultCode: 0, ResultDesc: 'Accepted' };
const DEFAULT_BRANCH = 'Nairobi Main Branch';
const STK_MAX_AMOUNT = 1_000_000;

// In-process dedupe for concurrent requests sharing an idempotency key. The unique
// partial index on (businessId, idempotencyKey) covers cross-process races.
const inflightStkPushes = new Map();

const sendCallbackAck = (res) => res.status(200).json({ ...CALLBACK_ACK });

const formatPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalized = digits.startsWith('0')
    ? `254${digits.slice(1)}`
    : digits.startsWith('254')
      ? digits
      : `254${digits}`;
  return normalized;
};

const isValidKenyanPhone = (value) => /^254[1-9]\d{8}$/.test(formatPhone(value));

const emptyToUndefined = (value) =>
  value === '' || value === undefined || value === null ? undefined : value;

const stkPushSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(9, 'Phone number is too short')
    .max(16, 'Phone number is too long')
    .refine(isValidKenyanPhone, 'Enter a valid Kenyan phone number'),
  amount: requiredNumber({ min: 1, max: STK_MAX_AMOUNT, message: 'Enter a valid amount' }),
  orderId: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).max(100).optional()
  ),
  idempotencyKey: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).max(128).optional()
  ),
}).strip();

const checkoutIdParamSchema = z.object({
  checkoutRequestId: z.string().trim().min(1).max(100),
}).strip();

const queryBodySchema = z.object({
  checkoutRequestId: z
    .string()
    .trim()
    .min(5, 'Invalid checkoutRequestId')
    .max(100, 'Invalid checkoutRequestId')
    .regex(/^[A-Za-z0-9_.-]+$/, 'Invalid checkoutRequestId'),
}).strip();

const classifyPurpose = (orderId) => {
  const value = String(orderId || '').trim().toUpperCase();
  if (value.startsWith('SUB-')) return 'subscription';
  if (value.startsWith('POS') || value.startsWith('RST-') || value.startsWith('APT-')) return 'sale';
  return 'other';
};

const parseCallbackMeta = (CallbackMetadata) => {
  const meta = {};
  if (Array.isArray(CallbackMetadata?.Item)) {
    for (const item of CallbackMetadata.Item) {
      if (item && typeof item.Name === 'string') meta[item.Name] = item.Value;
    }
  }
  return meta;
};

const normalizeIp = (ip) => String(ip || '').replace(/^::ffff:/, '');

const isAllowedCallbackSource = (req) => {
  const allowlist = (process.env.MPESA_CALLBACK_IP_ALLOWLIST || '')
    .split(',')
    .map((ip) => normalizeIp(ip.trim()))
    .filter(Boolean);
  if (allowlist.length === 0) return true;
  return allowlist.includes(normalizeIp(req.ip));
};

const timingSafeTokenEqual = (provided, expected) => {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const isSamePhone = (storedPhone, normalizedPhone) => {
  if (!storedPhone) return true; // legacy rows did not persist the STK phone
  const storedDigits = String(storedPhone).replace(/\D/g, '').slice(-9);
  const requestDigits = String(normalizedPhone).replace(/\D/g, '').slice(-9);
  return storedDigits === requestDigits;
};

const isMatchingIdempotentPayment = (doc, stkAmount, normalizedPhone) =>
  Number(doc?.requestedAmount) === stkAmount && isSamePhone(doc?.phone, normalizedPhone);

const buildReplayEnvelope = (doc) => ({
  success: true,
  checkoutRequestId: doc.checkoutRequestId,
  merchantRequestId: doc.merchantRequestId,
  message:
    doc.status === 'pending'
      ? 'Payment request already in progress'
      : 'Payment request already processed',
  idempotentReplay: true,
  status: doc.status,
});

const idempotencyConflict = () => ({
  status: 409,
  body: { message: 'Idempotency key already used for a different payment request' },
});

// ── POST /api/mpesa/stk-push ──────────────────────────────────────────────────
router.post('/stk-push', protect, requireAnyPermission('pos', 'payments_view', 'settings'), mpesaLimiter, validateBody(stkPushSchema), async (req, res) => {
  const stkAmount = Math.max(1, Math.ceil(round2(Number(req.body.amount))));
  const normalizedPhone = formatPhone(req.body.phone);
  const orderId = req.body.orderId;
  const businessId = businessIdOf(req.user);
  const key = String(req.get('idempotency-key') || req.body.idempotencyKey || '').trim();

  if (key.length > 128) {
    return res.status(422).json({ message: 'Idempotency key must be 128 characters or fewer' });
  }

  const runPush = async () => {
    if (key) {
      const existing = await MpesaCallback.findOne({ businessId, idempotencyKey: key });
      if (existing) {
        if (!isMatchingIdempotentPayment(existing, stkAmount, normalizedPhone)) {
          return idempotencyConflict();
        }
        return { status: 200, body: buildReplayEnvelope(existing) };
      }
    }

    const data = await daraja.stkPush({
      phone: normalizedPhone,
      amount: stkAmount,
      accountReference: orderId ? String(orderId) : 'POS',
      transactionDesc: 'POS Payment',
    });

    if (data?.ResponseCode !== '0') {
      return {
        status: 400,
        body: {
          message: data?.ResponseDescription || 'STK Push rejected by Safaricom',
          darajaError: data,
        },
      };
    }

    const doc = {
      checkoutRequestId: data.CheckoutRequestID,
      merchantRequestId: data.MerchantRequestID,
      businessId,
      user: req.user._id,
      branch: req.user.branch || DEFAULT_BRANCH,
      orderId: orderId ? String(orderId).slice(0, 100) : undefined,
      idempotencyKey: key || undefined,
      purpose: classifyPurpose(orderId),
      requestedAmount: stkAmount,
      status: 'pending',
      phone: normalizedPhone,
    };

    try {
      await MpesaCallback.create(doc);
    } catch (createErr) {
      if (createErr?.code === 11000 && key) {
        const winner = await MpesaCallback.findOne({ businessId, idempotencyKey: key });
        if (winner) {
          if (!isMatchingIdempotentPayment(winner, stkAmount, normalizedPhone)) {
            return idempotencyConflict();
          }
          return { status: 200, body: buildReplayEnvelope(winner) };
        }
      }
      throw createErr;
    }

    logger.info('STK push sent', {
      checkoutRequestId: data.CheckoutRequestID,
      businessId: businessId ? String(businessId) : null,
      amount: stkAmount,
    });

    return {
      status: 200,
      body: {
        success: true,
        checkoutRequestId: data.CheckoutRequestID,
        merchantRequestId: data.MerchantRequestID,
        message: 'STK Push sent — waiting for customer PIN.',
      },
    };
  };

  try {
    let outcome;
    if (key) {
      const inflightKey = `${String(businessId || 'legacy')}:${key}`;
      const inflight = inflightStkPushes.get(inflightKey);
      if (inflight) {
        if (inflight.amount !== stkAmount || inflight.phone !== normalizedPhone) {
          outcome = idempotencyConflict();
        } else {
          outcome = await inflight.promise;
        }
      } else {
        const entry = { amount: stkAmount, phone: normalizedPhone, promise: null };
        entry.promise = runPush().finally(() => {
          if (inflightStkPushes.get(inflightKey) === entry) {
            inflightStkPushes.delete(inflightKey);
          }
        });
        inflightStkPushes.set(inflightKey, entry);
        outcome = await entry.promise;
      }
    } else {
      outcome = await runPush();
    }
    return res.status(outcome.status).json(outcome.body);
  } catch (err) {
    logger.error('STK push failed', {
      businessId: businessId ? String(businessId) : null,
      error: err?.message || 'Unknown error',
    });
    if (err?.isMpesaConfigError) {
      return res.status(503).json({ success: false, message: err.message });
    }
    const isTimeout =
      err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT' || /timed out/i.test(err?.message || '');
    return res.status(isTimeout ? 504 : 502).json({
      success: false,
      message: 'Unable to reach M-Pesa right now. Please try again or confirm status before retrying.',
      ...(err?.errorCode ? { errorCode: err.errorCode } : {}),
    });
  }
});

// ── POST /api/mpesa/callback — Safaricom calls this without an auth token ──────
// Authentication uses network allowlist (optional), shared callback token
// (optional), and correlation with an existing pending STK request + exact amount
// + unique receipt reference. Always ACK HTTP 200 so Safaricom does not retry
// storms on forged or transient-failure callbacks.
router.post('/callback', async (req, res) => {
  let checkoutRequestId;
  try {
    if (!isAllowedCallbackSource(req)) {
      logger.warn('Rejected M-Pesa callback from unauthorized IP', { ip: req.ip });
      return sendCallbackAck(res);
    }

    const expectedToken = String(process.env.MPESA_CALLBACK_TOKEN || '');
    if (expectedToken && !timingSafeTokenEqual(req.query?.token, expectedToken)) {
      logger.warn('Rejected M-Pesa callback with invalid callback token', { ip: req.ip });
      return sendCallbackAck(res);
    }

    const stkCallback = req.body?.Body?.stkCallback;
    if (!stkCallback || typeof stkCallback !== 'object' || Array.isArray(stkCallback)) {
      logger.warn('Malformed M-Pesa callback payload');
      return sendCallbackAck(res);
    }

    checkoutRequestId =
      typeof stkCallback.CheckoutRequestID === 'string' ? stkCallback.CheckoutRequestID.trim() : '';
    const numericResultCode = Number(stkCallback.ResultCode);
    if (
      !checkoutRequestId ||
      checkoutRequestId.length > 100 ||
      stkCallback.ResultCode === '' ||
      (typeof stkCallback.ResultCode !== 'number' && typeof stkCallback.ResultCode !== 'string') ||
      stkCallback.ResultCode === undefined ||
      stkCallback.ResultCode === null ||
      !Number.isFinite(numericResultCode)
    ) {
      logger.warn('Malformed M-Pesa callback identifiers');
      return sendCallbackAck(res);
    }

    const resultDesc = String(stkCallback.ResultDesc || '').slice(0, 500);

    if (numericResultCode !== 0) {
      const nextStatus = numericResultCode === 1032 ? 'cancelled' : 'failed';
      logger.warn('M-Pesa payment request not completed', {
        checkoutRequestId,
        resultCode: numericResultCode,
        status: nextStatus,
      });
      await MpesaCallback.findOneAndUpdate(
        { checkoutRequestId, status: 'pending' },
        { $set: { status: nextStatus, resultCode: numericResultCode, resultDesc } },
        { new: true }
      );
      return sendCallbackAck(res);
    }

    const entry = await MpesaCallback.findOne({ checkoutRequestId });
    if (!entry || entry.status !== 'pending') return sendCallbackAck(res);

    const meta = parseCallbackMeta(stkCallback.CallbackMetadata);
    const amount = meta.Amount !== undefined ? Number(meta.Amount) : NaN;
    const mpesaRef =
      meta.MpesaReceiptNumber !== undefined && meta.MpesaReceiptNumber !== null
        ? String(meta.MpesaReceiptNumber).trim()
        : '';
    const expectedAmount = Number(entry.requestedAmount);
    const amountMatches =
      Number.isFinite(amount) &&
      amount > 0 &&
      Number.isFinite(expectedAmount) &&
      Math.abs(round2(amount) - round2(expectedAmount)) < 0.001;

    if (!amountMatches || !mpesaRef) {
      logger.error('M-Pesa callback failed verification', {
        checkoutRequestId,
        expectedAmount: entry.requestedAmount,
        receivedAmount: Number.isFinite(amount) ? amount : null,
        hasReceipt: Boolean(mpesaRef),
      });
      await MpesaCallback.findOneAndUpdate(
        { checkoutRequestId, status: 'pending' },
        {
          $set: {
            status: 'failed',
            resultCode: -1,
            resultDesc: !amountMatches
              ? 'Amount mismatch'
              : 'Payment amount or receipt could not be reconciled',
          },
        },
        { new: true }
      );
      return sendCallbackAck(res);
    }

    const receiptOwner = await MpesaCallback.findOne({
      mpesaRef,
      checkoutRequestId: { $ne: checkoutRequestId },
      status: 'success',
    });
    const receiptBelongsToAnother =
      receiptOwner &&
      ((receiptOwner.checkoutRequestId !== undefined &&
        String(receiptOwner.checkoutRequestId) !== String(checkoutRequestId)) ||
        (receiptOwner._id !== undefined &&
          entry._id !== undefined &&
          String(receiptOwner._id) !== String(entry._id)));

    if (receiptBelongsToAnother) {
      logger.error('M-Pesa callback receipt reference already claimed', {
        checkoutRequestId,
        mpesaRef,
      });
      await MpesaCallback.findOneAndUpdate(
        { checkoutRequestId, status: 'pending' },
        {
          $set: {
            status: 'failed',
            resultCode: -1,
            resultDesc: 'Duplicate M-Pesa receipt reference',
          },
        },
        { new: true }
      );
      return sendCallbackAck(res);
    }

    const update = {
      status: 'success',
      amount,
      mpesaRef,
      resultCode: 0,
      resultDesc,
    };
    if (meta.PhoneNumber !== undefined) update.phone = String(meta.PhoneNumber);

    try {
      const updated = await MpesaCallback.findOneAndUpdate(
        { checkoutRequestId, status: 'pending' },
        { $set: update },
        { new: true }
      );
      if (updated) {
        logger.info('M-Pesa payment confirmed', {
          checkoutRequestId,
          amount,
        });
      }
    } catch (updateErr) {
      if (updateErr?.code === 11000) {
        // Unique mpesaRef race: another document won the receipt claim.
        logger.error('M-Pesa receipt unique index collision on callback', {
          checkoutRequestId,
          mpesaRef,
        });
        return sendCallbackAck(res);
      }
      throw updateErr;
    }

    return sendCallbackAck(res);
  } catch (err) {
    logger.error('M-Pesa callback processing failed', {
      checkoutRequestId,
      error: err?.message || 'Unknown error',
    });
    return sendCallbackAck(res);
  }
});

// ── GET /api/mpesa/status/:checkoutRequestId — local DB status polled by UI ────
// Scoped to tenant + branch (when the user has a branch) rather than creator only
// so staff on a shared branch till can observe payment completion.
router.get(
  '/status/:checkoutRequestId',
  protect,
  requireAnyPermission('pos', 'payments_view', 'settings'),
  validateParams(checkoutIdParamSchema),
  async (req, res) => {
    try {
      const query = MpesaCallback.findOne({
        checkoutRequestId: req.params.checkoutRequestId,
        ...tenantFilter(req.user),
      });
      const entry = await (typeof query?.select === 'function' ? query.select('-__v') : query);
      res.set('Cache-Control', 'no-store');
      if (!entry) return res.status(404).json({ message: 'Payment request not found' });
      return res.json(entry);
    } catch (err) {
      res.set('Cache-Control', 'no-store');
      logger.error('M-Pesa status lookup failed', { error: err?.message });
      return res.status(500).json({ message: 'Unable to load payment status' });
    }
  }
);

// ── POST /api/mpesa/query — manual Daraja status query (fallback) ─────────────
router.post('/query', protect, requireAnyPermission('pos', 'payments_view', 'settings'), stkQueryLimiter, validateBody(queryBodySchema), async (req, res) => {
  const { checkoutRequestId } = req.body;
  try {
    const localEntry = await MpesaCallback.findOne({
      checkoutRequestId,
      ...tenantFilter(req.user),
    });
    if (!localEntry) return res.status(404).json({ message: 'Payment request not found' });

    if (localEntry.status !== 'pending') {
      try {
        await MpesaCallback.updateOne(
          { checkoutRequestId, status: localEntry.status },
          { $set: { lastCheckedAt: new Date() } }
        );
      } catch (touchErr) {
        logger.warn('M-Pesa lastCheckedAt update failed', { checkoutRequestId });
      }
      const localCode =
        localEntry.resultCode !== undefined && localEntry.resultCode !== null
          ? Number(localEntry.resultCode)
          : localEntry.status === 'success'
            ? 0
            : undefined;
      const desc = localEntry.resultDesc || (localEntry.status === 'success' ? 'Payment confirmed' : '');
      return res.json({
        ...(localEntry.status === 'success' ? { ResponseCode: '0' } : {}),
        ...(localCode !== undefined ? { ResultCode: localCode, resultCode: localCode } : {}),
        ResultDesc: desc,
        resultDesc: desc,
        checkoutRequestId,
        status: localEntry.status,
        amount: localEntry.amount ?? localEntry.requestedAmount,
        ...(localEntry.mpesaRef ? { mpesaRef: localEntry.mpesaRef } : {}),
      });
    }

    const data = await daraja.queryStkStatus({ checkoutRequestId });
    const mapped = mapStkQueryResult(data, localEntry);
    await applyStkQueryResult(checkoutRequestId, data, localEntry);

    const darajaCode = data?.ResultCode ?? data?.resultCode;
    const responseCode =
      darajaCode !== undefined
        ? darajaCode
        : mapped.status !== 'pending'
          ? mapped.set.resultCode
          : undefined;
    const responseDesc = data?.ResultDesc || data?.resultDesc || mapped.set.resultDesc || '';
    const mpesaRef = mapped.set.mpesaRef || localEntry.mpesaRef;

    return res.json({
      ...(data && typeof data === 'object' ? data : {}),
      ...(responseCode !== undefined ? { ResultCode: responseCode, resultCode: responseCode } : {}),
      ResultDesc: responseDesc,
      resultDesc: responseDesc,
      checkoutRequestId,
      status: mapped.status,
      ...(mpesaRef ? { mpesaRef } : {}),
      ...(mapped.set.amount !== undefined ? { amount: mapped.set.amount } : {}),
    });
  } catch (err) {
    if (err?.isProcessing || err?.errorCode === '500.001.1001') {
      try {
        await MpesaCallback.updateOne(
          { checkoutRequestId, status: 'pending' },
          { $set: { lastCheckedAt: new Date() } }
        );
      } catch (touchErr) {
        logger.warn('M-Pesa lastCheckedAt update failed', { checkoutRequestId });
      }
      const processingDesc = 'The service request is still processing';
      return res.status(200).json({
        status: 'pending',
        errorCode: '500.001.1001',
        ResultDesc: processingDesc,
        resultDesc: processingDesc,
      });
    }
    logger.error('M-Pesa query failed', {
      checkoutRequestId,
      error: err?.message || 'Unknown error',
    });
    if (err?.isMpesaConfigError) {
      return res.status(503).json({ message: err.message });
    }
    const isTimeout =
      err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT' || /timed out/i.test(err?.message || '');
    return res.status(isTimeout ? 504 : 502).json({
      message: 'Unable to query M-Pesa payment status right now. Please try again.',
      ...(err?.errorCode ? { errorCode: err.errorCode } : {}),
    });
  }
});

// ── GET /api/mpesa/unclaimed — successful M-Pesa payments with no sale attached ─
router.get('/unclaimed', protect, requirePermission('payments_view'), async (req, res) => {
  try {
    const entries = await MpesaCallback.find(businessFilter(req.user, {
      branch: req.user.branch,
      status: 'success',
      purpose: 'sale',
      saleId: null,
      consumedAt: null,
    }))
      .sort({ createdAt: -1 })
      .limit(100)
      .select('checkoutRequestId mpesaRef amount requestedAmount phone orderId createdAt user');
    res.json(entries);
  } catch (err) {
    logger.error('M-Pesa unclaimed lookup failed', { error: err?.message });
    res.status(500).json({ message: 'Unable to load unclaimed payments' });
  }
});

module.exports = router;
