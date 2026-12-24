import { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { TransactionKind, WalletSummary } from '../shared/gatewayReference.ts';

interface TransactionsViewProps {
  wallet: WalletSummary | null;
  onRefreshTransaction: (morderno: string) => Promise<void>;
  onNavigate: (section: 'deposit' | 'payout') => void;
}

const STATUS_STYLES: Record<string, string> = {
  success: 'text-emerald-700 font-medium',
  failed: 'text-rose-700 font-medium',
  pending: 'text-amber-700 font-medium',
  processing: 'text-amber-700 font-medium',
};

const STATUS_LABELS: Record<string, string> = {
  success: 'Success',
  failed: 'Failed',
  pending: 'Pending',
  processing: 'Processing',
};

export function TransactionsView({
  wallet,
  onRefreshTransaction,
  onNavigate,
}: TransactionsViewProps) {
  const [filterKind, setFilterKind] = useState<'all' | TransactionKind>('all');
  const [search, setSearch] = useState('');
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const items = wallet?.transactions ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((tx) => {
      if (filterKind !== 'all' && tx.kind !== filterKind) return false;
      if (!q) return true;
      return (
        tx.morderno.toLowerCase().includes(q) ||
        (tx.orderno?.toLowerCase().includes(q) ?? false) ||
        (tx.accountno?.toLowerCase().includes(q) ?? false) ||
        (tx.paycode?.toLowerCase().includes(q) ?? false) ||
        (tx.bankcode?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [wallet, filterKind, search]);

  const handleRefresh = async (morderno: string) => {
    setRefreshingId(morderno);
    try {
      await onRefreshTransaction(morderno);
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Transactions
        </h1>
        <p className="text-sm text-slate-600">
          All deposit and payout orders tied to this browser wallet ({wallet?.walletShortId || '—'}).
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'deposit', label: 'Deposits' },
              { id: 'payout', label: 'Payouts' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filterKind === tab.id
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order or account"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-sm font-medium text-slate-800">No transactions yet</div>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Deposits and payouts created in this browser will appear here with real-time callback updates.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('deposit')}
                className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
              >
                Make a deposit
              </button>
              <button
                type="button"
                onClick={() => onNavigate('payout')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Request payout
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Order No.</th>
                  <th className="py-2.5 px-4 font-medium">Channel</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Fee</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => (
                  <tr key={tx.morderno} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {tx.kind === 'deposit' ? 'Deposit' : 'Payout'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                      <div>{tx.morderno}</div>
                      {tx.orderno ? (
                        <div className="text-[11px] text-slate-400">{tx.orderno}</div>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {tx.kind === 'deposit' ? tx.paycode || '—' : tx.bankcode || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {tx.actualAmount ?? tx.requestedAmount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {tx.fee ?? '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={STATUS_STYLES[tx.status] || 'text-slate-700'}>
                        {STATUS_LABELS[tx.status] || tx.status}
                      </span>
                      {tx.callbackVerified ? (
                        <span className="text-slate-400"> · Callback</span>
                      ) : null}
                      {tx.kind === 'deposit' && tx.credited ? (
                        <span className="text-slate-400"> · Credited</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleRefresh(tx.morderno)}
                        disabled={refreshingId === tx.morderno}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${refreshingId === tx.morderno ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        Check
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
