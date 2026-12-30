const randomToken = () => {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  if (typeof c?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

export function createIdempotencyKey() {
  return `idem_${randomToken()}`;
}

export function createOrderId(prefix = 'POS') {
  const compact = randomToken().replace(/-/g, '').slice(0, 16).toUpperCase();
  return `${prefix}-${compact}`;
}

export function fingerprintCart({ items, paymentMethod, customerId, discount, pointsRedeemed, splitPayments, prescription }) {
  return JSON.stringify({
    items: (items || []).map((i) => {
      const productId = i.variantId ? i.productId : (i._id || i.productId);
      const entry = [productId, i.quantity];
      if (i.variantId) entry.push(i.variantId);
      const serials = Array.isArray(i.serials)
        ? [...i.serials].map((s) => String(s).trim().toUpperCase()).filter(Boolean).sort()
        : [];
      if (serials.length) entry.push(serials);
      return entry;
    }),
    paymentMethod,
    customerId: customerId || null,
    discount: Number(discount) || 0,
    pointsRedeemed: Number(pointsRedeemed) || 0,
    split: (splitPayments || []).map((p) => [p.method, Number(p.amount) || 0, p.checkoutRequestId || null]),
    prescription: prescription
      ? [
        prescription.patientName || '',
        prescription.prescriberName || '',
        prescription.prescriptionNumber || '',
        prescription.notes || '',
      ]
      : null,
  });
}
