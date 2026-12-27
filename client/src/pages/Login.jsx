import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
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
  Store,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

// ── Step 1: Full-screen role split ────────────────────────────────────────────
function RoleScreen({ onSelect }) {
  const [hovered, setHovered] = useState(null);
  const roles = [
    { id: 'admin', label: 'Admin', sub: 'Manager Portal', desc: 'Dashboard, reports, inventory, settings and team management.', icon: ShieldCheck, perms: ['Full Dashboard', 'Reports', 'Settings', 'User Management'], dark: true },
    { id: 'cashier', label: 'Staff', sub: 'Cashier Portal', desc: 'POS checkout, M-Pesa payments, customers and transactions.', icon: ShoppingCart, perms: ['POS Checkout', 'M-Pesa Payments', 'Customers', 'Transactions'], dark: false },
  ];

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-x-hidden bg-canvas px-4 py-8 sm:px-6 sm:py-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-16 -top-24 h-72 w-72 rounded-full bg-primary/[0.06] blur-3xl" />
        <div className="absolute bottom-0 left-0 h-64 w-64 rounded-full bg-primary/[0.05] blur-3xl" />
      </div>
      <header className="relative z-10 mb-7 flex flex-col items-center text-center sm:mb-9">
        <div className="mb-3 flex h-[52px] w-[52px] items-center justify-center rounded-2xl bg-[var(--color-primary)] text-white shadow-sm">
          <Store className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-on-surface">RetailEdge POS</h1>
        <p className="mt-1 text-sm text-on-surface-variant">Select your role to sign in</p>
      </header>
      <div className="relative z-10 grid w-full max-w-[680px] gap-4 sm:grid-cols-2">
        {roles.map((role) => (
          <button
            key={role.id}
            onMouseEnter={() => setHovered(role.id)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelect(role.id)}
            className="group flex min-h-[330px] flex-col items-center rounded-3xl border-2 p-6 text-center shadow-sm transition-[border-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:p-7"
            style={{
              background: role.dark ? hovered === role.id ? '#003D2E' : '#004D3A' : '#ffffff',
              borderColor: role.dark ? hovered === role.id ? '#18A878' : 'transparent' : hovered === role.id ? 'var(--color-primary)' : 'rgba(0,0,0,0.07)',
              boxShadow: hovered === role.id ? '0 18px 44px rgba(0,77,58,0.18)' : '0 2px 8px rgba(0,0,0,0.06)',
            }}
          >
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{background: role.dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,107,79,0.08)'}}>
              <role.icon className={`h-6 w-6 ${role.dark ? 'text-white' : 'text-[var(--color-primary)]'}`} />
            </div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em]" style={{color: role.dark ? 'rgba(255,255,255,0.58)' : 'rgba(0,0,0,0.45)'}}>{role.sub}</p>
            <h2 className="text-2xl font-bold" style={{color: role.dark ? '#ffffff' : '#17201E'}}>{role.label}</h2>
            <p className="mt-2 max-w-[250px] text-sm leading-6" style={{color: role.dark ? 'rgba(255,255,255,0.72)' : '#66736F'}}>{role.desc}</p>
            <ul className="mt-5 flex flex-wrap justify-center gap-1.5">
              {role.perms.map((permission) => (
                <li key={permission} className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{background: role.dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,107,79,0.08)', color: role.dark ? 'rgba(255,255,255,0.78)' : '#004D3A'}}>{permission}</li>
              ))}
            </ul>
            <span className={`mt-auto inline-flex items-center gap-2 pt-5 text-sm font-bold ${role.dark ? 'text-white' : 'text-[var(--color-primary)]'}`}>
              Continue as {role.label}<ArrowRight className={`h-4 w-4 transition-transform group-hover:translate-x-1 ${hovered === role.id ? 'translate-x-1' : ''}`} />
            </span>
          </button>
        ))}
      </div>
      <p className="relative z-10 mt-7 text-center text-xs text-on-surface-variant/50">© 2026 RetailEdge</p>
    </main>
  );
}

