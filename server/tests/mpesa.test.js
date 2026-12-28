let mockCurrentUser = {
  _id: 'user-1',
  businessId: 'biz-1',
  branch: 'Nairobi Main Branch',
  role: 'admin',
};

jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = mockCurrentUser;
    next();
  },
  adminOnly: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../services/daraja', () => ({
  getAccessToken: jest.fn(),
  stkPush: jest.fn(),
  queryStkStatus: jest.fn(),
}));

jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

jest.mock('../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const daraja = require('../services/daraja');
const MpesaCallback = require('../models/MpesaCallback');
const mpesaRouter = require('../routes/mpesa');
const { reconcilePendingMpesa } = require('../services/reconciler');

const app = express();
app.use(express.json());
app.use('/api/mpesa', mpesaRouter);

const ACK = { ResultCode: 0, ResultDesc: 'Accepted' };

const buildCallback = ({
  checkoutRequestId = 'ws_CO_cb_001',
  resultCode = 0,
  resultDesc = 'Success',
  amount = 100,
  receipt = 'QK12345ABC',
} = {}) => ({
  Body: {
    stkCallback: {
      MerchantRequestID: 'm-1',
      CheckoutRequestID: checkoutRequestId,
      ResultCode: resultCode,
      ResultDesc: resultDesc,
      ...(resultCode === 0
        ? {
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: amount },
                { Name: 'MpesaReceiptNumber', Value: receipt },
                { Name: 'PhoneNumber', Value: 254712345678 },
              ],
            },
          }
        : {}),
    },
  },
});

