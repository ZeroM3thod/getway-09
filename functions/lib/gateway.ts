import {
  DEFAULT_API_BASE_URL,
  ENDPOINTS,
  SIGN_TYPES,
  SIGNED_FIELDS,
  type GatewayConfigStatus,
  type SignType,
} from '../../src/shared/gatewayReference.ts';
import {
  hmacSha256Base64,
  md5Hex,
  rsaSha256SignBase64,
  rsaSha256VerifyBase64,
  timingSafeEqualString,
} from './crypto.ts';
import type { CloudflareEnv } from './types.ts';

export interface GatewayConfig {
  baseUrl: string;
  merchantNo: string;
  signType: SignType;
  signingKey: string;
  rsaPrivateKey: string;
  rsaSystemPublicKey: string;
  callbackBaseUrl: string;
}

export interface GatewayApiResponse<T = Record<string, unknown>> {
  msg: string;
  code: number;
  data: T | null;
}

export interface CallResult<T = Record<string, unknown>> {
  ok: boolean;
  httpStatus: number;
  endpoint: string;
  signType: SignType;
  signingString: string;
  requestPayload: Record<string, string>;
  response: GatewayApiResponse<T> | null;
  error?: string;
  advisory?: string;
}

function normalizePem(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/\\n/g, '\n').trim();
}

export function normalizeSignType(value: string | undefined): SignType {
  const upper = (value ?? 'MD5').trim().toUpperCase();
  if ((SIGN_TYPES as readonly string[]).includes(upper)) {
    return upper as SignType;
  }
  return 'MD5';
}

export function readGatewayConfigFromEnv(env: CloudflareEnv): GatewayConfig {
  const rawBaseUrl = (env.PAYMENT_API_BASE_URL ?? DEFAULT_API_BASE_URL).trim();
  const rawCallbackBase = (env.PAYMENT_CALLBACK_BASE_URL ?? '').trim();

  return {
    baseUrl: rawBaseUrl.replace(/\/+$/, ''),
    merchantNo: (env.PAYMENT_MERCHANT_NO ?? '').trim(),
    signType: normalizeSignType(env.PAYMENT_SIGN_TYPE),
    signingKey: (env.PAYMENT_SIGNING_KEY ?? '').trim(),
    rsaPrivateKey: normalizePem(env.PAYMENT_RSA_PRIVATE_KEY),
    rsaSystemPublicKey: normalizePem(env.PAYMENT_RSA_SYSTEM_PUBLIC_KEY),
    callbackBaseUrl: rawCallbackBase.replace(/\/+$/, ''),
  };
}

export function isValidHttpUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatAmount(value: string | number): string {
  const raw = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error('Amount must be a positive number with up to 2 decimal places.');
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  return raw;
}

function maskMerchantNo(merchantNo: string): string | null {
  if (!merchantNo) return null;
  if (merchantNo.length <= 6) return `${merchantNo.slice(0, 2)}***`;
  return `${merchantNo.slice(0, 4)}****${merchantNo.slice(-4)}`;
}

export function getGatewayConfigStatus(config: GatewayConfig): GatewayConfigStatus {
  const hasBaseUrl = isValidHttpUrl(config.baseUrl);
  const hasMerchantNo = config.merchantNo.length > 0;
  const hasSigningKey = config.signingKey.length > 0;
  const hasRsaPrivateKey = config.rsaPrivateKey.length > 0;
  const hasRsaSystemPublicKey = config.rsaSystemPublicKey.length > 0;

  const missingFields: string[] = [];
  if (!hasBaseUrl) missingFields.push('PAYMENT_API_BASE_URL');
  if (!hasMerchantNo) missingFields.push('PAYMENT_MERCHANT_NO');
  if (config.signType === 'RSA') {
    if (!hasRsaPrivateKey) missingFields.push('PAYMENT_RSA_PRIVATE_KEY');
    if (!hasRsaSystemPublicKey) missingFields.push('PAYMENT_RSA_SYSTEM_PUBLIC_KEY');
  } else if (!hasSigningKey) {
    missingFields.push('PAYMENT_SIGNING_KEY');
  }

  return {
    configured: missingFields.length === 0,
    hasBaseUrl,
    hasMerchantNo,
    hasSigningKey,
    hasRsaPrivateKey,
    hasRsaSystemPublicKey,
    baseUrl: hasBaseUrl ? config.baseUrl : DEFAULT_API_BASE_URL,
    merchantNoMasked: maskMerchantNo(config.merchantNo),
    signType: config.signType,
    callbackBaseUrl: isValidHttpUrl(config.callbackBaseUrl) ? config.callbackBaseUrl : '',
    missingFields,
  };
}

