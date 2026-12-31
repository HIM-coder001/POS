import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Building2, Check, ChevronDown, CreditCard, Hammer,
  LayoutDashboard, Menu, Package, Pill, ScanLine, Scissors, ShieldCheck,
  Shirt, ShoppingBag, Store, Truck, Tv, Users, UtensilsCrossed, Wine, X,
} from 'lucide-react';
import BrandLockup from '../components/BrandLockup';
import { INDUSTRIES, MODULES } from '../config/industries';
import {
  PLAN_DEFINITIONS, TRIAL_DAYS, formatPlanLimit, getPlanPrice,
} from '../lib/subscriptions';

const NAV_LINKS = [
  { label: 'Platform', href: '#platform' },
  { label: 'For your business', href: '#businesses' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'How it works', href: '#workflow' },
  { label: 'FAQ', href: '#faq' },
];

const MODULE_LABELS = Object.fromEntries(MODULES.map((module) => [module.key, module.label]));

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

const FEATURES = [
  {
    icon: ScanLine,
    title: 'Checkout that fits your products',
    text: 'Find items by barcode, name or SKU. Sell weighted and fractional quantities, variants, packs, serial-tracked devices, prescription items and age-restricted products when your industry needs them.',
  },
  {
    icon: CreditCard,
    title: 'Payments at the counter',
    text: 'Record cash, card, split payments and M-Pesa STK push. Wholesale accounts can be given credit limits and tracked balances when the wholesale module is enabled.',
  },
  {
    icon: Package,
    title: 'Stock and purchasing',
    text: 'Stock updates on every sale, refund, void and adjustment. Receive purchases, keep supplier records, track pharmacy batches with expiry dates, and follow serial numbers and warranties.',
  },
  {
    icon: LayoutDashboard,
    title: 'Industry workflows',
    text: 'Restaurant tables, orders and kitchen display; pharmacy dispensing with FEFO batches; salon services, staff schedules and appointments; bulk units for hardware; and more.',
  },
  {
    icon: Building2,
    title: 'Branches, devices and team',
    text: 'Run multiple branches with separate stock and staff. Register POS terminals, tablets and printers, and assign roles so each person only sees the tools and permissions they need.',
  },
  {
    icon: BarChart3,
    title: 'Reports and finance',
    text: 'Review daily sales, payment breakdowns, best sellers, low stock, expenses, purchases and finance from one dashboard, with CSV export where you need to work further in a spreadsheet.',
  },
];

const WORKFLOW_STEPS = [
  {
    icon: Store,
    label: 'Set up',
    title: 'Create your workspace',
    text: 'Sign up with your business name and email. A short setup flow covers your business type, first branch, payment methods and receipt details. Everything can be changed later in Settings.',
  },
  {
    icon: Package,
    label: 'Stock up',
    title: 'Add products and staff',
    text: 'Add products manually or import them, set prices and stock, and enable the industry modules you use. Add staff from Settings → Users and choose a role for each person.',
  },
  {
    icon: ScanLine,
    label: 'Start selling',
    title: 'Sell and review',
    text: 'Use checkout on desktop, tablet or phone, take payments, print receipts, and review sales, stock and finance from the dashboard.',
  },
];

const FAQ_ITEMS = [
  {
    question: 'What is Duka POS?',
    answer: 'Duka is a point-of-sale and business management system. It brings checkout, products and stock, purchases and suppliers, customers, payments, expenses, reports, branches, devices and staff permissions into one workspace.',
  },
  {
    question: 'Which businesses can use Duka?',
    answer: 'Duka is set up for supermarkets and general retail, restaurants and cafés, pharmacies, fashion and electronics shops, hardware stores, wholesalers, salons, and liquor outlets. Your business type turns on the modules it needs, and extra modules can be enabled in Settings.',
  },
  {
    question: 'Can I scan barcodes and take M-Pesa?',
    answer: 'Yes. Checkout accepts barcode scanner input as well as name or SKU search. Payment methods include cash, card, split payments and M-Pesa STK push, and you choose which ones your counter accepts during setup.',
  },
  {
    question: 'Does it support multiple branches and tills?',
    answer: 'Yes. Branches keep their own stock and can be assigned staff and registered devices such as POS terminals, tablets and printers. Admins can switch branches, and each role can be limited to the permissions it needs.',
  },
  {
    question: 'How do I get started?',
    answer: 'Choose Create your workspace to register your business and complete the guided setup. If your business already has an account, sign in and continue from where you left off.',
  },
];

