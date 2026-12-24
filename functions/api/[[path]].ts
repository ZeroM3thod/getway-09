import { DOWNLOADABLE_FILES } from '../../server/codeTemplates.ts';
import type { SignType } from '../../src/shared/gatewayReference.ts';
import { randomHex } from '../lib/crypto.ts';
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
} from '../lib/gateway.ts';
import { KvWalletStore, amountToCents, centsToAmount } from '../lib/kvWalletStore.ts';
import type { CloudflareEnv, PagesContext } from '../lib/types.ts';

const WALLET_COOKIE_NAME = 'wallet_uid';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

function text(body: string, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
  }
  return new Response(body, { status, headers });
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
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

function isSecureRequest(request: Request): boolean {
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  const proto = request.headers.get('x-forwarded-proto');
  return proto ? proto.split(',')[0].trim().toLowerCase() === 'https' : false;
}

function buildWalletCookieHeader(request: Request, walletId: string): string {
  const parts = [
    `${WALLET_COOKIE_NAME}=${encodeURIComponent(walletId)}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
  ];
  if (isSecureRequest(request)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function hasValidCsrf(request: Request): boolean {
  const requestedWith = request.headers.get('x-requested-with');
  if (requestedWith && requestedWith.length > 0) return true;

  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (origin && host) {
    try {
      return new URL(origin).host === host.split(',')[0].trim();
    } catch {
      return false;
    }
  }
  return false;
}

function resolveClientIp(request: Request, bodyIp?: unknown): string {
  if (typeof bodyIp === 'string' && bodyIp.trim().length > 0) {
    return bodyIp.trim().slice(0, 64);
  }
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim().length > 0) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return '0.0.0.0';
}

function defaultCallbackUrl(
  request: Request,
  env: CloudflareEnv,
  kind: 'payin' | 'payout'
): string {
  const config = readGatewayConfigFromEnv(env);
  if (isValidHttpUrl(config.callbackBaseUrl)) {
    return `${config.callbackBaseUrl}/api/callbacks/${kind}`;
  }
  const url = new URL(request.url);
  return `${url.origin}/api/callbacks/${kind}`;
}

function safeOptionalHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return isValidHttpUrl(trimmed) ? trimmed : undefined;
}

function parseOptionalSignType(value: unknown): SignType | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return normalizeSignType(value);
}

function makeOrderNo(prefix: string): string {
  return `${prefix}${Date.now()}${randomHex(3).toUpperCase()}`;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function requireKv(env: CloudflareEnv): KvWalletStore | Response {
  if (!env.WALLET_KV) {
    return json(
      {
        error:
          'Cloudflare KV binding "WALLET_KV" is not configured. In Cloudflare Pages Settings → Functions → KV namespace bindings, bind WALLET_KV to a KV namespace and redeploy.',
      },
      503
    );
  }
  return new KvWalletStore(env.WALLET_KV);
}

async function ensureWallet(
  request: Request,
  store: KvWalletStore
): Promise<{ walletId: string; setCookie?: string }> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const existingId = cookies[WALLET_COOKIE_NAME];
  const { wallet, isNew } = await store.ensureWallet(existingId);
  if (isNew || existingId !== wallet.id) {
    return { walletId: wallet.id, setCookie: buildWalletCookieHeader(request, wallet.id) };
  }
  return { walletId: wallet.id };
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const apiPath = url.pathname.replace(/\/+$/, '') || '/';
  const config = readGatewayConfigFromEnv(env);

  // 1. Config presence status (never returns secret values)
  if (method === 'GET' && apiPath === '/api/payment/config-status') {
    return json(getGatewayConfigStatus(config));
  }

  // 2. Download standalone Node.js integration templates (strict allowlist)
  if (method === 'GET' && apiPath.startsWith('/api/payment/download/')) {
    const fileKey = decodeURIComponent(apiPath.slice('/api/payment/download/'.length));
    const entry = Object.prototype.hasOwnProperty.call(DOWNLOADABLE_FILES, fileKey)
      ? DOWNLOADABLE_FILES[fileKey]
      : undefined;
    if (!entry) {
      return json({ error: 'Requested template file not found.' }, 404);
    }
    return new Response(entry.content, {
      status: 200,
      headers: {
        'Content-Type': entry.contentType,
        'Content-Disposition': `attachment; filename="${entry.filename}"`,
      },
    });
  }

  // 3. Browser-cookie wallet read
  if (method === 'GET' && apiPath === '/api/wallet') {
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    const summary = await storeOrErr.getWalletSummary(walletId);
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (setCookie) headers['Set-Cookie'] = setCookie;
    return json(summary, 200, headers);
  }

  // 4. Create Deposit tied to caller's browser cookie wallet
  if (method === 'POST' && apiPath === '/api/wallet/deposit') {
    if (!hasValidCsrf(request)) {
      return json({ error: 'Cross-origin wallet mutation blocked.' }, 403);
    }
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    const headers: Record<string, string> = {};
    if (setCookie) headers['Set-Cookie'] = setCookie;

    const body = await readJsonBody(request);
    let formattedAmount: string;
    try {
      formattedAmount = formatAmount(String(body.amount ?? ''));
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Invalid deposit amount.' },
        400,
        headers
      );
    }

    const paycode = typeof body.paycode === 'string' ? body.paycode.trim() : '';
    if (!paycode) {
      return json({ error: 'Please select a payment channel (paycode).' }, 400, headers);
    }

    const morderno =
      typeof body.morderno === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim())
        ? body.morderno.trim()
        : makeOrderNo('DEP');

    if (await storeOrErr.getTransaction(morderno)) {
      return json({ error: 'Order number already exists. Please try again.' }, 409, headers);
    }

    const callbackurl = defaultCallbackUrl(request, env, 'payin');
    const redirecturl = safeOptionalHttpUrl(body.redirecturl) ?? `${url.origin}/`;
    const now = new Date().toISOString();

    await storeOrErr.createTransaction({
      morderno,
      walletId,
      kind: 'deposit',
      status: 'pending',
      requestedAmount: formattedAmount,
      paycode,
      bankcode: typeof body.bankcode === 'string' ? body.bankcode.trim() || undefined : undefined,
      accountname:
        typeof body.realname === 'string' ? body.realname.trim() || undefined : undefined,
      accountno:
        typeof body.accountno === 'string' ? body.accountno.trim() || undefined : undefined,
      credited: false,
      callbackVerified: false,
      createdAt: now,
      updatedAt: now,
    });

    try {
      const gatewayResult = await createPayin(
        {
          morderno,
          amount: formattedAmount,
          paycode,
          bankcode: typeof body.bankcode === 'string' ? body.bankcode : undefined,
          realname: typeof body.realname === 'string' ? body.realname : undefined,
          phoneno: typeof body.phoneno === 'string' ? body.phoneno : undefined,
          accountno: typeof body.accountno === 'string' ? body.accountno : undefined,
          redirecturl,
          userinfo: typeof body.userinfo === 'string' ? body.userinfo : undefined,
          callbackurl,
          clientip: resolveClientIp(request),
          signType: parseOptionalSignType(body.signType),
        },
        config
      );

      const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
      if (gatewayResult.ok && data) {
        const updated = await storeOrErr.updateTransaction(morderno, {
          orderno: typeof data.orderno === 'string' ? data.orderno : undefined,
          payurl: safeOptionalHttpUrl(data.payurl),
          qrcode: typeof data.qrcode === 'string' ? data.qrcode : undefined,
          bankname: typeof data.bankname === 'string' ? data.bankname : undefined,
          receivingAccount: typeof data.account === 'string' ? data.account : undefined,
          receivingName: typeof data.actname === 'string' ? data.actname : undefined,
          status: 'pending',
        });

        return json(
          {
            ok: true,
            transaction: updated,
            wallet: await storeOrErr.getWalletSummary(walletId),
            callbackurl,
            gatewayCode: gatewayResult.response?.code,
            gatewayMsg: gatewayResult.response?.msg,
          },
          200,
          headers
        );
      }

      const updated = await storeOrErr.updateTransaction(morderno, {
        status: 'failed',
        message: gatewayResult.error || gatewayResult.response?.msg || 'Deposit creation failed.',
      });

      return json(
        {
          ok: false,
          error: gatewayResult.error || gatewayResult.response?.msg || 'Deposit creation failed.',
          transaction: updated,
          wallet: await storeOrErr.getWalletSummary(walletId),
          gatewayCode: gatewayResult.response?.code,
          gatewayMsg: gatewayResult.response?.msg,
        },
        200,
        headers
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create deposit.';
      const updated = await storeOrErr.updateTransaction(morderno, {
        status: 'failed',
        message: msg,
      });
      return json(
        {
          ok: false,
          error: msg,
          transaction: updated,
          wallet: await storeOrErr.getWalletSummary(walletId),
        },
        400,
        headers
      );
    }
  }

  // 5. Create Payout directly via gateway — intentionally does NOT check local wallet balance
  if (method === 'POST' && apiPath === '/api/wallet/payout') {
    if (!hasValidCsrf(request)) {
      return json({ error: 'Cross-origin wallet mutation blocked.' }, 403);
    }
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    const headers: Record<string, string> = {};
    if (setCookie) headers['Set-Cookie'] = setCookie;

    const body = await readJsonBody(request);
    let formattedAmount: string;
    try {
      formattedAmount = formatAmount(String(body.amount ?? ''));
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Invalid payout amount.' },
        400,
        headers
      );
    }

    const wdcode =
      typeof body.wdcode === 'string' && body.wdcode.trim() ? body.wdcode.trim() : 'BANK';
    const bankcode = typeof body.bankcode === 'string' ? body.bankcode.trim() : '';
    const accountname = typeof body.accountname === 'string' ? body.accountname.trim() : '';
    const accountno = typeof body.accountno === 'string' ? body.accountno.trim() : '';
    const branchcode = typeof body.branchcode === 'string' ? body.branchcode.trim() : undefined;

    if (!bankcode) {
      return json({ error: 'Please select a bank / wallet code (bankcode).' }, 400, headers);
    }
    if (!accountname) {
      return json({ error: 'Recipient account name is required.' }, 400, headers);
    }
    if (!accountno) {
      return json({ error: 'Recipient account number is required.' }, 400, headers);
    }

    const morderno =
      typeof body.morderno === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim())
        ? body.morderno.trim()
        : makeOrderNo('WDR');

    if (await storeOrErr.getTransaction(morderno)) {
      return json({ error: 'Order number already exists. Please try again.' }, 409, headers);
    }

    const callbackurl = defaultCallbackUrl(request, env, 'payout');
    const now = new Date().toISOString();

    await storeOrErr.createTransaction({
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
      const gatewayResult = await createPayout(
        {
          morderno,
          amount: formattedAmount,
          wdcode,
          bankcode,
          branchcode: branchcode || undefined,
          accountname,
          accountno,
          callbackurl,
          clientip: resolveClientIp(request),
          signType: parseOptionalSignType(body.signType),
        },
        config
      );

      const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
      if (gatewayResult.ok && data) {
        const gwStatus = Number(data.status);
        const txStatus = gwStatus === 3 ? 'success' : gwStatus === 4 ? 'failed' : 'processing';
        const amtCents = amountToCents(data.amount);

        const updated = await storeOrErr.updateTransaction(morderno, {
          orderno: typeof data.orderno === 'string' ? data.orderno : undefined,
          actualAmount: amtCents !== null && amtCents > 0 ? centsToAmount(amtCents) : undefined,
          fee: data.fee !== undefined && data.fee !== null ? String(data.fee) : undefined,
          gatewayStatus: Number.isFinite(gwStatus) ? gwStatus : undefined,
          status: txStatus,
        });

        return json(
          {
            ok: true,
            transaction: updated,
            wallet: await storeOrErr.getWalletSummary(walletId),
            callbackurl,
            gatewayCode: gatewayResult.response?.code,
            gatewayMsg: gatewayResult.response?.msg,
          },
          200,
          headers
        );
      }

      const isAmbiguous =
        Boolean(gatewayResult.advisory) ||
        gatewayResult.httpStatus === 0 ||
        gatewayResult.response?.code === 500;

      const updated = await storeOrErr.updateTransaction(morderno, {
        status: isAmbiguous ? 'processing' : 'failed',
        needsReconcile: isAmbiguous,
        message: gatewayResult.error || gatewayResult.response?.msg || 'Payout request failed.',
      });

      return json(
        {
          ok: false,
          error: gatewayResult.error || gatewayResult.response?.msg || 'Payout request failed.',
          advisory: gatewayResult.advisory,
          transaction: updated,
          wallet: await storeOrErr.getWalletSummary(walletId),
          gatewayCode: gatewayResult.response?.code,
          gatewayMsg: gatewayResult.response?.msg,
        },
        200,
        headers
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit payout.';
      const updated = await storeOrErr.updateTransaction(morderno, {
        status: 'processing',
        needsReconcile: true,
        message: msg,
      });
      return json(
        {
          ok: false,
          error: msg,
          advisory:
            'On network errors or code 500, do not reject immediately. Query the payout first to confirm whether it was created.',
          transaction: updated,
          wallet: await storeOrErr.getWalletSummary(walletId),
        },
        400,
        headers
      );
    }
  }

  // 6. Refresh status for a single transaction owned by this browser's wallet
  const refreshMatch = /^\/api\/wallet\/transactions\/([^/]+)\/refresh$/.exec(apiPath);
  if (method === 'POST' && refreshMatch) {
    if (!hasValidCsrf(request)) {
      return json({ error: 'Cross-origin wallet mutation blocked.' }, 403);
    }
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    const headers: Record<string, string> = {};
    if (setCookie) headers['Set-Cookie'] = setCookie;

    const morderno = decodeURIComponent(refreshMatch[1]).trim();
    const tx = await storeOrErr.getTransaction(morderno);
    if (!tx || tx.walletId !== walletId) {
      return json({ error: 'Transaction not found for this browser wallet.' }, 404, headers);
    }

    try {
      const gatewayResult =
        tx.kind === 'deposit'
          ? await queryPayin({ orderno: tx.orderno, morderno: tx.morderno }, config)
          : await queryPayout({ orderno: tx.orderno, morderno: tx.morderno }, config);

      const data = gatewayResult.response?.data as Record<string, unknown> | null | undefined;
      if (gatewayResult.ok && data) {
        if (tx.kind === 'deposit') {
          const applied = await storeOrErr.applyVerifiedPayinResult({
            morderno: data.morderno ?? tx.morderno,
            orderno: data.orderno ?? tx.orderno,
            status: data.status,
            amount: data.amount,
            fee: data.fee,
            fromCallback: false,
          });
          return json(
            {
              ok: true,
              credited: applied.credited,
              transaction: applied.tx,
              wallet: await storeOrErr.getWalletSummary(walletId),
              gatewayCode: gatewayResult.response?.code,
              gatewayMsg: gatewayResult.response?.msg,
            },
            200,
            headers
          );
        }

        const applied = await storeOrErr.applyVerifiedPayoutResult({
          morderno: data.morderno ?? tx.morderno,
          orderno: data.orderno ?? tx.orderno,
          status: data.status,
          amount: data.amount,
          fee: data.fee,
          message: data.message,
          fromCallback: false,
        });
        return json(
          {
            ok: true,
            transaction: applied.tx,
            wallet: await storeOrErr.getWalletSummary(walletId),
            gatewayCode: gatewayResult.response?.code,
            gatewayMsg: gatewayResult.response?.msg,
          },
          200,
          headers
        );
      }

      return json(
        {
          ok: false,
          error:
            gatewayResult.error || gatewayResult.response?.msg || 'Unable to query transaction.',
          transaction: tx,
          wallet: await storeOrErr.getWalletSummary(walletId),
          gatewayCode: gatewayResult.response?.code,
          gatewayMsg: gatewayResult.response?.msg,
        },
        200,
        headers
      );
    } catch (err) {
      return json(
        {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to refresh transaction status.',
          wallet: await storeOrErr.getWalletSummary(walletId),
        },
        400,
        headers
      );
    }
  }

  // 7. Pay-in Callback Webhook (server-to-server, verified by signature)
  if (method === 'POST' && apiPath === '/api/callbacks/payin') {
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;

    const payload = await readJsonBody(request);
    const verification = await verifyPayinCallback(payload, config.signType, config);
    const morderno = typeof payload.morderno === 'string' ? payload.morderno.trim() : undefined;
    const orderno = typeof payload.orderno === 'string' ? payload.orderno.trim() : undefined;
    const matchedTx = await storeOrErr.findTransactionByOrderOrMerchant(morderno, orderno);

    if (!verification.verified) {
      await storeOrErr.recordCallback({
        kind: 'payin',
        walletId: matchedTx?.walletId,
        morderno,
        orderno,
        verified: false,
        signType: config.signType,
        reason: verification.reason || 'Invalid signature',
        payload,
      });
      return json({ error: verification.reason || 'Invalid signature' }, 400);
    }

    if (
      config.merchantNo &&
      typeof payload.merchantno === 'string' &&
      payload.merchantno.trim() &&
      payload.merchantno.trim() !== config.merchantNo
    ) {
      await storeOrErr.recordCallback({
        kind: 'payin',
        walletId: matchedTx?.walletId,
        morderno,
        orderno,
        verified: false,
        signType: config.signType,
        reason: 'merchantno mismatch',
        payload,
      });
      return json({ error: 'merchantno mismatch' }, 400);
    }

    const applied = await storeOrErr.applyVerifiedPayinResult({
      morderno,
      orderno,
      status: payload.status,
      amount: payload.amount,
      fee: payload.fee,
      fromCallback: true,
    });

    await storeOrErr.recordCallback({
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

    return text('success', 200);
  }

  // 8. Payout Callback Webhook (server-to-server, verified by signature)
  if (method === 'POST' && apiPath === '/api/callbacks/payout') {
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;

    const payload = await readJsonBody(request);
    const verification = await verifyPayoutCallback(payload, config.signType, config);
    const morderno = typeof payload.morderno === 'string' ? payload.morderno.trim() : undefined;
    const orderno = typeof payload.orderno === 'string' ? payload.orderno.trim() : undefined;
    const matchedTx = await storeOrErr.findTransactionByOrderOrMerchant(morderno, orderno);

    if (!verification.verified) {
      await storeOrErr.recordCallback({
        kind: 'payout',
        walletId: matchedTx?.walletId,
        morderno,
        orderno,
        verified: false,
        signType: config.signType,
        reason: verification.reason || 'Invalid signature',
        payload,
      });
      return json({ error: verification.reason || 'Invalid signature' }, 400);
    }

    if (
      config.merchantNo &&
      typeof payload.merchantno === 'string' &&
      payload.merchantno.trim() &&
      payload.merchantno.trim() !== config.merchantNo
    ) {
      await storeOrErr.recordCallback({
        kind: 'payout',
        walletId: matchedTx?.walletId,
        morderno,
        orderno,
        verified: false,
        signType: config.signType,
        reason: 'merchantno mismatch',
        payload,
      });
      return json({ error: 'merchantno mismatch' }, 400);
    }

    const applied = await storeOrErr.applyVerifiedPayoutResult({
      morderno,
      orderno,
      status: payload.status,
      amount: payload.amount,
      fee: payload.fee,
      message: payload.message,
      fromCallback: true,
    });

    await storeOrErr.recordCallback({
      kind: 'payout',
      walletId: applied.tx?.walletId ?? matchedTx?.walletId,
      morderno,
      orderno,
      verified: true,
      signType: config.signType,
      reason: !applied.found ? 'Signature valid, but no matching local payout found.' : undefined,
      payload,
    });

    return text('success', 200);
  }

  // 9. Scoped Callback Inbox (only caller's browser wallet)
  if (method === 'GET' && apiPath === '/api/callbacks/recent') {
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    const summary = await storeOrErr.getWalletSummary(walletId);
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (setCookie) headers['Set-Cookie'] = setCookie;
    return json({ callbacks: summary.callbacks }, 200, headers);
  }

  if (
    method === 'DELETE' &&
    (apiPath === '/api/callbacks/recent' || apiPath === '/api/wallet/callbacks')
  ) {
    if (!hasValidCsrf(request)) {
      return json({ error: 'Cross-origin wallet mutation blocked.' }, 403);
    }
    const storeOrErr = requireKv(env);
    if (storeOrErr instanceof Response) return storeOrErr;
    const { walletId, setCookie } = await ensureWallet(request, storeOrErr);
    await storeOrErr.clearWalletCallbacks(walletId);
    const headers: Record<string, string> = {};
    if (setCookie) headers['Set-Cookie'] = setCookie;
    return json({ cleared: true }, 200, headers);
  }

  // 10. Developer API Console endpoints
  if (method === 'POST' && apiPath === '/api/payment/payin') {
    const body = await readJsonBody(request);
    try {
      const callbackurl =
        typeof body.callbackurl === 'string' && body.callbackurl.trim()
          ? body.callbackurl.trim()
          : defaultCallbackUrl(request, env, 'payin');
      const result = await createPayin(
        {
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
          clientip: resolveClientIp(request, body.clientip),
          signType: parseOptionalSignType(body.signType),
        },
        config
      );
      return json(result);
    } catch (err) {
      return json(
        {
          ok: false,
          httpStatus: 0,
          endpoint: '',
          signType: config.signType,
          signingString: '',
          requestPayload: {},
          response: null,
          error: err instanceof Error ? err.message : 'Invalid Pay-in request.',
        },
        400
      );
    }
  }

  if (method === 'POST' && apiPath === '/api/payment/payout') {
    const body = await readJsonBody(request);
    try {
      const callbackurl =
        typeof body.callbackurl === 'string' && body.callbackurl.trim()
          ? body.callbackurl.trim()
          : defaultCallbackUrl(request, env, 'payout');
      const result = await createPayout(
        {
          morderno: String(body.morderno ?? ''),
          amount: String(body.amount ?? ''),
          wdcode: String(body.wdcode ?? 'BANK'),
          branchcode: typeof body.branchcode === 'string' ? body.branchcode : undefined,
          bankcode: String(body.bankcode ?? ''),
          accountname: String(body.accountname ?? ''),
          accountno: String(body.accountno ?? ''),
          callbackurl,
          clientip: resolveClientIp(request, body.clientip),
          signType: parseOptionalSignType(body.signType),
        },
        config
      );
      return json(result);
    } catch (err) {
      return json(
        {
          ok: false,
          httpStatus: 0,
          endpoint: '',
          signType: config.signType,
          signingString: '',
          requestPayload: {},
          response: null,
          error: err instanceof Error ? err.message : 'Invalid Payout request.',
        },
        400
      );
    }
  }

  if (method === 'POST' && apiPath === '/api/payment/payin/query') {
    const body = await readJsonBody(request);
    try {
      const result = await queryPayin(
        {
          orderno: typeof body.orderno === 'string' ? body.orderno : undefined,
          morderno: typeof body.morderno === 'string' ? body.morderno : undefined,
          signType: parseOptionalSignType(body.signType),
        },
        config
      );
      return json(result);
    } catch (err) {
      return json(
        {
          ok: false,
          httpStatus: 0,
          endpoint: '',
          signType: config.signType,
          signingString: '',
          requestPayload: {},
          response: null,
          error: err instanceof Error ? err.message : 'Invalid Pay-in query request.',
        },
        400
      );
    }
  }

  if (method === 'POST' && apiPath === '/api/payment/payout/query') {
    const body = await readJsonBody(request);
    try {
      const result = await queryPayout(
        {
          orderno: typeof body.orderno === 'string' ? body.orderno : undefined,
          morderno: typeof body.morderno === 'string' ? body.morderno : undefined,
          signType: parseOptionalSignType(body.signType),
        },
        config
      );
      return json(result);
    } catch (err) {
      return json(
        {
          ok: false,
          httpStatus: 0,
          endpoint: '',
          signType: config.signType,
          signingString: '',
          requestPayload: {},
          response: null,
          error: err instanceof Error ? err.message : 'Invalid Payout query request.',
        },
        400
      );
    }
  }

  if (method === 'POST' && apiPath === '/api/payment/balance') {
    const body = await readJsonBody(request);
    try {
      const result = await queryBalance(parseOptionalSignType(body.signType), config);
      return json(result);
    } catch (err) {
      return json(
        {
          ok: false,
          httpStatus: 0,
          endpoint: '',
          signType: config.signType,
          signingString: '',
          requestPayload: {},
          response: null,
          error: err instanceof Error ? err.message : 'Unable to query balance.',
        },
        400
      );
    }
  }

  if (method === 'POST' && apiPath === '/api/payment/verify-callback') {
    const body = await readJsonBody(request);
    const kind = body.kind === 'payout' ? 'payout' : 'payin';
    const signType = parseOptionalSignType(body.signType) ?? config.signType;
    const payload = body.payload;

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return json(
        {
          verified: false,
          signType,
          signingString: '',
          reason: 'Callback payload must be a JSON object.',
        },
        400
      );
    }

    const verification =
      kind === 'payout'
        ? await verifyPayoutCallback(payload as Record<string, unknown>, signType, config)
        : await verifyPayinCallback(payload as Record<string, unknown>, signType, config);

    return json({ ...verification, kind, signType });
  }

  return json({ error: 'API route not found.' }, 404);
}
