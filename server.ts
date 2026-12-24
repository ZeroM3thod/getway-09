import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  createPayin,
  createPayout,
  formatAmount,
  getGatewayConfigStatus,
  isValidHttpUrl,
  normalizeSignType,
  queryBalance,
  queryPayin,
  queryPayout,
  readGatewayConfigFromEnv,
  verifyPayinCallback,
  verifyPayoutCallback,
} from './server/paymentGateway.ts';
import { DOWNLOADABLE_FILES } from './server/codeTemplates.ts';
import { WalletStore, amountToCents, centsToAmount } from './server/walletStore.ts';
import type { SignType } from './src/shared/gatewayReference.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WALLET_COOKIE_NAME = 'wallet_uid';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year per browser

const walletStore = new WalletStore(path.resolve(__dirname, 'data'));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwarded = req.headers['x-forwarded-proto'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

function setWalletCookie(req: Request, res: Response, walletId: string): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${WALLET_COOKIE_NAME}=${encodeURIComponent(walletId)}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function ensureBrowserWallet(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existingId = cookies[WALLET_COOKIE_NAME];
  const { wallet, isNew } = walletStore.ensureWallet(existingId);
  if (isNew || existingId !== wallet.id) {
    setWalletCookie(req, res, wallet.id);
  }
  return wallet.id;
}

/**
 * Lightweight CSRF guard for cookie-authenticated mutations.
 * Requires either our custom request header or a matching Origin/Host.
 */
function requireSameOriginOrHeader(req: Request, res: Response, next: NextFunction): void {
  const requestedWith = req.headers['x-requested-with'];
  if (typeof requestedWith === 'string' && requestedWith.length > 0) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (typeof origin === 'string' && typeof host === 'string') {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(',')[0].trim()) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }

  res.status(403).json({ error: 'Cross-origin wallet mutation blocked.' });
}

