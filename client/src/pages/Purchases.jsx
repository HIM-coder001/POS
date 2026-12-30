import { useEffect, useMemo, useState } from 'react';
import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import { EmptyState, SkeletonRows } from '../components/ui';
import { useSettings } from '../context/SettingsContext';
import { isModuleEnabled } from '../config/industries';
import api from '../services/api';
import toast from 'react-hot-toast';

const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
const todayISO = () => new Date().toISOString().slice(0, 10);
const blankLine = () => ({
  productId: '',
  productName: '',
  variantId: '',
  quantity: 1,
  quantityReceived: 1,
  unitCost: '',
  batchNumber: '',
  expiryDate: '',
});

function calcLine(item) {
  return (Number(item.quantity) || 0) * (Number(item.unitCost) || 0);
}

export default function Purchases() {
  const { settings } = useSettings();
  const variantsEnabled = isModuleEnabled(settings?.businessType, settings?.enabledModules, 'variants');
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [variantsByProduct, setVariantsByProduct] = useState({});
  const [showForm, setShowForm] = useState(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [form, setForm] = useState(() => ({
    supplier: '',
    supplierInvoiceNumber: '',
    referenceNumber: `PO-${Date.now()}`,
    purchaseDate: todayISO(),
    expectedDeliveryDate: '',
    warehouse: 'Main Store',
    location: 'Main Store',
    status: 'draft',
    paymentStatus: 'unpaid',
    paymentMethod: 'credit',
    paidAmount: '',
    amountReceived: '',
    taxAmount: '',
    shippingCost: '',
    additionalCharges: '',
    discountAmount: '',
    dueDate: '',
    notes: '',
    internalNotes: '',
    items: [blankLine()],
    attachments: [],
  }));

  const fetchData = async () => {
    setLoading(true);
    try {
      const [purchasesRes, suppliersRes, productsRes] = await Promise.all([
        api.get('/purchases'),
        api.get('/suppliers'),
        api.get('/products?limit=500'),
      ]);
      setPurchases(purchasesRes.data || []);
      setSuppliers(suppliersRes.data || []);
      setProducts(productsRes.data?.products || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load purchases');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchData();
    };
    void run();
    return () => { active = false; };
  }, []);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s._id === form.supplier),
    [form.supplier, suppliers]
  );

  const subtotal = useMemo(
    () => form.items.reduce((sum, item) => sum + calcLine(item), 0),
    [form.items]
  );
  const taxAmount = Number(form.taxAmount || 0);
  const shippingCost = Number(form.shippingCost || 0);
  const additionalCharges = Number(form.additionalCharges || 0);
  const discountAmount = Number(form.discountAmount || 0);
  const grandTotal = Math.max(0, subtotal + taxAmount + shippingCost + additionalCharges - discountAmount);
  const paidAmount = Number(form.paidAmount || 0);
  const balanceDue = Math.max(0, grandTotal - paidAmount);

  const updateField = (key, value) => setForm((p) => ({ ...p, [key]: value }));
  const updateLine = (index, key, value) => {
    setForm((p) => ({
      ...p,
      items: p.items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    }));
  };
  const addLine = () => setForm((p) => ({ ...p, items: [...p.items, blankLine()] }));
  const removeLine = (index) => setForm((p) => ({ ...p, items: p.items.length === 1 ? p.items : p.items.filter((_, i) => i !== index) }));

  const loadVariants = async (productId) => {
    if (!productId || variantsByProduct[productId]) return;
    try {
      const { data } = await api.get(`/variants/product/${productId}`);
      setVariantsByProduct((prev) => ({ ...prev, [productId]: data?.variants || [] }));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load variants');
    }
  };

  const uploadAttachment = async (file) => {
    if (!file) return;
    setAttachmentBusy(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const { data } = await api.post('/upload/image', {
        data: dataUrl,
        folder: 'duka/purchases',
      });
      setForm((p) => ({
        ...p,
        attachments: [...p.attachments, { name: file.name, url: data.url, type: file.type || 'image' }],
      }));
      toast.success('Attachment uploaded');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Attachment upload failed');
    } finally {
      setAttachmentBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.supplier) return toast.error('Select a supplier');
    if (!form.items.length) return toast.error('Add at least one item');
    if (form.items.some((item) => !item.productName.trim() || Number(item.quantity) < 1 || Number(item.unitCost) <= 0)) {
      return toast.error('Please complete every line item');
    }
    const missingVariant = form.items.find((item) => {
      const product = products.find((p) => p._id === item.productId);
      const needsVariant = variantsEnabled && product?.hasVariants === true;
      const receiving = Number(item.quantityReceived || 0) > 0;
      return needsVariant && receiving && !item.variantId;
    });
    if (missingVariant) {
      return toast.error(`Select a variant for "${missingVariant.productName.trim()}" before receiving stock.`);
    }

    try {
      const payload = {
        supplier: form.supplier,
        referenceNumber: form.referenceNumber,
        supplierInvoiceNumber: form.supplierInvoiceNumber,
        purchaseDate: form.purchaseDate,
        expectedDeliveryDate: form.expectedDeliveryDate || null,
        warehouse: form.warehouse,
        location: form.location,
        status: form.status,
        paymentStatus: form.paymentStatus,
        paymentMethod: form.paymentMethod,
        paidAmount: form.paidAmount === '' ? 0 : Number(form.paidAmount),
        amountReceived: form.amountReceived === '' ? 0 : Number(form.amountReceived),
        taxAmount,
        shippingCost,
        additionalCharges,
        discountAmount,
        dueDate: form.dueDate || null,
        notes: form.notes,
        internalNotes: form.internalNotes,
        attachments: form.attachments,
        items: form.items.map((item) => ({
          productId: item.productId || undefined,
          productName: item.productName.trim(),
          ...(variantsEnabled && item.variantId ? { variantId: item.variantId } : {}),
          quantity: Number(item.quantity),
          quantityReceived: Number(item.quantityReceived || 0),
          unitCost: Number(item.unitCost),
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate || undefined,
        })),
      };
      const { data } = await api.post('/purchases', payload);
      setPurchases((prev) => [data, ...prev]);
      toast.success('Purchase recorded');
      setShowForm(false);
      setForm({
        supplier: '',
        supplierInvoiceNumber: '',
        referenceNumber: `PO-${Date.now()}`,
        purchaseDate: todayISO(),
        expectedDeliveryDate: '',
        warehouse: 'Main Store',
        location: 'Main Store',
        status: 'draft',
        paymentStatus: 'unpaid',
        paymentMethod: 'credit',
        paidAmount: '',
        amountReceived: '',
        taxAmount: '',
        shippingCost: '',
        additionalCharges: '',
        discountAmount: '',
        dueDate: '',
        notes: '',
        internalNotes: '',
        items: [blankLine()],
        attachments: [],
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save purchase');
    }
  };

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Purchases" subtitle="Receive stock, track supplier balances, and document every delivery." />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 xl:px-8 py-5 space-y-5">
          {/* Header card */}
          <div className="card p-5 sm:p-6">
            <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
              <div>
                <p className="text-[13px] uppercase tracking-[0.14em] text-on-surface-variant/55 font-bold">Purchase workspace</p>
                <h2 className="text-[20px] font-extrabold text-on-surface mt-1">Supplier receiving and stock intake</h2>
                <p className="text-[14px] text-on-surface-variant/65 mt-1.5 max-w-2xl">
                  Capture supplier details, line items, partial receipts, payment terms, and supporting documents in one flow.
                </p>
              </div>
              <button onClick={() => setShowForm((v) => !v)} className="btn-primary self-start">
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>add</span>
                {showForm ? 'Hide form' : 'New Purchase'}
              </button>
            </div>
          </div>

          {showForm && (
            <form onSubmit={handleSubmit} className="space-y-md">
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-md">
                <section className="card p-xl xl:col-span-2 space-y-lg">
                  <div className="flex items-center gap-sm">
                    <span className="material-symbols-outlined text-primary">local_shipping</span>
                    <div>
                      <h3 className="font-bold text-on-surface">Supplier and document info</h3>
                      <p className="text-[13.5px] text-on-surface-variant">Header details for the purchase order and receiving note.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                    <div>
                      <label className="label">Supplier</label>
                      <select className="input" value={form.supplier} onChange={(e) => updateField('supplier', e.target.value)}>
                        <option value="">Select supplier</option>
                        {suppliers.map((supplier) => (
                          <option key={supplier._id} value={supplier._id}>{supplier.name}</option>
                        ))}
                      </select>
                      {selectedSupplier && <p className="text-[13.5px] text-on-surface-variant mt-unit">{selectedSupplier.phone || selectedSupplier.email || 'No contact details saved.'}</p>}
                    </div>
                    <div>
                      <label className="label">Supplier Invoice #</label>
                      <input className="input" value={form.supplierInvoiceNumber} onChange={(e) => updateField('supplierInvoiceNumber', e.target.value)} placeholder="Invoice from supplier" />
                    </div>
                    <div>
                      <label className="label">Purchase Reference</label>
                      <input className="input" value={form.referenceNumber} onChange={(e) => updateField('referenceNumber', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Purchase Date</label>
                      <input type="date" className="input" value={form.purchaseDate} onChange={(e) => updateField('purchaseDate', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Expected Delivery</label>
                      <input type="date" className="input" value={form.expectedDeliveryDate} onChange={(e) => updateField('expectedDeliveryDate', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Warehouse / Location</label>
                      <input className="input" value={form.warehouse} onChange={(e) => updateField('warehouse', e.target.value)} />
                    </div>
                  </div>
                </section>

                <aside className="card p-xl space-y-lg">
                  <div className="flex items-center gap-sm">
                    <span className="material-symbols-outlined text-primary">payments</span>
                    <div>
                      <h3 className="font-bold text-on-surface">Totals and payment</h3>
                      <p className="text-[13.5px] text-on-surface-variant">Keep your supplier balance and stock cost accurate.</p>
                    </div>
                  </div>
                  <div className="space-y-sm text-[13.5px]">
                    <div className="flex justify-between"><span className="text-on-surface-variant">Subtotal</span><span className="font-mono tabular-nums">{fmt(subtotal)}</span></div>
                    <div className="flex justify-between"><span className="text-on-surface-variant">Tax</span><span className="font-mono tabular-nums">{fmt(taxAmount)}</span></div>
                    <div className="flex justify-between"><span className="text-on-surface-variant">Shipping</span><span className="font-mono tabular-nums">{fmt(shippingCost)}</span></div>
                    <div className="flex justify-between"><span className="text-on-surface-variant">Other charges</span><span className="font-mono tabular-nums">{fmt(additionalCharges)}</span></div>
                    <div className="flex justify-between"><span className="text-on-surface-variant">Discount</span><span className="font-mono tabular-nums">- {fmt(discountAmount)}</span></div>
                    <div className="flex justify-between border-t border-outline-variant pt-sm font-bold text-on-surface">
                      <span>Grand Total</span><span className="font-mono tabular-nums text-primary">{fmt(grandTotal)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-sm">
                    <div>
                      <label className="label">Payment Status</label>
                      <select className="input" value={form.paymentStatus} onChange={(e) => updateField('paymentStatus', e.target.value)}>
                        <option value="unpaid">Unpaid</option>
                        <option value="part_paid">Part Paid</option>
                        <option value="paid">Paid</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Payment Method</label>
                      <select className="input" value={form.paymentMethod} onChange={(e) => updateField('paymentMethod', e.target.value)}>
                        <option value="credit">Credit</option>
                        <option value="cash">Cash</option>
                        <option value="bank">Bank</option>
                        <option value="mobile_money">Mobile Money</option>
                        <option value="card">Card</option>
                        <option value="mixed">Mixed</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Amount Paid Now</label>
                      <input type="number" min="0" className="input" value={form.paidAmount} onChange={(e) => updateField('paidAmount', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Amount Received on Delivery</label>
                      <input type="number" min="0" className="input" value={form.amountReceived} onChange={(e) => updateField('amountReceived', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Due Date</label>
                      <input type="date" className="input" value={form.dueDate} onChange={(e) => updateField('dueDate', e.target.value)} />
                    </div>
                  </div>
                  <div className="rounded-xl bg-surface-container-low p-md text-[13.5px] space-y-xs">
                    <div className="flex justify-between"><span>Balance Due</span><span className="font-mono tabular-nums font-bold">{fmt(balanceDue)}</span></div>
                    <div className="flex justify-between"><span>Warehouse</span><span className="font-medium">{form.warehouse || 'Not set'}</span></div>
                  </div>
                </aside>
              </div>

              <section className="card p-xl space-y-lg">
                <div className="flex items-center justify-between gap-md">
                  <div className="flex items-center gap-sm">
                    <span className="material-symbols-outlined text-primary">receipt_long</span>
                    <div>
                      <h3 className="font-bold text-on-surface">Item entry</h3>
                      <p className="text-[13.5px] text-on-surface-variant">Scan or search products, then capture ordered and received quantities.</p>
                    </div>
                  </div>
                  <button type="button" onClick={addLine} className="btn-secondary">
                    <span className="material-symbols-outlined text-base">add</span>
                    Add line
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="tabular-nums w-full text-left border-collapse">
                    <thead className="table-head">
                      <tr>
                        <th className="px-md py-md">Product</th>
                        <th className="px-md py-md">Qty</th>
                        <th className="px-md py-md">Received</th>
                        <th className="px-md py-md">Unit Cost</th>
                        <th className="px-md py-md">Batch</th>
                        <th className="px-md py-md">Expiry</th>
                        <th className="px-md py-md text-right">Line Total</th>
                        <th className="px-md py-md" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.04]">
                      {form.items.map((item, index) => (
                        <tr key={index} className="table-row align-top">
                          <td className="px-md py-md min-w-[220px]">
                            <input
                              list="purchase-products"
                              className="input"
                              value={item.productName}
                              onChange={(e) => {
                                const name = e.target.value;
                                const selected = products.find((p) => p.name === name);
                                updateLine(index, 'productName', name);
                                updateLine(index, 'variantId', '');
                                if (selected) {
                                  updateLine(index, 'productId', selected._id);
                                  if (!item.unitCost) updateLine(index, 'unitCost', selected.costPrice || selected.price || 0);
                                  if (variantsEnabled && selected.hasVariants) void loadVariants(selected._id);
                                }
                              }}
                              placeholder="Search product"
                            />
                            {variantsEnabled && (() => {
                              const product = products.find((p) => p._id === item.productId);
                              if (!product?.hasVariants) return null;
                              const variants = variantsByProduct[product._id] || [];
                              return (
                                <select
                                  aria-label={`Variant for ${product.name}`}
                                  className="input mt-1.5"
                                  value={item.variantId}
                                  onFocus={() => loadVariants(product._id)}
                                  onChange={(e) => {
                                    updateLine(index, 'variantId', e.target.value);
                                    const chosen = variants.find((v) => v._id === e.target.value);
                                    if (chosen?.costPrice) updateLine(index, 'unitCost', chosen.costPrice);
                                  }}
                                >
                                  <option value="">Select variant</option>
                                  {variants.map((v) => (
                                    <option key={v._id} value={v._id}>
                                      {v.label} ({v.stock} in stock)
                                    </option>
                                  ))}
                                </select>
                              );
                            })()}
                          </td>
                          <td className="px-md py-md w-[90px]"><input type="number" min="1" className="input" value={item.quantity} onChange={(e) => updateLine(index, 'quantity', e.target.value)} /></td>
                          <td className="px-md py-md w-[110px]"><input type="number" min="0" className="input" value={item.quantityReceived} onChange={(e) => updateLine(index, 'quantityReceived', e.target.value)} /></td>
                          <td className="px-md py-md w-[140px]"><input type="number" min="0" step="0.01" className="input" value={item.unitCost} onChange={(e) => updateLine(index, 'unitCost', e.target.value)} /></td>
                          <td className="px-md py-md w-[130px]"><input className="input" value={item.batchNumber} onChange={(e) => updateLine(index, 'batchNumber', e.target.value)} /></td>
                          <td className="px-md py-md w-[140px]"><input type="date" className="input" value={item.expiryDate} onChange={(e) => updateLine(index, 'expiryDate', e.target.value)} /></td>
                          <td className="px-md py-md text-right font-mono tabular-nums font-bold">{fmt(calcLine(item))}</td>
                          <td className="px-md py-md text-right">
                            <button type="button" onClick={() => removeLine(index)} className="btn-icon text-error hover:bg-red-50">
                              <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <datalist id="purchase-products">
                  {products.map((product) => (
                    <option key={product._id} value={product.name} />
                  ))}
                </datalist>
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-md">
                <section className="card p-xl lg:col-span-2 space-y-md">
                  <div className="flex items-center gap-sm">
                    <span className="material-symbols-outlined text-primary">comment</span>
                    <h3 className="font-bold text-on-surface">Notes and attachments</h3>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                    <div className="md:col-span-2">
                      <label className="label">Purchase Notes</label>
                      <textarea className="input min-h-[110px]" value={form.notes} onChange={(e) => updateField('notes', e.target.value)} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="label">Internal Notes</label>
                      <textarea className="input min-h-[110px]" value={form.internalNotes} onChange={(e) => updateField('internalNotes', e.target.value)} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="label">Upload attachment</label>
                      <input
                        type="file"
                        accept="image/*"
                        className="input"
                        onChange={(e) => uploadAttachment(e.target.files?.[0])}
                        disabled={attachmentBusy}
                      />
                      <p className="text-[13.5px] text-on-surface-variant mt-unit">Invoice photo, delivery note, or supplier receipt.</p>
                    </div>
                  </div>
                  {form.attachments.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                      {form.attachments.map((attachment, index) => (
                        <a key={`${attachment.url}-${index}`} href={attachment.url} target="_blank" rel="noreferrer" className="rounded-xl border border-black/[0.06] p-sm flex items-center gap-sm hover:bg-black/[0.02]">
                          <span className="material-symbols-outlined text-primary">attach_file</span>
                          <span className="text-[13.5px] truncate">{attachment.name}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </section>

                <section className="card p-xl space-y-md">
                  <div className="flex items-center gap-sm">
                    <span className="material-symbols-outlined text-primary">progress_activity</span>
                    <h3 className="font-bold text-on-surface">Receiving controls</h3>
                  </div>
                  <div className="space-y-sm">
                    <div>
                      <label className="label">Purchase Status</label>
                      <select className="input" value={form.status} onChange={(e) => updateField('status', e.target.value)}>
                        <option value="draft">Draft</option>
                        <option value="sent">Ordered</option>
                        <option value="partial">Partially Received</option>
                        <option value="received">Received</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Shipping Cost</label>
                      <input type="number" min="0" step="0.01" className="input" value={form.shippingCost} onChange={(e) => updateField('shippingCost', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Tax Amount</label>
                      <input type="number" min="0" step="0.01" className="input" value={form.taxAmount} onChange={(e) => updateField('taxAmount', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Additional Charges</label>
                      <input type="number" min="0" step="0.01" className="input" value={form.additionalCharges} onChange={(e) => updateField('additionalCharges', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Discount</label>
                      <input type="number" min="0" step="0.01" className="input" value={form.discountAmount} onChange={(e) => updateField('discountAmount', e.target.value)} />
                    </div>
                    <div>
                      <label className="label">Delivery Location</label>
                      <input className="input" value={form.location} onChange={(e) => updateField('location', e.target.value)} />
                    </div>
                  </div>
                </section>
              </div>

              <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-sm">
                <div className="text-[13.5px] text-on-surface-variant md:mr-auto">
                  Balance due after this payment: <span className="font-mono tabular-nums font-bold text-on-surface">{fmt(balanceDue)}</span>
                </div>
                <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Purchase
                </button>
              </div>
            </form>
          )}

          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-line/70 flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold text-on-surface">Recent purchases</h3>
                <p className="text-[13.5px] text-on-surface-variant/55 mt-0.5">Supplier, date, status, and total cost overview.</p>
              </div>
            </div>
            <div className="table-sticky overflow-auto max-h-[70vh]">
              <table className="tabular-nums w-full text-left border-collapse">
                <thead className="table-head">
                  <tr>
                    <th className="px-lg py-md">Date</th>
                    <th className="px-lg py-md">Reference</th>
                    <th className="px-lg py-md">Supplier</th>
                    <th className="px-lg py-md">Status</th>
                    <th className="px-lg py-md text-center">Items</th>
                    <th className="px-lg py-md text-right">Total</th>
                    <th className="px-lg py-md text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.04]">
                  {loading ? (
                    <SkeletonRows count={5} cols={7} />
                  ) : purchases.length ? purchases.map((purchase) => (
                    <tr key={purchase._id} className="table-row">
                      <td className="px-lg py-md text-[13.5px] text-on-surface-variant">{purchase.purchaseDate ? new Date(purchase.purchaseDate).toLocaleDateString('en-KE') : '—'}</td>
                      <td className="px-lg py-md font-mono tabular-nums text-[13.5px] text-primary font-semibold">{purchase.referenceNumber || purchase.supplierInvoiceNumber || '—'}</td>
                      <td className="px-lg py-md font-semibold">{purchase.supplier?.name || '—'}</td>
                      <td className="px-lg py-md">
                        <span className="badge badge-green">{purchase.status || 'received'}</span>
                      </td>
                      <td className="px-lg py-md text-center">{purchase.items?.length || 0}</td>
                      <td className="px-lg py-md text-right font-mono tabular-nums font-bold">{fmt(purchase.totalCost)}</td>
                      <td className="px-lg py-md text-right font-mono tabular-nums">{fmt(purchase.balanceDue)}</td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState
                          icon="receipt_long"
                          title="No purchases yet"
                          message="Create your first purchase to start tracking supplier receiving and stock costs."
                          action={(
                            <button onClick={() => setShowForm(true)} className="btn-primary">
                              New Purchase
                            </button>
                          )}
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
