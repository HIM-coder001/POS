import { useEffect, useMemo, useState } from 'react';
import './Onboarding.css';
import {
  ArrowLeft, ArrowRight, Check, Hammer, LoaderCircle, MapPin, Package, Pill,
  ReceiptText, Scissors, Shirt, ShoppingBag, Store, Truck, Tv, Users,
  UtensilsCrossed, Wine,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import BrandLockup from '../components/BrandLockup';
import ReceiptPaper from '../components/checkout/ReceiptPaper';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  INDUSTRIES, MODULES, ROLE_META, defaultModulesFor,
  normalizeEnabledModules, normalizeIndustryKey,
} from '../config/industries';
import { getReceiptSample } from '../config/receiptSamples';
import { PLAN_DEFINITIONS } from '../lib/subscriptions';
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

const steps = [
  { label: 'Business type', hint: 'What you sell' },
  { label: 'First branch', hint: 'Name and location' },
  { label: 'Payments', hint: 'How customers pay' },
  { label: 'Staff', hint: 'Roles and access' },
  { label: 'Receipt', hint: 'Tax and footer' },
  { label: 'Ready', hint: 'Review and open' },
];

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

function ReceiptPreview({ form, preset }) {
  const parsedRate = Number(form.vatRate);
  const safeRate = Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 100 ? parsedRate : 0;
  const previewSettings = {
    name: form.name?.trim() || preset?.label || 'Your business',
    currency: form.currency || 'KES',
    vatRate: safeRate,
    receiptShowLogo: false,
    receiptShowDateTime: true,
    receiptShowServedBy: true,
    receiptShowTaxBreakdown: form.vatEnabled,
    receiptHeader: form.receiptHeader?.trim() || '',
    receiptFooter: form.receiptFooter?.trim() || '',
  };
  const sample = getReceiptSample(form.businessType, {
    vatEnabled: form.vatEnabled,
    vatRate: safeRate,
    branch: form.branch?.trim() || 'Main Branch',
  });

  return (
    <aside className="setup-receipt-preview" aria-label="Receipt preview">
      <div className="setup-receipt-head">
        <span><ReceiptText size={17} /></span>
        <div>
          <p className="setup-receipt-title">Receipt preview</p>
          <p className="setup-receipt-sub">
            {form.branch?.trim() || preset?.label || 'Your business'}
          </p>
        </div>
      </div>

      <ReceiptPaper sale={sample} settings={previewSettings} className="setup-receipt-paper" />

      <p className="setup-receipt-note">Preview updates as you choose a business type, tax rate and footer.</p>
    </aside>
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
    name: '',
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
    receiptHeader: 'Thank you for shopping with us!',
    receiptFooter: 'Goods once sold cannot be returned. Thank you!',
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
          name: settings.name || current.name,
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
          receiptHeader: settings.receiptHeader ?? current.receiptHeader,
          receiptFooter: settings.receiptFooter ?? current.receiptFooter,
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
        const selectedPlan = searchParams.get('plan');
        const selectedBilling = searchParams.get('billing') === 'yearly' ? 'yearly' : 'monthly';
        const startTrialAfterSignup = searchParams.get('trial') === '1';
        if (
          startTrialAfterSignup
          && user?.role === 'admin'
          && PLAN_DEFINITIONS[selectedPlan]
        ) {
          try {
            await api.post('/settings/subscription/trial', {
              plan: selectedPlan,
              billingCycle: selectedBilling,
            });
            await refreshSettings();
          } catch {
            // The Plans page will still offer the trial or payment option.
          }
        }
        toast.success('Workspace ready. Welcome to Duka.');
        navigate(
          selectedPlan
            ? `/plans?plan=${encodeURIComponent(selectedPlan)}&billing=${selectedBilling}`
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

  const paymentLabels = [
    form.gatewayCash && 'Cash',
    form.gatewayCard && 'Card',
    form.gatewayMpesa && 'M-Pesa',
    form.gatewaySplit && 'Split payments',
  ].filter(Boolean);

  return (
    <div className="setup-page" aria-busy={!settingsLoaded ? 'true' : undefined}>
      <aside className="setup-rail">
        <div className="setup-rail-inner">
          <BrandLockup inverse className="setup-rail-brand" />

          <div className="setup-rail-intro">
            <p className="setup-eyebrow">Workspace setup</p>
            <h1 className="setup-rail-title">Get your counter ready.</h1>
            <p className="setup-rail-copy">
              A few short steps to set your business type, first branch, payments and receipts.
            </p>
          </div>

          {settingsLoaded ? (
            <ol className="setup-progress" aria-label="Setup progress">
              {steps.map(({ label, hint }, index) => (
                <li
                  key={label}
                  className={index < step ? 'completed' : index === step ? 'active' : ''}
                  aria-current={index === step ? 'step' : undefined}
                >
                  <span className="setup-step-dot">
                    {index < step ? <Check size={13} /> : index + 1}
                  </span>
                  <span className="setup-step-text">
                    <span className="setup-step-label">{label}</span>
                    <small>{hint}</small>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="setup-rail-wait">Preparing your steps…</p>
          )}

          <p className="setup-rail-foot">Everything here can be changed later in Settings.</p>
        </div>
      </aside>

      <div className="setup-workspace">
        <header className="setup-mobilebar">
          <BrandLockup />
          <span className="setup-counter" aria-hidden="true">
            {settingsLoaded
              ? `${String(step + 1).padStart(2, '0')} / ${String(steps.length).padStart(2, '0')}`
              : 'Setup'}
          </span>
        </header>

        {settingsLoaded && (
          <div className="setup-mobile-progress" aria-hidden="true">
            <span style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
        )}

        <main className="setup-main">
          {!settingsLoaded ? (
            <div className="setup-loading-card">
              <LoaderCircle size={26} />
              <p className="setup-loading-title">Workspace setup</p>
              <p className="setup-lead">Loading your workspace setup…</p>
            </div>
          ) : (
            <section className="setup-panel" aria-labelledby="setup-heading">
              <p className="setup-panel-step">
                Step {step + 1} of {steps.length} · {steps[step].label}
              </p>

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
                        <span className="setup-type-top">
                          <span className="setup-type-icon"><Icon size={20} /></span>
                          {form.businessType === id && (
                            <span className="setup-selected"><Check size={13} /></span>
                          )}
                        </span>
                        <strong>{label}</strong>
                        <small>{copy}</small>
                      </button>
                    ))}
                  </div>

                  {industryProfile && (
                    <div className="setup-modules">
                      <div className="setup-modules-head">
                        <div>
                          <p className="setup-modules-title">Modules for {industryProfile.shortLabel}</p>
                          <p className="setup-modules-sub">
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
                  <div className="setup-form-grid setup-form-narrow">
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
                      <label
                        key={key}
                        className={`${key === 'gatewayCash' ? 'setup-toggle-disabled' : ''} ${form[key] ? 'is-on' : ''}`}
                      >
                        <span className="setup-toggle-icon material-symbols-outlined" aria-hidden="true">{icon}</span>
                        <div className="setup-toggle-copy">
                          <b>{label}</b>
                          <small>{hint}</small>
                        </div>
                        <span className="setup-switch">
                          <input
                            type="checkbox"
                            aria-label={label}
                            checked={form[key]}
                            disabled={key === 'gatewayCash'}
                            onChange={(e) => set(key, e.target.checked)}
                          />
                        </span>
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
                        <span className="setup-role-icon material-symbols-outlined" aria-hidden="true">{meta.icon}</span>
                        <div className="setup-role-copy">
                          <strong>{meta.label}</strong>
                          <span>{meta.desc}</span>
                        </div>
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
                  <div className="setup-receipt-layout">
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
                    <ReceiptPreview form={form} preset={preset} />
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
                    <div className="setup-ready-item">
                      <span className="setup-ready-icon"><Check size={16} /></span>
                      <div className="setup-ready-copy">
                        <span className="setup-ready-label">Branch saved</span>
                        <b>{form.branch}</b>
                      </div>
                    </div>
                    <div className="setup-ready-item">
                      <span className="setup-ready-icon"><Check size={16} /></span>
                      <div className="setup-ready-copy">
                        <span className="setup-ready-label">Payment methods</span>
                        <b>{paymentLabels.join(', ') || 'Cash'}</b>
                      </div>
                    </div>
                    <div className="setup-ready-item">
                      <span className="setup-ready-icon"><Check size={16} /></span>
                      <div className="setup-ready-copy">
                        <span className="setup-ready-label">Workflow</span>
                        <b>{preset?.label || 'Custom'} workflow selected</b>
                      </div>
                    </div>
                    <div className="setup-ready-item">
                      <span className="setup-ready-icon"><Users size={16} /></span>
                      <div className="setup-ready-copy">
                        <span className="setup-ready-label">Team</span>
                        <b>Staff accounts can be added from Settings → Users.</b>
                      </div>
                    </div>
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
          )}
        </main>
      </div>
    </div>
  );
}