function resolveClientIp(req: Request, bodyIp?: unknown): string {
  if (typeof bodyIp === 'string' && bodyIp.trim().length > 0) {
    return bodyIp.trim().slice(0, 64);
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || '0.0.0.0';
}

function defaultCallbackUrl(req: Request, kind: 'payin' | 'payout'): string {
  const config = readGatewayConfigFromEnv();
  if (isValidHttpUrl(config.callbackBaseUrl)) {
    return `${config.callbackBaseUrl}/api/callbacks/${kind}`;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}/api/callbacks/${kind}`;
}

function parseOptionalSignType(value: unknown): SignType | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return normalizeSignType(value);
}

function safeOptionalHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return isValidHttpUrl(trimmed) ? trimmed : undefined;
}

function makeOrderNo(prefix: string): string {
  const ts = Date.now();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}${ts}${suffix}`;
}

// Config presence status (never returns secret values)
app.get('/api/payment/config-status', (_req: Request, res: Response) => {
  res.json(getGatewayConfigStatus());
});

// Download standalone Node.js integration files from strict allowlist
app.get('/api/payment/download/:fileKey', (req: Request, res: Response) => {
  const fileKey = String(req.params.fileKey || '');
  const entry = Object.prototype.hasOwnProperty.call(DOWNLOADABLE_FILES, fileKey)
    ? DOWNLOADABLE_FILES[fileKey]
    : undefined;
  if (!entry) {
    res.status(404).json({ error: 'Requested template file not found.' });
    return;
  }
  res.setHeader('Content-Type', entry.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${entry.filename}"`);
  res.send(entry.content);
});

// =============================================================================
// Browser-Cookie Wallet Routes (Each browser = unique user wallet)
// =============================================================================

app.get('/api/wallet', (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  res.setHeader('Cache-Control', 'no-store');
  res.json(walletStore.getWalletSummary(walletId));
});

// Create a Deposit (Pay-in) tied to the caller's browser cookie wallet
app.post('/api/wallet/deposit', requireSameOriginOrHeader, async (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  const body = (req.body ?? {}) as Record<string, unknown>;

  let formattedAmount: string;
  try {
    formattedAmount = formatAmount(String(body.amount ?? ''));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid deposit amount.' });
    return;
  }

  const paycode = typeof body.paycode === 'string' ? body.paycode.trim() : '';
  if (!paycode) {
    res.status(400).json({ error: 'Please select a payment channel (paycode).' });
    return;
  }

  const morderno =
    typeof body.morderno === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim())
      ? body.morderno.trim()
      : makeOrderNo('DEP');

  if (walletStore.getTransaction(morderno)) {
    res.status(409).json({ error: 'Order number already exists. Please try again.' });
    return;
  }

  const callbackurl = defaultCallbackUrl(req, 'payin');
  const redirecturl =
    safeOptionalHttpUrl(body.redirecturl) ?? `${defaultCallbackUrl(req, 'payin').replace(/\/api\/callbacks\/payin$/, '')}/`;

  const bankcode = typeof body.bankcode === 'string' ? body.bankcode.trim() : undefined;
  const realname = typeof body.realname === 'string' ? body.realname.trim() : undefined;
  const phoneno = typeof body.phoneno === 'string' ? body.phoneno.trim() : undefined;
  const accountno = typeof body.accountno === 'string' ? body.accountno.trim() : undefined;
  const userinfo = typeof body.userinfo === 'string' ? body.userinfo.trim() : undefined;

  const now = new Date().toISOString();
  walletStore.createTransaction({
    morderno,
    walletId,
    kind: 'deposit',
    status: 'pending',
    requestedAmount: formattedAmount,
    paycode,
    bankcode: bankcode || undefined,
    accountname: realname || undefined,
    accountno: accountno || undefined,
    credited: false,
    callbackVerified: false,
    createdAt: now,
    updatedAt: now,
  });

  try {
    const gatewayResult = await createPayin({
      morderno,
      amount: formattedAmount,
      paycode,
      bankcode: bankcode || undefined,
      realname: realname || undefined,
      phoneno: phoneno || undefined,
      accountno: accountno || undefined,
      redirecturl,
      userinfo: userinfo || undefined,
      callbackurl,
      clientip: resolveClientIp(req),
      signType: parseOptionalSignType(body.signType),
    });

    const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
    if (gatewayResult.ok && data) {
      const updated = walletStore.updateTransaction(morderno, {
        orderno: typeof data.orderno === 'string' ? data.orderno : undefined,
        payurl: safeOptionalHttpUrl(data.payurl),
        qrcode: typeof data.qrcode === 'string' ? data.qrcode : undefined,
        bankname: typeof data.bankname === 'string' ? data.bankname : undefined,
        receivingAccount: typeof data.account === 'string' ? data.account : undefined,
        receivingName: typeof data.actname === 'string' ? data.actname : undefined,
        status: 'pending',
      });

      res.status(200).json({
        ok: true,
        transaction: updated,
        wallet: walletStore.getWalletSummary(walletId),
        callbackurl,
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg,
      });
      return;
    }

    const updated = walletStore.updateTransaction(morderno, {
      status: 'failed',
      message: gatewayResult.error || gatewayResult.response?.msg || 'Deposit creation failed.',
    });

    res.status(200).json({
      ok: false,
      error: gatewayResult.error || gatewayResult.response?.msg || 'Deposit creation failed.',
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
      gatewayCode: gatewayResult.response?.code,
      gatewayMsg: gatewayResult.response?.msg,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create deposit.';
    const updated = walletStore.updateTransaction(morderno, {
      status: 'failed',
      message: msg,
    });
    res.status(400).json({
      ok: false,
      error: msg,
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
    });
  }
});

// Create a Payout directly via gateway — intentionally does NOT check local wallet balance!
app.post('/api/wallet/payout', requireSameOriginOrHeader, async (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  const body = (req.body ?? {}) as Record<string, unknown>;

  let formattedAmount: string;
  try {
    formattedAmount = formatAmount(String(body.amount ?? ''));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payout amount.' });
    return;
  }

  const wdcode = typeof body.wdcode === 'string' && body.wdcode.trim() ? body.wdcode.trim() : 'BANK';
  const bankcode = typeof body.bankcode === 'string' ? body.bankcode.trim() : '';
  const accountname = typeof body.accountname === 'string' ? body.accountname.trim() : '';
  const accountno = typeof body.accountno === 'string' ? body.accountno.trim() : '';
  const branchcode = typeof body.branchcode === 'string' ? body.branchcode.trim() : undefined;

  if (!bankcode) {
    res.status(400).json({ error: 'Please select a bank / wallet code (bankcode).' });
    return;
  }
  if (!accountname) {
    res.status(400).json({ error: 'Recipient account name is required.' });
    return;
  }
  if (!accountno) {
    res.status(400).json({ error: 'Recipient account number is required.' });
    return;
  }

  const morderno =
    typeof body.morderno === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim())
      ? body.morderno.trim()
      : makeOrderNo('WDR');

  if (walletStore.getTransaction(morderno)) {
    res.status(409).json({ error: 'Order number already exists. Please try again.' });
    return;
  }

  const callbackurl = defaultCallbackUrl(req, 'payout');
  const now = new Date().toISOString();

  // NOTE: Intentionally does NOT check or deduct local browser wallet balance.
  walletStore.createTransaction({
    morderno,
    walletId,
    kind: 'payout',
    status: 'processing',
    requestedAmount: formattedAmount,
    wdcode,
    bankcode,
    branchcode: branchcode || undefined,
    accountname,
    accountno,
    credited: false,
    callbackVerified: false,
    createdAt: now,
    updatedAt: now,
  });

  try {
    const gatewayResult = await createPayout({
      morderno,
      amount: formattedAmount,
      wdcode,
      bankcode,
      branchcode: branchcode || undefined,
      accountname,
      accountno,
      callbackurl,
      clientip: resolveClientIp(req),
      signType: parseOptionalSignType(body.signType),
    });

    const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
    if (gatewayResult.ok && data) {
      const gwStatus = Number(data.status);
      const txStatus = gwStatus === 3 ? 'success' : gwStatus === 4 ? 'failed' : 'processing';
      const amtCents = amountToCents(data.amount);

      const updated = walletStore.updateTransaction(morderno, {
        orderno: typeof data.orderno === 'string' ? data.orderno : undefined,
        actualAmount: amtCents !== null && amtCents > 0 ? centsToAmount(amtCents) : undefined,
        fee: data.fee !== undefined && data.fee !== null ? String(data.fee) : undefined,
        gatewayStatus: Number.isFinite(gwStatus) ? gwStatus : undefined,
        status: txStatus,
      });

      res.status(200).json({
        ok: true,
        transaction: updated,
        wallet: walletStore.getWalletSummary(walletId),
        callbackurl,
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg,
      });
      return;
    }

    // Per API doc: on network error or code 500, do NOT reject payout immediately!
    const isAmbiguous =
      Boolean(gatewayResult.advisory) ||
      gatewayResult.httpStatus === 0 ||
      gatewayResult.response?.code === 500;

    const updated = walletStore.updateTransaction(morderno, {
      status: isAmbiguous ? 'processing' : 'failed',
      needsReconcile: isAmbiguous,
      message: gatewayResult.error || gatewayResult.response?.msg || 'Payout request failed.',
    });

    res.status(200).json({
      ok: false,
      error: gatewayResult.error || gatewayResult.response?.msg || 'Payout request failed.',
      advisory: gatewayResult.advisory,
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
      gatewayCode: gatewayResult.response?.code,
      gatewayMsg: gatewayResult.response?.msg,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to submit payout.';
    const updated = walletStore.updateTransaction(morderno, {
      status: 'processing',
      needsReconcile: true,
      message: msg,
    });
    res.status(400).json({
      ok: false,
      error: msg,
      advisory:
        'On network errors or code 500, do not reject immediately. Query the payout first to confirm whether it was created.',
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
    });
  }
});

// Query gateway for a specific transaction belonging to this browser's wallet
app.post(
  '/api/wallet/transactions/:morderno/refresh',
  requireSameOriginOrHeader,
  async (req: Request, res: Response) => {
    const walletId = ensureBrowserWallet(req, res);
    const morderno = String(req.params.morderno || '').trim();
    const tx = walletStore.getTransaction(morderno);

    if (!tx || tx.walletId !== walletId) {
      res.status(404).json({ error: 'Transaction not found for this browser wallet.' });
      return;
    }

    try {
      const gatewayResult =
        tx.kind === 'deposit'
          ? await queryPayin({ orderno: tx.orderno, morderno: tx.morderno })
          : await queryPayout({ orderno: tx.orderno, morderno: tx.morderno });

      const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
      if (gatewayResult.ok && data) {
        if (tx.kind === 'deposit') {
          const applied = walletStore.applyVerifiedPayinResult({
            morderno: data.morderno ?? tx.morderno,
            orderno: data.orderno ?? tx.orderno,
            status: data.status,
            amount: data.amount,
            fee: data.fee,
            fromCallback: false,
          });
          res.json({
            ok: true,
            credited: applied.credited,
            transaction: applied.tx,
            wallet: walletStore.getWalletSummary(walletId),
            gatewayCode: gatewayResult.response?.code,
            gatewayMsg: gatewayResult.response?.msg,
          });
          return;
        }

        const applied = walletStore.applyVerifiedPayoutResult({
          morderno: data.morderno ?? tx.morderno,
          orderno: data.orderno ?? tx.orderno,
          status: data.status,
          amount: data.amount,
          fee: data.fee,
          message: data.message,
          fromCallback: false,
        });
        res.json({
          ok: true,
          transaction: applied.tx,
          wallet: walletStore.getWalletSummary(walletId),
          gatewayCode: gatewayResult.response?.code,
          gatewayMsg: gatewayResult.response?.msg,
        });
        return;
      }

      res.json({
        ok: false,
        error: gatewayResult.error || gatewayResult.response?.msg || 'Unable to query transaction.',
        transaction: tx,
        wallet: walletStore.getWalletSummary(walletId),
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to refresh transaction status.',
        wallet: walletStore.getWalletSummary(walletId),
      });
    }
  }
);

app.delete('/api/wallet/callbacks', requireSameOriginOrHeader, (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  walletStore.clearWalletCallbacks(walletId);
  res.json({ cleared: true });
});

// =============================================================================
// Authoritative Gateway Callback Webhooks (Most Important!)
// =============================================================================

app.post('/api/callbacks/payin', (req: Request, res: Response) => {
  const payload = (req.body ?? {}) as Record<string, unknown>;
  const config = readGatewayConfigFromEnv();
  const verification = verifyPayinCallback(payload, config.signType, config);
  const morderno = typeof payload.morderno === 'string' ? payload.morderno.trim() : undefined;
  const orderno = typeof payload.orderno === 'string' ? payload.orderno.trim() : undefined;

  const matchedTx = walletStore.findTransactionByOrderOrMerchant(morderno, orderno);

  if (!verification.verified) {
    walletStore.recordCallback({
      kind: 'payin',
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: verification.reason || 'Invalid signature',
      payload,
    });
    res.status(400).json({ error: verification.reason || 'Invalid signature' });
    return;
  }

  // Verify merchantno matches our configured merchant when provided
  if (
    config.merchantNo &&
    typeof payload.merchantno === 'string' &&
    payload.merchantno.trim() &&
    payload.merchantno.trim() !== config.merchantNo
  ) {
    walletStore.recordCallback({
      kind: 'payin',
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: 'merchantno mismatch',
      payload,
    });
    res.status(400).json({ error: 'merchantno mismatch' });
    return;
  }

  const applied = walletStore.applyVerifiedPayinResult({
    morderno,
    orderno,
    status: payload.status,
    amount: payload.amount,
    fee: payload.fee,
    fromCallback: true,
  });

  walletStore.recordCallback({
    kind: 'payin',
    walletId: applied.tx?.walletId ?? matchedTx?.walletId,
    morderno,
    orderno,
    verified: true,
    credited: applied.credited,
    duplicate: applied.duplicate,
    signType: config.signType,
    reason: !applied.found ? 'Signature valid, but no matching local order found.' : undefined,
    payload,
  });

  // Always return HTTP 200 "success" for valid signed callbacks so the gateway stops retrying
  res.status(200).send('success');
});

app.post('/api/callbacks/payout', (req: Request, res: Response) => {
  const payload = (req.body ?? {}) as Record<string, unknown>;
  const config = readGatewayConfigFromEnv();
  const verification = verifyPayoutCallback(payload, config.signType, config);
  const morderno = typeof payload.morderno === 'string' ? payload.morderno.trim() : undefined;
  const orderno = typeof payload.orderno === 'string' ? payload.orderno.trim() : undefined;

  const matchedTx = walletStore.findTransactionByOrderOrMerchant(morderno, orderno);

  if (!verification.verified) {
    walletStore.recordCallback({
      kind: 'payout',
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: verification.reason || 'Invalid signature',
      payload,
    });
    res.status(400).json({ error: verification.reason || 'Invalid signature' });
    return;
  }

  if (
    config.merchantNo &&
    typeof payload.merchantno === 'string' &&
    payload.merchantno.trim() &&
    payload.merchantno.trim() !== config.merchantNo
  ) {
    walletStore.recordCallback({
      kind: 'payout',
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: 'merchantno mismatch',
      payload,
    });
    res.status(400).json({ error: 'merchantno mismatch' });
    return;
  }

  const applied = walletStore.applyVerifiedPayoutResult({
    morderno,
    orderno,
    status: payload.status,
    amount: payload.amount,
    fee: payload.fee,
    message: payload.message,
    fromCallback: true,
  });

  walletStore.recordCallback({
    kind: 'payout',
    walletId: applied.tx?.walletId ?? matchedTx?.walletId,
    morderno,
    orderno,
    verified: true,
    signType: config.signType,
    reason: !applied.found ? 'Signature valid, but no matching local payout found.' : undefined,
    payload,
  });

  res.status(200).send('success');
});

// =============================================================================
// Developer API Console & Manual Signature Verification Routes
// =============================================================================

app.post('/api/payment/payin', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callbackurl =
      typeof body.callbackurl === 'string' && body.callbackurl.trim()
        ? body.callbackurl.trim()
        : defaultCallbackUrl(req, 'payin');

    const result = await createPayin({
      morderno: String(body.morderno ?? ''),
      amount: String(body.amount ?? ''),
      paycode: String(body.paycode ?? ''),
      bankcode: typeof body.bankcode === 'string' ? body.bankcode : undefined,
      realname: typeof body.realname === 'string' ? body.realname : undefined,
      phoneno: typeof body.phoneno === 'string' ? body.phoneno : undefined,
      accountno: typeof body.accountno === 'string' ? body.accountno : undefined,
      redirecturl: typeof body.redirecturl === 'string' ? body.redirecturl : undefined,
      userinfo: typeof body.userinfo === 'string' ? body.userinfo : undefined,
      callbackurl,
      clientip: resolveClientIp(req, body.clientip),
      signType: parseOptionalSignType(body.signType),
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: '',
      signType: readGatewayConfigFromEnv().signType,
      signingString: '',
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : 'Invalid Pay-in request.',
    });
  }
});

app.post('/api/payment/payout', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callbackurl =
      typeof body.callbackurl === 'string' && body.callbackurl.trim()
        ? body.callbackurl.trim()
        : defaultCallbackUrl(req, 'payout');

    const result = await createPayout({
      morderno: String(body.morderno ?? ''),
      amount: String(body.amount ?? ''),
      wdcode: String(body.wdcode ?? 'BANK'),
      branchcode: typeof body.branchcode === 'string' ? body.branchcode : undefined,
      bankcode: String(body.bankcode ?? ''),
      accountname: String(body.accountname ?? ''),
      accountno: String(body.accountno ?? ''),
      callbackurl,
      clientip: resolveClientIp(req, body.clientip),
      signType: parseOptionalSignType(body.signType),
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: '',
      signType: readGatewayConfigFromEnv().signType,
      signingString: '',
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : 'Invalid Payout request.',
    });
  }
});

