/* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

import { useState, useEffect, useCallback, useRef } from 'react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import api from '../services/api';
import toast from 'react-hot-toast';
import {
  useTheme,
  COLOR_PRESETS,
  resolveColorName,
  normalizeBrand,
  normalizeBrandName,
} from '../context/ThemeContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import ReceiptPaper from '../components/checkout/ReceiptPaper';
import {
  INDUSTRIES as INDUSTRY_PROFILES,
  MODULES,
  ROLE_KEYS as ROLES,
  PERMISSIONS as ALL_PERMISSIONS,
  ROLE_DEFAULTS,
  ROLE_META,
  defaultModulesFor,
  normalizeEnabledModules,
  normalizeIndustryKey,
} from '../config/industries';
import { getReceiptSample } from '../config/receiptSamples';

// ── Constants ────────────────────────────────────────────────────────────────
const CURRENCIES = [{code:'KES',label:'KES — Kenyan Shilling'},{code:'USD',label:'USD — US Dollar'},{code:'EUR',label:'EUR — Euro'},{code:'GBP',label:'GBP — British Pound'},{code:'UGX',label:'UGX — Ugandan Shilling'},{code:'TZS',label:'TZS — Tanzanian Shilling'}];
const TIMEZONES  = ['Africa/Nairobi','Africa/Kampala','Africa/Dar_es_Salaam','Africa/Lagos','Africa/Johannesburg','Europe/London','UTC'];
const PAYMENT_GATEWAYS = [
  { key:'mpesa',  label:'M-Pesa (Safaricom)',   icon:'phone_android',  color:'text-emerald-600', bg:'bg-emerald-50' },
  { key:'card',   label:'Card (Visa/Mastercard)',icon:'credit_card',    color:'text-blue-600',    bg:'bg-blue-50'   },
  { key:'cash',   label:'Cash',                  icon:'payments',       color:'text-gray-600',    bg:'bg-gray-50'   },
  { key:'split',  label:'Split Payment',         icon:'call_split',     color:'text-violet-600',  bg:'bg-violet-50' },
];

const SECTION_GROUPS = [
  { title: null, items: [{ key:'business', label:'Business', icon:'storefront' }] },
  { title: null, items: [
    { key:'modules',   label:'Modules',           icon:'extension'            },
    { key:'branding',  label:'Branding',         icon:'palette'              },
    { key:'locations', label:'Locations',         icon:'location_on'          },
    { key:'users',     label:'Users',             icon:'group'                },
    { key:'roles',     label:'Roles',             icon:'admin_panel_settings' },
    { key:'payments',  label:'Payment Accounts',  icon:'account_balance'      },
    { key:'gateways',  label:'Payment Gateways',  icon:'credit_card'          },
    { key:'receipt',   label:'Receipt',           icon:'receipt_long'         },
    { key:'numbering', label:'Numbering',         icon:'tag'                  },
  ]},
];

// ── Reusable UI ──────────────────────────────────────────────────────────────
const Toggle = ({ checked, onChange, disabled = false }) => (
  <button type="button" role="switch" aria-checked={checked}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex w-[44px] h-[24px] rounded-full transition-colors duration-200 flex-shrink-0
      ${checked ? 'bg-primary' : 'bg-black/20'} ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}>
    <span className={`absolute top-[3px] left-[3px] w-[18px] h-[18px] bg-white rounded-full shadow-sm
      transition-transform duration-200 ${checked ? 'translate-x-[20px]' : 'translate-x-0'}`} />
  </button>
);

const RuleRow = ({ icon, label, description, checked, onChange }) => (
  <div className="flex items-start justify-between gap-[16px] py-[16px] border-b border-black/[0.05] last:border-0">
    <div className="flex items-start gap-[12px]">
      <div className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center flex-shrink-0 mt-[1px]">
        <span className="material-symbols-outlined text-on-surface-variant/60" style={{ fontSize: '16px' }}>{icon}</span>
      </div>
      <div>
        <p className="text-[13px] font-semibold text-on-surface leading-none">{label}</p>
        <p className="text-[13.5px] text-on-surface-variant/60 mt-[4px] leading-snug max-w-lg">{description}</p>
      </div>
    </div>
    <Toggle checked={checked} onChange={onChange} />
  </div>
);

const SectionCard = ({ icon, title, subtitle, children }) => (
  <div className="card overflow-hidden">
    <div className="px-5 sm:px-6 py-4 border-b border-line/80 flex items-center gap-3">
      <span className="material-symbols-outlined icon-fill text-primary" style={{ fontSize: '18px' }}>{icon}</span>
      <div>
        <h2 className="text-base font-bold tracking-[-0.01em] text-on-surface">{title}</h2>
        {subtitle && <p className="text-[13.5px] text-on-surface-variant mt-1">{subtitle}</p>}
      </div>
    </div>
    <div className="p-4 sm:p-6">{children}</div>
  </div>
);

const SaveBar = ({ saving, onSave }) => (
  <div className="flex justify-end pt-[4px]">
    <button onClick={onSave} disabled={saving} className="btn-primary py-[10px] px-[24px]">
      {saving
        ? <><span className="material-symbols-outlined animate-spin" style={{ fontSize: '16px' }}>progress_activity</span>Saving…</>
        : <><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>save</span>Save Changes</>}
    </button>
  </div>
);

// ── Roles & Permissions Section ───────────────────────────────────────────────
function RolesSection({ users, fetchUsers, rolePermissions, onSaveRolePermissions, saving }) {
  const [editingRole, setEditingRole] = useState(null); // role key | null
  const [perms, setPerms] = useState(() => ({
    ...ROLE_DEFAULTS,
    ...(rolePermissions || {}),
    admin: ROLE_DEFAULTS.admin,
  }));

  useEffect(() => { fetchUsers(); }, []);

  const userCountByRole = (role) => users.filter(u => u.role === role && u.isActive !== false).length;
  const groups = [...new Set(ALL_PERMISSIONS.map(p => p.group))];

  const togglePerm = (role, key) => {
    if (role === 'admin') return; // admin always has all
    setPerms(prev => {
      const cur = prev[role];
      return { ...prev, [role]: cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key] };
    });
  };

  return (
    <div className="space-y-[16px]">
      {/* Header row */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[14px] font-bold text-on-surface">Roles & Permissions</h2>
          <p className="text-[13.5px] text-on-surface-variant/60 mt-[2px]">Configure what each role can see and do. Changes apply to all users with that role.</p>
        </div>
        <button
          type="button"
          onClick={() => onSaveRolePermissions(perms)}
          disabled={saving}
          className="btn-primary py-[8px] px-[16px]">
          <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>{saving ? 'progress_activity' : 'save'}</span>
          {saving ? 'Saving…' : 'Save Permissions'}
        </button>
      </div>

      {/* Role list */}
      <div className="card overflow-hidden">
        {Object.entries(ROLE_META).map(([roleKey, meta], idx) => {
          const count = userCountByRole(roleKey);
          const permCount = perms[roleKey]?.length ?? 0;
          const isLast = idx === Object.keys(ROLE_META).length - 1;
          return (
            <div key={roleKey}
              className={`flex flex-wrap items-center gap-x-[14px] gap-y-[10px] px-[16px] py-[14px] hover:bg-[#fafbff] transition-colors sm:flex-nowrap sm:px-[20px] sm:py-[16px] ${!isLast ? 'border-b border-black/[0.05]' : ''}`}>
              {/* Icon */}
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${meta.iconBg}`}>
                <span className={`material-symbols-outlined icon-fill ${meta.iconColor}`} style={{fontSize:'20px'}}>{meta.icon}</span>
              </div>
              {/* Name + desc */}
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-bold text-on-surface">{meta.label}</p>
                <p className="text-[13px] text-on-surface-variant/55 mt-[1px] sm:text-[13.5px]">{meta.desc}</p>
              </div>
              {/* Stats */}
              <div className="flex w-full items-center justify-between gap-[10px] pl-[54px] sm:w-auto sm:flex-shrink-0 sm:justify-start sm:gap-[16px] sm:pl-0">
                <span className="text-[12.5px] text-on-surface-variant/60 sm:text-[13.5px]">
                  <span className="font-bold text-on-surface">{count}</span> user{count !== 1 ? 's' : ''}
                </span>
                <span className="text-[12.5px] text-on-surface-variant/60 sm:text-[13.5px]">
                  <span className="font-bold text-on-surface">{permCount}</span> perm{permCount !== 1 ? 's' : ''}
                </span>
                {roleKey !== 'admin' && (
                  <button
                    onClick={() => setEditingRole(editingRole === roleKey ? null : roleKey)}
                    className={`flex items-center gap-[5px] text-[13px] font-semibold px-[10px] py-[6px] rounded-lg border transition-all sm:text-[13.5px] sm:px-[12px]
                      ${editingRole === roleKey ? 'bg-primary text-on-primary border-primary' : 'border-black/[0.10] text-on-surface hover:bg-surface-container-low'}`}>
                    <span className="material-symbols-outlined" style={{fontSize: '16px'}}>
                      {editingRole === roleKey ? 'expand_less' : 'edit'}
                    </span>
                    {editingRole === roleKey ? 'Done' : 'Edit'}
                  </button>
                )}
                {roleKey === 'admin' && (
                  <span className="text-[13px] text-on-surface-variant/40 italic">All access</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Permission editor panel — slides in below selected role */}
      {editingRole && editingRole !== 'admin' && (
        <div className="card p-[20px] animate-fade-in">
          <div className="flex items-center gap-[10px] mb-[16px]">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${ROLE_META[editingRole].iconBg}`}>
              <span className={`material-symbols-outlined icon-fill ${ROLE_META[editingRole].iconColor}`} style={{fontSize:'16px'}}>{ROLE_META[editingRole].icon}</span>
            </div>
            <div>
              <p className="text-[13.5px] font-bold text-on-surface">{ROLE_META[editingRole].label} Permissions</p>
              <p className="text-[13px] text-on-surface-variant/55">Check to grant, uncheck to revoke. Save permissions to apply them across the team.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-[24px] gap-y-[0px]">
            {groups.map(group => (
              <div key={group} className="mb-[14px]">
                <p className="text-[13px] font-bold uppercase tracking-[0.09em] text-on-surface-variant/50 mb-[8px]">{group}</p>
                <div className="space-y-[4px]">
                  {ALL_PERMISSIONS.filter(p => p.group === group).map(p => {
                    const checked = perms[editingRole]?.includes(p.key) ?? false;
                    return (
                      <label key={p.key}
                        className="flex items-center gap-[10px] px-[10px] py-[7px] rounded-lg hover:bg-surface-container-low cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePerm(editingRole, p.key)}
                          className="w-[15px] h-[15px] rounded accent-primary cursor-pointer flex-shrink-0"
                        />
                        <span className={`text-[14px] ${checked ? 'text-on-surface font-medium' : 'text-on-surface-variant/60'}`}>
                          {p.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-[14px] border-t border-black/[0.05] mt-[4px]">
            <p className="text-[13px] text-on-surface-variant/40">
              {perms[editingRole]?.length ?? 0} of {ALL_PERMISSIONS.length} permissions enabled
            </p>
            <div className="flex gap-[8px]">
              <button onClick={() => setPerms(p => ({...p, [editingRole]: []}))}
                className="text-[13.5px] text-on-surface-variant/60 hover:text-error px-[10px] py-[5px] rounded-lg hover:bg-red-50">
                Clear all
              </button>
              <button onClick={() => setPerms(p => ({...p, [editingRole]: ROLE_DEFAULTS[editingRole]}))}
                className="btn-secondary text-[13.5px] py-[5px] px-[12px]">
                Reset to default
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Settings() {
  const [active, setActive] = useState('business');
  const [fetching, setFetching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);
  const [hexInput, setHexInput] = useState('087F5B');
  const brandSaveTimer = useRef(null);
  const { setThemeColor } = useTheme();
  const { refreshSettings } = useSettings();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  // Business settings form
  const [biz, setBiz] = useState({
    name:'Beauty Park', address:'Nairobi', phone:'+254 7XX XXX XXX',
    email:'info@business.co.ke', kraPin:'A001234567Z', industry:'Clothing & Apparel',
    logoUrl:'', currency:'KES', timezone:'Africa/Nairobi', vatEnabled:true, vatRate:16,
    receiptHeader:'Thank you for shopping with us!',
    receiptFooter:'Goods once sold cannot be returned. Thank you!',
    receiptShowLogo:true, preventOverselling:true, requireManagerApprovalRemove:false,
    allowDiscounts:true, requireCustomerOnSale:false, allowRefunds:true,
    receiptPrefix:'POS', receiptNextNum:1,
    brandColor:'#087F5B', brandColorName:'Duka Emerald',
    receiptPhone:'', receiptAddress:'',
    receiptFontType:'Arial', receiptFontSize:'medium',
    receiptShowTaxBreakdown:false, receiptShowServedBy:true, receiptShowDateTime:true,
    businessType: null, enabledModules: [], rolePermissions: {}, paymentAccounts: [],
  });
  const activeModules = normalizeEnabledModules(biz.businessType, biz.enabledModules);
  const industryProfile = INDUSTRY_PROFILES.find(profile => profile.key === (biz.businessType || 'general_retail'))
    || INDUSTRY_PROFILES[0];
  const paymentAccounts = Array.isArray(biz.paymentAccounts) ? biz.paymentAccounts : [];
  const setPaymentAccounts = (updater) => setBiz(prev => {
    const current = Array.isArray(prev.paymentAccounts) ? prev.paymentAccounts : [];
    return { ...prev, paymentAccounts: typeof updater === 'function' ? updater(current) : updater };
  });
  const sb = (k, v) => setBiz(p => ({ ...p, [k]: v }));
  const persistBrandColor = useCallback(async (hex, colorName) => {
    try {
      await api.put('/settings', { brandColor: hex, brandColorName: colorName });
      refreshSettings();
      toast.success('Brand colour saved');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save brand colour');
    }
  }, [refreshSettings]);
  const queueBrandColorSave = useCallback((hex, colorName, immediate) => {
    if (brandSaveTimer.current) {
      clearTimeout(brandSaveTimer.current);
      brandSaveTimer.current = null;
    }
    if (immediate) {
      persistBrandColor(hex, colorName);
      return;
    }
    brandSaveTimer.current = setTimeout(() => {
      brandSaveTimer.current = null;
      persistBrandColor(hex, colorName);
    }, 250);
  }, [persistBrandColor]);
  useEffect(() => () => {
    if (brandSaveTimer.current) clearTimeout(brandSaveTimer.current);
  }, []);
  const applyBrandColor = (hex, name = '', immediate = true) => {
    const colorName = name || resolveColorName(hex, COLOR_PRESETS);
    sb('brandColor', hex);
    sb('brandColorName', colorName);
    setHexInput(hex.replace('#', ''));
    setThemeColor(hex, colorName);
    queueBrandColorSave(hex, colorName, immediate);
  };
  const persistBiz = async (nextBiz) => {
    if (brandSaveTimer.current) {
      clearTimeout(brandSaveTimer.current);
      brandSaveTimer.current = null;
    }
    setSaving(true);
    try {
      await api.put('/settings', nextBiz);
      toast.success('Settings saved');
      refreshSettings();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  // Users state
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [userForm, setUserForm] = useState({ name:'', email:'', password:'', role:'cashier', branch: user?.branch || 'Main Branch' });
  const su = (k, v) => setUserForm(p => ({ ...p, [k]: v }));

  // Locations / branches state (backed by /api/branches)
  const [locations, setLocations] = useState([]);
  const [showLocModal, setShowLocModal] = useState(false);
  const [editLoc, setEditLoc] = useState(null);
  const [locForm, setLocForm] = useState({ name:'', address:'', phone:'' });

  // Gateway toggles — keys match DB field names: gatewayMpesa, gatewayCash, etc.
  const [gatewayEnabled, setGatewayEnabled] = useState({ mpesa:true, card:true, cash:true, split:true });
  const [showAccModal, setShowAccModal] = useState(false);
  const [accForm, setAccForm] = useState({ name:'', type:'cash', number:'' });

  // Roles state (display only — roles are enum in backend)
  // Plan state removed
  useEffect(() => {
    api.get('/settings')
      .then(({ data }) => {
        if (data) {
          const normalizedType = normalizeIndustryKey(data.businessType);
          const normalizedColor = normalizeBrand(data.brandColor, data.brandColorName);
          const normalizedColorName = normalizeBrandName(data.brandColorName)
            || resolveColorName(normalizedColor, COLOR_PRESETS);
          setBiz(f => ({
            ...f,
            ...data,
            brandColor: normalizedColor,
            brandColorName: normalizedColorName,
            businessType: normalizedType,
            enabledModules: normalizeEnabledModules(normalizedType, data.enabledModules),
            rolePermissions: data.rolePermissions || {},
            paymentAccounts: Array.isArray(data.paymentAccounts) ? data.paymentAccounts : [],
          }));
          if (data.brandColor) {
            setThemeColor(normalizedColor, normalizedColorName);
            if (/^#[0-9a-fA-F]{6}$/.test(normalizedColor)) {
              setHexInput(normalizedColor.slice(1));
            }
          }
          // Load gateway toggles from DB
          setGatewayEnabled({
            mpesa: data.gatewayMpesa !== false,
            card:  data.gatewayCard  !== false,
            cash:  data.gatewayCash  !== false,
            split: data.gatewaySplit !== false,
          });
        }
      })
      .catch(() => toast.error('Failed to load settings'))
      .finally(() => setFetching(false));
  }, []);

  // Req 5.7: On load, if brandColorName is empty/absent, resolve from brandColor
  useEffect(() => {
    if (!biz.brandColorName) {
      sb('brandColorName', resolveColorName(biz.brandColor, COLOR_PRESETS));
    }
  }, []);

  const fetchLocations = useCallback(async () => {
    try {
      const { data } = await api.get('/branches');
      const list = Array.isArray(data?.branches) ? data.branches : [];
      setLocations(list.map(branch => ({
        _id: branch._id,
        name: branch.name,
        address: branch.location || '',
        phone: branch.phone || '',
        isMain: Boolean(branch.isMain),
        isActive: branch.isActive !== false,
        isCurrent: Boolean(branch.isCurrent),
      })));
    } catch {
      toast.error('Failed to load branches');
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    setUsersLoading(true);
    try { const { data } = await api.get('/users'); setUsers(data); }
    catch { toast.error('Failed to load users'); }
    finally { setUsersLoading(false); }
  }, []);

  useEffect(() => { fetchLocations(); }, [fetchLocations]);
  useEffect(() => { if (active === 'users') fetchUsers(); }, [active]);

  const saveBiz = async () => {
    const rate = Number(biz.vatRate);
    if (biz.vatEnabled && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
      return toast.error('VAT rate must be between 0 and 100');
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(biz.brandColor)) {
      return toast.error('Brand colour must be a 6-digit hex code');
    }
    await persistBiz({ ...biz, vatRate: Number.isFinite(rate) ? rate : 0 });
  };

  const saveRolePermissions = async (perms) => {
    setSavingRoles(true);
    try {
      const payload = {
        ...Object.fromEntries(ROLES.filter(role => role !== 'admin').map(role => [role, perms[role] || []])),
      };
      await api.put('/settings', { rolePermissions: payload });
      setBiz(prev => ({ ...prev, rolePermissions: payload }));
      toast.success('Role permissions saved');
      refreshSettings();
      fetchUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setSavingRoles(false);
    }
  };

  const saveGateways = async () => {
    setSaving(true);
    try {
      await api.put('/settings', {
        gatewayMpesa: gatewayEnabled.mpesa,
        gatewayCard:  gatewayEnabled.card,
        gatewayCash:  gatewayEnabled.cash,
        gatewaySplit: gatewayEnabled.split,
      });
      toast.success('Gateway settings saved');
      refreshSettings(); // update Checkout immediately
    }
    catch { toast.error('Save failed'); }
    finally { setSaving(false); }
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    try {
      if (editUser) {
        const payload = { ...userForm };
        if (!payload.password) delete payload.password;
        await api.put(`/users/${editUser._id}`, payload);
        toast.success('User updated');
      } else {
        await api.post('/users', userForm);
        toast.success('User created');
      }
      setShowUserModal(false);
      fetchUsers();
    } catch (err) { toast.error(err.response?.data?.message || 'Save failed'); }
  };

  const handleDeactivateUser = async (u) => {
    if (!confirm(`Deactivate ${u.name}?`)) return;
    try {
      await api.delete(`/users/${u._id}`);
      toast.success('User deactivated');
      fetchUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to deactivate user');
    }
  };

  const handleReactivateUser = async (u) => {
    try {
      await api.put(`/users/${u._id}`, { isActive: true });
      toast.success('User reactivated');
      fetchUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reactivate user');
    }
  };

  const openAddUser = () => {
    setEditUser(null);
    setUserForm({
      name: '',
      email: '',
      password: '',
      role: 'cashier',
      branch: user?.branch || locations[0]?.name || 'Main Branch',
    });
    setShowUserModal(true);
  };
  const openEditUser = (u) => { setEditUser(u); setUserForm({ name:u.name, email:u.email, password:'', role:u.role, branch:u.branch }); setShowUserModal(true); };

  const branchOptions = (() => {
    const names = locations.filter((loc) => loc.isActive !== false).map((loc) => loc.name);
    if (userForm.branch && !names.includes(userForm.branch)) names.unshift(userForm.branch);
    if (!names.length) names.push(user?.branch || 'Main Branch');
    return names;
  })();

  const saveLoc = async () => {
    if (!locForm.name.trim()) return toast.error('Branch name required');
    try {
      if (editLoc) {
        await api.put(`/branches/${editLoc._id}`, {
          location: locForm.address.trim(),
          phone: locForm.phone.trim(),
        });
        toast.success('Location updated');
      } else {
        if (!isAdmin) return toast.error('Only admins can add branches');
        await api.post('/branches', {
          name: locForm.name.trim(),
          location: locForm.address.trim(),
          phone: locForm.phone.trim(),
        });
        toast.success('Location added');
      }
      setShowLocModal(false);
      await fetchLocations();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save branch');
    }
  };

  const toggleLoc = async (loc) => {
    const nextActive = loc.isActive === false;
    if (!nextActive && !confirm(`Disable ${loc.name}? Devices on this branch will be signed out.`)) return;
    try {
      await api.put(`/branches/${loc._id}`, { isActive: nextActive });
      toast.success(nextActive ? `${loc.name} enabled` : `${loc.name} disabled`);
      await fetchLocations();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update branch');
    }
  };

  const saveAccount = () => {
    if (!accForm.name.trim()) return toast.error('Account name required');
    setPaymentAccounts(pa => {
      const isFirst = pa.length === 0;
      return [
        ...pa,
        {
          id: `acct-${Date.now()}`,
          name: accForm.name.trim(),
          type: accForm.type,
          number: accForm.number.trim(),
          isDefault: isFirst,
        },
      ];
    });
    toast.success('Account added — save changes to keep it');
    setShowAccModal(false);
    setAccForm({ name:'', type:'cash', number:'' });
  };

  if (fetching) return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col">
        <TopNav title="Settings" />
        <div className="flex-1 flex items-center justify-center">
          <span className="material-symbols-outlined animate-spin text-4xl text-primary">progress_activity</span>
        </div>
      </div>
    </div>
  );

  const allSections = SECTION_GROUPS.flatMap(g => g.items);
  const receiptSample = getReceiptSample(biz.businessType, {
    vatEnabled: biz.vatEnabled !== false,
    vatRate: Number(biz.vatRate) || 0,
    branch: user?.branch || 'Main Branch',
  });
  const receiptPreview = {
    ...receiptSample,
    receiptNumber: `${biz.receiptPrefix || 'POS'}-${String(biz.receiptNextNum || 1).padStart(5, '0')}`,
  };

  return (
    <>
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <TopNav title="Settings" />
        <main className="flex flex-1 flex-col lg:flex-row px-4 sm:px-6 xl:px-8 py-5 sm:py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-6 gap-5 min-h-0">

          {/* Settings nav */}
          <div className="w-full lg:w-[220px] flex-shrink-0 lg:sticky lg:top-[76px] lg:self-start">
            <div className="hidden lg:block mb-3">
              <h1 className="text-[15px] font-extrabold tracking-tight text-on-surface">Settings</h1>
              <p className="text-[12.5px] text-on-surface-variant/70 mt-0.5">Business, team and checkout preferences.</p>
            </div>
            <div className="card overflow-hidden">
              <nav className="flex lg:block overflow-x-auto no-scrollbar p-1.5" aria-label="Settings sections">
                {allSections.map(s => (
                  <button key={s.key} type="button" onClick={() => setActive(s.key)}
                    aria-current={active === s.key ? 'page' : undefined}
                    className={`shrink-0 lg:w-full flex items-center gap-2 text-left px-3 py-2 rounded-lg text-[13px] transition-colors duration-150
                      ${active === s.key
                        ? 'text-primary font-semibold bg-primary/[0.08]'
                        : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface font-medium'}`}>
                    <span className="material-symbols-outlined flex-shrink-0"
                      style={{ fontSize: '16px', fontVariationSettings: active === s.key ? "'FILL' 1,'wght' 400,'GRAD' 0,'opsz' 24" : "'FILL' 0,'wght' 300,'GRAD' 0,'opsz' 24" }}>
                      {s.icon}
                    </span>
                    {s.label}
                  </button>
                ))}
              </nav>
            </div>
          </div>

          {/* ── Right content — ONLY this scrolls ── */}
          <div className="flex-1 min-w-0 max-w-[1080px]">
            <div className="space-y-4 pb-8">

              {/* ══ BUSINESS ══════════════════════════════════════════════ */}
              {active === 'business' && (<>
                <SectionCard icon="storefront" title="Business Information" subtitle="Core business details.">
                  <div className="space-y-3.5 max-w-lg">
                    <div><label className="label">Business Name</label>
                      <input value={biz.name} onChange={e => sb('name', e.target.value)} className="input" /></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div><label className="label">Phone</label>
                        <div className="relative"><span className="material-symbols-outlined absolute left-[12px] top-1/2 -translate-y-1/2 text-on-surface-variant/40" style={{fontSize:'15px'}}>phone</span>
                          <input value={biz.phone} onChange={e => sb('phone', e.target.value)} className="input pl-[34px]" /></div></div>
                      <div><label className="label">Email</label>
                        <div className="relative"><span className="material-symbols-outlined absolute left-[12px] top-1/2 -translate-y-1/2 text-on-surface-variant/40" style={{fontSize:'15px'}}>mail</span>
                          <input type="email" value={biz.email} onChange={e => sb('email', e.target.value)} className="input pl-[34px]" /></div></div>
                    </div>
                    <div><label className="label">Business Address</label>
                      <div className="relative"><span className="material-symbols-outlined absolute left-[12px] top-[10px] text-on-surface-variant/40" style={{fontSize:'15px'}}>location_on</span>
                        <textarea rows={2} value={biz.address} onChange={e => sb('address', e.target.value)} className="input pl-[34px] resize-none" /></div></div>
                    <div>
                      <label className="label">Business Type</label>
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-low px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-on-surface">{industryProfile.label}</p>
                          <p className="text-[12px] text-muted mt-0.5">{industryProfile.description}</p>
                        </div>
                        <button type="button" onClick={() => setActive('modules')}
                          className="btn-secondary shrink-0 px-2.5 py-1.5 text-[12px] min-h-[34px]">
                          Change
                        </button>
                      </div>
                      <p className="text-[12px] text-on-surface-variant/50 mt-1">Changes the workflows and modules available across the workspace.</p>
                    </div>
                    <div><label className="label">KRA Tax PIN</label>
                      <input value={biz.kraPin} onChange={e => sb('kraPin', e.target.value)} className="input font-mono tabular-nums" /></div>
                  </div>
                </SectionCard>

                <SectionCard icon="receipt_long" title="Tax & Regional Settings" subtitle="Currency, timezone and tax configuration.">
                  <div className="space-y-3.5 max-w-lg">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div><label className="label">Currency</label>
                        <select value={biz.currency} onChange={e => sb('currency', e.target.value)} className="input">
                          {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select></div>
                      <div><label className="label">Timezone</label>
                        <select value={biz.timezone} onChange={e => sb('timezone', e.target.value)} className="input">
                          {TIMEZONES.map(t => <option key={t}>{t}{t==='Africa/Nairobi'?' (EAT)':''}</option>)}</select></div>
                    </div>
                    <div className="flex items-start justify-between gap-4 py-3 border-t border-line/70">
                      <div><p className="text-[13px] font-semibold text-on-surface">VAT Enabled</p>
                        <p className="text-[12.5px] text-on-surface-variant/60 mt-0.5">Enable or disable VAT charging for this organisation.</p></div>
                      <Toggle checked={biz.vatEnabled} onChange={v => sb('vatEnabled', v)} />
                    </div>
                    {biz.vatEnabled && <div className="w-40"><label className="label">VAT Rate (%)</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        aria-label="VAT Rate (%)"
                        value={biz.vatRate}
                        onChange={e => sb('vatRate', e.target.value)}
                        className="input font-mono tabular-nums" />
                    </div>}
                  </div>
                </SectionCard>

                <SectionCard icon="rule" title="Business Rules" subtitle="Inventory and point of sale safeguards.">
                  <div className="max-w-2xl">
                    <RuleRow icon="block" label="Prevent Overselling" description="Block sales and adjustments that would push stock below zero." checked={biz.preventOverselling} onChange={v => sb('preventOverselling', v)} />
                    <RuleRow icon="manage_accounts" label="Require Manager Approval to Remove a Scanned Item" description="Cashiers must enter manager credentials before removing an item already added to the cart." checked={biz.requireManagerApprovalRemove} onChange={v => sb('requireManagerApprovalRemove', v)} />
                    <RuleRow icon="percent" label="Allow Discounts" description="Permit cashiers and managers to apply discounts at checkout." checked={biz.allowDiscounts} onChange={v => sb('allowDiscounts', v)} />
                    <RuleRow icon="person_search" label="Require Customer on Every Sale" description="A customer must be selected or created before completing a sale." checked={biz.requireCustomerOnSale} onChange={v => sb('requireCustomerOnSale', v)} />
                    <RuleRow icon="undo" label="Allow Refunds" description="Allow completed sales to be refunded by authorised users." checked={biz.allowRefunds} onChange={v => sb('allowRefunds', v)} />
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ MODULES ══════════════════════════════════════════════ */}
              {active === 'modules' && (<>
                <SectionCard icon="extension" title="Business Type & Modules" subtitle="Choose the industry profile that shapes your checkout and activate extra modules.">
                  <div className="space-y-[18px] max-w-2xl">
                    <div>
                      <label className="label">Business Type</label>
                      <select
                        value={biz.businessType || ''}
                        onChange={e => {
                          const businessType = normalizeIndustryKey(e.target.value);
                          setBiz(prev => ({ ...prev, businessType, enabledModules: defaultModulesFor(businessType) }));
                        }}
                        className="input max-w-md">
                        <option value="">Not set — general retail</option>
                        {INDUSTRY_PROFILES.map(profile => (
                          <option key={profile.key} value={profile.key}>{profile.label}</option>
                        ))}
                      </select>
                      <p className="text-[13px] text-on-surface-variant/60 mt-[6px]">
                        Switching business type resets the active module list to the industry defaults. You can fine-tune it below.
                      </p>
                    </div>

                    <div>
                      <p className="text-[13px] font-bold uppercase tracking-[0.09em] text-on-surface-variant/50 mb-[8px]">Core modules (always on)</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[8px]">
                        {MODULES.filter(module => module.kind === 'core').map(module => (
                          <div key={module.key} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5 bg-surface-low">
                            <div>
                              <p className="text-[13px] font-semibold text-on-surface">{module.label}</p>
                              <p className="text-[12.5px] text-muted">{module.description}</p>
                            </div>
                            <span className="badge badge-green flex-shrink-0">Core</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="text-[13px] font-bold uppercase tracking-[0.09em] text-on-surface-variant/50 mb-[8px]">Industry modules</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[8px]">
                        {MODULES.filter(module => module.kind === 'industry').map(module => {
                          const checked = activeModules.includes(module.key);
                          return (
                            <label key={module.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${checked ? 'border-primary/40 bg-soft-emerald' : 'border-line hover:bg-surface-low'}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setBiz(prev => {
                                    const current = normalizeEnabledModules(prev.businessType, prev.enabledModules);
                                    const next = current.includes(module.key)
                                      ? current.filter(key => key !== module.key)
                                      : [...current, module.key];
                                    return { ...prev, enabledModules: normalizeEnabledModules(prev.businessType, next) };
                                  });
                                }}
                                className="mt-1 w-[15px] h-[15px] rounded accent-primary cursor-pointer flex-shrink-0"
                              />
                              <span>
                                <span className="block text-[13px] font-semibold text-on-surface">{module.label}</span>
                                <span className="block text-[12.5px] text-muted">{module.description}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ BRANDING ══════════════════════════════════════════════ */}
              {active === 'branding' && (<>
                <SectionCard icon="palette" title="Branding" subtitle="Logo, colours and store appearance.">
                  <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-[32px] items-start">
                    
                    <div className="space-y-[24px]">
                      {/* Logo upload */}
                      <div>
                      <label className="label text-center block">Business Logo</label>
                      <div className="flex flex-col items-center gap-[16px] text-center mt-[8px]">
                        <div className="w-20 h-20 rounded-xl border-2 border-dashed border-outline-variant flex items-center justify-center bg-surface-container-low overflow-hidden flex-shrink-0">
                          {biz.logoUploading
                            ? <span className="material-symbols-outlined animate-spin text-primary text-2xl">progress_activity</span>
                            : biz.logoUrl
                            ? <img src={biz.logoUrl} alt="logo" className="w-full h-full object-cover" />
                            : <span className="material-symbols-outlined text-on-surface-variant/40 text-3xl">image</span>}
                        </div>
                        <div className="space-y-[8px]">
                          <label className={`btn-secondary cursor-pointer text-[13.5px] py-[7px] ${biz.logoUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                            <span className="material-symbols-outlined" style={{fontSize:'16px'}}>upload</span>
                            {biz.logoUploading ? 'Uploading…' : 'Upload Logo'}
                            <input type="file" accept="image/*" className="hidden"
                              onChange={async e => {
                                const file = e.target.files[0];
                                if (!file) return;
                                if (file.size > 5 * 1024 * 1024) return toast.error('Image must be under 5MB');
                                const reader = new FileReader();
                                reader.onload = async ev => {
                                  sb('logoUploading', true);
                                  try {
                                    const { data } = await api.post('/upload/image', {
                                      data: ev.target.result,
                                      folder: 'duka/logos',
                                    });
                                    sb('logoUrl', data.url);
                                    sb('logoUploading', false);
                                    toast.success('Logo uploaded!');
                                  } catch (err) {
                                    toast.error(err.response?.data?.message || 'Upload failed');
                                    sb('logoUploading', false);
                                  }
                                };
                                reader.readAsDataURL(file);
                              }} />
                          </label>
                          {biz.logoUrl && !biz.logoUploading && (
                            <button onClick={() => sb('logoUrl', '')} className="text-[13.5px] text-error hover:underline block">Remove logo</button>
                          )}
                          <p className="text-[13px] text-on-surface-variant/50">PNG or JPG · Max 5MB · Hosted on Cloudinary</p>
                        </div>
                      </div>
                    </div>

                    {/* Store name display */}
                    <div className="pt-[16px] border-t border-black/[0.05]">
                      <label className="label">Display Name</label>
                      <input value={biz.name} onChange={e => sb('name', e.target.value)} className="input"
                        placeholder="Your Business Name" />
                      <p className="text-[13px] text-on-surface-variant/50 mt-[4px]">Shown on receipts & sidebar</p>
                    </div>
                    </div>

                    <div className="space-y-[24px]">
                      {/* ── Brand Colour ── */}
                      <div>
                        <label className="label">Brand Colour</label>
                      <p className="text-[13.5px] text-on-surface-variant/60 mb-[14px]">
                        Changes apply instantly and save automatically across the entire interface — buttons, nav, highlights and more.
                      </p>

                      {/* Live preview strip */}
                      <div className="rounded-xl overflow-hidden border border-black/[0.06] mb-[16px]">
                        <div className="h-[48px] flex items-center justify-between gap-[8px] px-[16px]"
                          style={{ background: biz.brandColor }}>
                          <div className="flex min-w-0 items-center gap-[8px]">
                            <div className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center flex-shrink-0">
                              <span className="material-symbols-outlined text-on-primary icon-fill" style={{fontSize: '16px'}}>storefront</span>
                            </div>
                            <span className="truncate text-on-primary font-bold text-[14px]">{biz.name || 'Your Business'}</span>
                          </div>
                          <div className="flex flex-shrink-0 items-center gap-[6px]">
                            <div className="h-[28px] px-[10px] rounded-lg bg-white/20 flex items-center">
                              <span className="text-on-primary text-[13px] font-semibold">Button</span>
                            </div>
                            <div className="w-[28px] h-[28px] rounded-lg bg-white/10 flex items-center justify-center">
                              <span className="material-symbols-outlined text-on-primary" style={{fontSize: '16px'}}>notifications</span>
                            </div>
                          </div>
                        </div>
                        <div className="px-[16px] py-[12px] bg-surface-container-low flex items-center gap-[8px]">
                          <div className="w-4 h-4 rounded-full flex-shrink-0" style={{ background: biz.brandColor }} />
                          <span className="text-[13.5px] text-on-surface-variant/70">{resolveColorName(biz.brandColor, COLOR_PRESETS)}</span>
                        </div>
                      </div>

                      {/* Colour presets grid */}
                      <div className="mb-[16px]">
                        <p className="text-[13px] font-semibold text-on-surface-variant/60 uppercase tracking-[0.07em] mb-[10px]">Preset Colours</p>
                        <div className="flex flex-wrap gap-[10px]">
                          {COLOR_PRESETS.map(preset => {
                            const isActive = biz.brandColor.toLowerCase() === preset.hex.toLowerCase();
                            return (
                              <button key={preset.hex} type="button" title={preset.name}
                                onClick={() => applyBrandColor(preset.hex, preset.name)}
                                className="flex flex-col items-center gap-[5px] group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-xl">
                                <div
                                  className={`w-9 h-9 rounded-xl transition-all duration-150 flex-shrink-0 relative
                                    ${isActive ? 'scale-[1.12]' : 'hover:scale-[1.08] hover:shadow-md'}`}
                                  style={{
                                    background: preset.hex,
                                    boxShadow: isActive ? `0 0 0 2px white, 0 0 0 4px ${preset.hex}` : undefined,
                                  }}>
                                  {isActive && (
                                    <span className="material-symbols-outlined text-white icon-fill absolute inset-0 flex items-center justify-center"
                                      style={{fontSize:'16px', display:'flex'}}>check</span>
                                  )}
                                </div>
                                <span className="text-[13px] text-on-surface-variant/70 group-hover:text-on-surface transition-colors leading-tight text-center max-w-[48px]">
                                  {preset.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Custom colour input */}
                      <div>
                        <p className="text-[13px] font-semibold text-on-surface-variant/60 uppercase tracking-[0.07em] mb-[10px]">Custom Colour</p>
                        <div className="flex flex-wrap items-center gap-[10px]">
                          {/* Native colour picker */}
                          <label className="relative cursor-pointer flex-shrink-0">
                            <div className="w-10 h-10 rounded-xl border-2 border-outline-variant/60 overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                              style={{ background: /^#[0-9a-fA-F]{6}$/.test(biz.brandColor) ? biz.brandColor : '#087F5B' }}>
                              <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(biz.brandColor) ? biz.brandColor : '#087F5B'}
                                aria-label="Pick brand colour"
                                onChange={e => applyBrandColor(e.target.value, '', false)}
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer" />
                            </div>
                          </label>
                          {/* Hex text input */}
                          <div className="relative min-w-0 flex-1 basis-[132px] max-w-[160px]">
                            <span className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[13.5px] text-on-surface-variant/50 font-mono tabular-nums font-bold">#</span>
                            <input
                              value={hexInput}
                              aria-label="Brand colour hex code"
                              onChange={e => {
                                const raw = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6);
                                setHexInput(raw);
                                if (raw.length === 6) applyBrandColor(`#${raw}`);
                              }}
                              onBlur={() => {
                                if (hexInput.length !== 6) setHexInput(biz.brandColor.replace('#', ''));
                              }}
                              className="input pl-[28px] font-mono tabular-nums text-[14px] uppercase"
                              placeholder="087F5B"
                              maxLength={6}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => applyBrandColor('#087F5B', 'Duka Emerald')}
                            className="btn-secondary flex-shrink-0 text-[13.5px] py-[7px] px-[12px]">
                            Reset
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ LOCATIONS ═════════════════════════════════════════════ */}
              {active === 'locations' && (<>
                <SectionCard icon="location_on" title="Locations / Branches" subtitle="Manage your business branches and outlets.">
                  <div className="space-y-[10px]">
                    {locations.map(loc => (
                      <div key={loc._id} className={`flex items-center gap-[14px] p-[14px] rounded-xl border border-black/[0.06] hover:bg-black/[0.02] group ${loc.isActive === false ? 'opacity-70' : ''}`}>
                        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <span className="material-symbols-outlined icon-fill text-primary" style={{fontSize:'18px'}}>storefront</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-[8px] flex-wrap">
                            <p className="text-[13px] font-semibold text-on-surface">{loc.name}</p>
                            {loc.isMain && <span className="badge badge-blue">Main</span>}
                            {loc.isCurrent && <span className="badge badge-green">Current</span>}
                            {loc.isActive === false && <span className="badge badge-gray">Disabled</span>}
                          </div>
                          <p className="text-[13.5px] text-on-surface-variant/60 mt-[2px]">{loc.address || 'No location recorded'}</p>
                          {loc.phone && <p className="text-[13.5px] text-on-surface-variant/50">{loc.phone}</p>}
                        </div>
                        <div className="flex gap-[6px] ">
                          <button onClick={() => { setEditLoc(loc); setLocForm({name:loc.name,address:loc.address,phone:loc.phone}); setShowLocModal(true); }}
                            aria-label={`Edit ${loc.name}`} className="btn-icon"><span className="material-symbols-outlined" style={{fontSize:'16px'}}>edit</span></button>
                          {isAdmin && !loc.isMain && (loc.isActive === false ? (
                            <button onClick={() => toggleLoc(loc)} aria-label={`Enable ${loc.name}`}
                              className="btn-icon text-emerald-700 hover:bg-emerald-50"><span className="material-symbols-outlined" style={{fontSize:'16px'}}>check_circle</span></button>
                          ) : (
                            <button onClick={() => toggleLoc(loc)} aria-label={`Disable ${loc.name}`}
                              className="btn-icon text-error hover:bg-red-50"><span className="material-symbols-outlined" style={{fontSize:'16px'}}>block</span></button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {!locations.length && (
                      <p className="text-center text-[13.5px] text-on-surface-variant/60 py-[16px]">No branches yet.</p>
                    )}
                    <button
                      onClick={() => { setEditLoc(null); setLocForm({name:'',address:'',phone:''}); setShowLocModal(true); }}
                      disabled={!isAdmin}
                      title={!isAdmin ? 'Only admins can add branches' : undefined}
                      className="btn-secondary w-full justify-center py-[10px] border-dashed disabled:opacity-50">
                      <span className="material-symbols-outlined" style={{fontSize:'16px'}}>add</span>Add Branch
                    </button>
                  </div>
                </SectionCard>
              </>)}

              {/* ══ USERS ═════════════════════════════════════════════════ */}
              {active === 'users' && (<>
                <SectionCard icon="group" title="Users" subtitle="Manage team members and their access.">
                  <div className="space-y-[10px]">
                    {usersLoading ? Array(3).fill(0).map((_,i)=>(
                      <div key={i} className="flex items-center gap-[12px] p-[12px] rounded-xl animate-pulse bg-black/[0.03]">
                        <div className="w-9 h-9 rounded-xl bg-black/[0.08]" />
                        <div className="flex-1 space-y-[6px]"><div className="h-3 bg-black/[0.08] rounded w-32" /><div className="h-3 bg-black/[0.06] rounded w-24" /></div>
                      </div>
                    )) : users.map(u => (
                      <div key={u._id} className={`flex items-center gap-[14px] p-[14px] rounded-xl border group transition-colors
                        ${u.isActive ? 'border-black/[0.06] hover:bg-black/[0.02]' : 'border-red-100 bg-red-50/40'}`}>
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary to-brand-dark flex items-center justify-center text-on-primary font-bold text-[14px] flex-shrink-0">
                          {u.name[0]?.toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-[8px]">
                            <p className="text-[13px] font-semibold text-on-surface">{u.name}</p>
                            <span className={`badge ${ROLE_META[u.role]?.badge || 'badge-green'}`}>{ROLE_META[u.role]?.label || u.role}</span>
                            {!u.isActive && <span className="badge badge-gray">Inactive</span>}
                          </div>
                          <p className="text-[13.5px] text-on-surface-variant/60 mt-[2px]">{u.email} · {u.branch}</p>
                        </div>
                        <div className="flex gap-[6px] ">
                          <button onClick={() => openEditUser(u)} aria-label={`Edit ${u.name}`} className="btn-icon">
                            <span className="material-symbols-outlined" style={{fontSize:'16px'}}>edit</span>
                          </button>
                          {u.isActive ? (
                            <button
                              onClick={() => handleDeactivateUser(u)}
                              disabled={String(u._id) === String(user?._id)}
                              aria-label={`Deactivate ${u.name}`}
                              title={String(u._id) === String(user?._id) ? 'You cannot deactivate your own account' : `Deactivate ${u.name}`}
                              className="btn-icon text-error hover:bg-red-50"
                            >
                              <span className="material-symbols-outlined" style={{fontSize:'16px'}}>person_off</span>
                            </button>
                          ) : (
                            <button onClick={() => handleReactivateUser(u)} aria-label={`Reactivate ${u.name}`} title={`Reactivate ${u.name}`}
                              className="btn-icon text-primary hover:bg-emerald-50">
                              <span className="material-symbols-outlined" style={{fontSize:'16px'}}>how_to_reg</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {!usersLoading && !users.length && (
                      <div className="text-center py-[32px] text-on-surface-variant/50">
                        <span className="material-symbols-outlined text-4xl block mb-[8px]">group</span>
                        <p className="text-[14px]">No users yet. Add your first team member.</p>
                      </div>
                    )}
                    <button onClick={openAddUser} className="btn-primary justify-center w-full py-[10px]">
                      <span className="material-symbols-outlined" style={{fontSize:'16px'}}>person_add</span>Add User
                    </button>
                  </div>
                </SectionCard>
              </>)}

              {/* ══ ROLES ═════════════════════════════════════════════════ */}
              {active === 'roles' && (
                <RolesSection
                  users={users}
                  fetchUsers={fetchUsers}
                  rolePermissions={biz.rolePermissions}
                  onSaveRolePermissions={saveRolePermissions}
                  saving={savingRoles}
                />
              )}

              {/* ══ PAYMENT ACCOUNTS ══════════════════════════════════════ */}
              {active === 'payments' && (<>
                <SectionCard icon="account_balance" title="Payment Accounts" subtitle="Bank accounts, M-Pesa tills and cash drawers linked to this business.">
                  <div className="space-y-[10px] max-w-lg">
                    {paymentAccounts.map(acc => (
                      <div key={acc.id} className="flex items-center gap-3 p-3 rounded-xl border border-line/70 hover:bg-black/[0.02] group">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0
                          ${acc.type==='mpesa'?'bg-emerald-50':acc.type==='cash'?'bg-blue-50':'bg-violet-50'}`}>
                          <span className={`material-symbols-outlined icon-fill text-[16px]
                            ${acc.type==='mpesa'?'text-emerald-600':acc.type==='cash'?'text-blue-600':'text-violet-600'}`}>
                            {acc.type==='mpesa'?'phone_android':acc.type==='cash'?'payments':'credit_card'}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-[8px]">
                            <p className="text-[13px] font-semibold text-on-surface truncate">{acc.name}</p>
                            {acc.isDefault && <span className="badge badge-blue">Default</span>}
                          </div>
                          <p className="text-[12.5px] text-on-surface-variant/60 mt-[1px] capitalize">{acc.type}{acc.number ? ` · ${acc.number}` : ''}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {!acc.isDefault && <button type="button" onClick={() => setPaymentAccounts(pa => pa.map(a => ({...a, isDefault: a.id===acc.id})))}
                            className="text-[12px] text-primary font-semibold hover:underline px-1.5 py-1 whitespace-nowrap">Set default</button>}
                          <button type="button" onClick={() => setPaymentAccounts(pa => pa.filter(a => a.id !== acc.id))}
                            aria-label={`Delete ${acc.name}`} className="btn-icon text-error hover:bg-red-50">
                            <span className="material-symbols-outlined" style={{fontSize:'16px'}}>delete</span>
                          </button>
                        </div>
                      </div>
                    ))}
                    {!paymentAccounts.length && (
                      <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center">
                        <span className="material-symbols-outlined text-2xl text-on-surface-variant/40 block mb-1">account_balance</span>
                        <p className="text-[13px] text-on-surface-variant/60">No payment accounts yet.</p>
                      </div>
                    )}
                    <button type="button" onClick={() => setShowAccModal(true)} className="btn-secondary w-full justify-center py-2 border-dashed">
                      <span className="material-symbols-outlined" style={{fontSize:'16px'}}>add</span>Add Account
                    </button>
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ PAYMENT GATEWAYS ══════════════════════════════════════ */}
              {active === 'gateways' && (<>
                <SectionCard icon="credit_card" title="Payment Gateways" subtitle="Enable or disable payment methods at checkout.">
                  <div className="space-y-[4px] max-w-2xl">
                    {PAYMENT_GATEWAYS.map(gw => (
                      <div key={gw.key}>
                        <div className="flex items-center gap-[14px] py-[14px] border-b border-black/[0.05] last:border-0">
                          <div className={`w-9 h-9 rounded-xl ${gw.bg} flex items-center justify-center flex-shrink-0`}>
                            <span className={`material-symbols-outlined icon-fill ${gw.color}`} style={{fontSize:'18px'}}>{gw.icon}</span>
                          </div>
                          <div className="flex-1">
                            <p className="text-[13px] font-semibold text-on-surface">{gw.label}</p>
                            <p className="text-[13.5px] text-on-surface-variant/60 mt-[1px]">
                              {gatewayEnabled[gw.key] ? 'Active at checkout' : 'Disabled'}
                            </p>
                          </div>
                          <Toggle checked={gatewayEnabled[gw.key]} onChange={v => setGatewayEnabled(g => ({...g, [gw.key]: v}))} />
                        </div>
                        {gw.key === 'mpesa' && gatewayEnabled.mpesa && (
                          <div className="ml-[50px] mb-2 rounded-lg border border-emerald-200/60 bg-emerald-50/60 px-3 py-2">
                            <p className="text-[12px] leading-relaxed text-emerald-800">
                              STK push prompts use the M-Pesa shortcode and credentials configured on the server. This switch only controls whether M-Pesa is offered at checkout.
                            </p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveGateways} />
              </>)}

              {/* ══ RECEIPT ═══════════════════════════════════════════════ */}
              {active === 'receipt' && (<>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-[16px] items-start">
                  <SectionCard icon="receipt_long" title="Receipt Settings" subtitle="Customise what appears on printed receipts.">
                    <div className="space-y-[16px]">
                      <div><label className="label">Header / Greeting</label>
                        <input value={biz.receiptHeader} onChange={e => sb('receiptHeader', e.target.value)} className="input" /></div>
                      <div><label className="label">Footer / Thank You Message</label>
                        <textarea rows={3} value={biz.receiptFooter} onChange={e => sb('receiptFooter', e.target.value)} className="input resize-none" /></div>
                      <div className="flex items-center justify-between py-[12px] border-t border-black/[0.05]">
                        <div><p className="text-[14px] font-semibold text-on-surface">Show Logo on Receipt</p>
                          <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">Requires a logo to be uploaded in Branding.</p></div>
                        <Toggle checked={biz.receiptShowLogo} onChange={v => sb('receiptShowLogo', v)} />
                      </div>

                      {/* Receipt Phone */}
                      <div>
                        <label className="label">Receipt Phone</label>
                        <input value={biz.receiptPhone || ''} onChange={e => sb('receiptPhone', e.target.value)} className="input" placeholder="e.g. +254 700 000 000" />
                      </div>

                      {/* Business Address */}
                      <div>
                        <label className="label">Business Address</label>
                        <textarea rows={2} value={biz.receiptAddress || ''} onChange={e => sb('receiptAddress', e.target.value)} className="input resize-none" placeholder="e.g. Tom Mboya Street, Nairobi" />
                      </div>

                      {/* Font Type */}
                      <div>
                        <label className="label">Font Type</label>
                        <select value={biz.receiptFontType || 'Arial'} onChange={e => sb('receiptFontType', e.target.value)} className="input">
                          {['Arial', 'Courier New', 'Georgia', 'Times New Roman', 'Verdana'].map(f => (
                            <option key={f} value={f}>{f}</option>
                          ))}
                        </select>
                      </div>

                      {/* Font Size */}
                      <div>
                        <label className="label">Font Size</label>
                        <select value={biz.receiptFontSize || 'medium'} onChange={e => sb('receiptFontSize', e.target.value)} className="input">
                          <option value="small">Small (8.5pt)</option>
                          <option value="medium">Medium (10pt)</option>
                          <option value="large">Large (11.5pt)</option>
                        </select>
                      </div>

                      {/* Show Tax Breakdown */}
                      <div className="flex items-center justify-between py-[12px] border-t border-black/[0.05]">
                        <div>
                          <p className="text-[14px] font-semibold text-on-surface">Show Tax Breakdown</p>
                          <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">Display net amount and VAT as separate line items.</p>
                        </div>
                        <Toggle checked={!!biz.receiptShowTaxBreakdown} onChange={v => sb('receiptShowTaxBreakdown', v)} />
                      </div>

                      {/* Show Served By */}
                      <div className="flex items-center justify-between py-[12px] border-t border-black/[0.05]">
                        <div>
                          <p className="text-[14px] font-semibold text-on-surface">Show Served By</p>
                          <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">Display the cashier's name on the receipt.</p>
                        </div>
                        <Toggle checked={biz.receiptShowServedBy !== false} onChange={v => sb('receiptShowServedBy', v)} />
                      </div>

                      {/* Show Date & Time */}
                      <div className="flex items-center justify-between py-[12px] border-t border-black/[0.05]">
                        <div>
                          <p className="text-[14px] font-semibold text-on-surface">Show Date &amp; Time</p>
                          <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">Display the sale timestamp on the receipt.</p>
                        </div>
                        <Toggle checked={biz.receiptShowDateTime !== false} onChange={v => sb('receiptShowDateTime', v)} />
                      </div>
                    </div>
                  </SectionCard>

                  {/* Live receipt preview */}
                  <div className="card p-4 xl:sticky xl:top-[76px]">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h4 className="text-[12px] font-bold text-on-surface-variant/60 uppercase tracking-[0.08em]">Live Preview</h4>
                      <span className="text-[11.5px] text-muted">Sample data</span>
                    </div>
                    <div className="max-h-[calc(100vh-160px)] overflow-y-auto overscroll-contain rounded-xl bg-surface-low p-3">
                      <ReceiptPaper
                        sale={receiptPreview}
                        settings={{
                          ...biz,
                          currency: biz.currency || 'KES',
                          receiptAddress: biz.receiptAddress || biz.address,
                          receiptPhone: biz.receiptPhone || biz.phone,
                          receiptShowTaxBreakdown: Boolean(biz.receiptShowTaxBreakdown && biz.vatEnabled !== false),
                          receiptShowServedBy: biz.receiptShowServedBy !== false,
                          receiptShowDateTime: biz.receiptShowDateTime !== false,
                        }}
                        className="max-w-[320px] mx-auto"
                      />
                    </div>
                  </div>
                </div>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ NUMBERING ═════════════════════════════════════════════ */}
              {active === 'numbering' && (<>
                <SectionCard icon="tag" title="Receipt Numbering" subtitle="Configure receipt number format and sequence.">
                  <div className="space-y-[16px] max-w-sm">
                    <div><label className="label">Receipt Prefix</label>
                      <input value={biz.receiptPrefix} onChange={e => sb('receiptPrefix', e.target.value)} className="input font-mono tabular-nums" placeholder="POS" />
                      <p className="text-[13px] text-on-surface-variant/50 mt-[5px]">
                        Receipts will be: <span className="font-mono tabular-nums font-bold">{biz.receiptPrefix}-00042</span>
                      </p>
                    </div>
                    <div><label className="label">Next Receipt Number</label>
                      <input type="number" min="1" value={biz.receiptNextNum} onChange={e => sb('receiptNextNum', Number(e.target.value))} className="input font-mono tabular-nums w-40" />
                      <p className="text-[13px] text-on-surface-variant/50 mt-[5px]">
                        Next: <span className="font-mono tabular-nums font-bold">{biz.receiptPrefix}-{String(biz.receiptNextNum).padStart(5,'0')}</span>
                      </p>
                    </div>
                    <div className="p-[12px] bg-amber-50 border border-amber-200/60 rounded-xl flex items-start gap-[8px]">
                      <span className="material-symbols-outlined icon-fill text-amber-500 flex-shrink-0 mt-[1px]" style={{fontSize:'15px'}}>warning</span>
                      <p className="text-[13.5px] text-amber-800">Changing the next receipt number may create gaps in your records. Only change this if needed.</p>
                    </div>
                  </div>
                </SectionCard>
                <SaveBar saving={saving} onSave={saveBiz} />
              </>)}

              {/* ══ SUPPLIERS ═════════════════════════════════════════════ */}
            </div>{/* end content space-y */}
          </div>{/* end content scroll col */}
        </main>
      </div>
    </div>

      {/* ── User modal ───────────────────────────────────────────────── */}
      {showUserModal && (
        <div className="modal-overlay" onClick={e => e.target===e.currentTarget && setShowUserModal(false)}>
          <div className="modal-panel max-w-md w-full p-[24px]" role="dialog" aria-modal="true" aria-label={editUser ? 'Edit user' : 'Add user'}>
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[14px] font-bold text-on-surface">{editUser ? 'Edit User' : 'Add User'}</h3>
              <button type="button" onClick={() => setShowUserModal(false)} className="btn-icon" aria-label="Close"><span className="material-symbols-outlined">close</span></button>
            </div>
            <form onSubmit={handleSaveUser} className="space-y-[14px]">
              <div><label className="label">Full Name</label><input required value={userForm.name} onChange={e => su('name',e.target.value)} className="input" /></div>
              <div><label className="label">Email</label><input required type="email" value={userForm.email} onChange={e => su('email',e.target.value)} className="input" /></div>
              <div><label className="label">{editUser ? 'New Password (leave blank to keep)' : 'Password'}</label>
                <input type="password" required={!editUser} minLength={6} value={userForm.password} onChange={e => su('password',e.target.value)} className="input font-mono tabular-nums" placeholder="••••••••" /></div>
              <div className="grid grid-cols-2 gap-[12px]">
                <div><label className="label">Role</label>
                  <select value={userForm.role} onChange={e => su('role',e.target.value)} className="input">
                    {ROLES.map(r => <option key={r} value={r}>{ROLE_META[r]?.label || r}</option>)}</select></div>
                <div><label className="label">Branch</label>
                  <select value={userForm.branch} onChange={e => su('branch',e.target.value)} className="input">
                    {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}</select></div>
              </div>
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setShowUserModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="submit" className="btn-primary flex-1 justify-center">{editUser ? 'Update' : 'Create'} User</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Location modal ────────────────────────────────────────────── */}
      {showLocModal && (
        <div className="modal-overlay" onClick={e => e.target===e.currentTarget && setShowLocModal(false)}>
          <div className="modal-panel max-w-md w-full p-[24px]" role="dialog" aria-modal="true" aria-label={editLoc ? 'Edit branch' : 'Add branch'}>
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[14px] font-bold text-on-surface">{editLoc ? 'Edit Branch' : 'Add Branch'}</h3>
              <button type="button" onClick={() => setShowLocModal(false)} className="btn-icon" aria-label="Close"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="space-y-[14px]">
              <div><label className="label">Branch Name</label>
                <input required value={locForm.name} disabled={Boolean(editLoc)} onChange={e => setLocForm(p=>({...p,name:e.target.value}))} className="input disabled:opacity-60" />
                {editLoc && <p className="text-[13px] text-muted mt-1">Branch names cannot be changed after creation.</p>}
              </div>
              <div><label className="label">Address</label><input value={locForm.address} onChange={e => setLocForm(p=>({...p,address:e.target.value}))} className="input" /></div>
              <div><label className="label">Phone</label><input value={locForm.phone} onChange={e => setLocForm(p=>({...p,phone:e.target.value}))} className="input" /></div>
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setShowLocModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="button" onClick={saveLoc} className="btn-primary flex-1 justify-center">{editLoc ? 'Update' : 'Add'} Branch</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Payment account modal ─────────────────────────────────────── */}
      {showAccModal && (
        <div className="modal-overlay" onClick={e => e.target===e.currentTarget && setShowAccModal(false)}>
          <div className="modal-panel max-w-sm w-full p-[24px]" role="dialog" aria-modal="true" aria-label="Add payment account">
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[14px] font-bold text-on-surface">Add Payment Account</h3>
              <button type="button" onClick={() => setShowAccModal(false)} className="btn-icon" aria-label="Close"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="space-y-[14px]">
              <div><label className="label" htmlFor="payment-account-name">Account Name</label><input id="payment-account-name" value={accForm.name} onChange={e => setAccForm(p=>({...p,name:e.target.value}))} className="input" placeholder="e.g. Main M-Pesa Till" /></div>
              <div><label className="label" htmlFor="payment-account-type">Type</label>
                <select id="payment-account-type" value={accForm.type} onChange={e => setAccForm(p=>({...p,type:e.target.value}))} className="input">
                  <option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="card">Card</option><option value="bank">Bank</option>
                </select></div>
              <div><label className="label" htmlFor="payment-account-number">Account / Till Number</label><input id="payment-account-number" value={accForm.number} onChange={e => setAccForm(p=>({...p,number:e.target.value}))} className="input font-mono tabular-nums" placeholder="Optional" /></div>
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setShowAccModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="button" onClick={saveAccount} className="btn-primary flex-1 justify-center">Add Account</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}