describe('M-Pesa routes hardening', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.MPESA_CALLBACK_TOKEN;
    mockCurrentUser = {
      _id: 'user-1',
      businessId: 'biz-1',
      branch: 'Nairobi Main Branch',
      role: 'admin',
    };
    MpesaCallback.findOne.mockResolvedValue(null);
    MpesaCallback.create.mockImplementation(async (doc) => doc);
    MpesaCallback.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
    MpesaCallback.findOneAndUpdate.mockResolvedValue({ status: 'success' });
  });

  afterAll(() => {
    delete process.env.MPESA_CALLBACK_TOKEN;
  });

  describe('POST /stk-push', () => {
    it('creates a pending payment record and preserves the STK response envelope', async () => {
      daraja.stkPush.mockResolvedValue({
        ResponseCode: '0',
        ResponseDescription: 'Success. Request accepted for processing',
        CheckoutRequestID: 'ws_CO_stk_1',
        MerchantRequestID: 'mr_1',
      });

      const res = await request(app).post('/api/mpesa/stk-push').send({
        phone: '0712345678',
        amount: 100.2,
        orderId: 'POS-100',
        idempotencyKey: 'idem-key-1',
      });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        checkoutRequestId: 'ws_CO_stk_1',
        merchantRequestId: 'mr_1',
        message: 'STK Push sent — waiting for customer PIN.',
      });
      expect(daraja.stkPush).toHaveBeenCalledTimes(1);
      expect(MpesaCallback.create).toHaveBeenCalledWith(
        expect.objectContaining({
          checkoutRequestId: 'ws_CO_stk_1',
          merchantRequestId: 'mr_1',
          businessId: 'biz-1',
          user: 'user-1',
          branch: 'Nairobi Main Branch',
          orderId: 'POS-100',
          idempotencyKey: 'idem-key-1',
          requestedAmount: 101,
          status: 'pending',
          purpose: 'sale',
        })
      );
    });

    it('replays an existing idempotencyKey without calling Daraja again', async () => {
      MpesaCallback.findOne.mockResolvedValue({
        checkoutRequestId: 'ws_CO_existing',
        merchantRequestId: 'mr_existing',
        requestedAmount: 250,
        status: 'pending',
        phone: '254712345678',
      });

      const res = await request(app)
        .post('/api/mpesa/stk-push')
        .set('Idempotency-Key', 'same-key')
        .send({ phone: '0712345678', amount: 250, orderId: 'POS-1' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        checkoutRequestId: 'ws_CO_existing',
        merchantRequestId: 'mr_existing',
        idempotentReplay: true,
        status: 'pending',
      });
      expect(daraja.stkPush).not.toHaveBeenCalled();
      expect(MpesaCallback.create).not.toHaveBeenCalled();
    });

    it('rejects the same idempotencyKey with a different amount (409)', async () => {
      MpesaCallback.findOne.mockResolvedValue({
        checkoutRequestId: 'ws_CO_existing',
        requestedAmount: 500,
        status: 'pending',
      });

      const res = await request(app)
        .post('/api/mpesa/stk-push')
        .send({ phone: '0712345678', amount: 250, orderId: 'POS-1', idempotencyKey: 'dup-key' });

      expect(res.status).toBe(409);
      expect(daraja.stkPush).not.toHaveBeenCalled();
    });

    it('dedupes concurrent in-process requests with the same idempotencyKey into one Daraja call', async () => {
      daraja.stkPush.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          ResponseCode: '0',
          CheckoutRequestID: 'ws_CO_concurrent',
          MerchantRequestID: 'mr_concurrent',
        };
      });

      const [first, second] = await Promise.all([
        request(app).post('/api/mpesa/stk-push').send({
          phone: '0712345678', amount: 300, orderId: 'POS-A', idempotencyKey: 'race-key',
        }),
        request(app).post('/api/mpesa/stk-push').send({
          phone: '0712345678', amount: 300, orderId: 'POS-A', idempotencyKey: 'race-key',
        }),
      ]);

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(first.body.checkoutRequestId).toBe('ws_CO_concurrent');
      expect(second.body.checkoutRequestId).toBe('ws_CO_concurrent');
      expect(daraja.stkPush).toHaveBeenCalledTimes(1);
      expect(MpesaCallback.create).toHaveBeenCalledTimes(1);
    });

    it('recovers from cross-process unique index 11000 race by returning the winner', async () => {
      MpesaCallback.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          checkoutRequestId: 'ws_CO_winner',
          merchantRequestId: 'mr_winner',
          requestedAmount: 100,
          status: 'pending',
          phone: '254712345678',
        });
      daraja.stkPush.mockResolvedValue({
        ResponseCode: '0',
        CheckoutRequestID: 'ws_CO_loser',
        MerchantRequestID: 'mr_loser',
      });
      MpesaCallback.create.mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

      const res = await request(app).post('/api/mpesa/stk-push').send({
        phone: '0712345678', amount: 100, orderId: 'POS-1', idempotencyKey: 'db-race',
      });

      expect(res.status).toBe(200);
      expect(res.body.checkoutRequestId).toBe('ws_CO_winner');
      expect(res.body.idempotentReplay).toBe(true);
    });
  });

  describe('POST /callback', () => {
    it('transitions pending to success atomically and ACKs with HTTP 200', async () => {
      MpesaCallback.findOne.mockImplementation(async (filter) => {
        if (filter.mpesaRef) return null;
        return { _id: 'p1', checkoutRequestId: 'ws_CO_cb_001', requestedAmount: 100, status: 'pending' };
      });

      const res = await request(app).post('/api/mpesa/callback').send(buildCallback({ amount: 100 }));

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.findOneAndUpdate).toHaveBeenCalledWith(
        { checkoutRequestId: 'ws_CO_cb_001', status: 'pending' },
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'success',
            amount: 100,
            mpesaRef: 'QK12345ABC',
            resultCode: 0,
          }),
        }),
        expect.objectContaining({ new: true })
      );
    });

    it('is a no-op for an already non-pending record and still ACKs 200', async () => {
      MpesaCallback.findOne.mockResolvedValue({
        _id: 'p1', checkoutRequestId: 'ws_CO_cb_001', requestedAmount: 100, status: 'success',
      });

      const res = await request(app).post('/api/mpesa/callback').send(buildCallback());

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.findOneAndUpdate).not.toHaveBeenCalled();
      expect(MpesaCallback.updateOne).not.toHaveBeenCalled();
    });

    it('treats a null atomic update result as a replay with no fallback mutation', async () => {
      MpesaCallback.findOne.mockImplementation(async (filter) => {
        if (filter.mpesaRef) return null;
        return { _id: 'p1', checkoutRequestId: 'ws_CO_cb_001', requestedAmount: 100, status: 'pending' };
      });
      MpesaCallback.findOneAndUpdate.mockResolvedValue(null);

      const res = await request(app).post('/api/mpesa/callback').send(buildCallback());

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.updateOne).not.toHaveBeenCalled();
    });

    it('never marks success on callback amount mismatch and still ACKs 200', async () => {
      MpesaCallback.findOne.mockImplementation(async (filter) => {
        if (filter.mpesaRef) return null;
        return { _id: 'p1', checkoutRequestId: 'ws_CO_cb_001', requestedAmount: 100, status: 'pending' };
      });

      const res = await request(app)
        .post('/api/mpesa/callback')
        .send(buildCallback({ amount: 99 }));

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.findOneAndUpdate).toHaveBeenCalledWith(
        { checkoutRequestId: 'ws_CO_cb_001', status: 'pending' },
        expect.objectContaining({ $set: expect.objectContaining({ status: 'failed' }) }),
        expect.anything()
      );
      const setArg = MpesaCallback.findOneAndUpdate.mock.calls[0][1].$set;
      expect(setArg.status).not.toBe('success');
    });

    it('rejects a duplicate mpesaRef already attached to another success record', async () => {
      MpesaCallback.findOne.mockImplementation(async (filter) => {
        if (filter.mpesaRef) {
          return { _id: 'other', checkoutRequestId: 'ws_CO_other', status: 'success' };
        }
        return { _id: 'p1', checkoutRequestId: 'ws_CO_cb_001', requestedAmount: 100, status: 'pending' };
      });

      const res = await request(app).post('/api/mpesa/callback').send(buildCallback());

      expect(res.status).toBe(200);
      const setArg = MpesaCallback.findOneAndUpdate.mock.calls[0][1].$set;
      expect(setArg.status).toBe('failed');
    });

    it('maps ResultCode 1032 to cancelled and other non-zero codes to failed', async () => {
      const cancelRes = await request(app)
        .post('/api/mpesa/callback')
        .send(buildCallback({ resultCode: 1032, resultDesc: 'Request cancelled by user' }));
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body).toEqual(ACK);
      expect(MpesaCallback.findOneAndUpdate.mock.calls[0][1].$set.status).toBe('cancelled');

      const failRes = await request(app)
        .post('/api/mpesa/callback')
        .send(buildCallback({ resultCode: 2006, resultDesc: 'The processing of your request has failed' }));
      expect(failRes.status).toBe(200);
      expect(failRes.body).toEqual(ACK);
      expect(MpesaCallback.findOneAndUpdate.mock.calls[1][1].$set.status).toBe('failed');
    });

    it('enforces MPESA_CALLBACK_TOKEN when configured and still returns 200 without processing', async () => {
      process.env.MPESA_CALLBACK_TOKEN = 'expected-webhook-token';

      const res = await request(app)
        .post('/api/mpesa/callback?token=wrong-token')
        .send(buildCallback());

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.findOne).not.toHaveBeenCalled();
      expect(MpesaCallback.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('always returns 200 Accepted when database calls fail', async () => {
      MpesaCallback.findOne.mockRejectedValue(new Error('MongoServerSelectionError: topology down'));

      const res = await request(app).post('/api/mpesa/callback').send(buildCallback());

      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
    });

    it('handles malformed payloads with 200 Accepted without touching the DB', async () => {
      const res = await request(app).post('/api/mpesa/callback').send({ hello: 'world' });
      expect(res.status).toBe(200);
      expect(res.body).toEqual(ACK);
      expect(MpesaCallback.findOne).not.toHaveBeenCalled();
    });
  });

  describe('GET /status/:checkoutRequestId and POST /query', () => {
    it('scopes /status by tenant, sets Cache-Control: no-store, and returns 404 for cross-tenant records', async () => {
      MpesaCallback.findOne.mockResolvedValueOnce({
        checkoutRequestId: 'ws_CO_status1',
        status: 'success',
        mpesaRef: 'QK99',
      });

      const ok = await request(app).get('/api/mpesa/status/ws_CO_status1');
      expect(ok.status).toBe(200);
      expect(ok.headers['cache-control']).toBe('no-store');
      expect(ok.body.status).toBe('success');
      expect(MpesaCallback.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          checkoutRequestId: 'ws_CO_status1',
          businessId: 'biz-1',
          branch: 'Nairobi Main Branch',
        })
      );

      MpesaCallback.findOne.mockResolvedValueOnce(null);
      const missing = await request(app).get('/api/mpesa/status/ws_CO_other_tenant');
      expect(missing.status).toBe(404);
      expect(missing.body).toEqual({ message: 'Payment request not found' });
      expect(missing.headers['cache-control']).toBe('no-store');
    });

    it('does not call Daraja when /query local record is already terminal', async () => {
      MpesaCallback.findOne.mockResolvedValue({
        checkoutRequestId: 'ws_CO_terminal',
        status: 'success',
        resultCode: 0,
        resultDesc: 'Confirmed',
        requestedAmount: 120,
        amount: 120,
        mpesaRef: 'QK123',
      });

      const res = await request(app)
        .post('/api/mpesa/query')
        .send({ checkoutRequestId: 'ws_CO_terminal' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(Number(res.body.ResultCode)).toBe(0);
      expect(daraja.queryStkStatus).not.toHaveBeenCalled();
    });

    it('queries Daraja for pending local records and applies atomic pending transitions', async () => {
      MpesaCallback.findOne.mockResolvedValue({
        checkoutRequestId: 'ws_CO_pending1',
        status: 'pending',
        requestedAmount: 450,
      });
      daraja.queryStkStatus.mockResolvedValue({
        ResponseCode: '0',
        ResponseDescription: 'Success',
        ResultCode: '0',
        ResultDesc: 'The service request has been processed successfully',
      });

      const res = await request(app)
        .post('/api/mpesa/query')
        .send({ checkoutRequestId: 'ws_CO_pending1' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(Number(res.body.ResultCode)).toBe(0);
      expect(daraja.queryStkStatus).toHaveBeenCalledWith({ checkoutRequestId: 'ws_CO_pending1' });
      expect(MpesaCallback.updateOne).toHaveBeenCalledWith(
        { checkoutRequestId: 'ws_CO_pending1', status: 'pending' },
        expect.objectContaining({
          $set: expect.objectContaining({ status: 'success', amount: 450 }),
        })
      );
    });

    it('returns 404 on /query for unknown/cross-tenant checkoutRequestId without proxying Daraja', async () => {
      const res = await request(app)
        .post('/api/mpesa/query')
        .send({ checkoutRequestId: 'ws_CO_unknown1' });

      expect(res.status).toBe(404);
      expect(daraja.queryStkStatus).not.toHaveBeenCalled();
    });
  });
});

