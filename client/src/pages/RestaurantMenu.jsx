import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { PageLayout, Modal, ErrorBanner, EmptyState } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { MENU_CATEGORIES, formatKes } from '../config/restaurant';

const EMPTY_FORM = { name: '', category: 'Mains', price: '', description: '', available: true, recipe: [] };

export default function RestaurantMenu() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [ingredients, setIngredients] = useState([]);
  const [ingredientsLoading, setIngredientsLoading] = useState(false);
  const [ingredientsError, setIngredientsError] = useState('');

  const fetchMenu = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await api.get('/restaurant/menu');
      setItems(Array.isArray(data) ? data : (data.items || []));
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load menu'));
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchIngredients = useCallback(async () => {
    try {
      setIngredientsLoading(true);
      setIngredientsError('');
      const { data } = await api.get('/restaurant/ingredients');
      setIngredients(Array.isArray(data) ? data : (data.ingredients || []));
    } catch (err) {
      setIngredientsError(getApiErrorMessage(err, 'Failed to load inventory ingredients'));
    } finally {
      setIngredientsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchMenu();
    };
    void run();
    return () => { active = false; };
  }, [fetchMenu]);

  const categories = useMemo(() => {
    const names = new Set(items.map((item) => item.category).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [items]);

  const formCategories = useMemo(() => [...new Set([...MENU_CATEGORIES, ...categories])], [categories]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (!query) return true;
      return `${item.name || ''} ${item.description || ''}`.toLowerCase().includes(query);
    });
  }, [items, categoryFilter, search]);

  const availableCount = items.filter((item) => item.available !== false).length;

  const openAdd = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, recipe: [] });
    setShowModal(true);
    void fetchIngredients();
  };

  const openEdit = (item) => {
    setEditing(item);
    setForm({
      name: item.name || '',
      category: item.category || 'General',
      price: String(item.price ?? ''),
      description: item.description || '',
      available: item.available !== false,
      recipe: (item.recipe || []).map((ingredient) => ({
        productId: String(ingredient.product?._id || ingredient.product || ''),
        quantity: String(ingredient.quantity ?? ''),
        name: ingredient.name || '',
        unit: ingredient.unit || '',
      })),
    });
    setShowModal(true);
    void fetchIngredients();
  };

  const addRecipeRow = () => {
    setForm((prev) => ({
      ...prev,
      recipe: [...prev.recipe, { productId: '', quantity: '', name: '', unit: '' }],
    }));
  };

  const updateRecipeRow = (index, patch) => {
    setForm((prev) => ({
      ...prev,
      recipe: prev.recipe.map((row, rowIndex) => (
        rowIndex === index ? { ...row, ...patch } : row
      )),
    }));
  };

  const removeRecipeRow = (index) => {
    setForm((prev) => ({
      ...prev,
      recipe: prev.recipe.filter((_, rowIndex) => rowIndex !== index),
    }));
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditing(null);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return toast.error('Item name is required');
    const price = Number(form.price);
    if (form.price === '' || !Number.isFinite(price) || price < 0) {
      return toast.error('Enter a valid price');
    }

    const recipe = [];
    for (let index = 0; index < form.recipe.length; index += 1) {
      const row = form.recipe[index];
      if (!row.productId) {
        return toast.error(`Select an ingredient for row ${index + 1}`);
      }
      const quantity = Number(row.quantity);
      if (row.quantity === '' || !Number.isFinite(quantity) || quantity <= 0) {
        return toast.error(`Enter a quantity greater than 0 for ingredient ${index + 1}`);
      }
      recipe.push({ productId: row.productId, quantity });
    }

    setSaving(true);
    try {
      const payload = {
        name,
        category: form.category.trim() || 'General',
        price,
        description: form.description.trim(),
        available: form.available,
        recipe,
      };
      if (editing) {
        await api.put(`/restaurant/menu/${editing._id}`, payload);
        toast.success('Menu item updated');
      } else {
        await api.post('/restaurant/menu', payload);
        toast.success('Menu item added');
      }
      setShowModal(false);
      setEditing(null);
      setForm({ ...EMPTY_FORM, recipe: [] });
      await fetchMenu();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save menu item'));
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (item) => {
    const nextAvailable = item.available === false;
    try {
      await api.put(`/restaurant/menu/${item._id}`, { available: nextAvailable });
      toast.success(nextAvailable ? 'Item marked available' : 'Item marked unavailable');
      await fetchMenu();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update availability'));
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.name}" from the menu?`)) return;
    setDeletingId(item._id);
    try {
      await api.delete(`/restaurant/menu/${item._id}`);
      toast.success('Menu item deleted');
      await fetchMenu();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete menu item'));
    } finally {
      setDeletingId('');
    }
  };

  return (
    <PageLayout title="Menu" subtitle={`${items.length} items · ${availableCount} available`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[20px] font-extrabold text-on-surface">Restaurant Menu</h1>
          <p className="mt-0.5 text-[15px] text-on-surface-variant/70">
            Dishes, drinks and prices shown when taking orders.
          </p>
        </div>
        <button type="button" onClick={openAdd} className="btn-primary min-h-12 justify-center sm:w-auto">
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '20px' }}>add</span>
          Add Menu Item
        </button>
      </div>

      <div className="card p-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_220px]">
        <div className="relative">
          <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/40" aria-hidden="true" style={{ fontSize: '18px' }}>search</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search menu items…"
            aria-label="Search menu items"
            className="input pl-10"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter menu by category"
          className="input"
        >
          <option value="All">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
      </div>

      <ErrorBanner message={loadError} onRetry={fetchMenu} onDismiss={() => setLoadError('')} />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array(6).fill(0).map((_, index) => (
            <div key={index} className="h-44 animate-pulse rounded-2xl bg-surface-container-low" />
          ))}
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="restaurant_menu"
            title={items.length ? 'No matching menu items' : 'Your menu is empty'}
            message={items.length ? 'Try a different search or category filter.' : 'Add your first dish or drink so waiters can start taking orders.'}
            action={(
              <button type="button" onClick={openAdd} className="btn-primary mt-2">
                Add Menu Item
              </button>
            )}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((item) => {
            const available = item.available !== false;
            return (
              <article key={item._id} className={`card flex flex-col gap-3 p-5 ${available ? '' : 'opacity-75'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="inline-flex rounded-full bg-tint px-2.5 py-1 text-[12.5px] font-bold text-primary">
                      {item.category || 'General'}
                    </span>
                    <h2 className="mt-2 truncate text-[17px] font-bold text-ink">{item.name}</h2>
                  </div>
                  <span className={`badge flex-shrink-0 ${available ? 'badge-green' : 'badge-red'}`}>
                    {available ? 'Available' : 'Unavailable'}
                  </span>
                </div>

                <p className="line-clamp-2 min-h-[40px] text-[14.5px] leading-relaxed text-muted">
                  {item.description || 'No description added.'}
                </p>

                {item.recipe?.length > 0 && (
                  <p className="line-clamp-1 text-[13px] text-muted">
                    <span className="font-semibold text-on-surface-variant">Recipe:</span>{' '}
                    {item.recipe.map((ingredient) => (
                      `${ingredient.quantity} ${ingredient.unit || ''} ${ingredient.name || 'Ingredient'}`
                    )).join(', ')}
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                  <p className="font-mono text-[18px] font-extrabold tabular-nums text-primary">{formatKes(item.price)}</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleAvailability(item)}
                      className="btn-ghost px-2 py-1 text-[13.5px]"
                    >
                      {available ? 'Mark unavailable' : 'Mark available'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      aria-label={`Edit ${item.name}`}
                      className="btn-icon"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      disabled={deletingId === item._id}
                      aria-label={`Delete ${item.name}`}
                      className="btn-icon text-error hover:bg-red-50 disabled:opacity-40"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>delete</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal open={showModal} onClose={closeModal} title={editing ? 'Edit Menu Item' : 'Add Menu Item'}>
        <form onSubmit={handleSave} className="space-y-4" noValidate>
          <div>
            <label htmlFor="menu-name" className="label">Item name</label>
            <input
              id="menu-name"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              className="input"
              placeholder="e.g. Grilled chicken"
              maxLength={120}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="menu-category" className="label">Category</label>
              <input
                id="menu-category"
                list="restaurant-menu-categories"
                value={form.category}
                onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                className="input"
                placeholder="Mains"
                maxLength={60}
              />
              <datalist id="restaurant-menu-categories">
                {formCategories.map((category) => <option key={category} value={category} />)}
              </datalist>
            </div>
            <div>
              <label htmlFor="menu-price" className="label">Price (KES)</label>
              <input
                id="menu-price"
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                className="input"
                placeholder="0.00"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="menu-description" className="label">Description</label>
            <textarea
              id="menu-description"
              rows={3}
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              className="input"
              placeholder="Short description for the menu"
              maxLength={500}
            />
          </div>

          <div className="rounded-xl border border-line bg-surface-container-low/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[14.5px] font-bold text-ink">Recipe ingredients</p>
                <p className="mt-0.5 text-[13px] text-muted">
                  Stock is deducted from inventory for each dish when an order is paid.
                </p>
              </div>
              <button
                type="button"
                onClick={addRecipeRow}
                disabled={ingredientsLoading || ingredients.length === 0}
                className="btn-secondary min-h-9 flex-shrink-0 px-3 py-1.5 text-[13.5px] disabled:opacity-40"
              >
                Add ingredient
              </button>
            </div>

            {ingredientsError && (
              <p className="mt-2 text-[13px] text-error">
                {ingredientsError}{' '}
                <button type="button" onClick={() => void fetchIngredients()} className="underline">
                  Retry
                </button>
              </p>
            )}

            {form.recipe.length === 0 ? (
              <p className="mt-3 text-[13.5px] text-muted">
                {ingredientsLoading
                  ? 'Loading inventory ingredients…'
                  : 'No ingredients linked. Stock will not change when this item is sold.'}
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {form.recipe.map((row, index) => {
                  const selected = ingredients.find((ingredient) => String(ingredient._id) === row.productId);
                  const missingSelected = row.productId && !selected;
                  return (
                    <div key={index} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="flex-1">
                        <select
                          aria-label={`Ingredient ${index + 1}`}
                          value={row.productId}
                          onChange={(e) => updateRecipeRow(index, { productId: e.target.value })}
                          className="input"
                        >
                          <option value="">Select ingredient…</option>
                          {missingSelected && (
                            <option value={row.productId}>
                              {row.name || 'Ingredient'} (unavailable)
                            </option>
                          )}
                          {ingredients.map((ingredient) => {
                            const value = String(ingredient._id);
                            const usedElsewhere = form.recipe.some((other, otherIndex) => (
                              otherIndex !== index && other.productId === value
                            ));
                            return (
                              <option key={value} value={value} disabled={usedElsewhere}>
                                {ingredient.name}{ingredient.unit ? ` (${ingredient.unit})` : ''} · {ingredient.stock ?? 0} in stock
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div className="flex items-center gap-2 sm:w-44">
                        <input
                          aria-label={`Quantity for ingredient ${index + 1}`}
                          type="number"
                          min="0.000001"
                          step="any"
                          value={row.quantity}
                          onChange={(e) => updateRecipeRow(index, { quantity: e.target.value })}
                          className="input"
                          placeholder={`Qty${selected?.unit ? ` (${selected.unit})` : ''}`}
                        />
                        <button
                          type="button"
                          onClick={() => removeRecipeRow(index)}
                          aria-label={`Remove ingredient ${index + 1}`}
                          className="btn-icon flex-shrink-0 text-error hover:bg-red-50"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-[15px] font-medium text-ink">
            <input
              type="checkbox"
              checked={form.available}
              onChange={(e) => setForm((prev) => ({ ...prev, available: e.target.checked }))}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
            Available for ordering
          </label>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={closeModal} disabled={saving} className="btn-secondary justify-center">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary justify-center">
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Item'}
            </button>
          </div>
        </form>
      </Modal>
    </PageLayout>
  );
}
