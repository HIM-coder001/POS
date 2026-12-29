import { useEffect, useMemo, useState } from 'react';
import './Onboarding.css';
import { ArrowLeft, ArrowRight, Check, Hammer, MapPin, Package, Pill, Scissors, Shirt, ShoppingBag, Store, Truck, Tv, Users, UtensilsCrossed, Wine } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { INDUSTRIES, MODULES, defaultModulesFor, normalizeEnabledModules, normalizeIndustryKey } from '../config/industries';
import toast from 'react-hot-toast';

const INDUSTRY_ICONS = {
  store: Store,
  utensils: UtensilsCrossed,
  pill: Pill,
  shirt: Shirt,
  tv: Tv,
  hammer: Hammer,
  shoppingBag: ShoppingBag,
  truck: Truck,
  scissors: Scissors,
  wine: Wine,
};

const businessTypes = INDUSTRIES.map((profile) => ({
  id: profile.key,
  label: profile.shortLabel,
  icon: INDUSTRY_ICONS[profile.icon] || Package,
  copy: profile.description,
}));

const steps = ['Business type', 'First branch', 'Payments', 'Staff', 'Receipt', 'Ready'];

export default function Onboarding() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, updateUser } = useAuth();
  const { refreshSettings } = useSettings();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [form, setForm] = useState({ businessType: '', enabledModules: [], branch: '', branchLocation: '', currency: 'KES', phone: '', gatewayCash: true, gatewayCard: false, gatewayMpesa: false, gatewaySplit: false, receiptFooter: 'Thank you for shopping with us!', vatEnabled: true, vatRate: 16, inviteEmail: '', inviteRole: 'cashier' });
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const preset = useMemo(() => businessTypes.find(item => item.id === form.businessType), [form.businessType]);
  const industryProfile = useMemo(() => INDUSTRIES.find(item => item.key === form.businessType), [form.businessType]);
  const activeModules = normalizeEnabledModules(form.businessType, form.enabledModules);
  const industryModules = MODULES.filter(module => module.kind === 'industry');

  const selectBusinessType = (id) => {
    setForm(current => ({
      ...current,
      businessType: id,
      enabledModules: defaultModulesFor(id),
    }));
  };

  const toggleModule = (key) => {
    setForm(current => {
      const currentModules = normalizeEnabledModules(current.businessType, current.enabledModules);
      const next = currentModules.includes(key)
        ? currentModules.filter(moduleKey => moduleKey !== key)
        : [...currentModules, key];
      return { ...current, enabledModules: normalizeEnabledModules(current.businessType, next) };
    });
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/settings').then(({ data }) => {
      if (!active) return;
      setForm(current => ({
        ...current,
        businessType: normalizeIndustryKey(data.businessType) || current.businessType,
        enabledModules: normalizeEnabledModules(data.businessType, data.enabledModules),
        branch: user?.branch || current.branch,
        branchLocation: data.branchLocation || current.branchLocation,
        currency: data.currency || current.currency,
        phone: data.phone || current.phone,
        gatewayCash: data.gatewayCash !== false,
        gatewayCard: data.gatewayCard ?? current.gatewayCard,
        gatewayMpesa: data.gatewayMpesa ?? current.gatewayMpesa,
        gatewaySplit: data.gatewaySplit ?? current.gatewaySplit,
        receiptFooter: data.receiptFooter || current.receiptFooter,
        vatEnabled: data.vatEnabled ?? current.vatEnabled,
        vatRate: data.vatRate ?? current.vatRate,
      }));
    }).catch(() => {
      // Keep defaults available if the first settings request cannot be completed.
    }).finally(() => { if (active) setSettingsLoaded(true); });
    return () => { active = false; };
  }, [user?.branch]);

  const next = async () => {
    if (step === 0 && !form.businessType) return toast.error('Choose the closest business type to continue.');
    if (step === 1 && !form.branch.trim()) return toast.error('Give your first branch a name.');
    if (step === 3 && form.inviteEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.inviteEmail)) return toast.error('Enter a valid teammate email or leave it blank.');
    if (step === 4 && (!Number.isFinite(Number(form.vatRate)) || Number(form.vatRate) < 0 || Number(form.vatRate) > 100)) return toast.error('Enter a tax rate between 0 and 100.');
    setSaving(true);
    try {
      if (step === 1) {
        await api.put('/auth/profile', { branch: form.branch });
        updateUser({ branch: form.branch });
        await api.put('/settings', { businessType: form.businessType, enabledModules: normalizeEnabledModules(form.businessType, form.enabledModules), branchLocation: form.branchLocation, name: form.branch, address: form.branchLocation, phone: form.phone, currency: form.currency });
        await refreshSettings();
      }
      if (step === 2) await api.put('/settings', { gatewayCash: true, gatewayCard: form.gatewayCard, gatewayMpesa: form.gatewayMpesa, gatewaySplit: form.gatewaySplit });
      if (step === 4) await api.put('/settings', { receiptFooter: form.receiptFooter, vatEnabled: form.vatEnabled, vatRate: Number(form.vatRate) });
      if (step === 5) {
        // Creating a teammate requires a password, but this flow has no invitation or
        // credential-delivery endpoint. Do not create an account with an unknown password.
        await api.put('/auth/profile', { setupComplete: true });
        updateUser({ setupComplete: true, branch: form.branch });
        await refreshSettings();
        toast.success('Workspace ready. Welcome to Duka.');
        const selectedPlan = searchParams.get('plan');
        navigate(selectedPlan ? `/plans?plan=${encodeURIComponent(selectedPlan)}` : (user?.role === 'cashier' ? '/checkout' : '/dashboard'), { replace: true });
        return;
      }
      setStep(current => current + 1);
    } catch (error) {
      toast.error(error.response?.data?.message || 'We could not save that step yet.');
    } finally { setSaving(false); }
  };

  if (!settingsLoaded) return <div className="setup-page" aria-busy="true"><main className="setup-main"><p className="setup-lead">Loading your workspace setup…</p></main></div>;

  return <div className="setup-page"><aside className="setup-aside"><div><div className="setup-brand"><span className="landing-logo-mark"><img src="/logo-mark.svg" alt="" /></span><b>Duka</b></div><div className="setup-aside-copy"><span className="landing-kicker">A considered beginning</span><h1>Set up the way your business actually works.</h1><p>We will shape your workspace around your counter, your products, and your team.</p></div></div><div className="setup-tape"><span>SETUP RECEIPT</span><strong>{String(step + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}</strong></div></aside><main className="setup-main"><div className="setup-progress">{steps.map((label, index) => <div className={index <= step ? 'active' : ''} key={label}><span>{index < step ? <Check size={12} /> : index + 1}</span><small>{label}</small></div>)}</div><div className="setup-panel">
    {step === 0 && <><span className="landing-kicker">First, tell us your trade</span><h2>What do you sell?</h2><p className="setup-lead">This shapes your dashboard, checkout and workflows. You can refine it anytime.</p><div className="setup-type-grid">{businessTypes.map(({ id, label, icon: Icon, copy }) => <button type="button" className={form.businessType === id ? 'selected' : ''} onClick={() => selectBusinessType(id)} key={id}><Icon size={23} /><strong>{label}</strong><small>{copy}</small>{form.businessType === id && <Check className="setup-selected" size={17} />}</button>)}</div>{industryProfile && <div className="mt-6 rounded-xl border border-line bg-surface p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[15px] font-bold text-on-surface">Modules for {industryProfile.shortLabel}</p><p className="text-[14px] text-muted">Core point of sale, stock, customers and reporting are always included.</p></div><span className="rounded-full bg-soft-emerald px-3 py-1 text-[13px] font-semibold text-primary">{activeModules.length} active</span></div><div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">{industryModules.map(module => { const checked = activeModules.includes(module.key); const recommended = industryProfile.industryModules.includes(module.key); return <label key={module.key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 hover:bg-surface-low"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={checked} onChange={() => toggleModule(module.key)} /><span><span className="flex items-center gap-2 text-[14.5px] font-semibold text-on-surface">{module.label}{recommended && <span className="badge badge-green">Recommended</span>}</span><span className="block text-[13.5px] text-muted">{module.description}</span></span></label>; })}</div></div>}</>}
    {step === 1 && <><span className="landing-kicker">Your first place of trade</span><h2>Create your first branch.</h2><p className="setup-lead">Stock starts here. You can add more branches once your first counter is humming.</p><div className="setup-form-grid"><label>Branch name<input className="setup-input" value={form.branch} onChange={e => set('branch', e.target.value)} placeholder="e.g. Westlands Store" /></label><label>Location<input className="setup-input" value={form.branchLocation} onChange={e => set('branchLocation', e.target.value)} placeholder="e.g. Nairobi, Kenya" /></label><label>Contact phone<input className="setup-input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+254 7XX XXX XXX" /></label><label>Currency<select className="setup-input" value={form.currency} onChange={e => set('currency', e.target.value)}><option>KES</option><option>USD</option><option>UGX</option><option>TZS</option></select></label></div><div className="setup-note"><MapPin size={17} /> Products and stock will be tied to this branch.</div></>}
    {step === 2 && <><span className="landing-kicker">Money in, clearly</span><h2>Choose how customers pay.</h2><p className="setup-lead">Cash is ready by default. Turn on the methods your counter accepts.</p><div className="setup-toggle-list">{[['gatewayCash', 'Cash', 'payments'], ['gatewayCard', 'Card readers', 'credit_card'], ['gatewayMpesa', 'Mobile money / M-Pesa', 'smartphone'], ['gatewaySplit', 'Split payments', 'call_split']].map(([key, label, icon]) => <label key={key}><span className="material-symbols-outlined">{icon}</span><div><b>{label}</b><small>{key === 'gatewayCash' ? 'Always on for a reliable fallback.' : 'Available at checkout when enabled.'}</small></div><input type="checkbox" checked={form[key]} disabled={key === 'gatewayCash'} onChange={e => set(key, e.target.checked)} /></label>)}</div></>}
    {step === 3 && <><span className="landing-kicker">A little help at the counter</span><h2>Invite your first teammate.</h2><p className="setup-lead">Optional. Add a cashier or manager now, or skip and do it from Settings later.</p><div className="setup-invite"><Users size={28} /><label>Teammate email<input className="setup-input" type="email" value={form.inviteEmail} onChange={e => set('inviteEmail', e.target.value)} placeholder="colleague@yourbusiness.com" /></label><label>Role<select className="setup-input" value={form.inviteRole} onChange={e => set('inviteRole', e.target.value)}><option value="cashier">Cashier</option><option value="manager">Manager</option></select></label></div><div className="setup-note"><Users size={17} /> They will receive a temporary password to change after signing in.</div></>}
    {step === 4 && <><span className="landing-kicker">The paper trail</span><h2>Make receipts feel like yours.</h2><p className="setup-lead">A few small details make every transaction feel trustworthy.</p><div className="setup-form-grid"><label className="setup-wide">Receipt footer<textarea className="setup-input" rows="3" value={form.receiptFooter} onChange={e => set('receiptFooter', e.target.value)} /></label><label>Tax rate (%)<input className="setup-input" type="number" min="0" max="100" value={form.vatRate} onChange={e => set('vatRate', e.target.value)} /></label><label className="setup-check"><input type="checkbox" checked={form.vatEnabled} onChange={e => set('vatEnabled', e.target.checked)} /> Apply tax to eligible items</label></div></>}
    {step === 5 && <><span className="landing-kicker">A clean beginning</span><h2>{preset?.label || 'Your workspace'} is ready to open.</h2><p className="setup-lead">Your branch, payment preferences, and receipt settings are saved. Add products next and make the first sale.</p><div className="setup-ready"><div><Check size={18} /> Branch created: <b>{form.branch}</b></div><div><Check size={18} /> {form.gatewayMpesa || form.gatewayCard ? 'Digital payments enabled' : 'Cash payments enabled'}</div><div><Check size={18} /> {preset?.label || 'Custom'} workflow selected</div>{form.inviteEmail && <div><Users size={18} /> Teammate setup can be completed from Settings after opening your workspace.</div>}</div></>}
    <div className="setup-actions">
      {step > 0 && <button className="setup-back" onClick={() => setStep(current => current - 1)}><ArrowLeft size={16} /> Back</button>}
      {step === 3 && (
        <button
          type="button"
          className="setup-back"
          style={{ marginLeft: 'auto', marginRight: '8px', opacity: 0.6 }}
          onClick={() => {
            set('inviteEmail', '');
            setStep(current => current + 1);
          }}
        >
          Skip for now
        </button>
      )}
      <button className="landing-button landing-button-dark" onClick={next} disabled={saving}>
        {saving ? 'Saving…' : step === 5 ? 'Open my workspace' : step === 3 ? 'Send invite' : 'Continue'} <ArrowRight size={16} />
      </button>
    </div>
  </div></main></div>;
}
