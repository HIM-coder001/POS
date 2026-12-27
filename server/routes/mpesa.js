const express = require('express');
const router  = express.Router();
const axios   = require('axios');
const { protect, adminOnly } = require('../middleware/auth');
const { mpesaLimiter } = require('../middleware/rateLimiter');
const MpesaCallback = require('../models/MpesaCallback');
const logger = require('../utils/logger');
const { tenantFilter, businessIdOf, businessFilter } = require('../utils/tenant');

// ── Helpers ───────────────────────────────────────────────────────────────────

const getMpesaToken = async () => {
  const isSandbox = process.env.MPESA_ENV === 'sandbox';
  const url = isSandbox
    ? 'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials'
    : 'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials';

  const auth = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`
  ).toString('base64');

  const { data } = await axios.get(url, {
    headers: { Authorization: `Basic ${auth}` },
    timeout: 10000,
  });
  if (!data.access_token) throw new Error('Empty token from Safaricom OAuth');
  return data.access_token;
};

const getTimestamp = () => {
  const eat = new Date(Date.now() + 3 * 3600 * 1000);
  return eat.toISOString().replace(/[-T:.Z]/g, '').slice(0, 14);
};

const getPassword = (shortcode, passkey, timestamp) =>
  Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

const formatPhone = (phone) => {
  let p = String(phone).replace(/\D/g, '');
  if (p.startsWith('0'))    p = '254' + p.slice(1);
  if (p.startsWith('+'))    p = p.slice(1);
  if (!p.startsWith('254')) p = '254' + p;
  return p;
};

const validateEnv = () => {
  const required = ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY', 'MPESA_CALLBACK_URL'];
  const missing  = required.filter(k => !process.env[k]);
  if (missing.length) throw new Error(`M-Pesa not configured. Missing: ${missing.join(', ')}`);
  if (process.env.MPESA_ENV !== 'sandbox' && process.env.MPESA_CALLBACK_URL?.includes('yourdomain')) {
    throw new Error('MPESA_CALLBACK_URL must be a real HTTPS URL in production.');
  }
};

const classifyPurpose = (orderId) => {
  const value = String(orderId || '').trim().toUpperCase();
  if (value.startsWith('SUB-')) return 'subscription';
  if (value.startsWith('POS')) return 'sale';
  return 'other';
};

const parseCallbackMeta = (CallbackMetadata) => {
  const meta = {};
  (CallbackMetadata?.Item || []).forEach(item => { meta[item.Name] = item.Value; });
  return meta;
};

const normalizeIp = (ip) => String(ip || '').replace(/^::ffff:/, '');

const isAllowedCallbackSource = (req) => {
  const allowlist = (process.env.MPESA_CALLBACK_IP_ALLOWLIST || '')
    .split(',').map(ip => normalizeIp(ip.trim())).filter(Boolean);
  if (allowlist.length === 0) return true; // not configured — accept (Safaricom has no stable IP list)
  return allowlist.includes(normalizeIp(req.ip));
};

// ── POST /api/mpesa/stk-push ──────────────────────────────────────────────────
router.post('/stk-push', protect, mpesaLimiter, async (req, res) => {
  try {
    validateEnv();

    const { phone, amount, orderId } = req.body;
    if (!phone || !amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({ message: 'A valid phone and positive amount are required' });
    }

    const formattedPhone = formatPhone(phone);
    const roundedAmount  = Math.max(1, Math.ceil(Number(amount)));
    const token          = await getMpesaToken();
    const timestamp      = getTimestamp();
    const shortcode      = process.env.MPESA_SHORTCODE;
    const password       = getPassword(shortcode, process.env.MPESA_PASSKEY, timestamp);
    const baseUrl        = process.env.MPESA_ENV === 'sandbox'
      ? 'https://sandbox.safaricom.co.ke'
      : 'https://api.safaricom.co.ke';

    const isTill          = /^[89]/.test(String(shortcode));
    const transactionType = isTill ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline';

    const payload = {
      BusinessShortCode: shortcode,
      Password:          password,
      Timestamp:         timestamp,
      TransactionType:   transactionType,
      Amount:            roundedAmount,
      PartyA:            formattedPhone,
      PartyB:            shortcode,
      PhoneNumber:       formattedPhone,
      CallBackURL:       process.env.MPESA_CALLBACK_URL,
      AccountReference:  String(orderId || 'POS').slice(0, 12),
      TransactionDesc:   'POS Payment',
    };

    logger.debug(`STK Push → phone=${formattedPhone}, amount=${roundedAmount}`);

    const { data } = await axios.post(
      `${baseUrl}/mpesa/stkpush/v1/processrequest`,
      payload,
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 15000 }
    );

    if (data.ResponseCode !== '0') {
      return res.status(400).json({
        message: data.ResponseDescription || 'STK Push rejected by Safaricom',
        darajaError: data,
      });
    }

    // Persist as 'pending' in MongoDB (survives server restarts)
    await MpesaCallback.findOneAndUpdate(
      { checkoutRequestId: data.CheckoutRequestID },
      {
        checkoutRequestId: data.CheckoutRequestID,
        merchantRequestId: data.MerchantRequestID,
        businessId: businessIdOf(req.user),
        user: req.user._id,
        branch: req.user.branch,
        orderId: orderId ? String(orderId).slice(0, 100) : undefined,
        purpose: classifyPurpose(orderId),
        requestedAmount: roundedAmount,
        status: 'pending',
      },
      { upsert: true, new: true }
    );

    logger.info(`STK Push sent: ${data.CheckoutRequestID} | KES ${roundedAmount} | ${formattedPhone}`);

    res.json({
      success:           true,
      checkoutRequestId: data.CheckoutRequestID,
      merchantRequestId: data.MerchantRequestID,
      message:           'STK Push sent — waiting for customer PIN.',
    });

  } catch (err) {
    const de = err.response?.data;
    logger.error(`STK Push Error: ${de?.errorMessage || err.message}`);
    res.status(500).json({
      message:   de?.errorMessage || de?.ResponseDescription || err.message,
      errorCode: de?.errorCode,
    });
  }
});

// ── POST /api/mpesa/callback — Safaricom hits this after customer acts ─────────
// Note: no protect middleware — Safaricom calls this directly
router.post('/callback', express.json(), async (req, res) => {
  try {
    if (!isAllowedCallbackSource(req)) {
      logger.warn(`Rejected M-Pesa callback from unauthorized IP: ${req.ip}`);
      return res.status(403).json({ ResultCode: 1, ResultDesc: 'Forbidden' });
    }

    const { Body } = req.body || {};
    if (!Body?.stkCallback) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    const { ResultCode, ResultDesc, CallbackMetadata, CheckoutRequestID } = Body.stkCallback;
    const entry = await MpesaCallback.findOne({ checkoutRequestId: CheckoutRequestID });

    // Never create payment records from unauthenticated, unknown callbacks.
    if (!entry) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    if (entry.status !== 'pending') {
      // A payment confirmed via the fallback status query can still receive its receipt.
      if (entry.status === 'success' && !entry.mpesaRef && Number(ResultCode) === 0) {
        const meta = parseCallbackMeta(CallbackMetadata);
        if (meta.MpesaReceiptNumber && Number(meta.Amount) === entry.requestedAmount) {
          await MpesaCallback.updateOne(
            { _id: entry._id, status: 'success', mpesaRef: null },
            {
              $set: {
                mpesaRef: meta.MpesaReceiptNumber,
                amount: meta.Amount,
                phone: meta.PhoneNumber,
              },
            }
          );
        }
      }
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (ResultCode === 0) {
      const meta = parseCallbackMeta(CallbackMetadata);

      logger.info(`M-Pesa paid: ${CheckoutRequestID} | receipt=${meta.MpesaReceiptNumber} | KES ${meta.Amount}`);

      if (!meta.MpesaReceiptNumber || Number(meta.Amount) !== entry.requestedAmount) {
        await MpesaCallback.updateOne(
          { _id: entry._id, status: 'pending' },
          {
            $set: {
              status: 'failed',
              resultDesc: 'Payment amount or receipt could not be reconciled',
              resultCode: -1,
            },
          }
        );
        return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }

      // Atomic pending → success transition; a replayed callback becomes a no-op.
      await MpesaCallback.findOneAndUpdate(
        { _id: entry._id, status: 'pending' },
        {
          $set: {
            status:   'success',
            mpesaRef: meta.MpesaReceiptNumber,
            amount:   meta.Amount,
            phone:    meta.PhoneNumber,
            resultDesc: ResultDesc,
            resultCode: ResultCode,
          },
        },
        { new: true }
      );
    } else {
      const isCancelled = Number(ResultCode) === 1032;
      logger.warn(`M-Pesa ${isCancelled ? 'cancelled' : 'failed'}: ${CheckoutRequestID} | ${ResultCode} ${ResultDesc}`);

      await MpesaCallback.updateOne(
        { _id: entry._id, status: 'pending' },
        {
          $set: {
            status:     isCancelled ? 'cancelled' : 'failed',
            resultDesc: ResultDesc,
            resultCode: ResultCode,
          },
        }
      );
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' }); // always ACK Safaricom

  } catch (err) {
    logger.error(`M-Pesa callback parse error: ${err.message}`);
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' }); // always ACK even on error
  }
});

// ── GET /api/mpesa/status/:checkoutRequestId — frontend polls this ────────────
router.get('/status/:checkoutRequestId', protect, async (req, res) => {
  try {
    const entry = await MpesaCallback.findOne({
      checkoutRequestId: req.params.checkoutRequestId,
      user: req.user._id,
      ...tenantFilter(req.user),
    }).select('-__v');

    if (!entry) return res.json({ status: 'pending' });
    res.json(entry);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/mpesa/query — manual Daraja status query (fallback) ─────────────
router.post('/query', protect, async (req, res) => {
  try {
    validateEnv();
    const { checkoutRequestId } = req.body;
    if (!checkoutRequestId) return res.status(400).json({ message: 'checkoutRequestId is required' });
    const ownedEntry = await MpesaCallback.findOne({
      checkoutRequestId,
      user: req.user._id,
      ...tenantFilter(req.user),
    });
    if (!ownedEntry) return res.status(404).json({ message: 'Payment request not found' });

    const token     = await getMpesaToken();
    const timestamp = getTimestamp();
    const shortcode = process.env.MPESA_SHORTCODE;
    const password  = getPassword(shortcode, process.env.MPESA_PASSKEY, timestamp);
    const baseUrl   = process.env.MPESA_ENV === 'sandbox'
      ? 'https://sandbox.safaricom.co.ke'
      : 'https://api.safaricom.co.ke';

    const { data } = await axios.post(
      `${baseUrl}/mpesa/stkpushquery/v1/query`,
      { BusinessShortCode: shortcode, Password: password, Timestamp: timestamp, CheckoutRequestID: checkoutRequestId },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 }
    );

    // If Safaricom confirms payment before the callback lands, record it locally so
    // the sale can still be completed (receipt is filled in when the callback arrives).
    if (Number(data.ResultCode) === 0 && ownedEntry.status === 'pending') {
      await MpesaCallback.updateOne(
        { _id: ownedEntry._id, status: 'pending' },
        {
          $set: {
            status: 'success',
            amount: ownedEntry.requestedAmount,
            resultDesc: data.ResultDesc || 'Confirmed via status query',
            resultCode: 0,
          },
        }
      );
    }

    res.json(data);
  } catch (err) {
    const de = err.response?.data;
    logger.error(`M-Pesa Query Error: ${de?.errorMessage || err.message}`);
    res.status(500).json({ message: de?.errorMessage || err.message, errorCode: de?.errorCode });
  }
});

// ── GET /api/mpesa/unclaimed — successful M-Pesa payments with no sale attached ─
router.get('/unclaimed', protect, adminOnly, async (req, res) => {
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
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
