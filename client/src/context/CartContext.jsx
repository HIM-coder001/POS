/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useSettings } from './SettingsContext';
import { useAuth } from './AuthContext';
import { requestManagerOverride } from '../lib/managerOverride';
import { round2, roundQuantity } from '../lib/money';
import { formatBulkQuantity, isBulkLine, maxSellableQuantity } from '../config/bulkUnits';
import { isModuleEnabled } from '../config/industries';
import { wholesaleUnitPrice } from '../config/wholesale';

const CartContext = createContext(null);
const CART_KEY        = 'duka_cart';
const HELD_SALES_KEY  = 'duka_held_sales';

/** Safely read from localStorage — returns fallback on parse error */
const readLS = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
};

/** Safely write to localStorage — silently fails if storage is full */
const writeLS = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { return; }
};

const stockLimitMessage = (item) => {
  const maxQty = maxSellableQuantity(item);
  const unitLabel = item.bulkUnitName || (maxQty === 1 ? 'unit' : 'units');
  return `Only ${formatBulkQuantity(maxQty)} ${unitLabel} in stock for "${item.name}"`;
};

export const CartProvider = ({ children }) => {
  const { settings } = useSettings();
  const { user } = useAuth();
  const userId = user?._id || '';
  const userKey = userId || 'guest';
  const cartKey = `${CART_KEY}:${userKey}`;
  const heldKey = `${HELD_SALES_KEY}:${userKey}`;
  const [items, setItems] = useState(() => readLS(cartKey, []));
  const [discount, setDiscount] = useState(0);

  // Keep a ref that always mirrors the latest items state so callbacks
  // can read the true current value without stale-closure issues.
  const itemsRef = useRef(items);

  const _setItems = (updater) => {
    setItems(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      itemsRef.current = next;
      writeLS(cartKey, next); // persist on every change
      return next;
    });
  };

  // Sync ref on initial load (items come from localStorage)
  useEffect(() => {
    itemsRef.current = items;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [heldSales, setHeldSales] = useState(() => readLS(heldKey, []));

  // Reload per-user cart and held sales whenever the signed-in user changes.
  const keyRef = useRef(cartKey);
  useEffect(() => {
    if (keyRef.current === cartKey) return;
    keyRef.current = cartKey;
    const stored = readLS(cartKey, []);
    itemsRef.current = stored;
    setItems(stored);
    setDiscount(0);
    setHeldSales(readLS(heldKey, []));
  }, [cartKey, heldKey]);

  const needsManagerForRemoval = useCallback(() => (
    settings?.requireManagerApprovalRemove === true && user?.role === 'cashier'
  ), [settings?.requireManagerApprovalRemove, user?.role]);

  const approveRemoval = useCallback(async () => {
    if (!needsManagerForRemoval()) return true;
    try {
      const token = await requestManagerOverride(userId);
      return Boolean(token);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Manager approval failed');
      return false;
    }
  }, [needsManagerForRemoval, userId]);

  const checkStock = settings?.preventOverselling !== false;

  // ── addItem ───────────────────────────────────────────────────────────────
  const addItem = useCallback((product) => {
    const current = itemsRef.current;
    const existing = current.find(i => i._id === product._id);
    const enforceStock = settings?.preventOverselling !== false;

    if (existing) {
      if (enforceStock && existing.quantity + 1 > maxSellableQuantity(existing)) {
        toast.error(stockLimitMessage(existing));
        return;
      }
      const newQty = existing.quantity + 1;
      itemsRef.current = current.map(i =>
        i._id === product._id ? { ...i, quantity: newQty } : i
      );
      setItems(itemsRef.current);
      writeLS(cartKey, itemsRef.current);
      toast.success(`${product.name} ×${newQty}`);
    } else {
      itemsRef.current = [...current, { ...product, quantity: 1 }];
      setItems(itemsRef.current);
      writeLS(cartKey, itemsRef.current);
      toast.success(`${product.name} added`);
    }
  }, [cartKey, settings?.preventOverselling]);

  // ── removeItem ────────────────────────────────────────────────────────────
  const removeItem = useCallback(async (id) => {
    if (!(await approveRemoval())) return;
    _setItems(prev => prev.filter(i => i._id !== id));
  }, [approveRemoval, cartKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── updateQty ─────────────────────────────────────────────────────────────
  const updateQty = useCallback(async (id, qty) => {
    const nextQty = Number(qty);
    if (!Number.isFinite(nextQty) || nextQty <= 0) return;
    const current = itemsRef.current;
    const item = current.find(i => i._id === id);
    if (!item) return;

    const normalizedQty = isBulkLine(item) && !item.bulkIsPack ? roundQuantity(nextQty) : nextQty;
    if (item.bulkIsPack && !Number.isInteger(normalizedQty)) return;

    if (normalizedQty < item.quantity && !(await approveRemoval())) return;

    if (checkStock && normalizedQty > maxSellableQuantity(item) + 1e-9) {
      toast.error(stockLimitMessage(item));
      return;
    }

    itemsRef.current = current.map(i => i._id === id ? { ...i, quantity: normalizedQty } : i);
    setItems(itemsRef.current);
    writeLS(cartKey, itemsRef.current);
  }, [approveRemoval, cartKey, checkStock]);

  // ── clearCart ─────────────────────────────────────────────────────────────
  const clearCart = useCallback(async (skipApproval = false) => {
    if (!skipApproval && itemsRef.current.length > 0 && !(await approveRemoval())) return;
    itemsRef.current = [];
    setItems([]);
    setDiscount(0);
    writeLS(cartKey, []);
  }, [approveRemoval, cartKey]);

  // ── holdCurrentSale ───────────────────────────────────────────────────────
  const holdCurrentSale = useCallback((customerName) => {
    const current = itemsRef.current;
    if (current.length === 0) return;
    const newHold = {
      id: Date.now(),
      customerName: customerName || 'Walk-in',
      items: [...current],
      discount,
      createdAt: new Date().toISOString(),
    };
    setHeldSales(prev => {
      const updated = [newHold, ...prev];
      writeLS(heldKey, updated);
      return updated;
    });
    itemsRef.current = [];
    setItems([]);
    setDiscount(0);
    writeLS(cartKey, []);
  }, [discount, heldKey, cartKey]);

  // ── resumeSale ────────────────────────────────────────────────────────────
  const resumeSale = useCallback((heldId) => {
    setHeldSales(prev => {
      const sale = prev.find(s => s.id === heldId);
      if (!sale) return prev;
      itemsRef.current = sale.items;
      setItems(sale.items);
      setDiscount(sale.discount);
      writeLS(cartKey, sale.items);
      const updated = prev.filter(s => s.id !== heldId);
      writeLS(heldKey, updated);
      return updated;
    });
  }, [cartKey, heldKey]);

  // ── deleteHeldSale ────────────────────────────────────────────────────────
  const deleteHeldSale = useCallback((heldId) => {
    setHeldSales(prev => {
      const updated = prev.filter(s => s.id !== heldId);
      writeLS(heldKey, updated);
      return updated;
    });
  }, [heldKey]);

  // ── Derived totals (rounded to cents to match server-side sale totals) ──
  const wholesaleEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'wholesale');
  const lineSubtotal = (item) => {
    const { unitPrice } = wholesaleUnitPrice(item, wholesaleEnabled);
    return round2(unitPrice * item.quantity);
  };
  const subtotal = round2(items.reduce((sum, i) => sum + lineSubtotal(i), 0));
  const vatableSubtotal = round2(items.reduce(
    (sum, i) => sum + (i.vatApplicable === false ? 0 : lineSubtotal(i)),
    0
  ));
  const vatRate    = Number(settings?.vatRate ?? 0);
  const vatAmount  = settings?.vatEnabled === false ? 0 : round2(vatableSubtotal * (vatRate / 100));
  const discountAmount = round2(discount);
  const grandTotal = round2(Math.max(0, subtotal + vatAmount - discountAmount));
  const itemCount  = items.reduce((s, i) => s + i.quantity, 0);

  return (
    <CartContext.Provider value={{
      items, addItem, removeItem, updateQty, clearCart,
      discount, setDiscount,
      subtotal, vatAmount, grandTotal, vatRate,
      itemCount,
      heldSales, holdCurrentSale, resumeSale, deleteHeldSale,
    }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be inside CartProvider');
  return ctx;
};
