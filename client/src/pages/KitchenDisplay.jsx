import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { PageLayout, ErrorBanner, EmptyState } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { KITCHEN_COLUMNS, elapsedLabel } from '../config/restaurant';

export default function KitchenDisplay() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actingId, setActingId] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const fetchOrders = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get('/restaurant/kitchen/orders');
      setOrders(data.orders || []);
      setLoadError('');
    } catch (err) {
      if (!silent) setLoadError(getApiErrorMessage(err, 'Could not load kitchen orders'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (active) await fetchOrders();
    };
    void load();
    const refreshTimer = window.setInterval(() => { void fetchOrders({ silent: true }); }, 15000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
    };
  }, [fetchOrders]);

  const columns = useMemo(() => KITCHEN_COLUMNS.map((column) => ({
    ...column,
    orders: orders.filter((order) => order.status === column.key),
  })), [orders]);

  const advance = async (order, nextStatus) => {
    setActingId(order._id);
    try {
      await api.patch(`/restaurant/orders/${order._id}/status`, { status: nextStatus });
      toast.success(nextStatus === 'preparing'
        ? `${order.orderNumber || 'Order'} started`
        : `${order.orderNumber || 'Order'} is ready`);
      await fetchOrders({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update order'));
    } finally {
      setActingId('');
    }
  };

  const activeCount = orders.length;

  return (
    <PageLayout title="Kitchen" subtitle={`${activeCount} ticket${activeCount === 1 ? '' : 's'} in the kitchen`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[18px] font-extrabold text-on-surface">Kitchen Display</h1>
          <p className="mt-0.5 text-[13.5px] text-on-surface-variant/70">
            New tickets appear as the floor sends them. Refreshes every 15 seconds.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchOrders()}
          disabled={loading}
          className="btn-secondary min-h-11 justify-center px-4"
        >
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>refresh</span>
          Refresh
        </button>
      </div>

      <ErrorBanner message={loadError} onRetry={() => fetchOrders()} onDismiss={() => setLoadError('')} />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {Array(3).fill(0).map((_, index) => (
            <div key={index} className="h-72 animate-pulse rounded-2xl bg-surface-container-low" />
          ))}
        </div>
      ) : activeCount === 0 ? (
        <div className="card">
          <EmptyState
            icon="chef_hat"
            title="Kitchen is clear"
            message="No tickets are waiting. New orders will show up here automatically."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {columns.map((column) => (
            <section key={column.key} className="flex min-w-0 flex-col gap-3 rounded-2xl bg-surface-container-low/60 p-3">
              <div className="flex items-start justify-between gap-2 px-1">
                <div>
                  <h2 className="text-[14px] font-extrabold text-ink">{column.label}</h2>
                  <p className="text-[13px] text-muted">{column.hint}</p>
                </div>
                <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-surface px-2 font-mono text-[13px] font-bold text-ink">
                  {column.orders.length}
                </span>
              </div>

              {column.orders.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12.5px] text-muted">
                  No tickets here.
                </p>
              ) : column.orders.map((order) => {
                const busy = actingId === order._id;
                return (
                  <article key={order._id} className={`card border-l-4 ${column.accent} p-4`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-mono text-[15px] font-extrabold text-ink">{order.orderNumber}</h3>
                        <p className="mt-0.5 text-[13px] font-semibold text-on-surface-variant">
                          {order.orderType === 'dine_in' ? `Table ${order.tableName || '—'}` : 'Takeaway'}
                        </p>
                      </div>
                      <span className="whitespace-nowrap text-[13px] font-semibold text-muted">
                        {elapsedLabel(order.sentAt || order.createdAt, now)}
                      </span>
                    </div>

                    <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
                      {(order.items || []).map((item, index) => (
                        <li key={item._id || index} className="flex gap-2 text-[13.5px] leading-snug">
                          <span className="flex-shrink-0 font-mono font-extrabold text-primary">{item.quantity}×</span>
                          <span className="min-w-0">
                            <span className="font-semibold text-ink">{item.name}</span>
                            {item.notes ? (
                              <span className="block text-[13px] font-medium text-amber-700">Note: {item.notes}</span>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.notes ? (
                      <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] font-medium text-amber-800">
                        Order note: {order.notes}
                      </p>
                    ) : null}

                    <div className="mt-4 border-t border-line pt-3">
                      {column.nextStatus ? (
                        <button
                          type="button"
                          onClick={() => advance(order, column.nextStatus)}
                          disabled={busy}
                          className="btn-primary min-h-11 w-full justify-center"
                        >
                          {busy ? 'Updating…' : column.actionLabel}
                        </button>
                      ) : (
                        <p className="rounded-xl bg-tint px-3 py-2.5 text-center text-[12.5px] font-bold text-primary">
                          Ready — waiting for service
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </PageLayout>
  );
}
