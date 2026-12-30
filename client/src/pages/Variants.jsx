import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageLayout, Modal, ErrorBanner, EmptyState, KpiCard, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  VARIANT_FILTERS,
  buildVariantLabel,
  filterVariants,
  variantDisplayName,
  variantStatusMeta,
} from '../config/variants';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';

const fmt = (value) => `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

function SectionCard({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="text-[14px] font-bold text-ink">{title}</h2>
        {hint ? <span className="text-[13px] font-medium text-muted">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

const emptyForm = () => ({
  productId: '',
  size: '',
  color: '',
  style: '',
  sku: '',
  barcode: '',
  price: '',
  costPrice: '',
  stock: '',
  reorderLevel: '',
});

export default function Variants() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canManage = permissions.includes('products_edit') || permissions.includes('inventory');

  const [variants, setVariants] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('product') || '';
    } catch {
      return '';
    }
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingVariant, setEditingVariant] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({ adjustment: '', reason: '' });
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  const loadVariants = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/variants', { params: { includeInactive: 'true' } });
      setVariants(data?.variants || []);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load variants'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const { data } = await api.get('/products', { params: { limit: 500 } });
      setProducts(data?.products || []);
    } catch {
      // product picker falls back to existing variant product names
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await Promise.all([loadVariants(), loadProducts()]);
    };
    void run();
    return () => { active = false; };
  }, [loadVariants, loadProducts]);

  const productOptions = useMemo(() => {
    const map = new Map();
    products.forEach((product) => {
      map.set(product._id, { _id: product._id, name: product.name, sku: product.sku || '' });
    });
    variants.forEach((variant) => {
      const productId = typeof variant.product === 'string' ? variant.product : variant.product?._id;
      if (productId && !map.has(productId)) {
        map.set(productId, { _id: productId, name: variant.productName || 'Product', sku: variant.productSku || '' });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [products, variants]);

  const filteredVariants = useMemo(() => {
    let rows = filterVariants(variants, search);
    if (statusFilter === 'active') rows = rows.filter((variant) => variant.isActive !== false);
    if (statusFilter === 'inactive') rows = rows.filter((variant) => variant.isActive === false);
    if (productFilter) {
      rows = rows.filter((variant) => {
        const productId = typeof variant.product === 'string' ? variant.product : variant.product?._id;
        return productId === productFilter;
      });
    }
    return rows;
  }, [variants, search, statusFilter, productFilter]);

  const stats = useMemo(() => ({
    total: variants.length,
    active: variants.filter((variant) => variant.isActive !== false).length,
    outOfStock: variants.filter((variant) => variant.isActive !== false && Number(variant.stock) <= 0).length,
    stockUnits: variants
      .filter((variant) => variant.isActive !== false)
      .reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0),
  }), [variants]);

  const openCreateModal = () => {
    setEditingVariant(null);
    setForm({ ...emptyForm(), productId: productFilter || '' });
    setFormOpen(true);
  };

  const openEditModal = (variant) => {
    const productId = typeof variant.product === 'string' ? variant.product : variant.product?._id;
    setEditingVariant(variant);
    setForm({
      productId: productId || '',
      size: variant.size || '',
      color: variant.color || '',
      style: variant.style || '',
      sku: variant.sku || '',
      barcode: variant.barcode || '',
      price: variant.price ?? '',
      costPrice: variant.costPrice ?? '',
      stock: '',
      reorderLevel: variant.reorderLevel ?? '',
    });
    setFormOpen(true);
  };

  const closeFormModal = () => {
    setFormOpen(false);
    setEditingVariant(null);
    setForm(emptyForm());
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const label = buildVariantLabel({ size: form.size, color: form.color, style: form.style });
    if (!editingVariant && !form.productId) {
      toast.error('Select a product');
      return;
    }
    if (!label) {
      toast.error('Enter at least one of size, colour or style.');
      return;
    }

    const payload = {
      size: form.size.trim(),
      color: form.color.trim(),
      style: form.style.trim(),
      barcode: form.barcode.trim(),
    };
    if (form.sku.trim()) payload.sku = form.sku.trim();
    if (form.price !== '') payload.price = Number(form.price);
    if (form.costPrice !== '') payload.costPrice = Number(form.costPrice);
    if (form.reorderLevel !== '') payload.reorderLevel = Number(form.reorderLevel);

    if (!editingVariant) {
      payload.productId = form.productId;
      payload.stock = form.stock === '' ? 0 : Number(form.stock);
    }

    setFormSubmitting(true);
    try {
      if (editingVariant) {
        const { data } = await api.put(`/variants/${editingVariant._id}`, payload);
        toast.success(data?.message || 'Variant updated');
      } else {
        const { data } = await api.post('/variants', payload);
        toast.success(data?.message || 'Variant created');
      }
      closeFormModal();
      await loadVariants();
    } catch (err) {
      toast.error(getApiErrorMessage(err, editingVariant ? 'Unable to update variant' : 'Unable to create variant'));
    } finally {
      setFormSubmitting(false);
    }
  };

  const openAdjustModal = (variant) => {
    setAdjustTarget(variant);
    setAdjustForm({ adjustment: '', reason: '' });
  };

  const handleAdjust = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const adjustment = Number(adjustForm.adjustment);
    if (!Number.isInteger(adjustment) || adjustment === 0) {
      toast.error('Enter a non-zero whole number adjustment');
      return;
    }
    setAdjustSubmitting(true);
    try {
      const payload = { adjustment };
      if (adjustForm.reason.trim()) payload.reason = adjustForm.reason.trim();
      const { data } = await api.post(`/variants/${adjustTarget._id}/adjust`, payload);
      toast.success(data?.message || 'Variant stock adjusted');
      setAdjustTarget(null);
      setAdjustForm({ adjustment: '', reason: '' });
      await loadVariants();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to adjust variant stock'));
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const handleToggleActive = async (variant) => {
    try {
      if (variant.isActive === false) {
        const { data } = await api.put(`/variants/${variant._id}`, { isActive: true });
        toast.success(data?.message || 'Variant reactivated');
      } else {
        const { data } = await api.delete(`/variants/${variant._id}`);
        toast.success(data?.message || 'Variant deactivated');
      }
      await loadVariants();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update variant'));
    }
  };

  return (
    <PageLayout title="Variants & Sizes" subtitle="Size, colour and style variants with their own SKU, barcode, price and stock">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-extrabold tracking-tight text-ink">Variants &amp; Sizes</h1>
          <p className="mt-1 text-[13px] text-muted">Create sellable variants for products and keep variant stock in sync with the catalogue.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadVariants} className="btn-secondary" disabled={loading}>
            Refresh
          </button>
          {canManage && (
            <button type="button" onClick={openCreateModal} className="btn-primary">
              Add variant
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <ErrorBanner
          message={loadError}
          onRetry={loadVariants}
          onDismiss={() => setLoadError('')}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard label="Variants" value={stats.total} icon="style" loading={loading} hint="All recorded variants" />
        <KpiCard label="Active" value={stats.active} icon="check_circle" loading={loading} hint="Available for selection" tone="success" />
        <KpiCard
          label="Out of stock"
          value={stats.outOfStock}
          icon="production_quantity_limits"
          loading={loading}
          tone={stats.outOfStock > 0 ? 'warning' : 'default'}
          hint="Active variants at zero"
        />
        <KpiCard label="Stock units" value={stats.stockUnits} icon="inventory_2" loading={loading} hint="Across active variants" />
      </div>

      <SectionCard title="Variant list" hint={`${filteredVariants.length} of ${variants.length} shown`}>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
          <select
            aria-label="Product filter"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="input max-w-[240px]"
          >
            <option value="">All products</option>
            {productOptions.map((product) => (
              <option key={product._id} value={product._id}>{product.name}</option>
            ))}
          </select>
          <select
            aria-label="Variant status filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input max-w-[190px]"
          >
            {VARIANT_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <input
            aria-label="Search variants"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search variant, SKU, barcode or product"
            className="input max-w-sm"
          />
        </div>

        {loading ? (
          <div className="p-8 text-center text-[13px] text-muted">Loading variants…</div>
        ) : filteredVariants.length === 0 ? (
          <EmptyState
            icon="style"
            title="No variants found"
            message={variants.length === 0
              ? 'Add a size, colour or style variant to start selling variations of a product.'
              : 'Try a different filter or search term.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-bold">Variant</th>
                  <th className="px-5 py-2.5 font-bold">Codes</th>
                  <th className="px-5 py-2.5 text-right font-bold">Price</th>
                  <th className="px-5 py-2.5 text-right font-bold">Stock</th>
                  <th className="px-5 py-2.5 font-bold">Status</th>
                  <th className="px-5 py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredVariants.map((variant) => {
                  const statusMeta = variantStatusMeta(variant);
                  const lowStock = Number(variant.stock) <= Number(variant.reorderLevel ?? 0);
                  return (
                    <tr key={variant._id}>
                      <td className="px-5 py-3">
                        <div className="font-semibold text-ink">{variant.productName || 'Product'}</div>
                        <div className="text-[13px] text-muted">{variant.label}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="font-mono text-[13px] text-ink">{variant.sku || '—'}</div>
                        {variant.barcode ? <div className="font-mono text-[12px] text-muted">{variant.barcode}</div> : null}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="font-mono tabular-nums font-semibold text-ink">{fmt(variant.price)}</div>
                        {Number(variant.costPrice) > 0 ? (
                          <div className="font-mono tabular-nums text-[12px] text-muted">Cost {fmt(variant.costPrice)}</div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span className={`font-mono tabular-nums font-bold ${Number(variant.stock) <= 0 ? 'text-red-600' : lowStock ? 'text-amber-600' : 'text-ink'}`}>
                          {Number(variant.stock) || 0}
                        </span>
                        {lowStock && Number(variant.stock) > 0 ? (
                          <div className="text-[12px] text-amber-600">Reorder at {variant.reorderLevel}</div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAdjustModal(variant)}
                                aria-label={`Adjust ${variant.label}`}
                                className="btn-secondary px-3 py-1.5 text-[13px]"
                              >
                                Adjust
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(variant)}
                                aria-label={`Edit ${variant.label}`}
                                className="btn-secondary px-3 py-1.5 text-[13px]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(variant)}
                                aria-label={`${variant.isActive === false ? 'Reactivate' : 'Deactivate'} ${variant.label}`}
                                className="btn-secondary px-3 py-1.5 text-[13px]"
                              >
                                {variant.isActive === false ? 'Reactivate' : 'Deactivate'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal open={formOpen} onClose={closeFormModal} title={editingVariant ? 'Edit variant' : 'Add variant'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="variant-product" className="label">Product</label>
            <select
              id="variant-product"
              value={form.productId}
              onChange={(e) => setForm((prev) => ({ ...prev, productId: e.target.value }))}
              className="input"
              disabled={Boolean(editingVariant)}
              required
            >
              <option value="">Select product</option>
              {productOptions.map((product) => (
                <option key={product._id} value={product._id}>
                  {product.name}{product.sku ? ` · ${product.sku}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="variant-size" className="label">Size</label>
              <input
                id="variant-size"
                value={form.size}
                onChange={(e) => setForm((prev) => ({ ...prev, size: e.target.value }))}
                className="input"
                placeholder="e.g. M"
              />
            </div>
            <div>
              <label htmlFor="variant-color" className="label">Colour</label>
              <input
                id="variant-color"
                value={form.color}
                onChange={(e) => setForm((prev) => ({ ...prev, color: e.target.value }))}
                className="input"
                placeholder="e.g. Black"
              />
            </div>
            <div>
              <label htmlFor="variant-style" className="label">Style</label>
              <input
                id="variant-style"
                value={form.style}
                onChange={(e) => setForm((prev) => ({ ...prev, style: e.target.value }))}
                className="input"
                placeholder="e.g. Slim fit"
              />
            </div>
          </div>
          <p className="text-[13px] text-muted">
            Variant label: <span className="font-semibold text-ink">{buildVariantLabel({ size: form.size, color: form.color, style: form.style }) || '—'}</span>
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="variant-sku" className="label">SKU (optional)</label>
              <input
                id="variant-sku"
                value={form.sku}
                onChange={(e) => setForm((prev) => ({ ...prev, sku: e.target.value }))}
                className="input font-mono uppercase"
                placeholder="Auto-generated when blank"
              />
            </div>
            <div>
              <label htmlFor="variant-barcode" className="label">Barcode (optional)</label>
              <input
                id="variant-barcode"
                value={form.barcode}
                onChange={(e) => setForm((prev) => ({ ...prev, barcode: e.target.value }))}
                className="input font-mono"
                placeholder="Scan or type barcode"
              />
            </div>
            <div>
              <label htmlFor="variant-price" className="label">Price (KES)</label>
              <input
                id="variant-price"
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                className="input tabular-nums"
                placeholder="Defaults to product price"
              />
            </div>
            <div>
              <label htmlFor="variant-cost" className="label">Cost price (KES)</label>
              <input
                id="variant-cost"
                type="number"
                min="0"
                step="0.01"
                value={form.costPrice}
                onChange={(e) => setForm((prev) => ({ ...prev, costPrice: e.target.value }))}
                className="input tabular-nums"
                placeholder="Defaults to product cost"
              />
            </div>
            {!editingVariant && (
              <div>
                <label htmlFor="variant-stock" className="label">Opening stock</label>
                <input
                  id="variant-stock"
                  type="number"
                  min="0"
                  step="1"
                  value={form.stock}
                  onChange={(e) => setForm((prev) => ({ ...prev, stock: e.target.value }))}
                  className="input tabular-nums"
                  placeholder="0"
                />
              </div>
            )}
            <div>
              <label htmlFor="variant-reorder" className="label">Reorder level</label>
              <input
                id="variant-reorder"
                type="number"
                min="0"
                step="1"
                value={form.reorderLevel}
                onChange={(e) => setForm((prev) => ({ ...prev, reorderLevel: e.target.value }))}
                className="input tabular-nums"
                placeholder="5"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={closeFormModal} className="btn-secondary justify-center">
              Cancel
            </button>
            <button type="submit" disabled={formSubmitting} className="btn-primary justify-center disabled:opacity-60">
              {formSubmitting ? 'Saving…' : editingVariant ? 'Save changes' : 'Create variant'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(adjustTarget)} onClose={() => setAdjustTarget(null)} title="Adjust variant stock">
        {adjustTarget && (
          <form onSubmit={handleAdjust} className="space-y-4">
            <div className="rounded-xl border border-line bg-surface-low px-4 py-3 text-[13px]">
              <p className="font-bold text-ink">{variantDisplayName(adjustTarget.productName, adjustTarget.label)}</p>
              <p className="mt-0.5 text-[13px] text-muted">
                Current stock: <span className="font-mono font-bold text-ink">{Number(adjustTarget.stock) || 0}</span>
                {adjustTarget.sku ? ` · ${adjustTarget.sku}` : ''}
              </p>
            </div>
            <div>
              <label htmlFor="variant-adjustment" className="label">Adjustment (units)</label>
              <input
                id="variant-adjustment"
                type="number"
                step="1"
                value={adjustForm.adjustment}
                onChange={(e) => setAdjustForm((prev) => ({ ...prev, adjustment: e.target.value }))}
                className="input tabular-nums"
                placeholder="e.g. 10 to add, -2 to remove"
                required
              />
              <p className="mt-1.5 text-[13px] text-muted">Positive adds stock, negative removes it. Product stock is updated to match.</p>
            </div>
            <div>
              <label htmlFor="variant-adjust-reason" className="label">Reason (optional)</label>
              <input
                id="variant-adjust-reason"
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((prev) => ({ ...prev, reason: e.target.value }))}
                className="input"
                placeholder="e.g. Restock, damaged, stock count"
              />
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setAdjustTarget(null)} className="btn-secondary justify-center">
                Cancel
              </button>
              <button type="submit" disabled={adjustSubmitting} className="btn-primary justify-center disabled:opacity-60">
                {adjustSubmitting ? 'Adjusting…' : 'Apply adjustment'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </PageLayout>
  );
}
