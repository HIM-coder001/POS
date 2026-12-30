import BrandLockup from './BrandLockup';

export default function AuthLayout({ label, title, description, items = [], children, cardClassName = 'max-w-[440px]' }) {
  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)]">
      <aside className="hidden flex-col justify-between bg-primary-dark p-8 text-white lg:flex xl:p-12">
        <BrandLockup inverse />

        <div className="max-w-[330px] py-10">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-white/55">{label}</p>
          <p className="mt-3 text-[27px] font-bold leading-[1.15] tracking-[-0.03em]">{title}</p>
          <p className="mt-3.5 text-[13.5px] leading-7 text-white/70">{description}</p>

          {items.length > 0 && (
            <ul className="mt-8 grid gap-4 border-t border-white/15 pt-6">
              {items.map(({ icon: Icon, title: itemTitle, text }) => (
                <li key={itemTitle} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-white">{itemTitle}</p>
                    {text && <p className="mt-0.5 text-[12.5px] leading-6 text-white/65">{text}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="text-[13px] text-white/50">© 2026 Duka</p>
      </aside>

      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className={`w-full ${cardClassName}`}>
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <BrandLockup />
            <span className="text-[13px] text-muted">© 2026 Duka</span>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
