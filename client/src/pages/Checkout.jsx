import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Sidebar from '../components/Sidebar';
import SubscriptionNotice from '../components/SubscriptionNotice';
import ReceiptModal from '../components/checkout/ReceiptModal';
import PaymentMethodBody from '../components/checkout/PaymentMethodBody';
import MobilePOSScreen from '../components/checkout/MobilePOSScreen';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { isModuleEnabled, resolveUserPermissions } from '../config/industries';
import { MIN_AGE_YEARS, calculateAge, dateOfBirthInput, getAgeVerificationIssue } from '../config/liquor';
import { normalizeSerial } from '../config/serials';
import { buildVariantCartItem, filterVariants } from '../config/variants';
import {
  buildBulkCartItem,
  bulkUnitOptions,
  formatBulkQuantity,
  hasBulkUnits,
  isBulkLine,
  lineBaseQuantity,
  maxSellableQuantity,
} from '../config/bulkUnits';
import { creditSaleIssue, wholesaleUnitPrice } from '../config/wholesale';
import api from '../services/api';
import axios from 'axios';
import toast from 'react-hot-toast';
import { requestManagerOverride } from '../lib/managerOverride';
import { round2, stkAmount } from '../lib/money';
import { ErrorBanner, Modal } from '../components/ui';
import { createIdempotencyKey, createOrderId, fingerprintCart } from '../lib/idempotency';
import { getApiErrorMessage } from '../services/apiError';
import { getCategoryFilters } from '../config/categories';
import { cloudinaryCard, cloudinaryThumb } from '../lib/image';

