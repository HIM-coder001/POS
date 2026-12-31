import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmt } from '../../pages/Checkout';
import { cloudinaryCard } from '../../lib/image';
import { isModuleEnabled } from '../../config/industries';
import { formatBulkQuantity } from '../../config/bulkUnits';

/**
 * MobilePOSScreen
 *
 * Touch-first checkout layout rendered on viewports < 1024px inside the
 * existing `/checkout` route. Pure-props presentation component — all cart
 * state lives in CartContext and is passed down from Checkout.jsx.
 *
 * Sections (in render order): Top_Bar, Search_Bar, Category_Filter_Bar,
 * Fast_Pick_Label, Product_Grid, Cart_Summary_Bar, plus a static
 * aria-live region for screen-reader scan feedback.
 */
export default function MobilePOSScreen({
  items,
  addItem,
  clearCart,
  itemCount,
  grandTotal,
  products,
  loading,
  search,
  setSearch,
  searchRef,
  categories = ['All'],
  category,
  setCategory,
  handleSearchKeyDown,
  executeBarcodeScan: _executeBarcodeScan, // eslint-disable-line no-unused-vars
  onOpenScanner,
  lastScanned,
  setPaymentModal,
  settings,
  user,
  onProductSelect,
}) {
  const navigate = useNavigate();
  const bulkUnitsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'bulk_units');

  // Tracks navigator.onLine so the Top_Bar and Cart_Summary_Bar can reflect
  // connectivity status. Initialised synchronously to avoid a flash of the
  // wrong state on first paint.
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Drives the text content of the pre-rendered aria-live region. Updated
  // whenever `lastScanned` changes so screen readers announce scan results.
  const [ariaMessage, setAriaMessage] = useState('');

  useEffect(() => {
    if (!lastScanned) return;
    let message;
    switch (lastScanned.status) {
      case 'added':
        message = `✓ ${lastScanned.name} added`;
        break;
      case 'out_of_stock':
        message = `${lastScanned.name} — out of stock`;
        break;
      case 'not_found':
        message = `Not found: ${lastScanned.name}`;
        break;
      default:
        message = 'Scan failed — check connection';
        break;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAriaMessage(message);
  }, [lastScanned]);

  return (
    <div className="flex w-full min-w-0 flex-1 flex-col min-h-screen bg-canvas">
      <header className="fixed top-0 left-0 right-0 z-50 bg-surface/95 backdrop-blur border-b border-line">
        <div className="flex items-center justify-between gap-3 px-4 h-14">
          <div className="flex items-center gap-2.5 min-w-0">
            {settings?.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={settings?.name || 'Store logo'}
                className="w-9 h-9 rounded-xl object-cover flex-shrink-0"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-on-primary font-bold text-[13px] flex-shrink-0"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                {settings?.name?.[0]?.toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[13px] font-extrabold text-on-surface tracking-tight leading-tight truncate">
                {settings?.name}
              </p>
              <p className="text-[13px] font-medium text-on-surface-variant/70 truncate">
                {user?.branch || 'Main Branch'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            {isOnline ? (
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                <span className="text-[13px] font-semibold text-on-surface-variant">Online</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                <span className="text-[13px] font-semibold text-on-surface-variant">Offline</span>
              </div>
            )}

            <button
              type="button"
              aria-label="Go to profile"
              onClick={() => navigate('/profile')}
              className="w-9 h-9 rounded-full flex items-center justify-center text-on-primary font-bold text-[13px] flex-shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {user?.name?.[0]?.toUpperCase()}
            </button>
          </div>
        </div>
      </header>

      {/* SEARCH_BAR_SECTION */}
      <div className="mt-14 px-4 pt-3 pb-2">
        <div className="relative">
          {onOpenScanner ? (
            <button
              type="button"
              aria-label="Open barcode scanner"
              onClick={onOpenScanner}
              className="absolute left-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
            >
              <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                barcode_scanner
              </span>
            </button>
          ) : (
            <span
              className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40"
              style={{ fontSize: '18px' }}
            >
              barcode_scanner
            </span>
          )}
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            aria-label="Search products or scan barcode"
            placeholder="Scan barcode or search products…"
            className="input pl-10 pr-10 w-full text-[13px]"
          />
          {search !== '' && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch('');
                searchRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[13px]">close</span>
            </button>
          )}
        </div>
      </div>

      <div
        aria-label="Category filter"
        className="overflow-x-auto no-scrollbar flex gap-2 px-4 py-2"
      >
        {categories.map((c) => {
          const isActive = category === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => {
                if (!isActive) setCategory(c);
              }}
              className={`px-4 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition-all flex-shrink-0 ${
                isActive ? '' : 'bg-surface-container-high text-on-surface-variant'
              }`}
              style={isActive ? { backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)' } : undefined}
            >
              {c}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between px-4 pt-1 pb-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-extrabold text-on-surface tracking-tight">Fast Pick Register</h2>
          <span
            className="min-w-[20px] h-5 px-1.5 rounded-full flex items-center justify-center text-[13px] font-bold text-on-primary flex-shrink-0"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {itemCount <= 999 ? String(itemCount) : '999+'}
          </span>
        </div>
        <p className="text-on-surface-variant text-[13px]">Tap card to increment</p>
      </div>

      <div
        className="flex-1 overflow-y-auto"
        style={{ paddingBottom: 'calc(5.5rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="grid grid-cols-2 gap-3 px-4 pb-4">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-xl h-52 bg-surface-container-high" />
            ))
          ) : products.length === 0 ? (
            <div className="col-span-2 flex flex-col items-center justify-center gap-2 py-12 text-on-surface-variant">
              <span className="material-symbols-outlined" style={{ fontSize: '40px' }}>
                search_off
              </span>
              <p className="text-[13px] font-medium">No products found</p>
            </div>
          ) : (
            products.map((p) => {
              const cartEntry = items.find((i) => i._id === p._id);
              const bulkQty = items
                .filter((i) => i.bulkUnitName && i.productId === p._id)
                .reduce((sum, i) => sum + i.quantity, 0);
              const isBulkProduct = bulkUnitsEnabled && Array.isArray(p.bulkUnits) && p.bulkUnits.length > 0;
              const isOutOfStock = p.stock === 0;
              const isLowStock = p.stock > 0 && p.stock <= p.reorderLevel;
              return (
                <div
                  key={p._id}
                  onClick={() => {
                    if (onProductSelect) {
                      onProductSelect(p);
                    } else if (p.stock > 0 || settings?.preventOverselling === false) {
                      addItem(p);
                    }
                  }}
                  className="rounded-xl overflow-hidden bg-surface-container-low border border-line cursor-pointer"
                >
                  <div className="h-32 relative overflow-hidden bg-surface-container">
                    {p.image ? (
                      <img className="w-full h-full object-cover" src={cloudinaryCard(p.image, 400)} alt={p.name} loading="lazy" decoding="async" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="material-symbols-outlined text-on-surface-variant/40" style={{ fontSize: '32px' }}>
                          inventory_2
                        </span>
                      </div>
                    )}

                    {(p.unit || p.weight) && (
                      <span className="absolute left-1.5 bottom-1.5 px-1.5 py-0.5 rounded-md text-[13px] font-semibold bg-surface-dim/80 text-white">
                        {p.unit || p.weight}
                      </span>
                    )}

                    {(cartEntry || bulkQty > 0) && (
                      <span
                        className="absolute right-1.5 top-1.5 min-w-[20px] h-5 px-1.5 rounded-full flex items-center justify-center text-[13px] font-bold text-on-primary"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        {bulkQty > 0 ? (bulkQty > 999 ? '999+' : formatBulkQuantity(bulkQty)) : cartEntry.quantity}
                      </span>
                    )}

                    {isLowStock && (
                      <span className="absolute left-1.5 top-1.5 px-1.5 py-0.5 rounded-md text-[13px] font-bold text-white bg-error">
                        Low Stock
                      </span>
                    )}

                    {isOutOfStock && (
                      <div className="absolute inset-0 flex items-center justify-center bg-surface-dim/80">
                        <span className="text-[13px] font-bold text-white">Out of Stock</span>
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-[13px] font-semibold text-on-surface truncate">{p.name}</p>
                      {p.requiresPrescription && (
                        <span className="flex-shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-blue-700">Rx</span>
                      )}
                      {p.ageRestricted && (
                        <span className="flex-shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-800">18+</span>
                      )}
                      {isBulkProduct && (
                        <span className="flex-shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-primary">Bulk</span>
                      )}
                    </div>
                    <p className="text-on-surface-variant text-[13px]">{p.stock} in stock</p>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <p className="text-[13px] font-bold tabular-nums text-on-surface">{fmt(p.price)}</p>
                      <button
                        type="button"
                        aria-label={`Add ${p.name} to cart`}
                        disabled={isOutOfStock}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onProductSelect) onProductSelect(p);
                          else addItem(p);
                        }}
                        className={`w-7 h-7 rounded-full flex items-center justify-center bg-success text-white flex-shrink-0 ${
                          isOutOfStock ? 'opacity-50 pointer-events-none' : ''
                        }`}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                          add
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div
        className="fixed left-0 right-0 z-40 bg-surface/95 backdrop-blur border-t border-line"
        style={{ bottom: 'calc(60px + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {isOnline ? (
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                <span className="text-[13px] font-semibold text-on-surface-variant">Live</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                <span className="text-[13px] font-semibold text-on-surface-variant">Offline Cache</span>
              </div>
            )}

            <div className="flex items-center gap-1.5 min-w-0">
              <span className="material-symbols-outlined text-on-surface-variant" style={{ fontSize: '18px' }}>
                shopping_bag
              </span>
              <span className="text-[13px] font-bold tabular-nums text-on-surface">{itemCount}</span>
              <span className="text-[13px] font-extrabold tabular-nums text-on-surface truncate">{fmt(grandTotal)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              aria-disabled={items.length === 0 ? 'true' : 'false'}
              tabIndex={items.length === 0 ? '-1' : '0'}
              onClick={() => {
                if (items.length !== 0) clearCart();
              }}
              className={`px-3 py-2 rounded-xl text-[13px] font-semibold bg-surface-container-high text-on-surface-variant ${
                items.length === 0 ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              Reset
            </button>
            <button
              type="button"
              aria-disabled={items.length === 0 ? 'true' : 'false'}
              tabIndex={items.length === 0 ? '-1' : '0'}
              onClick={() => {
                if (items.length !== 0) setPaymentModal(true);
              }}
              className={`px-4 py-2 rounded-xl text-[13px] font-bold text-on-primary ${
                items.length === 0 ? 'opacity-50 pointer-events-none' : ''
              }`}
              style={items.length === 0 ? undefined : { backgroundColor: 'var(--color-primary)' }}
            >
              Review &amp; Charge →
            </button>
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {ariaMessage}
      </div>
    </div>
  );
}
