import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Modal, StatusBadge } from './ui';
import { useSettings } from '../context/SettingsContext';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { formatKes } from '../config/services';
import { stkAmount } from '../lib/money';
import { createIdempotencyKey, createOrderId } from '../lib/idempotency';

const PAYMENT_LABELS = {
  cash: 'Cash',
  card: 'Card',
  mpesa: 'M-Pesa',
};

const MPESA_STATUS_META = {
  waiting: { tone: 'warning', label: 'Waiting for PIN' },
  success: { tone: 'success', label: 'Payment confirmed' },
  failed: { tone: 'danger', label: 'Payment failed' },
  cancelled: { tone: 'danger', label: 'Payment cancelled' },
  timeout: { tone: 'warning', label: 'Timed out' },
};

export default function AppointmentSettleModal({ appointment, onClose, onSettled }) {
  const { settings, enabledMethods } = useSettings();
  const methods = useMemo(
    () => enabledMethods.filter((method) => Object.prototype.hasOwnProperty.call(PAYMENT_LABELS, method.id)),
    [enabledMethods]
  );
  const [selectedMethod, setSelectedMethod] = useState(() => methods[0]?.id || 'cash');
  const activeMethod = methods.some((method) => method.id === selectedMethod)
    ? selectedMethod
    : methods[0]?.id || null;
  const customerRequired = settings?.requireCustomerOnSale === true;

  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaStatus, setMpesaStatus] = useState(null);
  const [mpesaCountdown, setMpesaCountdown] = useState(60);
  const [mpesaCheckoutId, setMpesaCheckoutId] = useState('');
  const [mpesaLoading, setMpesaLoading] = useState(false);
  const [settling, setSettling] = useState(false);
  const [settleError, setSettleError] = useState('');

  const settleLockRef = useRef(false);
  const stkLockRef = useRef(false);
  const stkAttemptRef = useRef({ phone: '', amount: 0, orderId: null, key: null });
  const pollRef = useRef(null);
  const timerRef = useRef(null);
  const terminalRef = useRef(null);

  useEffect(() => {
    let active = true;
    api.get('/customers', { params: { limit: 100 } })
      .then(({ data }) => {
        if (active) setCustomers(data.customers || []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const doSettle = async (payload) => {
    if (settleLockRef.current) return false;
    if (customerRequired && !customerId) {
      toast.error('Select a customer for this sale');
      return false;
    }
    settleLockRef.current = true;
    setSettling(true);
    setSettleError('');
    try {
      const body = { ...payload };
      if (customerId) body.customerId = customerId;
      const { data } = await api.post(`/services/appointments/${appointment._id}/settle`, body);
      toast.success(`${appointment.appointmentNumber || 'Appointment'} settled`);
      onSettled?.(data.appointment, data.sale);
      return true;
    } catch (err) {
      const message = getApiErrorMessage(err, 'Could not settle appointment');
      setSettleError(message);
      toast.error(message);
      return false;
    } finally {
      settleLockRef.current = false;
      setSettling(false);
    }
  };

  const handleMpesa = async () => {
    if (stkLockRef.current || mpesaLoading || mpesaStatus === 'waiting' || settling) return;
    const phone = mpesaPhone.trim();
    if (!phone) return toast.error('Enter M-Pesa phone number');
    stkLockRef.current = true;
    let pushStarted = false;
    try {
      const amount = stkAmount(appointment.total);
      const current = stkAttemptRef.current;
      if (terminalRef.current || !current.orderId || current.phone !== phone || Number(current.amount) !== amount) {
        stkAttemptRef.current = {
          phone,
          amount,
          orderId: createOrderId('APT'),
          key: createIdempotencyKey(),
        };
      }
      const attempt = stkAttemptRef.current;
      setMpesaLoading(true);
      const { data } = await api.post('/mpesa/stk-push', {
        phone,
        amount,
        orderId: attempt.orderId,
        idempotencyKey: attempt.key,
      }, {
        headers: { 'Idempotency-Key': attempt.key },
      });
      pushStarted = true;
      const checkoutId = data.checkoutRequestId;
      terminalRef.current = null;
      setMpesaCheckoutId(checkoutId);
      setMpesaStatus('waiting');
      setMpesaCountdown(60);
      setMpesaLoading(false);
      setSettleError('');

      const handleStatus = async (status, desc = '') => {
        if (terminalRef.current) return;
        if (status === 'success') {
          terminalRef.current = 'success';
          stopPolling();
          setMpesaStatus('success');
          toast.success('M-Pesa payment confirmed');
          const ok = await doSettle({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: checkoutId });
          if (!ok) {
            setSettleError('Payment confirmed, but the appointment could not be settled. Retry to finish it.');
          }
        } else if (status === 'cancelled') {
          terminalRef.current = 'cancelled';
          stopPolling();
          setMpesaStatus('cancelled');
          setMpesaCountdown(0);
          toast.error('Payment cancelled by customer.');
        } else if (status === 'failed') {
          terminalRef.current = 'failed';
          stopPolling();
          setMpesaStatus('failed');
          setMpesaCountdown(0);
          toast.error(desc || 'M-Pesa payment failed.');
        } else if (status === 'timeout') {
          terminalRef.current = 'timeout';
          stopPolling();
          setMpesaStatus('timeout');
          setMpesaCountdown(0);
        }
      };

      const queryDirect = async () => {
        try {
          const { data: qData } = await api.post('/mpesa/query', { checkoutRequestId: checkoutId });
          const code = Number(qData.ResultCode ?? qData.resultCode);
          if (code === 0) await handleStatus('success');
          else if (code === 1032) await handleStatus('cancelled', 'Cancelled by customer');
          else if (code === 1037) await handleStatus('timeout');
          else if (!Number.isNaN(code)) await handleStatus('failed', qData.ResultDesc || qData.resultDesc || '');
        } catch {
          // callback may still arrive
        }
      };

      let remaining = 60;
      timerRef.current = setInterval(async () => {
        if (terminalRef.current) {
          stopPolling();
          return;
        }
        remaining -= 1;
        setMpesaCountdown(remaining);
        if (remaining > 0 && remaining % 5 === 0) await queryDirect();
        if (remaining <= 0) {
          await queryDirect();
          if (!terminalRef.current) {
            terminalRef.current = 'timeout';
            stopPolling();
            setMpesaStatus('timeout');
            setMpesaCountdown(0);
          }
        }
      }, 1000);

      pollRef.current = setInterval(async () => {
        try {
          const { data: statusData } = await api.get(`/mpesa/status/${checkoutId}`);
          await handleStatus(statusData.status, statusData.resultDesc);
        } catch {
          // network blip — keep polling
        }
      }, 3000);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to send STK push. Please try again.'));
    } finally {
      setMpesaLoading(false);
      if (!pushStarted) stkLockRef.current = false;
    }
  };

  const handleRetryMpesaSettlement = async () => {
    if (!mpesaCheckoutId) return;
    setSettleError('');
    const ok = await doSettle({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: mpesaCheckoutId });
    if (!ok) {
      setSettleError('Payment confirmed, but the appointment could not be settled. Retry to finish it.');
    }
  };

  const mpesaMeta = mpesaStatus ? MPESA_STATUS_META[mpesaStatus] : null;
  const waiting = mpesaStatus === 'waiting';
  const busy = settling || waiting || mpesaLoading;
  const closeModal = () => {
    if (settling) return;
    stopPolling();
    onClose?.();
  };

  return (
    <Modal open onClose={closeModal} title={`Settle ${appointment.appointmentNumber || 'appointment'}`}>
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-surface-container-low p-3">
          <ul className="space-y-1 text-[14.5px]">
            {(appointment.items || []).map((item, index) => (
              <li key={item._id || index} className="flex items-start justify-between gap-3">
                <span className="text-on-surface-variant">
                  <span className="font-bold text-ink">{item.quantity}×</span> {item.name}
                </span>
                <span className="font-mono tabular-nums text-on-surface-variant">{formatKes(item.subtotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
            <span className="text-[14px] font-bold text-ink">Amount due</span>
            <span className="font-mono text-[20px] font-extrabold tabular-nums text-primary">{formatKes(appointment.total)}</span>
          </div>
        </div>

        <div>
          <label htmlFor="appt-settle-customer" className="label">
            Customer {customerRequired ? '(required)' : '(optional)'}
          </label>
          <select
            id="appt-settle-customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            disabled={settling || waiting}
            className="input"
          >
            <option value="">Walk-in</option>
            {customers.map((customer) => (
              <option key={customer._id} value={customer._id}>
                {customer.name}{customer.phone ? ` · ${customer.phone}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <p className="label">Payment method</p>
          {methods.length === 0 ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[14px] font-medium text-amber-800">
              No payment methods are enabled in business settings.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {methods.map((method) => (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(method.id);
                    setSettleError('');
                  }}
                  disabled={settling || waiting}
                  aria-pressed={activeMethod === method.id}
                  className={`min-h-11 rounded-xl border px-3 text-[14px] font-bold transition-colors disabled:opacity-60 ${
                    activeMethod === method.id
                      ? 'border-primary bg-tint text-primary'
                      : 'border-line text-on-surface-variant hover:border-primary/40'
                  }`}
                >
                  {method.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeMethod === 'mpesa' ? (
          <div className="space-y-3 rounded-xl border border-line p-3">
            <div>
              <label htmlFor="appt-settle-mpesa-phone" className="label">M-Pesa phone</label>
              <input
                id="appt-settle-mpesa-phone"
                type="tel"
                value={mpesaPhone}
                onChange={(e) => setMpesaPhone(e.target.value)}
                disabled={settling || waiting}
                className="input"
                placeholder="0712345678"
              />
            </div>

            {mpesaMeta ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={mpesaMeta.tone}>{mpesaMeta.label}</StatusBadge>
                {mpesaStatus === 'waiting' ? (
                  <span className="text-[13.5px] text-muted">Check the customer’s phone · {mpesaCountdown}s</span>
                ) : null}
              </div>
            ) : null}

            {mpesaStatus === 'success' ? (
              <button
                type="button"
                onClick={handleRetryMpesaSettlement}
                disabled={settling}
                className="btn-primary min-h-11 w-full justify-center"
              >
                {settling ? 'Settling…' : 'Retry settlement'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleMpesa}
                disabled={busy || !activeMethod}
                className="btn-primary min-h-11 w-full justify-center"
              >
                {mpesaLoading
                  ? 'Sending…'
                  : waiting
                    ? 'Waiting for payment…'
                    : `Send M-Pesa request · ${formatKes(stkAmount(appointment.total))}`}
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => doSettle({ paymentMethod: activeMethod })}
            disabled={busy || !activeMethod}
            className="btn-primary min-h-11 w-full justify-center"
          >
            {settling ? 'Settling…' : activeMethod ? `Record ${PAYMENT_LABELS[activeMethod]} payment` : 'Payment unavailable'}
          </button>
        )}

        {settleError ? (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[14px] font-medium text-red-700">
            {settleError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
