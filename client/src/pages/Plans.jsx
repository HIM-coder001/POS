import { useEffect, useMemo, useRef, useState } from 'react';
import { PageLayout } from '../components/ui';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import api from '../services/api';
import toast from 'react-hot-toast';
import {
  PLAN_DEFINITIONS,
  getPlanPrice,
  formatPlanLimit,
  TRIAL_DAYS,
  isTrialActive,
  getTrialDaysLeft,
} from '../lib/subscriptions';
import { createOrderId, createIdempotencyKey } from '../lib/idempotency';
import { getApiErrorMessage } from '../services/apiError';

export default function Plans() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { settings, refreshSettings, loaded } = useSettings();
  const isAdmin = user?.role === 'admin';

  const initialBilling = searchParams.get('billing');
  const [billingCycle, setBillingCycle] = useState(
    initialBilling === 'yearly' || initialBilling === 'monthly' ? initialBilling : null
  );
  const [selectedPlanKey, setSelectedPlanKey] = useState(() => searchParams.get('plan'));
  const [phoneNumber, setPhoneNumber] = useState('');
  const [paymentState, setPaymentState] = useState('idle'); // idle | waiting | success | failed | cancelled | timeout
  const [countdown, setCountdown] = useState(60);
  const [sending, setSending] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const [message, setMessage] = useState('');

  const pollRef = useRef(null);
  const timerRef = useRef(null);
  const terminalRef = useRef(null);
  const checkoutRequestIdRef = useRef('');
  const payLockRef = useRef(false);
  const stkAttemptRef = useRef({ fingerprint: '', orderId: null, key: null });

  const currentPlanKey = settings.subscriptionPlan || null;
  const currentStatus = settings.subscriptionStatus || 'none';
  const currentPaymentStatus = settings.subscriptionPaymentStatus || 'none';

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const effectiveBillingCycle = billingCycle || settings.subscriptionBillingCycle || 'monthly';
  const rawPlanKey = selectedPlanKey || settings.subscriptionPlan || 'starter';
  const effectivePlanKey = PLAN_DEFINITIONS[rawPlanKey] ? rawPlanKey : 'starter';
  const selectedPlan = PLAN_DEFINITIONS[effectivePlanKey] || PLAN_DEFINITIONS.starter;
  const trialActive = isTrialActive(settings);
  const trialEndsAt = settings.subscriptionTrialEndsAt || settings.subscriptionExpiresAt;
  const trialDaysLeft = getTrialDaysLeft(settings);
  const trialUsed = settings.subscriptionTrialUsed === true || currentStatus === 'trialing' || trialActive;
  const paidActive = currentStatus === 'active';
  const hasAccess = paidActive || trialActive;
  const trialEligible = !trialUsed && !hasAccess;
  const trialEndLabel = trialEndsAt
    ? new Date(trialEndsAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const paymentAmount = useMemo(
    () => getPlanPrice(effectivePlanKey, effectiveBillingCycle),
    [effectivePlanKey, effectiveBillingCycle]
  );

  const stopPaymentPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  };

  const activatePlan = async (checkoutRequestId) => {
    await api.post('/settings/subscription/activate', {
      plan: effectivePlanKey,
      billingCycle: effectiveBillingCycle,
      checkoutRequestId,
    });
    await refreshSettings();
    setPaymentState('success');
    stkAttemptRef.current = { fingerprint: '', orderId: null, key: null };
    setMessage(`${selectedPlan.name} plan activated successfully.`);
    toast.success(`${selectedPlan.name} plan activated`);
  };

  const handleStatus = async (status, desc = '') => {
    if (terminalRef.current) return;

    if (status === 'success') {
      terminalRef.current = 'success';
      stopPaymentPolling();
      try {
        await activatePlan(checkoutRequestIdRef.current);
      } catch (err) {
        terminalRef.current = null;
        setPaymentState('failed');
        setMessage(err.response?.data?.message || 'Payment succeeded but plan activation failed. Contact support with your M-Pesa receipt.');
        toast.error(err.response?.data?.message || 'Plan activation failed');
      }
    } else if (status === 'cancelled') {
      terminalRef.current = 'cancelled';
      stopPaymentPolling();
      setPaymentState('cancelled');
      setCountdown(0);
      setMessage('Payment was cancelled by the customer.');
      toast.error('Payment cancelled');
    } else if (status === 'failed') {
      terminalRef.current = 'failed';
      stopPaymentPolling();
      setPaymentState('failed');
      setCountdown(0);
      setMessage(desc || 'Payment failed.');
      toast.error(desc || 'Payment failed');
    } else if (status === 'timeout') {
      terminalRef.current = 'timeout';
      stopPaymentPolling();
      setPaymentState('timeout');
      setCountdown(0);
      setMessage('Payment request timed out.');
      toast.error('Payment request timed out');
    }
  };

  const handlePayNow = async () => {
    if (!isAdmin || payLockRef.current || sending || paymentState === 'waiting') return;
    if (!phoneNumber) return toast.error('Enter the phone number to receive the M-Pesa prompt');

    payLockRef.current = true;
    setSending(true);
    setMessage('');

    try {
      const attemptFingerprint = `${effectivePlanKey}|${effectiveBillingCycle}|${phoneNumber}|${paymentAmount}`;
      let attempt = stkAttemptRef.current;
      if (!attempt.orderId || !attempt.key || attempt.fingerprint !== attemptFingerprint) {
        attempt = {
          fingerprint: attemptFingerprint,
          orderId: createOrderId('SUB'),
          key: createIdempotencyKey(),
        };
        stkAttemptRef.current = attempt;
      }
      const { data } = await api.post('/mpesa/stk-push', {
        phone: phoneNumber,
        amount: paymentAmount,
        orderId: attempt.orderId,
        idempotencyKey: attempt.key,
      }, {
        headers: { 'Idempotency-Key': attempt.key },
      });

      checkoutRequestIdRef.current = data.checkoutRequestId;
      terminalRef.current = null;
      setPaymentState('waiting');
      setCountdown(60);
      setSending(false);
      toast.success('M-Pesa prompt sent. Complete the payment on the phone.');

      let remaining = 60;
      timerRef.current = setInterval(async () => {
        if (terminalRef.current) {
          stopPaymentPolling();
          return;
        }

        remaining -= 1;
        setCountdown(remaining);

        if (remaining <= 0) {
          await handleStatus('timeout', 'Payment request timed out.');
          stopPaymentPolling();
        }
      }, 1000);

      pollRef.current = setInterval(async () => {
        try {
          if (terminalRef.current) return;
          const requestId = checkoutRequestIdRef.current || data.checkoutRequestId;
          const { data: statusData } = await api.get(`/mpesa/status/${requestId}`);
          await handleStatus(statusData.status, statusData.resultDesc);
        } catch {
          // keep polling
        }
      }, 3000);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Failed to send the payment prompt. Please try again.');
      setPaymentState('failed');
      setMessage(msg);
      toast.error(msg);
    } finally {
      payLockRef.current = false;
      setSending(false);
    }
  };

  const handleStartTrial = async () => {
    if (!isAdmin || startingTrial || paymentState === 'waiting' || sending) return;
    setStartingTrial(true);
    setMessage('');
    try {
      await api.post('/settings/subscription/trial', {
        plan: effectivePlanKey,
        billingCycle: effectiveBillingCycle,
      });
      await refreshSettings();
      setPaymentState('idle');
      setMessage(`${selectedPlan.name} ${TRIAL_DAYS}-day free trial started.`);
      toast.success(`${TRIAL_DAYS}-day free trial started`);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Unable to start free trial. Please try again.');
      setMessage(msg);
      toast.error(msg);
    } finally {
      setStartingTrial(false);
    }
  };

  const handleCancelPayment = () => {
    terminalRef.current = 'cancelled';
    stopPaymentPolling();
    checkoutRequestIdRef.current = '';
    payLockRef.current = false;
    stkAttemptRef.current = { fingerprint: '', orderId: null, key: null };
    setPaymentState('cancelled');
    setCountdown(0);
    setSending(false);
    setMessage('Payment request cancelled.');
  };

  const isLocked = !hasAccess;

  return (
    <PageLayout title="Subscription Plans" subtitle="Start a 7-day free trial or choose a plan and pay">
      <div className="space-y-6">
        {isLocked && (
          trialEligible ? (
            <div className="rounded-2xl border border-primary/20 bg-primary/[0.04] px-lg py-md text-on-surface">
              <div className="flex items-start gap-sm">
                <span className="material-symbols-outlined mt-[2px] text-primary">schedule</span>
                <div>
                  <p className="font-bold">Try Duka free for {TRIAL_DAYS} days</p>
                  <p className="text-[13px] text-on-surface-variant">
                    Pick a plan below and start a {TRIAL_DAYS}-day free trial. After the trial ends, choose a plan and pay to keep access.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-lg py-md text-amber-900">
              <div className="flex items-start gap-sm">
                <span className="material-symbols-outlined mt-[2px]">lock</span>
                <div>
                  <p className="font-bold">
                    {trialUsed ? `Your ${TRIAL_DAYS}-day free trial has ended` : 'Subscription required'}
                  </p>
                  <p className="text-[13px]">
                    {trialUsed
                      ? 'Choose a plan and pay to continue using your workspace.'
                      : 'Your access is locked until a plan is paid and activated.'}
                    {currentPaymentStatus === 'pending' ? ' A payment is currently pending.' : ''}
                  </p>
                </div>
              </div>
            </div>
          )
        )}

        {trialActive && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-lg py-md text-emerald-900">
            <div className="flex items-start gap-sm">
              <span className="material-symbols-outlined mt-[2px]">schedule</span>
              <div>
                <p className="font-bold">
                  Free trial active — {trialDaysLeft} day{trialDaysLeft === 1 ? '' : 's'} left
                </p>
                <p className="text-[13px]">
                  You&apos;re on the {PLAN_DEFINITIONS[currentPlanKey]?.name || selectedPlan.name} trial until {trialEndLabel}.
                  Choose a plan and pay before then to keep access.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_0.9fr] gap-5">
          <div className="space-y-md">
            <div className="flex items-center justify-center gap-sm">
                <button
                onClick={() => setBillingCycle('monthly')}
                disabled={!isAdmin || paymentState === 'waiting' || sending || startingTrial}
                className={`px-lg py-sm rounded-full text-body-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  effectiveBillingCycle === 'monthly'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container text-on-surface-variant hover:bg-primary hover:text-on-primary'
                }`}
              >
                Monthly
              </button>
                <button
                onClick={() => setBillingCycle('yearly')}
                disabled={!isAdmin || paymentState === 'waiting' || sending || startingTrial}
                className={`px-lg py-sm rounded-full text-body-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  effectiveBillingCycle === 'yearly'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container text-on-surface-variant hover:bg-primary hover:text-on-primary'
                }`}
              >
                Yearly <span className="text-[13px] ml-xs opacity-80">Save 2 months</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
              {Object.values(PLAN_DEFINITIONS).map((plan) => {
                const isCurrent = plan.key === currentPlanKey && hasAccess;
                const isSelected = plan.key === effectivePlanKey;
                return (
                  <button
                    key={plan.key}
                    type="button"
                    onClick={() => {
                      setSelectedPlanKey(plan.key);
                      setMessage('');
                      if (paymentState === 'success') setPaymentState('idle');
                    }}
                    disabled={!isAdmin || paymentState === 'waiting' || sending || startingTrial}
                    className={`text-left card p-xl flex flex-col gap-md transition-all disabled:opacity-80 disabled:cursor-not-allowed ${
                      isSelected ? 'ring-2 ring-primary bg-primary/[0.04]' : ''
                    } ${isCurrent ? 'border-primary/30' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-sm">
                      <h3 className="text-title-md font-bold text-on-surface">{plan.name}</h3>
                      {isCurrent && (
                        <span className="text-[13px] font-bold text-primary">
                          {trialActive ? 'Trial' : 'Current'}
                        </span>
                      )}
                    </div>

                    <div className="text-headline-sm font-black tabular-nums text-primary">
                      KES {getPlanPrice(plan.key, effectiveBillingCycle).toLocaleString('en-KE')}
                      <span className="text-body-sm font-normal text-on-surface-variant">
                        {effectiveBillingCycle === 'monthly' ? '/mo' : '/yr'}
                      </span>
                    </div>

                    {effectiveBillingCycle === 'yearly' && (
                      <p className="text-body-sm text-success font-semibold tabular-nums">
                        Save KES {plan.monthly * 2}
                      </p>
                    )}

                    <div className="space-y-[10px] my-md">
                      <div className="flex items-center gap-[8px]">
                        <span className="material-symbols-outlined icon-fill text-primary/80 flex-shrink-0" style={{ fontSize: '18px' }}>group</span>
                        <span className="text-body-sm text-on-surface font-medium">{formatPlanLimit(plan.limits.users)} Users</span>
                      </div>
                      <div className="flex items-center gap-[8px]">
                        <span className="material-symbols-outlined icon-fill text-primary/80 flex-shrink-0" style={{ fontSize: '18px' }}>storefront</span>
                        <span className="text-body-sm text-on-surface font-medium">{formatPlanLimit(plan.limits.branches)} Branches</span>
                      </div>
                      <div className="flex items-center gap-[8px]">
                        <span className="material-symbols-outlined icon-fill text-primary/80 flex-shrink-0" style={{ fontSize: '18px' }}>inventory_2</span>
                        <span className="text-body-sm text-on-surface font-medium">{formatPlanLimit(plan.limits.products)} Products</span>
                      </div>
                    </div>

                    <div className="border-t border-black/[0.05] pt-md space-y-[10px]">
                      {plan.features.map((feature) => (
                        <div key={feature} className="flex items-start gap-[8px]">
                          <span className="material-symbols-outlined icon-fill text-emerald-500 flex-shrink-0 mt-[2px]" style={{ fontSize: '16px' }}>check_circle</span>
                          <span className="text-body-sm text-on-surface leading-tight">{feature}</span>
                        </div>
                      ))}
                    </div>

                    <span className="btn-primary mt-auto justify-center">
                      {isCurrent ? (trialActive ? 'Trial plan' : 'Active plan') : 'Select plan'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card p-xl space-y-lg">
            <div>
              <p className="text-[13px] uppercase tracking-[0.18em] text-on-surface-variant/60 font-bold">Payment</p>
              <h3 className="text-title-lg font-black text-on-surface mt-xs">
                Pay to activate {selectedPlan.name}
              </h3>
              <p className="text-[13px] text-on-surface-variant mt-xs">
                Payment goes through your configured M-Pesa business account and then the selected plan is activated immediately after confirmation.
              </p>
            </div>

            {trialEligible && (
              <div className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-lg space-y-sm">
                <p className="font-bold text-on-surface">Try {selectedPlan.name} free for {TRIAL_DAYS} days</p>
                <p className="text-[13px] text-on-surface-variant">
                  No payment today. Start your free trial now and pay before it ends to keep your workspace active.
                </p>
                <button
                  type="button"
                  onClick={handleStartTrial}
                  disabled={!isAdmin || startingTrial || paymentState === 'waiting' || sending}
                  className="btn-secondary w-full justify-center"
                >
                  {startingTrial ? 'Starting trial...' : `Start ${TRIAL_DAYS}-day free trial`}
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-surface-container-low p-lg space-y-sm">
              <div className="flex justify-between text-[13px]">
                <span className="text-on-surface-variant">Plan</span>
                <span className="font-semibold text-on-surface">{selectedPlan.name}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-on-surface-variant">Billing</span>
                <span className="font-semibold text-on-surface capitalize">{effectiveBillingCycle}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-on-surface-variant">Amount</span>
                <span className="font-semibold tabular-nums text-primary">KES {paymentAmount.toLocaleString('en-KE')}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-on-surface-variant">Current</span>
                <span className="font-semibold text-on-surface capitalize">
                  {paidActive ? 'active' : trialActive ? 'free trial' : currentStatus}
                  {currentPlanKey ? ` · ${currentPlanKey}` : ''}
                </span>
              </div>
              {trialActive && (
                <div className="flex justify-between text-[13px]">
                  <span className="text-on-surface-variant">Trial ends</span>
                  <span className="font-semibold text-on-surface">{trialEndLabel}</span>
                </div>
              )}
            </div>

            <div>
              <label className="label">Phone number to receive the M-Pesa prompt</label>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="0712345678"
                className="input font-mono"
                disabled={!isAdmin || paymentState === 'waiting'}
              />
            </div>

            {paymentState === 'waiting' && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-lg space-y-sm">
                <div className="flex items-center gap-sm text-emerald-700">
                  <span className="material-symbols-outlined">smartphone</span>
                  <p className="font-bold">Waiting for payment confirmation</p>
                </div>
                <p className="text-[13px] text-emerald-800">
                  Check {phoneNumber} and enter your PIN. The request expires in <span className="tabular-nums">{countdown}</span>s.
                </p>
                <div className="flex items-center gap-sm">
                  <button onClick={handleCancelPayment} className="btn-secondary text-[13px] py-sm">Cancel</button>
                </div>
                <p className="text-[13px] text-on-surface-variant leading-relaxed">
                  Stopping checks on this screen does not cancel an STK push already sent by Safaricom. Confirm on the customer’s phone before sending another.
                </p>
              </div>
            )}

            {paymentState === 'success' && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-lg">
                <p className="font-bold text-emerald-700">Plan activated successfully</p>
                <p className="text-[13px] text-emerald-800 mt-xs">{message}</p>
              </div>
            )}

            {(paymentState === 'failed' || paymentState === 'cancelled' || paymentState === 'timeout') && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-lg">
                <p className="font-bold text-red-700 capitalize">{paymentState}</p>
                <p className="text-[13px] text-red-800 mt-xs">{message}</p>
              </div>
            )}

            {currentPaymentStatus === 'pending' && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-lg">
                <p className="font-bold text-amber-800">Pending payment on the last selected plan</p>
                <p className="text-[13px] text-amber-900 mt-xs">Complete the payment prompt or retry if it timed out.</p>
              </div>
            )}

              <button
              type="button"
              onClick={handlePayNow}
              disabled={!isAdmin || sending || paymentState === 'waiting' || startingTrial}
              className="btn-primary w-full justify-center"
            >
              {sending ? 'Sending prompt...' : paymentState === 'waiting' ? `Waiting ${countdown}s` : 'Pay & Activate'}
            </button>

            {!isAdmin && (
              <p className="text-[13px] text-on-surface-variant">
                Only admins can change plans or send payment prompts.
              </p>
            )}

            {loaded && (
              <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-lg text-[13px] text-on-surface-variant">
                <p className="font-bold text-on-surface mb-xs">Why these limits matter</p>
                <p>
                  Starter is for small shops, Professional adds M-Pesa and growth features, and Enterprise removes the seat and product ceilings.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