export function buildSigningString(
  params: Record<string, unknown>,
  signedFields: readonly string[]
): string {
  const allowed = new Set<string>(signedFields);
  return Object.keys(params)
    .filter((key) => allowed.has(key))
    .filter((key) => {
      const value = params[key];
      return value !== undefined && value !== null && String(value) !== '';
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => `${key}=${String(params[key])}`)
    .join('&');
}

export async function signString(
  signingString: string,
  signType: SignType,
  config: Pick<GatewayConfig, 'signingKey' | 'rsaPrivateKey'>
): Promise<string> {
  if (signType === 'MD5') {
    if (!config.signingKey) {
      throw new Error('PAYMENT_SIGNING_KEY is required for MD5 signing.');
    }
    return md5Hex(`${signingString}&key=${config.signingKey}`);
  }

  if (signType === 'SHA256') {
    if (!config.signingKey) {
      throw new Error('PAYMENT_SIGNING_KEY is required for SHA256 HMAC signing.');
    }
    return hmacSha256Base64(signingString, config.signingKey);
  }

  if (!config.rsaPrivateKey) {
    throw new Error('PAYMENT_RSA_PRIVATE_KEY is required for RSA signing.');
  }
  return rsaSha256SignBase64(signingString, config.rsaPrivateKey);
}

export async function verifyPayloadSignature(
  payload: Record<string, unknown>,
  signedFields: readonly string[],
  signType: SignType,
  config: Pick<GatewayConfig, 'signingKey' | 'rsaSystemPublicKey'>
): Promise<{ verified: boolean; signingString: string; reason?: string }> {
  const receivedSign = typeof payload.sign === 'string' ? payload.sign.trim() : '';
  const signingString = buildSigningString(payload, signedFields);

  if (!receivedSign) {
    return { verified: false, signingString, reason: 'Missing "sign" field in payload.' };
  }

  try {
    if (signType === 'MD5') {
      if (!config.signingKey) {
        return {
          verified: false,
          signingString,
          reason: 'PAYMENT_SIGNING_KEY is not configured in Cloudflare Pages env.',
        };
      }
      const expected = md5Hex(`${signingString}&key=${config.signingKey}`);
      const verified = timingSafeEqualString(expected, receivedSign.toLowerCase());
      return { verified, signingString, reason: verified ? undefined : 'MD5 signature mismatch.' };
    }

    if (signType === 'SHA256') {
      if (!config.signingKey) {
        return {
          verified: false,
          signingString,
          reason: 'PAYMENT_SIGNING_KEY is not configured in Cloudflare Pages env.',
        };
      }
      const expected = await hmacSha256Base64(signingString, config.signingKey);
      const verified = timingSafeEqualString(expected, receivedSign);
      return {
        verified,
        signingString,
        reason: verified ? undefined : 'HMAC-SHA256 signature mismatch.',
      };
    }

    if (!config.rsaSystemPublicKey) {
      return {
        verified: false,
        signingString,
        reason: 'PAYMENT_RSA_SYSTEM_PUBLIC_KEY is not configured in Cloudflare Pages env.',
      };
    }
    const verified = await rsaSha256VerifyBase64(
      signingString,
      receivedSign,
      config.rsaSystemPublicKey
    );
    return {
      verified,
      signingString,
      reason: verified ? undefined : 'RSA signature verification failed.',
    };
  } catch (err) {
    return {
      verified: false,
      signingString,
      reason: err instanceof Error ? err.message : 'Unexpected signature verification error.',
    };
  }
}

export function verifyPayinCallback(
  payload: Record<string, unknown>,
  signType: SignType | undefined,
  config: GatewayConfig
) {
  return verifyPayloadSignature(payload, SIGNED_FIELDS.payinCallback, signType ?? config.signType, config);
}

export function verifyPayoutCallback(
  payload: Record<string, unknown>,
  signType: SignType | undefined,
  config: GatewayConfig
) {
  return verifyPayloadSignature(payload, SIGNED_FIELDS.payoutCallback, signType ?? config.signType, config);
}

function assertBaseConfig(config: GatewayConfig): void {
  if (!isValidHttpUrl(config.baseUrl)) {
    throw new Error('PAYMENT_API_BASE_URL must be a valid http(s) URL.');
  }
  if (!config.merchantNo) {
    throw new Error('PAYMENT_MERCHANT_NO is missing in Cloudflare Pages environment variables.');
  }
}

function compactObject(raw: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined && value !== '') result[key] = value;
  }
  return result;
}

