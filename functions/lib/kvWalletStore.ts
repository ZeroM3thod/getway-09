import type {
  ReceivedCallbackEntry,
  SignType,
  TransactionStatus,
  WalletSummary,
  WalletTransaction,
} from '../../src/shared/gatewayReference.ts';
import { randomHex } from './crypto.ts';
import type { KVNamespaceLike } from './types.ts';

interface WalletRecord {
  id: string;
  balanceCents: number;
  createdAt: string;
  updatedAt: string;
}

const MAX_WALLET_TX = 150;
const MAX_WALLET_CB = 50;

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
  const abs = Math.abs(safe);
  return `${safe < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export class KvWalletStore {
  private readonly kv: KVNamespaceLike;

  constructor(kv: KVNamespaceLike) {
    this.kv = kv;
  }

  public isValidWalletId(id: string | undefined): id is string {
    return typeof id === 'string' && /^[a-f0-9]{48}$/.test(id);
  }

  public createWalletId(): string {
    return randomHex(24);
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const value = await this.kv.get(key, { type: 'json' });
    return (value as T | null) ?? null;
  }

  private async putJson(key: string, value: unknown): Promise<void> {
    await this.kv.put(key, JSON.stringify(value));
  }

  public async ensureWallet(walletId?: string): Promise<{ wallet: WalletRecord; isNew: boolean }> {
    if (this.isValidWalletId(walletId)) {
      const existing = await this.getJson<WalletRecord>(`wallet:${walletId}`);
      if (existing) {
        return { wallet: existing, isNew: false };
      }
    }

    const newId = this.isValidWalletId(walletId) ? walletId : this.createWalletId();
    const now = new Date().toISOString();
    const wallet: WalletRecord = {
      id: newId,
      balanceCents: 0,
      createdAt: now,
      updatedAt: now,
    };
    await this.putJson(`wallet:${newId}`, wallet);
    return { wallet, isNew: true };
  }

  public async getTransaction(morderno: string): Promise<WalletTransaction | null> {
    return this.getJson<WalletTransaction>(`tx:${morderno}`);
  }

  public async findTransactionByOrderOrMerchant(
    morderno?: unknown,
    orderno?: unknown
  ): Promise<WalletTransaction | null> {
    const merchantKey = typeof morderno === 'string' ? morderno.trim() : '';
    if (merchantKey) {
      const tx = await this.getTransaction(merchantKey);
      if (tx) return tx;
    }
    const platformKey = typeof orderno === 'string' ? orderno.trim() : '';
    if (platformKey) {
      const mapped = (await this.kv.get(`order:${platformKey}`, { type: 'text' })) as string | null;
      if (mapped) {
        return this.getTransaction(mapped);
      }
    }
    return null;
  }

  public async createTransaction(tx: WalletTransaction): Promise<WalletTransaction> {
    await this.putJson(`tx:${tx.morderno}`, tx);
    if (tx.orderno) {
      await this.kv.put(`order:${tx.orderno}`, tx.morderno);
    }
    const ids = (await this.getJson<string[]>(`wtx:${tx.walletId}`)) ?? [];
    const next = [tx.morderno, ...ids.filter((id) => id !== tx.morderno)].slice(0, MAX_WALLET_TX);
    await this.putJson(`wtx:${tx.walletId}`, next);
    return tx;
  }

  public async updateTransaction(
    morderno: string,
    patch: Partial<WalletTransaction>
  ): Promise<WalletTransaction | null> {
    const existing = await this.getTransaction(morderno);
    if (!existing) return null;
    const updated: WalletTransaction = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await this.putJson(`tx:${morderno}`, updated);
    if (updated.orderno) {
      await this.kv.put(`order:${updated.orderno}`, updated.morderno);
    }
    return updated;
  }

  /**
   * Idempotently applies a verified Pay-in callback or query result using KV marker key.
   */
  public async applyVerifiedPayinResult(input: {
    morderno?: unknown;
    orderno?: unknown;
    status: unknown;
    amount?: unknown;
    fee?: unknown;
    fromCallback: boolean;
  }): Promise<{
    found: boolean;
    tx?: WalletTransaction;
    credited: boolean;
    duplicate: boolean;
    newBalanceCents?: number;
  }> {
    const tx = await this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== 'deposit') {
      return { found: false, credited: false, duplicate: false };
    }

    const numericStatus = Number(input.status);
    const now = new Date().toISOString();
    let credited = false;
    let duplicate = false;

    const actualCents = amountToCents(input.amount);
    const effectiveCents =
      actualCents !== null && actualCents > 0 ? actualCents : amountToCents(tx.requestedAmount);

    if (typeof input.orderno === 'string' && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
      await this.kv.put(`order:${tx.orderno}`, tx.morderno);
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

    let newBalanceCents: number | undefined;

    if (numericStatus === 1) {
      tx.status = 'success';
      tx.needsReconcile = false;

      const markerKey = `credited:${tx.morderno}`;
      const alreadyMarked = await this.getJson<{ creditedAt: string }>(markerKey);

      if (tx.credited || alreadyMarked) {
        tx.credited = true;
        duplicate = true;
      } else if (effectiveCents !== null && effectiveCents > 0) {
        await this.putJson(markerKey, {
          creditedAt: now,
          actualAmountCents: effectiveCents,
        });
        const { wallet } = await this.ensureWallet(tx.walletId);
        wallet.balanceCents += effectiveCents;
        wallet.updatedAt = now;
        await this.putJson(`wallet:${wallet.id}`, wallet);
        newBalanceCents = wallet.balanceCents;
        tx.credited = true;
        tx.actualAmount = tx.actualAmount || centsToAmount(effectiveCents);
        credited = true;
      }
    } else if (numericStatus === 2) {
      if (!tx.credited) {
        tx.status = 'failed';
        tx.needsReconcile = false;
      }
    } else if (!tx.credited) {
      tx.status = 'pending';
    }

    tx.updatedAt = now;
    await this.putJson(`tx:${tx.morderno}`, tx);

    return { found: true, tx, credited, duplicate, newBalanceCents };
  }

  /**
   * Updates Payout status without checking or deducting from the local website balance.
   */
  public async applyVerifiedPayoutResult(input: {
    morderno?: unknown;
    orderno?: unknown;
    status: unknown;
    amount?: unknown;
    fee?: unknown;
    message?: unknown;
    fromCallback: boolean;
  }): Promise<{ found: boolean; tx?: WalletTransaction }> {
    const tx = await this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== 'payout') {
      return { found: false };
    }

    const numericStatus = Number(input.status);
    const now = new Date().toISOString();

    if (typeof input.orderno === 'string' && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
      await this.kv.put(`order:${tx.orderno}`, tx.morderno);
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
    }
    tx.status = nextStatus;
    tx.updatedAt = now;
    await this.putJson(`tx:${tx.morderno}`, tx);

    return { found: true, tx };
  }

  public async recordCallback(entry: {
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
  }): Promise<void> {
    if (!entry.walletId) return;
    const record: ReceivedCallbackEntry = {
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      ...entry,
    };
    const key = `wcb:${entry.walletId}`;
    const existing = (await this.getJson<ReceivedCallbackEntry[]>(key)) ?? [];
    const next = [record, ...existing].slice(0, MAX_WALLET_CB);
    await this.putJson(key, next);
  }

  public async getWalletSummary(walletId: string): Promise<WalletSummary> {
    const { wallet } = await this.ensureWallet(walletId);
    const txIds = (await this.getJson<string[]>(`wtx:${wallet.id}`)) ?? [];
    const fetched = await Promise.all(txIds.map((id) => this.getTransaction(id)));
    const transactions = fetched
      .filter((tx): tx is WalletTransaction => tx !== null)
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

    const callbacks = (await this.getJson<ReceivedCallbackEntry[]>(`wcb:${wallet.id}`)) ?? [];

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

  public async clearWalletCallbacks(walletId: string): Promise<void> {
    await this.kv.delete(`wcb:${walletId}`);
  }
}
