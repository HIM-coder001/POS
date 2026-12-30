import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Check, MapPin, Pencil, Plus, Power, RefreshCw } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { ErrorBanner } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { resolveUserPermissions } from '../config/industries';
import { formatBranchLimit } from '../config/branches';
import toast from 'react-hot-toast';

const emptyForm = () => ({ name: '', location: '', phone: '' });

export default function Branches() {
  const { user, updateUser } = useAuth();
  const { settings, refreshSettings } = useSettings();
  const navigate = useNavigate();
  const permissions = resolveUserPermissions(user, settings);
  const canManage = permissions.includes('branches');
  const isAdmin = user?.role === 'admin';

  const [branches, setBranches] = useState([]);
  const [meta, setMeta] = useState({ plan: null, limit: null, used: 0, currentBranch: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editBranch, setEditBranch] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState('');
  const [switchingId, setSwitchingId] = useState('');

  const fetchBranches = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await api.get('/branches');
      setBranches(Array.isArray(data.branches) ? data.branches : []);
      setMeta({
        plan: data.plan ?? null,
        limit: data.limit ?? null,
        used: data.used ?? 0,
        currentBranch: data.currentBranch || user?.branch || '',
      });
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to load branches');
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const run = async () => { await fetchBranches(); };
    void run();
  }, [fetchBranches]);

  const activeCount = branches.filter((b) => b.isActive !== false).length;
  const atLimit = typeof meta.limit === 'number' && meta.used >= meta.limit;
  const addDisabled = !isAdmin || atLimit;

  const openAdd = () => {
    setEditBranch(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (branch) => {
    setEditBranch(branch);
    setForm({
      name: branch.name,
      location: branch.location || '',
      phone: branch.phone || '',
    });
    setModalOpen(true);
  };

  const saveBranch = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Branch name is required');
    setSaving(true);
    try {
      if (editBranch) {
        await api.put(`/branches/${editBranch._id}`, {
          location: form.location.trim(),
          phone: form.phone.trim(),
        });
        toast.success('Branch updated');
      } else {
        await api.post('/branches', {
          name: form.name.trim(),
          location: form.location.trim(),
          phone: form.phone.trim(),
        });
        toast.success('Branch created');
      }
      setModalOpen(false);
      await fetchBranches();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save branch'));
    } finally {
      setSaving(false);
    }
  };

  const toggleBranch = async (branch) => {
    const nextActive = branch.isActive === false;
    if (!nextActive && !confirm(`Disable ${branch.name}? Devices on this branch will be signed out.`)) return;
    setTogglingId(branch._id);
    try {
      await api.put(`/branches/${branch._id}`, { isActive: nextActive });
      toast.success(nextActive ? `${branch.name} enabled` : `${branch.name} disabled`);
      await fetchBranches();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update branch'));
    } finally {
      setTogglingId('');
    }
  };

  const switchBranch = async (branch) => {
    if (branch.isActive === false || branch.isCurrent) return;
    setSwitchingId(branch._id);
    try {
      const { data } = await api.post(`/branches/${branch._id}/switch`);
      updateUser({
        branch: data.branch,
        permissions: data.permissions,
      });
      await refreshSettings();
      toast.success(`Switched to ${data.branch}`);
      navigate('/dashboard');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to switch branch'));
    } finally {
      setSwitchingId('');
    }
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Branches" subtitle="Outlets, locations and branch switching" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8 space-y-6">
          <ErrorBanner message={loadError} onRetry={fetchBranches} onDismiss={() => setLoadError('')} />

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <Building2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-[18px] font-extrabold text-on-surface">Multi-branch network</h1>
                <p className="text-[13.5px] text-on-surface-variant/70 mt-0.5">
                  Each branch keeps its own sales, stock, staff and paired devices under one business subscription.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="branches-add-button"
              onClick={openAdd}
              disabled={addDisabled}
              title={!isAdmin ? 'Only admins can create branches' : atLimit ? 'Plan branch limit reached' : undefined}
              className="btn-primary min-h-10 px-4 text-[13px] flex-shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Branch
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4" data-testid="branches-kpi-active">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Active branches</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{activeCount}</p>
              <p className="text-[13px] text-muted mt-0.5">{meta.used} counted on plan</p>
            </div>
            <div className="card p-4" data-testid="branches-kpi-limit">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Plan limit</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{formatBranchLimit(meta.limit)}</p>
              <p className="text-[13px] text-muted mt-0.5 capitalize">{meta.plan || 'No active plan'}</p>
            </div>
            <div className="card p-4" data-testid="branches-kpi-current">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Current branch</p>
              <p className="text-[13.5px] font-extrabold text-on-surface mt-2 break-words">{meta.currentBranch || '—'}</p>
            </div>
            <div className="card p-4" data-testid="branches-kpi-managed">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Branches visible</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{branches.length}</p>
              <p className="text-[13px] text-muted mt-0.5">{isAdmin ? 'Business-wide' : 'Your branch'}</p>
            </div>
          </div>

          {!canManage && (
            <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[13px] text-muted">
              You can view branches. Managing them requires the branch management permission.
            </div>
          )}

          {isAdmin && atLimit && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
              Your {meta.plan || 'current'} plan allows {formatBranchLimit(meta.limit)} active branches. Disable a branch or upgrade the plan before adding another.
            </div>
          )}

          <section className="card overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line/70 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-on-surface">Branch directory</h2>
                <p className="text-[13px] text-muted">Branch names are permanent once created; location and phone can be updated.</p>
              </div>
              <button
                type="button"
                onClick={fetchBranches}
                disabled={loading}
                className="btn-secondary min-h-9 px-3 text-[13px]"
                aria-label="Refresh branches"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {Array(3).fill(0).map((_, i) => <div key={i} className="h-20 rounded-lg bg-surface-container-low animate-pulse" />)}
              </div>
            ) : branches.length === 0 ? (
              <div className="p-10 text-center text-muted">
                <p className="text-[13.5px]">No branches found.</p>
              </div>
            ) : (
              <div className="divide-y divide-line/70">
                {branches.map((branch) => {
                  const active = branch.isActive !== false;
                  const isCurrent = branch.isCurrent || branch.name === meta.currentBranch;
                  const canDisable = isAdmin && !branch.isMain && !isCurrent && active;
                  return (
                    <div
                      key={branch._id}
                      data-testid={`branch-row-${branch.name}`}
                      className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${active ? '' : 'opacity-70'}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-[13.5px] font-bold text-on-surface truncate">{branch.name}</p>
                          {branch.isMain && (
                            <span className="badge badge-blue">Main</span>
                          )}
                          {isCurrent && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-500/20">
                              Current branch
                            </span>
                          )}
                          {!active && (
                            <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-[12px] font-bold text-muted">
                              Disabled
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-muted mt-1 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                          {[branch.location, branch.phone].filter(Boolean).join(' · ') || 'No location or phone recorded'}
                        </p>
                        <p className="text-[13px] text-muted mt-1 tabular-nums">
                          {branch.userCount ?? 0} active user{(branch.userCount ?? 0) === 1 ? '' : 's'} · {branch.deviceCount ?? 0} active device{(branch.deviceCount ?? 0) === 1 ? '' : 's'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                        {isAdmin && active && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => switchBranch(branch)}
                            disabled={switchingId === branch._id}
                            className="btn-primary min-h-9 px-3 text-[13px]"
                            aria-label={`Switch to ${branch.name}`}
                          >
                            {switchingId === branch._id ? 'Switching…' : 'Switch here'}
                          </button>
                        )}
                        {isCurrent && isAdmin && (
                          <span className="inline-flex items-center gap-1 text-[13px] font-bold text-primary px-1">
                            <Check className="w-4 h-4" aria-hidden="true" />
                            Active
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(branch)}
                          disabled={!canManage}
                          className="btn-secondary min-h-9 px-3 text-[13px]"
                          aria-label={`Edit ${branch.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        {canDisable && (
                          <button
                            type="button"
                            onClick={() => toggleBranch(branch)}
                            disabled={!canManage || togglingId === branch._id}
                            className="btn-secondary min-h-9 px-3 text-[13px] text-error"
                            aria-label={`Disable ${branch.name}`}
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                            {togglingId === branch._id ? 'Disabling…' : 'Disable'}
                          </button>
                        )}
                        {isAdmin && !active && (
                          <button
                            type="button"
                            onClick={() => toggleBranch(branch)}
                            disabled={!canManage || togglingId === branch._id}
                            className="btn-secondary min-h-9 px-3 text-[13px]"
                            aria-label={`Enable ${branch.name}`}
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                            {togglingId === branch._id ? 'Enabling…' : 'Enable'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {modalOpen && (
        <div
          className="modal-overlay"
          onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-label={editBranch ? 'Edit branch' : 'Add branch'} className="modal-panel max-w-md w-full p-[24px]">
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[14px] font-bold text-on-surface">{editBranch ? 'Edit Branch' : 'Add Branch'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="btn-icon" aria-label="Close branch modal">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={saveBranch} className="space-y-[14px]" noValidate>
              <div>
                <label className="label" htmlFor="branch-name">Branch Name</label>
                <input
                  id="branch-name"
                  required
                  value={form.name}
                  disabled={Boolean(editBranch)}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="input"
                  placeholder="e.g. Westlands Branch"
                />
                {editBranch && (
                  <p className="text-[13px] text-muted mt-1">Branch names cannot be changed after creation.</p>
                )}
              </div>
              <div>
                <label className="label" htmlFor="branch-location">Location</label>
                <input
                  id="branch-location"
                  value={form.location}
                  onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                  className="input"
                  placeholder="Building, street or area"
                />
              </div>
              <div>
                <label className="label" htmlFor="branch-phone">Phone</label>
                <input
                  id="branch-phone"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  className="input"
                  placeholder="+254 7XX XXX XXX"
                />
              </div>
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary flex-1 justify-center">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                  {saving ? 'Saving…' : editBranch ? 'Update Branch' : 'Create Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
