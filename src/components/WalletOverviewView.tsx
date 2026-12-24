import { ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import type { WalletSummary } from '../shared/gatewayReference.ts';

interface WalletOverviewViewProps {
  wallet: WalletSummary | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (section: 'deposit' | 'payout' | 'transactions' | 'callbacks') => void;
}

const STATUS_LABELS: Record<string, string> = {
  success: 'Success',
  failed: 'Failed',
  pending: 'Pending',
  processing: 'Processing',
};

const STATUS_CLASSES: Record<string, string> = {
  success: 'text-emerald-700 font-medium',
  failed: 'text-rose-700 font-medium',
  pending: 'text-amber-700 font-medium',
  processing: 'text-amber-700 font-medium',
};

export function WalletOverviewView({
  wallet,
  loading,
  onRefresh,
  onNavigate,
}: WalletOverviewViewProps) {
  const recent = wallet?.transactions.slice(0, 6) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Wallet Overview
          </h1>
          <p className="text-sm text-slate-600">
            Browser-isolated wallet identified by secure HTTP-only cookie ·{' '}
            <span className="font-mono text-slate-800">{wallet?.walletShortId || 'Loading...'}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh balance
        </button>
      </div>

      {/* Primary Balance Anchor + Actions */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">Available Wallet Balance</div>
          <div className="text-4xl font-semibold tracking-tight font-mono tabular-nums text-slate-900">
            {wallet?.balance ?? '0.00'}
          </div>
          <p className="text-xs text-slate-500 pt-1">
            Auto-credited when verified Pay-in callbacks arrive at{' '}
            <span className="font-mono">/api/callbacks/payin</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('deposit')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowDownLeft className="w-4 h-4" aria-hidden="true" />
            Deposit
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payout')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            Payout
          </button>
        </div>
      </div>

      {/* Summary metrics row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Total Deposited</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {wallet?.totalDeposited ?? '0.00'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Payouts Completed</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {wallet?.totalPayoutsSucceeded ?? '0.00'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500">Pending / Processing Orders</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {wallet?.pendingCount ?? 0}
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className="text-xs font-medium text-teal-700 hover:underline cursor-pointer whitespace-nowrap"
          >
            View all
          </button>
        </div>

        {recent.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <div className="text-sm font-medium text-slate-700">No activity in this browser yet</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Each browser has its own wallet cookie. Create a deposit to automatically credit this wallet when the callback arrives, or submit a payout directly.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Order No.</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent.map((tx) => (
                  <tr key={tx.morderno} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {tx.kind === 'deposit' ? 'Deposit' : 'Payout'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {tx.morderno}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {tx.actualAmount ?? tx.requestedAmount}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={STATUS_CLASSES[tx.status] || 'text-slate-700'}>
                        {STATUS_LABELS[tx.status] || tx.status}
                      </span>
                      {tx.callbackVerified ? (
                        <span className="text-slate-400"> · Callback verified</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* How Browser Wallet & Callback Works */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-slate-600 leading-relaxed">
        <div className="space-y-1">
          <div className="text-sm font-semibold text-slate-900">1. Separate Browser Users</div>
          <p>
            Every browser gets a unique <span className="font-mono text-slate-800">HttpOnly</span> cookie wallet ID. Opening a different browser or incognito window creates a separate wallet with its own balance and history.
          </p>
        </div>
        <div className="space-y-1">
          <div className="text-sm font-semibold text-slate-900">2. Auto-Credit on Callback</div>
          <p>
            When <span className="font-mono text-slate-800">/api/callbacks/payin</span> receives a valid signed callback (<span className="font-mono">status: 1</span>), it credits the exact verified amount once and ignores duplicate retries.
          </p>
        </div>
        <div className="space-y-1">
          <div className="text-sm font-semibold text-slate-900">3. Direct Payout Processing</div>
          <p>
            Payouts go straight to the gateway without checking this website&apos;s local balance. Status updates automatically when <span className="font-mono text-slate-800">/api/callbacks/payout</span> arrives.
          </p>
        </div>
      </div>
    </div>
  );
}