app.post('/api/payment/payin/query', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await queryPayin({
      orderno: typeof body.orderno === 'string' ? body.orderno : undefined,
      morderno: typeof body.morderno === 'string' ? body.morderno : undefined,
      signType: parseOptionalSignType(body.signType),
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: '',
      signType: readGatewayConfigFromEnv().signType,
      signingString: '',
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : 'Invalid Pay-in query request.',
    });
  }
});

app.post('/api/payment/payout/query', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await queryPayout({
      orderno: typeof body.orderno === 'string' ? body.orderno : undefined,
      morderno: typeof body.morderno === 'string' ? body.morderno : undefined,
      signType: parseOptionalSignType(body.signType),
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: '',
      signType: readGatewayConfigFromEnv().signType,
      signingString: '',
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : 'Invalid Payout query request.',
    });
  }
});

app.post('/api/payment/balance', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await queryBalance(parseOptionalSignType(body.signType));
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: '',
      signType: readGatewayConfigFromEnv().signType,
      signingString: '',
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : 'Unable to query balance.',
    });
  }
});

app.post('/api/payment/verify-callback', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const kind = body.kind === 'payout' ? 'payout' : 'payin';
  const signType = parseOptionalSignType(body.signType) ?? readGatewayConfigFromEnv().signType;
  const payload = body.payload;

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    res.status(400).json({
      verified: false,
      signType,
      signingString: '',
      reason: 'Callback payload must be a JSON object.',
    });
    return;
  }

  const verification =
    kind === 'payout'
      ? verifyPayoutCallback(payload as Record<string, unknown>, signType)
      : verifyPayinCallback(payload as Record<string, unknown>, signType);

  res.json({
    ...verification,
    kind,
    signType,
  });
});

// Scoped webhook log: returns ONLY callbacks belonging to this browser's wallet
app.get('/api/callbacks/recent', (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  const summary = walletStore.getWalletSummary(walletId);
  res.json({ callbacks: summary.callbacks });
});

app.delete('/api/callbacks/recent', requireSameOriginOrHeader, (req: Request, res: Response) => {
  const walletId = ensureBrowserWallet(req, res);
  walletStore.clearWalletCallbacks(walletId);
  res.json({ cleared: true });
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 still emits transport.connect() in /@vite/client even when hmr/ws are false.
    // Keep all style/module exports intact while skipping the unused WebSocket connection.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(code);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found.' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Payment Gateway Wallet server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