function SectionHeading({ title, text }) {
  return (
    <div className="max-w-2xl">
      <h2 className="text-[25px] font-bold leading-[1.15] tracking-[-0.03em] text-ink sm:text-[32px]">{title}</h2>
      {text && <p className="mt-3.5 max-w-xl text-[14px] leading-7 text-muted">{text}</p>}
    </div>
  );
}

function ProductPreview() {
  const items = [
    { name: 'Rice · 5 kg', detail: '1 × KES 1,250', initial: 'R' },
    { name: 'Milk · 500 ml', detail: '2 × KES 225', initial: 'M' },
    { name: 'Bread · White', detail: '1 × KES 180', initial: 'B' },
  ];

  return (
    <figure className="w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-on-primary">
            <Store className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[13.5px] font-bold leading-5 text-ink">Checkout</p>
            <p className="text-[12.5px] text-muted">New sale · Till 01</p>
          </div>
        </div>
        <span className="text-[12.5px] font-medium text-muted">Westlands Store</span>
      </div>

      <div className="grid sm:grid-cols-[minmax(0,1fr)_210px]">
        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-low px-3.5 py-2.5">
            <ScanLine className="h-4 w-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">Scan barcode or search products</span>
            <span className="hidden rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[11.5px] text-muted sm:inline">F2</span>
          </div>

          <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-line pb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">
            <span>Product</span>
            <span>Quantity · Price</span>
          </div>

          <div className="divide-y divide-line">
            {items.map((item) => (
              <div key={item.name} className="flex items-center justify-between gap-3 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-[12.5px] font-bold text-ink">
                    {item.initial}
                  </span>
                  <span className="truncate text-[13px] font-semibold text-ink">{item.name}</span>
                </div>
                <span className="shrink-0 font-mono text-[12.5px] text-muted">{item.detail}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-2 text-[13px] text-muted">
            <Users className="h-3.5 w-3.5" />
            Walk-in customer
          </div>
        </div>

        <div className="flex flex-col border-t border-line bg-surface-low p-4 sm:border-l sm:border-t-0 sm:p-5">
          <p className="text-[13px] font-bold text-ink">Order summary</p>

          <div className="mt-4 space-y-2 text-[12.5px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted">Subtotal</span>
              <span className="font-mono font-semibold text-ink">KES 1,880</span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted">Tax</span>
              <span className="font-mono font-semibold text-ink">KES 0</span>
            </div>
          </div>

          <div className="my-4 border-t border-line" />

          <div className="flex flex-col gap-0.5">
            <span className="text-[12.5px] text-muted">Total due</span>
            <span className="font-mono text-[21px] font-bold tracking-[-0.02em] text-ink">KES 1,880</span>
          </div>

          <p className="mt-5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Payment method</p>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[12.5px] font-semibold">
            <span className="rounded-lg border border-primary bg-tint py-1.5 text-primary">M-Pesa</span>
            <span className="rounded-lg border border-line bg-surface py-1.5 text-muted">Cash</span>
            <span className="rounded-lg border border-line bg-surface py-1.5 text-muted">Card</span>
          </div>

          <div className="mt-5 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-[12.5px] font-semibold text-on-primary">
            Record payment <ArrowRight className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>

      <figcaption className="border-t border-line px-4 py-2.5 text-[12.5px] text-muted sm:px-5">
        Illustrative checkout screen
      </figcaption>
    </figure>
  );
}

export default function LandingExperience() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [billingCycle, setBillingCycle] = useState('monthly');

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-on-primary"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
        <div className="section-shell flex h-[68px] items-center justify-between gap-6">
          <BrandLockup />

          <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
            {NAV_LINKS.map(({ label, href }) => (
              <a
                key={href}
                href={href}
                className="text-[13px] font-medium text-muted transition-colors hover:text-ink focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <Link
              to="/login"
              className="rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-[13px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Get started <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line text-ink transition-colors hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 md:hidden"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <nav id="mobile-navigation" aria-label="Mobile navigation" className="border-t border-line bg-surface px-4 py-3 md:hidden">
            <div className="section-shell grid gap-1">
              {NAV_LINKS.map(({ label, href }) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-[13.5px] font-medium text-ink hover:bg-surface-low"
                >
                  {label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-3 border-t border-line pt-3">
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="rounded-xl border border-line py-2.5 text-center text-[13px] font-semibold text-ink"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMenuOpen(false)}
                  className="rounded-xl bg-primary py-2.5 text-center text-[13px] font-semibold text-on-primary"
                >
                  Get started
                </Link>
              </div>
            </div>
          </nav>
        )}
      </header>

      <main id="main-content">
        <section id="platform" className="scroll-mt-20 border-b border-line bg-surface">
          <div className="section-shell grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:gap-16 lg:py-24">
            <div>
              <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-primary">
                Point of sale for Kenyan businesses
              </p>
              <h1 className="mt-4 max-w-[560px] text-[36px] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink sm:text-[46px] lg:text-[50px]">
                A faster counter. A <span className="text-primary">clearer business.</span>
              </h1>
              <p className="mt-6 max-w-[540px] text-[15px] leading-8 text-muted">
                Duka is a point-of-sale and business management system for shops, supermarkets,
                restaurants, pharmacies, salons and wholesalers. Ring up sales, track stock,
                accept M-Pesa, and manage staff and branches from one place.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  to="/register"
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-[13.5px] font-semibold text-on-primary transition-colors hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Create your workspace <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#platform-details"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-surface px-5 text-[13.5px] font-semibold text-ink transition-colors hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  Explore the platform
                </a>
              </div>

              <p className="mt-5 text-[13px] text-muted">
                Already have a workspace?{' '}
                <Link to="/login" className="font-semibold text-primary underline-offset-2 hover:underline">
                  Sign in
                </Link>
              </p>

              <dl className="mt-10 grid gap-6 border-t border-line pt-7 sm:grid-cols-3">
                <div>
                  <dt className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">Checkout</dt>
                  <dd className="mt-2 text-[13px] leading-6 text-ink">Barcode scan, variants, bulk units, serials and prescriptions.</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">Payments</dt>
                  <dd className="mt-2 text-[13px] leading-6 text-ink">Cash, M-Pesa STK push, card and split payments.</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">Operations</dt>
                  <dd className="mt-2 text-[13px] leading-6 text-ink">Stock, purchases, branches, devices, staff permissions and reports.</dd>
                </div>
              </dl>
            </div>

            <ProductPreview />
          </div>
        </section>

        <section aria-label="Included workflow" className="border-b border-line bg-surface-low">
          <div className="section-shell flex flex-col gap-4 py-5 lg:flex-row lg:items-center lg:justify-between">
            <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-ink">Included in every workspace</p>
            <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
              {[
                ['Checkout', ScanLine],
                ['Inventory', Package],
                ['Payments', CreditCard],
                ['Reports', BarChart3],
                ['Customers', Users],
                ['Branches', Building2],
              ].map(([label, Icon]) => (
                <span key={label} className="inline-flex items-center gap-2 text-[12.5px] text-muted">
                  <Icon className="h-4 w-4 text-primary" />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section id="platform-details" className="scroll-mt-20 bg-canvas py-16 sm:py-24">
          <div className="section-shell">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <SectionHeading
                title="Everything the counter and back office need."
                text="The tools your team uses most, connected to the same products, stock and sales records."
              />
              <Link
                to="/register"
                className="inline-flex w-fit items-center gap-2 text-[13px] font-semibold text-primary underline-offset-4 hover:underline"
              >
                Create your workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <article
                  key={title}
                  className="group flex flex-col rounded-2xl border border-line bg-surface p-6 transition-colors duration-200 hover:border-primary/45"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-tint text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 text-[15px] font-bold tracking-[-0.015em] text-ink">{title}</h3>
                  <p className="mt-2.5 text-[13px] leading-7 text-muted">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="businesses" className="scroll-mt-20 border-y border-line bg-surface py-16 sm:py-24">
          <div className="section-shell">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <SectionHeading
                title="Built for the way your business sells."
                text="Choose your business type during setup. Duka enables the core point of sale plus the workflow that fits your trade."
              />
              <p className="max-w-xs text-[13px] leading-6 text-muted">
                Extra modules can be switched on or off later from Settings.
              </p>
            </div>

            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {INDUSTRIES.map((profile) => {
                const Icon = INDUSTRY_ICONS[profile.icon] || ShoppingBag;
                const moduleLabel = profile.industryModules
                  .map((key) => MODULE_LABELS[key])
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <article
                    key={profile.key}
                    className="flex flex-col rounded-2xl border border-line bg-surface p-4 transition-colors duration-200 hover:border-primary/45"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-tint text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="mt-3.5 text-[13.5px] font-bold tracking-[-0.01em] text-ink">{profile.label}</h3>
                    <p className="mt-1.5 flex-1 text-[13px] leading-5 text-muted">{profile.description}</p>
                    <p className="mt-3.5 border-t border-line pt-2.5 text-[12.5px] font-semibold leading-5 text-primary">
                      {moduleLabel || 'Core point of sale'}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="workflow" className="scroll-mt-20 bg-canvas py-16 sm:py-24">
          <div className="section-shell grid gap-10 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:gap-16">
            <div>
              <SectionHeading
                title="From setup to your next sale."
                text="Start with the products you sell, then let Duka keep the everyday details connected."
              />
              <div className="mt-8 flex items-start gap-3.5 rounded-2xl border border-line bg-surface p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-tint text-primary">
                  <ShieldCheck className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-ink">Built for teams</p>
                  <p className="mt-1 text-[12.5px] leading-6 text-muted">
                    Every staff account gets its own role and permissions, so people only see the tools they need.
                  </p>
                </div>
              </div>
            </div>

            <ol className="grid gap-3">
              {WORKFLOW_STEPS.map(({ icon: Icon, label, title, text }) => (
                <li key={title} className="flex gap-4 rounded-2xl border border-line bg-surface p-5 sm:gap-5 sm:p-6">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-primary">{label}</p>
                    <h3 className="mt-1 text-[15px] font-bold tracking-[-0.015em] text-ink">{title}</h3>
                    <p className="mt-1.5 text-[13px] leading-7 text-muted">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-20 border-t border-line bg-surface py-16 sm:py-24">
          <div className="section-shell">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <SectionHeading
                title="Simple pricing for every counter."
                text={`Choose the plan that fits your business and start with a ${TRIAL_DAYS}-day free trial. Pick your plan now and you can change it later.`}
              />
              <div
                role="group"
                aria-label="Billing cycle"
                className="inline-flex w-fit items-center gap-1 rounded-xl border border-line bg-surface-low p-1"
              >
                {[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'yearly', label: 'Yearly · save 2 months' },
                ].map((option) => {
                  const active = billingCycle === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setBillingCycle(option.value)}
                      className={`rounded-lg px-3.5 py-2 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                        active
                          ? 'bg-primary text-on-primary'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-10 grid items-stretch gap-4 lg:grid-cols-3">
              {Object.values(PLAN_DEFINITIONS).map((plan) => {
                const price = getPlanPrice(plan.key, billingCycle);
                const featured = plan.key === 'professional';
                return (
                  <article
                    key={plan.key}
                    className={`flex flex-col rounded-2xl border bg-surface p-6 ${
                      featured ? 'border-primary/45 shadow-card' : 'border-line'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-[15px] font-bold tracking-[-0.015em] text-ink">{plan.name}</h3>
                      {featured && (
                        <span className="rounded-full bg-tint px-2.5 py-0.5 text-[11.5px] font-bold text-primary">
                          Most popular
                        </span>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-baseline gap-1.5">
                      <span className="font-mono text-[26px] font-bold tracking-[-0.03em] text-ink tabular-nums">
                        KES {price.toLocaleString('en-KE')}
                      </span>
                      <span className="text-[13px] text-muted">
                        {billingCycle === 'yearly' ? '/year' : '/month'}
                      </span>
                    </div>
                    <p className="mt-1 min-h-[20px] text-[12px] text-muted">
                      {billingCycle === 'yearly'
                        ? `Save KES ${(plan.monthly * 2).toLocaleString('en-KE')} compared with monthly billing.`
                        : `Billed monthly after your ${TRIAL_DAYS}-day free trial.`}
                    </p>

                    <dl className="mt-5 grid grid-cols-3 gap-2 border-y border-line py-3.5 text-center">
                      {[
                        ['Users', plan.limits.users],
                        ['Branches', plan.limits.branches],
                        ['Products', plan.limits.products],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</dt>
                          <dd className="mt-1 text-[13px] font-bold text-ink tabular-nums">{formatPlanLimit(value)}</dd>
                        </div>
                      ))}
                    </dl>

                    <ul className="mt-5 flex-1 space-y-2.5">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2 text-[13px] leading-5 text-ink">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>

                    <Link
                      to={`/register?plan=${plan.key}&billing=${billingCycle}`}
                      className={`mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                        featured
                          ? 'bg-primary text-on-primary hover:bg-primary-dark'
                          : 'border border-line bg-surface text-ink hover:border-primary/40 hover:bg-tint hover:text-primary'
                      }`}
                    >
                      Choose {plan.name} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </article>
                );
              })}
            </div>

            <p className="mt-6 text-[12.5px] leading-6 text-muted">
              All prices are in Kenyan Shillings. Your {TRIAL_DAYS}-day free trial starts after setup, and you can pay before it ends to keep your chosen plan active.
            </p>
          </div>
        </section>

        <section id="faq" className="scroll-mt-20 border-t border-line bg-surface py-16 sm:py-24">
          <div className="section-shell grid gap-10 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:gap-16">
            <SectionHeading
              title="Questions, answered."
              text="A few quick answers to help you decide if Duka fits your business."
            />

            <div className="divide-y divide-line border-y border-line">
              {FAQ_ITEMS.map((item, index) => {
                const open = openFaq === index;
                const panelId = `faq-panel-${index}`;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={panelId}
                      className="flex w-full items-center justify-between gap-5 py-5 text-left text-[14px] font-semibold text-ink transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:text-[15px]"
                      onClick={() => setOpenFaq(open ? -1 : index)}
                    >
                      {item.question}
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${
                          open ? 'rotate-180 text-primary' : ''
                        }`}
                      />
                    </button>
                    {open && (
                      <p id={panelId} className="max-w-2xl pb-5 pr-8 text-[13px] leading-7 text-muted">
                        {item.answer}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-primary-dark">
          <div className="section-shell flex flex-col gap-8 py-16 sm:py-20 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-[25px] font-bold leading-[1.15] tracking-[-0.025em] text-white sm:text-[32px]">
                Bring your counter and back office together.
              </h2>
              <p className="mt-3.5 max-w-xl text-[14px] leading-7 text-white/70">
                Create a workspace for your business, or sign in if you already have one.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:shrink-0">
              <Link
                to="/register"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 text-[13.5px] font-bold text-primary-dark transition-colors hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary-dark"
              >
                Get started <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/30 px-5 text-[13.5px] font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface py-8">
        <div className="section-shell flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
            <BrandLockup />
            <p className="text-[12.5px] text-muted">Point of sale for growing businesses.</p>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {NAV_LINKS.map(({ label, href }) => (
              <a key={href} href={href} className="text-[12.5px] text-muted transition-colors hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <p className="text-[12.5px] text-muted">© 2026 Duka</p>
        </div>
      </footer>
    </div>
  );
}