// ── Shared login shell (steps 2 & 3) ─────────────────────────────────────────
function LoginShell({ children, step, role }) {
  const isAdmin = role === 'admin';
  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-2">

      {/* Left branding panel */}
      <div className="relative hidden flex-col overflow-hidden bg-brand-dark lg:flex">

        <div className="absolute inset-0 opacity-[0.07]"
          style={{backgroundImage:'radial-gradient(circle,white 1px,transparent 1px)',backgroundSize:'28px 28px'}} />
        <div className="absolute bottom-0 left-0 right-0 h-[180px]"
          style={{background:'linear-gradient(to top,rgba(0,0,0,0.25),transparent)'}} />

        <div className="relative z-10 flex min-h-screen flex-col p-8 xl:p-12">
          {/* Logo */}
          <div className="flex items-center gap-[12px]">
            <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-sm"><Store className="h-6 w-6 text-[var(--color-primary)]" /></div>
            <span className="text-[17px] font-bold text-white">RetailEdge POS</span>
          </div>

          {/* Center */}
          <div className="flex-1 flex flex-col justify-center">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 mb-5">
              {isAdmin ? <ShieldCheck className="h-4 w-4 text-white/70" /> : <ShoppingCart className="h-4 w-4 text-white/70" />}
              <span className="text-[12px] font-semibold text-white/70">
                {isAdmin ? 'Admin / Manager Portal' : 'Cashier / Staff Portal'}
              </span>
            </div>
            <h1 className="mb-4 text-4xl font-bold leading-tight text-white xl:text-[42px]">
              {isAdmin ? <>Full control<br/>at your fingertips.</> : <>Fast checkout.<br/>Happy customers.</>}
            </h1>
            <p className="max-w-sm text-base leading-7 text-white/75">
              {isAdmin
                ? 'Manage your team, track inventory and monitor every sale in real time.'
                : 'Process sales, accept M-Pesa and card payments, and serve customers faster.'}
            </p>

            <div className="mt-8 space-y-3">
              {(isAdmin
                 ? [{icon:LayoutDashboard, text:'Sales dashboard & analytics'},
                   {icon:Package,         text:'Inventory management'},
                   {icon:UsersRound,      text:'Team & user management'},
                   {icon:Settings,        text:'Business settings'}]
                 : [{icon:ShoppingCart, text:'Quick POS checkout'},
                   {icon:Smartphone,    text:'M-Pesa STK push payments'},
                   {icon:ReceiptText,  text:'Transaction history'},
                   {icon:UserRound,    text:'Customer lookup'}]
              ).map(f => (
                <div key={f.text} className="flex items-center gap-3">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-white/10">
                    <f.icon className="h-4 w-4 text-mint" />
                  </div>
                  <span className="text-sm font-medium text-white/80">{f.text}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-white/55">© 2026 RetailEdge</p>
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-[440px] rounded-lg border border-line bg-white p-5 shadow-card sm:p-8">

          {/* Mobile logo */}
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--color-primary)]"><Store className="h-5 w-5 text-white" /></div>
            <span className="text-base font-bold text-ink">RetailEdge POS</span>
          </div>

          {/* Step dots */}
          <div className="mb-7 flex items-center gap-2" aria-label={step === 'credentials' ? 'Step 1 of 2' : 'Step 2 of 2'}>
            {[0,1].map(i => {
              const cur = step==='credentials'?0:1;
              return (
                <div key={i} className={`h-1 rounded-full transition-all duration-300 ${
                  i===cur ? 'w-10 bg-[var(--color-primary)]' : i<cur ? 'w-5 bg-[var(--color-primary)]/40' : 'w-5 bg-line'
                }`} />
              );
            })}
          </div>

          {children}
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
    setError(''); setLoading(true);
    try {
      const data = await login(form.email, form.password);
      const userIsAdmin = data.role === 'admin' || data.role === 'manager';
      if (isAdmin && !userIsAdmin) { setError('This account does not have Admin/Manager access.'); setLoading(false); return; }
      if (!isAdmin && userIsAdmin) { setError('Please use the Admin/Manager login for this account.'); setLoading(false); return; }
      onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid email or password.');
    } finally { setLoading(false); }
  };

  return (
    <div className="animate-fade-in">
      <button onClick={onBack} className="group mb-6 flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-ink">
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
        Change role
      </button>

      <div className="mb-6">
        <div className="mb-2 inline-flex items-center gap-2 rounded-md bg-mint px-2.5 py-1.5 text-xs font-semibold text-primary">
          {isAdmin ? <ShieldCheck className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          {isAdmin ? 'Admin / Manager access' : 'Staff access'}
        </div>
        <h2 className="text-2xl font-bold text-ink">{isAdmin ? 'Admin sign in' : 'Staff sign in'}</h2>
        <p className="mt-1 text-sm text-muted">Use your RetailEdge account to continue.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-ink">Email address</label>
          <div className="relative w-full">
            <Mail className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input id="login-email" type="email" required autoFocus autoComplete="email"
              value={form.email} onChange={e => setForm(p => ({...p, email: e.target.value}))}
              placeholder={isAdmin ? 'admin@business.co.ke' : 'cashier@branch.co.ke'}
              className="block h-12 min-w-0 w-full rounded-md border border-line bg-white px-10 text-sm text-ink shadow-sm outline-none placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20" />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label htmlFor="login-password" className="block text-sm font-semibold text-ink">Password</label>
            <button type="button" onClick={onForgotPassword} className="text-xs font-semibold text-[var(--color-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
              Forgot password?
            </button>
          </div>
          <div className="relative w-full">
            <LockKeyhole className="absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input id="login-password" type={showPwd ? 'text' : 'password'} required autoComplete="current-password"
              value={form.password} onChange={e => setForm(p => ({...p, password: e.target.value}))}
              placeholder="Enter your password"
              className="block h-12 min-w-0 w-full rounded-md border border-line bg-white pl-10 pr-11 text-sm text-ink shadow-sm outline-none placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20" />
            <button type="button" onClick={() => setShowPwd(v => !v)} aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
              {showPwd ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-[10px] rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 animate-scale-in">
            <CircleAlert className="mt-[1px] h-4 w-4 flex-shrink-0 text-red-500" />{error}
          </div>
        )}

        <button type="submit" disabled={loading} aria-busy={loading}
          className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
          {loading ? <><LoaderCircle className="h-[18px] w-[18px] animate-spin" />Verifying…</> : <>Continue <ArrowRight className="h-[18px] w-[18px]" /></>}
        </button>
      </form>

      {import.meta.env.DEV && (
        <div className="mt-5 rounded-md border border-line bg-canvas p-3.5">
          <div className="flex items-start gap-2">
            <Info className="mt-[1px] h-[14px] w-[14px] flex-shrink-0 text-primary" />
            <div className="text-[11px]">
              <p className="mb-1.5 font-bold text-ink">Demo credentials</p>
              {isAdmin ? (
                <div><p className="font-mono text-muted">admin@retailedge.co.ke</p><p className="font-mono text-muted">admin1234</p></div>
              ) : (
                <div><p className="font-mono text-muted">cashier@retailedge.co.ke</p><p className="font-mono text-muted">cashier1234</p></div>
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
  const [otp, setOtp]             = useState(['','','','','','']);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const inputRefs = useRef([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
    let t=60;
    const id=setInterval(()=>{t--;setCountdown(t);if(t<=0){setCanResend(true);clearInterval(id);}},1000);
    return ()=>clearInterval(id);
  }, []);

  // In dev, the OTP is shown on screen, but we force the user to type it to simulate production
  // useEffect(() => { if(otpData?.devOtp) setOtp(String(otpData.devOtp).split('')); },[otpData?.devOtp]);

  const handleChange=(i,val)=>{
    if(!/^\d*$/.test(val))return;
    const next=[...otp];next[i]=val.slice(-1);setOtp(next);
    if (next.every(d => d !== '') && !loading) {
      void handleVerify(next.join(''));
    }
    if(val&&i<5)inputRefs.current[i+1]?.focus();
  };
  const handleKeyDown=(i,e)=>{ if(e.key==='Backspace'&&!otp[i]&&i>0)inputRefs.current[i-1]?.focus(); };
  const handlePaste=(e)=>{ const t=e.clipboardData.getData('text').replace(/\D/g,'').slice(0,6); if(t.length===6){setOtp(t.split(''));inputRefs.current[5]?.focus();} };

  const handleVerify=async(codeOverride)=>{
    const code = codeOverride ?? otp.join('');
    if(code.length<6)return setError('Enter all 6 digits');
    setError('');setLoading(true);
    try{ const u=await verifyOtp(otpData.email,code,rememberDevice);onVerified(u); }
    catch(err){ setError(err.response?.data?.message||'Incorrect code');setOtp(['','','','','','']);inputRefs.current[0]?.focus(); }
    finally{setLoading(false);}
  };

  const handleResend=async()=>{
    try{await resendOtp(otpData.email);setCountdown(60);setCanResend(false);setOtp(['','','','','','']);setError('');inputRefs.current[0]?.focus();
      let t=60;const id=setInterval(()=>{t--;setCountdown(t);if(t<=0){setCanResend(true);clearInterval(id);}},1000);}
    catch{setError('Failed to resend.');}
  };

  return (
    <div className="animate-fade-in">
      <button onClick={onBack} className="flex items-center gap-[6px] text-[12px] font-semibold text-on-surface-variant/60 hover:text-on-surface mb-[24px] transition-colors group">
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
        Back
      </button>

      <div className="flex flex-col items-center text-center mb-[28px]">
        <div className="w-[60px] h-[60px] rounded-2xl bg-primary/[0.08] flex items-center justify-center mb-[14px] relative">
          <MailCheck className="h-7 w-7 text-[var(--color-primary)]" />
          <div className="absolute -top-[4px] -right-[4px] w-[18px] h-[18px] rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center">
            <Check className="h-2.5 w-2.5 text-white" />
          </div>
        </div>
        <h2 className="text-[22px] font-black text-on-surface mb-[4px]">Check your email</h2>
        <p className="text-[13px] text-on-surface-variant/55">
          Code sent to <span className="font-semibold text-on-surface">{otpData?.email}</span>
        </p>
        {otpData?.devOtp && (
          <span className="mt-[8px] text-[11px] font-mono font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-[12px] py-[4px]">
            Dev: {otpData.devOtp}
          </span>
        )}
      </div>

      <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 text-left">
        <input type="checkbox" checked={rememberDevice} onChange={e => setRememberDevice(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" />
        <span><span className="block text-[12px] font-bold text-on-surface">Remember this device for 30 days</span><span className="mt-1 block text-[11px] leading-4 text-on-surface-variant">Only choose this on your personal device, never a shared checkout terminal.</span></span>
      </label>

      <div className="flex gap-[8px] justify-center mb-[20px]" onPaste={handlePaste}>
        {otp.map((digit,i)=>(
          <input key={i} ref={el=>inputRefs.current[i]=el}
            type="text" inputMode="numeric" maxLength={1} value={digit}
            onChange={e=>handleChange(i,e.target.value)}
            onKeyDown={e=>handleKeyDown(i,e)}
            className="w-[50px] h-[58px] text-center text-[22px] font-black rounded-2xl border-2 outline-none transition-all"
            style={{
              borderColor:error?'#ef4444':digit?'var(--color-primary)':'rgba(0,0,0,0.10)',
              background:digit?'rgba(var(--color-primary-rgb),0.05)':'white',
              color:digit?'var(--color-primary)':'#191c1e',
              boxShadow:digit?'0 0 0 3px rgba(var(--color-primary-rgb),0.10)':'none',
            }} />
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-[8px] p-[11px] bg-red-50 border border-red-200 rounded-xl text-[13px] text-red-700 mb-[14px] animate-scale-in">
          <CircleAlert className="h-4 w-4 flex-shrink-0 text-red-500" />{error}
        </div>
      )}

      <button onClick={handleVerify} disabled={loading||otp.join('').length<6} aria-busy={loading}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
        {loading
          ? <><LoaderCircle className="h-[18px] w-[18px] animate-spin" />Verifying…</>
          : <>Verify & Sign In <BadgeCheck className="h-[18px] w-[18px]" /></>}
      </button>

      <div className="flex items-center justify-between mt-[14px]">
        <p className="text-[12px] text-on-surface-variant/40">{canResend?'':'Expires in '+countdown+'s'}</p>
        <button onClick={canResend?handleResend:undefined} disabled={!canResend}
          className={`text-[12px] font-semibold flex items-center gap-[4px] ${canResend?'text-primary hover:underline':'text-on-surface-variant/30 cursor-not-allowed'}`}>
          <RefreshCw className="h-[14px] w-[14px]" />
          {canResend?'Resend code':'Resend in '+countdown+'s'}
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
    setError(''); setSuccess(''); setLoading(true);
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
      <button onClick={onBack} className="flex items-center gap-[6px] text-[12px] font-semibold text-on-surface-variant/60 hover:text-on-surface mb-[24px] transition-colors group">
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
        Back to login
      </button>

      <h2 className="text-[26px] font-black text-on-surface mb-[4px]">Reset Password</h2>
      <p className="text-[13px] text-on-surface-variant/55 mb-[28px]">
        Enter your email address and we'll send you a link to reset your password.
      </p>

      {success ? (
        <div className="p-[16px] bg-emerald-50 border border-emerald-200 rounded-xl text-[13px] text-emerald-800 space-y-[8px] animate-scale-in">
          <div className="flex items-center gap-[8px]">
            <CircleCheck className="h-[18px] w-[18px] text-emerald-600" />
            <span className="font-bold">Email Sent</span>
          </div>
          <p>{success}</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-[14px]">
          <div>
            <label htmlFor="recovery-email" className="mb-1.5 block text-sm font-semibold text-ink">Email address</label>
            <div className="relative">
              <Mail className="absolute left-[14px] top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-on-surface-variant/50" />
              <input id="recovery-email" type="email" required autoFocus autoComplete="email"
                value={email} onChange={e => setEmail(e.target.value)}
                placeholder="email@retailedge.co.ke"
                className="block w-full rounded-md border border-line bg-white py-3 pl-10 pr-3.5 text-sm text-ink shadow-sm outline-none placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20" />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-[10px] p-[12px] bg-red-50 border border-red-200 rounded-xl text-[13px] text-red-700 animate-scale-in">
              <CircleAlert className="mt-[1px] h-4 w-4 flex-shrink-0 text-red-500" />
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} aria-busy={loading}
            className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
            {loading ? 'Sending...' : 'Send Reset Link'}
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
  const [step, setStep]       = useState('role');
  const [role, setRole]       = useState(null);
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
      <RoleScreen onSelect={r => { setRole(r); setStep('credentials'); }} />
    );
  }

  return (
    <LoginShell step={step} role={role}>
      {step === 'credentials' && (
        <CredentialsStep role={role} onBack={() => setStep('role')}
          onSuccess={data => {
            if (data.otpSent) { setOtpData(data); setStep('otp'); }
            else finishLogin(data);
          }}
          onForgotPassword={() => setStep('forgot')} />
      )}
      {step === 'forgot' && (
        <ForgotPasswordStep onBack={() => setStep('credentials')} />
      )}
      {step === 'otp' && (
        <OtpStep otpData={otpData} onBack={() => setStep('credentials')}
          onVerified={finishLogin} />
      )}
    </LoginShell>
  );
}