describe('reconcilePendingMpesa', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    MpesaCallback.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  });

  it('queries pending records and counts only successful status transitions', async () => {
    MpesaCallback.find.mockResolvedValue([
      { checkoutRequestId: 'ws_CO_rec1', status: 'pending', requestedAmount: 50 },
    ]);
    daraja.queryStkStatus.mockResolvedValue({ ResultCode: '0', ResultDesc: 'Success' });

    const stats = await reconcilePendingMpesa({ olderThanMs: 60000, limit: 10 });

    expect(stats).toEqual({ checked: 1, updated: 1 });
    expect(daraja.queryStkStatus).toHaveBeenCalledWith({ checkoutRequestId: 'ws_CO_rec1' });
  });

  it('isolates per-item Daraja failures and never throws on batch failures', async () => {
    MpesaCallback.find.mockResolvedValueOnce([
      { checkoutRequestId: 'ws_CO_rec_fail', status: 'pending', requestedAmount: 50 },
    ]);
    daraja.queryStkStatus.mockRejectedValueOnce(new Error('timeout'));

    await expect(reconcilePendingMpesa()).resolves.toEqual({ checked: 1, updated: 0 });

    MpesaCallback.find.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(reconcilePendingMpesa()).resolves.toEqual({ checked: 0, updated: 0 });
  });
});
