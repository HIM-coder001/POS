import { Link } from 'react-router-dom';

export default function BrandLockup({ inverse = false, className = '', to = '/' }) {
  return (
    <Link to={to} className={`inline-flex items-center gap-2.5 ${className}`}>
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg p-1.5 ${
          inverse ? 'bg-white' : 'border border-line bg-surface'
        }`}
      >
        <img src="/logo-mark.svg" alt="" className="h-full w-full object-contain" />
      </span>
      <span className={`text-[15px] font-bold tracking-[-0.02em] ${inverse ? 'text-white' : 'text-ink'}`}>
        Duka <span className={`font-semibold ${inverse ? 'text-white/60' : 'text-muted'}`}>POS</span>
      </span>
    </Link>
  );
}
