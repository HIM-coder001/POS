const MpesaCallback = require('../models/MpesaCallback');
const { tenantFilter } = require('./tenant');
const { expectedStkAmount } = require('./money');

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode, status: statusCode });

// Atomically verifies and consumes a successful M-Pesa STK payment for a sale.
const claimMpesaPayment = async ({ checkoutRequestId, expectedAmount, saleId, req, session }) => {
  if (!checkoutRequestId || typeof checkoutRequestId !== 'string') {
    throw routeError(400, 'A verified M-Pesa checkout request is required');
  }
  const entry = await MpesaCallback.findOne({
    checkoutRequestId,
    user: req.user._id,
    ...tenantFilter(req.user),
    status: 'success',
    purpose: 'sale',
    saleId: null,
  }).session(session);

  const expected = expectedStkAmount(expectedAmount);
  const paid = Number(entry?.amount ?? entry?.requestedAmount);
  if (!entry || paid !== expected) {
    throw routeError(400, `M-Pesa payment could not be verified for KES ${expected.toLocaleString()}.`);
  }

  const claimed = await MpesaCallback.findOneAndUpdate(
    { _id: entry._id, status: 'success', saleId: null },
    { $set: { saleId, consumedAt: new Date() } },
    { session, new: true }
  );
  if (!claimed) {
    throw routeError(409, 'This M-Pesa payment has already been used for another sale.');
  }
  return claimed.mpesaRef || claimed.checkoutRequestId;
};

module.exports = { claimMpesaPayment };
