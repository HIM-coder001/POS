import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  Info,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MailCheck,
  Package,
  ReceiptText,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

// ── Step 1: Role selection ────────────────────────────────────────────────────
function RoleScreen({ onSelect }) {
  const roles = [
    {
      id: 'admin',
      label: 'Admin',
      sub: 'Manager Portal',
      desc: 'Dashboard, reports, inventory, settings and team management.',
      icon: ShieldCheck,
      perms: ['Full Dashboard', 'Reports', 'Settings', 'User Management'],
    },
    {
      id: 'cashier',
      label: 'Staff',
      sub: 'Cashier Portal',
      desc: 'POS checkout, M-Pesa payments, customers and transactions.',
      icon: ShoppingCart,
      perms: ['POS Checkout', 'M-Pesa Payments', 'Customers', 'Transactions'],
    },
  ];

  return (
    <main className="min-h-screen bg-canvas px-4 py-10 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-[760px] flex-col justify-center">
        <header className="mb-8 flex flex-col items-center text-center">
          <Link to="/" className="mb-4 inline-flex items-center gap-2.5">
            <img src="/logo-mark.svg" alt="" className="h-11 w-11" />
            <span className="text-lg font-bold text-ink">Duka POS</span>
          </Link>
          <h1 className="text-[24px] font-bold text-ink">Sign in to your workspace</h1>
          <p className="mt-1.5 text-[15px] text-muted">Choose how you use Duka to continue.</p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => onSelect(role.id)}
              className="flex flex-col items-start rounded-xl border border-line bg-surface p-6 text-left transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <div className="flex w-full items-center justify-between gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-tint text-primary">
                  <role.icon className="h-5 w-5" />
                </span>
                <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">{role.sub}</span>
              </div>
              <h2 className="mt-4 text-xl font-bold text-ink">{role.label}</h2>
              <p className="mt-1.5 text-[15px] leading-6 text-muted">{role.desc}</p>
              <ul className="mt-3 space-y-1 text-[14px] text-muted">
                {role.perms.map((permission) => (
                  <li key={permission}>{permission}</li>
                ))}
              </ul>
              <span className="mt-6 inline-flex items-center gap-2 text-[15px] font-semibold text-primary">
                Continue as {role.label} <ArrowRight className="h-4 w-4" />
              </span>
            </button>
          ))}
        </div>

        <p className="mt-6 text-center text-[15px] text-muted">
          New to Duka?{' '}
          <Link to="/register" className="font-semibold text-primary hover:underline">Create a workspace</Link>
        </p>
        <p className="mt-6 text-center text-[14px] text-muted">© 2026 Duka</p>
      </div>
    </main>
  );
}

