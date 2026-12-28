const MpesaCallback = require('../models/MpesaCallback');
const daraja = require('./daraja');
const logger = require('../utils/logger');
const { round2 } = require('../utils/money');

const getCallbackMeta = (CallbackMetadata) => {
  const meta = {};
  if (Array.isArray(CallbackMetadata?.Item)) {
    for (const item of CallbackMetadata.Item) {
      if (item && typeof item.Name === 'string') meta[item.Name] = item.Value;
    }
  }
  return meta;
};

// Pure mapping shared by manual /query and background reconciliation.
// Returns { status, set } where `set` is applied only to documents still `pending`.
const mapStkQueryResult = (queryResult = {}, localDoc = {}) => {
  const rawCode = queryResult.ResultCode ?? queryResult.resultCode;
  const numericCode = rawCode === '' || rawCode === undefined || rawCode === null ? NaN : Number(rawCode);
  const errorCode = queryResult.errorCode !== undefined ? String(queryResult.errorCode) : '';
  const resultDesc = String(
    queryResult.ResultDesc ||
      queryResult.resultDesc ||
      queryResult.ResponseDescription ||
      queryResult.errorMessage ||
      ''
  ).slice(0, 500);
  const now = new Date();

  const isProcessing =
    Number.isNaN(numericCode) ||
    errorCode === '500.001.1001' ||
    String(rawCode) === '500.001.1001';

  if (isProcessing) {
    return { status: 'pending', set: { lastCheckedAt: now } };
  }

  if (numericCode === 1032) {
    return {
      status: 'cancelled',
      set: {
        status: 'cancelled',
        resultCode: numericCode,
        resultDesc: resultDesc || 'Cancelled by customer',
        lastCheckedAt: now,
      },
    };
  }

  if (numericCode !== 0) {
    return {
      status: 'failed',
      set: {
        status: 'failed',
        resultCode: numericCode,
        resultDesc: resultDesc || 'Payment not completed',
        lastCheckedAt: now,
      },
    };
  }

  const meta = getCallbackMeta(queryResult.CallbackMetadata);
  const metaAmount = meta.Amount !== undefined ? Number(meta.Amount) : undefined;
  const requestedAmount = Number(localDoc.requestedAmount);
  if (
    metaAmount !== undefined &&
    Number.isFinite(metaAmount) &&
    Number.isFinite(requestedAmount) &&
    Math.abs(round2(metaAmount) - round2(requestedAmount)) >= 0.001
  ) {
    return {
      status: 'failed',
      set: {
        status: 'failed',
        resultCode: 0,
        resultDesc: 'Amount mismatch',
        lastCheckedAt: now,
      },
    };
  }

  const mpesaRef =
    meta.MpesaReceiptNumber || queryResult.mpesaRef || queryResult.MpesaReceiptNumber || undefined;
  const amount =
    metaAmount !== undefined && Number.isFinite(metaAmount)
      ? Number(metaAmount)
      : Number(localDoc.requestedAmount);
  const set = {
    status: 'success',
    amount,
    resultCode: 0,
    resultDesc: resultDesc || 'Confirmed via status query',
    lastCheckedAt: now,
  };
  if (mpesaRef) set.mpesaRef = String(mpesaRef).slice(0, 60);
  if (meta.PhoneNumber !== undefined) set.phone = String(meta.PhoneNumber);

  return { status: 'success', set };
};

// Atomically applies a Daraja query outcome if the local document is still pending.
// Returns true only when the document transitioned out of `pending`.
const applyStkQueryResult = async (checkoutRequestId, queryResult, localDoc = {}) => {
  const mapped = mapStkQueryResult(queryResult, localDoc);
  const result = await MpesaCallback.updateOne(
    { checkoutRequestId, status: 'pending' },
    { $set: mapped.set }
  );
  if (mapped.status === 'pending' || !result) return false;
  const modified = result.modifiedCount ?? result.nModified;
  if (typeof modified === 'number') return modified > 0;
  const matched = result.matchedCount ?? result.n;
  return typeof matched === 'number' ? matched > 0 : false;
};

const reconcilePendingMpesa = async ({ olderThanMs = 60000, limit = 25 } = {}) => {
  let checked = 0;
  let updated = 0;
  try {
    const ageMs = Number.isFinite(Number(olderThanMs)) ? Math.max(0, Number(olderThanMs)) : 60000;
    const batchLimit = Number.isFinite(Number(limit))
      ? Math.min(100, Math.max(1, Math.trunc(Number(limit))))
      : 25;
    const cutoff = new Date(Date.now() - ageMs);
    const docs = await MpesaCallback.find(
      { status: 'pending', createdAt: { $lte: cutoff } },
      null,
      { sort: { createdAt: 1 }, limit: batchLimit }
    );

    for (const doc of Array.isArray(docs) ? docs : []) {
      const checkoutRequestId = doc?.checkoutRequestId;
      if (!checkoutRequestId || String(checkoutRequestId).startsWith('pending-')) continue;
      checked += 1;
      try {
        // eslint-disable-next-line no-await-in-loop
        const queryResult = await daraja.queryStkStatus({ checkoutRequestId });
        // eslint-disable-next-line no-await-in-loop
        const changed = await applyStkQueryResult(checkoutRequestId, queryResult, doc);
        if (changed) updated += 1;
      } catch (itemErr) {
        if (!itemErr?.isProcessing) {
          logger.warn('M-Pesa reconciliation item failed', {
            checkoutRequestId,
            error: itemErr?.message || 'Query failed',
          });
        }
        try {
          // eslint-disable-next-line no-await-in-loop
          await MpesaCallback.updateOne(
            { checkoutRequestId, status: 'pending' },
            { $set: { lastCheckedAt: new Date() } }
          );
        } catch (markErr) {
          logger.warn('M-Pesa reconciliation backoff update failed', {
            checkoutRequestId,
            error: markErr?.message,
          });
        }
      }
    }
  } catch (err) {
    logger.error('M-Pesa reconciliation failed', { error: err?.message || 'Unknown error' });
  }
  return { checked, updated };
};

module.exports = {
  reconcilePendingMpesa,
  applyStkQueryResult,
  mapStkQueryResult,
};
