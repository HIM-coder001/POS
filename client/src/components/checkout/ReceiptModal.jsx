import ReceiptPaper from './ReceiptPaper';

export default function ReceiptModal({
  completedSaleData,
  settings,
  onClose,
  onPrint,
}) {
  if (!completedSaleData) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-md overflow-y-auto print:p-0">
      <div className="bg-surface-container-lowest rounded-2xl shadow-overlay w-full max-w-md p-lg animate-fade-in flex flex-col my-8 print:my-0 print:shadow-none print:border-0 print:w-full">
        <div className="flex justify-between items-center mb-md border-b pb-sm print:hidden">
          <div>
            <h3 className="text-title-md font-bold text-on-surface">Sale Completed 🎉</h3>
            <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">{completedSaleData.receiptNumber}</p>
          </div>
          <div className="flex items-center gap-sm">
            <button onClick={onPrint} className="p-2 text-primary hover:bg-primary/10 rounded-lg flex items-center gap-1 text-[13.5px] font-semibold">
              <span className="material-symbols-outlined text-lg">print</span> Print
            </button>
            <button onClick={onClose} className="text-outline hover:text-primary p-2" aria-label="Close receipt">
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        <ReceiptPaper sale={completedSaleData} settings={settings} printable />
      </div>
    </div>
  );
}