// ── Shared login shell (credentials, OTP and password reset) ─────────────────
function LoginShell({ children, step, role }) {
  const isAdmin = role === 'admin';
  const progressStep = step === 'otp' ? 2 : 1;
  const showProgress = step === 'credentials' || step === 'otp';

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      {/* Left role summary panel */}
      <aside className="hidden flex-col justify-between bg-primary-dark p-8 text-white lg:flex xl:p-10">
        <Link to="/" className="inline-flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white p-1.5">
            <img src="/logo-mark.svg" alt="" className="h-full w-full" />
          </span>
          <span className="text-[17px] font-bold">Duka POS</span>
        </Link>

        <div className="max-w-[320px]">
          <p className="text-[14px] font-semibold text-white/70">
            {isAdmin ? 'Admin / Manager Portal' : 'Cashier / Staff Portal'}
          </p>
          <h1 className="mt-2 text-[28px] font-bold leading-tight">
            {isAdmin ? 'Admin / Manager sign in' : 'Staff sign in'}
          </h1>
          <p className="mt-3 text-[15px] leading-6 text-white/75">
            {isAdmin
              ? 'Manage your team, track inventory and monitor sales across your branches.'
              : 'Process sales, accept M-Pesa and card payments, and serve customers at the counter.'}
          </p>

          <ul className="mt-7 space-y-3 text-[14px] text-white/85">
            {(isAdmin
              ? [
                  { icon: LayoutDashboard, text: 'Sales dashboard and reports' },
                  { icon: Package, text: 'Inventory, purchases and suppliers' },
                  { icon: UsersRound, text: 'Team, roles and permissions' },
                  { icon: Settings, text: 'Business, branch and device settings' },
                ]
              : [
                  { icon: ShoppingCart, text: 'POS checkout and receipts' },
                  { icon: Smartphone, text: 'M-Pesa STK push payments' },
                  { icon: ReceiptText, text: 'Transaction history and refunds' },
                  { icon: UserRound, text: 'Customer lookup and records' },
                ]
            ).map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/10">
                  <Icon className="h-4 w-4" />
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[14px] text-white/65">© 2026 Duka</p>
      </aside>

      {/* Form panel */}
      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-[440px]">
          <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
            <div className="mb-6 flex items-center gap-2.5 lg:hidden">
              <Link to="/" className="inline-flex items-center gap-2.5">
                <img src="/logo-mark.svg" alt="" className="h-9 w-9" />
                <span className="text-base font-bold text-ink">Duka POS</span>
              </Link>
            </div>

            {showProgress && (
              <div className="mb-6">
                <div
                  className="flex items-center gap-2"
                  aria-label={progressStep === 1 ? 'Step 1 of 2' : 'Step 2 of 2'}
                >
                  {[0, 1].map((index) => (
                    <div
                      key={index}
                      className={`h-1 rounded-full transition-all duration-300 ${
                        index === progressStep - 1
                          ? 'w-10 bg-primary'
                          : index < progressStep - 1
                            ? 'w-5 bg-primary/40'
                            : 'w-5 bg-line'
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[13px] font-medium text-muted">
                  Step {progressStep} of 2 · {progressStep === 1 ? 'Account details' : 'Verification'}
                </p>
              </div>
            )}

            {children}
          </div>

          <p className="mt-5 text-center text-[14px] text-muted lg:hidden">© 2026 Duka</p>
        </div>
      </div>
    </div>
  );
}

// ── Step 2: Credentials ───────────────────────────────────────────────────────
function CredentialsStep({ role, onBack, onSuccess, onForgotPassword }) {
  const { login } = useAuth();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isAdmin = role === 'admin';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await login(form.email, form.password);
      const userIsAdmin = data.role === 'admin' || data.role === 'manager';
      if (isAdmin && !userIsAdmin) {
        setError('This account does not have Admin/Manager access.');
        setLoading(false);
        return;
      }
      if (!isAdmin && userIsAdmin) {
        setError('Please use the Admin/Manager login for this account.');
        setLoading(false);
        return;
      }
      onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        Change role
      </button>

      <div className="mb-6">
        <p className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary">
          {isAdmin ? <ShieldCheck className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          {isAdmin ? 'Admin / Manager access' : 'Staff access'}
        </p>
        <h2 className="mt-1 text-[24px] font-bold text-ink">{isAdmin ? 'Admin sign in' : 'Staff sign in'}</h2>
        <p className="mt-1 text-[15px] text-muted">Use your Duka account to continue.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="mb-1.5 block text-[15px] font-semibold text-ink">
            Email address
          </label>
          <div className="relative w-full">
            <Mail className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="login-email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              placeholder={isAdmin ? 'admin@business.co.ke' : 'cashier@branch.co.ke'}
              className="input h-12 pl-10"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label htmlFor="login-password" className="block text-[15px] font-semibold text-ink">
              Password
            </label>
            <button
              type="button"
              onClick={onForgotPassword}
              className="text-[15px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              Forgot password?
            </button>
          </div>
          <div className="relative w-full">
            <LockKeyhole className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              id="login-password"
              type={showPwd ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
              placeholder="Enter your password"
              className="input h-12 pl-10 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {showPwd ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-[15px] text-red-700 animate-scale-in">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          aria-busy={loading}
          className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-[15px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? (
            <>
              <LoaderCircle className="h-[18px] w-[18px] animate-spin" />
              Verifying…
            </>
          ) : (
            <>
              Continue <ArrowRight className="h-[18px] w-[18px]" />
            </>
          )}
        </button>
      </form>

      {import.meta.env.DEV && (
        <div className="mt-5 rounded-lg border border-line bg-surface-low p-3.5">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
            <div className="text-[14px]">
              <p className="mb-1.5 font-bold text-ink">Demo credentials</p>
              {isAdmin ? (
                <div>
                  <p className="font-mono text-muted">admin@duka.co.ke</p>
                  <p className="font-mono text-muted">admin1234</p>
                </div>
              ) : (
                <div>
                  <p className="font-mono text-muted">cashier@duka.co.ke</p>
                  <p className="font-mono text-muted">cashier1234</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Step 3: OTP ───────────────────────────────────────────────────────────────
function OtpStep({ otpData, onBack, onVerified }) {
  const { verifyOtp, resendOtp } = useAuth();
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(60);
  const [rememberDevice, setRememberDevice] = useState(false);
  const inputRefs = useRef([]);
  const canResend = countdown <= 0;

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setTimeout(() => setCountdown((current) => Math.max(0, current - 1)), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleVerify = async (codeOverride) => {
    const code = codeOverride ?? otp.join('');
    if (code.length < 6) {
      setError('Enter all 6 digits');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const user = await verifyOtp(otpData.email, code, rememberDevice);
      onVerified(user);
    } catch (err) {
      setError(err.response?.data?.message || 'Incorrect code');
      setOtp(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (index, value) => {
    if (!/^\d*$/.test(value)) return;
    const next = [...otp];
    next[index] = value.slice(-1);
    setOtp(next);
    if (next.every((digit) => digit !== '') && !loading) {
      void handleVerify(next.join(''));
    }
    if (value && index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (text.length === 6) {
      setOtp(text.split(''));
      inputRefs.current[5]?.focus();
      if (!loading) void handleVerify(text);
    }
  };

  const handleResend = async () => {
    try {
      await resendOtp(otpData.email);
      setCountdown(60);
      setOtp(['', '', '', '', '', '']);
      setError('');
      inputRefs.current[0]?.focus();
    } catch {
      setError('Failed to resend.');
    }
  };

  return (
    <div className="animate-fade-in">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-xl bg-tint text-primary">
          <MailCheck className="h-6 w-6" />
        </div>
        <h2 className="text-[22px] font-bold text-ink">Check your email</h2>
        <p className="mt-1 text-[15px] text-muted">
          Code sent to <span className="font-semibold text-ink">{otpData?.email}</span>
        </p>
        {otpData?.devOtp && (
          <span className="mt-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-[14px] font-bold text-amber-700">
            Dev: {otpData.devOtp}
          </span>
        )}
      </div>

      <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-surface px-3.5 py-3 text-left">
        <input
          type="checkbox"
          checked={rememberDevice}
          onChange={(e) => setRememberDevice(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
        />
        <span>
          <span className="block text-[15px] font-semibold text-ink">Remember this device for 30 days</span>
          <span className="mt-1 block text-[14px] leading-5 text-muted">
            Only choose this on your personal device, never a shared checkout terminal.
          </span>
        </span>
      </label>

      <div className="mb-5 flex justify-center gap-1.5 sm:gap-2" onPaste={handlePaste}>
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
            onChange={(e) => handleChange(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            className={`h-14 w-11 rounded-lg border-2 text-center font-mono text-[22px] font-bold text-ink outline-none transition-colors focus:border-primary sm:h-[58px] sm:w-[50px] ${
              error ? 'border-error bg-surface' : digit ? 'border-primary bg-tint' : 'border-line bg-surface'
            }`}
          />
        ))}
      </div>

      {error && (
        <div role="alert" className="mb-3.5 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-[15px] text-red-700 animate-scale-in">
          <CircleAlert className="h-4 w-4 flex-shrink-0 text-red-600" />
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={() => handleVerify()}
        disabled={loading || otp.join('').length < 6}
        aria-busy={loading}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-[15px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? (
          <>
            <LoaderCircle className="h-[18px] w-[18px] animate-spin" />
            Verifying…
          </>
        ) : (
          <>
            Verify &amp; Sign In <BadgeCheck className="h-[18px] w-[18px]" />
          </>
        )}
      </button>

      <div className="mt-3.5 flex items-center justify-between gap-3">
        <p className="text-[14px] text-muted">{canResend ? '' : `Expires in ${countdown}s`}</p>
        <button
          type="button"
          onClick={canResend ? handleResend : undefined}
          disabled={!canResend}
          className={`inline-flex items-center gap-1 text-[15px] font-semibold ${
            canResend ? 'text-primary hover:underline' : 'cursor-not-allowed text-muted/60'
          }`}
        >
          <RefreshCw className="h-[14px] w-[14px]" />
          {canResend ? 'Resend code' : `Resend in ${countdown}s`}
        </button>
      </div>
    </div>
  );
}

// ── Step 4: Forgot Password ──────────────────────────────────────────────────
function ForgotPasswordStep({ onBack }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      setSuccess(data.message || 'If that email exists, a reset link has been sent.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to send recovery email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to login
      </button>

      <h2 className="text-[24px] font-bold text-ink">Reset password</h2>
      <p className="mb-6 mt-1 text-[15px] leading-6 text-muted">
        Enter your email address and we will send you a link to reset your password.
      </p>

      {success ? (
        <div className="animate-scale-in space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-[15px] text-emerald-800">
          <div className="flex items-center gap-2">
            <CircleCheck className="h-[18px] w-[18px] text-emerald-600" />
            <span className="font-bold">Email sent</span>
          </div>
          <p>{success}</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="recovery-email" className="mb-1.5 block text-[15px] font-semibold text-ink">
              Email address
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
              <input
                id="recovery-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@duka.co.ke"
                className="input h-12 pl-10"
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-[15px] text-red-700 animate-scale-in">
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-[15px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
          >
            {loading ? 'Sending...' : 'Send reset link'}
          </button>
        </form>
      )}
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function Login() {
  const navigate = useNavigate();
  const { completeLogin } = useAuth();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState('role');
  const [role, setRole] = useState(null);
  const [otpData, setOtpData] = useState(null);

  const finishLogin = (user) => {
    completeLogin(user);
    const intent = searchParams.get('intent');
    const plan = searchParams.get('plan');
    if (user.setupComplete !== true) {
      navigate(intent === 'plan' && plan ? `/onboarding?plan=${encodeURIComponent(plan)}` : '/onboarding');
    } else if (intent === 'plan' && plan) {
      navigate(`/plans?plan=${encodeURIComponent(plan)}`);
    } else {
      navigate(user.role === 'cashier' ? '/checkout' : '/dashboard');
    }
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  if (step === 'role') {
    return (
      <RoleScreen
        onSelect={(selectedRole) => {
          setRole(selectedRole);
          setStep('credentials');
        }}
      />
    );
  }

  return (
    <LoginShell step={step} role={role}>
      {step === 'credentials' && (
        <CredentialsStep
          role={role}
          onBack={() => setStep('role')}
          onSuccess={(data) => {
            if (data.otpSent) {
              setOtpData(data);
              setStep('otp');
            } else {
              finishLogin(data);
            }
          }}
          onForgotPassword={() => setStep('forgot')}
        />
      )}
      {step === 'forgot' && <ForgotPasswordStep onBack={() => setStep('credentials')} />}
      {step === 'otp' && (
        <OtpStep
          otpData={otpData}
          onBack={() => setStep('credentials')}
          onVerified={finishLogin}
        />
      )}
    </LoginShell>
  );
}
