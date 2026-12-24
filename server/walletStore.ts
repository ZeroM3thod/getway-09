import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ReceivedCallbackEntry,
  SignType,
  TransactionStatus,
  WalletSummary,
  WalletTransaction,
} from '../src/shared/gatewayReference.ts';

interface WalletRecord {
  id: string;
  balanceCents: number;
  createdAt: string;
  updatedAt: string;
}

interface StoreState {
  version: number;
  wallets: Record<string, WalletRecord>;
  transactions: Record<string, WalletTransaction>;
  callbacks: ReceivedCallbackEntry[];
}

const MAX_CALLBACK_LOGS = 200;

export function amountToCents(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  return cents;
}

export function centsToAmount(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

export class WalletStore {
  private readonly filePath: string;
  private state: StoreState;

  constructor(dataDir: string) {
    this.filePath = path.resolve(dataDir, 'wallet-store.json');
    this.state = this.load();
  }

  private load(): StoreState {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreState>;
        if (parsed && typeof parsed === 'object') {
          return {
            version: 1,
            wallets: parsed.wallets && typeof parsed.wallets === 'object' ? parsed.wallets : {},
            transactions:
              parsed.transactions && typeof parsed.transactions === 'object'
                ? parsed.transactions
                : {},
            callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : [],
          };
        }
      }
    } catch (err) {
      console.error('Failed to read wallet store, starting fresh:', err);
    }

    return {
      version: 1,
      wallets: {},
      transactions: {},
      callbacks: [],
    };
  }

  private save(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  public isValidWalletId(id: string | undefined): id is string {
    return typeof id === 'string' && /^[a-f0-9]{48}$/.test(id);
  }

  public createWalletId(): string {
    return crypto.randomBytes(24).toString('hex');
  }

  public ensureWallet(walletId?: string): { wallet: WalletRecord; isNew: boolean } {
    if (this.isValidWalletId(walletId) && this.state.wallets[walletId]) {
      return { wallet: this.state.wallets[walletId], isNew: false };
    }

    const newId = this.isValidWalletId(walletId) ? walletId : this.createWalletId();
    const now = new Date().toISOString();
    const wallet: WalletRecord = {
      id: newId,
      balanceCents: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.state.wallets[newId] = wallet;
    this.save();
    return { wallet, isNew: true };
  }

  public getTransaction(morderno: string): WalletTransaction | undefined {
    return this.state.transactions[morderno];
  }

  public findTransactionByOrderOrMerchant(
    morderno?: unknown,
    orderno?: unknown
  ): WalletTransaction | undefined {
    const merchantKey = typeof morderno === 'string' ? morderno.trim() : '';
    if (merchantKey && this.state.transactions[merchantKey]) {
      return this.state.transactions[merchantKey];
    }
    const platformKey = typeof orderno === 'string' ? orderno.trim() : '';
    if (platformKey) {
      return Object.values(this.state.transactions).find((tx) => tx.orderno === platformKey);
    }
    return undefined;
  }

  public createTransaction(tx: WalletTransaction): WalletTransaction {
    this.state.transactions[tx.morderno] = tx;
    this.save();
    return tx;
  }

  public updateTransaction(
    morderno: string,
    patch: Partial<WalletTransaction>
  ): WalletTransaction | undefined {
    const existing = this.state.transactions[morderno];
    if (!existing) return undefined;
    const updated: WalletTransaction = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.state.transactions[morderno] = updated;
    this.save();
    return updated;
  }

  /**
   * Idempotently applies a verified Pay-in result (from callback or query).
   * Credits the wallet exactly once using integer cents math.
   */
  public applyVerifiedPayinResult(input: {
    morderno?: unknown;
    orderno?: unknown;
    status: unknown;
    amount?: unknown;
    fee?: unknown;
    fromCallback: boolean;
  }): {
    found: boolean;
    tx?: WalletTransaction;
    credited: boolean;
    duplicate: boolean;
    newBalanceCents?: number;
  } {
    const tx = this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== 'deposit') {
      return { found: false, credited: false, duplicate: false };
    }

    const numericStatus = Number(input.status);
    const now = new Date().toISOString();
    let credited = false;
    let duplicate = false;

    const actualCents = amountToCents(input.amount);
    const effectiveCents = actualCents !== null && actualCents > 0 ? actualCents : amountToCents(tx.requestedAmount);

    if (typeof input.orderno === 'string' && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
    }
    if (input.fee !== undefined && input.fee !== null && String(input.fee) !== '') {
      tx.fee = String(input.fee);
    }
    if (actualCents !== null && actualCents > 0) {
      tx.actualAmount = centsToAmount(actualCents);
    }
    if (Number.isFinite(numericStatus)) {
      tx.gatewayStatus = numericStatus;
    }
    if (input.fromCallback) {
      tx.callbackVerified = true;
      tx.callbackReceivedAt = now;
    }

    if (numericStatus === 1) {
      tx.status = 'success';
      tx.needsReconcile = false;
      if (tx.credited) {
        duplicate = true;
      } else if (effectiveCents !== null && effectiveCents > 0) {
        const { wallet } = this.ensureWallet(tx.walletId);
        wallet.balanceCents += effectiveCents;
        wallet.updatedAt = now;
        tx.credited = true;
        tx.actualAmount = tx.actualAmount || centsToAmount(effectiveCents);
        credited = true;
      }
    } else if (numericStatus === 2) {
      // Only mark failed if it was never credited earlier
      if (!tx.credited) {
        tx.status = 'failed';
        tx.needsReconcile = false;
      }
    } else {
      if (!tx.credited) {
        tx.status = 'pending';
      }
    }

    tx.updatedAt = now;
    this.save();

    return {
      found: true,
      tx,
      credited,
      duplicate,
      newBalanceCents: this.state.wallets[tx.walletId]?.balanceCents,
    };
  }

  /**
   * Applies a verified Payout result (from callback or query).
   * Explicitly does NOT touch or check the local website wallet balance.
   */
  public applyVerifiedPayoutResult(input: {
    morderno?: unknown;
    orderno?: unknown;
    status: unknown;
    amount?: unknown;
    fee?: unknown;
    message?: unknown;
    fromCallback: boolean;
  }): {
    found: boolean;
    tx?: WalletTransaction;
  } {
    const tx = this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== 'payout') {
      return { found: false };
    }

    const numericStatus = Number(input.status);
    const now = new Date().toISOString();

    if (typeof input.orderno === 'string' && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
    }
    if (input.fee !== undefined && input.fee !== null && String(input.fee) !== '') {
      tx.fee = String(input.fee);
    }
    const actualCents = amountToCents(input.amount);
    if (actualCents !== null && actualCents > 0) {
      tx.actualAmount = centsToAmount(actualCents);
    }
    if (typeof input.message === 'string') {
      tx.message = input.message;
    } else if (input.message === null) {
      tx.message = undefined;
    }
    if (Number.isFinite(numericStatus)) {
      tx.gatewayStatus = numericStatus;
    }
    if (input.fromCallback) {
      tx.callbackVerified = true;
      tx.callbackReceivedAt = now;
    }

    let nextStatus: TransactionStatus = 'processing';
    if (numericStatus === 3) {
      nextStatus = 'success';
      tx.needsReconcile = false;
    } else if (numericStatus === 4) {
      nextStatus = 'failed';
      tx.needsReconcile = false;
    } else {
      nextStatus = 'processing';
    }
    tx.status = nextStatus;
    tx.updatedAt = now;
    this.save();

    return { found: true, tx };
  }

  public recordCallback(entry: {
    kind: 'payin' | 'payout';
    walletId?: string;
    morderno?: string;
    orderno?: string;
    verified: boolean;
    credited?: boolean;
    duplicate?: boolean;
    signType: SignType;
    reason?: string;
    payload: Record<string, unknown>;
  }): ReceivedCallbackEntry {
    const record: ReceivedCallbackEntry = {
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      ...entry,
    };
    this.state.callbacks.unshift(record);
    if (this.state.callbacks.length > MAX_CALLBACK_LOGS) {
      this.state.callbacks.length = MAX_CALLBACK_LOGS;
    }
    this.save();
    return record;
  }

  public getWalletSummary(walletId: string): WalletSummary {
    const { wallet } = this.ensureWallet(walletId);
    const transactions = Object.values(this.state.transactions)
      .filter((tx) => tx.walletId === wallet.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

    let totalDepositedCents = 0;
    let totalPayoutsSucceededCents = 0;
    let pendingCount = 0;

    for (const tx of transactions) {
      if (tx.kind === 'deposit' && tx.status === 'success' && tx.credited) {
        totalDepositedCents += amountToCents(tx.actualAmount ?? tx.requestedAmount) ?? 0;
      } else if (tx.kind === 'payout' && tx.status === 'success') {
        totalPayoutsSucceededCents += amountToCents(tx.actualAmount ?? tx.requestedAmount) ?? 0;
      }
      if (tx.status === 'pending' || tx.status === 'processing') {
        pendingCount += 1;
      }
    }

    const callbacks = this.state.callbacks
      .filter((cb) => cb.walletId === wallet.id)
      .slice(0, 50);

    return {
      walletId: wallet.id,
      walletShortId: `W-${wallet.id.slice(0, 8).toUpperCase()}`,
      balance: centsToAmount(wallet.balanceCents),
      balanceCents: wallet.balanceCents,
      totalDeposited: centsToAmount(totalDepositedCents),
      totalPayoutsSucceeded: centsToAmount(totalPayoutsSucceededCents),
      pendingCount,
      createdAt: wallet.createdAt,
      updatedAt: wallet.updatedAt,
      transactions,
      callbacks,
    };
  }

  public clearWalletCallbacks(walletId: string): void {
    this.state.callbacks = this.state.callbacks.filter((cb) => cb.walletId !== walletId);
    this.save();
  }
}
