const axios = require('axios');

const MAX_CONTENT_LENGTH = 1024 * 1024;
const OAUTH_TIMEOUT_MS = 10000;
const STK_TIMEOUT_MS = 15000;

let cachedAccessToken = null;
let accessTokenExpiresAt = 0;
let tokenRequestPromise = null;

const isSandbox = () => process.env.MPESA_ENV === 'sandbox';
const getBaseUrl = () =>
  isSandbox() ? 'https://sandbox.safaricom.co.ke' : 'https://api.safaricom.co.ke';

const getTimestamp = () => {
  const eat = new Date(Date.now() + 3 * 3600 * 1000);
  return eat.toISOString().replace(/[-T:.Z]/g, '').slice(0, 14);
};

const getPassword = (shortcode, passkey, timestamp) =>
  Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

const formatPhone = (phone) => {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = `254${p.slice(1)}`;
  if (!p.startsWith('254')) p = `254${p}`;
  return p;
};

const configError = (message) => {
  const err = new Error(message);
  err.isMpesaConfigError = true;
  return err;
};

const assertConsumerConfig = () => {
  const required = ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw configError(`M-Pesa not configured. Missing: ${missing.join(', ')}`);
};

const assertStkConfig = ({ requireCallbackUrl = true } = {}) => {
  const required = ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY'];
  if (requireCallbackUrl) required.push('MPESA_CALLBACK_URL');
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw configError(`M-Pesa not configured. Missing: ${missing.join(', ')}`);
  if (
    requireCallbackUrl &&
    !isSandbox() &&
    process.env.MPESA_CALLBACK_URL &&
    process.env.MPESA_CALLBACK_URL.includes('yourdomain')
  ) {
    throw configError('MPESA_CALLBACK_URL must be a real HTTPS URL in production.');
  }
};

const normalizeDarajaError = (err, fallbackMessage) => {
  if (err?.isSafeDarajaError) return err;
  const data = err?.response?.data;
  const safeMessage =
    (data && typeof data.errorMessage === 'string' && data.errorMessage) ||
    (data && typeof data.ResponseDescription === 'string' && data.ResponseDescription) ||
    (err?.isMpesaConfigError && typeof err.message === 'string'
      ? err.message
      : err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT'
        ? 'M-Pesa request timed out'
        : fallbackMessage);
  const safeError = new Error(String(safeMessage).slice(0, 300));
  safeError.isSafeDarajaError = true;
  if (err?.code) safeError.code = err.code;
  if (data && data.errorCode !== undefined) safeError.errorCode = String(data.errorCode).slice(0, 80);
  if (safeError.errorCode === '500.001.1001') safeError.isProcessing = true;
  if (err?.response?.status) safeError.upstreamStatus = err.response.status;
  if (err?.isMpesaConfigError) safeError.isMpesaConfigError = true;
  return safeError;
};

const getAccessToken = async () => {
  const now = Date.now();
  if (cachedAccessToken && now < accessTokenExpiresAt) return cachedAccessToken;
  if (tokenRequestPromise) return tokenRequestPromise;

  const pendingToken = (async () => {
    try {
      assertConsumerConfig();
      const url = `${getBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`;
      const auth = Buffer.from(
        `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`
      ).toString('base64');

      const { data } = await axios.get(url, {
        headers: { Authorization: `Basic ${auth}` },
        timeout: OAUTH_TIMEOUT_MS,
        maxContentLength: MAX_CONTENT_LENGTH,
        maxBodyLength: MAX_CONTENT_LENGTH,
      });
      if (!data?.access_token || typeof data.access_token !== 'string') {
        throw new Error('Empty token from Safaricom OAuth');
      }

      const expiresInSeconds = Math.max(120, Number(data.expires_in) || 3599) - 60;
      cachedAccessToken = data.access_token;
      accessTokenExpiresAt = Date.now() + expiresInSeconds * 1000;
      return cachedAccessToken;
    } catch (err) {
      cachedAccessToken = null;
      accessTokenExpiresAt = 0;
      throw normalizeDarajaError(err, 'Unable to authenticate with M-Pesa');
    }
  })();

  tokenRequestPromise = pendingToken.finally(() => {
    tokenRequestPromise = null;
  });
  return tokenRequestPromise;
};

const stkPush = async ({
  phone,
  amount,
  accountReference = 'POS',
  transactionDesc = 'POS Payment',
}) => {
  assertStkConfig({ requireCallbackUrl: true });
  try {
    const token = await getAccessToken();
    const timestamp = getTimestamp();
    const shortcode = process.env.MPESA_SHORTCODE;
    const formattedPhone = formatPhone(phone);
    const transactionType = /^[89]/.test(String(shortcode))
      ? 'CustomerBuyGoodsOnline'
      : 'CustomerPayBillOnline';

    const payload = {
      BusinessShortCode: shortcode,
      Password: getPassword(shortcode, process.env.MPESA_PASSKEY, timestamp),
      Timestamp: timestamp,
      TransactionType: transactionType,
      Amount: Math.max(1, Math.ceil(Number(amount))),
      PartyA: formattedPhone,
      PartyB: shortcode,
      PhoneNumber: formattedPhone,
      CallBackURL: process.env.MPESA_CALLBACK_URL,
      AccountReference: String(accountReference || 'POS').slice(0, 12),
      TransactionDesc: String(transactionDesc || 'POS Payment').slice(0, 64),
    };

    const { data } = await axios.post(
      `${getBaseUrl()}/mpesa/stkpush/v1/processrequest`,
      payload,
      {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        timeout: STK_TIMEOUT_MS,
        maxContentLength: MAX_CONTENT_LENGTH,
        maxBodyLength: MAX_CONTENT_LENGTH,
      }
    );
    return data;
  } catch (err) {
    throw normalizeDarajaError(err, 'Unable to reach M-Pesa right now');
  }
};

const queryStkStatus = async ({ checkoutRequestId }) => {
  assertStkConfig({ requireCallbackUrl: false });
  try {
    const token = await getAccessToken();
    const timestamp = getTimestamp();
    const shortcode = process.env.MPESA_SHORTCODE;

    const { data } = await axios.post(
      `${getBaseUrl()}/mpesa/stkpushquery/v1/query`,
      {
        BusinessShortCode: shortcode,
        Password: getPassword(shortcode, process.env.MPESA_PASSKEY, timestamp),
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      },
      {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        timeout: STK_TIMEOUT_MS,
        maxContentLength: MAX_CONTENT_LENGTH,
        maxBodyLength: MAX_CONTENT_LENGTH,
      }
    );
    return data;
  } catch (err) {
    throw normalizeDarajaError(err, 'Unable to query M-Pesa payment status right now');
  }
};

module.exports = {
  getAccessToken,
  stkPush,
  queryStkStatus,
  formatPhone,
};
