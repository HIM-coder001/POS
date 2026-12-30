import { formatDob, formatVerifiedAt } from '../../config/liquor';
import { formatSerialDate } from '../../config/serials';
import { formatBulkQuantity } from '../../config/bulkUnits';

const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;

export default function ReceiptModal({
  completedSaleData,
  settings,
  onClose,
  onPrint,
}) {
  if (!completedSaleData) return null;
  const vatRate = Number(settings?.vatRate ?? completedSaleData.vatRate ?? 0);
  const showLogo = settings?.receiptShowLogo !== false && settings?.logoUrl;
  const businessName = settings?.name || 'Duka POS';
  const serialItems = (completedSaleData.items || []).filter(item => Array.isArray(item.serials) && item.serials.length > 0);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-md overflow-y-auto print:p-0">
      <div className="bg-surface-container-lowest rounded-2xl shadow-overlay w-full max-w-md p-lg animate-fade-in flex flex-col my-8 print:my-0 print:shadow-none print:border-0 print:w-full">
        <div className="flex justify-between items-center mb-md border-b pb-sm print:hidden">
          <div>
            <h3 className="text-title-md font-bold text-on-surface">Sale Completed 🎉</h3>
            <p className="text-[14px] text-on-surface-variant/60 mt-[2px]">{completedSaleData.receiptNumber}</p>
          </div>
          <div className="flex items-center gap-sm">
            <button onClick={onPrint} className="p-2 text-primary hover:bg-primary/10 rounded-lg flex items-center gap-1 text-[15px] font-semibold">
              <span className="material-symbols-outlined text-lg">print</span> Print
            </button>
            <button onClick={onClose} className="text-outline hover:text-primary p-2" aria-label="Close receipt">
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        <div
          id="print-receipt-container"
          data-testid="receipt-container"
          className="bg-white p-lg text-black rounded-lg border border-dashed border-outline font-mono tabular-nums text-[15px] flex flex-col gap-sm print:border-0 print:p-0"
          style={{
            fontFamily: settings.receiptFontType || 'Arial',
            fontSize: { small: '10pt', medium: '12pt', large: '14pt' }[settings.receiptFontSize] || '12pt',
          }}
        >
          <div className="text-center space-y-unit">
            {showLogo ? (
              <img src={settings.logoUrl} alt={`${businessName} logo`} className="w-14 h-14 object-contain mx-auto" />
            ) : null}
            <h2 className="text-lg font-black tracking-tight uppercase">{businessName}</h2>
            <p className="text-[14px] text-gray-500 uppercase">{completedSaleData.branch}</p>
            {settings.receiptPhone && (
              <p className="text-[14px] text-gray-500" data-testid="receipt-phone">Tel: {settings.receiptPhone}</p>
            )}
            {settings.receiptAddress && (
              <p className="text-[14px] text-gray-500" data-testid="receipt-address">{settings.receiptAddress}</p>
            )}
          </div>

          <div className="border-t border-dashed border-black/30 my-xs" />

          <div className="space-y-unit text-[14px]">
            <div className="flex justify-between">
              <span>Receipt:</span>
              <span className="font-bold">{completedSaleData.receiptNumber}</span>
            </div>
            {settings.receiptShowDateTime && (
              <div className="flex justify-between" data-testid="receipt-datetime">
                <span>Date:</span>
                <span>
                  {new Date(completedSaleData.createdAt).toLocaleString('en-KE', {
                    timeZone: 'Africa/Nairobi',
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </span>
              </div>
            )}
            {settings.receiptShowServedBy && (
              <div className="flex justify-between" data-testid="receipt-served-by">
                <span>Cashier:</span>
                <span>{completedSaleData.cashier?.name || completedSaleData.cashierName}</span>
              </div>
            )}
            {completedSaleData.customer && (
              <div className="flex justify-between">
                <span>Customer:</span>
                <span>{completedSaleData.customer.name}</span>
              </div>
            )}
          </div>

          <div className="border-t border-dashed border-black/30 my-xs" />

          <table className="w-full text-left text-[14px]">
            <thead>
              <tr className="border-b border-dashed border-black/30">
                <th className="pb-unit font-bold">Item</th>
                <th className="pb-unit text-center font-bold">Qty</th>
                <th className="pb-unit text-right font-bold">Total</th>
              </tr>
            </thead>
            <tbody>
              {completedSaleData.items.map(item => (
                <tr key={item._id} className="align-top">
                  <td className="py-unit max-w-[150px]">
                    <div className="truncate">{item.name}</div>
                    {item.variant?.label && (
                      <div className="truncate text-[12px] text-gray-600 print:text-black">{item.variant.label}</div>
                    )}
                  </td>
                  <td className="py-unit text-center">
                    <span>{formatBulkQuantity(item.quantity)}{item.bulkUnit?.name ? ` ${item.bulkUnit.name}` : ''}</span>
                    {item.bulkUnit?.baseQuantity !== undefined && Number(item.bulkUnit?.factor) > 1 && (
                      <div className="text-[12px] text-gray-600 print:text-black">
                        = {formatBulkQuantity(item.bulkUnit.baseQuantity)} {item.bulkUnit.baseUnit}
                      </div>
                    )}
                  </td>
                  <td className="py-unit text-right font-mono">{fmt(item.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {serialItems.length > 0 && (
            <>
              <div className="border-t border-dashed border-black/30 my-xs" />
              <div className="text-[14px] space-y-unit" data-testid="receipt-serials">
                <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Serial Numbers</p>
                {serialItems.map(item => item.serials.map(s => (
                  <div key={`${item._id || item.name}-${s.serial}`} className="flex justify-between gap-2">
                    <span className="max-w-[150px] truncate">{item.name}:</span>
                    <span className="text-right">
                      <span className="font-mono font-bold">{s.serial}</span>
                      {s.warrantyEnd && (
                        <span className="block text-[12px] text-gray-600 print:text-black">
                          Warranty until {formatSerialDate(s.warrantyEnd)}
                        </span>
                      )}
                    </span>
                  </div>
                )))}
              </div>
            </>
          )}

          <div className="border-t border-dashed border-black/30 my-xs" />

          <div className="space-y-unit text-[14px] font-mono">
            {settings.receiptShowTaxBreakdown && (
              <>
                <div className="flex justify-between" data-testid="receipt-subtotal">
                  <span>Subtotal:</span>
                  <span>{fmt(completedSaleData.subtotal)}</span>
                </div>
                <div className="flex justify-between" data-testid="receipt-vat">
                  <span>VAT ({vatRate}%):</span>
                  <span>{fmt(completedSaleData.vatAmount)}</span>
                </div>
              </>
            )}
            {completedSaleData.discount > 0 && (
              <div className="flex justify-between text-red-600 font-bold">
                <span>Discount:</span>
                <span>- {fmt(completedSaleData.discount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[15px] font-black border-t border-dashed border-black/30 pt-unit mt-unit">
              <span>GRAND TOTAL:</span>
              <span>{fmt(completedSaleData.grandTotal)}</span>
            </div>
          </div>

          <div className="border-t border-dashed border-black/30 my-xs" />

          <div className="space-y-unit text-[14px]">
            <div className="flex justify-between">
              <span>Payment Method:</span>
              <span className="font-bold uppercase">{completedSaleData.paymentMethod}</span>
            </div>
            {completedSaleData.paymentMethod === 'split' && completedSaleData.splitPayments?.length > 0 && (
              <div className="pl-md py-xs space-y-unit border-l border-dashed border-black/30">
                {completedSaleData.splitPayments.map((p, idx) => (
                  <div key={idx} className="flex justify-between text-[14px]">
                    <span className="capitalize">{p.method}:</span>
                    <span>{fmt(p.amount)} {p.ref ? `(Ref: ${p.ref})` : ''}</span>
                  </div>
                ))}
              </div>
            )}
            {completedSaleData.mpesaRef && (
              <div className="flex justify-between">
                <span>M-Pesa Ref:</span>
                <span className="font-mono text-[14px]">{completedSaleData.mpesaRef}</span>
              </div>
            )}
          </div>

          {completedSaleData.creditSale && (
            <>
              <div className="border-t border-dashed border-black/30 my-xs" />
              <div className="text-[14px] space-y-unit" data-testid="receipt-credit-sale">
                <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Credit Account</p>
                <div className="flex justify-between">
                  <span>Account:</span>
                  <span className="font-bold">
                    {completedSaleData.creditSale.customerName || completedSaleData.customer?.name || 'Customer'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Charged to account:</span>
                  <span className="font-mono">{fmt(completedSaleData.creditSale.amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Previous balance:</span>
                  <span className="font-mono">{fmt(completedSaleData.creditSale.balanceBefore)}</span>
                </div>
                <div className="flex justify-between">
                  <span>New balance:</span>
                  <span className="font-mono font-bold">{fmt(completedSaleData.creditSale.balanceAfter)}</span>
                </div>
                {completedSaleData.creditSale.creditLimit !== undefined && (
                  <div className="flex justify-between">
                    <span>Credit limit:</span>
                    <span className="font-mono">{fmt(completedSaleData.creditSale.creditLimit)}</span>
                  </div>
                )}
              </div>
            </>
          )}

          {completedSaleData.prescription && (
            <>
              <div className="border-t border-dashed border-black/30 my-xs" />
              <div className="text-[14px] space-y-unit" data-testid="receipt-prescription">
                <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Prescription</p>
                <div className="flex justify-between">
                  <span>Patient:</span>
                  <span className="font-bold">{completedSaleData.prescription.patientName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Prescriber:</span>
                  <span>{completedSaleData.prescription.prescriberName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Rx No:</span>
                  <span className="font-mono">{completedSaleData.prescription.prescriptionNumber}</span>
                </div>
                {completedSaleData.prescription.notes && (
                  <p className="text-[13px] text-gray-600 print:text-black">
                    Notes: {completedSaleData.prescription.notes}
                  </p>
                )}
              </div>
            </>
          )}

          {completedSaleData.ageVerification && (
            <>
              <div className="border-t border-dashed border-black/30 my-xs" />
              <div className="text-[14px] space-y-unit" data-testid="receipt-age-verification">
                <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Age Verification</p>
                <div className="flex justify-between">
                  <span>Customer:</span>
                  <span className="font-bold">
                    {completedSaleData.ageVerification.customerName || completedSaleData.customerName || 'Customer'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Date of Birth:</span>
                  <span className="tabular-nums">{formatDob(completedSaleData.ageVerification.dateOfBirth)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Age Verified:</span>
                  <span className="font-bold tabular-nums">
                    {completedSaleData.ageVerification.ageAtPurchase} (minimum {completedSaleData.ageVerification.minimumAge ?? 18})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>National ID:</span>
                  <span className="font-mono">{completedSaleData.ageVerification.nationalId}</span>
                </div>
                {Array.isArray(completedSaleData.ageVerification.items) && completedSaleData.ageVerification.items.length > 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Restricted Items:</span>
                    <span className="text-right">
                      {completedSaleData.ageVerification.items.map(item => `${item.name} ×${item.quantity}`).join(', ')}
                    </span>
                  </div>
                )}
                {completedSaleData.ageVerification.verifiedByName && (
                  <div className="flex justify-between">
                    <span>Verified By:</span>
                    <span>{completedSaleData.ageVerification.verifiedByName}</span>
                  </div>
                )}
                {completedSaleData.ageVerification.verifiedAt && (
                  <div className="flex justify-between">
                    <span>Verified At:</span>
                    <span className="tabular-nums">{formatVerifiedAt(completedSaleData.ageVerification.verifiedAt)}</span>
                  </div>
                )}
              </div>
            </>
          )}

          {completedSaleData.customer && (
            <>
              <div className="border-t border-dashed border-black/30 my-xs" />
              <div className="text-[14px] space-y-unit bg-gray-50 p-sm rounded border border-gray-200 print:bg-transparent print:border-black">
                <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Loyalty Club Summary</p>
                <div className="flex justify-between">
                  <span>Tier:</span>
                  <span className="font-bold">{completedSaleData.customer.tier}</span>
                </div>
                <div className="flex justify-between">
                  <span>Current Balance:</span>
                  <span className="font-bold">{completedSaleData.customer.loyaltyPoints} pts</span>
                </div>
              </div>
            </>
          )}

          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-center py-sm">
            <p className="text-[14px] font-bold uppercase tracking-wider">Thank you for shopping with us!</p>
            <div className="font-mono text-[12.5px] mt-xs text-gray-400 print:text-black">
              ||||| | |||| || ||| |||||
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