async function postGateway<T>(
  endpointPath: string,
  payload: Record<string, string>,
  signedFields: readonly string[],
  signType: SignType,
  config: GatewayConfig,
  isPayoutCreate = false
): Promise<CallResult<T>> {
  const signingString = buildSigningString(payload, signedFields);
  const fullUrl = `${config.baseUrl}${endpointPath}`;
  let signedPayload: Record<string, string>;

  try {
    const sign = await signString(signingString, signType, config);
    signedPayload = { ...payload, signType, sign };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      endpoint: fullUrl,
      signType,
      signingString,
      requestPayload: payload,
      response: null,
      error: err instanceof Error ? err.message : 'Failed to sign request.',
    };
  }

  try {
    const res = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
      },
      body: JSON.stringify(signedPayload),
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    let parsed: GatewayApiResponse<T> | null = null;
    try {
      parsed = JSON.parse(text) as GatewayApiResponse<T>;
    } catch {
      return {
        ok: false,
        httpStatus: res.status,
        endpoint: fullUrl,
        signType,
        signingString,
        requestPayload: signedPayload,
        response: null,
        error: `Gateway returned non-JSON response (HTTP ${res.status}): ${text.slice(0, 240)}`,
        advisory: isPayoutCreate
          ? 'Do not reject this payout immediately. Query the payout status first to confirm whether it was created.'
          : undefined,
      };
    }

    const ok = res.ok && parsed?.code === 200;
    const advisory =
      isPayoutCreate && (!res.ok || parsed?.code === 500)
        ? 'On network errors or code 500, do not reject immediately. Contact support or query the payout first to confirm whether it was created.'
        : undefined;

    return {
      ok,
      httpStatus: res.status,
      endpoint: fullUrl,
      signType,
      signingString,
      requestPayload: signedPayload,
      response: parsed,
      error: ok ? undefined : parsed?.msg || `Gateway returned code ${parsed?.code ?? res.status}`,
      advisory,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      endpoint: fullUrl,
      signType,
      signingString,
      requestPayload: signedPayload,
      response: null,
      error: err instanceof Error ? err.message : 'Network error calling payment gateway.',
      advisory: isPayoutCreate
        ? 'On network errors or code 500, do not reject immediately. Contact support or query the payout first to confirm whether it was created.'
        : undefined,
    };
  }
}

