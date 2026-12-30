import { useCallback, useEffect, useState } from 'react';
import {
  Cpu, Link2, MonitorSmartphone, Pencil, Plus, Power, Printer, RefreshCw,
  Smartphone, Tablet, Unlink,
} from 'lucide-react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { ErrorBanner } from '../components/ui';
import api from '../services/api';
import { getApiErrorMessage } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useDevice } from '../context/DeviceContext';
import { resolveUserPermissions } from '../config/industries';
import {
  DEVICE_TYPES,
  DEVICE_TYPE_LABELS,
  devicePresence,
  formatLastSeen,
} from '../config/branches';
import toast from 'react-hot-toast';

const DEVICE_ICONS = {
  pos_terminal: MonitorSmartphone,
  tablet: Tablet,
  mobile: Smartphone,
  printer: Printer,
  other: Cpu,
};

const PRESENCE_META = {
  online: { label: 'Online', className: 'bg-emerald-50 text-emerald-700 ring-emerald-500/20' },
  offline: { label: 'Offline', className: 'bg-surface-container-high text-muted ring-line' },
  disabled: { label: 'Disabled', className: 'bg-rose-50 text-rose-700 ring-rose-500/20' },
};

const emptyForm = (branch = '') => ({
  name: '',
  branch,
  type: 'pos_terminal',
  serialNumber: '',
  notes: '',
});

