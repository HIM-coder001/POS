import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BadgeCheck, CircleAlert, Eye, EyeOff,
  LoaderCircle, LockKeyhole, Mail, Store, UserRound, Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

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
  const [showPwd,    setShowPwd]    = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading,    setLoading]    = useState(false);
  const [error,      setError]      = useState('');

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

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
        name:         form.name.trim(),
        email:        form.email.trim(),
        password:     form.password,
        businessName: form.businessName.trim(),
      });
      // Auto-login after signup
      completeLogin(data);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7faf7] lg:grid lg:grid-cols-2 font-sans">

      {/* ── Left branding panel ── */}
      <div className="relative hidden lg:flex flex-col overflow-hidden"
        style={{ background: 'linear-gradient(145deg, #003d2e 0%, #00593f 60%, #006b4f 100%)' }}>
        <div className="absolute inset-0 opacity-[0.06]"
          style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
        <div className="absolute bottom-0 left-0 right-0 h-48"
          style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.25), transparent)' }} />

        <div className="relative z-10 flex min-h-screen flex-col p-10 xl:p-14">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-sm">
              <Store className="h-6 w-6 text-emerald-700" />
            </div>
            <span className="text-[17px] font-bold text-white">RetailEdge POS</span>
          </div>

          {/* Center content */}
          <div className="flex-1 flex flex-col justify-center">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 mb-5">
              <BadgeCheck className="h-4 w-4 text-white/70" />
              <span className="text-[12px] font-semibold text-white/70">Free to get started</span>
            </div>
            <h1 className="text-[38px] xl:text-[46px] font-extrabold leading-tight text-white mb-5">
              Your business,<br/>up and running<br/>in minutes.
            </h1>
            <p className="max-w-sm text-base leading-7 text-white/70">
              Create your workspace, set up your counter, and make your first sale — all in one flow.
            </p>

            <div className="mt-10 space-y-4">
              {[
                ['storefront',   'Business profile & branding'],
                ['point_of_sale','Fast POS checkout with barcode scan'],
                ['phone_android','M-Pesa, card, and cash payments'],
                ['analytics',    'Sales reports & inventory tracking'],
              ].map(([icon, text]) => (
                <div key={text} className="flex items-center gap-3">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-white/10">
                    <span className="material-symbols-outlined icon-fill text-emerald-300" style={{ fontSize: '16px' }}>{icon}</span>
                  </div>
                  <span className="text-sm font-medium text-white/80">{text}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-white/40">© 2026 RetailEdge</p>
        </div>
      </div>

      {/* ── Right form panel ── */}
      <div className="flex min-h-screen items-start justify-center px-4 py-10 sm:px-8 lg:items-center lg:px-12 overflow-y-auto">
        <div className="w-full max-w-[440px]">

          {/* Mobile logo */}
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-emerald-700">
              <Store className="h-5 w-5 text-white" />
            </div>
            <span className="text-base font-bold text-slate-900">RetailEdge POS</span>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">

            {/* Back link */}
            <Link to="/" className="group mb-6 flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800 transition-colors">
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              Back to home
            </Link>

            <div className="mb-6">
              <h2 className="text-[24px] font-extrabold text-slate-900">Create your workspace</h2>
              <p className="mt-1 text-[13px] text-slate-500">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-emerald-700 hover:underline">Sign in</Link>
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">

              {/* Business name */}
              <div>
                <label htmlFor="reg-business" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Business name
                </label>
                <div className="relative">
                  <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-slate-400" />
                  <input
                    id="reg-business"
                    type="text"
                    required
                    autoFocus
                    value={form.businessName}
                    onChange={e => set('businessName', e.target.value)}
                    placeholder="e.g. Mama Pima Store"
                    className="block h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>

              {/* Full name */}
              <div>
                <label htmlFor="reg-name" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Your full name
                </label>
                <div className="relative">
                  <UserRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-slate-400" />
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={e => set('name', e.target.value)}
                    placeholder="e.g. Grace Wanjiru"
                    className="block h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>

              {/* Email */}
              <div>
                <label htmlFor="reg-email" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-slate-400" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={form.email}
                    onChange={e => set('email', e.target.value)}
                    placeholder="you@business.co.ke"
                    className="block h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <label htmlFor="reg-password" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Password <span className="text-slate-400 font-normal">(min. 8 characters)</span>
                </label>
                <div className="relative">
                  <LockKeyhole className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-slate-400" />
                  <input
                    id="reg-password"
                    type={showPwd ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={form.password}
                    onChange={e => set('password', e.target.value)}
                    placeholder="Create a strong password"
                    className="block h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-11 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                  <button type="button" onClick={() => setShowPwd(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                    aria-label={showPwd ? 'Hide password' : 'Show password'}>
                    {showPwd ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
                  </button>
                </div>
              </div>

              {/* Confirm password */}
              <div>
                <label htmlFor="reg-confirm" className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Confirm password
                </label>
                <div className="relative">
                  <LockKeyhole className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-slate-400" />
                  <input
                    id="reg-confirm"
                    type={showConfirm ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={form.confirmPassword}
                    onChange={e => set('confirmPassword', e.target.value)}
                    placeholder="Repeat your password"
                    className="block h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-11 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                  <button type="button" onClick={() => setShowConfirm(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                    aria-label={showConfirm ? 'Hide' : 'Show'}>
                    {showConfirm ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
                  </button>
                </div>
              </div>

              {/* Error */}
              {error && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700 animate-scale-in">
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
                  {error}
                </div>
              )}

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
              >
                {loading
                  ? <><LoaderCircle className="h-[18px] w-[18px] animate-spin" />Creating workspace…</>
                  : <>Create workspace <ArrowRight className="h-[18px] w-[18px]" /></>}
              </button>
            </form>

            <p className="mt-5 text-center text-[11px] text-slate-400 leading-5">
              By creating an account you agree to our Terms of Service and Privacy Policy.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
