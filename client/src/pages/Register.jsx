import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BadgeCheck, CalendarDays, Check, CircleAlert, Eye, EyeOff,
  LoaderCircle, LockKeyhole, Mail, MailCheck, RefreshCw, UserRound, Building2,
  ScanLine, Smartphone, Package, UsersRound,
} from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  PLAN_DEFINITIONS, TRIAL_DAYS, formatPlanLimit, getPlanPrice,
} from '../lib/subscriptions';

const TRIAL_DAYS_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

const INCLUDED = [
  { icon: ScanLine, text: 'Barcode checkout with receipts' },
  { icon: Package, text: 'Stock, purchases and suppliers' },
  { icon: Smartphone, text: 'Cash, M-Pesa, card and split payments' },
  { icon: UsersRound, text: 'Branches, devices and staff permissions' },
];

export default function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { completeLogin } = useAuth();
  const initialPlan = PLAN_DEFINITIONS[searchParams.get('plan')] ? searchParams.get('plan') : 'starter';
  const initialBillingCycle = searchParams.get('billing') === 'yearly' ? 'yearly' : 'monthly';

  const [form, setForm] = useState({
    businessName: '',
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [selectedPlanKey, setSelectedPlanKey] = useState(initialPlan);
  const [billingCycle, setBillingCycle] = useState(initialBillingCycle);
  const [trialEndLabel] = useState(() => new Date(Date.now() + TRIAL_DAYS_MS).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }));
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState('form');
  const [otpData, setOtpData] = useState(null);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [countdown, setCountdown] = useState(60);
  const inputRefs = useRef([]);
  const canResend = countdown <= 0;
  const selectedPlan = PLAN_DEFINITIONS[selectedPlanKey] || PLAN_DEFINITIONS.starter;
  const selectedPrice = getPlanPrice(selectedPlan.key, billingCycle);
  const billingUnit = billingCycle === 'yearly' ? 'year' : 'month';
  const onboardingUrl = `/onboarding?plan=${encodeURIComponent(selectedPlan.key)}&billing=${billingCycle}&trial=1`;

  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));

  useEffect(() => {
    if (step !== 'verify') return undefined;
    inputRefs.current[0]?.focus();
    return undefined;
  }, [step]);

  useEffect(() => {
    if (step !== 'verify' || countdown <= 0) return undefined;
    const timer = setTimeout(() => setCountdown((current) => Math.max(0, current - 1)), 1000);
    return () => clearTimeout(timer);
  }, [step, countdown]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password.length < 8) {
      return setError('Password must be at least 8 characters.');
    }
    if (form.password !== form.confirmPassword) {
      return setError('Passwords do not match.');
    }

    setLoading(true);
    try {
      const { data } = await api.post('/auth/signup', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        businessName: form.businessName.trim(),
        plan: selectedPlan.key,
        billingCycle,
      });
      if (data?.token) {
        completeLogin(data);
        navigate(onboardingUrl, { replace: true });
        return;
      }
      setOtpData({
        email: data.email || form.email.trim(),
        name: data.name || form.name.trim(),
        devOtp: data.devOtp,
        plan: data.plan || selectedPlan.key,
        billingCycle: data.billingCycle || billingCycle,
      });
      setOtp(['', '', '', '', '', '']);
      setOtpError('');
      setCountdown(60);
      setStep('verify');
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (codeOverride) => {
    const code = codeOverride ?? otp.join('');
    if (code.length < 6) {
      setOtpError('Enter all 6 digits');
      return;
    }
    setOtpError('');
    setOtpLoading(true);
    try {
      const { data } = await api.post('/auth/verify-signup', {
        email: otpData.email,
        otp: code,
      });
      completeLogin(data);
      const planKey = PLAN_DEFINITIONS[otpData?.plan] ? otpData.plan : selectedPlan.key;
      const cycle = otpData?.billingCycle === 'yearly' ? 'yearly' : billingCycle;
      navigate(`/onboarding?plan=${encodeURIComponent(planKey)}&billing=${cycle}&trial=1`, { replace: true });
    } catch (err) {
      setOtpError(err.response?.data?.message || 'Incorrect code. Please try again.');
      setOtp(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setOtpLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    if (!/^\d*$/.test(value)) return;
    const next = [...otp];
    next[index] = value.slice(-1);
    setOtp(next);
    if (next.every((digit) => digit !== '') && !otpLoading) {
      void handleVerify(next.join(''));
    }
    if (value && index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (text.length === 6) {
      setOtp(text.split(''));
      inputRefs.current[5]?.focus();
      if (!otpLoading) void handleVerify(text);
    }
  };

  const handleResend = async () => {
    try {
      const { data } = await api.post('/auth/resend-otp', { email: otpData.email });
      setOtpData((previous) => ({ ...previous, devOtp: data.devOtp }));
      setCountdown(60);
      setOtp(['', '', '', '', '', '']);
      setOtpError('');
      inputRefs.current[0]?.focus();
    } catch (err) {
      setOtpError(err.response?.data?.message || 'Failed to resend verification code.');
    }
  };

  if (step === 'verify') {
    return (
      <AuthLayout
        label="Verify your email"
        title="Confirm the email address for your workspace."
        description="We sent a 6-digit code to your inbox. Verify it to finish creating your workspace and continue to setup."
        items={INCLUDED.map(({ icon, text }) => ({ icon, title: text }))}
        cardClassName="max-w-[460px]"
      >
        <button
          type="button"
          onClick={() => {
            setStep('form');
            setOtpError('');
            setError('');
          }}
          className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to sign up
        </button>

        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-tint text-primary">
            <MailCheck className="h-6 w-6" />
          </div>
          <h2 className="text-[21px] font-bold tracking-[-0.02em] text-ink">Verify your email</h2>
          <p className="mt-1 text-[13.5px] text-muted">
            Code sent to <span className="font-semibold text-ink">{otpData?.email}</span>
          </p>
          {otpData?.devOtp && (
            <span className="mt-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-[13px] font-bold text-amber-700">
              Dev: {otpData.devOtp}
            </span>
          )}
        </div>

        <div className="mb-5 flex justify-center gap-1.5 sm:gap-2" onPaste={handleOtpPaste}>
          {otp.map((digit, index) => (
            <input
              key={index}
              ref={(el) => { inputRefs.current[index] = el; }}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={1}
              value={digit}
              aria-label={`Digit ${index + 1}`}
              onChange={(e) => handleOtpChange(index, e.target.value)}
              onKeyDown={(e) => handleOtpKeyDown(index, e)}
              className={`h-14 w-11 rounded-xl border-2 text-center font-mono text-[20px] font-bold text-ink outline-none transition-colors focus:border-primary sm:h-[58px] sm:w-[50px] ${
                otpError ? 'border-error bg-surface' : digit ? 'border-primary bg-tint' : 'border-line bg-surface'
              }`}
            />
          ))}
        </div>

        {otpError && (
          <div role="alert" className="mb-3.5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700 animate-scale-in">
            <CircleAlert className="h-4 w-4 flex-shrink-0 text-red-600" />
            {otpError}
          </div>
        )}

        <button
          type="button"
          onClick={() => handleVerify()}
          disabled={otpLoading || otp.join('').length < 6}
          aria-busy={otpLoading}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[13.5px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {otpLoading ? (
            <>
              <LoaderCircle className="h-[18px] w-[18px] animate-spin" />
              Verifying…
            </>
          ) : (
            <>
              Verify &amp; Create Workspace <BadgeCheck className="h-[18px] w-[18px]" />
            </>
          )}
        </button>

        <div className="mt-3.5 flex items-center justify-between gap-3">
          <p className="text-[12.5px] text-muted">{canResend ? '' : `Expires in ${countdown}s`}</p>
          <button
            type="button"
            onClick={canResend ? handleResend : undefined}
            disabled={!canResend}
            className={`inline-flex items-center gap-1 text-[13px] font-semibold ${
              canResend ? 'text-primary hover:underline' : 'cursor-not-allowed text-muted/60'
            }`}
          >
            <RefreshCw className="h-[14px] w-[14px]" />
            {canResend ? 'Resend code' : `Resend in ${countdown}s`}
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      label="Create your workspace"
      title="Set up your business in a short guided flow."
      description="Choose your business type, first branch, payment methods and receipt details. You can refine everything later in Settings."
      items={INCLUDED.map(({ icon, text }) => ({ icon, title: text }))}
      cardClassName="max-w-[560px]"
    >
      <Link
        to="/"
        className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to home
      </Link>

      <div className="mb-5">
        <h2 className="text-[23px] font-bold leading-tight tracking-[-0.025em] text-ink">
          Create your workspace
        </h2>
        <p className="mt-1.5 text-[13.5px] text-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </div>

      <div
        role="status"
        data-testid="signup-plan-notice"
        className="mb-5 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-tint/70 p-3.5"
      >
        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="text-[12.5px] font-bold text-ink">
            Your {TRIAL_DAYS}-day free trial ends {trialEndLabel}
          </p>
          <p className="mt-0.5 text-[12px] leading-5 text-muted">
            You won&apos;t be charged today. After the trial, {selectedPlan.name} continues at{' '}
            KES {selectedPrice.toLocaleString('en-KE')}/{billingUnit} unless you change or cancel your plan.
          </p>
        </div>
      </div>

      <div className="mb-5 rounded-xl border border-line bg-surface-low/50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id="signup-plan-label" className="text-[13px] font-semibold text-ink">
            Choose your plan
          </p>
          <div
            role="group"
            aria-label="Billing cycle"
            className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface p-0.5"
          >
            {[
              { value: 'monthly', label: 'Monthly' },
              { value: 'yearly', label: 'Yearly' },
            ].map((option) => {
              const active = billingCycle === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBillingCycle(option.value)}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active ? 'bg-primary text-on-primary' : 'text-muted hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          role="radiogroup"
          aria-labelledby="signup-plan-label"
          className="mt-3 grid gap-2 sm:grid-cols-3"
        >
          {Object.values(PLAN_DEFINITIONS).map((plan) => {
            const active = plan.key === selectedPlan.key;
            const price = getPlanPrice(plan.key, billingCycle);
            return (
              <button
                key={plan.key}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`${plan.name} plan`}
                onClick={() => setSelectedPlanKey(plan.key)}
                className={`rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  active
                    ? 'border-primary bg-surface ring-1 ring-primary/25'
                    : 'border-line bg-surface hover:border-primary/35'
                }`}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="text-[12.5px] font-bold text-ink">{plan.name}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                </span>
                <span className="mt-1.5 block font-mono text-[13px] font-bold text-ink tabular-nums">
                  KES {price.toLocaleString('en-KE')}
                  <span className="font-sans text-[11px] font-normal text-muted">
                    /{billingCycle === 'yearly' ? 'yr' : 'mo'}
                  </span>
                </span>
                <span className="mt-1 block text-[11px] leading-4 text-muted">
                  {formatPlanLimit(plan.limits.users)} users · {formatPlanLimit(plan.limits.branches)} branch{plan.limits.branches === 1 ? '' : 'es'}
                </span>
              </button>
            );
          })}
        </div>

        {billingCycle === 'yearly' && (
          <p className="mt-2.5 text-[11.5px] text-primary">
            Yearly billing saves KES {(selectedPlan.monthly * 2).toLocaleString('en-KE')} on {selectedPlan.name}.
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reg-business" className="mb-1.5 block text-[13px] font-semibold text-ink">
            Business name
          </label>
          <div className="relative">
            <Building2 className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="reg-business"
              type="text"
              required
              autoFocus
              value={form.businessName}
              onChange={(e) => set('businessName', e.target.value)}
              placeholder="e.g. Mama Pima Store"
              className="input h-12 pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-name" className="mb-1.5 block text-[13px] font-semibold text-ink">
            Your full name
          </label>
          <div className="relative">
            <UserRound className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="reg-name"
              type="text"
              required
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Grace Wanjiru"
              className="input h-12 pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-email" className="mb-1.5 block text-[13px] font-semibold text-ink">
            Email address
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
              placeholder="you@business.co.ke"
              className="input h-12 pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-password" className="mb-1.5 block text-[13px] font-semibold text-ink">
            Password <span className="font-normal text-muted">(min. 8 characters)</span>
          </label>
          <div className="relative">
            <LockKeyhole className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="reg-password"
              type={showPwd ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
              placeholder="Create a strong password"
              className="input h-12 pl-10 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              aria-label={showPwd ? 'Hide password' : 'Show password'}
            >
              {showPwd ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="reg-confirm" className="mb-1.5 block text-[13px] font-semibold text-ink">
            Confirm password
          </label>
          <div className="relative">
            <LockKeyhole className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="reg-confirm"
              type={showConfirm ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(e) => set('confirmPassword', e.target.value)}
              placeholder="Repeat your password"
              className="input h-12 pl-10 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              aria-label={showConfirm ? 'Hide' : 'Show'}
            >
              {showConfirm ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700 animate-scale-in">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          aria-busy={loading}
          className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[13.5px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? (
            <>
              <LoaderCircle className="h-[18px] w-[18px] animate-spin" />
              Creating workspace…
            </>
          ) : (
            <>
              Create workspace <ArrowRight className="h-[18px] w-[18px]" />
            </>
          )}
        </button>
      </form>

      <p className="mt-5 text-center text-[12.5px] leading-5 text-muted">
        By creating an account you agree to our Terms of Service and Privacy Policy.
      </p>
    </AuthLayout>
  );
}
