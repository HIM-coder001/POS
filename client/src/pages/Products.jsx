import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import { ErrorBanner, Pagination } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { cloudinaryThumb, extractCloudinaryPublicId, resizeImageFile } from '../lib/image';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { isModuleEnabled, resolveUserPermissions } from '../config/industries';
import { getCategoryPresets } from '../config/categories';
import toast from 'react-hot-toast';

const PAGE_SIZE = 15;

const fmt = (n) => Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 });
const calcMargin = (sell, buy) => {
  if (!buy || buy === 0) return null;
  return Math.round(((sell - buy) / buy) * 100);
};

const CATEGORY_PREFIX_MAP = {
  beverages: 'BEV',
  bakery: 'BAK',
  dairy: 'DAI',
  electronics: 'ELE',
  fmcg: 'FMC',
  groceries: 'GRO',
  grains: 'GRA',
  snacks: 'SNA',
  household: 'HOU',
  cosmetics: 'COS',
  stationery: 'STA',
};

function getCategorySkuPrefix(category) {
  const raw = String(category || 'GEN').trim();
  const normalized = raw.toLowerCase();
  if (CATEGORY_PREFIX_MAP[normalized]) return CATEGORY_PREFIX_MAP[normalized];
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return 'GEN';
  return cleaned.length >= 3 ? cleaned.slice(0, 3) : cleaned.padEnd(3, 'X');
}

function getPreviewSku(category, sku) {
  const typedSku = String(sku || '').trim();
  if (typedSku) return typedSku.toUpperCase();
  return `${getCategorySkuPrefix(category)}-00001`;
}

const LOOKUP_BARCODE_RE = /^\d{8,14}$/;
const LOOKUP_STATUS_MESSAGES = {
  loading: 'Looking up product details…',
  found: 'Product details filled from Open Food Facts. Check them and add price and stock.',
  not_found: 'No product details found in Open Food Facts for this barcode. Enter them manually.',
  unavailable: 'Product lookup is unavailable right now. Enter the details manually.',
};
const LOOKUP_CATEGORY_ALIASES = {
  'food & drinks': ['groceries', 'dairy', 'beverages', 'bakery', 'grains', 'fmcg', 'snacks'],
  'bulk food': ['groceries', 'dairy', 'bakery', 'grains', 'fmcg', 'snacks'],
  'bulk beverages': ['beverages'],
  'household supplies': ['household'],
  'cleaning supplies': ['household'],
  'baby & kids': ['groceries', 'dairy', 'personal care'],
  'drinks': ['beverages'],
  'mixers & soft drinks': ['beverages'],
  'other': ['fmcg'],
};

function resolveLookupCategory(suggested, categoryNames) {
  const target = String(suggested || '').trim().toLowerCase();
  if (!target) return '';
  const options = (categoryNames || []).map(name => String(name || ''));
  const exact = options.find(name => name.trim().toLowerCase() === target);
  if (exact !== undefined) return exact;
  for (const name of options) {
    const aliases = LOOKUP_CATEGORY_ALIASES[name.trim().toLowerCase()];
    if (aliases && aliases.includes(target)) return name;
  }
  return '';
}

