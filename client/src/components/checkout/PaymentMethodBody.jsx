import { creditAvailable, creditSaleIssue } from '../../config/wholesale';

export default function PaymentMethodBody({
  activePaymentMethod,
  finalGrandTotal,
  selectedCustomer,
  fmt,
  mpesaStatus,
  mpesaCountdown,
  mpesaPhone,
  setMpesaPhone,
  mpesaLoading,
  handleMpesa,
  resetMpesaState,
  mpesaRef,
  mpesaSaleError,
  onRetryMpesaSale,
  completingLoading,
  cashReceived,
  setCashReceived,
  splitCash,
  setSplitCash,
  splitCard,
  setSplitCard,
  splitMpesa,
  setSplitMpesa,
  splitMpesaPaid,
  splitMpesaStatus,
  splitMpesaCountdown,
  splitMpesaPhone,
  setSplitMpesaPhone,
  splitMpesaLoading,
  handleSplitMpesa,
  handleSplitMpesaCancel,
  resetSplitMpesaState,
  splitMpesaRef,
}) {
  const creditIssue = activePaymentMethod === 'credit'
    ? creditSaleIssue(selectedCustomer, finalGrandTotal)
    : null;
  const creditBalanceAfter = selectedCustomer
    ? Number(selectedCustomer.creditBalance || 0) + Number(finalGrandTotal || 0)
    : 0;

  return (
    <div className="flex-1 overflow-y-auto p-lg">
      <div className="space-y-md">
        {activePaymentMethod === 'cash' && (
          <div className="space-y-md animate-fade-in">
            <div className="flex items-center gap-sm text-primary mb-sm">
              <span className="material-symbols-outlined">payments</span>
              <h4 className="font-bold text-[13.5px] uppercase tracking-wide">Cash Sale</h4>
            </div>

            <div className="bg-surface-container p-md rounded-xl text-center">
              <p className="text-[13.5px] text-on-surface-variant uppercase tracking-wider">Amount to Pay</p>
              <p className="text-headline-md font-bold text-primary font-mono tabular-nums">{fmt(finalGrandTotal)}</p>
            </div>

            <div>
              <label className="label">Cash Tendered / Received</label>
              <input
                type="number"
                placeholder="0.00"
                value={cashReceived}
                onChange={e => setCashReceived(e.target.value)}
                className="input font-mono tabular-nums text-lg h-12 text-center"
              />
            </div>

            {Number(cashReceived) > 0 && (
              <div className="bg-surface-container-low p-md rounded-xl flex justify-between items-center border border-outline-variant/30 animate-fade-in">
                <span className="text-[13.5px] font-semibold text-on-surface-variant">Change Due:</span>
                <span className="text-title-md font-bold text-success font-mono tabular-nums">
                  {Number(cashReceived) >= finalGrandTotal
                    ? fmt(Number(cashReceived) - finalGrandTotal)
                    : 'Insufficient Cash'}
                </span>
              </div>
            )}
          </div>
        )}

        {activePaymentMethod === 'card' && (
          <div className="space-y-md animate-fade-in">
            <div className="flex items-center gap-sm text-primary mb-sm">
              <span className="material-symbols-outlined">credit_card</span>
              <h4 className="font-bold text-[13.5px] uppercase tracking-wide">Card Transaction</h4>
            </div>

            <div className="bg-surface-container p-md rounded-xl text-center">
              <p className="text-[13.5px] text-on-surface-variant uppercase tracking-wider">Amount to Charge Card</p>
              <p className="text-headline-md font-bold text-primary font-mono tabular-nums">{fmt(finalGrandTotal)}</p>
            </div>

            <p className="text-[13.5px] text-on-surface-variant bg-surface-container-low p-md rounded-lg border border-outline-variant/30">
              Please insert or tap the customer's card on the PDQ POS terminal, and confirm that the payment has cleared before clicking complete.
            </p>
          </div>
        )}

        {activePaymentMethod === 'mpesa' && (
          <div className="space-y-md animate-fade-in">
            <div className="flex items-center gap-sm text-mpesa-green mb-sm">
              <span className="material-symbols-outlined">smartphone</span>
              <h4 className="font-bold text-[13.5px] uppercase tracking-wide">M-Pesa STK Push</h4>
            </div>

            {mpesaStatus === 'waiting' && (
              <div className="flex flex-col items-center gap-md py-md animate-fade-in">
                <div className="relative w-20 h-20 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full bg-mpesa-green/10 animate-ping" />
                  <div className="absolute inset-2 rounded-full bg-mpesa-green/20 animate-pulse" />
                  <div className="w-14 h-14 rounded-full bg-mpesa-green flex items-center justify-center z-10">
                    <span className="material-symbols-outlined text-white icon-fill text-3xl">smartphone</span>
                  </div>
                </div>
                <div className="text-center">
                  <p className="font-bold text-on-surface text-[14px]">Waiting for payment...</p>
                  <p className="text-[13.5px] text-on-surface-variant mt-1">Check <span className="font-bold font-mono tabular-nums">{mpesaPhone}</span> and enter PIN</p>
                </div>
                <div className="flex items-center gap-sm">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold tabular-nums text-[13.5px]
                    ${mpesaCountdown > 20 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                    {mpesaCountdown}s
                  </div>
                  <p className="text-[13.5px] text-on-surface-variant">Expires in <span className="tabular-nums">{mpesaCountdown}</span> seconds</p>
                </div>
                <button onClick={resetMpesaState}
                  className="text-[13.5px] text-on-surface-variant hover:text-error underline mt-sm">
                  Cancel and retry
                </button>
                <p className="text-[13px] text-on-surface-variant text-center max-w-[320px] leading-relaxed">
                  Stopping checks on this screen does not cancel an STK push already sent by Safaricom. Confirm on the customer’s phone before sending another.
                </p>
              </div>
            )}

            {mpesaStatus === 'success' && (
              <div className="flex flex-col items-center gap-sm py-md animate-fade-in">
                <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center">
                  <span className="material-symbols-outlined icon-fill text-emerald-600 text-4xl">check_circle</span>
                </div>
                <p className="font-bold text-emerald-700 text-[14px]">Payment Confirmed!</p>
                {mpesaRef && <p className="text-[13.5px] font-mono text-on-surface-variant">Ref: {mpesaRef}</p>}
                {mpesaSaleError && (
                  <div className="mt-sm w-full rounded-xl border border-red-200 bg-red-50 p-3 text-center">
                    <p className="text-[13.5px] text-red-700 font-semibold">{mpesaSaleError}</p>
                    <button
                      type="button"
                      onClick={onRetryMpesaSale}
                      disabled={completingLoading}
                      className="btn-primary text-[13.5px] py-sm mt-2 disabled:opacity-50"
                    >
                      {completingLoading ? 'Saving sale…' : 'Retry sale completion'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {mpesaStatus === 'cancelled' && (
              <div className="flex flex-col items-center gap-sm py-md animate-fade-in">
                <div className="w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center">
                  <span className="material-symbols-outlined icon-fill text-amber-600 text-4xl">cancel</span>
                </div>
                <p className="font-bold text-amber-700 text-[14px]">Cancelled by Customer</p>
                <p className="text-[13.5px] text-on-surface-variant">The customer did not complete the payment.</p>
                <button onClick={resetMpesaState} className="btn-secondary text-[13.5px] py-sm mt-sm">Try Again</button>
              </div>
            )}

            {(mpesaStatus === 'failed' || mpesaStatus === 'timeout') && (
              <div className="flex flex-col items-center gap-sm py-md animate-fade-in">
                <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
                  <span className="material-symbols-outlined icon-fill text-red-600 text-4xl">
                    {mpesaStatus === 'timeout' ? 'timer_off' : 'error'}
                  </span>
                </div>
                <p className="font-bold text-red-700 text-[14px]">
                  {mpesaStatus === 'timeout' ? 'Request Timed Out' : 'Payment Failed'}
                </p>
                <p className="text-[13.5px] text-on-surface-variant text-center max-w-[220px]">
                  {mpesaStatus === 'timeout'
                    ? 'No response received in 60 seconds. Please retry.'
                    : 'Payment was not completed. Please retry.'}
                </p>
                {mpesaStatus === 'timeout' && (
                  <p className="text-[13px] text-on-surface-variant text-center max-w-[320px] leading-relaxed">
                    Stopping checks on this screen does not cancel an STK push already sent by Safaricom. Confirm on the customer’s phone before sending another.
                  </p>
                )}
                <button onClick={resetMpesaState} className="btn-secondary text-[13.5px] py-sm mt-sm">Try Again</button>
              </div>
            )}

            {!mpesaStatus && (
              <>
                <div className="bg-surface-container p-md rounded-xl text-center">
                  <p className="text-[13.5px] text-on-surface-variant uppercase tracking-wider">Amount to Push</p>
                  <p className="text-headline-md font-bold text-mpesa-green font-mono tabular-nums">{fmt(finalGrandTotal)}</p>
                </div>

                <div>
                  <label className="label">Customer M-Pesa Phone Number</label>
                  <input
                    type="tel"
                    value={mpesaPhone}
                    onChange={e => setMpesaPhone(e.target.value)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      if (mpesaLoading || mpesaStatus === 'waiting' || mpesaStatus === 'processing') return;
                      handleMpesa();
                    }}
                    placeholder="0712345678"
                    className="input font-mono tabular-nums h-11 text-center text-lg tracking-widest"
                  />
                </div>

                <p className="text-[13.5px] text-on-surface-variant bg-surface-container-low p-md rounded-lg">
                  A prompt will be sent to the customer's phone. The sale completes automatically once they enter their PIN.
                </p>

                <button
                  type="button"
                  onClick={handleMpesa}
                  disabled={mpesaLoading || !mpesaPhone}
                  className="w-full flex items-center justify-center gap-sm py-3 bg-mpesa-green text-white rounded-xl font-bold hover:brightness-110 active:scale-95 transition-all disabled:opacity-50"
                >
                  {mpesaLoading
                    ? <><span className="material-symbols-outlined animate-spin">progress_activity</span>Sending...</>
                    : <><span className="material-symbols-outlined">send</span>Send M-Pesa Request</>}
                </button>
              </>
            )}
          </div>
        )}

        {activePaymentMethod === 'split' && (
          <div className="space-y-md animate-fade-in">
            <div className="flex items-center gap-sm text-primary mb-sm">
              <span className="material-symbols-outlined">call_split</span>
              <h4 className="font-bold text-[13.5px] uppercase tracking-wide">Split Payment Breakdown</h4>
            </div>

            <div className="grid grid-cols-3 gap-md">
              <div>
                <label className="text-[13.5px] text-on-surface-variant font-medium block mb-unit">Cash Amount</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0.00"
                  value={splitCash || ''}
                  onChange={e => setSplitCash(Number(e.target.value))}
                  className="input font-mono tabular-nums h-10 text-center"
                />
              </div>
              <div>
                <label className="text-[13.5px] text-on-surface-variant font-medium block mb-unit">Card Amount</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0.00"
                  value={splitCard || ''}
                  onChange={e => setSplitCard(Number(e.target.value))}
                  className="input font-mono tabular-nums h-10 text-center"
                />
              </div>
              <div>
                <label className="text-[13.5px] text-on-surface-variant font-medium block mb-unit">M-Pesa Amount</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0.00"
                  value={splitMpesa || ''}
                  disabled={splitMpesaPaid}
                  onChange={e => setSplitMpesa(Number(e.target.value))}
                  className="input font-mono tabular-nums h-10 text-center disabled:opacity-50"
                />
              </div>
            </div>

            {splitMpesa > 0 && (
              <div className="bg-surface-container p-md rounded-xl space-y-sm border border-outline-variant/30 animate-fade-in">
                <div className="flex justify-between items-center">
                  <span className="text-[13.5px] font-bold text-mpesa-green uppercase">M-Pesa STK Push ({fmt(splitMpesa)})</span>
                  {splitMpesaPaid ? (
                    <span className="text-[13.5px] font-bold text-success flex items-center gap-unit">
                      <span className="material-symbols-outlined text-[13.5px]">check_circle</span> Paid
                    </span>
                  ) : (
                    <span className="text-[13.5px] font-bold text-error flex items-center gap-unit">
                      <span className="material-symbols-outlined text-[13.5px]">pending</span> Pending Push
                    </span>
                  )}
                </div>

                {!splitMpesaPaid ? (
                  <div className="space-y-[10px]">
                    {splitMpesaStatus === 'waiting' && (
                      <div className="flex flex-col items-center gap-[10px] py-[8px] animate-fade-in">
                        <div className="relative w-12 h-12 flex items-center justify-center flex-shrink-0">
                          <div className="absolute inset-0 rounded-full bg-mpesa-green/10 animate-ping" />
                          <div className="w-10 h-10 rounded-full bg-mpesa-green flex items-center justify-center z-10">
                            <span className="material-symbols-outlined text-white icon-fill" style={{fontSize:'18px'}}>smartphone</span>
                          </div>
                        </div>
                        <div className="text-center">
                          <p className="text-[14px] font-bold text-on-surface">Waiting for PIN...</p>
                          <p className="text-[13px] text-on-surface-variant/60 mt-[2px]">Check {splitMpesaPhone}</p>
                        </div>
                        <div className={`text-[13.5px] font-bold tabular-nums px-[10px] py-[4px] rounded-full ${splitMpesaCountdown > 20 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                          {splitMpesaCountdown}s
                        </div>
                        <button onClick={handleSplitMpesaCancel}
                          className="text-[13px] text-on-surface-variant/60 hover:text-error underline">
                          Cancel
                        </button>
                        <p className="text-[13px] text-on-surface-variant text-center leading-relaxed">
                          Stopping checks on this screen does not cancel an STK push already sent by Safaricom. Confirm on the customer’s phone before sending another.
                        </p>
                      </div>
                    )}

                    {(splitMpesaStatus === 'cancelled' || splitMpesaStatus === 'failed' || splitMpesaStatus === 'timeout') && (
                      <div className="flex items-center justify-between p-[10px] bg-red-50 border border-red-100 rounded-xl animate-fade-in">
                        <div className="flex items-center gap-[8px]">
                          <span className="material-symbols-outlined icon-fill text-red-500" style={{fontSize:'18px'}}>
                            {splitMpesaStatus === 'cancelled' ? 'cancel' : 'error'}
                          </span>
                          <span className="text-[13.5px] font-semibold text-red-700">
                            {splitMpesaStatus === 'cancelled' ? 'Cancelled by customer' : splitMpesaStatus === 'timeout' ? 'Timed out' : 'Payment failed'}
                          </span>
                        </div>
                        <button onClick={resetSplitMpesaState}
                          className="text-[13px] font-bold text-primary hover:underline">Retry</button>
                      </div>
                    )}

                    {!splitMpesaStatus && (
                      <div className="flex gap-sm items-center">
                        <input
                          type="tel"
                          placeholder="0712345678"
                          value={splitMpesaPhone}
                          onChange={e => setSplitMpesaPhone(e.target.value)}
                          onKeyDown={e => {
                            if (e.key !== 'Enter') return;
                            e.preventDefault();
                            if (splitMpesaLoading || splitMpesaStatus === 'waiting' || splitMpesaStatus === 'processing') return;
                            handleSplitMpesa();
                          }}
                          className="input flex-1 h-10 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={handleSplitMpesa}
                          disabled={splitMpesaLoading || !splitMpesaPhone || splitMpesaStatus === 'waiting'}
                          className="px-lg h-10 bg-mpesa-green hover:brightness-110 text-white rounded-xl font-bold flex items-center justify-center disabled:opacity-50 text-[13.5px] flex-shrink-0"
                        >
                          {splitMpesaLoading
                            ? <span className="material-symbols-outlined animate-spin text-[13.5px]">progress_activity</span>
                            : 'Send Push'}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-[8px] p-[10px] bg-emerald-50 border border-emerald-200/60 rounded-xl animate-fade-in">
                    <span className="material-symbols-outlined icon-fill text-emerald-600" style={{fontSize:'18px'}}>check_circle</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13.5px] font-bold text-emerald-700">Payment Confirmed</p>
                      {splitMpesaRef && <p className="text-[13px] font-mono tabular-nums text-emerald-600/70 truncate">Ref: {splitMpesaRef}</p>}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between items-center pt-md border-t border-outline-variant/30 text-[13.5px] font-semibold">
              <span className="text-on-surface-variant">
                Paid: <span className="font-mono tabular-nums font-bold text-on-surface">{fmt(Number(splitCash) + Number(splitCard) + Number(splitMpesa))}</span>
              </span>
              {Math.abs(finalGrandTotal - (Number(splitCash) + Number(splitCard) + Number(splitMpesa))) > 0.05 ? (
                <span className="text-error font-bold flex items-center gap-unit">
                  <span className="material-symbols-outlined text-[13.5px]">warning</span>
                  Remaining: <span className="font-mono tabular-nums">{fmt(finalGrandTotal - (Number(splitCash) + Number(splitCard) + Number(splitMpesa)))}</span>
                </span>
              ) : (
                <span className="text-success font-bold flex items-center gap-unit">
                  <span className="material-symbols-outlined text-[13.5px]">check_circle</span> Balanced & Ready
                </span>
              )}
            </div>
          </div>
        )}

        {activePaymentMethod === 'credit' && (
          <div className="space-y-md animate-fade-in" data-testid="credit-sale-panel">
            <div className="flex items-center gap-sm text-primary mb-sm">
              <span className="material-symbols-outlined">account_balance_wallet</span>
              <h4 className="font-bold text-[13.5px] uppercase tracking-wide">Charge to Wholesale Account</h4>
            </div>

            <div className="bg-surface-container p-md rounded-xl text-center">
              <p className="text-[13.5px] text-on-surface-variant uppercase tracking-wider">Amount to Charge Account</p>
              <p className="text-headline-md font-bold text-primary font-mono tabular-nums">{fmt(finalGrandTotal)}</p>
            </div>

            {selectedCustomer ? (
              <div className="bg-surface-container-low p-md rounded-xl space-y-sm border border-outline-variant/30 text-[13.5px]">
                <div className="flex justify-between gap-3">
                  <span className="text-on-surface-variant">Account</span>
                  <span className="font-bold text-on-surface">{selectedCustomer.name}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-on-surface-variant">Credit limit</span>
                  <span className="font-mono tabular-nums font-semibold text-on-surface">{fmt(selectedCustomer.creditLimit)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-on-surface-variant">Outstanding balance</span>
                  <span className="font-mono tabular-nums font-semibold text-on-surface">{fmt(selectedCustomer.creditBalance)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-on-surface-variant">Available credit</span>
                  <span className="font-mono tabular-nums font-semibold text-on-surface">
                    {fmt(Math.max(0, creditAvailable(selectedCustomer)))}
                  </span>
                </div>
                {!creditIssue && (
                  <div className="flex justify-between gap-3 border-t border-outline-variant/30 pt-sm">
                    <span className="text-on-surface-variant">Balance after sale</span>
                    <span className="font-mono tabular-nums font-bold text-on-surface">{fmt(creditBalanceAfter)}</span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[13.5px] text-on-surface-variant bg-surface-container-low p-md rounded-lg border border-outline-variant/30">
                Select a wholesale customer in the customer section to charge this sale to their credit account.
              </p>
            )}

            {creditIssue ? (
              <div role="alert" className="bg-red-50 border border-red-200 p-md rounded-xl text-[13.5px] font-semibold text-red-700">
                {creditIssue}
              </div>
            ) : (
              <p className="text-[13.5px] text-emerald-700 bg-emerald-50 border border-emerald-200 p-md rounded-xl">
                This sale will be added to {selectedCustomer?.name}&apos;s credit balance.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
