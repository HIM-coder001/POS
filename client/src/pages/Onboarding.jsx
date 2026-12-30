import { useEffect, useMemo, useState } from 'react';
import './Onboarding.css';
import {
  ArrowLeft, ArrowRight, Check, Hammer, MapPin, Package, Pill, Scissors,
  Shirt, ShoppingBag, Store, Truck, Tv, Users, UtensilsCrossed, Wine,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  INDUSTRIES, MODULES, ROLE_META, defaultModulesFor,
  normalizeEnabledModules, normalizeIndustryKey,
} from '../config/industries';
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

const PAYMENT_OPTIONS = [
  ['gatewayCash', 'Cash', 'payments', 'Always available as a fallback.'],
  ['gatewayCard', 'Card', 'credit_card', 'For card readers at the counter.'],
  ['gatewayMpesa', 'Mobile money / M-Pesa', 'smartphone', 'M-Pesa STK push to the customer phone.'],
  ['gatewaySplit', 'Split payments', 'call_split', 'Split one sale across more than one method.'],
];

function StepHeader({ title, lead }) {
  return (
    <>
      <h2 id="setup-heading" className="setup-title">{title}</h2>
      <p className="setup-lead">{lead}</p>
    </>
  );
}

export default function Onboarding() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, updateUser } = useAuth();
  const { refreshSettings } = useSettings();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [form, setForm] = useState({
    businessType: '',
    enabledModules: [],
    branch: '',
    branchLocation: '',
    currency: 'KES',
    phone: '',
    gatewayCash: true,
    gatewayCard: false,
    gatewayMpesa: false,
    gatewaySplit: false,
    receiptFooter: 'Thank you for shopping with us!',
    vatEnabled: true,
    vatRate: 16,
  });

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const preset = useMemo(() => businessTypes.find((item) => item.id === form.businessType), [form.businessType]);
  const industryProfile = useMemo(() => INDUSTRIES.find((item) => item.key === form.businessType), [form.businessType]);
  const activeModules = normalizeEnabledModules(form.businessType, form.enabledModules);
  const industryModules = MODULES.filter((module) => module.kind === 'industry');

  const selectBusinessType = (id) => {
    setForm((current) => ({
      ...current,
      businessType: id,
      enabledModules: defaultModulesFor(id),
    }));
  };

  const toggleModule = (key) => {
    setForm((current) => {
      const currentModules = normalizeEnabledModules(current.businessType, current.enabledModules);
      const next = currentModules.includes(key)
        ? currentModules.filter((moduleKey) => moduleKey !== key)
        : [...currentModules, key];
      return { ...current, enabledModules: normalizeEnabledModules(current.businessType, next) };
    });
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    let active = true;
    api.get('/settings')
      .then(({ data }) => {
        if (!active) return;
        const settings = data || {};
        setForm((current) => ({
          ...current,
          businessType: normalizeIndustryKey(settings.businessType) || current.businessType,
          enabledModules: normalizeEnabledModules(settings.businessType, settings.enabledModules),
          branch: user?.branch || current.branch,
          branchLocation: settings.branchLocation || current.branchLocation,
          currency: settings.currency || current.currency,
          phone: settings.phone || current.phone,
          gatewayCash: settings.gatewayCash !== false,
          gatewayCard: settings.gatewayCard ?? current.gatewayCard,
          gatewayMpesa: settings.gatewayMpesa ?? current.gatewayMpesa,
          gatewaySplit: settings.gatewaySplit ?? current.gatewaySplit,
          receiptFooter: settings.receiptFooter || current.receiptFooter,
          vatEnabled: settings.vatEnabled ?? current.vatEnabled,
          vatRate: settings.vatRate ?? current.vatRate,
        }));
      })
      .catch(() => {
        // Keep the defaults available if the first settings request fails.
      })
      .finally(() => {
        if (active) setSettingsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [user?.branch]);

  const next = async () => {
    if (step === 0 && !form.businessType) {
      return toast.error('Choose the closest business type to continue.');
    }
    if (step === 1 && !form.branch.trim()) {
      return toast.error('Give your first branch a name.');
    }
    if (step === 4 && (!Number.isFinite(Number(form.vatRate)) || Number(form.vatRate) < 0 || Number(form.vatRate) > 100)) {
      return toast.error('Enter a tax rate between 0 and 100.');
    }

    setSaving(true);
    try {
      if (step === 1) {
        await api.put('/auth/profile', { branch: form.branch });
        updateUser({ branch: form.branch });
        await api.put('/settings', {
          businessType: form.businessType,
          enabledModules: normalizeEnabledModules(form.businessType, form.enabledModules),
          branchLocation: form.branchLocation,
          address: form.branchLocation,
          phone: form.phone,
          currency: form.currency,
        });
        await refreshSettings();
      }
      if (step === 2) {
        await api.put('/settings', {
          gatewayCash: true,
          gatewayCard: form.gatewayCard,
          gatewayMpesa: form.gatewayMpesa,
          gatewaySplit: form.gatewaySplit,
        });
      }
      if (step === 4) {
        await api.put('/settings', {
          receiptFooter: form.receiptFooter,
          vatEnabled: form.vatEnabled,
          vatRate: Number(form.vatRate),
        });
      }
      if (step === 5) {
        await api.put('/auth/profile', { setupComplete: true });
        updateUser({ setupComplete: true, branch: form.branch });
        await refreshSettings();
        toast.success('Workspace ready. Welcome to Duka.');
        const selectedPlan = searchParams.get('plan');
        navigate(
          selectedPlan
            ? `/plans?plan=${encodeURIComponent(selectedPlan)}`
            : (user?.role === 'cashier' ? '/checkout' : '/dashboard'),
          { replace: true }
        );
        return;
      }
      setStep((current) => current + 1);
    } catch (error) {
      toast.error(error.response?.data?.message || 'We could not save that step yet.');
    } finally {
      setSaving(false);
    }
  };

  if (!settingsLoaded) {
    return (
      <div className="setup-page" aria-busy="true">
        <header className="setup-topbar">
          <div className="setup-topbar-inner">
            <Link to="/" className="setup-brand">
              <span className="setup-logo"><img src="/logo-mark.svg" alt="" /></span>
              <span>Duka</span>
            </Link>
            <span className="setup-topbar-title">Workspace setup</span>
          </div>
        </header>
        <main className="setup-main">
          <p className="setup-lead">Loading your workspace setup…</p>
        </main>
      </div>
    );
  }

  const paymentLabels = [
    form.gatewayCash && 'Cash',
    form.gatewayCard && 'Card',
    form.gatewayMpesa && 'M-Pesa',
    form.gatewaySplit && 'Split payments',
  ].filter(Boolean);

  return (
    <div className="setup-page">
      <header className="setup-topbar">
        <div className="setup-topbar-inner">
          <Link to="/" className="setup-brand">
            <span className="setup-logo"><img src="/logo-mark.svg" alt="" /></span>
            <span>Duka</span>
          </Link>
          <span className="setup-topbar-title">Workspace setup</span>
          <span className="setup-counter" aria-hidden="true">
            {String(step + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}
          </span>
        </div>
      </header>

      <main className="setup-main">
        <ol className="setup-progress" aria-label="Setup progress">
          {steps.map((label, index) => (
            <li
              key={label}
              className={index < step ? 'completed' : index === step ? 'active' : ''}
              aria-current={index === step ? 'step' : undefined}
            >
              <span>{index < step ? <Check size={13} /> : index + 1}</span>
              <small>{label}</small>
            </li>
          ))}
        </ol>

        <section className="setup-panel" aria-labelledby="setup-heading">
          {step === 0 && (
            <>
              <StepHeader
                title="What do you sell?"
                lead="This shapes your dashboard, checkout and workflows. You can change it later in Settings."
              />
              <div className="setup-type-grid">
                {businessTypes.map(({ id, label, icon: Icon, copy }) => (
                  <button
                    type="button"
                    key={id}
                    className={form.businessType === id ? 'selected' : ''}
                    aria-pressed={form.businessType === id}
                    onClick={() => selectBusinessType(id)}
                  >
                    <Icon size={22} />
                    <strong>{label}</strong>
                    <small>{copy}</small>
                    {form.businessType === id && <Check className="setup-selected" size={17} />}
                  </button>
                ))}
              </div>

              {industryProfile && (
                <div className="setup-modules">
                  <div className="setup-modules-head">
                    <div>
                      <p className="text-[15px] font-bold text-on-surface">Modules for {industryProfile.shortLabel}</p>
                      <p className="text-[14px] text-muted">
                        Core point of sale, stock, customers and reporting are always included.
                      </p>
                    </div>
                    <span className="setup-count">{activeModules.length} active</span>
                  </div>
                  <div className="setup-modules-grid">
                    {industryModules.map((module) => {
                      const checked = activeModules.includes(module.key);
                      const recommended = industryProfile.industryModules.includes(module.key);
                      return (
                        <label key={module.key} className="setup-module-option">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleModule(module.key)}
                          />
                          <span>
                            <span className="setup-module-label">
                              {module.label}
                              {recommended && <span className="setup-recommended">Recommended</span>}
                            </span>
                            <span className="setup-module-copy">{module.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <StepHeader
                title="Create your first branch."
                lead="Stock and sales start with this branch. You can add more branches later."
              />
              <div className="setup-form-grid">
                <label>
                  Branch name
                  <input
                    className="setup-input"
                    value={form.branch}
                    onChange={(e) => set('branch', e.target.value)}
                    placeholder="e.g. Westlands Store"
                  />
                </label>
                <label>
                  Location
                  <input
                    className="setup-input"
                    value={form.branchLocation}
                    onChange={(e) => set('branchLocation', e.target.value)}
                    placeholder="e.g. Nairobi, Kenya"
                  />
                </label>
                <label>
                  Contact phone
                  <input
                    className="setup-input"
                    value={form.phone}
                    onChange={(e) => set('phone', e.target.value)}
                    placeholder="+254 7XX XXX XXX"
                  />
                </label>
                <label>
                  Currency
                  <select
                    className="setup-input"
                    value={form.currency}
                    onChange={(e) => set('currency', e.target.value)}
                  >
                    <option value="KES">KES</option>
                    <option value="USD">USD</option>
                    <option value="UGX">UGX</option>
                    <option value="TZS">TZS</option>
                  </select>
                </label>
              </div>
              <div className="setup-note">
                <MapPin size={17} />
                Products and stock will be tied to this branch. These details can be changed later in Settings.
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <StepHeader
                title="Choose how customers pay."
                lead="Cash is ready by default. Turn on the methods your counter accepts."
              />
              <div className="setup-toggle-list">
                {PAYMENT_OPTIONS.map(([key, label, icon, hint]) => (
                  <label key={key} className={key === 'gatewayCash' ? 'setup-toggle-disabled' : ''}>
                    <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
                    <div>
                      <b>{label}</b>
                      <small>{hint}</small>
                    </div>
                    <input
                      type="checkbox"
                      checked={form[key]}
                      disabled={key === 'gatewayCash'}
                      onChange={(e) => set(key, e.target.checked)}
                    />
                  </label>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <StepHeader
                title="Add your team after setup."
                lead="Staff accounts and permissions are managed from Settings → Users once your workspace opens. There is nothing to send now."
              />
              <ul className="setup-role-list">
                {Object.entries(ROLE_META).map(([key, meta]) => (
                  <li key={key}>
                    <strong>{meta.label}</strong>
                    <span>{meta.desc}</span>
                  </li>
                ))}
              </ul>
              <div className="setup-note">
                <Users size={17} />
                You can add staff and change what each role can access from Settings → Users and Settings → Roles.
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <StepHeader
                title="Make receipts feel like yours."
                lead="A few details for the receipts your customers take home."
              />
              <div className="setup-form-grid">
                <label className="setup-wide">
                  Receipt footer
                  <textarea
                    className="setup-input"
                    rows="3"
                    value={form.receiptFooter}
                    onChange={(e) => set('receiptFooter', e.target.value)}
                  />
                </label>
                <label>
                  Tax rate (%)
                  <input
                    className="setup-input"
                    type="number"
                    min="0"
                    max="100"
                    value={form.vatRate}
                    onChange={(e) => set('vatRate', e.target.value)}
                  />
                </label>
                <label className="setup-check">
                  <input
                    type="checkbox"
                    checked={form.vatEnabled}
                    onChange={(e) => set('vatEnabled', e.target.checked)}
                  />
                  Apply tax to eligible items
                </label>
              </div>
            </>
          )}

          {step === 5 && (
            <>
              <StepHeader
                title={`${preset?.label || 'Your workspace'} is ready to open.`}
                lead="Your branch, payment preferences and receipt settings are saved. Add products next and make the first sale."
              />
              <div className="setup-ready">
                <div><Check size={18} /> Branch saved: <b>{form.branch}</b></div>
                <div><Check size={18} /> Payment methods: <b>{paymentLabels.join(', ') || 'Cash'}</b></div>
                <div><Check size={18} /> {preset?.label || 'Custom'} workflow selected</div>
                <div><Users size={18} /> Staff accounts can be added from Settings → Users.</div>
              </div>
            </>
          )}

          <div className="setup-actions">
            {step > 0 && (
              <button type="button" className="setup-back" onClick={() => setStep((current) => current - 1)}>
                <ArrowLeft size={16} /> Back
              </button>
            )}
            <button type="button" className="setup-primary" onClick={next} disabled={saving} aria-busy={saving}>
              {saving ? 'Saving…' : step === 5 ? 'Open my workspace' : 'Continue'}
              <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