export default function Products() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canEdit = permissions.includes('products_edit');
  const canDelete = permissions.includes('products_delete');
  const canImport = canEdit || permissions.includes('inventory');
  const pharmacyEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'pharmacy');
  const ageVerificationEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'age_verification');
  const serialsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'serials');
  const variantsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'variants');
  const bulkUnitsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'bulk_units');
  const defaultCategories = useMemo(() => getCategoryPresets(settings?.businessType), [settings?.businessType]);
  const defaultCategory = defaultCategories[0];
  const [activeTab, setActiveTab] = useState('products');
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [cursors, setCursors] = useState([null]);
  const [cursorPos, setCursorPos] = useState(0);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const debouncedRef = useRef('');
  const [category, setCategory] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const exportingRef = useRef(false);
  const requestIdRef = useRef(0);
  const [showModal, setShowModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [scannerTarget, setScannerTarget] = useState('form');
  const [editProduct, setEditProduct] = useState(null);
  const [lookupStatus, setLookupStatus] = useState(null);
  const [selected, setSelected] = useState([]);
  const [form, setForm] = useState({
    name: '', sku: '', category: defaultCategory, price: '', costPrice: '',
    stock: '', reorderLevel: '10', barcode: '', unit: 'unit', brand: '',
    requiresPrescription: false, ageRestricted: false, trackSerials: false, warrantyMonths: '',
    bulkUnits: [],
  });

  // Categories tab state
  const [categories, setCategories] = useState([]);
  const [catLoading, setCatLoading] = useState(false);
  const [showCatModal, setShowCatModal] = useState(false);
  const [editCat, setEditCat] = useState(null);
  const [catForm, setCatForm] = useState({ name: '', description: '' });

  const [showImportModal, setShowImportModal] = useState(false);
  const [csvProducts, setCsvProducts] = useState([]);
  const [barcodeProduct, setBarcodeProduct] = useState(null);
  const barcodeCanvasRef = useRef(null);
  const stagedImageIdsRef = useRef([]);
  const lookupSeqRef = useRef(0);

  const currentCursor = cursors[cursorPos] || null;
  const resetPagination = useCallback(() => {
    setCursors([null]);
    setCursorPos(0);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = search.trim();
      if (debouncedRef.current === next) return;
      debouncedRef.current = next;
      setDebouncedSearch(next);
      setCursors([null]);
      setCursorPos(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchProducts = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      setLoading(true);
      const params = {
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
        ...(currentCursor ? { cursor: currentCursor } : { page: cursorPos + 1 }),
      };
      if (category) params.category = category;
      if (statusFilter) params.status = statusFilter;
      const { data } = await api.get('/products', { params });
      if (requestId !== requestIdRef.current) return;
      setProducts(data.products || []);
      setTotal(Number(data.total || 0));
      setNextCursor(data.nextCursor || null);
      setHasMore(data.hasMore ?? (Number(data.page || cursorPos + 1) < Number(data.pages || 1)));
      setLoadError('');
      setSelected([]);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      const message = getApiErrorMessage(err, 'Failed to load products');
      setLoadError(message);
      toast.error(message);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, category, statusFilter, currentCursor, cursorPos]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchProducts();
    };
    void run();
    return () => { active = false; };
  }, [fetchProducts]);

  const handlePrev = () => {
    if (cursorPos > 0) setCursorPos(pos => pos - 1);
  };

  const handleNext = () => {
    if (!hasMore) return;
    setCursors(prev => [...prev.slice(0, cursorPos + 1), nextCursor || null]);
    setCursorPos(pos => pos + 1);
  };

  // Fetch categories from DB; derive list for dropdowns
  const fetchCategories = async () => {
    try {
      setCatLoading(true);
      const { data } = await api.get('/categories');
      setCategories(data);
    } catch { toast.error('Failed to load categories'); }
    finally { setCatLoading(false); }
  };

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchCategories();
    };
    void run();
    return () => { active = false; };
  }, []);

  // Dynamic category names for dropdowns (fallback to defaults while loading)
  const categoryNames = categories.length
    ? categories.map(c => c.name)
    : defaultCategories;
  const previewSku = getPreviewSku(form.category, form.sku);
  const previewImage = form.image || (form.imageMode === 'url' ? String(form.urlDraft || '').trim() : '');

  const openAddCat = () => { setEditCat(null); setCatForm({ name: '', description: '' }); setShowCatModal(true); };
  const openEditCat = (c) => { setEditCat(c); setCatForm({ name: c.name, description: c.description || '' }); setShowCatModal(true); };

  const handleSaveCat = async (e) => {
    e.preventDefault();
    try {
      if (editCat) {
        await api.put(`/categories/${editCat._id}`, catForm);
        toast.success('Category updated');
      } else {
        await api.post('/categories', catForm);
        toast.success('Category created');
      }
      setShowCatModal(false);
      fetchCategories();
    } catch (err) { toast.error(err.response?.data?.message || 'Save failed'); }
  };

  const handleDeleteCat = async (cat) => {
    if (!confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await api.delete(`/categories/${cat._id}`);
      toast.success('Category deleted');
      fetchCategories();
    } catch (err) { toast.error(err.response?.data?.message || 'Delete failed'); }
  };

  const handleExportCSV = async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setIsExporting(true);
    try {
      const filters = {};
      if (search.trim()) filters.search = search.trim();
      if (category) filters.category = category;
      if (statusFilter) filters.status = statusFilter;

      const all = [];
      const maxPages = 50;
      for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
        const { data } = await api.get('/products', { params: { ...filters, page: pageNum, limit: 100 } });
        const batch = data.products || [];
        all.push(...batch);
        const totalPages = Number(data.pages || 1);
        const expectedTotal = Number(data.total ?? all.length);
        if (!batch.length || pageNum >= totalPages || all.length >= expectedTotal) break;
      }

      if (!all.length) return toast.error('No products to export');
      const headers = ['Name', 'SKU', 'Category', 'Price', 'CostPrice', 'Stock', 'ReorderLevel', 'Barcode', 'Unit'];
      const rows = all.map(p => [
        `"${String(p.name || '').replace(/"/g, '""')}"`, `"${p.sku || ''}"`, `"${p.category || ''}"`,
        p.price, p.costPrice || 0, p.stock, p.reorderLevel, `"${p.barcode || ''}"`, `"${p.unit || 'unit'}"`,
      ]);
      const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `products_export_${Date.now()}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`${all.length} products exported!`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Export failed'));
    } finally {
      exportingRef.current = false;
      setIsExporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    const headers = 'Name,SKU,Category,Price,CostPrice,Stock,ReorderLevel,Barcode,Unit';
    const example = `"Sample Product","","${defaultCategory}",100,60,50,10,"","unit"`;
    const blob = new Blob([headers + '\n' + example], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'products_template.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    toast.success('Template downloaded!');
  };

  const handleCsvUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const lines = evt.target.result.split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) return toast.error('CSV needs a header and at least one row');
        const headers = lines[0].split(',').map(h => h.replace(/^["']|["']$/g, '').toLowerCase());
        const parsed = [];
        for (let i = 1; i < lines.length; i++) {
          const row = [];
          let cur = '', inQ = false;
          for (const ch of lines[i]) {
            if (ch === '"') { inQ = !inQ; }
            else if (ch === ',' && !inQ) { row.push(cur.trim()); cur = ''; }
            else { cur += ch; }
          }
          row.push(cur.trim());
          const p = {};
          headers.forEach((h, idx) => {
            const v = (row[idx] || '').replace(/^["']|["']$/g, '');
            if (h === 'name') p.name = v;
            else if (h === 'sku') p.sku = v.toUpperCase();
            else if (h === 'category') p.category = v || defaultCategory;
            else if (h === 'price') p.price = Number(v) || 0;
            else if (h === 'costprice') p.costPrice = Number(v) || 0;
            else if (h === 'stock') p.stock = Number(v) || 0;
            else if (h === 'reorderlevel') p.reorderLevel = Number(v) || 10;
            else if (h === 'barcode') p.barcode = v;
            else if (h === 'unit') p.unit = v || 'unit';
          });
          if (p.name) parsed.push(p);
        }
        if (!parsed.length) return toast.error('No valid products found. Required: Name');
        setCsvProducts(parsed);
        toast.success(`Parsed ${parsed.length} products`);
      } catch (err) { toast.error('Parse error: ' + err.message); }
    };
    reader.readAsText(file);
  };

  const handleBulkSubmit = async () => {
    if (!csvProducts.length) return;
    try {
      setLoading(true);
      const { data } = await api.post('/products/bulk-import', { products: csvProducts });
      toast.success(data.message || 'Imported successfully');
      setShowImportModal(false); setCsvProducts([]); fetchProducts();
    } catch (err) { toast.error(err.response?.data?.message || 'Import failed'); }
    finally { setLoading(false); }
  };

  const applyLookupFields = (current, code, product) => {
    if (String(current.barcode || '').trim() !== code) return current;
    const next = { ...current };
    const fillIfEmpty = (field, value) => {
      if (value && !String(current[field] ?? '').trim()) next[field] = value;
    };
    fillIfEmpty('name', product.name);
    fillIfEmpty('brand', product.brand);
    if (product.unit && ['', 'unit'].includes(String(current.unit || '').trim().toLowerCase())) {
      next.unit = product.unit;
    }
    if (!String(current.category || '').trim() || current.category === defaultCategory) {
      const category = resolveLookupCategory(product.category, categoryNames);
      if (category) next.category = category;
    }
    if (product.image && !current.image && !current.imagePublicId && !String(current.urlDraft || '').trim()) {
      next.imageMode = 'url';
      next.urlDraft = product.image;
    }
    return next;
  };

  const runLookup = async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!LOOKUP_BARCODE_RE.test(code)) {
      setLookupStatus(null);
      return;
    }
    lookupSeqRef.current += 1;
    const seq = lookupSeqRef.current;
    setLookupStatus('loading');
    try {
      const { data } = await api.get(`/products/lookup/${encodeURIComponent(code)}`);
      if (seq !== lookupSeqRef.current) return;
      const product = data?.product;
      if (!product) {
        setLookupStatus('not_found');
        return;
      }
      setForm(current => applyLookupFields(current, code, product));
      setLookupStatus('found');
      toast.success('Product details filled from Open Food Facts');
    } catch (err) {
      if (seq !== lookupSeqRef.current) return;
      setLookupStatus(err?.response?.status === 404 ? 'not_found' : 'unavailable');
    }
  };

  const openAdd = (initialBarcode = '', { lookup = false } = {}) => {
    const barcode = typeof initialBarcode === 'string' ? initialBarcode.trim() : '';
    setEditProduct(null);
    lookupSeqRef.current += 1;
    setLookupStatus(null);
    stagedImageIdsRef.current = [];
    setForm({ name: '', sku: '', category: defaultCategory, price: '', costPrice: '', stock: '', reorderLevel: '10', barcode, unit: 'unit', brand: '', requiresPrescription: false, ageRestricted: false, trackSerials: false, hasVariants: false, warrantyMonths: '', image: '', imagePublicId: '', urlDraft: '', imageMode: 'upload', bulkUnits: [] });
    setShowModal(true);
    if (lookup && barcode) void runLookup(barcode);
  };

  const openBarcodeScanner = (target = 'form') => {
    setScannerTarget(target);
    setShowScannerModal(true);
  };

  const closeBarcodeScanner = useCallback(() => {
    setShowScannerModal(false);
  }, []);

  const offerAddWithBarcode = (code) => {
    if (!canEdit) {
      setSearch(code);
      toast.error('No product found for that barcode, and you do not have permission to add products.');
      return;
    }
    const willLookup = LOOKUP_BARCODE_RE.test(code);
    openAdd(code, { lookup: willLookup });
    toast.success(willLookup
      ? 'Barcode captured — looking up product details…'
      : 'Barcode captured — add the product details to save it.');
  };

  const handleScannedBarcode = async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    setShowScannerModal(false);

    if (scannerTarget === 'form' || showModal) {
      setForm(current => ({ ...current, barcode: code }));
      toast.success('Barcode added to product');
      if (editProduct) {
        lookupSeqRef.current += 1;
        setLookupStatus(null);
      } else {
        void runLookup(code);
      }
      return;
    }

    try {
      const { data } = await api.get(`/products/scan/${encodeURIComponent(code)}`);
      const product = data?.product;
      if (!product) {
        offerAddWithBarcode(code);
        return;
      }
      setActiveTab('products');
      setCategory('');
      setStatusFilter('');
      setSearch(product.barcode || product.sku || product.name || code);
      toast.success(`Found ${product.name}`);
    } catch (err) {
      if (err?.response?.status === 404) {
        offerAddWithBarcode(code);
      } else {
        toast.error(getApiErrorMessage(err, 'Barcode lookup failed'));
      }
    }
  };

  const openEdit = (p) => {
    setEditProduct(p);
    lookupSeqRef.current += 1;
    setLookupStatus(null);
    stagedImageIdsRef.current = [];
    setForm({ name: p.name, sku: p.sku, category: p.category, price: p.price, costPrice: p.costPrice || '', stock: p.stock, reorderLevel: p.reorderLevel, barcode: p.barcode || '', unit: p.unit || 'unit', brand: p.brand || '', requiresPrescription: p.requiresPrescription === true, ageRestricted: p.ageRestricted === true, trackSerials: p.trackSerials === true, hasVariants: p.hasVariants === true, warrantyMonths: p.warrantyMonths ?? '', image: p.image || '', imagePublicId: p.imagePublicId || '', urlDraft: p.image || '', imageMode: 'upload', bulkUnits: (p.bulkUnits || []).map(unit => ({ name: unit.name ?? '', factor: String(unit.factor ?? ''), price: String(unit.price ?? '') })) });
    setShowModal(true);
  };

  const deleteImageByPublicId = (publicId) => {
    if (!publicId) return;
    api.delete(`/upload/image/${encodeURIComponent(publicId)}`).catch(() => {});
  };

  const closeProductModal = (committedPublicId = '') => {
    lookupSeqRef.current += 1;
    setLookupStatus(null);
    const keep = String(committedPublicId || '').trim();
    const toDelete = new Set(stagedImageIdsRef.current.filter(id => id && id !== keep));
    stagedImageIdsRef.current = [];
    toDelete.forEach(id => deleteImageByPublicId(id));
    setShowModal(false);
  };

  const applyUploadedImage = (data) => {
    if (data?.publicId) stagedImageIdsRef.current = [...stagedImageIdsRef.current, data.publicId];
    setForm(p => ({
      ...p,
      image: data?.url || '',
      imagePublicId: data?.publicId || '',
      urlDraft: data?.url || p.urlDraft || '',
      imageUploading: false,
    }));
  };

  const handleImageFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setForm(p => ({ ...p, imageUploading: true }));
    try {
      const resized = await resizeImageFile(file);
      const { data } = await api.post('/upload/image', { data: resized.dataUrl });
      applyUploadedImage(data);
      toast.success('Image optimized and uploaded');
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Image upload failed');
      setForm(p => ({ ...p, imageUploading: false }));
    }
  };

  const importImageUrl = async (rawUrl) => {
    const url = String(rawUrl || '').trim();
    if (!url) return null;
    if (!/^https?:\/\//i.test(url)) {
      toast.error('Enter a valid http(s) image link');
      return null;
    }
    setForm(p => ({ ...p, imageUploading: true }));
    try {
      const { data } = await api.post('/upload/image', { url });
      applyUploadedImage(data);
      toast.success('Image imported');
      return data;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not import that image link');
      setForm(p => ({ ...p, imageUploading: false }));
      return null;
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.imageUploading) {
      toast.error('Please wait for the image to finish uploading.');
      return;
    }
    let imageUrl = form.image || '';
    let imagePublicId = form.imagePublicId || '';
    let urlRehosted = false;
    try {
      const draftUrl = String(form.urlDraft || '').trim();
      if (form.imageMode === 'url' && draftUrl && draftUrl !== imageUrl) {
        setForm(p => ({ ...p, imageUploading: true }));
        const { data } = await api.post('/upload/image', { url: draftUrl });
        imageUrl = data.url || '';
        imagePublicId = data.publicId || '';
        urlRehosted = true;
        if (data.publicId) stagedImageIdsRef.current = [...stagedImageIdsRef.current, data.publicId];
        setForm(p => ({ ...p, image: imageUrl, imagePublicId, urlDraft: imageUrl, imageUploading: false }));
      }

      const bulkUnits = (form.bulkUnits || [])
        .filter(row => (
          String(row.name || '').trim()
          || String(row.factor ?? '').trim() !== ''
          || String(row.price ?? '').trim() !== ''
        ))
        .map(row => ({
          name: String(row.name || '').trim(),
          factor: Number(row.factor),
          price: Number(row.price),
        }));

      const body = {
        ...form,
        bulkUnits,
        price: Number(form.price),
        costPrice: Number(form.costPrice),
        stock: Number(form.stock),
        reorderLevel: Number(form.reorderLevel),
        warrantyMonths: Number(form.warrantyMonths) || 0,
        image: imageUrl,
        imagePublicId,
      };
      delete body.imageMode;
      delete body.urlDraft;
      delete body.imageUploading;

      if (editProduct) {
        await api.put(`/products/${editProduct._id}`, body);
        toast.success('Product updated');
      } else {
        await api.post('/products', body);
        toast.success('Product created');
      }

      const oldPublicId = editProduct
        ? (editProduct.imagePublicId || extractCloudinaryPublicId(editProduct.image))
        : '';
      if (oldPublicId && oldPublicId !== imagePublicId) {
        deleteImageByPublicId(oldPublicId);
      }
      closeProductModal(imagePublicId);
      fetchProducts();
    } catch (err) {
      if (urlRehosted) {
        setForm(p => ({ ...p, image: imageUrl, imagePublicId, urlDraft: imageUrl, imageUploading: false }));
      } else {
        setForm(p => ({ ...p, imageUploading: false }));
      }
      toast.error(err.response?.data?.message || 'Save failed');
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Remove this product?')) return;
    try { await api.delete(`/products/${id}`); toast.success('Product removed'); fetchProducts(); }
    catch { toast.error('Delete failed'); }
  };

  const toggleSelect = (id) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const toggleAll = () => setSelected(s => s.length === products.length ? [] : products.map(p => p._id));

  // Draw barcode on canvas using CODE128-style rendering
  useEffect(() => {
    if (!barcodeProduct || !barcodeCanvasRef.current) return;
    const code = barcodeProduct.barcode || barcodeProduct.sku || '';
    if (!code) return;
    const canvas = barcodeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const W = canvas.width = 320;
    const H = canvas.height = 100;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    // Simple visual barcode — alternating bars based on char codes
    const bars = [];
    for (let i = 0; i < code.length; i++) {
      const c = code.charCodeAt(i);
      for (let b = 6; b >= 0; b--) {
        bars.push((c >> b) & 1);
      }
    }
    const barW = Math.floor((W - 40) / bars.length);
    bars.forEach((on, i) => {
      if (on) {
        ctx.fillStyle = '#000';
        ctx.fillRect(20 + i * barW, 10, Math.max(1, barW - 1), H - 30);
      }
    });
    ctx.fillStyle = '#000';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(code, W / 2, H - 6);
  }, [barcodeProduct]);

  const handleBulkDelete = async () => {
    if (!selected.length) return;
    if (!confirm(`Remove ${selected.length} selected products?`)) return;
    try {
      await Promise.all(selected.map(id => api.delete(`/products/${id}`)));
      toast.success(`${selected.length} products removed`);
      fetchProducts();
    } catch { toast.error('Bulk delete failed'); }
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Products" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 xl:px-8 py-5 space-y-5">

          {/* Header */}
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-lg rounded-2xl border border-black/[0.06] bg-white p-lg sm:p-xl shadow-sm">
            <div className="min-w-0">
              <div className="flex items-center gap-sm mb-xs">
                <span className="material-symbols-outlined text-primary text-2xl">inventory_2</span>
                <h2 className="text-title-lg font-bold text-on-surface">Products</h2>
              </div>
              <p className="text-body-sm text-on-surface-variant">Manage your catalog, prices, and stock.</p>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-sm xl:justify-end">
              {canEdit && <button type="button" onClick={() => openAdd()} aria-label="Add a new product" className="inline-flex items-center justify-center gap-sm min-h-12 px-xl rounded-xl bg-primary text-on-primary text-body-sm font-bold shadow-md hover:shadow-lg hover:bg-primary/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 transition-all whitespace-nowrap cursor-pointer order-first sm:order-last w-full sm:w-auto" style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)' }}>
                <span className="material-symbols-outlined text-xl" aria-hidden="true">add</span><span>Add Product</span>
              </button>}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-sm">
                <button className="btn-secondary justify-center min-h-10 px-md" onClick={() => openBarcodeScanner('catalog')} title="Scan a barcode to find or add a product">
                  <span className="material-symbols-outlined text-lg">barcode_scanner</span><span>Scan</span>
                </button>
                <button className="btn-secondary justify-center min-h-10 px-md" onClick={handleDownloadTemplate}>
                  <span className="material-symbols-outlined text-lg">file_present</span><span>Template</span>
                </button>
                {canImport && <button className="btn-secondary justify-center min-h-10 px-md" onClick={() => { setShowImportModal(true); setCsvProducts([]); }}>
                  <span className="material-symbols-outlined text-lg">upload</span><span>Import</span>
                </button>}
                <button className="btn-secondary justify-center min-h-10 px-md" onClick={handleExportCSV} disabled={isExporting}>
                  <span className="material-symbols-outlined text-lg">download</span><span>{isExporting ? 'Exporting…' : 'Export'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-xs border-b border-outline-variant/30">
            {[
              { key: 'products', icon: 'inventory_2', label: `Products ${total > 0 ? total : ''}` },
              { key: 'categories', icon: 'category', label: 'Categories' },
              { key: 'brands', icon: 'local_offer', label: 'Brands' },
              { key: 'units', icon: 'straighten', label: 'Units' },
            ].map(tab => (
              <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-xs px-md py-sm text-body-sm font-medium transition-all border-b-2 -mb-px
                  ${activeTab === tab.key ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'}`}>
                <span className="material-symbols-outlined text-base">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          {activeTab === 'brands' || activeTab === 'units' ? (
            <div className="card p-xl flex flex-col items-center justify-center text-center gap-md py-2xl">
              <span className="material-symbols-outlined text-5xl text-outline">construction</span>
              <p className="text-title-sm font-semibold text-on-surface capitalize">{activeTab}</p>
              <p className="text-body-sm text-on-surface-variant">This section is coming soon.</p>
            </div>
          ) : activeTab === 'categories' ? (
            <>
              {/* Categories Header */}
              <div className="flex items-center justify-between">
                <p className="text-body-sm text-on-surface-variant">{categories.length} categories total</p>
                {canEdit && <button onClick={openAddCat} className="btn-primary">
                  <span className="material-symbols-outlined text-lg">add</span>Add Category
                </button>}
              </div>

              {/* Categories Table */}
              <div className="card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="tabular-nums w-full text-left border-collapse">
                    <thead className="table-head">
                      <tr>
                        <th className="px-md py-md">Category Name</th>
                        <th className="px-md py-md">Description</th>
                        <th className="px-md py-md text-right">Products</th>
                        <th className="px-md py-md text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/20">
                      {catLoading ? Array(5).fill(0).map((_, i) => (
                        <tr key={i}><td colSpan={4} className="px-md py-md">
                          <div className="h-6 bg-surface-container-high rounded animate-pulse w-full" />
                        </td></tr>
                      )) : categories.map(cat => (
                        <tr key={cat._id} className="table-row group">
                          <td className="px-md py-md">
                            <span className="flex items-center gap-sm">
                              <span className="material-symbols-outlined text-primary text-base">category</span>
                              <span className="font-medium text-on-surface text-body-sm">{cat.name}</span>
                            </span>
                          </td>
                          <td className="px-md py-md text-body-sm text-on-surface-variant">
                            {cat.description || <span className="text-outline italic">No description</span>}
                          </td>
                          <td className="px-md py-md text-right">
                            <span className="badge-blue">{cat.productCount ?? 0} products</span>
                          </td>
                          <td className="px-md py-md text-right">
                            <div className="flex items-center justify-end gap-xs ">
                              {canEdit && <button onClick={() => openEditCat(cat)} title="Edit category"
                                className="material-symbols-outlined p-xs text-outline hover:text-primary transition-colors text-lg">edit</button>}
                              {canDelete && <button onClick={() => handleDeleteCat(cat)} title="Delete category"
                                className="material-symbols-outlined p-xs text-outline hover:text-error transition-colors text-lg">delete</button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {!catLoading && !categories.length && (
                        <tr><td colSpan={4} className="px-md py-xl text-center text-on-surface-variant text-body-sm">
                          No categories yet. Add one to get started.
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Search & Filters */}
              <div className="flex flex-col md:flex-row gap-sm items-stretch md:items-center">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-outline text-lg">search</span>
                  <input value={search} onChange={e => setSearch(e.target.value)}
                    placeholder="Search by name, SKU, or barcode..."
                    className="input pl-[2.5rem]" />
                </div>
                <select value={category} onChange={e => { setCategory(e.target.value); resetPagination(); }} className="input md:w-44">
                  <option value="">All Categories</option>
                  {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); resetPagination(); }} className="input md:w-36">
                  <option value="">All Status</option>
                  <option value="in_stock">Active</option>
                  <option value="out_of_stock">Out of Stock</option>
                  <option value="low_stock">Low Stock</option>
                </select>
                {canDelete && selected.length > 0 && (
                  <button onClick={handleBulkDelete} className="btn-secondary text-error hover:bg-error-container/20">
                    <span className="material-symbols-outlined text-lg">delete</span>
                    Delete ({selected.length})
                  </button>
                )}
              </div>

              <ErrorBanner message={loadError} onRetry={fetchProducts} onDismiss={() => setLoadError('')} />

              {/* Table */}
              <div className="card overflow-hidden">
                <div className="table-sticky overflow-auto max-h-[70vh]">
                  <table className="w-full text-left border-collapse tabular-nums">
                    <thead className="table-head">
                      <tr>
                        <th className="px-md py-md w-10">
                          <input type="checkbox" checked={products.length > 0 && selected.length === products.length}
                            onChange={toggleAll}
                            className="rounded border-outline-variant accent-primary cursor-pointer" />
                        </th>
                        <th className="px-md py-md">Name</th>
                        <th className="px-md py-md">SKU</th>
                        <th className="px-md py-md">Category</th>
                        <th className="px-md py-md text-right">Buy Price</th>
                        <th className="px-md py-md text-right">Sell Price</th>
                        <th className="px-md py-md text-right">Margin</th>
                        <th className="px-md py-md">Status</th>
                        <th className="px-md py-md text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/20">
                      {loading ? Array(6).fill(0).map((_, i) => (
                        <tr key={i}>
                          <td colSpan={9} className="px-md py-md">
                            <div className="h-6 bg-surface-container-high rounded animate-pulse w-full" />
                          </td>
                        </tr>
                      )) : products.map(p => {
                        const margin = calcMargin(p.price, p.costPrice);
                        const isSelected = selected.includes(p._id);
                        return (
                          <tr key={p._id} className={`table-row group ${isSelected ? 'bg-secondary-container/10' : ''}`}>
                            <td className="px-md py-md">
                              <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(p._id)}
                                className="rounded border-outline-variant accent-primary cursor-pointer" />
                            </td>
                            <td className="px-md py-md text-body-sm font-medium text-on-surface">
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-container">
                                  {p.image ? (
                                    <img src={cloudinaryThumb(p.image, 96)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                  ) : (
                                    <span className="material-symbols-outlined text-on-surface-variant/40" style={{ fontSize: 18 }}>inventory_2</span>
                                  )}
                                </div>
                                <span className="min-w-0 truncate font-semibold">{p.name}</span>
                                {p.hasVariants === true && (
                                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-primary">VAR</span>
                                )}
                                {Array.isArray(p.bulkUnits) && p.bulkUnits.length > 0 && (
                                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-primary">BULK</span>
                                )}
                              </div>
                            </td>
                            <td className="px-md py-md font-mono tabular-nums text-label-sm text-outline">{p.sku || '—'}</td>
                            <td className="px-md py-md text-body-sm text-on-surface-variant">{p.category || '—'}</td>
                            <td className="px-md py-md font-mono tabular-nums text-body-sm text-right">
                              {p.costPrice ? (
                                <span className={margin !== null && margin < 20 ? 'text-error font-semibold' : 'text-on-surface'}>
                                  Ksh {fmt(p.costPrice)}
                                </span>
                              ) : <span className="text-outline">—</span>}
                            </td>
                            <td className="px-md py-md font-mono tabular-nums font-bold text-right text-on-surface">
                              Ksh {fmt(p.price)}
                            </td>
                            <td className="px-md py-md text-right">
                              {margin !== null ? (
                                <span className={`font-semibold text-body-sm ${margin >= 50 ? 'text-tertiary' : margin >= 20 ? 'text-on-surface' : 'text-error'}`}>
                                  {margin}%
                                </span>
                              ) : <span className="text-outline text-body-sm">—</span>}
                            </td>
                            <td className="px-md py-md">
                              <span className={`inline-flex items-center px-sm py-unit rounded-full text-[13px] font-bold
                                ${p.stock === 0 ? 'bg-error-container text-on-error-container' :
                                  p.stock <= p.reorderLevel ? 'bg-yellow-100 text-yellow-800' :
                                  'bg-primary text-on-primary'}`}>
                                {p.stock === 0 ? 'Out of Stock' : p.stock <= p.reorderLevel ? 'Low Stock' : 'Active'}
                              </span>
                            </td>
                            <td className="px-md py-md text-right">
                              <div className="flex items-center justify-end gap-xs ">
                                <button onClick={() => setBarcodeProduct(p)} title="View barcode"
                                  className="material-symbols-outlined p-xs text-outline hover:text-primary transition-colors text-lg">barcode_scanner</button>
                                {variantsEnabled && canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/variants?product=${p._id}`)}
                                    title="Manage variants"
                                    aria-label={`Manage variants for ${p.name}`}
                                    className="material-symbols-outlined p-xs text-outline hover:text-primary transition-colors text-lg"
                                  >
                                    style
                                  </button>
                                )}
                                {canEdit && <button onClick={() => openEdit(p)} title="Edit product"
                                  className="material-symbols-outlined p-xs text-outline hover:text-primary transition-colors text-lg">edit</button>}
                                {canDelete && <button onClick={() => handleDelete(p._id)} title="Delete product"
                                  className="material-symbols-outlined p-xs text-outline hover:text-error transition-colors text-lg">delete</button>}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {!loading && !products.length && !loadError && (
                        <tr>
                          <td colSpan={9} className="px-md py-xl text-center text-on-surface-variant text-body-sm">
                            No products found
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination page={cursorPos + 1} hasMore={hasMore} total={total} showing={products.length}
                  onPrev={handlePrev} onNext={handleNext} />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/55 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
          <div className="bg-surface-container-lowest rounded-t-3xl sm:rounded-2xl shadow-overlay w-full max-w-3xl animate-fade-in max-h-[94dvh] sm:max-h-[94vh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0">
            <div className="flex justify-between items-center gap-md px-5 sm:px-7 py-4 border-b border-outline-variant/30 shrink-0">
              <div><h3 className="text-title-md font-bold text-on-surface">{editProduct ? 'Edit Product' : 'New Product'}</h3><p className="text-body-sm text-on-surface-variant mt-1">Add product details, pricing, and stock information.</p></div>
              <button type="button" onClick={() => closeProductModal()} className="w-10 h-10 rounded-xl flex items-center justify-center text-outline hover:text-primary hover:bg-surface-container-low shrink-0" aria-label="Close">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={handleSave} className="flex flex-col min-h-0">
              <div className="p-5 sm:p-7 space-y-lg overflow-y-auto">
              {lookupStatus && (
                <div role="status" className="flex items-start gap-2.5 rounded-xl border border-outline-variant/40 bg-surface-container-low px-4 py-3 text-body-sm text-on-surface-variant">
                  <span
                    className={`material-symbols-outlined text-lg shrink-0 ${lookupStatus === 'loading' ? 'animate-spin text-primary' : lookupStatus === 'found' ? 'text-primary' : 'text-outline'}`}
                    aria-hidden="true"
                  >
                    {lookupStatus === 'loading' ? 'progress_activity' : lookupStatus === 'found' ? 'check_circle' : 'info'}
                  </span>
                  <p>{LOOKUP_STATUS_MESSAGES[lookupStatus]}</p>
                </div>
              )}
              <section className="rounded-xl border border-outline-variant/40 p-4 sm:p-5">
                <h4 className="text-body-sm font-bold text-on-surface mb-md">Product details</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
              <div className="sm:col-span-2">
                <label className="label">Product Name</label>
                <input required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="input w-full" placeholder="e.g. Maize flour 2kg" />
              </div>

              {/* ── Image ── */}
              <div>
                <label className="label">Product Image</label>
                <div className="flex flex-wrap gap-sm mb-md">
                  {[{ id: 'upload', label: 'Upload file', icon: 'upload_file' }, { id: 'url', label: 'Image link', icon: 'link' }].map(mode => (
                    <button key={mode.id} type="button"
                      onClick={() => setForm(p => ({ ...p, imageMode: mode.id }))}
                      className={`inline-flex items-center gap-1.5 px-md py-sm rounded-lg text-body-sm font-semibold transition-all
                        ${form.imageMode === mode.id ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:text-primary'}`}>
                      <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{mode.icon}</span>
                      {mode.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-md items-start">
                  {/* Preview */}
                  <div className="w-20 h-20 rounded-xl border-2 border-dashed border-outline-variant flex items-center justify-center bg-surface-container-low overflow-hidden shrink-0">
                    {form.imageUploading
                      ? <span className="material-symbols-outlined animate-spin text-primary text-2xl">progress_activity</span>
                      : previewImage
                      ? <img key={previewImage} src={cloudinaryThumb(previewImage, 160)} alt="Product preview" className="w-full h-full object-cover" />
                      : <span className="material-symbols-outlined text-on-surface-variant/30 text-3xl">image</span>}
                  </div>

                  <div className="flex-1 min-w-0 w-full">
                    {form.imageMode === 'upload' ? (
                      <>
                        <div className="flex flex-wrap items-center gap-sm">
                          <label className={`btn-secondary cursor-pointer text-body-sm py-sm inline-flex ${form.imageUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                            <span className="material-symbols-outlined text-base">upload</span>
                            {form.imageUploading ? 'Optimizing…' : 'Choose Image'}
                            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" className="hidden"
                              onChange={handleImageFileSelected} />
                          </label>
                          <label className={`btn-secondary cursor-pointer text-body-sm py-sm inline-flex ${form.imageUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                            <span className="material-symbols-outlined text-base">photo_camera</span>
                            Camera
                            <input type="file" accept="image/*" capture="environment" className="hidden"
                              onChange={handleImageFileSelected} />
                          </label>
                          {form.image && !form.imageUploading && (
                            <button type="button"
                              onClick={() => setForm(p => ({ ...p, image: '', imagePublicId: '', urlDraft: '' }))}
                              className="text-[13px] font-semibold text-error hover:underline px-1">Remove</button>
                          )}
                        </div>
                        <p className="text-[13px] text-on-surface-variant/80 mt-sm">JPG, PNG, WEBP · Resized to 800px and compressed automatically before upload.</p>
                      </>
                    ) : (
                      <>
                        <div className="flex flex-col sm:flex-row gap-sm">
                          <input type="url" value={form.urlDraft || ''}
                            onChange={e => setForm(p => ({ ...p, urlDraft: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); importImageUrl(form.urlDraft); } }}
                            placeholder="https://example.com/product.jpg"
                            className="input text-[13px] flex-1" />
                          <button type="button"
                            disabled={form.imageUploading || !String(form.urlDraft || '').trim()}
                            onClick={() => importImageUrl(form.urlDraft)}
                            className="btn-secondary justify-center shrink-0 disabled:opacity-50 disabled:pointer-events-none">
                            {form.imageUploading ? 'Importing…' : 'Import'}
                          </button>
                        </div>
                        <p className="text-[13px] text-on-surface-variant/80 mt-sm">Links are imported into Cloudinary so images load fast and never hotlink.</p>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
                <div>
                  <label className="label">SKU <span className="normal-case font-normal text-outline">(optional)</span></label>
                  <input value={form.sku} onChange={e => setForm(p => ({ ...p, sku: e.target.value.toUpperCase() }))} className="input font-mono tabular-nums" placeholder="Leave blank to auto-generate" />
                  <p className="text-[13px] text-on-surface-variant/50 mt-[6px]">
                    Preview: <span className="font-mono tabular-nums font-semibold text-on-surface">{previewSku}</span>
                  </p>
                </div>
                <div>
                  <label className="label">Brand <span className="normal-case font-normal text-outline">(optional)</span></label>
                  <input value={form.brand} onChange={e => setForm(p => ({ ...p, brand: e.target.value }))} className="input" placeholder="e.g. Brookside" />
                </div>
                <div>
                  <label className="label">Category</label>
                  <select aria-label="Category" value={form.category} onChange={e => setForm(p => ({ ...p, category: e.target.value }))} className="input">
                    {categoryNames.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
              </div>
                </div>
              </section>
              <section className="rounded-xl border border-outline-variant/40 p-4 sm:p-5">
                <h4 className="text-body-sm font-bold text-on-surface mb-md">Pricing and inventory</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
              <div className="grid grid-cols-2 gap-md">
                <div>
                  <label className="label">Sell Price (KES)</label>
                  <input type="number" required min="0" step="0.01" value={form.price}
                    onChange={e => setForm(p => ({ ...p, price: e.target.value }))} className="input font-mono tabular-nums" />
                </div>
                <div>
                  <label className="label">Buy / Cost Price (KES)</label>
                  <input type="number" min="0" step="0.01" value={form.costPrice}
                    onChange={e => setForm(p => ({ ...p, costPrice: e.target.value }))} className="input font-mono tabular-nums" />
                </div>
              </div>
              {form.price && form.costPrice && Number(form.costPrice) > 0 && (
                <div className="bg-secondary-container/20 rounded-lg px-md py-sm text-body-sm text-on-surface-variant">
                  Margin: <span className="font-bold text-primary">
                    {calcMargin(Number(form.price), Number(form.costPrice))}%
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-md">
                <div>
                  <label className="label">Stock Qty</label>
                  <input type="number" required min="0" value={form.stock}
                    onChange={e => setForm(p => ({ ...p, stock: e.target.value }))} className="input font-mono tabular-nums" />
                </div>
                <div>
                  <label className="label">Reorder Level</label>
                  <input type="number" min="0" value={form.reorderLevel}
                    onChange={e => setForm(p => ({ ...p, reorderLevel: e.target.value }))} className="input font-mono tabular-nums" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-md">
                <div>
                  <label className="label">Unit</label>
                  <select aria-label="Unit" value={form.unit} onChange={e => setForm(p => ({ ...p, unit: e.target.value }))} className="input">
                    {['unit', 'kg', 'g', 'litre', 'ml', 'pack', 'box', 'dozen'].map(u => <option key={u}>{u}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Barcode</label>
                  <div className="flex gap-xs">
                    <input value={form.barcode} onChange={e => setForm(p => ({ ...p, barcode: e.target.value }))}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } }}
                      className="input font-mono tabular-nums min-w-0" placeholder="Scan or enter barcode" />
                    <button type="button" onClick={() => openBarcodeScanner('form')} className="btn-secondary shrink-0" aria-label="Scan barcode">
                      <span className="material-symbols-outlined text-lg">barcode_scanner</span>
                    </button>
                  </div>
                </div>
              </div>
              {pharmacyEnabled && (
                <label className="flex items-start gap-2.5 rounded-lg border border-line bg-surface-low px-3 py-2.5 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.requiresPrescription === true}
                    onChange={e => setForm(p => ({ ...p, requiresPrescription: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-outline text-primary"
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">Prescription required</span>
                    <span className="block text-[13px] text-muted">Only a pharmacist can dispense this item; checkout requires patient, prescriber and prescription number.</span>
                  </span>
                </label>
              )}
              {ageVerificationEnabled && (
                <label className="flex items-start gap-2.5 rounded-lg border border-line bg-surface-low px-3 py-2.5 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.ageRestricted === true}
                    onChange={e => setForm(p => ({ ...p, ageRestricted: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-outline text-primary"
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">Age-restricted (18+)</span>
                    <span className="block text-[13px] text-muted">Checkout requires a customer with date of birth and national ID confirming they are at least 18.</span>
                  </span>
                </label>
              )}
              {serialsEnabled && (
                <>
                  <label className="flex items-start gap-2.5 rounded-lg border border-line bg-surface-low px-3 py-2.5 cursor-pointer sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={form.trackSerials === true}
                      onChange={e => setForm(p => ({ ...p, trackSerials: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-outline text-primary"
                    />
                    <span>
                      <span className="block text-[13px] font-semibold text-ink">Track serials / IMEI</span>
                      <span className="block text-[13px] text-muted">Checkout requires a unique serial number per unit; sold units keep warranty and customer history.</span>
                    </span>
                  </label>
                  {form.trackSerials === true && (
                    <div className="sm:col-span-2">
                      <label className="label" htmlFor="product-warranty-months">Warranty (months)</label>
                      <input
                        id="product-warranty-months"
                        type="number"
                        min="0"
                        max="120"
                        step="1"
                        value={form.warrantyMonths}
                        onChange={e => setForm(p => ({ ...p, warrantyMonths: e.target.value }))}
                        className="input max-w-[200px] font-mono tabular-nums"
                        placeholder="e.g. 12"
                      />
                    </div>
                  )}
                </>
              )}
              {variantsEnabled && (
                <label className="flex items-start gap-2.5 rounded-lg border border-line bg-surface-low px-3 py-2.5 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.hasVariants === true}
                    onChange={e => setForm(p => ({ ...p, hasVariants: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-outline text-primary"
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">Sell by variants (size / colour / style)</span>
                    <span className="block text-[13px] text-muted">Checkout requires choosing an active variant for this product. Add and adjust variants on the Variants page.</span>
                  </span>
                </label>
              )}
              {bulkUnitsEnabled && (
                <div className="rounded-lg border border-line bg-surface-low px-3 py-2.5 space-y-2 sm:col-span-2" data-testid="bulk-units-section">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[13px] font-semibold text-ink">Bulk &amp; fractional units</p>
                      <p className="text-[13px] text-muted">
                        Stock is tracked in {form.unit || 'unit'}. Add packs like Bag (50 kg) with their own price; checkout can also sell fractional {form.unit || 'unit'}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setForm(p => ({
                        ...p,
                        bulkUnits: [...(p.bulkUnits || []), { name: '', factor: '', price: '' }],
                      }))}
                      className="btn-secondary text-[13px] px-3 py-1.5 shrink-0"
                    >
                      Add unit
                    </button>
                  </div>
                  {(form.bulkUnits || []).length === 0 ? (
                    <p className="text-[13px] text-muted">No pack units configured.</p>
                  ) : (
                    <div className="space-y-2">
                      {(form.bulkUnits || []).map((row, index) => (
                        <div key={index} className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-5">
                            <label className="label" htmlFor={`bulk-unit-name-${index}`}>Unit name</label>
                            <input
                              id={`bulk-unit-name-${index}`}
                              value={row.name}
                              placeholder="e.g. Bag"
                              onChange={e => setForm(p => ({
                                ...p,
                                bulkUnits: (p.bulkUnits || []).map((u, i) => (i === index ? { ...u, name: e.target.value } : u)),
                              }))}
                              className="input"
                            />
                          </div>
                          <div className="col-span-3">
                            <label className="label" htmlFor={`bulk-unit-factor-${index}`}>
                              Factor ({form.unit || 'unit'} per unit)
                            </label>
                            <input
                              id={`bulk-unit-factor-${index}`}
                              type="number"
                              min="0.000001"
                              step="any"
                              value={row.factor}
                              placeholder="50"
                              onChange={e => setForm(p => ({
                                ...p,
                                bulkUnits: (p.bulkUnits || []).map((u, i) => (i === index ? { ...u, factor: e.target.value } : u)),
                              }))}
                              className="input font-mono tabular-nums"
                            />
                          </div>
                          <div className="col-span-3">
                            <label className="label" htmlFor={`bulk-unit-price-${index}`}>Price (KES)</label>
                            <input
                              id={`bulk-unit-price-${index}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.price}
                              placeholder="3500"
                              onChange={e => setForm(p => ({
                                ...p,
                                bulkUnits: (p.bulkUnits || []).map((u, i) => (i === index ? { ...u, price: e.target.value } : u)),
                              }))}
                              className="input font-mono tabular-nums"
                            />
                          </div>
                          <div className="col-span-1">
                            <button
                              type="button"
                              aria-label={`Remove unit ${index + 1}`}
                              onClick={() => setForm(p => ({
                                ...p,
                                bulkUnits: (p.bulkUnits || []).filter((_, i) => i !== index),
                              }))}
                              className="btn-secondary w-full justify-center px-2 py-2 text-outline hover:text-error"
                            >
                              <span className="material-symbols-outlined text-[15px] leading-none">close</span>
                            </button>
                          </div>
                        </div>
                      ))}
                      <p className="text-[12px] text-muted">
                        The Sell Price is per 1 {form.unit || 'unit'} (the base unit). Pack prices are per 1 pack unit.
                      </p>
                    </div>
                  )}
                </div>
              )}
                </div>
              </section>
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-sm px-4 sm:px-7 py-3 sm:py-4 border-t border-outline-variant/30 bg-surface/95 backdrop-blur shrink-0">
                <button type="button" onClick={() => closeProductModal()} className="btn-secondary justify-center min-h-11 sm:min-w-32">Cancel</button>
                <button type="submit" className="btn-primary justify-center min-h-11 sm:min-w-44">{editProduct ? 'Save Changes' : 'Create Product'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showScannerModal && (
        <BarcodeScannerModal
          title={scannerTarget === 'form' ? 'Scan product barcode' : 'Scan to find a product'}
          subtitle={scannerTarget === 'form'
            ? 'Use a USB scanner or your device camera.'
            : 'Scan a barcode to search your catalog, or add it as a new product.'}
          onClose={closeBarcodeScanner}
          onDetected={handleScannedBarcode}
        />
      )}

      {/* Bulk Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-md">
          <div className="bg-surface-container-lowest rounded-2xl shadow-overlay w-full max-w-xl p-xl animate-fade-in max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center mb-md border-b border-outline-variant/30 pb-sm flex-shrink-0">
              <h3 className="text-title-md font-bold text-on-surface">Bulk Import Products</h3>
              <button onClick={() => setShowImportModal(false)} className="text-outline hover:text-primary">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="space-y-md flex-1 overflow-y-auto min-h-0 pr-1 py-xs">
              <div className="border-2 border-dashed border-outline-variant rounded-xl p-lg text-center bg-surface-container-low hover:border-primary transition-all">
                <span className="material-symbols-outlined text-4xl text-outline mb-sm">upload_file</span>
                <p className="text-body-sm font-semibold text-on-surface">Select a CSV File to Import</p>
                <p className="text-[13px] text-on-surface-variant mt-unit">Required header: <strong>Name</strong>. SKU will auto-generate if left blank. Optional: Category, Price, CostPrice, Stock, ReorderLevel, Barcode, Unit</p>
                <div className="flex justify-center gap-sm mt-md">
                  <button onClick={handleDownloadTemplate} className="btn-secondary text-[13px] px-sm py-unit">
                    <span className="material-symbols-outlined text-[13px]">download</span>Get Template
                  </button>
                  <label htmlFor="csv-file-picker" className="btn-secondary cursor-pointer justify-center text-[13px] px-sm py-unit">
                    <span className="material-symbols-outlined text-[13px]">folder_open</span>Choose File
                  </label>
                  <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" id="csv-file-picker" />
                </div>
              </div>
              {csvProducts.length > 0 && (
                <div className="space-y-sm">
                  <h4 className="text-[13px] font-bold text-on-surface-variant uppercase tracking-wider">Preview ({csvProducts.length} items)</h4>
                  <div className="border border-outline-variant rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                    <table className="w-full text-left text-[13px] font-mono tabular-nums">
                      <thead className="bg-surface-container text-on-surface-variant font-bold border-b border-outline-variant">
                        <tr>
                          <th className="px-sm py-unit">Name</th>
                          <th className="px-sm py-unit">SKU</th>
                          <th className="px-sm py-unit text-right">Price</th>
                          <th className="px-sm py-unit text-right">Cost</th>
                          <th className="px-sm py-unit text-right">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant/30">
                        {csvProducts.slice(0, 10).map((p, idx) => (
                          <tr key={idx} className="hover:bg-surface-container-low">
                            <td className="px-sm py-unit truncate max-w-[120px]">{p.name}</td>
                            <td className="px-sm py-unit">{p.sku}</td>
                            <td className="px-sm py-unit text-right">{p.price}</td>
                            <td className="px-sm py-unit text-right">{p.costPrice}</td>
                            <td className="px-sm py-unit text-right">{p.stock}</td>
                          </tr>
                        ))}
                        {csvProducts.length > 10 && (
                          <tr>
                            <td colSpan={5} className="px-sm py-unit text-center text-outline text-[13px] bg-surface-container-low font-sans italic">
                              ...and {csvProducts.length - 10} more items
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="flex gap-sm pt-md border-t border-outline-variant/30 mt-md flex-shrink-0">
              <button type="button" onClick={() => setShowImportModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
              <button type="button" onClick={handleBulkSubmit} disabled={csvProducts.length === 0}
                className="btn-primary flex-1 justify-center">Confirm Import ({csvProducts.length})</button>
            </div>
          </div>
        </div>
      )}
      {/* Category Add/Edit Modal */}
      {showCatModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-md">
          <div className="bg-surface-container-lowest rounded-2xl shadow-overlay w-full max-w-md p-xl animate-fade-in">
            <div className="flex justify-between items-center mb-lg">
              <h3 className="text-title-md font-bold text-on-surface">{editCat ? 'Edit Category' : 'New Category'}</h3>
              <button onClick={() => setShowCatModal(false)} className="text-outline hover:text-primary">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={handleSaveCat} className="space-y-md">
              <div>
                <label className="label">Category Name</label>
                <input required value={catForm.name}
                  onChange={e => setCatForm(p => ({ ...p, name: e.target.value }))}
                  className="input" placeholder="e.g. Personal Care" />
              </div>
              <div>
                <label className="label">Description <span className="normal-case font-normal text-outline">(optional)</span></label>
                <input value={catForm.description}
                  onChange={e => setCatForm(p => ({ ...p, description: e.target.value }))}
                  className="input" placeholder="Short description of the category" />
              </div>
              <div className="flex gap-sm pt-md">
                <button type="button" onClick={() => setShowCatModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="submit" className="btn-primary flex-1 justify-center">{editCat ? 'Update' : 'Create'} Category</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


