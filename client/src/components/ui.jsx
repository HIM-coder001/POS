/**
 * Shared micro-components used across all pages.
 */
import { useEffect, useId, useRef } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import Sidebar from './Sidebar';
import TopNav  from './TopNav';

const TREND_FLAT = 'bg-surface-low text-muted';
const TREND_UP = 'bg-tint text-primary';
const TREND_DOWN = 'bg-red-50 text-red-700';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR))
    .filter(el => el.getAttribute('aria-hidden') !== 'true' && !el.hidden);
}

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
      className={`group flex w-full flex-col rounded-2xl border border-line bg-surface p-5 text-left transition-all duration-150 ${
        interactive
          ? 'shadow-sm hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30'
          : 'shadow-sm'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-[0.07em] text-muted">
            {tone === 'warning' && <span className="h-2 w-2 flex-shrink-0 rounded-full bg-accent" />}
            <span className="truncate">{label}</span>
          </p>

          {loading ? (
            <div className="mt-3 animate-pulse space-y-2.5">
              <div className="h-9 w-36 max-w-full rounded-lg bg-surface-container" />
              <div className="h-3.5 w-24 rounded bg-surface-container" />
            </div>
          ) : (
            <p className="mt-2.5 truncate text-[27px] font-extrabold leading-none tracking-tight text-ink tabular-nums sm:text-[30px]">
              {value}
            </p>
          )}
        </div>

        {icon && (
          <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl transition-colors duration-150 ${iconTone}`}>
            <span className="material-symbols-outlined" style={{ fontSize: 23 }}>{icon}</span>
          </div>
        )}
      </div>

      {!loading && (
        <div className="mt-3.5 min-h-[24px]">
          {children ?? (
            showTrend ? (
              trend == null ? (
                <p className="text-[12.5px] text-muted">No prior data</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[13px] font-bold tabular-nums ${
                    trend > 0 ? TREND_UP : trend < 0 ? TREND_DOWN : TREND_FLAT
                  }`}>
                    {trend > 0 && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                    {trend < 0 && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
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
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-bold leading-6 ring-1 ring-inset ${config.pill} ${className}`}>
      {dot && <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${config.dot}`} />}
      {children}
    </span>
  );
}

// ── Skeleton card ─────────────────────────────────────────────────────────────
export function SkeletonCard({ className = '', children }) {
  return (
    <div aria-hidden="true" className={`animate-pulse rounded-xl border border-line bg-surface-container/70 ${className}`}>
      {children}
    </div>
  );
}

// ── Page layout shell ─────────────────────────────────────────────────────────
export function PageLayout({
  title,
  subtitle,
  children,
  lowStockCount,
  stockAlerts,
  alertsLoading,
  onQuickRestock,
}) {
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav
          title={title}
          subtitle={subtitle}
          lowStockCount={lowStockCount}
          stockAlerts={stockAlerts}
          alertsLoading={alertsLoading}
          onQuickRestock={onQuickRestock}
        />
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 xl:px-8 py-6 sm:py-7 space-y-6 pb-28 lg:pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────────────────────────────
export function Modal({ open, onClose, title, width = 'max-w-lg', children }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    const previouslyFocused = typeof document !== 'undefined' ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = getFocusable(panel);
      if (focusables.length > 0) focusables[0].focus();
      else panel.focus();
    }, 0);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = getFocusable(panel);
      if (!focusables.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={e => e.target === e.currentTarget && onClose?.()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title != null && title !== '' ? titleId : undefined}
        aria-label={title == null || title === '' ? 'Dialog' : undefined}
        tabIndex={-1}
        className={`w-full ${width} rounded-xl border border-line animate-scale-in max-h-[90vh] overflow-y-auto focus:outline-none`}
        style={{ background: 'var(--color-surface)' }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <h3 id={titleId} className="text-[17px] font-bold tracking-tight text-ink">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="btn-icon">
            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '20px' }}>close</span>
          </button>
        </div>
        <div className="p-6">{children}</div>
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

// ── Error banner ──────────────────────────────────────────────────────────────
export function ErrorBanner({
  message,
  title,
  onDismiss,
  onRetry,
  retryLabel = 'Retry',
  action,
  className = '',
}) {
  if (!message) return null;
  const text = typeof message === 'string' || typeof message === 'number'
    ? String(message)
    : (typeof message?.message === 'string' ? message.message : String(message));

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-700 ${className}`}
    >
      <span className="material-symbols-outlined mt-0.5 flex-shrink-0" aria-hidden="true" style={{ fontSize: 20 }}>
        error
      </span>
      <div className="min-w-0 flex-1">
        {title != null && title !== '' && (
          <p className="text-[12.5px] font-bold leading-snug">{typeof title === 'string' ? title : String(title)}</p>
        )}
        <p className={`text-[13px] leading-relaxed ${title ? 'mt-0.5' : 'font-medium'}`}>{text}</p>
        {(onRetry || action) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg border border-current px-3 py-1 text-[12.5px] font-bold transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              >
                {retryLabel}
              </button>
            )}
            {action}
          </div>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: 18 }}>close</span>
        </button>
      )}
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
export function Pagination({ page = 1, pages, total, showing, onPrev, onNext, hasMore }) {
  const cursorMode = hasMore !== undefined;
  const currentPage = Number.isFinite(Number(page)) ? Number(page) : 1;
  const totalFinite = total !== null && total !== undefined && Number.isFinite(Number(total));

  let label;
  if (cursorMode) {
    if (showing != null && totalFinite) label = `Showing ${showing} of ${total}`;
    else if (showing != null) label = `Showing ${showing}`;
    else label = `Page ${currentPage}`;
    if (showing == null && totalFinite) label += ` · ${total} total`;
  } else {
    label = showing != null
      ? (totalFinite || total != null ? `Showing ${showing} of ${total}` : `Showing ${showing}`)
      : (pages != null ? `Page ${currentPage} of ${pages}` : `Page ${currentPage}`);
  }

  const prevDisabled = currentPage <= 1;
  const nextDisabled = cursorMode ? !hasMore : (pages != null && currentPage >= Number(pages));

  return (
    <div
      className="flex items-center justify-between px-5 py-3.5 text-[13px] text-muted border-t border-line tabular-nums"
      style={{ background: 'var(--color-surface-low)' }}
    >
      <span className="tabular-nums">{label}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={prevDisabled}
          onClick={onPrev}
          className="px-3.5 py-1.5 rounded-xl border border-line bg-surface text-ink tabular-nums text-[13px] font-semibold hover:bg-surface-low disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          ‹ Prev
        </button>
        <span className="px-3 py-1.5 rounded-xl text-[13px] font-bold text-on-primary min-w-[34px] text-center tabular-nums"
          style={{ background: 'var(--color-primary)' }}>
          {currentPage}
        </span>
        <button
          type="button"
          disabled={nextDisabled}
          onClick={onNext}
          className="px-3.5 py-1.5 rounded-xl border border-line bg-surface text-ink tabular-nums text-[13px] font-semibold hover:bg-surface-low disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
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
export function Avatar({ name = 'U', size = 8 }) {
  const sizeClass = `w-${size} h-${size}`;
  return (
    <div
      className={`${sizeClass} rounded-xl flex items-center justify-center text-on-primary font-bold flex-shrink-0 select-none bg-primary`}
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
        className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-muted/50"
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
