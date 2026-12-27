import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Check, ChevronDown, CreditCard,
  Menu, Package, ScanLine, ShieldCheck, ShoppingBag, Store, Users, X,
} from 'lucide-react';

const NAV_LINKS = [
  { label: 'Platform', href: '#platform' },
  { label: 'For your business', href: '#businesses' },
  { label: 'How it works', href: '#workflow' },
  { label: 'FAQ', href: '#faq' },
];

const FEATURES = [
  { icon: ScanLine, number: '01', title: 'Checkout that keeps moving', text: 'Find an item by name or barcode, build the basket, and record payment in a simple counter flow.' },
  { icon: Package, number: '02', title: 'Stock you can keep an eye on', text: 'Keep product details and stock levels together, and spot items that need a restock.' },
  { icon: BarChart3, number: '03', title: 'A clearer view of the day', text: 'Review sales, transactions, and business activity from one place.' },
];

const BUSINESS_TYPES = [
  { icon: ShoppingBag, title: 'Retail shops', text: 'Keep products, sales, and stock organized as your store grows.' },
  { icon: Store, title: 'Supermarkets', text: 'Move through busy checkouts with quick product lookup and scanning.' },
  { icon: CreditCard, title: 'Restaurants', text: 'Bring orders, payments, and daily sales into one workflow.' },
  { icon: Package, title: 'Pharmacies', text: 'Make product and inventory activity easier to follow.' },
];

const FAQ_ITEMS = [
  { question: 'What is RetailEdge POS?', answer: 'RetailEdge brings checkout, inventory, payments, and sales tracking into one point-of-sale system.' },
  { question: 'Which businesses can use it?', answer: 'It is designed for retailers, supermarkets, restaurants, pharmacies, and other growing businesses.' },
  { question: 'Can I scan product barcodes?', answer: 'Yes. You can use a barcode scanner to find products during checkout and product setup.' },
  { question: 'Which payment methods are supported?', answer: 'RetailEdge supports cash, M-Pesa, card, and split payment workflows, depending on your setup.' },
  { question: 'How do I get started?', answer: 'Choose Get started to create your workspace, or sign in if your business already has an account.' },
];

function BrandMark({ inverse = false }) {
  return (
    <Link to="/" className={`inline-flex items-center gap-3 font-extrabold tracking-tight ${inverse ? 'text-white' : 'text-slate-950'}`}>
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white shadow-[0_7px_18px_rgba(22,163,74,.2)]"><Store className="h-5 w-5" /></span>
      <span>RetailEdge<span className={`ml-1 font-semibold ${inverse ? 'text-white/60' : 'text-slate-400'}`}>POS</span></span>
    </Link>
  );
}

function ProductPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[620px] animate-fade-in lg:ml-auto">
      <div className="absolute -inset-5 rounded-[2.5rem] bg-emerald-200/40 blur-3xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white bg-white shadow-[0_35px_90px_rgba(17,56,37,.19)] sm:rounded-[1.7rem]">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Store className="h-4 w-4" /></div><div><p className="text-xs font-bold text-slate-900 sm:text-sm">Checkout</p><p className="mt-0.5 text-[10px] text-slate-400 sm:text-xs">New sale</p></div></div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700 sm:text-xs"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Ready</span>
        </div>
        <div className="grid lg:grid-cols-[1fr_205px]">
          <div className="min-w-0 p-4 sm:p-6">
            <div className="flex items-center justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400">Sale in progress</p><p className="mt-1 text-sm font-extrabold text-slate-900">Add items to basket</p></div><span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-bold text-slate-500">Sale #1042</span></div>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3.5 py-3"><ScanLine className="h-4 w-4 shrink-0 text-emerald-700" /><span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-500">Scan barcode or search products</span><span className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[9px] font-bold text-slate-400 sm:inline">F2</span></div>
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-1 text-[9px] font-extrabold uppercase tracking-[.12em] text-slate-400"><span>Product</span><span>Quantity Â· Price</span></div>
            <div className="mt-2 divide-y divide-slate-100 border-y border-slate-100">{[['Rice Â· 5 kg', '1 Ã— KES 1,250', 'R'], ['Milk Â· 500 ml', '2 Ã— KES 225', 'M'], ['Bread Â· White', '1 Ã— KES 180', 'B']].map(([name, price, initial]) => <div key={name} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f1f6f2] text-xs font-extrabold text-emerald-800">{initial}</span><span className="truncate text-xs font-bold text-slate-800">{name}</span></div><span className="shrink-0 text-[10px] font-semibold text-slate-500">{price}</span></div>)}</div>
            <div className="mt-4 flex items-center gap-2 text-[10px] font-semibold text-slate-500"><Users className="h-3.5 w-3.5" /> Walk-in customer</div>
          </div>
          <aside className="flex flex-col border-t border-slate-100 bg-[#fbfcfb] p-4 sm:p-6 lg:border-l lg:border-t-0"><p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">Order summary</p><div className="mt-5 flex items-baseline justify-between"><span className="text-xs font-semibold text-slate-500">Subtotal</span><span className="text-xs font-bold text-slate-800">KES 1,880</span></div><div className="mt-3 flex items-baseline justify-between"><span className="text-xs font-semibold text-slate-500">Tax</span><span className="text-xs font-bold text-slate-800">KES 0</span></div><div className="my-4 border-t border-dashed border-slate-200" /><div className="flex flex-col gap-1"><span className="text-[10px] font-bold text-slate-500">Total due</span><span className="text-2xl font-extrabold tracking-tight text-slate-950">KES 1,880</span></div><p className="mt-5 text-[9px] font-extrabold uppercase tracking-[.12em] text-slate-400">Payment method</p><div className="mt-2 grid grid-cols-3 gap-1.5"><span className="rounded-lg border border-emerald-300 bg-emerald-50 py-2 text-center text-[9px] font-extrabold text-emerald-800">M-Pesa</span><span className="rounded-lg border border-slate-200 bg-white py-2 text-center text-[9px] font-bold text-slate-500">Cash</span><span className="rounded-lg border border-slate-200 bg-white py-2 text-center text-[9px] font-bold text-slate-500">Card</span></div><button type="button" className="mt-5 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-extrabold text-white shadow-sm">Record payment <ArrowRight className="h-3.5 w-3.5" /></button><p className="mt-3 text-center text-[9px] text-slate-400">Illustrative checkout preview</p></aside>
        </div>
      </div>
      <div className="absolute -bottom-5 -left-3 hidden items-center gap-3 rounded-2xl border border-white bg-white p-3.5 shadow-[0_18px_40px_rgba(17,56,37,.15)] sm:flex lg:-left-12"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><ScanLine className="h-5 w-5" /></span><div><p className="text-xs font-bold text-slate-900">Scan or search</p><p className="mt-0.5 text-[10px] text-slate-500">Your choice at the counter</p></div></div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, text, align = 'left', light = false }) {
  return (
    <div className={`${align === 'center' ? 'mx-auto text-center' : ''} max-w-2xl`}>
      <p className={`text-xs font-extrabold uppercase tracking-[.16em] ${light ? 'text-emerald-300' : 'text-emerald-700'}`}>{eyebrow}</p>
      <h2 className={`mt-3 text-3xl font-extrabold leading-[1.12] tracking-tight sm:text-4xl lg:text-[2.7rem] ${light ? 'text-white' : 'text-slate-950'}`}>{title}</h2>
      {text && <p className={`mt-4 max-w-xl text-base leading-7 sm:text-lg ${align === 'center' ? 'mx-auto' : ''} ${light ? 'text-white/65' : 'text-slate-600'}`}>{text}</p>}
    </div>
  );
}

