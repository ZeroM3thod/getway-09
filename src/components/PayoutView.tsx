import { useState, type FormEvent } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  BANK_CODES,
  PAYOUT_CODES,
  type GatewayConfigStatus,
  type WalletSummary,
  type WalletTransaction,
} from '../shared/gatewayReference.ts';

interface PayoutViewProps {
  wallet: WalletSummary | null;
  configStatus: GatewayConfigStatus | null;
  onWalletUpdate: (wallet: WalletSummary) => void;
  onRefreshTransaction: (morderno: string) => Promise<void>;
}

export function PayoutView({
  wallet,
  configStatus,
  onWalletUpdate,
  onRefreshTransaction,
}: PayoutViewProps) {
  const [amount, setAmount] = useState('100.00');
  const [wdcode, setWdcode] = useState('BANK');
  const [bankcode, setBankcode] = useState('BDT_NAGAD');
  const [accountname, setAccountname] = useState('');
  const [accountno, setAccountno] = useState('');
  const [branchcode, setBranchcode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advisory, setAdvisory] = useState<string | null>(null);
  const [activeOrderNo, setActiveOrderNo] = useState<string | null>(null);
  const [refreshingOrder, setRefreshingOrder] = useState(false);

  const activeTx: WalletTransaction | undefined = activeOrderNo
    ? wallet?.transactions.find((t) => t.morderno === activeOrderNo)
    : wallet?.transactions.find((t) => t.kind === 'payout');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setAdvisory(null);
    setSubmitting(true);
    try {
      const response = await fetch('/api/wallet/payout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'wallet-app',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          amount,
          wdcode,
          bankcode,
          accountname,
          accountno,
          branchcode: branchcode || undefined,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        advisory?: string;
        transaction?: WalletTransaction;
        wallet?: WalletSummary;
      };
      if (data.wallet) {
        onWalletUpdate(data.wallet);
      }
      if (data.transaction) {
        setActiveOrderNo(data.transaction.morderno);
      }
      if (data.advisory) {
        setAdvisory(data.advisory);
      }
      if (!response.ok || !data.ok) {
        setError(data.error || 'Payout request failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error submitting payout.');
      setAdvisory(
        'On network errors or code 500, do not reject immediately. Check the payout status first to confirm whether it was created.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefresh = async (morderno: string) => {
    setRefreshingOrder(true);
    try {
      await onRefreshTransaction(morderno);
    } finally {
      setRefreshingOrder(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:border-teal-600';
  const labelClass = 'block text-xs font-medium text-slate-700 mb-1.5';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Request Payout
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          Submit a payout directly to the payment gateway. Payout requests do not check or deduct from this website&apos;s local wallet balance; the gateway validates your merchant balance directly.
        </p>
      </div>

      {configStatus && !configStatus.configured ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900">
          Gateway credentials are incomplete on the server ({configStatus.missingFields.join(', ')}). Set them in your server environment variables before sending live payouts.
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="payout-amt" className={labelClass}>
                Payout amount (up to 2 decimals)
              </label>
              <input
                id="payout-amt"
                required
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="100.00"
                className={`${inputClass} font-mono text-lg tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="payout-bank" className={labelClass}>
                Bank / Wallet
              </label>
              <select
                id="payout-bank"
                value={bankcode}
                onChange={(e) => setBankcode(e.target.value)}
                className={`${inputClass} font-mono`}
              >
                {BANK_CODES.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="payout-wd" className={labelClass}>
                Payout type (wdcode)
              </label>
              <select
                id="payout-wd"
                value={wdcode}
                onChange={(e) => setWdcode(e.target.value)}
                className={`${inputClass} font-mono`}
              >
                {PAYOUT_CODES.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} ({w.name})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="payout-name" className={labelClass}>
                Recipient account name
              </label>
              <input
                id="payout-name"
                required
                value={accountname}
                onChange={(e) => setAccountname(e.target.value)}
                placeholder="Full name"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="payout-number" className={labelClass}>
                Recipient account number
              </label>
              <input
                id="payout-number"
                required
                value={accountno}
                onChange={(e) => setAccountno(e.target.value)}
                placeholder="01XXXXXXXXX"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="payout-branch" className={labelClass}>
                Branch code (optional)
              </label>
              <input
                id="payout-branch"
                value={branchcode}
                onChange={(e) => setBranchcode(e.target.value)}
                placeholder="Leave blank if not required"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
            Local wallet balance check is disabled for payouts. Status updates arrive automatically via <span className="font-mono">/api/callbacks/payout</span>.
          </div>

          {error ? (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          ) : null}

          {advisory ? (
            <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-900">
              {advisory}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Submitting payout...
              </>
            ) : (
              'Submit payout request'
            )}
          </button>
        </form>

        {/* Latest Payout Tracker */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">Latest Payout Status</h2>
            {activeTx ? (
              <button
                type="button"
                onClick={() => void handleRefresh(activeTx.morderno)}
                disabled={refreshingOrder}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingOrder ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Check status
              </button>
            ) : null}
          </div>

          {!activeTx ? (
            <div className="p-8 text-center space-y-1.5">
              <div className="text-sm font-medium text-slate-700">No payouts submitted yet</div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Submitted payouts are tracked here and updated automatically when the gateway callback arrives.
              </p>
            </div>
          ) : (
            <div className="p-5 space-y-4">
              <div
                className={`rounded-md border px-3.5 py-3 text-sm ${
                  activeTx.status === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : activeTx.status === 'failed'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              >
                <div className="font-semibold">
                  {activeTx.status === 'success'
                    ? 'Payout completed'
                    : activeTx.status === 'failed'
                      ? 'Payout failed'
                      : 'Payout processing'}
                </div>
                <div className="text-xs mt-1 opacity-90">
                  {activeTx.message ||
                    (activeTx.callbackVerified
                      ? 'Confirmed by signed gateway payout callback.'
                      : activeTx.needsReconcile
                        ? 'Ambiguous gateway response — click Check status before retrying.'
                        : 'Waiting for gateway payout callback.')}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Merchant Order</div>
                  <div className="font-mono text-slate-900 mt-0.5 break-all">{activeTx.morderno}</div>
                </div>
                <div>
                  <div className="text-slate-500">Platform Order</div>
                  <div className="font-mono text-slate-900 mt-0.5 break-all">
                    {activeTx.orderno || 'Pending'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Amount</div>
                  <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                    {activeTx.actualAmount ?? activeTx.requestedAmount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Fee</div>
                  <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {activeTx.fee ?? '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Bank</div>
                  <div className="font-mono text-slate-900 mt-0.5">{activeTx.bankcode || '—'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Account</div>
                  <div className="font-mono text-slate-900 mt-0.5 break-all">
                    {activeTx.accountno || '—'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Recipient Name</div>
                  <div className="text-slate-900 mt-0.5">{activeTx.accountname || '—'}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