export async function createPayin(
  input: {
    morderno: string;
    amount: string | number;
    paycode: string;
    callbackurl: string;
    clientip: string;
    bankcode?: string;
    realname?: string;
    phoneno?: string;
    accountno?: string;
    redirecturl?: string;
    userinfo?: string;
    timestamp?: string | number;
    signType?: SignType;
  },
  config: GatewayConfig
): Promise<CallResult> {
  assertBaseConfig(config);
  const amount = formatAmount(input.amount);
  if (!input.morderno?.trim()) throw new Error('morderno is required.');
  if (!input.paycode?.trim()) throw new Error('paycode is required.');
  if (!isValidHttpUrl(input.callbackurl)) throw new Error('callbackurl must be a valid http(s) URL.');
  if (input.redirecturl && !isValidHttpUrl(input.redirecturl)) {
    throw new Error('redirecturl must be a valid http(s) URL.');
  }
  if (!input.clientip?.trim()) throw new Error('clientip is required.');

  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    morderno: input.morderno.trim(),
    amount,
    paycode: input.paycode.trim(),
    bankcode: input.bankcode?.trim(),
    realname: input.realname?.trim(),
    phoneno: input.phoneno?.trim(),
    accountno: input.accountno?.trim(),
    timestamp: String(input.timestamp ?? Date.now()),
    callbackurl: input.callbackurl.trim(),
    redirecturl: input.redirecturl?.trim(),
    clientip: input.clientip.trim(),
    userinfo: input.userinfo?.trim(),
  });

  return postGateway(ENDPOINTS.payinCreate, payload, SIGNED_FIELDS.payinCreate, signType, config);
}

export async function createPayout(
  input: {
    morderno: string;
    amount: string | number;
    wdcode: string;
    bankcode: string;
    accountname: string;
    accountno: string;
    callbackurl: string;
    clientip: string;
    branchcode?: string;
    timestamp?: string | number;
    signType?: SignType;
  },
  config: GatewayConfig
): Promise<CallResult> {
  assertBaseConfig(config);
  const amount = formatAmount(input.amount);
  if (!input.morderno?.trim()) throw new Error('morderno is required.');
  if (!input.wdcode?.trim()) throw new Error('wdcode is required.');
  if (!input.bankcode?.trim()) throw new Error('bankcode is required.');
  if (!input.accountname?.trim()) throw new Error('accountname is required.');
  if (!input.accountno?.trim()) throw new Error('accountno is required.');
  if (!isValidHttpUrl(input.callbackurl)) throw new Error('callbackurl must be a valid http(s) URL.');
  if (!input.clientip?.trim()) throw new Error('clientip is required.');

  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    morderno: input.morderno.trim(),
    amount,
    wdcode: input.wdcode.trim(),
    branchcode: input.branchcode?.trim(),
    bankcode: input.bankcode.trim(),
    accountname: input.accountname.trim(),
    accountno: input.accountno.trim(),
    callbackurl: input.callbackurl.trim(),
    timestamp: String(input.timestamp ?? Date.now()),
    clientip: input.clientip.trim(),
  });

  return postGateway(ENDPOINTS.payoutCreate, payload, SIGNED_FIELDS.payoutCreate, signType, config, true);
}

export async function queryPayin(
  input: { orderno?: string; morderno?: string; timestamp?: string | number; signType?: SignType },
  config: GatewayConfig
): Promise<CallResult> {
  assertBaseConfig(config);
  if (!input.orderno?.trim() && !input.morderno?.trim()) {
    throw new Error('Provide either orderno or morderno.');
  }
  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    orderno: input.orderno?.trim(),
    morderno: input.morderno?.trim(),
    timestamp: String(input.timestamp ?? Date.now()),
  });

  return postGateway(ENDPOINTS.payinQuery, payload, SIGNED_FIELDS.payinQuery, signType, config);
}

export async function queryPayout(
  input: { orderno?: string; morderno?: string; timestamp?: string | number; signType?: SignType },
  config: GatewayConfig
): Promise<CallResult> {
  assertBaseConfig(config);
  if (!input.orderno?.trim() && !input.morderno?.trim()) {
    throw new Error('Provide either orderno or morderno.');
  }
  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    orderno: input.orderno?.trim(),
    morderno: input.morderno?.trim(),
    timestamp: String(input.timestamp ?? Date.now()),
  });

  return postGateway(ENDPOINTS.payoutQuery, payload, SIGNED_FIELDS.payoutQuery, signType, config);
}

export async function queryBalance(
  signTypeOverride: SignType | undefined,
  config: GatewayConfig
): Promise<CallResult> {
  assertBaseConfig(config);
  const signType = signTypeOverride ? normalizeSignType(signTypeOverride) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    timestamp: String(Date.now()),
  });

  return postGateway(ENDPOINTS.balanceQuery, payload, SIGNED_FIELDS.balanceQuery, signType, config);
}
