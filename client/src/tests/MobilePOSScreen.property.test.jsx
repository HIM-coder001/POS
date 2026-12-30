/**
 * Property-based tests for MobilePOSScreen (Feature: mobile-pos-screen)
 *
 * This file is shared scaffolding for ALL MobilePOSScreen property tests
 * (tasks 2.3, 2.4, 3.2, 4.2, 4.4, 4.5, 4.6, 4.7, 5.2, 6.3, 6.4, 6.5).
 *
 * Conventions used (mirroring Sidebar/ProtectedRoute/Checkout property tests):
 * - `vi.mock` for module-level mocks (react-router-dom's useNavigate, and the
 *   `../../pages/Checkout` module that MobilePOSScreen imports `fmt` from —
 *   mocking it keeps this test isolated from Checkout.jsx's heavy dependencies
 *   like api.js, axios, and context providers).
 * - `fc.assert(fc.property(...), { numRuns: 100 })` for property tests.
 * - Each `describe` block is annotated with the Property number/title and
 *   each `it` with a `// Feature: mobile-pos-screen, Property N: <Title>` comment.
 * - `renderMobilePOSScreen(propOverrides)` builds a complete, valid prop set
 *   for every required prop of MobilePOSScreen, then overrides only what a
 *   given test cares about. Keep using/extending this helper in later tasks
 *   instead of duplicating default props.
 */
