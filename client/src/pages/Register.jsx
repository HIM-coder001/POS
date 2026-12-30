import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CircleAlert, Eye, EyeOff,
  LoaderCircle, LockKeyhole, Mail, UserRound, Building2,
  ScanLine, Smartphone, Package, UsersRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

const INCLUDED = [
  { icon: ScanLine, text: 'Barcode checkout with receipts' },
  { icon: Package, text: 'Stock, purchases and suppliers' },
  { icon: Smartphone, text: 'Cash, M-Pesa, card and split payments' },
  { icon: UsersRound, text: 'Branches, devices and staff permissions' },
];

export default function Register() {
  const navigate = useNavigate();
  const { completeLogin } = useAuth();

  const [form, setForm] = useState({
    businessName: '',
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));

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
      });
      completeLogin(data);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas font-sans lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      {/* Left summary panel */}
      <aside className="hidden flex-col justify-between bg-primary-dark p-8 text-white lg:flex xl:p-10">
        <Link to="/" className="inline-flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white p-1.5">
            <img src="/logo-mark.svg" alt="" className="h-full w-full" />
          </span>
          <span className="text-[17px] font-bold">Duka POS</span>
        </Link>

        <div className="max-w-[320px]">
          <p className="text-[14px] font-semibold text-white/70">Create your workspace</p>
          <h1 className="mt-2 text-[28px] font-bold leading-tight">Set up your business in a short guided flow.</h1>
          <p className="mt-3 text-[15px] leading-6 text-white/75">
            Choose your business type, first branch, payment methods and receipt details.
            You can refine everything later in Settings.
          </p>

          <ul className="mt-7 space-y-3 text-[14px] text-white/85">
            {INCLUDED.map(({ icon: Icon, text }) => (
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
      <div className="flex min-h-screen items-start justify-center overflow-y-auto px-4 py-10 sm:px-8 lg:items-center lg:px-12">
        <div className="w-full max-w-[440px]">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <img src="/logo-mark.svg" alt="" className="h-9 w-9" />
              <span className="text-base font-bold text-ink">Duka POS</span>
            </Link>
          </div>

          <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
            <Link
              to="/"
              className="mb-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-muted transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to home
            </Link>

            <div className="mb-6">
              <h2 className="text-[24px] font-bold text-ink">Create your workspace</h2>
              <p className="mt-1 text-[15px] text-muted">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-primary hover:underline">Sign in</Link>
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reg-business" className="mb-1.5 block text-[15px] font-semibold text-ink">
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
                <label htmlFor="reg-name" className="mb-1.5 block text-[15px] font-semibold text-ink">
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
                <label htmlFor="reg-email" className="mb-1.5 block text-[15px] font-semibold text-ink">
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
                <label htmlFor="reg-password" className="mb-1.5 block text-[15px] font-semibold text-ink">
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
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                  >
                    {showPwd ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reg-confirm" className="mb-1.5 block text-[15px] font-semibold text-ink">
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
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
                    aria-label={showConfirm ? 'Hide' : 'Show'}
                  >
                    {showConfirm ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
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
                    Creating workspace…
                  </>
                ) : (
                  <>
                    Create workspace <ArrowRight className="h-[18px] w-[18px]" />
                  </>
                )}
              </button>
            </form>

            <p className="mt-5 text-center text-[14px] leading-5 text-muted">
              By creating an account you agree to our Terms of Service and Privacy Policy.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
