/**
 * Shared micro-components used across all pages.
 */
import { TrendingDown, TrendingUp } from 'lucide-react';
import Sidebar from './Sidebar';
import TopNav  from './TopNav';

const TREND_FLAT = 'bg-surface-low text-muted';
const TREND_UP = 'bg-tint text-primary';
const TREND_DOWN = 'bg-red-50 text-red-700';

function formatTrend(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

// ── KPI card ──────────────────────────────────────────────────────────────────
export function KpiCard({
  label,
  value,
  icon,
  trend,
  trendLabel = 'vs yesterday',
  hint,
  loading = false,
  onClick,
  tone = 'default',
  children,
  className = '',
}) {
  const interactive = typeof onClick === 'function';
  const Wrapper = interactive ? 'button' : 'div';
  const iconTone = tone === 'warning'
    ? 'bg-amber-50 text-amber-700'
    : tone === 'success'
      ? 'bg-tint text-primary'
      : 'bg-tint text-primary';
  const showTrend = trend !== undefined;

  return (
    <Wrapper
      {...(interactive ? { type: 'button', onClick } : {})}
      className={`group flex w-full flex-col rounded-xl border border-line bg-surface p-4 sm:p-5 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-150 ${
        interactive
          ? 'hover:border-primary/30 hover:shadow-[0_4px_12px_rgba(16,24,40,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30'
          : ''
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.08em] text-muted">
            {tone === 'warning' && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent" />}
            <span className="truncate">{label}</span>
          </p>

          {loading ? (
            <div className="mt-2.5 animate-pulse space-y-2">
              <div className="h-7 w-32 max-w-full rounded-md bg-surface-container" />
              <div className="h-3 w-20 rounded bg-surface-container" />
            </div>
          ) : (
            <p className="mt-2 truncate text-[26px] font-extrabold leading-none tracking-tight text-ink tabular-nums sm:text-[30px]">
              {value}
            </p>
          )}
        </div>

        {icon && (
          <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${iconTone}`}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{icon}</span>
          </div>
        )}
      </div>

      {!loading && (
        <div className="mt-3 min-h-[22px]">
          {children ?? (
            showTrend ? (
              trend == null ? (
                <p className="text-[12.5px] text-muted">No prior data</p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] font-bold tabular-nums ${
                    trend > 0 ? TREND_UP : trend < 0 ? TREND_DOWN : TREND_FLAT
                  }`}>
                    {trend > 0 && <TrendingUp className="h-3 w-3" aria-hidden="true" />}
                    {trend < 0 && <TrendingDown className="h-3 w-3" aria-hidden="true" />}
                    {formatTrend(trend)}
                  </span>
                  <span className="text-[12.5px] text-muted">{trendLabel}</span>
                </div>
              )
            ) : hint ? (
              <p className="text-[12.5px] text-muted">{hint}</p>
            ) : null
          )}
        </div>
      )}
    </Wrapper>
  );
}

// ── Status badge ──────────────────────────────────────────────────────────────
const STATUS_TONES = {
  success: { pill: 'bg-tint text-primary ring-primary/15', dot: 'bg-primary' },
  warning: { pill: 'bg-amber-50 text-amber-800 ring-amber-500/20', dot: 'bg-accent' },
  danger: { pill: 'bg-red-50 text-red-700 ring-red-500/15', dot: 'bg-red-500' },
  info: { pill: 'bg-blue-50 text-blue-700 ring-blue-500/15', dot: 'bg-blue-500' },
  neutral: { pill: 'bg-surface-low text-muted ring-line', dot: 'bg-slate-400' },
};

export function StatusBadge({ tone = 'neutral', children, dot = true, className = '' }) {
  const config = STATUS_TONES[tone] ?? STATUS_TONES.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-bold leading-5 ring-1 ring-inset ${config.pill} ${className}`}>
      {dot && <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${config.dot}`} />}
      {children}
    </span>
  );
}

// ── Skeleton card ─────────────────────────────────────────────────────────────
export function SkeletonCard({ className = '', children }) {
  return (
    <div aria-hidden="true" className={`animate-pulse rounded-xl bg-surface-container/70 ${className}`}>
      {children}
    </div>
  );
}

// ── Page layout shell ─────────────────────────────────────────────────────────
export function PageLayout({ title, subtitle, children }) {
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title={title} subtitle={subtitle} />
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 xl:px-10 py-5 sm:py-6 space-y-5 pb-24 lg:pb-6">
          {children}
        </main>
      </div>
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────────────────────────────
export function Modal({ open, onClose, title, width = 'max-w-lg', children }) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`w-full ${width} rounded-2xl animate-scale-in max-h-[90vh] overflow-y-auto`}
        style={{
          background: 'var(--color-surface)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.18)',
        }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line/70">
          <h3 className="text-[16px] font-bold text-on-surface">{title}</h3>
          <button onClick={onClose} className="btn-icon">
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>close</span>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────
export function EmptyState({ icon = 'search_off', title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-tint">
        <span className="material-symbols-outlined text-primary/70" style={{ fontSize: '24px' }}>{icon}</span>
      </div>
      {title   && <p className="text-[15px] font-bold text-ink">{title}</p>}
      {message && <p className="max-w-xs text-[13.5px] leading-relaxed text-muted">{message}</p>}
      {action}
    </div>
  );
}

// ── Skeleton rows ─────────────────────────────────────────────────────────────
export function SkeletonRows({ count = 5, cols = 5 }) {
  return Array(count).fill(0).map((_, i) => (
    <tr key={i}>
      {Array(cols).fill(0).map((_, j) => (
        <td key={j} className="px-4 py-3.5">
          <div className={`h-3.5 rounded-md bg-surface-container animate-pulse ${
            j === 0 ? 'w-28' : j === cols - 1 ? 'w-12' : 'w-20'
          }`} />
        </td>
      ))}
    </tr>
  ));
}

// ── Pagination ────────────────────────────────────────────────────────────────
export function Pagination({ page, pages, total, showing, onPrev, onNext }) {
  return (
    <div
      className="flex items-center justify-between px-4 py-3 text-[13px] text-on-surface-variant border-t border-line/60"
      style={{ background: 'var(--color-surface-low)' }}
    >
      <span>
        {showing != null ? `Showing ${showing} of ${total}` : `Page ${page} of ${pages}`}
      </span>
      <div className="flex gap-1.5">
        <button
          disabled={page <= 1}
          onClick={onPrev}
          className="px-3 py-1.5 rounded-lg border border-line bg-surface text-[13px] font-semibold hover:bg-surface-container-low disabled:opacity-40 transition-colors"
        >
          ‹ Prev
        </button>
        <span className="px-3 py-1.5 rounded-lg text-[13px] font-bold text-on-primary min-w-[32px] text-center"
          style={{ background: 'var(--color-primary)' }}>
          {page}
        </span>
        <button
          disabled={page >= pages}
          onClick={onNext}
          className="px-3 py-1.5 rounded-lg border border-line bg-surface text-[13px] font-semibold hover:bg-surface-container-low disabled:opacity-40 transition-colors"
        >
          Next ›
        </button>
      </div>
    </div>
  );
}

// ── Stock badge ───────────────────────────────────────────────────────────────
export function StockBadge({ stock, reorderLevel }) {
  if (stock === 0)           return <span className="badge badge-red">Out of Stock</span>;
  if (stock <= reorderLevel) return <span className="badge badge-amber">Low Stock</span>;
  return <span className="badge badge-green">In Stock</span>;
}

// ── Loyalty tier badge ────────────────────────────────────────────────────────
const TIER_STYLES = {
  Platinum: 'bg-purple-50 text-purple-700 ring-1 ring-purple-200/60',
  Gold:     'bg-amber-50  text-amber-700  ring-1 ring-amber-200/60',
  Silver:   'bg-gray-100  text-gray-600   ring-1 ring-gray-200/60',
  Bronze:   'bg-orange-50 text-orange-700 ring-1 ring-orange-200/60',
};
export function TierBadge({ tier }) {
  return (
    <span className={`badge ${TIER_STYLES[tier] ?? TIER_STYLES.Bronze}`}>{tier}</span>
  );
}

// ── Avatar ────────────────────────────────────────────────────────────────────
export function Avatar({ name = 'U', size = 8, gradient = true }) {
  const sizeClass = `w-${size} h-${size}`;
  return (
    <div
      className={`${sizeClass} rounded-xl flex items-center justify-center text-on-primary font-bold flex-shrink-0 shadow-sm select-none
        ${gradient ? 'bg-gradient-to-br from-primary to-brand-dark' : 'bg-primary'}`}
      style={{ fontSize: `${size * 1.6}px` }}
    >
      {name[0]?.toUpperCase() ?? '?'}
    </div>
  );
}

// ── Search input ──────────────────────────────────────────────────────────────
export function SearchInput({ value, onChange, placeholder = 'Search…', className = '', inputClassName = '', ...rest }) {
  return (
    <div className={`relative flex-1 ${className}`}>
      <span
        className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40"
        style={{ fontSize: '18px' }}
      >
        search
      </span>
      <input
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`input pl-10 ${inputClassName}`}
        {...rest}
      />
    </div>
  );
}
