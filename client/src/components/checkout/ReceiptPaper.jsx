import { formatDob, formatVerifiedAt } from '../../config/liquor';
import { formatSerialDate } from '../../config/serials';
import { formatBulkQuantity } from '../../config/bulkUnits';

export default function ReceiptPaper({
  sale,
  settings = {},
  printable = false,
  className = '',
}) {
  if (!sale) return null;

  const safeSettings = settings || {};
  const currency = safeSettings.currency || 'KES';
  const fmt = (n) => `${currency} ${Number(n || 0).toLocaleString('en-KE')}`;
  const vatRate = Number(safeSettings.vatRate ?? sale.vatRate ?? 0);
  const showLogo = safeSettings.receiptShowLogo !== false && safeSettings.logoUrl;
  const businessName = safeSettings.name || 'Duka POS';
  const items = sale.items || [];
  const serialItems = items.filter((item) => Array.isArray(item.serials) && item.serials.length > 0);
  const headerText = safeSettings.receiptHeader === undefined
    ? 'Thank you for shopping with us!'
    : String(safeSettings.receiptHeader || '').trim();
  const footerText = String(safeSettings.receiptFooter ?? '').trim();
  const customer = sale.customer;
  const showLoyalty = customer && (customer.tier || customer.loyaltyPoints !== undefined);

  return (
    <div
      id={printable ? 'print-receipt-container' : undefined}
      data-testid="receipt-container"
      className={`bg-white p-4 text-black rounded-lg border border-dashed border-outline font-mono tabular-nums text-[12.5px] leading-[1.45] flex flex-col gap-sm print:border-0 print:p-0 ${className}`}
      style={{
        fontFamily: safeSettings.receiptFontType || 'Arial',
        fontSize: { small: '8.5pt', medium: '10pt', large: '11.5pt' }[safeSettings.receiptFontSize] || '10pt',
      }}
    >
      <div className="text-center space-y-unit">
        {showLogo ? (
          <img src={safeSettings.logoUrl} alt={`${businessName} logo`} className="w-12 h-12 object-contain mx-auto" />
        ) : null}
        <h2 className="text-[15px] font-black tracking-tight uppercase leading-tight">{businessName}</h2>
        <p className="text-[13px] text-gray-500 uppercase">{sale.branch}</p>
        {safeSettings.receiptPhone && (
          <p className="text-[13px] text-gray-500" data-testid="receipt-phone">Tel: {safeSettings.receiptPhone}</p>
        )}
        {safeSettings.receiptAddress && (
          <p className="text-[13px] text-gray-500" data-testid="receipt-address">{safeSettings.receiptAddress}</p>
        )}
      </div>

      <div className="border-t border-dashed border-black/30 my-xs" />

      <div className="space-y-unit text-[13px]">
        <div className="flex justify-between">
          <span>Receipt:</span>
          <span className="font-bold">{sale.receiptNumber}</span>
        </div>
        {safeSettings.receiptShowDateTime && (
          <div className="flex justify-between" data-testid="receipt-datetime">
            <span>Date:</span>
            <span>
              {new Date(sale.createdAt).toLocaleString('en-KE', {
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
        {safeSettings.receiptShowServedBy && (
          <div className="flex justify-between" data-testid="receipt-served-by">
            <span>Cashier:</span>
            <span>{sale.cashier?.name || sale.cashierName}</span>
          </div>
        )}
        {customer && (
          <div className="flex justify-between">
            <span>Customer:</span>
            <span>{customer.name}</span>
          </div>
        )}
      </div>

      <div className="border-t border-dashed border-black/30 my-xs" />

      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-dashed border-black/30">
            <th className="pb-unit font-bold">Item</th>
            <th className="pb-unit text-center font-bold">Qty</th>
            <th className="pb-unit text-right font-bold">Total</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item._id || `${item.name}-${index}`} className="align-top">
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
          <div className="text-[13px] space-y-unit" data-testid="receipt-serials">
            <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Serial Numbers</p>
            {serialItems.map((item) => item.serials.map((serial) => (
              <div key={`${item._id || item.name}-${serial.serial}`} className="flex justify-between gap-2">
                <span className="max-w-[150px] truncate">{item.name}:</span>
                <span className="text-right">
                  <span className="font-mono font-bold">{serial.serial}</span>
                  {serial.warrantyEnd && (
                    <span className="block text-[12px] text-gray-600 print:text-black">
                      Warranty until {formatSerialDate(serial.warrantyEnd)}
                    </span>
                  )}
                </span>
              </div>
            )))}
          </div>
        </>
      )}

      <div className="border-t border-dashed border-black/30 my-xs" />

      <div className="space-y-unit text-[13px] font-mono">
        {safeSettings.receiptShowTaxBreakdown && (
          <>
            <div className="flex justify-between" data-testid="receipt-subtotal">
              <span>Subtotal:</span>
              <span>{fmt(sale.subtotal)}</span>
            </div>
            <div className="flex justify-between" data-testid="receipt-vat">
              <span>VAT ({vatRate}%):</span>
              <span>{fmt(sale.vatAmount)}</span>
            </div>
          </>
        )}
        {sale.discount > 0 && (
          <div className="flex justify-between text-red-600 font-bold">
            <span>Discount:</span>
            <span>- {fmt(sale.discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-[13.5px] font-black border-t border-dashed border-black/30 pt-unit mt-unit">
          <span>GRAND TOTAL:</span>
          <span>{fmt(sale.grandTotal)}</span>
        </div>
      </div>

      <div className="border-t border-dashed border-black/30 my-xs" />

      <div className="space-y-unit text-[13px]">
        <div className="flex justify-between">
          <span>Payment Method:</span>
          <span className="font-bold uppercase">{sale.paymentMethod}</span>
        </div>
        {sale.paymentMethod === 'split' && sale.splitPayments?.length > 0 && (
          <div className="pl-md py-xs space-y-unit border-l border-dashed border-black/30">
            {sale.splitPayments.map((payment, index) => (
              <div key={index} className="flex justify-between text-[13px]">
                <span className="capitalize">{payment.method}:</span>
                <span>{fmt(payment.amount)} {payment.ref ? `(Ref: ${payment.ref})` : ''}</span>
              </div>
            ))}
          </div>
        )}
        {sale.mpesaRef && (
          <div className="flex justify-between">
            <span>M-Pesa Ref:</span>
            <span className="font-mono text-[13px]">{sale.mpesaRef}</span>
          </div>
        )}
      </div>

      {sale.status === 'refunded' && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="border-t border-dashed border-red-300 pt-1 text-red-600 font-bold text-center" data-testid="receipt-refunded">
            *** REFUNDED ***
            {sale.refundReason && <p className="font-normal text-[13px]">{sale.refundReason}</p>}
          </div>
        </>
      )}

      {sale.creditSale && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-[13px] space-y-unit" data-testid="receipt-credit-sale">
            <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Credit Account</p>
            <div className="flex justify-between">
              <span>Account:</span>
              <span className="font-bold">
                {sale.creditSale.customerName || customer?.name || 'Customer'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Charged to account:</span>
              <span className="font-mono">{fmt(sale.creditSale.amount)}</span>
            </div>
            <div className="flex justify-between">
              <span>Previous balance:</span>
              <span className="font-mono">{fmt(sale.creditSale.balanceBefore)}</span>
            </div>
            <div className="flex justify-between">
              <span>New balance:</span>
              <span className="font-mono font-bold">{fmt(sale.creditSale.balanceAfter)}</span>
            </div>
            {sale.creditSale.creditLimit !== undefined && (
              <div className="flex justify-between">
                <span>Credit limit:</span>
                <span className="font-mono">{fmt(sale.creditSale.creditLimit)}</span>
              </div>
            )}
          </div>
        </>
      )}

      {sale.prescription && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-[13px] space-y-unit" data-testid="receipt-prescription">
            <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Prescription</p>
            <div className="flex justify-between">
              <span>Patient:</span>
              <span className="font-bold">{sale.prescription.patientName}</span>
            </div>
            <div className="flex justify-between">
              <span>Prescriber:</span>
              <span>{sale.prescription.prescriberName}</span>
            </div>
            <div className="flex justify-between">
              <span>Rx No:</span>
              <span className="font-mono">{sale.prescription.prescriptionNumber}</span>
            </div>
            {sale.prescription.notes && (
              <p className="text-[13px] text-gray-600 print:text-black">
                Notes: {sale.prescription.notes}
              </p>
            )}
          </div>
        </>
      )}

      {sale.ageVerification && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-[13px] space-y-unit" data-testid="receipt-age-verification">
            <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Age Verification</p>
            <div className="flex justify-between">
              <span>Customer:</span>
              <span className="font-bold">
                {sale.ageVerification.customerName || sale.customerName || 'Customer'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Date of Birth:</span>
              <span className="tabular-nums">{formatDob(sale.ageVerification.dateOfBirth)}</span>
            </div>
            <div className="flex justify-between">
              <span>Age Verified:</span>
              <span className="font-bold tabular-nums">
                {sale.ageVerification.ageAtPurchase} (minimum {sale.ageVerification.minimumAge ?? 18})
              </span>
            </div>
            <div className="flex justify-between">
              <span>National ID:</span>
              <span className="font-mono">{sale.ageVerification.nationalId}</span>
            </div>
            {Array.isArray(sale.ageVerification.items) && sale.ageVerification.items.length > 0 && (
              <div className="flex justify-between gap-2">
                <span>Restricted Items:</span>
                <span className="text-right">
                  {sale.ageVerification.items.map((item) => `${item.name} ×${item.quantity}`).join(', ')}
                </span>
              </div>
            )}
            {sale.ageVerification.verifiedByName && (
              <div className="flex justify-between">
                <span>Verified By:</span>
                <span>{sale.ageVerification.verifiedByName}</span>
              </div>
            )}
            {sale.ageVerification.verifiedAt && (
              <div className="flex justify-between">
                <span>Verified At:</span>
                <span className="tabular-nums">{formatVerifiedAt(sale.ageVerification.verifiedAt)}</span>
              </div>
            )}
          </div>
        </>
      )}

      {showLoyalty && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-[13px] space-y-unit bg-gray-50 p-sm rounded border border-gray-200 print:bg-transparent print:border-black">
            <p className="font-bold text-center uppercase tracking-wider text-[12.5px] text-gray-600 print:text-black">Loyalty Club Summary</p>
            <div className="flex justify-between">
              <span>Tier:</span>
              <span className="font-bold">{customer.tier}</span>
            </div>
            <div className="flex justify-between">
              <span>Current Balance:</span>
              <span className="font-bold">{customer.loyaltyPoints} pts</span>
            </div>
          </div>
        </>
      )}

      {(headerText || footerText) && (
        <>
          <div className="border-t border-dashed border-black/30 my-xs" />
          <div className="text-center py-sm space-y-xs">
            {headerText && (
              <p className="text-[13px] font-bold uppercase tracking-wider">{headerText}</p>
            )}
            {footerText && (
              <p className="text-[13px] text-gray-600 print:text-black whitespace-pre-line">{footerText}</p>
            )}
            <div className="font-mono text-[12.5px] mt-xs text-gray-400 print:text-black">
              ||||| | |||| || ||| |||||
            </div>
          </div>
        </>
      )}
    </div>
  );
}
