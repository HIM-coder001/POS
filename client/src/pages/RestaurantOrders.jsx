import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettings } from '../context/SettingsContext';
import ReceiptModal from '../components/checkout/ReceiptModal';
import RestaurantSettleModal from '../components/RestaurantSettleModal';
import { PageLayout, ErrorBanner, EmptyState, StatusBadge } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { ORDER_STATUS_META, formatKes, elapsedLabel } from '../config/restaurant';
import toast from 'react-hot-toast';

const ORDER_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'kitchen', label: 'In kitchen' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

export default function RestaurantOrders() {
  const { settings } = useSettings();
  const [orders, setOrders] = useState([]);
  const [menu, setMenu] = useState([]);
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [menuCategory, setMenuCategory] = useState('All');
  const [menuSearch, setMenuSearch] = useState('');
  const [orderType, setOrderType] = useState('dine_in');
  const [tableId, setTableId] = useState('');
  const [notes, setNotes] = useState('');
  const [draftLines, setDraftLines] = useState([]);
  const [editingOrder, setEditingOrder] = useState(null);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');
  const [settleOrder, setSettleOrder] = useState(null);
  const [receiptSale, setReceiptSale] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [ordersRes, menuRes, tablesRes] = await Promise.all([
        api.get('/restaurant/orders', { params: { active: true } }),
        api.get('/restaurant/menu'),
        api.get('/restaurant/tables'),
      ]);
      setOrders(ordersRes.data.orders || []);
      setMenu(menuRes.data.items || []);
      setTables(tablesRes.data.tables || []);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load restaurant orders'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await fetchAll();
    };
    void run();
    return () => { active = false; };
  }, [fetchAll]);

  const menuCategories = useMemo(() => {
    const names = new Set(menu.map((item) => item.category).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [menu]);

  const filteredMenu = useMemo(() => {
    const query = menuSearch.trim().toLowerCase();
    return menu.filter((item) => {
      if (menuCategory !== 'All' && item.category !== menuCategory) return false;
      if (!query) return true;
      return `${item.name || ''} ${item.description || ''}`.toLowerCase().includes(query);
    });
  }, [menu, menuCategory, menuSearch]);

  const visibleOrders = useMemo(() => {
    if (statusFilter === 'all') return orders;
    if (statusFilter === 'kitchen') return orders.filter((order) => ['pending', 'preparing'].includes(order.status));
    return orders.filter((order) => order.status === statusFilter);
  }, [orders, statusFilter]);

  const draftTotal = useMemo(
    () => draftLines.reduce((sum, line) => sum + line.price * line.quantity, 0),
    [draftLines]
  );

  const resetBuilder = () => {
    setDraftLines([]);
    setOrderType('dine_in');
    setTableId('');
    setNotes('');
    setEditingOrder(null);
  };

  const addMenuItem = (item) => {
    if (item.available === false) return;
    setDraftLines((prev) => {
      const existing = prev.find((line) => line.menuItemId === item._id);
      if (existing) {
        return prev.map((line) => (
          line.menuItemId === item._id
            ? { ...line, quantity: Math.min(99, line.quantity + 1) }
            : line
        ));
      }
      return [...prev, { menuItemId: item._id, name: item.name, price: Number(item.price) || 0, quantity: 1, notes: '' }];
    });
  };

  const changeQuantity = (menuItemId, delta) => {
    setDraftLines((prev) => prev
      .map((line) => (
        line.menuItemId === menuItemId
          ? { ...line, quantity: Math.min(99, line.quantity + delta) }
          : line
      ))
      .filter((line) => line.quantity > 0));
  };

  const removeLine = (menuItemId) => {
    setDraftLines((prev) => prev.filter((line) => line.menuItemId !== menuItemId));
  };

  const startEdit = (order) => {
    setEditingOrder(order);
    setOrderType(order.orderType || 'dine_in');
    setTableId(String(order.table?._id || order.table || ''));
    setNotes(order.notes || '');
    setDraftLines((order.items || []).map((item) => ({
      menuItemId: String(item.menuItem?._id || item.menuItem || item.menuItemId || ''),
      name: item.name,
      price: Number(item.price) || 0,
      quantity: item.quantity,
      notes: item.notes || '',
    })));
  };

  const submitOrder = async (sendToKitchen) => {
    if (!draftLines.length) return toast.error('Add at least one menu item');
    if (!editingOrder && orderType === 'dine_in' && !tableId) {
      return toast.error('Select a table for a dine-in order');
    }
    const payloadItems = draftLines.map((line) => ({
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      ...(line.notes ? { notes: line.notes } : {}),
    }));

    setSaving(true);
    try {
      let order;
      if (editingOrder) {
        const { data } = await api.put(`/restaurant/orders/${editingOrder._id}`, {
          items: payloadItems,
          notes: notes.trim(),
        });
        order = data;
      } else {
        const payload = {
          orderType,
          items: payloadItems,
          notes: notes.trim(),
          ...(orderType === 'dine_in' ? { tableId } : {}),
        };
        const { data } = await api.post('/restaurant/orders', payload);
        order = data;
      }

      let kitchenError = '';
      if (sendToKitchen) {
        try {
          await api.patch(`/restaurant/orders/${order._id}/status`, { status: 'pending' });
        } catch (err) {
          kitchenError = getApiErrorMessage(err, 'Order saved, but could not be sent to the kitchen');
        }
      }

      if (kitchenError) {
        toast.error(kitchenError);
      } else if (sendToKitchen) {
        toast.success(`${order.orderNumber || 'Order'} sent to kitchen`);
      } else {
        toast.success(editingOrder ? `${order.orderNumber || 'Order'} updated` : `${order.orderNumber || 'Order'} created`);
      }

      resetBuilder();
      await fetchAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, editingOrder ? 'Could not update order' : 'Could not create order'));
    } finally {
      setSaving(false);
    }
  };

  const moveStatus = async (order, nextStatus) => {
    if (nextStatus === 'cancelled' && !window.confirm(`Cancel ${order.orderNumber || 'this order'}?`)) return;
    setActingId(order._id);
    try {
      await api.patch(`/restaurant/orders/${order._id}/status`, { status: nextStatus });
      const messages = {
        served: `${order.orderNumber || 'Order'} marked served`,
        cancelled: `${order.orderNumber || 'Order'} cancelled`,
        pending: `${order.orderNumber || 'Order'} sent to kitchen`,
      };
      toast.success(messages[nextStatus] || 'Order updated');
      if (nextStatus === 'cancelled' && editingOrder?._id === order._id) {
        resetBuilder();
      }
      await fetchAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update order status'));
    } finally {
      setActingId('');
    }
  };

  const selectedTable = tables.find((table) => table._id === tableId);

  return (
    <PageLayout title="Orders" subtitle={`${orders.length} active orders on the floor`}>
      <div>
        <h1 className="text-[20px] font-extrabold text-on-surface">Restaurant Orders</h1>
        <p className="mt-0.5 text-[15px] text-on-surface-variant/70">
          Take dine-in and takeaway orders, then send them to the kitchen.
        </p>
      </div>

      <ErrorBanner message={loadError} onRetry={fetchAll} onDismiss={() => setLoadError('')} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {ORDER_FILTERS.map((filter) => (
              <button
                key={filter.key}
                type="button"
                onClick={() => setStatusFilter(filter.key)}
                className={`rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors ${
                  statusFilter === filter.key
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-ink'
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array(4).fill(0).map((_, index) => (
                <div key={index} className="h-32 animate-pulse rounded-2xl bg-surface-container-low" />
              ))}
            </div>
          ) : visibleOrders.length === 0 ? (
            <div className="card">
              <EmptyState
                icon="receipt_long"
                title={orders.length ? 'No orders in this view' : 'No active orders'}
                message={orders.length ? 'Try another status filter.' : 'Add items from the menu panel and create the first order.'}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {visibleOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.open;
                const busy = actingId === order._id;
                return (
                  <article key={order._id} className="card p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-mono text-[17px] font-extrabold text-ink">{order.orderNumber}</h2>
                          <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                        </div>
                        <p className="mt-1 text-[14px] text-muted">
                          {order.orderType === 'dine_in' ? `Table ${order.tableName || selectedTable?.name || '—'}` : 'Takeaway'}
                          {' · '}
                          {elapsedLabel(order.createdAt)}
                        </p>
                      </div>
                      <p className="font-mono text-[18px] font-extrabold tabular-nums text-primary">{formatKes(order.total)}</p>
                    </div>

                    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[14.5px]">
                      {(order.items || []).map((item, index) => (
                        <li key={item._id || index} className="text-on-surface-variant">
                          <span className="font-bold text-ink">{item.quantity}×</span> {item.name}
                          {item.notes ? <span className="text-amber-700"> · {item.notes}</span> : null}
                        </li>
                      ))}
                    </ul>

                    {order.notes ? (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[13.5px] font-medium text-amber-800">
                        Note: {order.notes}
                      </p>
                    ) : null}

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      {order.status === 'open' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(order)}
                            disabled={busy}
                            className="btn-secondary px-3 py-1.5 text-[13.5px]"
                          >
                            Edit order
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStatus(order, 'pending')}
                            disabled={busy}
                            className="btn-primary px-3 py-1.5 text-[13.5px]"
                          >
                            {busy ? 'Updating…' : 'Send to kitchen'}
                          </button>
                        </>
                      ) : order.status === 'ready' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => moveStatus(order, 'served')}
                            disabled={busy}
                            className="btn-secondary px-3 py-1.5 text-[13.5px]"
                          >
                            Mark served
                          </button>
                          <button
                            type="button"
                            onClick={() => setSettleOrder(order)}
                            disabled={busy}
                            className="btn-primary px-3 py-1.5 text-[13.5px]"
                          >
                            Collect payment
                          </button>
                        </>
                      ) : order.status === 'served' ? (
                        <button
                          type="button"
                          onClick={() => setSettleOrder(order)}
                          disabled={busy}
                          className="btn-primary px-3 py-1.5 text-[13.5px]"
                        >
                          Collect payment
                        </button>
                      ) : (
                        <span className="text-[13.5px] font-medium text-muted">
                          {order.status === 'pending' ? 'Waiting for the kitchen to start.' : 'Kitchen is preparing this order.'}
                        </span>
                      )}

                      {['open', 'pending', 'preparing', 'ready'].includes(order.status) ? (
                        <button
                          type="button"
                          onClick={() => moveStatus(order, 'cancelled')}
                          disabled={busy}
                          className="btn-ghost ml-auto px-2.5 py-1.5 text-[13.5px] text-error hover:bg-red-50"
                        >
                          Cancel
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="card h-fit p-4 sm:p-5 xl:sticky xl:top-24">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-extrabold text-ink">
                {editingOrder ? `Edit ${editingOrder.orderNumber}` : 'New order'}
              </h2>
              <p className="mt-0.5 text-[14px] text-muted">
                {editingOrder ? 'Update items, then save or resend to the kitchen.' : 'Pick a table or takeaway, then add menu items.'}
              </p>
            </div>
            {editingOrder ? (
              <button type="button" onClick={resetBuilder} disabled={saving} className="btn-ghost px-2 py-1 text-[13px]">
                Discard
              </button>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOrderType('dine_in')}
                disabled={Boolean(editingOrder)}
                className={`min-h-11 rounded-xl border px-3 text-[14px] font-bold transition-colors disabled:opacity-60 ${
                  orderType === 'dine_in'
                    ? 'border-primary bg-tint text-primary'
                    : 'border-line text-on-surface-variant hover:border-primary/40'
                }`}
              >
                Dine-in
              </button>
              <button
                type="button"
                onClick={() => setOrderType('takeaway')}
                disabled={Boolean(editingOrder)}
                className={`min-h-11 rounded-xl border px-3 text-[14px] font-bold transition-colors disabled:opacity-60 ${
                  orderType === 'takeaway'
                    ? 'border-primary bg-tint text-primary'
                    : 'border-line text-on-surface-variant hover:border-primary/40'
                }`}
              >
                Takeaway
              </button>
            </div>

            {orderType === 'dine_in' ? (
              <div>
                <label htmlFor="order-table" className="label">Table</label>
                <select
                  id="order-table"
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  disabled={Boolean(editingOrder)}
                  className="input"
                >
                  <option value="">Select table…</option>
                  {tables.map((table) => {
                    const occupied = table.status === 'occupied'
                      && String(table._id) !== String(editingOrder?.table?._id || editingOrder?.table || '');
                    return (
                      <option key={table._id} value={table._id} disabled={occupied}>
                        {table.name} · {table.capacity} seats{occupied ? ' (occupied)' : ''}
                      </option>
                    );
                  })}
                </select>
                {tables.length === 0 ? (
                  <p className="mt-1.5 text-[13px] text-amber-700">
                    No tables yet. Add tables first or choose takeaway.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div>
              <label htmlFor="order-menu-search" className="label">Add items</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
                <input
                  id="order-menu-search"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Search menu…"
                  className="input"
                />
                <select
                  value={menuCategory}
                  onChange={(e) => setMenuCategory(e.target.value)}
                  aria-label="Filter order menu by category"
                  className="input"
                >
                  <option value="All">All</option>
                  {menuCategories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </div>

              <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {filteredMenu.length === 0 ? (
                  <p className="rounded-xl bg-surface-container-low px-3 py-4 text-center text-[14px] text-muted">
                    {menu.length === 0 ? 'No menu items yet.' : 'No menu items match this search.'}
                  </p>
                ) : filteredMenu.map((item) => {
                  const unavailable = item.available === false;
                  const line = draftLines.find((entry) => entry.menuItemId === item._id);
                  return (
                    <button
                      key={item._id}
                      type="button"
                      onClick={() => addMenuItem(item)}
                      disabled={unavailable}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[14.5px] font-bold text-ink">{item.name}</span>
                        <span className="block text-[13px] text-muted">
                          {item.category || 'General'}{unavailable ? ' · Unavailable' : ''}
                        </span>
                      </span>
                      <span className="flex flex-shrink-0 items-center gap-2">
                        <span className="font-mono text-[13.5px] font-bold tabular-nums text-primary">{formatKes(item.price)}</span>
                        {line ? (
                          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-[12px] font-extrabold text-on-primary">
                            {line.quantity}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-line p-3">
              <div className="flex items-center justify-between">
                <p className="text-[13.5px] font-bold uppercase tracking-wider text-muted">Order items</p>
                <span className="text-[13px] text-muted">{draftLines.length} line{draftLines.length === 1 ? '' : 's'}</span>
              </div>
              {draftLines.length === 0 ? (
                <p className="py-3 text-center text-[14px] text-muted">Tap menu items to add them here.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {draftLines.map((line) => (
                    <li key={line.menuItemId} className="flex items-center gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14.5px] font-semibold text-ink">{line.name}</p>
                        <p className="font-mono text-[12.5px] text-muted">
                          {formatKes(line.price)} × {line.quantity} = {formatKes(line.price * line.quantity)}
                        </p>
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => changeQuantity(line.menuItemId, -1)}
                          aria-label={`Decrease ${line.name}`}
                          className="btn-icon h-8 w-8"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>remove</span>
                        </button>
                        <span className="w-6 text-center font-mono text-[14px] font-bold tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => changeQuantity(line.menuItemId, 1)}
                          aria-label={`Increase ${line.name}`}
                          className="btn-icon h-8 w-8"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>add</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(line.menuItemId)}
                          aria-label={`Remove ${line.name}`}
                          className="btn-icon h-8 w-8 text-error hover:bg-red-50"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>close</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2.5">
                <span className="text-[14px] font-bold text-ink">Total</span>
                <span className="font-mono text-[18px] font-extrabold tabular-nums text-primary">{formatKes(draftTotal)}</span>
              </div>
            </div>

            <div>
              <label htmlFor="order-notes" className="label">Order note</label>
              <textarea
                id="order-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input"
                placeholder="Allergies, serving preferences…"
                maxLength={500}
              />
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => submitOrder(true)}
                disabled={saving || draftLines.length === 0}
                className="btn-primary min-h-11 justify-center"
              >
                {saving ? 'Saving…' : editingOrder ? 'Save & send to kitchen' : 'Create & send to kitchen'}
              </button>
              <button
                type="button"
                onClick={() => submitOrder(false)}
                disabled={saving || draftLines.length === 0}
                className="btn-secondary min-h-11 justify-center"
              >
                {editingOrder ? 'Save changes' : 'Create order'}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {settleOrder ? (
        <RestaurantSettleModal
          order={settleOrder}
          onClose={() => {
            setSettleOrder(null);
            fetchAll();
          }}
          onSettled={(order, sale) => {
            setSettleOrder(null);
            setReceiptSale(sale || null);
            fetchAll();
          }}
        />
      ) : null}

      {receiptSale ? (
        <ReceiptModal
          completedSaleData={receiptSale}
          settings={settings}
          onClose={() => setReceiptSale(null)}
          onPrint={() => window.print()}
        />
      ) : null}
    </PageLayout>
  );
}
