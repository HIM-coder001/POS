/**
 * Shared micro-components used across all pages.
 */
import Sidebar from './Sidebar';
import TopNav  from './TopNav';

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
          <h3 className="text-[15px] font-bold text-on-surface">{title}</h3>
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
    <div className="flex flex-col items-center justify-center py-16 text-center gap-3 px-4">
      <div className="w-14 h-14 rounded-2xl bg-surface-container-low flex items-center justify-center">
        <span className="material-symbols-outlined text-on-surface-variant/30" style={{ fontSize: '28px' }}>{icon}</span>
      </div>
      {title   && <p className="text-[14px] font-bold text-on-surface">{title}</p>}
      {message && <p className="text-[13px] text-on-surface-variant/65 max-w-xs leading-relaxed">{message}</p>}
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
          <div className={`h-3.5 bg-black/[0.06] rounded-lg animate-pulse ${
            j === 0 ? 'w-32' : j === cols - 1 ? 'w-16' : 'w-24'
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
      className="flex items-center justify-between px-4 py-3 text-[12px] text-on-surface-variant border-t border-line/60"
      style={{ background: 'var(--color-surface-low)' }}
    >
      <span>
        {showing != null ? `Showing ${showing} of ${total}` : `Page ${page} of ${pages}`}
      </span>
      <div className="flex gap-1.5">
        <button
          disabled={page <= 1}
          onClick={onPrev}
          className="px-3 py-1.5 rounded-lg border border-line bg-surface text-[12px] font-semibold hover:bg-surface-container-low disabled:opacity-40 transition-colors"
        >
          ‹ Prev
        </button>
        <span className="px-3 py-1.5 rounded-lg text-[12px] font-bold text-white min-w-[32px] text-center"
          style={{ background: 'var(--color-primary)' }}>
          {page}
        </span>
        <button
          disabled={page >= pages}
          onClick={onNext}
          className="px-3 py-1.5 rounded-lg border border-line bg-surface text-[12px] font-semibold hover:bg-surface-container-low disabled:opacity-40 transition-colors"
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
      className={`${sizeClass} rounded-xl flex items-center justify-center text-white font-bold flex-shrink-0 shadow-sm select-none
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