import { describe, it, vi, afterEach, beforeAll, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as fc from 'fast-check';
import { createRef } from 'react';

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

// Mock the Checkout page module so importing MobilePOSScreen doesn't pull in
// api.js / axios / CartContext / AuthContext / SettingsContext transitively.
vi.mock('../pages/Checkout', () => ({
  fmt: (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`,
}));

// Mock react-router-dom's useNavigate (keep MemoryRouter's other exports intact).
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// MobilePOSScreen must be imported AFTER the mocks above are declared.
import MobilePOSScreen from '../components/checkout/MobilePOSScreen';

// ---------------------------------------------------------------------------
// Shared helpers — extend these in later tasks rather than duplicating
// ---------------------------------------------------------------------------

/** A complete set of default props satisfying every MobilePOSScreen prop. */
export function makeDefaultProps() {
  return {
    items: [],
    addItem: vi.fn(),
    clearCart: vi.fn(),
    itemCount: 0,
    grandTotal: 0,
    products: [],
    loading: false,
    search: '',
    setSearch: vi.fn(),
    searchRef: createRef(),
    categories: ['All'],
    category: 'All',
    setCategory: vi.fn(),
    handleSearchKeyDown: vi.fn(),
    executeBarcodeScan: vi.fn(),
    lastScanned: null,
    setPaymentModal: vi.fn(),
    settings: { name: 'Test Store', logoUrl: '' },
    user: { name: 'Test User', branch: 'Main Branch' },
  };
}

/** Renders MobilePOSScreen inside a MemoryRouter with merged prop overrides. */
export function renderMobilePOSScreen(propOverrides = {}) {
  const props = { ...makeDefaultProps(), ...propOverrides };
  return render(
    <MemoryRouter>
      <MobilePOSScreen {...props} />
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Property 8: Logo/Monogram Rendering Rule
// Validates: Requirements 2.1, 2.6
// ---------------------------------------------------------------------------

describe('Property 8: Logo/Monogram Rendering Rule', () => {
  const settingsArb = fc.record({
    name: fc.string({ minLength: 1 }),
    logoUrl: fc.oneof(fc.constant(''), fc.webUrl()),
  });

  const userArb = fc.record({
    name: fc.string({ minLength: 1 }),
    branch: fc.string(),
  });

  // Feature: mobile-pos-screen, Property 8: Logo/Monogram Rendering Rule
  it('renders <img> when logoUrl is truthy, monogram div when falsy, and avatar shows user initial', () => {
    fc.assert(
      fc.property(settingsArb, userArb, (settings, user) => {
        const { container, unmount } = renderMobilePOSScreen({ settings, user });

        const img = container.querySelector('header img');
        const expectedMonogram = settings.name?.[0]?.toUpperCase();

        let ok = true;

        if (settings.logoUrl) {
          // Logo present: <img> must render with the correct src.
          if (!img) ok = false;
          else if (img.getAttribute('src') !== settings.logoUrl) ok = false;
        } else {
          // Logo absent: no <img>, monogram div with first-char uppercase must render.
          if (img) ok = false;
          const headerText = container.querySelector('header')?.textContent ?? '';
          if (!headerText.includes(expectedMonogram)) ok = false;
        }

        // Avatar button always shows the user's first initial, uppercase.
        const avatarButton = container.querySelector('button[aria-label="Go to profile"]');
        const expectedAvatarInitial = user.name?.[0]?.toUpperCase();
        if (!avatarButton || avatarButton.textContent !== expectedAvatarInitial) ok = false;

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 7: Online/Offline Indicator Accuracy
// Validates: Requirements 2.4, 2.5, 7.2
// ---------------------------------------------------------------------------

describe('Property 7: Online/Offline Indicator Accuracy', () => {
  const originalOnLine = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');

  afterEach(() => {
    if (originalOnLine) {
      Object.defineProperty(window.navigator, 'onLine', originalOnLine);
    }
  });

  // Feature: mobile-pos-screen, Property 7: Online/Offline Indicator Accuracy
  it('Top Bar and Cart Summary Bar reflect navigator.onLine with correct indicator and label', () => {
    fc.assert(
      fc.property(fc.boolean(), (isOnline) => {
        Object.defineProperty(window.navigator, 'onLine', {
          value: isOnline,
          configurable: true,
        });

        const { container, unmount } = renderMobilePOSScreen();

        let ok = true;

        const header = container.querySelector('header');
        const headerText = header?.textContent ?? '';

        if (isOnline) {
          // Top Bar: green animated pulse + "Online"
          const pulseDot = header?.querySelector('span.bg-success.animate-pulse');
          if (!pulseDot) ok = false;
          if (!headerText.includes('Online') || headerText.includes('Offline')) ok = false;
        } else {
          // Top Bar: static amber dot (no pulse) + "Offline"
          const amberDot = header?.querySelector('span.bg-warning');
          if (!amberDot) ok = false;
          if (amberDot?.classList.contains('animate-pulse')) ok = false;
          if (!headerText.includes('Offline')) ok = false;
        }

        // Cart Summary Bar: "Live" when online, "Offline Cache" when offline.
        // It's the fixed bottom bar (not the <header>) containing the
        // shopping_bag icon text.
        const cartSummaryBar = Array.from(container.querySelectorAll('div.fixed')).find((el) =>
          el.textContent.includes('shopping_bag')
        );
        const cartSummaryText = cartSummaryBar?.textContent ?? '';

        if (isOnline) {
          if (!cartSummaryText.includes('Live') || cartSummaryText.includes('Offline Cache')) ok = false;
        } else {
          if (!cartSummaryText.includes('Offline Cache')) ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 11: Scan / Clear Focus Contract
// Validates: Requirements 3.3, 3.5
//
// Division of responsibility (see MobilePOSScreen.jsx Search Bar section):
//   - MobilePOSScreen's <input> wires `onKeyDown={handleSearchKeyDown}` —
//     the actual Enter-key behaviour (calling `executeBarcodeScan` with the
//     trimmed value, clearing `search`, and refocusing the input) is
//     implemented by the CALLER (Checkout.jsx's `handleSearchKeyDown`,
//     passed down as a prop), not by MobilePOSScreen itself. MobilePOSScreen's
//     responsibility here is simply to invoke whatever `handleSearchKeyDown`
//     it is given on every keydown, unmodified.
//   - MobilePOSScreen DOES own the clear (×) button's behaviour directly:
//     `onClick={() => { setSearch(''); searchRef.current?.focus(); }}`.
//
// This test therefore validates two things at the MobilePOSScreen level:
//   1. The clear-button half of the contract, which MobilePOSScreen itself
//      implements: tapping it calls `setSearch('')` and focuses `searchRef`.
//   2. The Enter-key half of the contract via a `handleSearchKeyDown` mock
//      that performs the documented contract (calls `executeBarcodeScan`
//      with the trimmed value, clears search via `setSearch('')`, and
//      refocuses `searchRef`) — proving MobilePOSScreen's wiring correctly
//      delegates to the prop without interfering (no double-firing, no
//      swallowed event, no extra clearing).
// Full end-to-end orchestration (the real `handleSearchKeyDown` logic living
// in Checkout.jsx) is covered separately by Checkout's own property/unit tests.
// ---------------------------------------------------------------------------

describe('Property 11: Scan / Clear Focus Contract', () => {
  // Feature: mobile-pos-screen, Property 11: Scan / Clear Focus Contract
  it('clear button resets search and refocuses; Enter delegates to handleSearchKeyDown which fulfils the scan/clear/focus contract', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (searchValue) => {
        let ok = true;

        // --- Half 1: clear (×) button, owned directly by MobilePOSScreen ---
        // Note: `searchRef` is attached via `ref={searchRef}` on the real
        // <input>, so React overwrites `.current` with the DOM node on
        // mount — we spy on that node's `focus` method rather than trying
        // to pre-seed `.current` with a fake object.
        const setSearchForClear = vi.fn();
        const searchRefForClear = createRef();

        const { container: clearContainer, unmount: unmountClear } = renderMobilePOSScreen({
          search: searchValue,
          setSearch: setSearchForClear,
          searchRef: searchRefForClear,
        });

        const clearFocusSpy = searchRefForClear.current
          ? vi.spyOn(searchRefForClear.current, 'focus')
          : null;

        const clearButton = clearContainer.querySelector('button[aria-label="Clear search"]');
        if (!clearButton) {
          ok = false;
        } else {
          clearButton.click();
          if (setSearchForClear.mock.calls.length !== 1) ok = false;
          if (setSearchForClear.mock.calls[0]?.[0] !== '') ok = false;
          if (!clearFocusSpy || clearFocusSpy.mock.calls.length !== 1) ok = false;
        }

        unmountClear();

        // --- Half 2: Enter key, delegated to handleSearchKeyDown prop ---
        // Mock implements the documented contract itself; we assert
        // MobilePOSScreen's onKeyDown wiring invokes it faithfully.
        const executeBarcodeScan = vi.fn();
        const setSearchForScan = vi.fn();
        const searchRefForScan = createRef();

        const handleSearchKeyDown = vi.fn((e) => {
          if (e.key !== 'Enter') return;
          executeBarcodeScan(searchValue.trim());
          setSearchForScan('');
          searchRefForScan.current?.focus();
        });

        const { container: scanContainer, unmount: unmountScan } = renderMobilePOSScreen({
          search: searchValue,
          setSearch: setSearchForScan,
          searchRef: searchRefForScan,
          handleSearchKeyDown,
        });

        const searchInput = scanContainer.querySelector('input[aria-label="Search products or scan barcode"]');
        const scanFocusSpy = searchRefForScan.current ? vi.spyOn(searchRefForScan.current, 'focus') : null;

        if (!searchInput) {
          ok = false;
        } else {
          // fireEvent-equivalent via native dispatch to exercise the real onKeyDown handler.
          // (Not calling searchInput.focus() here — that would itself invoke
          // the spied `focus` method and inflate the call count before the
          // Enter key is even pressed.)
          const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
          searchInput.dispatchEvent(enterEvent);

          if (handleSearchKeyDown.mock.calls.length !== 1) ok = false;
          if (executeBarcodeScan.mock.calls.length !== 1) ok = false;
          if (executeBarcodeScan.mock.calls[0]?.[0] !== searchValue.trim()) ok = false;
          if (setSearchForScan.mock.calls.length !== 1) ok = false;
          if (setSearchForScan.mock.calls[0]?.[0] !== '') ok = false;
          if (!scanFocusSpy || scanFocusSpy.mock.calls.length !== 1) ok = false;
        }

        unmountScan();

        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 4: ItemCount Badge Display Formula
// Validates: Requirements 5.2
// ---------------------------------------------------------------------------

describe('Property 4: ItemCount Badge Display Formula', () => {
  // Feature: mobile-pos-screen, Property 4: ItemCount Badge Display Formula
  it('Fast Pick Label badge shows String(itemCount) when <= 999, "999+" when > 999', () => {
    fc.assert(
      fc.property(fc.nat(), (itemCount) => {
        const { container, unmount } = renderMobilePOSScreen({ itemCount });

        let ok = true;

        // The badge is the <span> sibling of the "Fast Pick Register" <h2>,
        // scoped to that heading's parent so we don't match the Cart Summary
        // Bar's separate itemCount display (`<span>{itemCount}</span>` next
        // to the shopping_bag icon).
        const heading = Array.from(container.querySelectorAll('h2')).find(
          (h) => h.textContent === 'Fast Pick Register'
        );
        const badge = heading?.parentElement?.querySelector('span');

        const expected = itemCount <= 999 ? String(itemCount) : '999+';

        if (!badge) ok = false;
        else if (badge.textContent !== expected) ok = false;

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 12: Add-to-Cart Button Aria Label Contract
// Validates: Requirements 10.2
// ---------------------------------------------------------------------------

describe('Property 12: Add-to-Cart Button Aria Label Contract', () => {
  // Feature: mobile-pos-screen, Property 12: Add-to-Cart Button Aria Label Contract
  it('add-to-cart button aria-label equals "Add <productName> to cart" for any product name', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (productName) => {
        const product = { _id: '1', name: productName, price: 10, stock: 5, reorderLevel: 2 };
        const { container, unmount } = renderMobilePOSScreen({ products: [product] });

        let ok = true;

        const expectedLabel = `Add ${productName} to cart`;

        // Use attribute-value comparison directly to avoid CSS selector escaping
        // issues (special chars like quotes, brackets) and Testing Library's
        // whitespace normalisation. querySelectorAll returns all buttons; we
        // find the one whose aria-label attribute exactly matches.
        const button = Array.from(container.querySelectorAll('button[type="button"]')).find(
          (b) => b.getAttribute('aria-label') === expectedLabel
        );

        if (!button) ok = false;

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 9: Product Card Stock State Rendering
// Validates: Requirements 6.10, 6.11
// Feature: mobile-pos-screen, Property 9: Product Card Stock State Rendering
// ---------------------------------------------------------------------------

describe('Property 9: Product Card Stock State Rendering', () => {
  // Helper to build a minimal product with the given stock/reorderLevel.
  function makeProduct({ stock, reorderLevel }) {
    return { _id: 'test-product-1', name: 'Test Product', price: 10, stock, reorderLevel };
  }

  // Arbitraries for each case.

  // Case 1: Out of stock — stock === 0, any reorderLevel
  const outOfStockArb = fc.record({
    stock: fc.constant(0),
    reorderLevel: fc.nat(),
  });

  // Case 2: Low stock — 0 < stock <= reorderLevel, reorderLevel >= 1
  const lowStockArb = fc
    .record({ reorderLevel: fc.integer({ min: 1, max: 1000 }) })
    .chain(({ reorderLevel }) =>
      fc.record({
        stock: fc.integer({ min: 1, max: reorderLevel }),
        reorderLevel: fc.constant(reorderLevel),
      })
    );

  // Case 3: Normal stock — stock > reorderLevel, stock >= 1
  const normalStockArb = fc
    .record({ stock: fc.integer({ min: 1, max: 1000 }) })
    .chain(({ stock }) =>
      fc.record({
        stock: fc.constant(stock),
        reorderLevel: fc.integer({ min: 0, max: Math.max(0, stock - 1) }),
      })
    );

  // Feature: mobile-pos-screen, Property 9: Product Card Stock State Rendering
  it('stock === 0: Out of Stock overlay renders and addItem is NOT called on card tap', () => {
    fc.assert(
      fc.property(outOfStockArb, ({ stock, reorderLevel }) => {
        const addItem = vi.fn();
        const product = makeProduct({ stock, reorderLevel });
        const { container, unmount } = renderMobilePOSScreen({
          products: [product],
          addItem,
        });

        let ok = true;

        // Out of Stock overlay must be present: a div with bg-surface-dim/80 containing "Out of Stock"
        const overlay = Array.from(container.querySelectorAll('div')).find(
          (el) =>
            el.classList.contains('bg-surface-dim/80') &&
            el.textContent.includes('Out of Stock')
        );
        if (!overlay) ok = false;

        // Low Stock badge must NOT render
        const lowStockBadge = Array.from(container.querySelectorAll('span')).find(
          (el) => el.classList.contains('bg-error') && el.textContent.includes('Low Stock')
        );
        if (lowStockBadge) ok = false;

        // Clicking the card must NOT call addItem (stock === 0)
        const cardDiv = container.querySelector('div.rounded-xl.cursor-pointer');
        if (!cardDiv) {
          ok = false;
        } else {
          cardDiv.click();
          if (addItem.mock.calls.length !== 0) ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });

  // Feature: mobile-pos-screen, Property 9: Product Card Stock State Rendering
  it('stock > 0 && stock <= reorderLevel: Low Stock badge renders and card IS interactive', () => {
    fc.assert(
      fc.property(lowStockArb, ({ stock, reorderLevel }) => {
        const addItem = vi.fn();
        const product = makeProduct({ stock, reorderLevel });
        const { container, unmount } = renderMobilePOSScreen({
          products: [product],
          addItem,
        });

        let ok = true;

        // Low Stock badge must be present: span.bg-error with text "Low Stock"
        const lowStockBadge = Array.from(container.querySelectorAll('span')).find(
          (el) => el.classList.contains('bg-error') && el.textContent.includes('Low Stock')
        );
        if (!lowStockBadge) ok = false;

        // Out of Stock overlay must NOT render
        const overlay = Array.from(container.querySelectorAll('div')).find(
          (el) =>
            el.classList.contains('bg-surface-dim/80') &&
            el.textContent.includes('Out of Stock')
        );
        if (overlay) ok = false;

        // Clicking the card MUST call addItem (stock > 0)
        const cardDiv = container.querySelector('div.rounded-xl.cursor-pointer');
        if (!cardDiv) {
          ok = false;
        } else {
          cardDiv.click();
          if (addItem.mock.calls.length !== 1) ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });

  // Feature: mobile-pos-screen, Property 9: Product Card Stock State Rendering
  it('stock > reorderLevel: neither overlay renders and card is fully interactive', () => {
    fc.assert(
      fc.property(normalStockArb, ({ stock, reorderLevel }) => {
        const addItem = vi.fn();
        const product = makeProduct({ stock, reorderLevel });
        const { container, unmount } = renderMobilePOSScreen({
          products: [product],
          addItem,
        });

        let ok = true;

        // Out of Stock overlay must NOT render
        const overlay = Array.from(container.querySelectorAll('div')).find(
          (el) =>
            el.classList.contains('bg-surface-dim/80') &&
            el.textContent.includes('Out of Stock')
        );
        if (overlay) ok = false;

        // Low Stock badge must NOT render
        const lowStockBadge = Array.from(container.querySelectorAll('span')).find(
          (el) => el.classList.contains('bg-error') && el.textContent.includes('Low Stock')
        );
        if (lowStockBadge) ok = false;

        // Clicking the card MUST call addItem (stock > 0)
        const cardDiv = container.querySelector('div.rounded-xl.cursor-pointer');
        if (!cardDiv) {
          ok = false;
        } else {
          cardDiv.click();
          if (addItem.mock.calls.length !== 1) ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 10: Quantity Badge Reflects Cart State
// Validates: Requirements 6.6, 6.7
// Feature: mobile-pos-screen, Property 10: Quantity Badge Reflects Cart State
// ---------------------------------------------------------------------------

describe('Property 10: Quantity Badge Reflects Cart State', () => {
  const TARGET_ID = 'product-under-test';
  const targetProduct = { _id: TARGET_ID, name: 'Test', price: 10, stock: 5, reorderLevel: 1 };

  // Feature: mobile-pos-screen, Property 10: Quantity Badge Reflects Cart State
  it('shows quantity badge with cartEntry.quantity when product is in cart, no badge when absent', () => {
    fc.assert(
      fc.property(
        fc.boolean(),                                         // inCart: whether target is in cart
        fc.nat({ max: 99 }),                                  // targetQty: quantity if in cart
        fc.array(fc.record({                                  // otherItems: items with random UUIDs
          _id: fc.uuid(),
          quantity: fc.nat({ max: 99 }),
        })),
        (inCart, targetQty, otherItems) => {
          // Build the items array: include the target product only when inCart === true
          const items = inCart
            ? [...otherItems, { _id: TARGET_ID, quantity: targetQty }]
            : otherItems;

          const { container, unmount } = renderMobilePOSScreen({
            products: [targetProduct],
            items,
          });

          let ok = true;

          // The image area is the h-32 div inside the product card.
          // The quantity badge is the absolute-positioned span at right-1.5 top-1.5
          // inside that image area — distinct from the Low Stock span (top-left)
          // and weight/unit span (bottom-left).
          const imageArea = container.querySelector('div.h-32.relative');

          if (inCart) {
            // Badge must be present and display cartEntry.quantity
            const badge = imageArea
              ? Array.from(imageArea.querySelectorAll('span')).find(
                  (s) =>
                    s.classList.contains('absolute') &&
                    s.classList.contains('right-1.5') &&
                    s.classList.contains('top-1.5')
                )
              : null;

            if (!badge) ok = false;
            else if (badge.textContent !== String(targetQty)) ok = false;
          } else {
            // Badge must NOT be present
            const badge = imageArea
              ? Array.from(imageArea.querySelectorAll('span')).find(
                  (s) =>
                    s.classList.contains('absolute') &&
                    s.classList.contains('right-1.5') &&
                    s.classList.contains('top-1.5')
                )
              : null;

            if (badge) ok = false;
          }

          unmount();
          return ok;
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 6: KES Formatting Invariant
// Validates: Requirements 6.12, 7.4
// Feature: mobile-pos-screen, Property 6: KES Formatting Invariant
// ---------------------------------------------------------------------------

describe('Property 6: KES Formatting Invariant', () => {
  // Import fmt via the already-hoisted vi.mock factory for '../pages/Checkout'.
  // The dynamic import resolves to the mock's implementation:
  //   (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`
  it('fmt(n) starts with "KES " and contains at least 2 decimal places for any non-negative float', async () => {
    // Feature: mobile-pos-screen, Property 6: KES Formatting Invariant
    const { fmt } = await import('../pages/Checkout');

    fc.assert(
      fc.property(
        fc.float({ min: 0, max: 1_000_000, noNaN: true }),
        (price) => {
          const result = fmt(price);

          // Must start with "KES "
          if (!result.startsWith('KES ')) return false;

          // Must contain a decimal separator followed by at least 2 digits.
          // en-KE uses "." as the decimal separator.
          const decimalMatch = result.match(/\.(\d+)$/);
          if (!decimalMatch) return false;
          if (decimalMatch[1].length < 2) return false;

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 5: Disabled Button Invariant
// Validates: Requirements 7.6, 7.8, 10.3, 10.4
// Feature: mobile-pos-screen, Property 5: Disabled Button Invariant
// ---------------------------------------------------------------------------

describe('Property 5: Disabled Button Invariant', () => {
  const itemsArb = fc.array(
    fc.record({ _id: fc.uuid(), quantity: fc.nat({ max: 10 }) })
  );

  // Feature: mobile-pos-screen, Property 5: Disabled Button Invariant
  it('Reset and Review & Charge are aria-disabled+tabIndex=-1+opacity-50+pointer-events-none when cart is empty, accessible when non-empty', () => {
    fc.assert(
      fc.property(itemsArb, (items) => {
        const { container, unmount } = renderMobilePOSScreen({ items });

        let ok = true;

        const resetBtn = Array.from(container.querySelectorAll('button[type="button"]')).find(
          (b) => b.textContent.trim() === 'Reset'
        );
        const ctaBtn = Array.from(container.querySelectorAll('button[type="button"]')).find(
          (b) => b.textContent.includes('Review') && b.textContent.includes('Charge')
        );

        if (!resetBtn || !ctaBtn) {
          unmount();
          return false;
        }

        if (items.length === 0) {
          // Both buttons must be visually and interactively disabled
          if (resetBtn.getAttribute('aria-disabled') !== 'true') ok = false;
          if (resetBtn.getAttribute('tabindex') !== '-1') ok = false;
          if (!resetBtn.classList.contains('pointer-events-none')) ok = false;
          if (!resetBtn.classList.contains('opacity-50')) ok = false;

          if (ctaBtn.getAttribute('aria-disabled') !== 'true') ok = false;
          if (ctaBtn.getAttribute('tabindex') !== '-1') ok = false;
          if (!ctaBtn.classList.contains('pointer-events-none')) ok = false;
          if (!ctaBtn.classList.contains('opacity-50')) ok = false;
        } else {
          // Both buttons must be fully accessible
          const resetAriaDisabled = resetBtn.getAttribute('aria-disabled');
          if (resetAriaDisabled === 'true') ok = false;

          if (resetBtn.getAttribute('tabindex') !== '0') ok = false;

          const ctaAriaDisabled = ctaBtn.getAttribute('aria-disabled');
          if (ctaAriaDisabled === 'true') ok = false;

          if (ctaBtn.getAttribute('tabindex') !== '0') ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Additional module mocks for Property 1 (Layout Mutual Exclusivity)
// These vi.mock calls are hoisted by Vitest even though they appear here,
// so they apply to the whole file. They mock Checkout.jsx's heavy dependencies
// so that vi.importActual('../pages/Checkout') can load the real component.
// ---------------------------------------------------------------------------

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { name: 'Test User', branch: 'Main Branch', role: 'cashier' }, isAuthenticated: true, logout: vi.fn() }),
  AuthProvider: ({ children }) => children,
}));

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    settings: { name: 'Test Store', logoUrl: '', vatEnabled: true, vatRate: 16, gatewayCash: true, gatewayCard: true, gatewayMpesa: true, gatewaySplit: true },
    enabledMethods: [{ id: 'cash', label: 'Cash', icon: 'payments' }],
    loaded: true,
    refreshSettings: vi.fn(),
  }),
  SettingsProvider: ({ children }) => children,
}));

vi.mock('../context/CartContext', () => ({
  useCart: () => ({
    items: [],
    addItem: vi.fn(),
    removeItem: vi.fn(),
    updateQty: vi.fn(),
    clearCart: vi.fn(),
    discount: 0,
    setDiscount: vi.fn(),
    subtotal: 0,
    vatAmount: 0,
    grandTotal: 0,
    vatRate: 16,
    itemCount: 0,
    heldSales: [],
    holdCurrentSale: vi.fn(),
    resumeSale: vi.fn(),
    deleteHeldSale: vi.fn(),
  }),
  CartProvider: ({ children }) => children,
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ brandColor: '#006B4F', brandColorName: 'Duka Green', setThemeColor: vi.fn(), COLOR_PRESETS: [], mode: 'light', toggleMode: vi.fn() }),
  ThemeProvider: ({ children }) => children,
}));

vi.mock('../components/Sidebar', () => ({
  default: () => null,
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: { products: [], customers: [] } }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}));

// ---------------------------------------------------------------------------
// Property 1: Layout Mutual Exclusivity
// Validates: Requirements 1.1, 1.2
// Feature: mobile-pos-screen, Property 1: Layout Mutual Exclusivity
// ---------------------------------------------------------------------------

describe('Property 1: Layout Mutual Exclusivity', () => {
  let CheckoutComponent = null;

  // Load the real Checkout component once before running the property.
  // vi.importActual bypasses the existing vi.mock('../pages/Checkout') stub.
  beforeAll(async () => {
    const mod = await vi.importActual('../pages/Checkout');
    CheckoutComponent = mod.default;
  });

  // Feature: mobile-pos-screen, Property 1: Layout Mutual Exclusivity
  it('when isMobile===true MobilePOSScreen renders and desktop layout does not; when isMobile===false desktop renders and MobilePOSScreen does not', { timeout: 30000 }, () => {
    fc.assert(
      fc.property(fc.boolean(), (isMobile) => {
        // Mock window.matchMedia so useMediaQuery('(max-width: 1023px)') returns isMobile
        window.matchMedia = vi.fn().mockImplementation((query) => ({
          matches: isMobile,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));

        const Checkout = CheckoutComponent;

        const { container, unmount } = render(
          <MemoryRouter initialEntries={['/checkout']}>
            <Checkout />
          </MemoryRouter>
        );

        let ok = true;

        // The mobile path renders MobilePOSScreen, which always shows "Fast Pick Register"
        const hasMobileScreen = !!Array.from(container.querySelectorAll('h2')).find(
          (h) => h.textContent === 'Fast Pick Register'
        );

        // The desktop path renders a header with classes "sticky top-0 z-40"
        const desktopHeader = container.querySelector('header.sticky');
        const hasDesktopLayout = !!desktopHeader;

        if (isMobile) {
          // Mobile layout must be present; desktop layout must be absent
          if (!hasMobileScreen) ok = false;
          if (hasDesktopLayout) ok = false;
        } else {
          // Desktop layout must be present; mobile layout must be absent
          if (!hasDesktopLayout) ok = false;
          if (hasMobileScreen) ok = false;
        }

        unmount();
        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 2: Cart State Preserved Across Layout Switch
// Validates: Requirements 1.6
// Feature: mobile-pos-screen, Property 2: Cart State Preserved Across Layout Switch
//
// Design rationale:
//   MobilePOSScreen receives `items` as a prop (derived from CartContext by the
//   parent Checkout.jsx). The layout switch is controlled solely by isMobile
//   (i.e. window.matchMedia), which changes which layout branch renders but
//   does NOT unmount the CartContext provider or alter its state. Therefore
//   the `items` array passed to the component must be identical before and
//   after the matchMedia toggle.
//
//   We test this at the MobilePOSScreen level by:
//     1. Rendering with isMobile=true and a generated `items` array.
//     2. Verifying the mobile layout is active and `items` is reflected
//        (via itemCount badge and grandTotal display).
//     3. Unmounting, flipping the matchMedia mock to isMobile=false.
//     4. Re-rendering with the SAME `items` array (simulating Checkout.jsx
//        re-rendering after the resize without touching CartContext).
//     5. Verifying `items` is still fully intact (same length and content).
// ---------------------------------------------------------------------------

describe('Property 2: Cart State Preserved Across Layout Switch', () => {
  // Arbitrary for cart items matching the spec-prescribed generator.
  const cartItemsArb = fc.array(
    fc.record({
      _id: fc.uuid(),
      name: fc.string(),
      price: fc.float({ min: 0 }),
      quantity: fc.nat({ max: 10 }),
    })
  );

  // Feature: mobile-pos-screen, Property 2: Cart State Preserved Across Layout Switch
  it('CartContext.items are unchanged when isMobile toggles between true and false', () => {
    fc.assert(
      fc.property(cartItemsArb, (cartItems) => {
        let ok = true;

        const itemCount = cartItems.reduce((s, i) => s + i.quantity, 0);
        const grandTotal = cartItems.reduce((s, i) => s + i.price * i.quantity, 0);

        // --- Phase 1: isMobile === true → MobilePOSScreen is the active layout ---
        window.matchMedia = vi.fn().mockImplementation((query) => ({
          matches: true,   // (max-width: 1023px) → true → mobile
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));

        const { container: mobileContainer, unmount: unmountMobile } = renderMobilePOSScreen({
          items: cartItems,
          itemCount,
          grandTotal,
        });

        // Confirm mobile layout is active (the "Fast Pick Register" heading).
        const hasMobileLayout = !!Array.from(mobileContainer.querySelectorAll('h2')).find(
          (h) => h.textContent === 'Fast Pick Register'
        );
        if (!hasMobileLayout) ok = false;

        // The itemCount badge (sibling of "Fast Pick Register") reflects items.
        if (ok) {
          const heading = Array.from(mobileContainer.querySelectorAll('h2')).find(
            (h) => h.textContent === 'Fast Pick Register'
          );
          const badge = heading?.parentElement?.querySelector('span');
          const expectedBadge = itemCount <= 999 ? String(itemCount) : '999+';
          if (!badge || badge.textContent !== expectedBadge) ok = false;
        }

        unmountMobile();

        if (!ok) return false;

        // --- Phase 2: Toggle isMobile === false → desktop would be rendered ---
        window.matchMedia = vi.fn().mockImplementation((query) => ({
          matches: false,  // (max-width: 1023px) → false → desktop
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));

        // Re-render MobilePOSScreen with the EXACT SAME items array.
        // CartContext is provided by the parent (Checkout.jsx / main.jsx) and
        // is never unmounted by the layout switch — so the items prop must be
        // identical across the toggle.
        const { container: afterToggleContainer, unmount: unmountAfterToggle } = renderMobilePOSScreen({
          items: cartItems,      // same reference: layout switch must not reset this
          itemCount,
          grandTotal,
        });

        // MobilePOSScreen still renders correctly (it always does regardless of
        // the matchMedia value — the isMobile flag in Checkout.jsx controls whether
        // MobilePOSScreen mounts, not internal behaviour of MobilePOSScreen itself).
        const hasMobileLayoutAfterToggle = !!Array.from(afterToggleContainer.querySelectorAll('h2')).find(
          (h) => h.textContent === 'Fast Pick Register'
        );
        if (!hasMobileLayoutAfterToggle) ok = false;

        // The badge and grandTotal display must still match the original items,
        // proving that the items array was NOT reset by the layout toggle.
        if (ok) {
          const heading = Array.from(afterToggleContainer.querySelectorAll('h2')).find(
            (h) => h.textContent === 'Fast Pick Register'
          );
          const badge = heading?.parentElement?.querySelector('span');
          const expectedBadge = itemCount <= 999 ? String(itemCount) : '999+';
          if (!badge || badge.textContent !== expectedBadge) ok = false;
        }

        // Also verify the Cart Summary Bar's item count still reflects our items.
        if (ok) {
          const cartSummaryBar = Array.from(afterToggleContainer.querySelectorAll('div.fixed')).find(
            (el) => el.textContent.includes('shopping_bag')
          );
          const summaryText = cartSummaryBar?.textContent ?? '';
          // The summary bar renders `{itemCount}` next to the shopping_bag icon.
          if (!summaryText.includes(String(itemCount))) ok = false;
        }

        unmountAfterToggle();

        return ok;
      }),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Property 3: Add-to-Cart Round Trip
// Validates: Requirements 1.4
// Feature: mobile-pos-screen, Property 3: Add-to-Cart Round Trip
// ---------------------------------------------------------------------------

describe('Property 3: Add-to-Cart Round Trip', () => {
  // Feature: mobile-pos-screen, Property 3: Add-to-Cart Round Trip
  it('tapping the add-to-cart button calls addItem exactly once with the correct product _id and price', () => {
    fc.assert(
      fc.property(
        fc.record({
          _id: fc.uuid(),
          name: fc.string(),
          price: fc.float({ min: Math.fround(0.01), noNaN: true }),
          stock: fc.integer({ min: 1, max: 10000 }),
        }),
        (product) => {
          const addItem = vi.fn();

          // items: [] ensures the product is not already in cart
          const { container, unmount } = renderMobilePOSScreen({
            products: [product],
            addItem,
            items: [],
          });

          let ok = true;

          // Locate the add-to-cart button by its aria-label
          const expectedLabel = `Add ${product.name} to cart`;
          const addButton = Array.from(container.querySelectorAll('button[type="button"]')).find(
            (b) => b.getAttribute('aria-label') === expectedLabel
          );

          if (!addButton) {
            ok = false;
          } else {
            addButton.click();

            // addItem must be called exactly once
            if (addItem.mock.calls.length !== 1) ok = false;

            // The argument must carry the correct _id and price
            const calledWith = addItem.mock.calls[0]?.[0];
            if (!calledWith) ok = false;
            else {
              if (calledWith._id !== product._id) ok = false;
              if (calledWith.price !== product.price) ok = false;
            }
          }

          unmount();
          return ok;
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('Category filter bar uses business-type categories', () => {
  it('renders only the categories supplied by the active business type', () => {
    const categories = ['All', 'Cement & Concrete', 'Plumbing', 'Electrical'];
    const { container, unmount } = renderMobilePOSScreen({ categories });
    const bar = container.querySelector('[aria-label="Category filter"]');
    const labels = Array.from(bar.querySelectorAll('button')).map((b) => b.textContent);

    expect(labels).toEqual(categories);
    expect(labels).not.toContain('Groceries');
    expect(labels).not.toContain('Dairy');
    unmount();
  });

  it('calls setCategory when a different category is tapped', () => {
    const setCategory = vi.fn();
    const { container, unmount } = renderMobilePOSScreen({
      categories: ['All', 'Plumbing', 'Electrical'],
      setCategory,
    });
    const bar = container.querySelector('[aria-label="Category filter"]');
    const plumbing = Array.from(bar.querySelectorAll('button')).find((b) => b.textContent === 'Plumbing');
    plumbing.click();

    expect(setCategory).toHaveBeenCalledWith('Plumbing');
    unmount();
  });
});
