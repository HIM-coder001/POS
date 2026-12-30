import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageLayout, Modal, ErrorBanner, EmptyState, KpiCard, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import {
  WHOLESALE_TABS,
  creditAvailable,
  formatKes,
  normalizeWholesaleTiers,
  tierSummary,
} from '../config/wholesale';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import toast from 'react-hot-toast';

function SectionCard({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="text-[16px] font-bold text-ink">{title}</h2>
        {hint ? <span className="text-[13px] font-medium text-muted">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

export default function Wholesale() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const permissions = resolveUserPermissions(user, settings);
  const canManage = permissions.includes('wholesale_manage');

  const [overview, setOverview] = useState({
    products: [],
    accounts: [],
    customers: [],
    stats: { tieredProducts: 0, creditAccounts: 0, creditOutstanding: 0, creditLimit: 0, creditAvailable: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState('tiers');
  const [tierSearch, setTierSearch] = useState('');
  const [accountSearch, setAccountSearch] = useState('');

  const [tierProduct, setTierProduct] = useState(null);
  const [tierRows, setTierRows] = useState([]);
  const [tierSaving, setTierSaving] = useState(false);

  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [addAccountForm, setAddAccountForm] = useState({ customerId: '', creditLimit: '' });
  const [editAccountTarget, setEditAccountTarget] = useState(null);
  const [editAccountForm, setEditAccountForm] = useState({ isWholesale: true, creditLimit: '' });
  const [accountSaving, setAccountSaving] = useState(false);

  const [paymentTarget, setPaymentTarget] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: '', note: '' });
  const [paymentSaving, setPaymentSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/wholesale/overview');
      setOverview({
        products: data?.products || [],
        accounts: data?.accounts || [],
        customers: data?.customers || [],
        stats: {
          tieredProducts: data?.stats?.tieredProducts || 0,
          creditAccounts: data?.stats?.creditAccounts || 0,
          creditOutstanding: data?.stats?.creditOutstanding || 0,
          creditLimit: data?.stats?.creditLimit || 0,
          creditAvailable: data?.stats?.creditAvailable || 0,
        },
      });
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Failed to load wholesale data'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadOverview();
    };
    void run();
    return () => { active = false; };
  }, [loadOverview]);

  const filteredProducts = useMemo(() => {
    const needle = tierSearch.trim().toLowerCase();
    if (!needle) return overview.products;
    return overview.products.filter((product) => (
      [product.name, product.sku].filter(Boolean).some((value) => String(value).toLowerCase().includes(needle))
    ));
  }, [overview.products, tierSearch]);

  const filteredAccounts = useMemo(() => {
    const needle = accountSearch.trim().toLowerCase();
    if (!needle) return overview.accounts;
    return overview.accounts.filter((account) => (
      [account.name, account.phone].filter(Boolean).some((value) => String(value).toLowerCase().includes(needle))
    ));
  }, [overview.accounts, accountSearch]);

  const openTierModal = (product) => {
    const tiers = normalizeWholesaleTiers(product.wholesaleTiers);
    setTierProduct(product);
    setTierRows(tiers.length > 0
      ? tiers.map((tier) => ({ minQuantity: String(tier.minQuantity), price: String(tier.price) }))
      : [{ minQuantity: '', price: '' }]);
  };

  const closeTierModal = () => {
    setTierProduct(null);
    setTierRows([]);
  };

  const handleSaveTiers = async (e) => {
    e.preventDefault();
    if (!tierProduct) return;
    const rows = tierRows
      .map((row) => ({ minQuantity: String(row.minQuantity ?? '').trim(), price: String(row.price ?? '').trim() }))
      .filter((row) => row.minQuantity !== '' || row.price !== '');
    if (rows.length > 20) {
      toast.error('Up to 20 price tiers are allowed');
      return;
    }
    const tiers = [];
    const seen = new Set();
    for (const row of rows) {
      const minQuantity = Number(row.minQuantity);
      const price = Number(row.price);
      if (!Number.isInteger(minQuantity) || minQuantity < 2) {
        toast.error('Minimum quantity must be a whole number of at least 2');
        return;
      }
      if (row.price === '' || !Number.isFinite(price) || price < 0) {
        toast.error('Tier price must be a non-negative number');
        return;
      }
      if (seen.has(minQuantity)) {
        toast.error('Duplicate minimum quantities are not allowed');
        return;
      }
      seen.add(minQuantity);
      tiers.push({ minQuantity, price });
    }

    setTierSaving(true);
    try {
      const { data } = await api.put(`/wholesale/products/${tierProduct._id}/tiers`, { tiers });
      toast.success(data?.message || 'Wholesale price tiers updated');
      closeTierModal();
      await loadOverview();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update wholesale price tiers'));
    } finally {
      setTierSaving(false);
    }
  };

  const openAddAccount = () => {
    setAddAccountForm({ customerId: '', creditLimit: '' });
    setAddAccountOpen(true);
  };

  const handleAddAccount = async (e) => {
    e.preventDefault();
    if (!addAccountForm.customerId) {
      toast.error('Select a customer');
      return;
    }
    const creditLimit = addAccountForm.creditLimit === '' ? NaN : Number(addAccountForm.creditLimit);
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      toast.error('Enter a valid credit limit');
      return;
    }
    setAccountSaving(true);
    try {
      const { data } = await api.put(`/wholesale/customers/${addAccountForm.customerId}/account`, {
        isWholesale: true,
        creditLimit,
      });
      toast.success(data?.message || 'Wholesale credit account updated');
      setAddAccountOpen(false);
      await loadOverview();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update wholesale account'));
    } finally {
      setAccountSaving(false);
    }
  };

  const openEditAccount = (account) => {
    setEditAccountTarget(account);
    setEditAccountForm({
      isWholesale: account.isWholesale !== false,
      creditLimit: account.creditLimit ?? '',
    });
  };

  const handleEditAccount = async (e) => {
    e.preventDefault();
    if (!editAccountTarget) return;
    const creditLimit = editAccountForm.creditLimit === '' ? 0 : Number(editAccountForm.creditLimit);
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      toast.error('Enter a valid credit limit');
      return;
    }
    setAccountSaving(true);
    try {
      const { data } = await api.put(`/wholesale/customers/${editAccountTarget._id}/account`, {
        isWholesale: Boolean(editAccountForm.isWholesale),
        creditLimit,
      });
      toast.success(data?.message || 'Wholesale credit account updated');
      setEditAccountTarget(null);
      await loadOverview();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to update wholesale account'));
    } finally {
      setAccountSaving(false);
    }
  };

  const openPayment = (account) => {
    setPaymentTarget(account);
    setPaymentForm({ amount: '', note: '' });
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const outstanding = Number(paymentTarget.creditBalance) || 0;
    const amount = Number(paymentForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a payment amount greater than zero');
      return;
    }
    if (amount > outstanding) {
      toast.error(`Payment exceeds outstanding balance (KES ${outstanding.toFixed(2)})`);
      return;
    }
    setPaymentSaving(true);
    try {
      const payload = { amount };
      if (paymentForm.note.trim()) payload.note = paymentForm.note.trim();
      const { data } = await api.post(`/wholesale/customers/${paymentTarget._id}/payment`, payload);
      toast.success(data?.message || 'Credit payment recorded');
      setPaymentTarget(null);
      await loadOverview();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to record credit payment'));
    } finally {
      setPaymentSaving(false);
    }
  };

  const stats = overview.stats;

  return (
    <PageLayout title="Wholesale Pricing" subtitle="Quantity price tiers and trade credit accounts">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-ink">Wholesale Pricing &amp; Credit</h1>
          <p className="mt-1 text-[14px] text-muted">
            Set bulk price breaks per product and manage credit limits, balances and payments for trade customers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadOverview} className="btn-secondary" disabled={loading}>
            Refresh
          </button>
          {canManage && activeTab === 'credit' && (
            <button type="button" onClick={openAddAccount} className="btn-primary">
              Add credit account
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <ErrorBanner message={loadError} onRetry={loadOverview} onDismiss={() => setLoadError('')} />
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label="Tiered products"
          value={stats.tieredProducts}
          icon="local_offer"
          loading={loading}
          hint="Products with quantity price breaks"
        />
        <KpiCard
          label="Credit accounts"
          value={stats.creditAccounts}
          icon="account_balance_wallet"
          loading={loading}
          hint="Wholesale customers on account"
        />
        <KpiCard
          label="Credit outstanding"
          value={formatKes(stats.creditOutstanding)}
          icon="request_quote"
          loading={loading}
          tone={Number(stats.creditOutstanding) > 0 ? 'warning' : 'default'}
          hint="Owed by credit customers"
        />
        <KpiCard
          label="Credit available"
          value={formatKes(stats.creditAvailable)}
          icon="credit_score"
          loading={loading}
          hint={`of ${formatKes(stats.creditLimit)} in limits`}
        />
      </div>

      <div role="tablist" aria-label="Wholesale sections" className="inline-flex rounded-xl border border-line bg-surface p-1">
        {WHOLESALE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-4 py-2 text-[14px] font-semibold transition-colors ${
              activeTab === tab.id ? 'bg-primary text-on-primary' : 'text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'tiers' && (
        <SectionCard title="Price tiers" hint={`${filteredProducts.length} of ${overview.products.length} shown`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <input
              aria-label="Search tiered products"
              value={tierSearch}
              onChange={(e) => setTierSearch(e.target.value)}
              placeholder="Search product or SKU"
              className="input max-w-sm"
            />
          </div>
          {loading ? (
            <div className="p-8 text-center text-[14px] text-muted">Loading wholesale pricing…</div>
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon="local_offer"
              title="No products found"
              message="Try a different search term."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-[14px]">
                <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-bold">Product</th>
                    <th className="px-5 py-2.5 text-right font-bold">Base price</th>
                    <th className="px-5 py-2.5 font-bold">Wholesale tiers</th>
                    <th className="px-5 py-2.5 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredProducts.map((product) => {
                    const tiers = normalizeWholesaleTiers(product.wholesaleTiers);
                    return (
                      <tr key={product._id}>
                        <td className="px-5 py-3">
                          <div className="font-semibold text-ink">{product.name}</div>
                          <div className="font-mono text-[12px] text-muted">{product.sku || '—'}</div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-ink">
                          {formatKes(product.price)}
                        </td>
                        <td className="px-5 py-3">
                          {tiers.length > 0 ? (
                            <span className="text-ink">{tierSummary(tiers)}</span>
                          ) : (
                            <span className="text-muted">No wholesale tiers</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openTierModal(product)}
                              aria-label={`Edit tiers for ${product.name}`}
                              className="btn-secondary px-3 py-1.5 text-[13px]"
                            >
                              Edit tiers
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {activeTab === 'credit' && (
        <SectionCard title="Credit accounts" hint={`${filteredAccounts.length} of ${overview.accounts.length} shown`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <input
              aria-label="Search credit accounts"
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              placeholder="Search customer name or phone"
              className="input max-w-sm"
            />
          </div>
          {loading ? (
            <div className="p-8 text-center text-[14px] text-muted">Loading credit accounts…</div>
          ) : filteredAccounts.length === 0 ? (
            <EmptyState
              icon="account_balance_wallet"
              title="No credit accounts found"
              message="Add a wholesale customer credit account to start extending trade credit."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-[14px]">
                <thead className="border-b border-line text-[12.5px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-bold">Account</th>
                    <th className="px-5 py-2.5 text-right font-bold">Credit limit</th>
                    <th className="px-5 py-2.5 text-right font-bold">Outstanding</th>
                    <th className="px-5 py-2.5 text-right font-bold">Available</th>
                    <th className="px-5 py-2.5 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredAccounts.map((account) => {
                    const outstanding = Number(account.creditBalance) || 0;
                    const available = Math.max(0, creditAvailable(account));
                    return (
                      <tr key={account._id}>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink">{account.name}</span>
                            <StatusBadge tone={account.isWholesale ? 'success' : 'neutral'}>
                              {account.isWholesale ? 'Wholesale' : 'Credit limit'}
                            </StatusBadge>
                          </div>
                          <div className="font-mono text-[12px] text-muted">{account.phone || '—'}</div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-ink">
                          {formatKes(account.creditLimit)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums">
                          <span className={outstanding > 0 ? 'font-semibold text-amber-700' : 'text-ink'}>
                            {formatKes(outstanding)}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-ink">
                          {formatKes(available)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {canManage && (
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => openPayment(account)}
                                aria-label={`Record payment for ${account.name}`}
                                disabled={outstanding <= 0}
                                className="btn-secondary px-3 py-1.5 text-[13px] disabled:opacity-40"
                              >
                                Record payment
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditAccount(account)}
                                aria-label={`Edit account for ${account.name}`}
                                className="btn-secondary px-3 py-1.5 text-[13px]"
                              >
                                Edit account
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      <Modal
        open={Boolean(tierProduct)}
        onClose={closeTierModal}
        title={tierProduct ? `Edit price tiers — ${tierProduct.name}` : 'Edit price tiers'}
      >
        {tierProduct && (
          <form onSubmit={handleSaveTiers} noValidate className="space-y-4">
            <p className="text-[14px] text-muted">
              Base price {formatKes(tierProduct.price)}. Each tier price replaces the unit price when the item quantity reaches its minimum.
            </p>
            <div className="space-y-2">
              {tierRows.map((row, index) => (
                <div key={index} className="flex items-end gap-2">
                  <div className="flex-1">
                    <label htmlFor={`tier-min-${index}`} className="label">Minimum quantity</label>
                    <input
                      id={`tier-min-${index}`}
                      aria-label={`Minimum quantity ${index + 1}`}
                      type="number"
                      min="2"
                      step="1"
                      value={row.minQuantity}
                      onChange={(e) => setTierRows((prev) => prev.map((item, i) => (
                        i === index ? { ...item, minQuantity: e.target.value } : item
                      )))}
                      className="input font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex-1">
                    <label htmlFor={`tier-price-${index}`} className="label">Tier price (KES)</label>
                    <input
                      id={`tier-price-${index}`}
                      aria-label={`Tier price ${index + 1}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.price}
                      onChange={(e) => setTierRows((prev) => prev.map((item, i) => (
                        i === index ? { ...item, price: e.target.value } : item
                      )))}
                      className="input font-mono tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTierRows((prev) => prev.filter((_, i) => i !== index))}
                    aria-label={`Remove tier ${index + 1}`}
                    className="btn-secondary px-3 py-2 text-[13px]"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setTierRows((prev) => [...prev, { minQuantity: '', price: '' }])}
              disabled={tierRows.length >= 20}
              className="btn-secondary"
            >
              Add tier
            </button>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={closeTierModal} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={tierSaving} className="btn-primary">
                {tierSaving ? 'Saving…' : 'Save tiers'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={addAccountOpen} onClose={() => setAddAccountOpen(false)} title="Add credit account">
        <form onSubmit={handleAddAccount} noValidate className="space-y-4">
          <div>
            <label htmlFor="add-account-customer" className="label">Customer</label>
            <select
              id="add-account-customer"
              value={addAccountForm.customerId}
              onChange={(e) => setAddAccountForm((prev) => ({ ...prev, customerId: e.target.value }))}
              className="input"
            >
              <option value="">Select customer</option>
              {overview.customers.map((customer) => (
                <option key={customer._id} value={customer._id}>
                  {customer.name} — {customer.phone || 'no phone'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-account-limit" className="label">Credit limit (KES)</label>
            <input
              id="add-account-limit"
              type="number"
              min="0"
              step="0.01"
              value={addAccountForm.creditLimit}
              onChange={(e) => setAddAccountForm((prev) => ({ ...prev, creditLimit: e.target.value }))}
              className="input font-mono tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddAccountOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={accountSaving} className="btn-primary">
              {accountSaving ? 'Saving…' : 'Add account'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editAccountTarget)}
        onClose={() => setEditAccountTarget(null)}
        title={editAccountTarget ? `Edit credit account — ${editAccountTarget.name}` : 'Edit credit account'}
      >
        {editAccountTarget && (
          <form onSubmit={handleEditAccount} noValidate className="space-y-4">
            <label className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={Boolean(editAccountForm.isWholesale)}
                onChange={(e) => setEditAccountForm((prev) => ({ ...prev, isWholesale: e.target.checked }))}
              />
              Wholesale credit customer
            </label>
            <div>
              <label htmlFor="edit-account-limit" className="label">Credit limit (KES)</label>
              <input
                id="edit-account-limit"
                type="number"
                min="0"
                step="0.01"
                value={editAccountForm.creditLimit}
                onChange={(e) => setEditAccountForm((prev) => ({ ...prev, creditLimit: e.target.value }))}
                className="input font-mono tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditAccountTarget(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={accountSaving} className="btn-primary">
                {accountSaving ? 'Saving…' : 'Save account'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title={paymentTarget ? `Record credit payment — ${paymentTarget.name}` : 'Record credit payment'}
      >
        {paymentTarget && (
          <form onSubmit={handleRecordPayment} noValidate className="space-y-4">
            <p className="text-[14px] text-muted">
              Outstanding balance: <span className="font-mono font-semibold text-ink">{formatKes(paymentTarget.creditBalance)}</span>
            </p>
            <div>
              <label htmlFor="credit-payment-amount" className="label">Payment amount (KES)</label>
              <input
                id="credit-payment-amount"
                type="number"
                min="0"
                step="0.01"
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm((prev) => ({ ...prev, amount: e.target.value }))}
                className="input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="credit-payment-note" className="label">Note (optional)</label>
              <input
                id="credit-payment-note"
                value={paymentForm.note}
                onChange={(e) => setPaymentForm((prev) => ({ ...prev, note: e.target.value }))}
                className="input"
                placeholder="e.g. Cash drop, M-Pesa ref"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPaymentTarget(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={paymentSaving} className="btn-primary">
                {paymentSaving ? 'Saving…' : 'Record payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </PageLayout>
  );
}