export default function LandingExperience() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);

  return (
    <div className="min-h-screen overflow-hidden bg-[#f7faf7] font-sans text-slate-900" style={{
      '--color-primary': '#16804b', '--color-primary-rgb': '22, 128, 75',
      '--color-primary-container': '#11683d', '--color-primary-container-rgb': '17, 104, 61',
      '--color-on-primary': '#ffffff', '--color-canvas': '#f7faf7', '--color-canvas-rgb': '247, 250, 247',
      '--color-surface': '#ffffff', '--color-surface-rgb': '255, 255, 255', '--color-surface-low': '#f1f6f2',
      '--color-surface-low-rgb': '241, 246, 242', '--color-surface-container': '#eaf2ec', '--color-surface-container-rgb': '234, 242, 236',
      '--color-surface-high': '#e2ece5', '--color-surface-high-rgb': '226, 236, 229', '--color-surface-highest': '#d8e5dc',
      '--color-surface-highest-rgb': '216, 229, 220', '--color-ink': '#14231a', '--color-ink-rgb': '20, 35, 26',
      '--color-muted': '#64736a', '--color-muted-rgb': '100, 115, 106', '--color-line': '#e1e9e3',
      '--color-line-rgb': '225, 233, 227', '--color-outline': '#cbd8ce', '--color-outline-rgb': '203, 216, 206',
    }}>
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur-xl">
        <div className="section-shell flex h-[72px] items-center justify-between gap-6">
          <BrandMark />
          <nav className="hidden items-center gap-8 md:flex">{NAV_LINKS.map(({ label, href }) => <a key={href} href={href} className="text-sm font-semibold text-slate-600 transition hover:text-emerald-700">{label}</a>)}</nav>
          <div className="hidden items-center gap-5 md:flex">
            <Link to="/login" className="text-sm font-bold text-slate-700 transition hover:text-emerald-700">Sign in</Link>
            <Link to="/register" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md">Get started <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <button type="button" onClick={() => setMenuOpen(value => !value)} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 md:hidden" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}>{menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
        {menuOpen && <nav className="border-t border-slate-100 bg-white px-4 py-3 shadow-lg md:hidden"><div className="section-shell grid gap-1">{NAV_LINKS.map(({ label, href }) => <a key={href} href={href} onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700 hover:bg-emerald-50">{label}</a>)}<div className="mt-2 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3"><Link to="/login" onClick={() => setMenuOpen(false)} className="rounded-xl border border-slate-200 py-3 text-center text-sm font-bold text-slate-700">Sign in</Link><Link to="/register" onClick={() => setMenuOpen(false)} className="rounded-xl bg-emerald-700 py-3 text-center text-sm font-bold text-white">Get started</Link></div></div></nav>}
      </header>

      <main>
        <section id="platform" className="relative isolate bg-white">
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_5%_5%,rgba(209,240,219,.55),transparent_42%),linear-gradient(180deg,#fff_0%,#f8fbf8_100%)]" />
          <div className="section-shell grid items-center gap-12 py-14 sm:py-20 lg:min-h-[660px] lg:grid-cols-[.92fr_1.08fr] lg:gap-12 lg:py-24">
            <div className="animate-slide-up">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50/80 px-3.5 py-2 text-xs font-bold text-emerald-800"><span className="h-2 w-2 rounded-full bg-emerald-500" /> A clearer way to run your counter</div>
              <h1 className="max-w-2xl text-[2.65rem] font-extrabold leading-[1.06] tracking-[-.055em] text-slate-950 sm:text-6xl lg:text-[4.15rem]">A faster counter.<br />A <span className="text-emerald-700">clearer business.</span></h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">Ring up sales, track the stock behind them, and see how your business is doingâ€”all in one point-of-sale system.</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row"><Link to="/register" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 text-sm font-bold text-white shadow-[0_10px_20px_rgba(22,128,75,.18)] transition hover:-translate-y-0.5 hover:bg-emerald-800">Create your workspace <ArrowRight className="h-4 w-4" /></Link><a href="#platform-details" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-6 text-sm font-bold text-slate-700 transition hover:border-emerald-200 hover:bg-emerald-50">Explore the platform</a></div>
              <div className="mt-8 flex flex-wrap gap-x-5 gap-y-3 text-xs font-semibold text-slate-600 sm:text-sm">{['Barcode checkout', 'M-Pesa payments', 'Stock visibility'].map(label => <span key={label} className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-emerald-700" />{label}</span>)}</div>
              <div className="mt-10 flex items-center gap-4 border-t border-slate-200 pt-6"><div className="flex -space-x-2"><span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-emerald-100 text-emerald-800"><Store className="h-4 w-4" /></span><span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-amber-100 text-amber-700"><ShoppingBag className="h-4 w-4" /></span><span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-sky-100 text-sky-700"><Users className="h-4 w-4" /></span></div><p className="text-xs leading-5 text-slate-500 sm:text-sm"><span className="font-bold text-slate-800">Built for daily operations</span><br className="sm:hidden" /> from the counter to the back office</p></div>
            </div>
            <ProductPreview />
          </div>
        </section>

        <section className="border-y border-slate-200/80 bg-[#f3f8f4] py-5"><div className="section-shell flex flex-wrap items-center justify-center gap-x-8 gap-y-3 sm:justify-between"><p className="w-full text-center text-[10px] font-extrabold uppercase tracking-[.16em] text-slate-400 sm:w-auto sm:text-left">One connected workflow</p>{[['Checkout', ScanLine], ['Inventory', Package], ['Payments', CreditCard], ['Reports', BarChart3]].map(([label, Icon]) => <span key={label} className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 sm:text-sm"><Icon className="h-4 w-4 text-emerald-700" />{label}</span>)}</div></section>

        <section id="platform-details" className="bg-[#f7faf7] py-20 sm:py-28"><div className="section-shell"><div className="flex flex-col justify-between gap-6 md:flex-row md:items-end"><SectionHeading eyebrow="The essentials, together" title="A smoother day starts with a simpler system." text="The tools your team uses most, arranged around the way a business actually runs." /><Link to="/register" className="group inline-flex w-fit items-center gap-2 text-sm font-bold text-emerald-800">See how it works <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></Link></div><div className="mt-12 grid gap-5 md:grid-cols-3">{FEATURES.map(({ icon: Icon, number, title, text }) => <article key={number} className="group rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_8px_rgba(21,43,29,.03)] transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-[0_18px_40px_rgba(21,43,29,.08)] sm:p-7"><div className="flex items-center justify-between"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-700 group-hover:text-white"><Icon className="h-5 w-5" /></span><span className="text-xs font-extrabold tracking-widest text-slate-300">{number}</span></div><h3 className="mt-7 text-lg font-extrabold tracking-tight text-slate-900">{title}</h3><p className="mt-3 text-sm leading-6 text-slate-600">{text}</p></article>)}</div></div></section>

        <section id="businesses" className="relative overflow-hidden bg-[#102d20] py-20 text-white sm:py-28"><div className="absolute -right-40 -top-48 h-[500px] w-[500px] rounded-full bg-emerald-500/10 blur-3xl" /><div className="section-shell relative"><SectionHeading eyebrow="For the way you work" title="Made for busy businesses." text="Clear daily workflows for the teams serving customers, tracking stock, and taking payments." light /><div className="mt-12 grid overflow-hidden rounded-2xl border border-white/10 bg-white/[.04] sm:grid-cols-2 lg:grid-cols-4">{BUSINESS_TYPES.map(({ icon: Icon, title, text }, index) => <article key={title} className={`p-6 sm:p-7 ${index < 3 ? 'lg:border-r' : ''} border-white/10 ${index < 2 ? 'border-b sm:border-b-0' : ''} ${index === 0 || index === 2 ? 'sm:border-r' : ''} ${index < 2 ? 'sm:border-b-0' : ''} ${index < 3 ? 'lg:border-b-0' : ''}`}><Icon className="h-5 w-5 text-emerald-300" /><h3 className="mt-5 text-base font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-white/60">{text}</p></article>)}</div></div></section>

        <section id="workflow" className="bg-white py-20 sm:py-28"><div className="section-shell grid gap-12 lg:grid-cols-[.8fr_1.2fr] lg:gap-20"><div><SectionHeading eyebrow="Up and running" title="From setup to your next sale." text="Start with the products you sell, then let RetailEdge keep the everyday details connected." /><div className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-slate-500"><ShieldCheck className="h-5 w-5 text-emerald-700" /> Role-appropriate access for your team</div></div><ol className="relative border-l border-emerald-100 pl-7 sm:pl-10">{[['01', 'Set up your catalog', 'Add products, prices, and the stock details your team needs.'], ['02', 'Serve customers', 'Search or scan products, build the sale, and record payment.'], ['03', 'Review and plan', 'Check sales activity and inventory from your business dashboard.']].map(([number, title, text], index) => <li key={number} className={`relative pb-9 ${index === 2 ? 'pb-0' : ''}`}><span className="absolute -left-[2.15rem] top-0 flex h-8 w-8 items-center justify-center rounded-full border-4 border-white bg-emerald-100 text-[10px] font-extrabold text-emerald-800 sm:-left-[2.65rem]">{number}</span><h3 className="text-base font-extrabold text-slate-900 sm:text-lg">{title}</h3><p className="mt-2 max-w-lg text-sm leading-6 text-slate-600">{text}</p></li>)}</ol></div></section>

        <section id="faq" className="bg-[#f7faf7] py-20 sm:py-28"><div className="section-shell grid gap-10 lg:grid-cols-[.72fr_1.28fr] lg:gap-20"><SectionHeading eyebrow="Good to know" title="Questions, answered." text="A few quick answers to help you decide if RetailEdge fits your business." /><div className="divide-y divide-slate-200 border-y border-slate-200">{FAQ_ITEMS.map((item, index) => <div key={item.question}><button type="button" aria-expanded={openFaq === index} className="flex w-full items-center justify-between gap-5 py-5 text-left text-sm font-bold text-slate-900 sm:text-base" onClick={() => setOpenFaq(openFaq === index ? -1 : index)}>{item.question}<ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${openFaq === index ? 'rotate-180 text-emerald-700' : ''}`} /></button>{openFaq === index && <p className="max-w-2xl pb-5 text-sm leading-6 text-slate-600">{item.answer}</p>}</div>)}</div></div></section>

        <section className="px-4 py-12 sm:px-6 sm:py-16"><div className="section-shell overflow-hidden rounded-3xl bg-emerald-800 px-6 py-10 text-white shadow-[0_24px_60px_rgba(13,77,44,.2)] sm:px-10 sm:py-12 lg:px-14"><div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between"><div className="max-w-2xl"><p className="text-xs font-extrabold uppercase tracking-[.16em] text-emerald-200">Ready when you are</p><h2 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">Bring your counter and back office together.</h2><p className="mt-3 max-w-xl text-sm leading-6 text-white/70 sm:text-base">Set up your workspace and make everyday operations easier to follow.</p></div><div className="flex flex-col gap-3 sm:flex-row"><Link to="/register" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-extrabold text-emerald-900 transition hover:bg-emerald-50">Get started <ArrowRight className="h-4 w-4" /></Link><Link to="/login" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/30 px-6 text-sm font-bold text-white transition hover:bg-white/10">Sign in</Link></div></div></div></section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-7"><div className="section-shell flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"><BrandMark /><p className="text-xs text-slate-500 sm:text-sm">Point of sale for growing businesses.</p><p className="text-xs text-slate-400">Â© 2026 RetailEdge</p></div></footer>
    </div>
  );
}