export default function Devices() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const {
    pairedDevice,
    pairDevice,
    unpairDevice,
    lastHeartbeatAt,
    isPairedOnline,
    heartbeatError,
  } = useDevice();
  const permissions = resolveUserPermissions(user, settings);
  const canManage = permissions.includes('devices');
  const isAdmin = user?.role === 'admin';

  const [devices, setDevices] = useState([]);
  const [stats, setStats] = useState({ total: 0, active: 0, disabled: 0, online: 0 });
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editDevice, setEditDevice] = useState(null);
  const [form, setForm] = useState(emptyForm(user?.branch || ''));
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');

  const fetchDevices = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (branchFilter) params.branch = branchFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      const { data } = await api.get('/devices', { params });
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      setStats(data.stats || { total: 0, active: 0, disabled: 0, online: 0 });
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to load devices');
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [search, branchFilter, statusFilter]);

  const fetchBranches = useCallback(async () => {
    try {
      const { data } = await api.get('/branches');
      setBranches(Array.isArray(data.branches) ? data.branches : []);
    } catch {
      // Branch metadata is only needed for filters and registration defaults.
    }
  }, []);

  useEffect(() => {
    const run = async () => { await fetchBranches(); };
    void run();
  }, [fetchBranches]);

  useEffect(() => {
    const run = async () => { await fetchDevices(); };
    void run();
  }, [fetchDevices]);

  const activeBranchOptions = branches.filter(
    (branch) => branch.isActive !== false && (isAdmin || branch.name === user?.branch)
  );
  const defaultBranch = user?.branch || activeBranchOptions[0]?.name || '';
  const formBranchOptions = (() => {
    const options = activeBranchOptions.map((branch) => branch.name);
    if (form.branch && !options.includes(form.branch)) options.unshift(form.branch);
    if (!options.length && defaultBranch) options.push(defaultBranch);
    return options;
  })();

  const openAdd = () => {
    setEditDevice(null);
    setForm(emptyForm(defaultBranch));
    setModalOpen(true);
  };

  const openEdit = (device) => {
    setEditDevice(device);
    setForm({
      name: device.name || '',
      branch: device.branch || defaultBranch,
      type: device.type || 'pos_terminal',
      serialNumber: device.serialNumber || '',
      notes: device.notes || '',
    });
    setModalOpen(true);
  };

  const saveDevice = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Device name is required');
    if (!form.branch) return toast.error('Branch is required');
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        branch: form.branch,
        type: form.type,
        serialNumber: form.serialNumber.trim(),
        notes: form.notes.trim(),
      };
      if (editDevice) {
        await api.put(`/devices/${editDevice._id}`, payload);
        toast.success('Device updated');
      } else {
        const { data } = await api.post('/devices', payload);
        toast.success(`Device registered${data?.code ? ` · ${data.code}` : ''}`);
      }
      setModalOpen(false);
      await fetchDevices();
      await fetchBranches();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save device'));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (device) => {
    const nextActive = device.isActive === false;
    if (!nextActive && !confirm(`Disable ${device.name}? This device will stop syncing immediately.`)) return;
    setActingId(device._id);
    try {
      await api.put(`/devices/${device._id}`, { isActive: nextActive });
      if (!nextActive && pairedDevice?._id === device._id) unpairDevice();
      toast.success(nextActive ? `${device.name} enabled` : `${device.name} disabled`);
      await fetchDevices();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update device'));
    } finally {
      setActingId('');
    }
  };

  const handlePair = (device) => {
    if (pairedDevice?._id === device._id) {
      unpairDevice();
      toast.success('Device unpaired from this browser');
      return;
    }
    pairDevice(device);
    toast.success(`This browser is now paired to ${device.name}`);
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Devices" subtitle="POS terminals, tablets and branch hardware pairing" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8 space-y-6">
          <ErrorBanner message={loadError} onRetry={fetchDevices} onDismiss={() => setLoadError('')} />

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <MonitorSmartphone className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-[18px] font-extrabold text-on-surface">Device registry &amp; pairing</h1>
                <p className="text-[13.5px] text-on-surface-variant/70 mt-0.5">
                  Register every till with its branch, pair this browser to a device and monitor live heartbeats.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="devices-add-button"
              onClick={openAdd}
              disabled={!canManage}
              className="btn-primary min-h-10 px-4 text-[13px] flex-shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Register Device
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4" data-testid="device-kpi-total">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Registered devices</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.total}</p>
            </div>
            <div className="card p-4" data-testid="device-kpi-online">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Online now</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.online}</p>
              <p className="text-[13px] text-muted mt-0.5">Heartbeat within 5 min</p>
            </div>
            <div className="card p-4" data-testid="device-kpi-active">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Active</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.active}</p>
            </div>
            <div className="card p-4" data-testid="device-kpi-disabled">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Disabled</p>
              <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.disabled}</p>
            </div>
          </div>

          {pairedDevice && (
            <section
              data-testid="device-paired-banner"
              className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link2 className="w-4 h-4 text-primary" aria-hidden="true" />
                  <p className="text-[13.5px] font-bold text-on-surface">
                    This browser is paired to {pairedDevice.name}
                  </p>
                  <span className="font-mono text-[13px] text-primary">{pairedDevice.code}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ring-1 ring-inset ${
                    isPairedOnline ? PRESENCE_META.online.className : PRESENCE_META.offline.className
                  }`}>
                    {isPairedOnline ? 'Online' : 'Offline'}
                  </span>
                </div>
                <p className="text-[13px] text-muted mt-1">
                  {heartbeatError
                    || (isPairedOnline
                      ? `Heartbeat healthy · last seen ${formatLastSeen(lastHeartbeatAt)}`
                      : lastHeartbeatAt
                        ? `Last heartbeat ${formatLastSeen(lastHeartbeatAt)}`
                        : 'Waiting for first heartbeat')}
                  {pairedDevice.branch ? ` · ${pairedDevice.branch}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { unpairDevice(); toast.success('Device unpaired from this browser'); }}
                className="btn-secondary min-h-9 px-3 text-[13px] flex-shrink-0"
                aria-label="Unpair this device"
              >
                <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                Unpair
              </button>
            </section>
          )}

          <section className="card overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-on-surface">Registered devices</h2>
                <p className="text-[13px] text-muted">Disabling a device blocks future heartbeats and clears its pairing on the next check-in.</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  aria-label="Search devices"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, code or serial…"
                  className="input sm:w-56"
                />
                {isAdmin && (
                  <select
                    aria-label="Branch filter"
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    className="input sm:w-44"
                  >
                    <option value="">All branches</option>
                    {branches.map((branch) => (
                      <option key={branch._id} value={branch.name}>{branch.name}</option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Status filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="input sm:w-36"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
                <button
                  type="button"
                  onClick={fetchDevices}
                  disabled={loading}
                  className="btn-secondary min-h-9 px-3 text-[13px]"
                  aria-label="Refresh devices"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {Array(3).fill(0).map((_, i) => <div key={i} className="h-16 rounded-lg bg-surface-container-low animate-pulse" />)}
              </div>
            ) : devices.length === 0 ? (
              <div className="p-10 text-center text-muted">
                <p className="text-[13.5px]">No devices match this view.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-surface-container-low text-muted uppercase text-[12px] tracking-wide">
                    <tr>
                      <th className="px-4 py-2.5 font-bold">Device</th>
                      <th className="px-4 py-2.5 font-bold">Branch</th>
                      <th className="px-4 py-2.5 font-bold">Type</th>
                      <th className="px-4 py-2.5 font-bold">Status</th>
                      <th className="px-4 py-2.5 font-bold">Last seen</th>
                      <th className="px-4 py-2.5 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {devices.map((device) => {
                      const presence = devicePresence(device);
                      const presenceMeta = PRESENCE_META[presence];
                      const paired = pairedDevice?._id === device._id;
                      const Icon = DEVICE_ICONS[device.type] || MonitorSmartphone;
                      return (
                        <tr key={device._id} data-testid={`device-row-${device.code}`}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-muted flex-shrink-0">
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="font-bold text-on-surface">{device.name}</p>
                                  {paired && (
                                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-bold text-primary">
                                      Paired
                                    </span>
                                  )}
                                </div>
                                <p className="font-mono text-[13px] text-primary">{device.code}</p>
                                {device.serialNumber && (
                                  <p className="text-[13px] text-muted">SN {device.serialNumber}</p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-on-surface whitespace-nowrap">{device.branch}</td>
                          <td className="px-4 py-3 text-muted whitespace-nowrap">
                            {DEVICE_TYPE_LABELS[device.type] || device.type}
                            {device.notes && <p className="text-[13px] text-muted/80 max-w-[220px] truncate">{device.notes}</p>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ring-1 ring-inset ${presenceMeta.className}`}>
                              {presenceMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-muted whitespace-nowrap">
                            {formatLastSeen(device.lastSeenAt)}
                            {device.lastSeenByName && (
                              <p className="text-[13px] text-muted/80">{device.lastSeenByName}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePair(device)}
                                disabled={!paired && device.isActive === false}
                                className={paired ? 'btn-secondary min-h-8 px-2.5 text-[13px]' : 'btn-primary min-h-8 px-2.5 text-[13px]'}
                                aria-label={`${paired ? 'Unpair' : 'Pair'} ${device.name}`}
                              >
                                {paired ? 'Unpair' : 'Pair'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(device)}
                                disabled={!canManage}
                                className="btn-secondary min-h-8 px-2.5 text-[13px]"
                                aria-label={`Edit ${device.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleActive(device)}
                                disabled={!canManage || actingId === device._id}
                                className={`btn-secondary min-h-8 px-2.5 text-[13px] ${device.isActive === false ? '' : 'text-error'}`}
                                aria-label={`${device.isActive === false ? 'Enable' : 'Disable'} ${device.name}`}
                              >
                                <Power className="w-3.5 h-3.5" aria-hidden="true" />
                                {actingId === device._id ? 'Saving…' : device.isActive === false ? 'Enable' : 'Disable'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
          <div role="dialog" aria-modal="true" aria-label={editDevice ? 'Edit device' : 'Register device'} className="modal-panel max-w-md w-full p-[24px]">
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[14px] font-bold text-on-surface">{editDevice ? 'Edit Device' : 'Register Device'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="btn-icon" aria-label="Close device modal">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={saveDevice} className="space-y-[14px]" noValidate>
              <div>
                <label className="label" htmlFor="device-name">Device Name</label>
                <input
                  id="device-name"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="input"
                  placeholder="e.g. Front Till 1"
                />
              </div>
              <div className="grid grid-cols-2 gap-[12px]">
                <div>
                  <label className="label" htmlFor="device-branch">Branch</label>
                  <select
                    id="device-branch"
                    value={form.branch}
                    disabled={!isAdmin}
                    onChange={(e) => setForm((p) => ({ ...p, branch: e.target.value }))}
                    className="input"
                  >
                    {formBranchOptions.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="device-type">Type</label>
                  <select
                    id="device-type"
                    value={form.type}
                    onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                    className="input"
                  >
                    {DEVICE_TYPES.map((type) => (
                      <option key={type.key} value={type.key}>{type.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="device-serial">Serial Number / Asset Tag</label>
                <input
                  id="device-serial"
                  value={form.serialNumber}
                  onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
                  className="input"
                  placeholder="Optional"
                />
              </div>
              <div>
                <label className="label" htmlFor="device-notes">Notes</label>
                <textarea
                  id="device-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  className="input resize-none"
                  placeholder="Optional"
                />
              </div>
              {editDevice && (
                <div className="rounded-xl border border-line bg-surface-container-low px-3 py-2 text-[13px] text-muted">
                  Device code: <span className="font-mono font-bold text-primary">{editDevice.code}</span>
                </div>
              )}
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary flex-1 justify-center">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                  {saving ? 'Saving…' : editDevice ? 'Update Device' : 'Register Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
