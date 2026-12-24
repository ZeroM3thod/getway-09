import { useState, type FormEvent } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { QrCodeBox } from './QrCodeBox.tsx';
import {
  BANK_CODES,
  PAY_CODES,
  type GatewayConfigStatus,
  type WalletSummary,
  type WalletTransaction,
} from '../shared/gatewayReference.ts';

interface DepositViewProps {
  wallet: WalletSummary | null;
  configStatus: GatewayConfigStatus | null;
  onWalletUpdate: (wallet: WalletSummary) => void;
  onRefreshTransaction: (morderno: string) => Promise<void>;
}

const QUICK_AMOUNTS = ['100', '500', '1000', '2000', '5000'];

function isSafeHttpUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function DepositView({
  wallet,
  configStatus,
  onWalletUpdate,
  onRefreshTransaction,
}: DepositViewProps) {
  const [amount, setAmount] = useState('500.00');
  const [paycode, setPaycode] = useState('bdt_bkash');
  const [showOptional, setShowOptional] = useState(false);
  const [bankcode, setBankcode] = useState('');
  const [realname, setRealname] = useState('');
  const [phoneno, setPhoneno] = useState('');
  const [accountno, setAccountno] = useState('');
  const [userinfo, setUserinfo] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeOrderNo, setActiveOrderNo] = useState<string | null>(null);
  const [refreshingOrder, setRefreshingOrder] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeTx: WalletTransaction | undefined = activeOrderNo
    ? wallet?.transactions.find((t) => t.morderno === activeOrderNo)
    : wallet?.transactions.find((t) => t.kind === 'deposit' && t.status === 'pending');

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch('/api/wallet/deposit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'wallet-app',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          amount,
          paycode,
          bankcode: bankcode || undefined,
          realname: realname || undefined,
          phoneno: phoneno || undefined,
          accountno: accountno || undefined,
          userinfo: userinfo || undefined,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        transaction?: WalletTransaction;
        wallet?: WalletSummary;
      };
      if (data.wallet) {
        onWalletUpdate(data.wallet);
      }
      if (data.transaction) {
        setActiveOrderNo(data.transaction.morderno);
      }
      if (!response.ok || !data.ok) {
        setError(data.error || 'Unable to create deposit request.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error creating deposit.');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Deposit Funds
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Create a deposit order through the payment gateway. Once the verified callback arrives, your browser wallet balance updates automatically.
          </p>
        </div>
        <div className="text-left sm:text-right">
          <div className="text-xs text-slate-500">Current wallet balance</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {wallet?.balance ?? '0.00'}
          </div>
        </div>
      </div>

      {configStatus && !configStatus.configured ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900">
          Gateway credentials are incomplete on the server ({configStatus.missingFields.join(', ')}). Set them in your server environment variables before creating live deposits.
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-5"
        >
          <div className="space-y-2">
            <label htmlFor="deposit-amount" className="block text-xs font-medium text-slate-700">
              Deposit amount
            </label>
            <input
              id="deposit-amount"
              required
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="500.00"
              className={`${inputClass} font-mono text-lg tabular-nums`}
            />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {QUICK_AMOUNTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(`${preset}.00`)}
                  className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                    Number(amount) === Number(preset)
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-700">Payment channel</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PAY_CODES.map((channel) => {
                const selected = paycode === channel.code;
                return (
                  <button
                    key={channel.code}
                    type="button"
                    onClick={() => setPaycode(channel.code)}
                    className={`px-3 py-2.5 text-left rounded-md border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-teal-50 border-teal-600 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold capitalize">{channel.name}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                      {channel.code}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowOptional((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {showOptional ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Optional payer details
            </button>
            {showOptional ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <div>
                  <label htmlFor="deposit-bankcode" className="block text-xs text-slate-600 mb-1">
                    Bank code
                  </label>
                  <select
                    id="deposit-bankcode"
                    value={bankcode}
                    onChange={(e) => setBankcode(e.target.value)}
                    className={`${inputClass} font-mono text-xs`}
                  >
                    <option value="">Default</option>
                    {BANK_CODES.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="deposit-realname" className="block text-xs text-slate-600 mb-1">
                    Payer name
                  </label>
                  <input
                    id="deposit-realname"
                    value={realname}
                    onChange={(e) => setRealname(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="deposit-phoneno" className="block text-xs text-slate-600 mb-1">
                    Mobile number
                  </label>
                  <input
                    id="deposit-phoneno"
                    value={phoneno}
                    onChange={(e) => setPhoneno(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="deposit-accountno" className="block text-xs text-slate-600 mb-1">
                    Payer account no.
                  </label>
                  <input
                    id="deposit-accountno"
                    value={accountno}
                    onChange={(e) => setAccountno(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="deposit-userinfo" className="block text-xs text-slate-600 mb-1">
                    Reference note (userinfo)
                  </label>
                  <input
                    id="deposit-userinfo"
                    value={userinfo}
                    onChange={(e) => setUserinfo(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {error ? (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Creating deposit order...
              </>
            ) : (
              'Proceed to deposit'
            )}
          </button>
        </form>

        {/* Active Deposit Status / Checkout Instructions */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">Active Deposit Order</h2>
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
              <div className="text-sm font-medium text-slate-700">No active deposit order</div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Enter an amount and choose a payment channel to generate a payment link, QR code, or receiving account.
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
                    ? 'Deposit credited to wallet'
                    : activeTx.status === 'failed'
                      ? 'Deposit failed'
                      : 'Waiting for payment confirmation'}
                </div>
                <div className="text-xs mt-1 opacity-90">
                  {activeTx.status === 'success'
                    ? `Verified amount ${activeTx.actualAmount ?? activeTx.requestedAmount} added${
                        activeTx.callbackVerified ? ' via gateway callback' : ' via status check'
                      }.`
                    : activeTx.status === 'failed'
                      ? activeTx.message || 'The gateway reported this order as failed.'
                      : 'Complete your payment using the link or details below. This page checks automatically every few seconds until the callback arrives.'}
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
                  <div className="text-slate-500">Requested Amount</div>
                  <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                    {activeTx.requestedAmount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Channel</div>
                  <div className="font-mono text-slate-900 mt-0.5">{activeTx.paycode || '—'}</div>
                </div>
                {activeTx.actualAmount ? (
                  <div>
                    <div className="text-slate-500">Actual Paid</div>
                    <div className="font-mono tabular-nums text-emerald-700 font-semibold mt-0.5">
                      {activeTx.actualAmount}
                    </div>
                  </div>
                ) : null}
                {activeTx.fee ? (
                  <div>
                    <div className="text-slate-500">Fee</div>
                    <div className="font-mono tabular-nums text-slate-900 mt-0.5">{activeTx.fee}</div>
                  </div>
                ) : null}
              </div>

              {isSafeHttpUrl(activeTx.payurl) ? (
                <a
                  href={activeTx.payurl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
                >
                  Open payment page
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              ) : null}

              {activeTx.bankname || activeTx.receivingAccount || activeTx.receivingName ? (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2 text-xs">
                  <div className="font-medium text-slate-700">Receiving Account Details</div>
                  {activeTx.bankname ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Bank</span>
                      <span className="font-medium text-slate-900">{activeTx.bankname}</span>
                    </div>
                  ) : null}
                  {activeTx.receivingName ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Receiver</span>
                      <span className="font-medium text-slate-900">{activeTx.receivingName}</span>
                    </div>
                  ) : null}
                  {activeTx.receivingAccount ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Account No.</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy('acct', activeTx.receivingAccount!)}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-teal-700 cursor-pointer"
                      >
                        {activeTx.receivingAccount}
                        {copiedKey === 'acct' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {activeTx.qrcode ? <QrCodeBox value={activeTx.qrcode} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
