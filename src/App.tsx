/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Code2,
  ListChecks,
  Menu,
  ShieldCheck,
  Terminal,
  Wallet,
  X,
} from 'lucide-react';
import { WalletOverviewView } from './components/WalletOverviewView.tsx';
import { DepositView } from './components/DepositView.tsx';
import { PayoutView } from './components/PayoutView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { CallbackVerifierView } from './components/CallbackVerifierView.tsx';
import { IntegrationCodeView } from './components/IntegrationCodeView.tsx';
import { ApiConsoleView, type ConsoleEndpoint } from './components/ApiConsoleView.tsx';
import { ReferenceView } from './components/ReferenceView.tsx';
import type { GatewayConfigStatus, WalletSummary } from './shared/gatewayReference.ts';

type SectionId =
  | 'wallet'
  | 'deposit'
  | 'payout'
  | 'transactions'
  | 'callbacks'
  | 'code'
  | 'console'
  | 'reference';

const WALLET_NAV: { id: SectionId; label: string; icon: typeof Wallet }[] = [
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
  { id: 'payout', label: 'Payout', icon: ArrowUpRight },
  { id: 'transactions', label: 'Transactions', icon: ListChecks },
  { id: 'callbacks', label: 'Callbacks', icon: ShieldCheck },
];

const DEV_NAV: { id: SectionId; label: string; icon: typeof Code2 }[] = [
  { id: 'code', label: 'Integration Code', icon: Code2 },
  { id: 'console', label: 'API Console', icon: Terminal },
  { id: 'reference', label: 'API Reference', icon: BookOpen },
];

const SECTION_TITLES: Record<SectionId, string> = {
  wallet: 'Wallet',
  deposit: 'Deposit',
  payout: 'Payout',
  transactions: 'Transactions',
  callbacks: 'Callbacks',
  code: 'Integration Code',
  console: 'API Console',
  reference: 'API Reference',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<SectionId>('wallet');
  const [consoleEndpoint, setConsoleEndpoint] = useState<ConsoleEndpoint>('payin-create');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [configStatus, setConfigStatus] = useState<GatewayConfigStatus | null>(null);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);

  const fetchConfigStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/payment/config-status');
      if (res.ok) {
        const data = (await res.json()) as GatewayConfigStatus;
        setConfigStatus(data);
      }
    } catch {
      // Leave null if offline
    }
  }, []);

  const fetchWallet = useCallback(async () => {
    setWalletLoading(true);
    try {
      const res = await fetch('/api/wallet', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as WalletSummary;
        setWallet(data);
      }
    } catch {
      // Ignore transient network errors during poll
    } finally {
      setWalletLoading(false);
    }
  }, []);

  const refreshTransaction = useCallback(async (morderno: string) => {
    try {
      const res = await fetch(`/api/wallet/transactions/${encodeURIComponent(morderno)}/refresh`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'wallet-app' },
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = (await res.json()) as { wallet?: WalletSummary };
        if (data.wallet) {
          setWallet(data.wallet);
        }
      }
    } catch {
      // Leave current state intact
    }
  }, []);

  useEffect(() => {
    void fetchConfigStatus();
    void fetchWallet();
  }, [fetchConfigStatus, fetchWallet]);

  // Auto-poll wallet every 4s while any deposit or payout is pending/processing
  // so balance updates immediately after gateway callback hits the server.
  useEffect(() => {
    if (!wallet || wallet.pendingCount === 0) return;
    const timer = window.setInterval(() => {
      void fetchWallet();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [wallet?.pendingCount, fetchWallet]);

  const navigate = (section: SectionId) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile overlay */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 bg-slate-900/30 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => navigate('wallet')}
            className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            PayWallet
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary">
          <div className="px-3 pb-1.5 text-xs font-medium text-slate-400">Wallet</div>
          {WALLET_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  active
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}

          <div className="pt-5 pb-1.5 px-3 text-xs font-medium text-slate-400">Developer Kit</div>
          {DEV_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  active
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-mono text-slate-800 font-medium tabular-nums">
            Balance: {wallet?.balance ?? '0.00'}
          </div>
          <div className="font-mono truncate">{wallet?.walletShortId ?? 'Browser Wallet'}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap shrink-0">PayWallet</span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('deposit')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1"
          >
            Deposit Funds
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-6xl w-full mx-auto">
          {activeSection === 'wallet' && (
            <WalletOverviewView
              wallet={wallet}
              loading={walletLoading}
              onRefresh={() => void fetchWallet()}
              onNavigate={navigate}
            />
          )}
          {activeSection === 'deposit' && (
            <DepositView
              wallet={wallet}
              configStatus={configStatus}
              onWalletUpdate={setWallet}
              onRefreshTransaction={refreshTransaction}
            />
          )}
          {activeSection === 'payout' && (
            <PayoutView
              wallet={wallet}
              configStatus={configStatus}
              onWalletUpdate={setWallet}
              onRefreshTransaction={refreshTransaction}
            />
          )}
          {activeSection === 'transactions' && (
            <TransactionsView
              wallet={wallet}
              onRefreshTransaction={refreshTransaction}
              onNavigate={navigate}
            />
          )}
          {activeSection === 'callbacks' && <CallbackVerifierView configStatus={configStatus} />}
          {activeSection === 'code' && <IntegrationCodeView configStatus={configStatus} />}
          {activeSection === 'console' && (
            <ApiConsoleView
              activeEndpoint={consoleEndpoint}
              onSelectEndpoint={setConsoleEndpoint}
              configStatus={configStatus}
              onRefreshConfig={() => void fetchConfigStatus()}
            />
          )}
          {activeSection === 'reference' && <ReferenceView />}
        </main>
      </div>
    </div>
  );
}