// eslint-disable-next-line react-refresh/only-export-components -- shared with MobilePOSScreen
export const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
const FAV_KEY = 'duka_fav_products';
const loadFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch { return []; } };
const saveFavs = (ids) => localStorage.setItem(FAV_KEY, JSON.stringify(ids));
export default function Checkout() {
  const { user } = useAuth();
  const { enabledMethods, settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canDiscount = permissions.includes('sales_discount');
  const canDispense = permissions.includes('pharmacy_dispense');
  const {
    items,
    addItem,
    removeItem,
    updateQty,
    clearCart,
    subtotal,
    vatAmount,
    vatRate,
    discount,
    setDiscount,
    heldSales,
    holdCurrentSale,
    resumeSale,
    deleteHeldSale,
    itemCount,
    grandTotal
  } = useCart();
  const isMobile = useMediaQuery('(max-width: 1023px)');
  
  const [products, setProducts] = useState([]);
  const [category, setCategory] = useState('All');
  const [apiCategories, setApiCategories] = useState([]);
  const [search, setSearch] = useState('');
  const categoryFilters = useMemo(
    () => getCategoryFilters(settings?.businessType, apiCategories),
    [settings?.businessType, apiCategories]
  );
  const effectiveCategory = categoryFilters.includes(category) ? category : 'All';
  const [loading, setLoading] = useState(false);
  const [paymentModal, setPaymentModal] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaLoading, setMpesaLoading] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  // M-Pesa polling state
  const [mpesaStatus, setMpesaStatus] = useState(null); // null | 'waiting' | 'success' | 'failed' | 'cancelled' | 'timeout'
  const [mpesaCountdown, setMpesaCountdown] = useState(60);
  const [mpesaRef, setMpesaRef] = useState('');
  const [mpesaSaleError, setMpesaSaleError] = useState('');
  const mpesaPollRef = useRef(null);
  const mpesaTimerRef = useRef(null);
  const mpesaTerminalRef = useRef(null);
  const searchRef = useRef(null);
 
  // Loyalty & Customer states
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [pointsRedemptionApplied, setPointsRedemptionApplied] = useState(false);
  const [completedSaleData, setCompletedSaleData] = useState(null);
  
  // Quick Add Customer Modal state
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerDob, setNewCustomerDob] = useState('');
  const [newCustomerNationalId, setNewCustomerNationalId] = useState('');
  const [ageIdentity, setAgeIdentity] = useState({ dateOfBirth: '', nationalId: '' });

  // Hold/Resume and Split payment states
  const [showHeldSalesDrawer, setShowHeldSalesDrawer] = useState(false);
  const [splitCash, setSplitCash] = useState(0);
  const [splitCard, setSplitCard] = useState(0);
  const [splitMpesa, setSplitMpesa] = useState(0);
  const [splitMpesaPhone, setSplitMpesaPhone] = useState('');
  const [splitMpesaPaid, setSplitMpesaPaid] = useState(false);
  const [splitMpesaRef, setSplitMpesaRef] = useState('');
  const [splitMpesaCheckoutId, setSplitMpesaCheckoutId] = useState('');
  const [splitMpesaLoading, setSplitMpesaLoading] = useState(false);
  const [splitMpesaStatus, setSplitMpesaStatus] = useState(null); // null|'waiting'|'success'|'failed'|'cancelled'
  const [splitMpesaCountdown, setSplitMpesaCountdown] = useState(60);
  const splitPollRef  = useRef(null);
  const splitTimerRef = useRef(null);
  const splitMpesaTerminalRef = useRef(null);

  // Checkout workflow states
  const [activePaymentMethod, setActivePaymentMethod] = useState('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [saleError, setSaleError] = useState('');
  const [prescription, setPrescription] = useState({
    patientName: '',
    prescriberName: '',
    prescriptionNumber: '',
    notes: '',
  });
  const [serialDrafts, setSerialDrafts] = useState({});
  const [serialInputs, setSerialInputs] = useState({});
  const [variantPicker, setVariantPicker] = useState(null);
  const [bulkPicker, setBulkPicker] = useState(null);
  const [qtyDrafts, setQtyDrafts] = useState({});

  // Synchronous double-submit locks + stable idempotency/attempt refs
  const saleLockRef = useRef(false);
  const stkLockRef = useRef(false);
  const splitStkLockRef = useRef(false);
  const saleIdemRef = useRef({ key: null, fingerprint: '' });
  const stkAttemptRef = useRef({ phone: '', amount: 0, orderId: null, key: null });
  const splitStkAttemptRef = useRef({ phone: '', amount: 0, orderId: null, key: null });

  // Favourites
  const [favIds, setFavIds] = useState(loadFavs);
  const [showFavsOnly, setShowFavsOnly] = useState(false);
  // Barcode Scanner Emulation state
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [simulatedBarcode, setSimulatedBarcode] = useState('');
  // Scan feedback banner
  const [lastScanned, setLastScanned] = useState(null); // {name, matchedBy, status}
  const scanFeedbackTimer = useRef(null);
  const productRequestRef = useRef(null);

  const toggleFav = useCallback((id) => {
    setFavIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      saveFavs(next);
      return next;
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e) => {
      // Only fire when no input/textarea is focused
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'F1') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'F2') { e.preventDefault(); if (items.length > 0) { const name = prompt('Hold sale — customer name:'); if (name !== null) { holdCurrentSale(name || 'Walk-in'); toast.success('Sale held'); } } }
      if (e.key === 'F3') { e.preventDefault(); setShowFavsOnly(v => !v); }
      if (e.key === 'Escape') { setPaymentModal(false); }
      if (e.key === 'F10') { e.preventDefault(); if (items.length > 0) { if (enabledMethods.length > 0) setActivePaymentMethod(enabledMethods[0].id); setPaymentModal(true); } }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [items, enabledMethods, holdCurrentSale]);

  const fetchProducts = useCallback(async () => {
    productRequestRef.current?.abort();
    const controller = new AbortController();
    productRequestRef.current = controller;
    try {
      setLoading(true);
      const params = { limit: 100 };
      if (search) params.search = search;
      if (effectiveCategory !== 'All') params.category = effectiveCategory;
      const { data } = await api.get('/products', { params, signal: controller.signal });
      setProducts(data.products);
    } catch (error) {
      if (!axios.isCancel(error)) console.error('Failed to fetch products', error);
    } finally {
      if (productRequestRef.current === controller) {
        productRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [search, effectiveCategory]);

  const fetchCustomers = useCallback(async () => {
    try {
      const { data } = await api.get('/customers?limit=100');
      setCustomers(data.customers || []);
    } catch (err) {
      console.error('Failed to fetch customers', err);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await Promise.all([fetchProducts(), fetchCustomers()]);
      searchRef.current?.focus();
    };
    void run();
    return () => { active = false; };
  }, [fetchProducts, fetchCustomers]);

  useEffect(() => {
    let active = true;
    api.get('/categories')
      .then(({ data }) => {
        if (!active) return;
        const names = Array.isArray(data) ? data.map(c => c.name).filter(Boolean) : [];
        setApiCategories(names);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (scanFeedbackTimer.current) clearTimeout(scanFeedbackTimer.current);
    if (mpesaPollRef.current) clearInterval(mpesaPollRef.current);
    if (mpesaTimerRef.current) clearInterval(mpesaTimerRef.current);
    if (splitPollRef.current) clearInterval(splitPollRef.current);
    if (splitTimerRef.current) clearInterval(splitTimerRef.current);
    productRequestRef.current?.abort();
  }, []);

  const playScanSound = (success = true) => {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.type = 'sine';
      if (success) {
        // Two-tone success beep
        osc.frequency.setValueAtTime(1200, audioCtx.currentTime);
        osc.frequency.setValueAtTime(1600, audioCtx.currentTime + 0.06);
        gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
        osc.start(); osc.stop(audioCtx.currentTime + 0.15);
      } else {
        // Low error buzz
        osc.frequency.setValueAtTime(300, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.2);
        osc.start(); osc.stop(audioCtx.currentTime + 0.2);
      }
    } catch { /* audio blocked */ }
  };

  const showScanFeedback = (info) => {
    setLastScanned(info);
    if (scanFeedbackTimer.current) clearTimeout(scanFeedbackTimer.current);
    scanFeedbackTimer.current = setTimeout(() => setLastScanned(null), 2500);
  };

  const executeBarcodeScan = async (rawCode) => {
    const term = String(rawCode || '').trim();
    if (!term) return;

    try {
      const { data } = await api.get(`/products/scan/${encodeURIComponent(term)}`);
      const p = data.product;

      if (data.variant && data.variant.variantId) {
        if (!data.inStock) {
          playScanSound(false);
          const variantName = `${p.name}${data.variant.label ? ` (${data.variant.label})` : ''}`;
          showScanFeedback({ name: variantName, matchedBy: data.matchedBy, status: 'out_of_stock', stock: data.stock ?? p.stock });
          toast.error(`Out of stock — ${variantName}`);
          return false;
        }
        const cartItem = buildVariantCartItem(p, {
          _id: data.variant.variantId,
          label: data.variant.label,
          size: data.variant.size,
          color: data.variant.color,
          style: data.variant.style,
          sku: data.variant.sku || p.sku,
          price: p.price,
          costPrice: p.costPrice,
          stock: data.stock ?? p.stock,
        });
        addItem(cartItem);
        playScanSound(true);
        const variantName = `${p.name}${data.variant.label ? ` (${data.variant.label})` : ''}`;
        showScanFeedback({ name: variantName, matchedBy: data.matchedBy || 'variant', status: 'added', stock: data.stock ?? p.stock, price: p.price });
        toast.success(`✓ Scanned & added: ${variantName}`);
        return true;
      }

      if (variantsEnabled && p.hasVariants === true) {
        void openVariantPicker(p);
        showScanFeedback({ name: p.name, matchedBy: data.matchedBy, status: 'select_variant' });
        toast.success(`Select a variant for ${p.name}`);
        return false;
      }

      if (bulkUnitsEnabled && hasBulkUnits(p)) {
        setBulkPicker({ product: p });
        showScanFeedback({ name: p.name, matchedBy: data.matchedBy, status: 'select_variant' });
        toast.success(`Select a selling unit for ${p.name}`);
        return false;
      }

      if (!data.inStock) {
        playScanSound(false);
        showScanFeedback({ name: p.name, matchedBy: data.matchedBy, status: 'out_of_stock', stock: p.stock });
        toast.error(`Out of stock — ${p.name}`);
        return false;
      }

      addItem(p);
      playScanSound(true);
      showScanFeedback({ name: p.name, matchedBy: data.matchedBy, status: 'added', stock: p.stock, price: p.price });
      toast.success(`✓ Scanned & added: ${p.name}`);
      return true;
    } catch (err) {
      playScanSound(false);
      if (err.response?.status === 404) {
        showScanFeedback({ name: term, status: 'not_found' });
        toast.error(`No product found: ${term}`);
      } else {
        toast.error('Scan failed — check connection');
      }
      return false;
    }
  };

  const handleSearchKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const term = search.trim();
    if (!term) return;
    await executeBarcodeScan(term);
    setSearch('');
  };

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setAgeIdentity({
      dateOfBirth: dateOfBirthInput(customer?.dateOfBirth),
      nationalId: customer?.nationalId || '',
    });
  };

  const handleAddCustomer = async (e) => {
    e.preventDefault();
    if (!newCustomerName || !newCustomerPhone) return toast.error('Please enter name and phone');
    const needsAge = items.some(item => item.ageRestricted === true);
    const nationalId = newCustomerNationalId.trim();
    if (needsAge) {
      if (!newCustomerDob || !nationalId) {
        return toast.error('Enter date of birth and national ID for age-restricted sales.');
      }
      const age = calculateAge(newCustomerDob);
      if (age === null || age < MIN_AGE_YEARS) {
        return toast.error(`Customer must be at least ${MIN_AGE_YEARS} years old to purchase age-restricted items.`);
      }
    }
    try {
      const payload = { name: newCustomerName, phone: newCustomerPhone };
      if (newCustomerDob) payload.dateOfBirth = newCustomerDob;
      if (nationalId) payload.nationalId = nationalId;
      const { data } = await api.post('/customers', payload);
      toast.success('Customer registered!');
      selectCustomer(data);
      setCustomers(prev => [data, ...prev]);
      setShowAddCustomerModal(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setNewCustomerDob('');
      setNewCustomerNationalId('');
      setCustomerSearch('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to register customer');
    }
  };

  const discountAmount = round2(discount);
  const grossBeforePoints = round2(Math.max(0, subtotal + vatAmount - discountAmount));
  const maxPointsToRedeem = selectedCustomer && pointsRedemptionApplied
    ? Math.min(selectedCustomer.loyaltyPoints, Math.floor(grossBeforePoints))
    : 0;

  const finalGrandTotal = round2(Math.max(0, grossBeforePoints - maxPointsToRedeem));
  const enforceStock = settings?.preventOverselling !== false;
  const customerRequired = settings?.requireCustomerOnSale === true;
  const hasPrescriptionItems = items.some(item => item.requiresPrescription === true);
  const prescriptionItemNames = items
    .filter(item => item.requiresPrescription === true)
    .map(item => item.name)
    .join(', ');
  const hasAgeRestrictedItems = items.some(item => item.ageRestricted === true);
  const ageRestrictedItemNames = items
    .filter(item => item.ageRestricted === true)
    .map(item => item.name)
    .join(', ');
  const serialsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'serials');
  const variantsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'variants');
  const wholesaleEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'wholesale');
  const bulkUnitsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'bulk_units');
  const creditSaleIssueMessage = activePaymentMethod === 'credit'
    ? creditSaleIssue(selectedCustomer, finalGrandTotal)
    : null;
  const openVariantPicker = useCallback(async (product) => {
    setVariantPicker({ product, variants: [], loading: true, search: '' });
    try {
      const { data } = await api.get(`/variants/product/${product._id}`);
      setVariantPicker(prev => (
        prev && prev.product._id === product._id
          ? { ...prev, variants: data?.variants || [], loading: false }
          : prev
      ));
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load variants'));
      setVariantPicker(prev => (
        prev && prev.product._id === product._id ? { ...prev, loading: false } : prev
      ));
    }
  }, []);
  const handleProductSelect = (product) => {
    if (variantsEnabled && product.hasVariants === true) {
      void openVariantPicker(product);
      return;
    }
    if (bulkUnitsEnabled && hasBulkUnits(product)) {
      setBulkPicker({ product });
      return;
    }
    if (product.stock > 0 || !enforceStock) addItem(product);
    else toast.error('Out of stock');
  };
  const handleVariantSelect = (variant) => {
    if (!variantPicker) return;
    if (enforceStock && Number(variant.stock) <= 0) {
      toast.error('Out of stock');
      return;
    }
    addItem(buildVariantCartItem(variantPicker.product, variant));
    setVariantPicker(null);
  };
  const handleBulkSelect = (unit) => {
    if (!bulkPicker) return;
    const { product } = bulkPicker;
    const stock = Number(product.stock) || 0;
    const maxQty = unit.isBase ? stock : Math.floor((stock + 1e-9) / unit.factor);
    if (enforceStock && maxQty < 1) {
      toast.error('Out of stock');
      return;
    }
    addItem(buildBulkCartItem(product, unit.isBase ? '' : unit.name));
    setBulkPicker(null);
  };
  const handleQtyInput = (item, raw) => {
    setQtyDrafts(prev => ({ ...prev, [item._id]: raw }));
    if (raw === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return;
    if (item.bulkIsPack && !Number.isInteger(value)) return;
    updateQty(item._id, value);
  };
  const clearQtyDraft = (id) => setQtyDrafts(prev => {
    if (!(id in prev)) return prev;
    const next = { ...prev };
    delete next[id];
    return next;
  });
  const trackedSerialItems = serialsEnabled ? items.filter(item => item.trackSerials === true) : [];
  const getSerialDrafts = (productId) => serialDrafts[productId] || [];
  const getSerialIssue = (item) => {
    if (!serialsEnabled || item.trackSerials !== true) return null;
    const required = Number(item.quantity) || 0;
    const drafts = serialDrafts[item._id] || [];
    if (required <= 0 || drafts.length === required) return null;
    return `Select ${required} serial number(s) for "${item.name}" (${drafts.length} added).`;
  };
  const addSerialDraft = (item) => {
    const value = normalizeSerial(serialInputs[item._id]);
    if (!value) return;
    const existing = serialDrafts[item._id] || [];
    if (existing.includes(value)) {
      toast.error(`Serial ${value} is already added for "${item.name}".`);
      return;
    }
    if (existing.length >= item.quantity) {
      toast.error(`Remove a serial before adding more for "${item.name}" (${item.quantity} needed).`);
      return;
    }
    setSerialDrafts(prev => ({ ...prev, [item._id]: [...existing, value] }));
    setSerialInputs(prev => ({ ...prev, [item._id]: '' }));
  };
  const removeSerialDraft = (productId, serial) => {
    setSerialDrafts(prev => ({
      ...prev,
      [productId]: (prev[productId] || []).filter(s => s !== serial),
    }));
  };
  const ageDraftCustomer = selectedCustomer
    ? { ...selectedCustomer, dateOfBirth: ageIdentity.dateOfBirth, nationalId: ageIdentity.nationalId }
    : null;
  const selectedCustomerAge = selectedCustomer ? calculateAge(ageIdentity.dateOfBirth) : null;
  const ageVerificationIssue = hasAgeRestrictedItems ? getAgeVerificationIssue(ageDraftCustomer) : null;

  const updatePrescription = (field) => (e) => {
    setPrescription(prev => ({ ...prev, [field]: e.target.value }));
  };

  const buildPrescription = () => {
    const patientName = prescription.patientName.trim();
    const prescriberName = prescription.prescriberName.trim();
    const prescriptionNumber = prescription.prescriptionNumber.trim();
    const notes = prescription.notes.trim();
    if (!patientName && !prescriberName && !prescriptionNumber && !notes) return null;
    if (!patientName || !prescriberName || !prescriptionNumber) return null;
    return {
      patientName,
      prescriberName,
      prescriptionNumber,
      ...(notes ? { notes } : {}),
    };
  };

  const ensureAgeIdentitySaved = async () => {
    if (!selectedCustomer) {
      toast.error('Select or register a customer to verify age for age-restricted items.');
      return null;
    }
    const draft = ageDraftCustomer;
    const issue = getAgeVerificationIssue(draft);
    if (issue) {
      toast.error(issue);
      return null;
    }
    const normalizedDob = dateOfBirthInput(ageIdentity.dateOfBirth);
    const normalizedId = ageIdentity.nationalId.trim();
    const dobChanged = normalizedDob !== dateOfBirthInput(selectedCustomer.dateOfBirth);
    const idChanged = normalizedId !== String(selectedCustomer.nationalId || '').trim();
    if (!dobChanged && !idChanged) return draft;
    try {
      const { data } = await api.put(`/customers/${selectedCustomer._id}`, {
        dateOfBirth: normalizedDob,
        nationalId: normalizedId,
      });
      const updated = { ...selectedCustomer, ...data, dateOfBirth: normalizedDob, nationalId: normalizedId };
      selectCustomer(updated);
      setCustomers(prev => prev.map(c => (c._id === updated._id ? { ...c, ...updated } : c)));
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save age verification identity');
      return null;
    }
  };

  // Applies business rules before money moves: customer requirement and
  // manager approval for cashier discounts.
  const prepareSale = async () => {
    if (customerRequired && !selectedCustomer) {
      toast.error('Select or register a customer before completing this sale.');
      return null;
    }
    if (hasAgeRestrictedItems) {
      const verified = await ensureAgeIdentitySaved();
      if (!verified) return null;
    }
    if (hasPrescriptionItems) {
      if (!canDispense) {
        toast.error('Only a pharmacist can dispense prescription medicines.');
        return null;
      }
      if (!buildPrescription()) {
        toast.error('Enter patient name, prescriber and prescription number for prescription medicines.');
        return null;
      }
    }
    if (trackedSerialItems.length) {
      const serialIssue = trackedSerialItems.map(getSerialIssue).find(Boolean);
      if (serialIssue) {
        toast.error(serialIssue);
        return null;
      }
    }
    let overrideToken;
    if (discountAmount > 0) {
      if (settings?.allowDiscounts === false) {
        toast.error('Discounts are disabled in business settings.');
        return null;
      }
      if (!canDiscount) {
        try {
          overrideToken = await requestManagerOverride(user?._id || '');
        } catch (err) {
          toast.error(err.response?.data?.message || 'Manager approval failed');
          return null;
        }
        if (!overrideToken) {
          toast.error('Manager approval is required to apply a discount.');
          return null;
        }
      }
    }
    return { overrideToken, prescription: buildPrescription() };
  };

  const finishSale = (data) => {
    saleIdemRef.current = { key: null, fingerprint: '' };
    stkAttemptRef.current = { phone: '', amount: 0, orderId: null, key: null };
    splitStkAttemptRef.current = { phone: '', amount: 0, orderId: null, key: null };
    stkLockRef.current = false;
    splitStkLockRef.current = false;
    setSaleError('');
    setSplitCash(0);
    setSplitCard(0);
    setSplitMpesa(0);
    setSplitMpesaPhone('');
    setSplitMpesaPaid(false);
    setSplitMpesaRef('');
    setSplitMpesaCheckoutId('');
    setSplitMpesaStatus(null);
    setSplitMpesaCountdown(60);
    setCashReceived('');
    setActivePaymentMethod('cash');
    setPaymentModal(false);
    setSelectedCustomer(null);
    setAgeIdentity({ dateOfBirth: '', nationalId: '' });
    setNewCustomerDob('');
    setNewCustomerNationalId('');
    setPointsRedemptionApplied(false);
    setPrescription({ patientName: '', prescriberName: '', prescriptionNumber: '', notes: '' });
    setSerialDrafts({});
    setSerialInputs({});
    setCompletedSaleData(data);
    fetchProducts();
    fetchCustomers();
    if (localStorage.getItem('duka_auto_print') === 'true') {
      setTimeout(() => window.print(), 600);
    }
  };

  const buildSaleItems = () => items.map(i => ({
    productId: (i.variantId || isBulkLine(i)) ? i.productId : i._id,
    quantity: i.quantity,
    ...(i.variantId ? { variantId: i.variantId } : {}),
    ...(i.unitName ? { unitName: i.unitName } : {}),
    ...(serialsEnabled && i.trackSerials === true && (serialDrafts[i._id] || []).length
      ? { serials: serialDrafts[i._id] }
      : {}),
  }));

  const getSaleIdempotencyKey = (method, splitPayments, checkoutRequestId, prescriptionData) => {
    const fingerprintItems = items.map(i => (
      serialsEnabled && i.trackSerials === true && (serialDrafts[i._id] || []).length
        ? { ...i, serials: serialDrafts[i._id] }
        : i
    ));
    const baseFingerprint = fingerprintCart({
      items: fingerprintItems,
      paymentMethod: method,
      customerId: selectedCustomer?._id,
      discount: discountAmount,
      pointsRedeemed: maxPointsToRedeem,
      splitPayments,
      prescription: prescriptionData,
    });
    const effectiveFingerprint = method === 'mpesa'
      ? `${baseFingerprint}|stk:${checkoutRequestId || ''}`
      : baseFingerprint;
    if (saleIdemRef.current.key && saleIdemRef.current.fingerprint === effectiveFingerprint) {
      return saleIdemRef.current.key;
    }
    const key = createIdempotencyKey();
    saleIdemRef.current = { key, fingerprint: effectiveFingerprint };
    return key;
  };

  const completeSale = async (method, { checkoutRequestId, overrideToken } = {}) => {
    if (saleLockRef.current) return false;
    if (!items.length) { toast.error('Cart is empty'); return false; }
    if (method === 'credit') {
      const issue = creditSaleIssue(selectedCustomer, finalGrandTotal);
      if (issue) { toast.error(issue); return false; }
    }
    saleLockRef.current = true;
    try {
      const prep = await prepareSale();
      if (!prep) return false;
      setCompletingLoading(true);
      setSaleError('');
      const payload = {
        items: buildSaleItems(),
        paymentMethod: method,
        discount: discountAmount,
        pointsRedeemed: maxPointsToRedeem,
        customerId: selectedCustomer?._id,
        overrideToken: overrideToken || prep.overrideToken,
      };
      if (prep.prescription) payload.prescription = prep.prescription;
      if (method === 'mpesa') payload.mpesaCheckoutRequestId = checkoutRequestId;
      const idempotencyKey = getSaleIdempotencyKey(method, undefined, checkoutRequestId, prep.prescription);
      payload.idempotencyKey = idempotencyKey;
      const { data } = await api.post('/sales', payload, {
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      toast.success('Sale completed');
      await clearCart(true);
      finishSale(data);
      return true;
    } catch (err) {
      const message = getApiErrorMessage(err, 'Sale failed. Please try again.');
      setSaleError(message);
      toast.error(message);
      return false;
    } finally {
      setCompletingLoading(false);
      saleLockRef.current = false;
    }
  };

  const handleCompleteSplitSale = async () => {
    if (saleLockRef.current) return false;
    if (!items.length) { toast.error('Cart is empty'); return false; }
    const totalPaid = Number(splitCash) + Number(splitCard) + Number(splitMpesa);
    if (Math.abs(totalPaid - finalGrandTotal) > 0.05) {
      toast.error('Split amounts do not balance with total.');
      return false;
    }
    if (splitMpesa > 0 && !splitMpesaPaid) {
      toast.error('M-Pesa payment is pending.');
      return false;
    }
    saleLockRef.current = true;
    try {
      const prep = await prepareSale();
      if (!prep) return false;
      setCompletingLoading(true);
      setSaleError('');
      const splitPayments = [
        { method: 'cash', amount: round2(Number(splitCash)) },
        { method: 'card', amount: round2(Number(splitCard)) },
        {
          method: 'mpesa',
          amount: round2(Number(splitMpesa)),
          checkoutRequestId: splitMpesaCheckoutId,
        },
      ].filter(p => p.amount > 0);

      const idempotencyKey = getSaleIdempotencyKey('split', splitPayments, undefined, prep.prescription);
      const { data } = await api.post('/sales', {
        items: buildSaleItems(),
        paymentMethod: 'split',
        discount: discountAmount,
        pointsRedeemed: maxPointsToRedeem,
        customerId: selectedCustomer?._id,
        overrideToken: prep.overrideToken,
        ...(prep.prescription ? { prescription: prep.prescription } : {}),
        splitPayments,
        idempotencyKey,
      }, {
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      toast.success('Split sale completed');
      await clearCart(true);
      finishSale(data);
      return true;
    } catch (err) {
      const message = getApiErrorMessage(err, 'Sale failed. Please try again.');
      setSaleError(message);
      toast.error(message);
      return false;
    } finally {
      setCompletingLoading(false);
      saleLockRef.current = false;
    }
  };

  const stopMpesaPolling = () => {
    if (mpesaPollRef.current)  { clearInterval(mpesaPollRef.current);  mpesaPollRef.current  = null; }
    if (mpesaTimerRef.current) { clearInterval(mpesaTimerRef.current); mpesaTimerRef.current = null; }
  };

  const resetMpesaState = () => {
    stopMpesaPolling();
    mpesaTerminalRef.current = null;
    mpesaQueryRef.current = null;
    stkLockRef.current = false;
    stkAttemptRef.current = { phone: '', amount: 0, orderId: null, key: null };
    setMpesaStatus(null);
    setMpesaCountdown(60);
    setMpesaRef('');
    setMpesaSaleError('');
    setMpesaLoading(false);
  };

  // Release STK locks once a push attempt reaches a terminal state.
  useEffect(() => {
    if (mpesaStatus && mpesaStatus !== 'waiting') {
      stkLockRef.current = false;
    }
  }, [mpesaStatus]);

  useEffect(() => {
    if (splitMpesaStatus && splitMpesaStatus !== 'waiting') {
      splitStkLockRef.current = false;
    }
  }, [splitMpesaStatus]);

  const getStkAttempt = (ref, prefix, phone, amount) => {
    const current = ref.current;
    if (current.orderId && current.key && current.phone === phone && Number(current.amount) === Number(amount)) {
      return current;
    }
    const attempt = {
      phone,
      amount: Number(amount),
      orderId: createOrderId(prefix),
      key: createIdempotencyKey(),
    };
    ref.current = attempt;
    return attempt;
  };

  // ── Direct Daraja query (fallback if callback URL not reachable) ──────────
  const mpesaQueryRef = useRef(null); // checkoutId being queried
  const handleMpesaDirectQuery = async (checkoutId, onResult) => {
    try {
      const { data: qData } = await api.post('/mpesa/query', { checkoutRequestId: checkoutId });
      // Daraja returns ResultCode as string or number
      const code = Number(qData.ResultCode ?? qData.resultCode);
      if (code === 0) {
        onResult('success', qData.ResultDesc || qData.resultDesc || '');
      } else if (code === 1032) {
        onResult('cancelled', 'Cancelled by customer');
      } else if (code === 1037) {
        onResult('timeout', 'Request timed out at Safaricom');
      } else if (!isNaN(code)) {
        onResult('failed', qData.ResultDesc || qData.resultDesc || 'Payment not completed');
      }
      // code NaN means still processing — do nothing
    } catch {
      // query failed — keep waiting, callback may still arrive
    }
  };

  const handleRetryMpesaSale = async () => {
    const checkoutId = mpesaQueryRef.current;
    if (!checkoutId) return;
    setMpesaSaleError('');
    const ok = await completeSale('mpesa', { checkoutRequestId: checkoutId });
    if (ok) resetMpesaState();
    else setMpesaSaleError('Payment confirmed, but the sale could not be saved. Retry to finish the sale.');
  };

  const handleMpesa = async () => {
    if (stkLockRef.current || mpesaLoading || mpesaStatus === 'waiting' || mpesaStatus === 'processing') return;
    if (!mpesaPhone) return toast.error('Enter M-Pesa phone number');
    stkLockRef.current = true;
    let pushStarted = false;
    try {
      const prep = await prepareSale();
      if (!prep) return;
      const amount = stkAmount(finalGrandTotal);
      const attempt = getStkAttempt(stkAttemptRef, 'POS', mpesaPhone, amount);
      setMpesaLoading(true);
      const { data } = await api.post('/mpesa/stk-push', {
        phone: mpesaPhone,
        amount,
        orderId: attempt.orderId,
        idempotencyKey: attempt.key,
      }, {
        headers: { 'Idempotency-Key': attempt.key },
      });
      pushStarted = true;

      const checkoutId = data.checkoutRequestId;
      mpesaQueryRef.current = checkoutId;
      mpesaTerminalRef.current = null;
      setMpesaStatus('waiting');
      setMpesaCountdown(60);
      setMpesaLoading(false);

      const handleStatus = async (status, desc = '') => {
        if (mpesaTerminalRef.current) return;

        if (status === 'success') {
          mpesaTerminalRef.current = 'success';
          stopMpesaPolling();
          // Try to get the real receipt from DB first
          try {
            const { data: sd } = await api.get(`/mpesa/status/${checkoutId}`);
            setMpesaRef(sd.mpesaRef || '');
          } catch { setMpesaRef(''); }
          setMpesaStatus('success');
          setMpesaSaleError('');
          toast.success('M-Pesa payment confirmed');
          const ok = await completeSale('mpesa', { checkoutRequestId: checkoutId });
          if (ok) resetMpesaState();
          else setMpesaSaleError('Payment confirmed, but the sale could not be saved. Retry to finish the sale.');
        } else if (status === 'cancelled') {
          mpesaTerminalRef.current = 'cancelled';
          stopMpesaPolling();
          setMpesaStatus('cancelled');
          setMpesaCountdown(0);
          toast.error('❌ Payment cancelled by customer.');
        } else if (status === 'failed') {
          mpesaTerminalRef.current = 'failed';
          stopMpesaPolling();
          setMpesaStatus('failed');
          toast.error(desc || 'M-Pesa payment failed.');
        } else if (status === 'timeout') {
          mpesaTerminalRef.current = 'timeout';
          stopMpesaPolling();
          setMpesaStatus('timeout');
          setMpesaCountdown(0);
        }
      };

      // ── Countdown timer ──────────────────────────────────────────
      let remaining = 60;
      mpesaTimerRef.current = setInterval(async () => {
        if (mpesaTerminalRef.current) {
          stopMpesaPolling();
          return;
        }

        remaining -= 1;
        setMpesaCountdown(remaining);

        // Query Daraja directly every 5 seconds to instantly sense cancellation
        if (remaining > 0 && remaining % 5 === 0) {
          await handleMpesaDirectQuery(checkoutId, handleStatus);
        }

        if (remaining <= 0) {
          // Final query before giving up
          await handleMpesaDirectQuery(checkoutId, handleStatus);
          if (!mpesaTerminalRef.current) {
            mpesaTerminalRef.current = 'timeout';
            stopMpesaPolling();
            setMpesaStatus('timeout');
            setMpesaCountdown(0);
          }
        }
      }, 1000);

      // ── Poll DB /status every 3 seconds (updated by Safaricom callback) ───
      mpesaPollRef.current = setInterval(async () => {
        try {
          const { data: statusData } = await api.get(`/mpesa/status/${checkoutId}`);
          await handleStatus(statusData.status, statusData.resultDesc);
        } catch {
          // network blip — keep polling
        }
      }, 3000);

    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to send STK push. Please try again.'));
    } finally {
      setMpesaLoading(false);
      if (!pushStarted) stkLockRef.current = false;
    }
  };

  const handlePrint = () => { window.print(); };

  const stopSplitMpesaPolling = () => {
    if (splitPollRef.current)  { clearInterval(splitPollRef.current);  splitPollRef.current  = null; }
    if (splitTimerRef.current) { clearInterval(splitTimerRef.current); splitTimerRef.current = null; }
  };

  const resetSplitMpesaState = () => {
    stopSplitMpesaPolling();
    splitMpesaTerminalRef.current = null;
    splitStkLockRef.current = false;
    splitStkAttemptRef.current = { phone: '', amount: 0, orderId: null, key: null };
    setSplitMpesaStatus(null);
    setSplitMpesaCountdown(60);
    setSplitMpesaRef('');
    setSplitMpesaCheckoutId('');
    setSplitMpesaLoading(false);
    setSplitMpesaPaid(false);
  };

  const markSplitMpesaCancelled = () => {
    splitMpesaTerminalRef.current = 'cancelled';
    splitStkLockRef.current = false;
    stopSplitMpesaPolling();
    setSplitMpesaStatus('cancelled');
    setSplitMpesaCountdown(0);
    setSplitMpesaRef('');
    setSplitMpesaCheckoutId('');
    setSplitMpesaLoading(false);
    setSplitMpesaPaid(false);
  };

  const handleSplitMpesa = async () => {
    if (splitStkLockRef.current || splitMpesaLoading || splitMpesaStatus === 'waiting' || splitMpesaStatus === 'processing') return;
    if (!splitMpesaPhone) return toast.error('Enter phone number');
    if (Number(splitMpesa) <= 0) return toast.error('Enter an M-Pesa amount first');
    splitStkLockRef.current = true;
    let pushStarted = false;
    try {
      const prep = await prepareSale();
      if (!prep) return;
      const amount = stkAmount(splitMpesa);
      const attempt = getStkAttempt(splitStkAttemptRef, 'POS-SPLIT', splitMpesaPhone, amount);
      setSplitMpesaLoading(true);
      const { data } = await api.post('/mpesa/stk-push', {
        phone: splitMpesaPhone,
        amount,
        orderId: attempt.orderId,
        idempotencyKey: attempt.key,
      }, {
        headers: { 'Idempotency-Key': attempt.key },
      });
      pushStarted = true;
      const checkoutId = data.checkoutRequestId;
      setSplitMpesaCheckoutId(checkoutId);
      setSplitMpesaRef('');
      splitMpesaTerminalRef.current = null;
      setSplitMpesaStatus('waiting');
      setSplitMpesaCountdown(60);
      setSplitMpesaLoading(false);

      let remaining = 60;
      splitTimerRef.current = setInterval(() => {
        if (splitMpesaTerminalRef.current) {
          stopSplitMpesaPolling();
          return;
        }

        remaining -= 1;
        setSplitMpesaCountdown(remaining);
        if (remaining <= 0) {
          splitMpesaTerminalRef.current = 'timeout';
          stopSplitMpesaPolling();
          setSplitMpesaStatus('timeout');
          setSplitMpesaCountdown(0);
        }
      }, 1000);

      splitPollRef.current = setInterval(async () => {
        try {
          if (splitMpesaTerminalRef.current) return;
          const { data: s } = await api.get(`/mpesa/status/${checkoutId}`);
          if (s.status === 'success') {
            splitMpesaTerminalRef.current = 'success';
            stopSplitMpesaPolling();
            setSplitMpesaRef(s.mpesaRef || '');
            setSplitMpesaStatus('success');
            setSplitMpesaPaid(true);
            toast.success('M-Pesa split payment confirmed!');
          } else if (s.status === 'cancelled') {
            markSplitMpesaCancelled();
          } else if (s.status === 'failed') {
            splitMpesaTerminalRef.current = 'failed';
            stopSplitMpesaPolling();
            setSplitMpesaStatus('failed');
            setSplitMpesaCountdown(0);
          }
        } catch {
          // keep polling
        }
      }, 3000);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'M-Pesa STK push failed. Please try again.'));
    } finally {
      setSplitMpesaLoading(false);
      if (!pushStarted) splitStkLockRef.current = false;
    }
  };

  const handleSplitMpesaCancel = () => {
    markSplitMpesaCancelled();
    toast.error('Split M-Pesa payment cancelled.');
  };

  const filteredCustomers = customers.filter(c => 
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    c.phone.includes(customerSearch)
  );
  const pickerVariants = filterVariants(variantPicker?.variants || [], variantPicker?.search || '');

  return (
    <div className="flex h-screen bg-canvas overflow-hidden">
      <Sidebar />
      {isMobile && (
        <MobilePOSScreen
          items={items}
          addItem={addItem}
          clearCart={clearCart}
          itemCount={itemCount}
          grandTotal={grandTotal}
          products={products}
          loading={loading}
          search={search}
          setSearch={setSearch}
          searchRef={searchRef}
          categories={categoryFilters}
          category={effectiveCategory}
          setCategory={setCategory}
          handleSearchKeyDown={handleSearchKeyDown}
          executeBarcodeScan={executeBarcodeScan}
          lastScanned={lastScanned}
          setPaymentModal={setPaymentModal}
          settings={settings}
          user={user}
          onProductSelect={handleProductSelect}
        />
      )}
      {!isMobile && (
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar with search */}
        <header className="sticky top-0 z-40 flex items-center justify-between px-4 sm:px-6 py-3 h-16 border-b border-line/70 backdrop-blur-md"
          style={{ background: 'rgba(var(--color-surface-rgb) / 0.95)' }}>
          <div className="flex-1 max-w-2xl flex items-center gap-2">
            <div className="flex-1 relative group">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40 group-focus-within:text-primary transition-colors" style={{ fontSize: '18px' }}>
                {search ? 'barcode_scanner' : 'search'}
              </span>
              <input ref={searchRef} type="text" value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Scan barcode or enter SKU / Product ID…"
                className="input pl-10 w-full font-mono text-[13px]" />
              {search && (
                <button onClick={() => { setSearch(''); searchRef.current?.focus(); }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface">
                  <span className="material-symbols-outlined text-[13px]">close</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowScannerModal(true)}
              className="btn-secondary flex items-center gap-1.5 px-3 py-2 text-[13px] font-bold rounded-xl shrink-0 h-11 border border-line hover:border-primary/40 transition-all active:scale-95 shadow-sm"
              title="Emulate Barcode Scanner with sound"
            >
              <span className="material-symbols-outlined text-primary text-lg">barcode_scanner</span>
              <span className="hidden sm:inline">Simulate Scanner</span>
            </button>
          </div>

          {/* Scan feedback banner */}
          {lastScanned && (
            <div className={`absolute left-1/2 -translate-x-1/2 top-[4.5rem] z-50 flex items-center gap-[10px] px-[16px] py-[10px] rounded-2xl shadow-overlay animate-scale-in text-[13px] font-semibold
              ${lastScanned.status === 'added'       ? 'bg-emerald-600 text-white'
              : lastScanned.status === 'out_of_stock' ? 'bg-amber-500 text-white'
              : 'bg-error text-white'}`}>
              <span className="material-symbols-outlined icon-fill" style={{fontSize:'18px'}}>
                {lastScanned.status === 'added' ? 'check_circle' : lastScanned.status === 'out_of_stock' ? 'inventory_2' : 'error'}
              </span>
              <span>
                {lastScanned.status === 'added'
                  ? `✓ ${lastScanned.name} added`
                  : lastScanned.status === 'out_of_stock'
                  ? `${lastScanned.name} — out of stock`
                  : `Not found: ${lastScanned.name}`}
              </span>
              {lastScanned.status === 'added' && lastScanned.matchedBy && (
                <span className="text-[13px] opacity-70 font-normal ml-[2px]">via {lastScanned.matchedBy}</span>
              )}
            </div>
          )}

          <div className="flex items-center gap-sm ml-lg">
            <span className="hidden lg:block text-body-sm text-on-surface-variant">{user?.name} · {user?.branch}</span>
            <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-bold text-[13px]">{user?.name?.[0]}</div>
          </div>
        </header>
        <SubscriptionNotice />

        <div className="flex-1 flex overflow-hidden px-4 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-4 gap-4">
          {/* LEFT: Products */}
          <section className="flex-[2.5] flex flex-col gap-3 overflow-hidden">
            {/* Category filters + favourites toggle */}
            <div className="flex gap-sm overflow-x-auto pb-1 no-scrollbar items-center">
              <button onClick={() => setShowFavsOnly(v => !v)}
                title="F3 — Toggle favourites"
                className={`px-lg py-sm rounded-full text-body-sm whitespace-nowrap font-medium transition-all flex items-center gap-[4px] flex-shrink-0
                  ${showFavsOnly ? 'bg-amber-500 text-white shadow-md' : 'bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary'}`}>
                <span className="material-symbols-outlined icon-fill" style={{fontSize: '16px'}}>star</span>
                Favourites {favIds.length > 0 && `(${favIds.length})`}
              </button>
              <div className="w-px h-5 bg-black/[0.10] flex-shrink-0" />
              {categoryFilters.map(c => (
                <button key={c} onClick={() => { setCategory(c); setShowFavsOnly(false); }}
                className={`px-lg py-sm rounded-full text-body-sm whitespace-nowrap font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  effectiveCategory === c && !showFavsOnly
                    ? 'bg-primary shadow-md'
                    : 'bg-surface-container-high text-on-surface-variant hover:bg-primary'
                }`}
                style={effectiveCategory === c && !showFavsOnly
                  ? { backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)' }
                  : undefined}
                onMouseEnter={e => {
                  if (!(effectiveCategory === c && !showFavsOnly)) {
                    e.currentTarget.style.backgroundColor = 'var(--color-primary)';
                    e.currentTarget.style.color = 'var(--color-on-primary)';
                  }
                }}
                onMouseLeave={e => {
                  if (!(effectiveCategory === c && !showFavsOnly)) {
                    e.currentTarget.style.backgroundColor = '';
                    e.currentTarget.style.color = '';
                  }
                }}>
                  {c}
                </button>
              ))}
            </div>

            {/* Keyboard shortcuts hint */}
            <div className="flex items-center gap-[12px] text-[13px] text-on-surface-variant/40 flex-wrap">
              {[['F1','Search'],['F2','Hold Sale'],['F3','Favourites'],['F10','Checkout'],['Esc','Close']].map(([k,l])=>(
                <span key={k} className="flex items-center gap-[4px]">
                  <kbd className="px-[5px] py-[1px] rounded border border-black/[0.10] bg-surface-container-low font-mono text-[13px]">{k}</kbd>
                  {l}
                </span>
              ))}
            </div>

            {/* Product grid — scrollable */}
            <div className="flex-1 overflow-y-auto min-h-0 pr-1">
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-md pb-4">
                {loading ? Array(8).fill(0).map((_, i) => (
                  <div key={i} className="rounded-xl bg-surface-container-high h-52 animate-pulse" />
                )) : (showFavsOnly ? products.filter(p => favIds.includes(p._id)) : products).map(p => (
                  <div key={p._id}
                    onClick={() => handleProductSelect(p)}
                    className={`card flex flex-col overflow-hidden cursor-pointer active:scale-95 group relative ${p.stock === 0 ? 'opacity-60' : ''}`}>
                    {/* Star button */}
                    <button
                      onClick={e => { e.stopPropagation(); toggleFav(p._id); }}
                      title={favIds.includes(p._id) ? 'Remove from favourites' : 'Add to favourites'}
                      className="absolute top-[6px] right-[6px] z-10 w-7 h-7 rounded-full bg-surface/80 backdrop-blur-sm flex items-center justify-center shadow-sm hover:bg-surface transition-all">
                      <span className={`material-symbols-outlined text-[13px] ${favIds.includes(p._id) ? 'icon-fill text-amber-500' : 'text-on-surface-variant/50'}`}
                        style={{fontSize:'16px'}}>star</span>
                    </button>
                    <div className="relative h-36 overflow-hidden bg-surface-container">
                      {p.image ? (
                        <img src={cloudinaryCard(p.image, 400)} alt={p.name} loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <span className="material-symbols-outlined text-5xl text-outline/30">inventory_2</span>
                        </div>
                      )}
                      {p.requiresPrescription && (
                        <span className="absolute top-[6px] left-[6px] z-10 rounded-md bg-blue-600 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-white">Rx</span>
                      )}
                      {p.ageRestricted && (
                        <span className={`absolute left-[6px] z-10 rounded-md bg-amber-500 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-white ${p.requiresPrescription ? 'top-[28px]' : 'top-[6px]'}`}>18+</span>
                      )}
                      {p.stock === 0 && (
                        <div className="absolute inset-0 bg-surface-dim/80 flex items-center justify-center">
                          <span className="badge-red">Out of Stock</span>
                        </div>
                      )}
                      {p.stock > 0 && p.stock <= p.reorderLevel && (
                        <div className="absolute top-sm right-sm"><span className="badge-amber">Low Stock</span></div>
                      )}
                    </div>
                    <div className="p-md flex flex-col flex-1">
                      <div className="flex items-center justify-between gap-1 mb-unit">
                        <p className="text-[13px] text-on-surface-variant uppercase tracking-wider">{p.category}</p>
                        <div className="flex items-center gap-1">
                          {serialsEnabled && p.trackSerials === true && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-primary">SN</span>
                          )}
                          {variantsEnabled && p.hasVariants === true && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-primary">VAR</span>
                          )}
                        </div>
                      </div>
                      <h3 className="text-body-sm font-semibold text-on-surface line-clamp-1 mb-auto">{p.name}</h3>
                      <div className="mt-sm flex items-center justify-between">
                        <p className="font-mono tabular-nums text-primary font-bold">{fmt(p.price)}</p>
                        <span className="material-symbols-outlined text-primary-fixed-dim group-hover:text-primary transition-colors">add_circle</span>
                      </div>
                    </div>
                  </div>
                ))}
                {!loading && (showFavsOnly ? products.filter(p => favIds.includes(p._id)) : products).length === 0 && (
                  <div className="col-span-4 py-xl text-center text-on-surface-variant text-body-sm">
                    <span className="material-symbols-outlined text-5xl block mb-sm">{showFavsOnly ? 'star' : 'search_off'}</span>
                    {showFavsOnly ? 'No favourite products yet. Hover a product and click ★ to add.' : 'No products found'}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* RIGHT: Cart */}
          <aside className="w-80 xl:w-96 flex-shrink-0 flex flex-col overflow-hidden rounded-2xl border border-line shadow-card"
            style={{ background: 'var(--color-surface)' }}>
            {/* Cart header */}
            <div className="px-4 py-3.5 border-b border-line/70 flex justify-between items-center flex-shrink-0"
              style={{ background: 'var(--color-surface-low)' }}>
              <div>
                <h2 className="text-title-md font-bold text-primary">Current Cart</h2>
                <p className="text-[13px] text-on-surface-variant mt-0.5">{items.length} item{items.length !== 1 ? 's' : ''}</p>
              </div>
              <div className="flex items-center gap-xs">
                {/* Hold current sale button */}
                <button 
                  onClick={() => {
                    if (items.length === 0) return toast.error('Cart is empty');
                    const name = prompt('Enter customer name / reference for this held cart:');
                    if (name === null) return; // cancelled
                    holdCurrentSale(name || 'Walk-in');
                    toast.success('Sale held successfully');
                  }} 
                  disabled={items.length === 0}
                  title="Hold current sale"
                  className="p-2 text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-all rounded-lg disabled:opacity-50">
                  <span className="material-symbols-outlined text-xl">pause_circle</span>
                </button>
                {/* Held sales list toggle */}
                <button 
                  onClick={() => setShowHeldSalesDrawer(true)} 
                  title="Held sales"
                  className="p-2 text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-all rounded-lg relative">
                  <span className="material-symbols-outlined text-xl">bookmark_manager</span>
                  {heldSales.length > 0 && (
                    <span className="absolute -top-1 -right-1 bg-error text-white font-bold text-[12px] w-4 h-4 rounded-full flex items-center justify-center animate-pulse">
                      {heldSales.length}
                    </span>
                  )}
                </button>
                {/* Clear cart */}
                <button onClick={() => clearCart()} title="Clear cart"
                  className="p-2 text-on-surface-variant hover:text-error hover:bg-error-container/20 transition-all rounded-lg">
                  <span className="material-symbols-outlined text-xl">delete_sweep</span>
                </button>
              </div>
            </div>

            {/* Customer Search & Loyalty Section */}
            <div className="px-4 py-3 border-b border-line/70 flex-shrink-0 flex flex-col gap-2"
              style={{ background: 'var(--color-surface-low)' }}>
              {!selectedCustomer ? (
                <div className="relative">
                  <div className="flex gap-xs">
                    <div className="relative flex-1">
                      <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-outline text-[13px]">person_search</span>
                      <input
                        type="text"
                        placeholder="Link customer..."
                        value={customerSearch}
                        onChange={e => setCustomerSearch(e.target.value)}
                        className="input pl-8 text-[13px] h-8"
                      />
                      {customerSearch && (
                        <button
                          onClick={() => setCustomerSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface"
                        >
                          <span className="material-symbols-outlined text-[13px]">close</span>
                        </button>
                      )}
                    </div>
                    <button
                      onClick={() => setShowAddCustomerModal(true)}
                      title="Add new customer"
                      className="p-1.5 bg-primary/10 text-primary hover:bg-primary/20 rounded-lg flex items-center justify-center"
                    >
                      <span className="material-symbols-outlined text-[13px] font-bold">person_add</span>
                    </button>
                  </div>

                  {/* Customer search results dropdown */}
                  {customerSearch && (
                    <div className="absolute left-0 right-0 mt-1 bg-surface border border-outline-variant rounded-lg shadow-overlay max-h-40 overflow-y-auto z-50">
                      {filteredCustomers.length > 0 ? (
                        filteredCustomers.map(c => (
                          <div
                            key={c._id}
                            onClick={() => {
                              selectCustomer(c);
                              setCustomerSearch('');
                            }}
                            className="px-3 py-2 hover:bg-surface-container-high cursor-pointer flex justify-between items-center border-b border-outline-variant/30 last:border-0"
                          >
                            <div>
                              <p className="text-[13px] font-semibold text-on-surface">{c.name}</p>
                              <p className="text-[13px] text-on-surface-variant font-mono">{c.phone}</p>
                            </div>
                            <span className={`text-[13px] px-2 py-0.5 rounded font-bold ${
                              c.tier === 'Platinum' ? 'bg-purple-100 text-purple-800' :
                              c.tier === 'Gold' ? 'bg-amber-100 text-amber-800' :
                              c.tier === 'Silver' ? 'bg-blue-100 text-blue-800' :
                              'bg-gray-100 text-gray-800'
                            }`}>{c.tier} ({c.loyaltyPoints} pts)</span>
                          </div>
                        ))
                      ) : (
                        <div className="p-3 text-center text-[13px] text-on-surface-variant">
                          No customer found. <span className="text-primary font-bold cursor-pointer hover:underline" onClick={() => { setShowAddCustomerModal(true); setCustomerSearch(''); }}>Register New</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-xs p-md bg-surface border border-outline-variant rounded-xl animate-fade-in relative">
                  <button
                    onClick={() => {
                      setSelectedCustomer(null);
                      setAgeIdentity({ dateOfBirth: '', nationalId: '' });
                      setPointsRedemptionApplied(false);
                    }}
                    className="absolute top-2 right-2 text-outline hover:text-error p-unit"
                  >
                    <span className="material-symbols-outlined text-base">close</span>
                  </button>
                  
                  <div className="flex items-center gap-xs">
                    <span className="material-symbols-outlined text-primary text-base">account_circle</span>
                    <span className="text-[13px] font-bold text-on-surface truncate pr-6">{selectedCustomer.name}</span>
                  </div>
                  
                  <div className="flex justify-between items-center text-[13px] text-on-surface-variant font-mono mt-unit">
                    <span>{selectedCustomer.phone}</span>
                    <span className={`px-1.5 py-0.5 rounded font-bold ${
                      selectedCustomer.tier === 'Platinum' ? 'bg-purple-100 text-purple-800' :
                      selectedCustomer.tier === 'Gold' ? 'bg-amber-100 text-amber-800' :
                      selectedCustomer.tier === 'Silver' ? 'bg-blue-100 text-blue-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>{selectedCustomer.tier}</span>
                  </div>

                  {selectedCustomer.loyaltyPoints > 0 ? (
                    <label className="flex items-center gap-sm mt-xs pt-xs border-t border-outline-variant/30 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pointsRedemptionApplied}
                        onChange={e => setPointsRedemptionApplied(e.target.checked)}
                        className="rounded border-outline text-primary focus:ring-primary/20"
                      />
                      <span className="text-[13px] text-on-surface-variant font-medium">
                        Redeem {Math.min(selectedCustomer.loyaltyPoints, Math.floor(grossBeforePoints))} points (Save {fmt(Math.min(selectedCustomer.loyaltyPoints, Math.floor(grossBeforePoints)))})
                      </span>
                    </label>
                  ) : (
                    <div className="text-[13px] text-primary font-medium mt-xs pt-xs border-t border-outline-variant/30">
                      Will earn {Math.floor(finalGrandTotal / 10)} loyalty points
                    </div>
                  )}

                  {hasAgeRestrictedItems && (
                    <div
                      data-testid="cart-age-status"
                      className={`mt-xs rounded-lg px-2 py-1.5 text-[13px] font-medium ${
                        ageVerificationIssue
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {ageVerificationIssue
                        ? ageVerificationIssue
                        : `Verified: age ${selectedCustomerAge} · DOB and national ID on file`}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Items — scrollable area */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 min-h-0">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-on-surface-variant gap-3 py-12">
                  <span className="material-symbols-outlined text-5xl opacity-25">shopping_cart</span>
                  <p className="text-[13px] font-medium">Cart is empty</p>
                  <p className="text-[13px] text-center opacity-60 max-w-[160px]">Click a product to add it here</p>
                </div>
              ) : items.map(item => {
                const { unitPrice: cartUnitPrice, tier: cartWholesaleTier } = wholesaleUnitPrice(item, wholesaleEnabled);
                const bulkLine = isBulkLine(item);
                const maxQty = maxSellableQuantity(item);
                const atMax = enforceStock && item.quantity >= maxQty - 1e-9;
                return (
                <div key={item._id} className="flex items-center gap-3 p-2 rounded-xl hover:bg-surface-container-low transition-colors group animate-fade-in">
                  {/* Thumbnail */}
                  <div className="h-11 w-11 rounded-lg bg-surface-container overflow-hidden border border-outline-variant flex-shrink-0">
                    {item.image
                      ? <img src={cloudinaryThumb(item.image, 96)} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      : <div className="h-full w-full flex items-center justify-center">
                          <span className="material-symbols-outlined text-outline text-base">inventory_2</span>
                        </div>
                    }
                  </div>
                  {/* Name + price */}
                  <div className="flex-1 min-w-0">
                    <h4 className="text-[13px] font-semibold text-on-surface truncate leading-tight">{item.name}</h4>
                    {item.variantLabel && (
                      <p className="text-[12px] text-muted truncate leading-tight">{item.variantLabel}</p>
                    )}
                    <div className="flex items-center gap-[6px] mt-0.5">
                      <p className="text-[13px] text-on-surface-variant font-mono tabular-nums">
                        {fmt(cartUnitPrice)}{bulkLine && item.bulkUnitName ? ` / ${item.bulkUnitName}` : ''}
                      </p>
                      {cartWholesaleTier && (
                        <>
                          <span className="text-[12px] text-outline font-mono tabular-nums line-through">{fmt(item.price)}</span>
                          <span
                            data-testid="wholesale-tier-badge"
                            className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-700 bg-emerald-50 px-1.5 py-[1px] rounded-full"
                          >
                            {cartWholesaleTier.minQuantity}+ wholesale
                          </span>
                        </>
                      )}
                      {item.variantId && (
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-primary bg-primary/10 px-1.5 py-[1px] rounded-full">VAR</span>
                      )}
                      {item.requiresPrescription && (
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-blue-700 bg-blue-50 px-1.5 py-[1px] rounded-full">Rx</span>
                      )}
                      {item.ageRestricted && (
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-amber-700 bg-amber-50 px-1.5 py-[1px] rounded-full">18+</span>
                      )}
                      {serialsEnabled && item.trackSerials === true && (
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-primary bg-primary/10 px-1.5 py-[1px] rounded-full">SN</span>
                      )}
                      {bulkLine && (
                        <span
                          data-testid="bulk-unit-badge"
                          className="text-[11px] font-extrabold uppercase tracking-wide text-primary bg-primary/10 px-1.5 py-[1px] rounded-full"
                        >
                          {item.bulkIsPack ? item.bulkUnitName : 'BULK'}
                        </span>
                      )}
                      {atMax && (
                        <span className="text-[13px] font-bold text-amber-600 bg-amber-50 px-[5px] py-[1px] rounded-full">Max</span>
                      )}
                    </div>
                    {bulkLine && item.bulkIsPack && (
                      <p data-testid="bulk-base-qty" className="text-[12px] text-muted leading-tight">
                        = {formatBulkQuantity(lineBaseQuantity(item))} {item.bulkBaseUnit} stock
                      </p>
                    )}
                  </div>
                  {/* Qty controls */}
                  <div className="flex items-center gap-1 bg-surface-container rounded-lg p-1 flex-shrink-0">
                    <button
                      onClick={() => item.quantity > 1 ? updateQty(item._id, round2(item.quantity - 1)) : removeItem(item._id)}
                      className="w-6 h-6 flex items-center justify-center rounded-md bg-surface text-primary hover:bg-primary hover:text-on-primary transition-all text-[13px] font-bold leading-none">
                      −
                    </button>
                    {bulkLine && !item.bulkIsPack ? (
                      <input
                        aria-label={`Quantity in ${item.bulkUnitName} for ${item.name}`}
                        type="number"
                        step="any"
                        min="0.001"
                        inputMode="decimal"
                        value={qtyDrafts[item._id] ?? item.quantity}
                        onChange={e => handleQtyInput(item, e.target.value)}
                        onBlur={() => clearQtyDraft(item._id)}
                        className="w-12 bg-surface text-center text-[13px] font-bold tabular-nums text-on-surface rounded-md focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    ) : (
                      <span className="min-w-6 px-1 text-center text-[13px] font-bold tabular-nums text-on-surface leading-none">
                        {item.quantity}
                        {bulkLine && item.bulkUnitName && (
                          <span className="block text-[11px] font-medium text-muted leading-tight">{item.bulkUnitName}</span>
                        )}
                      </span>
                    )}
                    <button
                      onClick={() => updateQty(item._id, item.quantity + 1)}
                      disabled={atMax}
                      title={atMax ? `Max stock: ${formatBulkQuantity(maxQty)}${item.bulkUnitName ? ` ${item.bulkUnitName}` : ''}` : ''}
                      className="w-6 h-6 flex items-center justify-center rounded-md bg-surface text-primary hover:bg-primary hover:text-on-primary transition-all text-[13px] font-bold leading-none disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-surface disabled:hover:text-primary">
                      +
                    </button>
                  </div>
                  {/* Line total */}
                  <p className="text-[13px] font-mono tabular-nums font-bold text-primary w-20 text-right flex-shrink-0">
                    {fmt(round2(cartUnitPrice * item.quantity))}
                  </p>
                </div>
                );
              })}
            </div>

            {/* Footer: totals + payment — fixed, never scrolls */}
            <div className="flex-shrink-0 border-t border-line/70" style={{ background: 'var(--color-surface-low)' }}>
              {/* Discount input */}
              <div className="px-4 pt-3 pb-2">
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline" style={{fontSize:'16px'}}>percent</span>
                  <input
                    type="number" min="0" value={discount || ''}
                    onChange={e => setDiscount(Number(e.target.value))}
                    disabled={settings?.allowDiscounts === false}
                    placeholder={settings?.allowDiscounts === false ? 'Discounts disabled' : 'Discount (KES)'}
                    className="input pl-9 text-[13px] tabular-nums h-9 disabled:opacity-50" />
                </div>
              </div>

              {/* Totals — compact, fixed rows */}
              <div className="px-4 pb-2 space-y-[5px]">
                {settings?.vatEnabled !== false && (
                  <div className="flex justify-between text-[13px] text-on-surface-variant">
                    <span>VAT ({vatRate}%)</span>
                    <span className="font-mono tabular-nums font-medium">{fmt(vatAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[13px] text-on-surface-variant">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums font-medium">{fmt(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-[13px] text-tertiary">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums font-medium">− {fmt(discount)}</span>
                  </div>
                )}
                {maxPointsToRedeem > 0 && (
                  <div className="flex justify-between text-[13px] text-purple-600 font-bold">
                    <span>Points Redeemed</span>
                    <span className="font-mono tabular-nums font-medium">− {fmt(maxPointsToRedeem)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-[6px] border-t border-outline-variant">
                  <span className="font-bold text-on-surface text-[13px]">Grand Total</span>
                  <span className="font-mono tabular-nums text-primary text-[14px] font-bold">{fmt(finalGrandTotal)}</span>
                </div>
              </div>

              {/* Checkout / Proceed button */}
              <div className="px-4 pb-4 pt-2">
                <button
                  onClick={() => {
                    if (items.length === 0) return toast.error('Cart is empty');
                    if (customerRequired && !selectedCustomer) return toast.error('Select or register a customer for this sale.');
                    if (hasAgeRestrictedItems && !selectedCustomer) {
                      return toast.error('Select or register a customer to verify age for age-restricted items.');
                    }
                    // auto-select first enabled payment method
                    if (enabledMethods.length > 0) setActivePaymentMethod(enabledMethods[0].id);
                    setSaleError('');
                    setPaymentModal(true);
                  }}
                  disabled={items.length === 0}
                  className="w-full flex items-center justify-center gap-2 py-3.5 bg-primary text-on-primary rounded-xl shadow-md hover:brightness-110 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
                >
                  <span className="material-symbols-outlined text-lg">shopping_cart_checkout</span>
                  <span className="font-bold uppercase tracking-wider text-[13px]">Proceed to Payment</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
      )}

      {/* Checkout & Payment Modal */}
      {paymentModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="rounded-2xl shadow-overlay w-full max-w-2xl animate-fade-in flex flex-col overflow-hidden max-h-[90vh]"
            style={{ background: 'var(--color-surface)' }}>
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-line/70 flex justify-between items-center"
              style={{ background: 'var(--color-surface-low)' }}>
              <div className="flex items-center gap-sm">
                <span className="material-symbols-outlined text-primary text-2xl">shopping_cart_checkout</span>
                <div>
                  <h3 className="text-title-md font-bold text-on-surface">Checkout & Payment</h3>
                  <p className="text-[13px] text-on-surface-variant">
                    {selectedCustomer ? `Customer: ${selectedCustomer.name} · ` : ''}Total Due: <strong className="text-primary font-mono tabular-nums">{fmt(finalGrandTotal)}</strong>
                  </p>
                </div>
              </div>
              <button onClick={() => {
                setPaymentModal(false);
              }} className="text-outline hover:text-primary p-sm">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Modal Content - Two Column Layout */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
              {/* Left Column: Navigation Tabs */}
              <div className="w-full md:w-[155px] flex-shrink-0 border-b md:border-b-0 md:border-r border-line/70 flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-x-visible no-scrollbar p-2"
                style={{ background: 'var(--color-surface-low)' }}>
                {enabledMethods.map(method => (
                  <button
                    key={method.id}
                    type="button"
                    onClick={() => {
                      setSaleError('');
                      setActivePaymentMethod(method.id);
                    }}
                    className={`flex items-center gap-[8px] px-[12px] py-[10px] rounded-xl text-[13px] font-semibold whitespace-nowrap transition-all w-full flex-shrink-0
                      ${activePaymentMethod === method.id
                        ? 'bg-primary text-on-primary shadow-sm'
                        : 'text-on-surface-variant hover:bg-primary hover:text-on-primary'}`}
                  >
                    <span className="material-symbols-outlined flex-shrink-0" style={{
                      fontSize: '18px',
                      fontVariationSettings: activePaymentMethod === method.id ? "'FILL' 1" : "'FILL' 0",
                    }}>{method.icon}</span>
                    <span>{method.label}</span>
                  </button>
                ))}
                {enabledMethods.length === 0 && (
                  <p className="text-[13px] text-on-surface-variant/60 p-[12px] text-center">
                    No payment methods enabled. Check Settings → Payment Gateways.
                  </p>
                )}
              </div>

              {/* Right Column: Active Form Content */}
              <div className="flex-1 flex flex-col overflow-hidden min-h-0">
                {/* Scrollable content area */}
                <div className="flex-1 overflow-y-auto p-lg">
                  {hasAgeRestrictedItems && (
                    <div data-testid="age-verification-card" className="mb-3 rounded-xl border border-line bg-surface-low p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-[13px] font-bold text-ink">Age verification ({MIN_AGE_YEARS}+)</h4>
                          <p className="mt-0.5 text-[13px] text-muted">
                            Restricted items: {ageRestrictedItemNames}
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-amber-700 ring-1 ring-inset ring-amber-500/20">
                          18+ required
                        </span>
                      </div>
                      {!selectedCustomer ? (
                        <>
                          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-800">
                            Select or register a customer and confirm their date of birth and national ID before selling age-restricted items.
                          </p>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <select
                              aria-label="Select customer for age verification"
                              value=""
                              onChange={e => {
                                const customer = customers.find(c => c._id === e.target.value);
                                if (customer) selectCustomer(customer);
                              }}
                              className="input flex-1"
                            >
                              <option value="" disabled>Select a customer…</option>
                              {customers.map(c => (
                                <option key={c._id} value={c._id}>{c.name} — {c.phone}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => setShowAddCustomerModal(true)}
                              className="btn-secondary justify-center sm:w-auto"
                            >
                              Register new customer
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[13px] text-on-surface-variant">
                            Customer: <span className="font-semibold text-on-surface">{selectedCustomer.name}</span>
                            {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label htmlFor="age-date-of-birth" className="label">Date of birth</label>
                              <input
                                id="age-date-of-birth"
                                type="date"
                                value={ageIdentity.dateOfBirth}
                                onChange={e => setAgeIdentity(p => ({ ...p, dateOfBirth: e.target.value }))}
                                className="input tabular-nums"
                              />
                            </div>
                            <div>
                              <label htmlFor="age-national-id" className="label">National ID</label>
                              <input
                                id="age-national-id"
                                value={ageIdentity.nationalId}
                                onChange={e => setAgeIdentity(p => ({ ...p, nationalId: e.target.value }))}
                                className="input font-mono"
                                placeholder="e.g. 12345678"
                              />
                            </div>
                          </div>
                          <p
                            data-testid="age-verification-status"
                            className={`rounded-lg px-3 py-2 text-[13px] font-semibold ${
                              ageVerificationIssue
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {ageVerificationIssue
                              ? ageVerificationIssue
                              : `Age ${selectedCustomerAge} · Verified for 18+ sale`}
                          </p>
                          <p className="text-[12px] text-muted">
                            Age is calculated from date of birth as of today (East Africa Time). Details are saved to the customer and recorded on the sale audit trail.
                          </p>
                        </>
                      )}
                    </div>
                  )}
                  {hasPrescriptionItems && (
                    <div className="mb-3 rounded-xl border border-line bg-surface-low p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-[13px] font-bold text-ink">Prescription details</h4>
                          <p className="mt-0.5 text-[13px] text-muted">
                            Required to dispense: {prescriptionItemNames}
                          </p>
                        </div>
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[12px] font-bold text-blue-700 ring-1 ring-inset ring-blue-500/20">
                          Rx required
                        </span>
                      </div>
                      {!canDispense && (
                        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-800">
                          Your role cannot dispense prescription medicines. Ask a pharmacist to complete this sale.
                        </p>
                      )}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label htmlFor="rx-patient-name" className="label">Patient name</label>
                          <input
                            id="rx-patient-name"
                            value={prescription.patientName}
                            onChange={updatePrescription('patientName')}
                            className="input"
                            placeholder="Full name"
                          />
                        </div>
                        <div>
                          <label htmlFor="rx-prescriber-name" className="label">Prescriber</label>
                          <input
                            id="rx-prescriber-name"
                            value={prescription.prescriberName}
                            onChange={updatePrescription('prescriberName')}
                            className="input"
                            placeholder="Doctor / clinic"
                          />
                        </div>
                        <div>
                          <label htmlFor="rx-prescription-number" className="label">Prescription number</label>
                          <input
                            id="rx-prescription-number"
                            value={prescription.prescriptionNumber}
                            onChange={updatePrescription('prescriptionNumber')}
                            className="input"
                            placeholder="e.g. RX-1042"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="rx-prescription-notes" className="label">Notes (optional)</label>
                        <input
                          id="rx-prescription-notes"
                          value={prescription.notes}
                          onChange={updatePrescription('notes')}
                          className="input"
                          placeholder="Dosage instructions or pharmacist notes"
                        />
                      </div>
                    </div>
                  )}
                  {trackedSerialItems.length > 0 && (
                    <div data-testid="serial-capture-card" className="mb-3 rounded-xl border border-line bg-surface-low p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-[13px] font-bold text-ink">Serial / IMEI numbers</h4>
                          <p className="mt-0.5 text-[13px] text-muted">
                            Assign one registered in-stock serial to each unit being sold.
                          </p>
                        </div>
                        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[12px] font-bold text-primary ring-1 ring-inset ring-primary/20">
                          Serial tracked
                        </span>
                      </div>
                      {trackedSerialItems.map(item => {
                        const drafts = getSerialDrafts(item._id);
                        const issue = getSerialIssue(item);
                        return (
                          <div key={item._id} data-testid={`serial-item-${item._id}`} className="rounded-lg border border-line bg-surface p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="text-[13px] font-semibold text-ink">{item.name}</p>
                                <p className="text-[12px] text-muted">Qty {item.quantity} · {drafts.length}/{item.quantity} serial(s) added</p>
                              </div>
                              {issue ? (
                                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">Required</span>
                              ) : (
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">Ready</span>
                              )}
                            </div>
                            <div className="flex gap-2">
                              <input
                                id={`serial-input-${item._id}`}
                                aria-label={`Serial number for ${item.name}`}
                                value={serialInputs[item._id] || ''}
                                onChange={e => setSerialInputs(prev => ({ ...prev, [item._id]: e.target.value }))}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addSerialDraft(item);
                                  }
                                }}
                                placeholder="Scan or type serial / IMEI"
                                className="input flex-1 font-mono uppercase"
                              />
                              <button
                                type="button"
                                onClick={() => addSerialDraft(item)}
                                disabled={drafts.length >= item.quantity}
                                className="btn-secondary justify-center"
                              >
                                Add
                              </button>
                            </div>
                            {drafts.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {drafts.map(serial => (
                                  <span key={serial} className="inline-flex items-center gap-1 rounded-full bg-surface-container px-2 py-0.5 font-mono text-[12px] font-semibold text-on-surface">
                                    {serial}
                                    <button
                                      type="button"
                                      onClick={() => removeSerialDraft(item._id, serial)}
                                      aria-label={`Remove ${serial}`}
                                      className="text-outline hover:text-red-600"
                                    >
                                      <span className="material-symbols-outlined text-[13px] leading-none">close</span>
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}
                            {issue && <p className="text-[12px] font-semibold text-amber-800">{issue}</p>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <PaymentMethodBody
                    activePaymentMethod={activePaymentMethod}
                    finalGrandTotal={finalGrandTotal}
                    selectedCustomer={selectedCustomer}
                    fmt={fmt}
                    mpesaStatus={mpesaStatus}
                    mpesaCountdown={mpesaCountdown}
                    mpesaPhone={mpesaPhone}
                    setMpesaPhone={setMpesaPhone}
                    mpesaLoading={mpesaLoading}
                    handleMpesa={handleMpesa}
                    resetMpesaState={resetMpesaState}
                    mpesaRef={mpesaRef}
                    mpesaSaleError={mpesaSaleError}
                    onRetryMpesaSale={handleRetryMpesaSale}
                    completingLoading={completingLoading}
                    cashReceived={cashReceived}
                    setCashReceived={setCashReceived}
                    splitCash={splitCash}
                    setSplitCash={setSplitCash}
                    splitCard={splitCard}
                    setSplitCard={setSplitCard}
                    splitMpesa={splitMpesa}
                    setSplitMpesa={setSplitMpesa}
                    splitMpesaPaid={splitMpesaPaid}
                    splitMpesaStatus={splitMpesaStatus}
                    splitMpesaCountdown={splitMpesaCountdown}
                    splitMpesaPhone={splitMpesaPhone}
                    setSplitMpesaPhone={setSplitMpesaPhone}
                    splitMpesaLoading={splitMpesaLoading}
                    handleSplitMpesa={handleSplitMpesa}
                    handleSplitMpesaCancel={handleSplitMpesaCancel}
                    resetSplitMpesaState={resetSplitMpesaState}
                    splitMpesaRef={splitMpesaRef}
                  />
                </div>{/* end scrollable content */}

                {/* Sale error banner above pay button area (no blind STK retry for M-Pesa) */}
                {saleError && (
                  <div className="flex-shrink-0 px-5 pt-3" style={{ background: 'var(--color-surface)' }}>
                    <ErrorBanner
                      message={saleError}
                      onDismiss={() => setSaleError('')}
                      onRetry={activePaymentMethod === 'mpesa' ? undefined : () => {
                        setSaleError('');
                        if (activePaymentMethod === 'split') handleCompleteSplitSale();
                        else completeSale(activePaymentMethod);
                      }}
                    />
                  </div>
                )}

                {/* Footer — fixed at bottom */}
                {activePaymentMethod !== 'mpesa' && (
                  <div className="flex-shrink-0 px-5 pb-5 pt-3 border-t border-line/60 flex gap-3"
                    style={{ background: 'var(--color-surface)' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentModal(false);
                      }}
                      className="btn-secondary flex-1 justify-center"
                    >
                      Cancel
                    </button>
                    {activePaymentMethod === 'split' ? (
                      <button
                        type="button"
                        onClick={handleCompleteSplitSale}
                        disabled={
                          completingLoading ||
                          Math.abs(Number(splitCash) + Number(splitCard) + Number(splitMpesa) - finalGrandTotal) > 0.05 ||
                          (splitMpesa > 0 && !splitMpesaPaid)
                        }
                        className="btn-primary flex-1 justify-center"
                      >
                        {completingLoading ? (
                          <span className="material-symbols-outlined animate-spin text-[13px]">progress_activity</span>
                        ) : (
                          'Complete Split Sale'
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (activePaymentMethod === 'cash' && Number(cashReceived) > 0 && Number(cashReceived) < finalGrandTotal) {
                            return toast.error('Received cash is less than total amount due');
                          }
                          completeSale(activePaymentMethod);
                        }}
                        disabled={
                          completingLoading
                          || (activePaymentMethod === 'cash' && Number(cashReceived) > 0 && Number(cashReceived) < finalGrandTotal)
                          || (activePaymentMethod === 'credit' && Boolean(creditSaleIssueMessage))
                        }
                        className="btn-primary flex-1 justify-center"
                      >
                        {completingLoading ? (
                          <span className="material-symbols-outlined animate-spin text-[13px]">progress_activity</span>
                        ) : (
                          'Complete Sale'
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>{/* end right column */}
            </div>
          </div>
        </div>
      )}

      {/* Variant picker modal */}
      <Modal
        open={Boolean(variantPicker)}
        onClose={() => setVariantPicker(null)}
        title={variantPicker ? `Select variant — ${variantPicker.product.name}` : 'Select variant'}
      >
        {variantPicker && (
          <div className="space-y-3">
            <input
              aria-label="Search variants"
              value={variantPicker.search}
              onChange={e => setVariantPicker(prev => (prev ? { ...prev, search: e.target.value } : prev))}
              placeholder="Search size, colour, style or SKU"
              className="input"
            />
            {variantPicker.loading ? (
              <p className="py-6 text-center text-[13px] text-muted">Loading variants…</p>
            ) : pickerVariants.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted">
                {variantPicker.variants.length === 0
                  ? 'No variants available for this product.'
                  : 'No variants match your search.'}
              </p>
            ) : (
              <div className="max-h-[60vh] space-y-2 overflow-y-auto">
                {pickerVariants.map(variant => {
                  const outOfStock = enforceStock && Number(variant.stock) <= 0;
                  return (
                    <button
                      key={variant._id}
                      type="button"
                      onClick={() => handleVariantSelect(variant)}
                      disabled={outOfStock}
                      aria-label={`Select ${variant.label}`}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-surface-low disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-ink">{variant.label}</span>
                        <span className="block truncate text-[12px] text-muted">
                          {variant.sku || 'No SKU'} · {outOfStock ? 'Out of stock' : `${Number(variant.stock) || 0} in stock`}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[13px] font-bold text-primary">{fmt(variant.price)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Bulk / fractional unit picker modal */}
      <Modal
        open={Boolean(bulkPicker)}
        onClose={() => setBulkPicker(null)}
        title={bulkPicker ? `Select selling unit — ${bulkPicker.product.name}` : 'Select selling unit'}
      >
        {bulkPicker && (() => {
          const product = bulkPicker.product;
          const stock = Number(product.stock) || 0;
          const baseUnit = String(product.unit || 'unit').trim() || 'unit';
          return (
            <div className="space-y-3">
              <div className="max-h-[60vh] space-y-2 overflow-y-auto">
                {bulkUnitOptions(product).map(unit => {
                  const maxQty = unit.isBase ? stock : Math.floor((stock + 1e-9) / unit.factor);
                  const outOfStock = enforceStock && maxQty < 1;
                  return (
                    <button
                      key={unit.isBase ? '__base' : unit.name}
                      type="button"
                      onClick={() => handleBulkSelect(unit)}
                      disabled={outOfStock}
                      aria-label={`Select ${unit.isBase ? baseUnit : unit.name}`}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-surface-low disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-ink">
                          {unit.isBase ? `${baseUnit} (base unit)` : unit.name}
                        </span>
                        <span className="block truncate text-[12px] text-muted">
                          {unit.isBase
                            ? 'Sell any quantity, including fractions'
                            : `1 ${unit.name} = ${formatBulkQuantity(unit.factor)} ${unit.baseUnit}`}
                          {' · '}
                          {outOfStock
                            ? 'Out of stock'
                            : `${formatBulkQuantity(maxQty)} ${unit.isBase ? baseUnit : unit.name} available`}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[13px] font-bold text-primary">
                        {fmt(unit.price)}{unit.isBase ? '' : ` / ${unit.name}`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-muted">
                Stock is tracked in {baseUnit}. Pack sales deduct {baseUnit} stock by the unit factor.
              </p>
            </div>
          );
        })()}
      </Modal>

      {/* Quick Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleAddCustomer} className="rounded-2xl shadow-overlay w-full max-w-sm p-6 animate-fade-in space-y-4"
            style={{ background: 'var(--color-surface)' }}>
            <div className="flex items-center justify-between">
              <h3 className="text-title-md font-bold text-on-surface">Register Customer</h3>
              <button type="button" onClick={() => setShowAddCustomerModal(false)} className="text-outline hover:text-primary p-sm">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div>
              <label className="label">Customer Name</label>
              <input type="text" required value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)}
                placeholder="John Doe" className="input" />
            </div>
            <div>
              <label className="label">Phone Number</label>
              <input type="tel" required value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)}
                placeholder="0712345678" className="input" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Date of birth{hasAgeRestrictedItems ? ' *' : ' (optional)'}</label>
                <input type="date" value={newCustomerDob} onChange={e => setNewCustomerDob(e.target.value)}
                  className="input tabular-nums" />
              </div>
              <div>
                <label className="label">National ID{hasAgeRestrictedItems ? ' *' : ' (optional)'}</label>
                <input value={newCustomerNationalId} onChange={e => setNewCustomerNationalId(e.target.value)}
                  placeholder="e.g. 12345678" className="input font-mono" />
              </div>
            </div>
            {hasAgeRestrictedItems && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-800">
                Age-restricted items in cart. Customer must be at least {MIN_AGE_YEARS} years old and provide date of birth and national ID.
              </p>
            )}
            <div className="flex gap-sm pt-sm">
              <button type="button" onClick={() => setShowAddCustomerModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
              <button type="submit" className="btn-primary flex-1 justify-center">Register</button>
            </div>
          </form>
        </div>
      )}

      {/* Held Sales Drawer / Modal */}
      {showHeldSalesDrawer && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="rounded-2xl shadow-overlay w-full max-w-md p-6 animate-fade-in flex flex-col max-h-[80vh]"
            style={{ background: 'var(--color-surface)' }}>
            <div className="flex items-center justify-between mb-lg border-b pb-md flex-shrink-0">
              <div className="flex items-center gap-sm">
                <span className="material-symbols-outlined text-primary text-2xl">bookmark_manager</span>
                <div>
                  <h3 className="text-title-md font-bold text-on-surface">Held Sales ({heldSales.length})</h3>
                  <p className="text-[13px] text-on-surface-variant">Parked sales queue</p>
                </div>
              </div>
              <button onClick={() => setShowHeldSalesDrawer(false)} className="text-outline hover:text-primary p-sm">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto space-y-md pr-1 min-h-0">
              {heldSales.length === 0 ? (
                <div className="py-xl text-center text-on-surface-variant text-body-sm">
                  <span className="material-symbols-outlined text-5xl block mb-sm opacity-35">bookmark_border</span>
                  No held sales in the queue
                </div>
              ) : (
                heldSales.map(sale => (
                  <div key={sale.id} className="p-md bg-surface-container-low border border-outline-variant rounded-xl flex flex-col gap-sm hover:border-primary/50 transition-all">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="text-[13px] font-bold text-on-surface">{sale.customerName}</h4>
                        <p className="text-[13px] text-on-surface-variant">{new Date(sale.createdAt).toLocaleString('en-KE')}</p>
                      </div>
                      <div className="flex gap-xs">
                        <button 
                          onClick={() => {
                            if (items.length > 0) {
                              if (!window.confirm('Current items in cart will be overwritten. Resume anyway?')) return;
                            }
                            resumeSale(sale.id);
                            setShowHeldSalesDrawer(false);
                            toast.success('Sale resumed');
                          }}
                          className="px-3 py-1.5 bg-primary text-on-primary rounded-lg text-[13px] font-bold flex items-center gap-xs hover:bg-primary-hover active:scale-95 transition-all">
                          <span className="material-symbols-outlined text-[13px]">play_arrow</span> Resume
                        </button>
                        <button 
                          onClick={() => {
                            if (window.confirm('Are you sure you want to delete this held sale?')) {
                              deleteHeldSale(sale.id);
                              toast.success('Held sale deleted');
                            }
                          }}
                          className="p-1.5 bg-error-container/10 text-error hover:bg-error-container/20 rounded-lg flex items-center justify-center active:scale-95 transition-all"
                          title="Delete held sale">
                          <span className="material-symbols-outlined text-[13px]">delete</span>
                        </button>
                      </div>
                    </div>
                    
                    <div className="border-t border-outline-variant/30 pt-xs">
                      <p className="text-[13px] font-medium text-on-surface-variant">Items:</p>
                      <div className="max-h-24 overflow-y-auto space-y-1 mt-1 pr-1">
                        {sale.items.map(item => (
                          <div key={item._id} className="flex justify-between text-[13px] font-mono tabular-nums text-on-surface-variant">
                            <span className="truncate max-w-[200px]">
                              {item.name} x{formatBulkQuantity(item.quantity)}{item.bulkUnitName ? ` ${item.bulkUnitName}` : ''}
                            </span>
                            <span>{fmt(round2(wholesaleUnitPrice(item, wholesaleEnabled).unitPrice * item.quantity))}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            
            <div className="pt-md border-t border-outline-variant mt-md flex-shrink-0">
              <button onClick={() => setShowHeldSalesDrawer(false)} className="btn-secondary w-full justify-center">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Printable Receipt Modal */}
      {completedSaleData && (
        <ReceiptModal
          completedSaleData={completedSaleData}
          settings={settings}
          onClose={() => setCompletedSaleData(null)}
          onPrint={handlePrint}
        />
      )}

      {/* Barcode Scanner Emulation Modal */}
      {showScannerModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div
            className="rounded-2xl shadow-2xl w-full max-w-lg p-6 animate-scale-in space-y-5 flex flex-col max-h-[90vh] overflow-hidden"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-line/70 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined icon-fill" style={{ fontSize: '20px' }}>barcode_scanner</span>
                </div>
                <div>
                  <h3 className="text-[13px] font-extrabold text-on-surface">Barcode Scanner Simulator</h3>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <p className="text-[13px] font-medium text-emerald-600">Web Audio Synthesizer Beep Active</p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setShowScannerModal(false); setSimulatedBarcode(''); }}
                className="btn-icon"
                aria-label="Close scanner modal"
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>close</span>
              </button>
            </div>

            {/* Manual input simulation */}
            <div className="space-y-3 flex-shrink-0">
              <label className="text-[13px] font-bold text-on-surface-variant uppercase tracking-wider block">
                Simulate Laser Scanner
              </label>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!simulatedBarcode) return;
                  await executeBarcodeScan(simulatedBarcode);
                  setSimulatedBarcode('');
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline" style={{ fontSize: '18px' }}>qr_code_scanner</span>
                  <input
                    type="text"
                    value={simulatedBarcode}
                    onChange={(e) => setSimulatedBarcode(e.target.value)}
                    placeholder="Enter or paste barcode / SKU..."
                    className="input pl-10 text-[13px] font-mono"
                    autoFocus
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary shrink-0 flex items-center gap-1.5 px-4 font-bold"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>volume_up</span>
                  Beep & Scan
                </button>
              </form>

              {/* Quick test buttons */}
              <div className="flex items-center gap-2 flex-wrap pt-1">
                <span className="text-[13px] font-semibold text-on-surface-variant/70">Test Sounds:</span>
                <button
                  type="button"
                  onClick={() => {
                    const validProduct = products.find(p => p.stock > 0 && (p.barcode || p.sku));
                    if (validProduct) {
                      executeBarcodeScan(validProduct.barcode || validProduct.sku);
                    } else {
                      playScanSound(true);
                      toast.success('Two-tone success beep played!');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg text-[13px] font-bold bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 transition-colors flex items-center gap-1"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>check_circle</span>
                  Valid Scan Sound
                </button>
                <button
                  type="button"
                  onClick={() => executeBarcodeScan('INVALID-CODE-999')}
                  className="px-2.5 py-1 rounded-lg text-[13px] font-bold bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 transition-colors flex items-center gap-1"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>error</span>
                  Invalid Scan Sound
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const oosProduct = products.find(p => p.stock === 0 && (p.barcode || p.sku));
                    if (oosProduct) {
                      executeBarcodeScan(oosProduct.barcode || oosProduct.sku);
                    } else {
                      playScanSound(false);
                      toast.error('Out of stock error buzz played!');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg text-[13px] font-bold bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 transition-colors flex items-center gap-1"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>inventory_2</span>
                  Out-of-Stock Sound
                </button>
              </div>
            </div>

            {/* Quick scan from current inventory */}
            <div className="flex-1 overflow-y-auto space-y-2 pt-2 border-t border-line/60 pr-1">
              <p className="text-[13px] font-extrabold uppercase tracking-wider text-on-surface-variant/60 mb-2">
                Click any product below to simulate immediate scan:
              </p>
              {products.length === 0 ? (
                <div className="text-center py-8 text-on-surface-variant/40 text-[13px]">No products loaded</div>
              ) : (
                products.map((p) => (
                  <div
                    key={p._id}
                    onClick={() => executeBarcodeScan(p.barcode || p.sku || p._id)}
                    className="flex items-center justify-between p-2.5 rounded-xl border border-line/60 hover:border-primary/50 hover:bg-surface-container-low/60 cursor-pointer transition-all active:scale-[0.98] group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-outline" style={{ fontSize: '18px' }}>inventory_2</span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-on-surface truncate group-hover:text-primary transition-colors">{p.name}</p>
                        <p className="text-[13px] font-mono text-on-surface-variant/70 mt-0.5 truncate">
                          Barcode: {p.barcode || p.sku || 'No code'} · Stock: {p.stock}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-[13px] font-bold text-primary">{fmt(p.price)}</span>
                      <button
                        type="button"
                        className="px-2.5 py-1 rounded-lg text-[13px] font-bold bg-primary text-on-primary shadow-sm flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>barcode_scanner</span>
                        Scan
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-line/60 flex justify-end">
              <button
                type="button"
                onClick={() => { setShowScannerModal(false); setSimulatedBarcode(''); }}
                className="btn-secondary px-5 py-2 text-[13px] font-bold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}




