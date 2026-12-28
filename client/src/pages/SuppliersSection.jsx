/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useState } from 'react';
import api from '../services/api';
import toast from 'react-hot-toast';

export default function SuppliersSection() {
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState({ name: '', contact: '', email: '', phone: '', address: '', reliabilityScore: 80 });

  const fetchSuppliers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/suppliers');
      setSuppliers(data);
    } catch {
      toast.error('Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchSuppliers(); }, []);

  const sf = (k, v) => setForm((p) => ({ ...p, [k]: v }));
  const openAdd = () => { setEditItem(null); setForm({ name: '', contact: '', email: '', phone: '', address: '', reliabilityScore: 80 }); setShowModal(true); };
  const openEdit = (s) => { setEditItem(s); setForm({ name: s.name, contact: s.contact || '', email: s.email || '', phone: s.phone || '', address: s.address || '', reliabilityScore: s.reliabilityScore || 80 }); setShowModal(true); };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editItem) await api.put(`/suppliers/${editItem._id}`, form);
      else await api.post('/suppliers', form);
      toast.success(editItem ? 'Supplier updated' : 'Supplier added');
      setShowModal(false);
      fetchSuppliers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    }
  };

  const handleDelete = async (s) => {
    if (!confirm(`Remove supplier "${s.name}"?`)) return;
    try {
      await api.delete(`/suppliers/${s._id}`);
      toast.success('Supplier removed');
      fetchSuppliers();
    } catch {
      toast.error('Delete failed');
    }
  };

  return (
    <>
      <div className="card overflow-hidden">
        <div className="px-[24px] py-[16px] border-b border-black/[0.05] flex items-center gap-[10px]">
          <span className="material-symbols-outlined icon-fill text-primary" style={{ fontSize: '18px' }}>local_shipping</span>
          <div>
            <h2 className="text-[16px] font-bold text-on-surface">Suppliers</h2>
            <p className="text-[13px] text-on-surface-variant/60 mt-[1px]">Manage your product suppliers and vendors.</p>
          </div>
        </div>
        <div className="p-[24px]">
          <div className="space-y-[10px]">
            {loading ? Array(3).fill(0).map((_, i) => (
              <div key={i} className="h-[52px] bg-surface-container-low rounded-xl animate-pulse" />
            )) : suppliers.map((s) => (
              <div key={s._id} className="flex items-center gap-[14px] p-[14px] rounded-xl border border-black/[0.06] hover:bg-black/[0.02] group">
                <div className="w-9 h-9 rounded-xl bg-primary/[0.08] flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined icon-fill text-primary" style={{ fontSize: '18px' }}>local_shipping</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[14.5px] font-semibold text-on-surface truncate">{s.name}</p>
                  <div className="flex items-center gap-[10px] mt-[2px] flex-wrap">
                    {s.phone && <span className="text-[12px] text-on-surface-variant/60">{s.phone}</span>}
                    {s.email && <span className="text-[12px] text-on-surface-variant/60">{s.email}</span>}
                  </div>
                </div>
                <span className="text-[12px] font-bold px-[8px] py-[3px] rounded-full flex-shrink-0 text-emerald-600 bg-emerald-50">
                  {s.reliabilityScore}% reliable
                </span>
                <div className="flex gap-[6px] ">
                  <button onClick={() => openEdit(s)} className="btn-icon"><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>edit</span></button>
                  <button onClick={() => handleDelete(s)} className="btn-icon text-error hover:bg-red-50"><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span></button>
                </div>
              </div>
            ))}
            {!loading && !suppliers.length && (
              <p className="text-[14px] text-on-surface-variant/50 text-center py-[24px]">No suppliers yet. Add your first supplier.</p>
            )}
            <button onClick={openAdd} className="btn-secondary w-full justify-center py-[10px] border-dashed">
              <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add</span>Add Supplier
            </button>
          </div>
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowModal(false)}>
          <div className="modal-panel max-w-md w-full p-[24px]">
            <div className="flex justify-between items-center mb-[20px]">
              <h3 className="text-[16px] font-bold text-on-surface">{editItem ? 'Edit Supplier' : 'Add Supplier'}</h3>
              <button onClick={() => setShowModal(false)} className="btn-icon"><span className="material-symbols-outlined">close</span></button>
            </div>
            <form onSubmit={handleSave} className="space-y-[14px]">
              <div><label className="label">Supplier Name <span className="text-error">*</span></label>
                <input required value={form.name} onChange={(e) => sf('name', e.target.value)} className="input" /></div>
              <div className="grid grid-cols-2 gap-[12px]">
                <div><label className="label">Phone</label>
                  <input value={form.phone} onChange={(e) => sf('phone', e.target.value)} className="input" placeholder="+254 7XX XXX XXX" /></div>
                <div><label className="label">Email</label>
                  <input type="email" value={form.email} onChange={(e) => sf('email', e.target.value)} className="input" placeholder="supplier@example.com" /></div>
              </div>
              <div><label className="label">Contact Person</label>
                <input value={form.contact} onChange={(e) => sf('contact', e.target.value)} className="input" placeholder="Name of contact" /></div>
              <div><label className="label">Address</label>
                <input value={form.address} onChange={(e) => sf('address', e.target.value)} className="input" /></div>
              <div>
                <label className="label">Reliability Score: <span className="text-primary font-bold">{form.reliabilityScore}%</span></label>
                <input type="range" min="0" max="100" value={form.reliabilityScore}
                  onChange={(e) => sf('reliabilityScore', Number(e.target.value))}
                  className="w-full accent-primary" />
                <div className="flex justify-between text-[12px] text-on-surface-variant/50 mt-[2px]">
                  <span>Poor</span><span>Average</span><span>Excellent</span>
                </div>
              </div>
              <div className="flex gap-[10px] pt-[6px]">
                <button type="button" onClick={() => setShowModal(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="submit" className="btn-primary flex-1 justify-center">{editItem ? 'Update' : 'Add'} Supplier</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

