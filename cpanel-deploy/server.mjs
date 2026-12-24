// server.ts
import "dotenv/config";
import crypto3 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

// server/paymentGateway.ts
import crypto from "node:crypto";

// src/shared/gatewayReference.ts
var SIGN_TYPES = ["MD5", "SHA256", "RSA"];
var DEFAULT_API_BASE_URL = "https://xsapi.aeeapi.com";
var ENDPOINTS = {
  payinCreate: "/pay/payin/create",
  payoutCreate: "/pay/payout/create",
  payinQuery: "/pay/payin/query",
  payoutQuery: "/pay/payout/query",
  balanceQuery: "/pay/account/query"
};
var SIGNED_FIELDS = {
  payinCreate: [
    "merchantno",
    "morderno",
    "amount",
    "paycode",
    "timestamp",
    "callbackurl",
    "clientip"
  ],
  payinCallback: [
    "merchantno",
    "orderno",
    "morderno",
    "paycode",
    "amount",
    "fee",
    "timestamp",
    "status"
  ],
  payoutCreate: [
    "merchantno",
    "morderno",
    "amount",
    "wdcode",
    "bankcode",
    "accountname",
    "accountno",
    "callbackurl",
    "timestamp",
    "clientip"
  ],
  payoutCallback: [
    "merchantno",
    "orderno",
    "morderno",
    "branchcode",
    "bankcode",
    "accountname",
    "accountno",
    "amount",
    "fee",
    "status",
    "timestamp"
  ],
  payinQuery: ["merchantno", "orderno", "morderno", "timestamp"],
  payoutQuery: ["merchantno", "orderno", "morderno", "timestamp"],
  balanceQuery: ["merchantno", "timestamp"]
};

// server/paymentGateway.ts
function normalizePem(raw) {
  if (!raw) return "";
  return raw.replace(/\\n/g, "\n").trim();
}
function normalizeSignType(value) {
  const upper = (value ?? "MD5").trim().toUpperCase();
  if (SIGN_TYPES.includes(upper)) {
    return upper;
  }
  return "MD5";
}
function readGatewayConfigFromEnv() {
  const rawBaseUrl = (process.env.PAYMENT_API_BASE_URL ?? DEFAULT_API_BASE_URL).trim();
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const rawCallbackBase = (process.env.PAYMENT_CALLBACK_BASE_URL ?? process.env.APP_URL ?? "").trim();
  return {
    baseUrl,
    merchantNo: (process.env.PAYMENT_MERCHANT_NO ?? "").trim(),
    signType: normalizeSignType(process.env.PAYMENT_SIGN_TYPE),
    signingKey: (process.env.PAYMENT_SIGNING_KEY ?? "").trim(),
    rsaPrivateKey: normalizePem(process.env.PAYMENT_RSA_PRIVATE_KEY),
    rsaSystemPublicKey: normalizePem(process.env.PAYMENT_RSA_SYSTEM_PUBLIC_KEY),
    callbackBaseUrl: rawCallbackBase.replace(/\/+$/, "")
  };
}
function maskMerchantNo(merchantNo) {
  if (!merchantNo) return null;
  if (merchantNo.length <= 6) {
    return `${merchantNo.slice(0, 2)}***`;
  }
  return `${merchantNo.slice(0, 4)}****${merchantNo.slice(-4)}`;
}
function getGatewayConfigStatus(config = readGatewayConfigFromEnv()) {
  const hasBaseUrl = isValidHttpUrl(config.baseUrl);
  const hasMerchantNo = config.merchantNo.length > 0;
  const hasSigningKey = config.signingKey.length > 0;
  const hasRsaPrivateKey = config.rsaPrivateKey.length > 0;
  const hasRsaSystemPublicKey = config.rsaSystemPublicKey.length > 0;
  const missingFields = [];
  if (!hasBaseUrl) missingFields.push("PAYMENT_API_BASE_URL");
  if (!hasMerchantNo) missingFields.push("PAYMENT_MERCHANT_NO");
  if (config.signType === "RSA") {
    if (!hasRsaPrivateKey) missingFields.push("PAYMENT_RSA_PRIVATE_KEY");
    if (!hasRsaSystemPublicKey) missingFields.push("PAYMENT_RSA_SYSTEM_PUBLIC_KEY");
  } else {
    if (!hasSigningKey) missingFields.push("PAYMENT_SIGNING_KEY");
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
    callbackBaseUrl: isValidHttpUrl(config.callbackBaseUrl) ? config.callbackBaseUrl : "",
    missingFields
  };
}
function isValidHttpUrl(raw) {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function formatAmount(value) {
  const raw = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error("Amount must be a positive number with up to 2 decimal places.");
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Amount must be greater than 0.");
  }
  return raw;
}
function buildSigningString(params, signedFields) {
  const allowed = new Set(signedFields);
  const keys = Object.keys(params).filter((key) => allowed.has(key)).filter((key) => {
    const value = params[key];
    return value !== void 0 && value !== null && String(value) !== "";
  }).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return keys.map((key) => `${key}=${String(params[key])}`).join("&");
}
function signString(signingString, signType, config) {
  if (signType === "MD5") {
    if (!config.signingKey) {
      throw new Error("PAYMENT_SIGNING_KEY is required for MD5 signing.");
    }
    return crypto.createHash("md5").update(`${signingString}&key=${config.signingKey}`, "utf8").digest("hex").toLowerCase();
  }
  if (signType === "SHA256") {
    if (!config.signingKey) {
      throw new Error("PAYMENT_SIGNING_KEY is required for SHA256 HMAC signing.");
    }
    return crypto.createHmac("sha256", config.signingKey).update(signingString, "utf8").digest("base64");
  }
  if (!config.rsaPrivateKey) {
    throw new Error("PAYMENT_RSA_PRIVATE_KEY is required for RSA signing.");
  }
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingString, "utf8");
  signer.end();
  return signer.sign(config.rsaPrivateKey, "base64");
}
function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
function verifyPayloadSignature(payload, signedFields, signType, config) {
  const receivedSign = typeof payload.sign === "string" ? payload.sign.trim() : "";
  const signingString = buildSigningString(payload, signedFields);
  if (!receivedSign) {
    return { verified: false, signingString, reason: 'Missing "sign" field in payload.' };
  }
  try {
    if (signType === "MD5") {
      if (!config.signingKey) {
        return { verified: false, signingString, reason: "PAYMENT_SIGNING_KEY is not configured in .env." };
      }
      const expected = crypto.createHash("md5").update(`${signingString}&key=${config.signingKey}`, "utf8").digest("hex").toLowerCase();
      const verified2 = timingSafeStringEqual(expected, receivedSign.toLowerCase());
      return {
        verified: verified2,
        signingString,
        reason: verified2 ? void 0 : "MD5 signature mismatch."
      };
    }
    if (signType === "SHA256") {
      if (!config.signingKey) {
        return { verified: false, signingString, reason: "PAYMENT_SIGNING_KEY is not configured in .env." };
      }
      const expected = crypto.createHmac("sha256", config.signingKey).update(signingString, "utf8").digest("base64");
      const verified2 = timingSafeStringEqual(expected, receivedSign);
      return {
        verified: verified2,
        signingString,
        reason: verified2 ? void 0 : "HMAC-SHA256 signature mismatch."
      };
    }
    if (!config.rsaSystemPublicKey) {
      return {
        verified: false,
        signingString,
        reason: "PAYMENT_RSA_SYSTEM_PUBLIC_KEY is not configured in .env."
      };
    }
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(signingString, "utf8");
    verifier.end();
    const verified = verifier.verify(config.rsaSystemPublicKey, receivedSign, "base64");
    return {
      verified,
      signingString,
      reason: verified ? void 0 : "RSA signature verification failed."
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected signature verification error.";
    return { verified: false, signingString, reason: message };
  }
}
function verifyPayinCallback(payload, signType, config = readGatewayConfigFromEnv()) {
  return verifyPayloadSignature(payload, SIGNED_FIELDS.payinCallback, signType ?? config.signType, config);
}
function verifyPayoutCallback(payload, signType, config = readGatewayConfigFromEnv()) {
  return verifyPayloadSignature(payload, SIGNED_FIELDS.payoutCallback, signType ?? config.signType, config);
}
function assertBaseConfig(config) {
  if (!isValidHttpUrl(config.baseUrl)) {
    throw new Error("PAYMENT_API_BASE_URL must be a valid http(s) URL in .env.");
  }
  if (!config.merchantNo) {
    throw new Error("PAYMENT_MERCHANT_NO is missing in .env.");
  }
}
function compactObject(raw) {
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== void 0 && value !== "") {
      result[key] = value;
    }
  }
  return result;
}
async function postGateway(endpointPath, payload, signedFields, signType, config, isPayoutCreate = false) {
  const signingString = buildSigningString(payload, signedFields);
  const fullUrl = `${config.baseUrl}${endpointPath}`;
  let signedPayload;
  try {
    const sign = signString(signingString, signType, config);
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
      error: err instanceof Error ? err.message : "Failed to sign request."
    };
  }
  try {
    const res = await fetch(fullUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Accept: "application/json"
      },
      body: JSON.stringify(signedPayload),
      signal: AbortSignal.timeout(15e3)
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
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
        advisory: isPayoutCreate ? "Do not reject this payout immediately. Query the payout status first to confirm whether it was created." : void 0
      };
    }
    const ok = res.ok && parsed?.code === 200;
    const advisory = isPayoutCreate && (!res.ok || parsed?.code === 500) ? "On network errors or code 500, do not reject immediately. Contact support or query the payout first to confirm whether it was created." : void 0;
    return {
      ok,
      httpStatus: res.status,
      endpoint: fullUrl,
      signType,
      signingString,
      requestPayload: signedPayload,
      response: parsed,
      error: ok ? void 0 : parsed?.msg || `Gateway returned code ${parsed?.code ?? res.status}`,
      advisory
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
      error: err instanceof Error ? err.message : "Network error calling payment gateway.",
      advisory: isPayoutCreate ? "On network errors or code 500, do not reject immediately. Contact support or query the payout first to confirm whether it was created." : void 0
    };
  }
}
async function createPayin(input, config = readGatewayConfigFromEnv()) {
  assertBaseConfig(config);
  const amount = formatAmount(input.amount);
  if (!input.morderno?.trim()) throw new Error("morderno is required.");
  if (!input.paycode?.trim()) throw new Error("paycode is required.");
  if (!isValidHttpUrl(input.callbackurl)) throw new Error("callbackurl must be a valid http(s) URL.");
  if (input.redirecturl && !isValidHttpUrl(input.redirecturl)) {
    throw new Error("redirecturl must be a valid http(s) URL.");
  }
  if (!input.clientip?.trim()) throw new Error("clientip is required.");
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
    userinfo: input.userinfo?.trim()
  });
  return postGateway(ENDPOINTS.payinCreate, payload, SIGNED_FIELDS.payinCreate, signType, config);
}
async function createPayout(input, config = readGatewayConfigFromEnv()) {
  assertBaseConfig(config);
  const amount = formatAmount(input.amount);
  if (!input.morderno?.trim()) throw new Error("morderno is required.");
  if (!input.wdcode?.trim()) throw new Error("wdcode is required.");
  if (!input.bankcode?.trim()) throw new Error("bankcode is required.");
  if (!input.accountname?.trim()) throw new Error("accountname is required.");
  if (!input.accountno?.trim()) throw new Error("accountno is required.");
  if (!isValidHttpUrl(input.callbackurl)) throw new Error("callbackurl must be a valid http(s) URL.");
  if (!input.clientip?.trim()) throw new Error("clientip is required.");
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
    clientip: input.clientip.trim()
  });
  return postGateway(
    ENDPOINTS.payoutCreate,
    payload,
    SIGNED_FIELDS.payoutCreate,
    signType,
    config,
    true
  );
}
async function queryPayin(input, config = readGatewayConfigFromEnv()) {
  assertBaseConfig(config);
  if (!input.orderno?.trim() && !input.morderno?.trim()) {
    throw new Error("Provide either orderno or morderno.");
  }
  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    orderno: input.orderno?.trim(),
    morderno: input.morderno?.trim(),
    timestamp: String(input.timestamp ?? Date.now())
  });
  return postGateway(ENDPOINTS.payinQuery, payload, SIGNED_FIELDS.payinQuery, signType, config);
}
async function queryPayout(input, config = readGatewayConfigFromEnv()) {
  assertBaseConfig(config);
  if (!input.orderno?.trim() && !input.morderno?.trim()) {
    throw new Error("Provide either orderno or morderno.");
  }
  const signType = input.signType ? normalizeSignType(input.signType) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    orderno: input.orderno?.trim(),
    morderno: input.morderno?.trim(),
    timestamp: String(input.timestamp ?? Date.now())
  });
  return postGateway(ENDPOINTS.payoutQuery, payload, SIGNED_FIELDS.payoutQuery, signType, config);
}
async function queryBalance(signTypeOverride, config = readGatewayConfigFromEnv()) {
  assertBaseConfig(config);
  const signType = signTypeOverride ? normalizeSignType(signTypeOverride) : config.signType;
  const payload = compactObject({
    merchantno: config.merchantNo,
    timestamp: String(Date.now())
  });
  return postGateway(ENDPOINTS.balanceQuery, payload, SIGNED_FIELDS.balanceQuery, signType, config);
}

// server/codeTemplates.ts
var ENV_TEMPLATE = `# Payment Gateway Environment Variables (keep private on server)
PAYMENT_API_BASE_URL=https://xsapi.aeeapi.com
PAYMENT_MERCHANT_NO=U260810120000000000
PAYMENT_SIGN_TYPE=MD5
PAYMENT_SIGNING_KEY=your_signing_key_here

# Required only when PAYMENT_SIGN_TYPE=RSA (PKCS#8 RSA-2048 PEM, use \\n for newlines)
PAYMENT_RSA_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----"
PAYMENT_RSA_SYSTEM_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\\n...\\n-----END PUBLIC KEY-----"

# Public base URL where the gateway sends Pay-in / Payout callbacks
PAYMENT_CALLBACK_BASE_URL=https://your-domain.com
`;
var PAYMENT_GATEWAY_MJS_TEMPLATE = `// paymentGateway.mjs \u2014 Zero-dependency Node.js client (Node 18+)
// Install dotenv if loading .env locally: npm install dotenv
import crypto from 'node:crypto';

export const SIGNED_FIELDS = {
  payinCreate: ['merchantno', 'morderno', 'amount', 'paycode', 'timestamp', 'callbackurl', 'clientip'],
  payinCallback: ['merchantno', 'orderno', 'morderno', 'paycode', 'amount', 'fee', 'timestamp', 'status'],
  payoutCreate: ['merchantno', 'morderno', 'amount', 'wdcode', 'bankcode', 'accountname', 'accountno', 'callbackurl', 'timestamp', 'clientip'],
  payoutCallback: ['merchantno', 'orderno', 'morderno', 'branchcode', 'bankcode', 'accountname', 'accountno', 'amount', 'fee', 'status', 'timestamp'],
  payinQuery: ['merchantno', 'orderno', 'morderno', 'timestamp'],
  payoutQuery: ['merchantno', 'orderno', 'morderno', 'timestamp'],
  balanceQuery: ['merchantno', 'timestamp'],
};

function readConfig() {
  const baseUrl = (process.env.PAYMENT_API_BASE_URL || 'https://xsapi.aeeapi.com').replace(/\\/+$/, '');
  const merchantNo = (process.env.PAYMENT_MERCHANT_NO || '').trim();
  const signType = (process.env.PAYMENT_SIGN_TYPE || 'MD5').trim().toUpperCase();
  const signingKey = (process.env.PAYMENT_SIGNING_KEY || '').trim();
  const rsaPrivateKey = (process.env.PAYMENT_RSA_PRIVATE_KEY || '').replace(/\\\\n/g, '\\n').trim();
  const rsaSystemPublicKey = (process.env.PAYMENT_RSA_SYSTEM_PUBLIC_KEY || '').replace(/\\\\n/g, '\\n').trim();

  if (!merchantNo) throw new Error('Missing PAYMENT_MERCHANT_NO in .env');
  return { baseUrl, merchantNo, signType, signingKey, rsaPrivateKey, rsaSystemPublicKey };
}

/**
 * Sort signed fields in ascending ASCII order and format as key1=value1&key2=value2
 */
export function buildSigningString(params, signedFields) {
  const allowed = new Set(signedFields);
  return Object.keys(params)
    .filter((key) => allowed.has(key))
    .filter((key) => params[key] !== undefined && params[key] !== null && String(params[key]) !== '')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => \`\${key}=\${params[key]}\`)
    .join('&');
}

/**
 * Compute signature using MD5 (lowercase hex), SHA256 (HMAC-SHA256 Base64), or RSA (SHA256withRSA Base64)
 */
export function signString(signingString, signType, config) {
  if (signType === 'MD5') {
    return crypto
      .createHash('md5')
      .update(\`\${signingString}&key=\${config.signingKey}\`, 'utf8')
      .digest('hex')
      .toLowerCase();
  }

  if (signType === 'SHA256') {
    return crypto
      .createHmac('sha256', config.signingKey)
      .update(signingString, 'utf8')
      .digest('base64');
  }

  if (signType === 'RSA') {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingString, 'utf8');
    signer.end();
    return signer.sign(config.rsaPrivateKey, 'base64');
  }

  throw new Error(\`Unsupported signType: \${signType}\`);
}

function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verify callback signatures from the payment gateway
 */
export function verifyCallback(payload, kind = 'payin', signTypeOverride) {
  const config = readConfig();
  const signType = (signTypeOverride || config.signType).toUpperCase();
  const signedFields = kind === 'payout' ? SIGNED_FIELDS.payoutCallback : SIGNED_FIELDS.payinCallback;
  const receivedSign = String(payload?.sign || '').trim();
  const signingString = buildSigningString(payload, signedFields);

  if (!receivedSign) return { verified: false, signingString, reason: 'Missing sign field' };

  if (signType === 'MD5') {
    const expected = signString(signingString, 'MD5', config);
    return {
      verified: timingSafeEqualString(expected, receivedSign.toLowerCase()),
      signingString,
    };
  }

  if (signType === 'SHA256') {
    const expected = signString(signingString, 'SHA256', config);
    return {
      verified: timingSafeEqualString(expected, receivedSign),
      signingString,
    };
  }

  if (signType === 'RSA') {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingString, 'utf8');
    verifier.end();
    return {
      verified: verifier.verify(config.rsaSystemPublicKey, receivedSign, 'base64'),
      signingString,
    };
  }

  return { verified: false, signingString, reason: \`Unsupported signType: \${signType}\` };
}

function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

async function postGateway(endpointPath, params, signedFields, signTypeOverride) {
  const config = readConfig();
  const signType = (signTypeOverride || config.signType).toUpperCase();
  const payload = compact({ merchantno: config.merchantNo, ...params, timestamp: String(params.timestamp || Date.now()) });
  const signingString = buildSigningString(payload, signedFields);
  const sign = signString(signingString, signType, config);

  const response = await fetch(\`\${config.baseUrl}\${endpointPath}\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ ...payload, signType, sign }),
    signal: AbortSignal.timeout(15000),
  });

  return response.json();
}

// 1. Pay-in Create \u2014 POST /pay/payin/create
export function createPayin({ morderno, amount, paycode, callbackurl, clientip, bankcode, realname, phoneno, accountno, redirecturl, userinfo, signType }) {
  return postGateway(
    '/pay/payin/create',
    { morderno, amount: String(amount), paycode, callbackurl, clientip, bankcode, realname, phoneno, accountno, redirecturl, userinfo },
    SIGNED_FIELDS.payinCreate,
    signType
  );
}

// 2. Payout Create \u2014 POST /pay/payout/create
// Note: On network error or code 500, do NOT reject immediately; query the payout first.
export function createPayout({ morderno, amount, wdcode = 'BANK', branchcode, bankcode, accountname, accountno, callbackurl, clientip, signType }) {
  return postGateway(
    '/pay/payout/create',
    { morderno, amount: String(amount), wdcode, branchcode, bankcode, accountname, accountno, callbackurl, clientip },
    SIGNED_FIELDS.payoutCreate,
    signType
  );
}

// 3. Pay-in Query \u2014 POST /pay/payin/query
export function queryPayin({ orderno, morderno, signType }) {
  return postGateway('/pay/payin/query', { orderno, morderno }, SIGNED_FIELDS.payinQuery, signType);
}

// 4. Payout Query \u2014 POST /pay/payout/query
export function queryPayout({ orderno, morderno, signType }) {
  return postGateway('/pay/payout/query', { orderno, morderno }, SIGNED_FIELDS.payoutQuery, signType);
}

// 5. Balance Query \u2014 POST /pay/account/query
export function queryBalance(signType) {
  return postGateway('/pay/account/query', {}, SIGNED_FIELDS.balanceQuery, signType);
}
`;
var EXPRESS_ROUTES_MJS_TEMPLATE = `// server.mjs \u2014 Express integration routes with webhook verification
import 'dotenv/config';
import express from 'express';
import {
  createPayin,
  createPayout,
  queryPayin,
  queryPayout,
  queryBalance,
  verifyCallback,
} from './paymentGateway.mjs';

const app = express();
app.set('trust proxy', 1); // Needed to read actual client IP behind a reverse proxy
app.use(express.json());

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || '0.0.0.0';
}

app.post('/api/payments/payin', async (req, res) => {
  try {
    const result = await createPayin({
      morderno: req.body.morderno,
      amount: req.body.amount,
      paycode: req.body.paycode, // e.g. 'bdt_bkash', 'bdt_nagad', 'qrcode'
      bankcode: req.body.bankcode,
      realname: req.body.realname,
      phoneno: req.body.phoneno,
      accountno: req.body.accountno,
      redirecturl: req.body.redirecturl,
      userinfo: req.body.userinfo,
      callbackurl: \`\${process.env.PAYMENT_CALLBACK_BASE_URL}/api/callbacks/payin\`,
      clientip: getClientIp(req),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ code: 500, msg: err.message });
  }
});

app.post('/api/payments/payout', async (req, res) => {
  try {
    const result = await createPayout({
      morderno: req.body.morderno,
      amount: req.body.amount,
      wdcode: req.body.wdcode || 'BANK',
      bankcode: req.body.bankcode, // BDT_NAGAD | BDT_BKASH | BDT_ROCKET | BDT_UPAY
      branchcode: req.body.branchcode,
      accountname: req.body.accountname,
      accountno: req.body.accountno,
      callbackurl: \`\${process.env.PAYMENT_CALLBACK_BASE_URL}/api/callbacks/payout\`,
      clientip: getClientIp(req),
    });
    res.json(result);
  } catch (err) {
    // Remember: on network error or code 500, query the payout before treating as failed
    res.status(502).json({ code: 500, msg: err.message, note: 'Query payout before rejecting.' });
  }
});

app.post('/api/payments/payin/query', async (req, res) => {
  try {
    const result = await queryPayin({ orderno: req.body.orderno, morderno: req.body.morderno });
    res.json(result);
  } catch (err) {
    res.status(400).json({ code: 500, msg: err.message });
  }
});

app.post('/api/payments/payout/query', async (req, res) => {
  try {
    const result = await queryPayout({ orderno: req.body.orderno, morderno: req.body.morderno });
    res.json(result);
  } catch (err) {
    res.status(400).json({ code: 500, msg: err.message });
  }
});

app.get('/api/payments/balance', async (_req, res) => {
  try {
    const result = await queryBalance();
    res.json(result);
  } catch (err) {
    res.status(400).json({ code: 500, msg: err.message });
  }
});

// Pay-in callback webhook
app.post('/api/callbacks/payin', (req, res) => {
  const { verified, reason } = verifyCallback(req.body, 'payin');
  if (!verified) {
    return res.status(400).json({ error: reason || 'Invalid signature' });
  }

  // Always compare req.body.amount with the expected order amount in your DB.
  // status: 1 = Success, 2 = Failed
  const { morderno, orderno, amount, fee, status } = req.body;
  console.log('Verified pay-in callback:', { morderno, orderno, amount, fee, status });

  return res.status(200).send('success');
});

// Payout callback webhook
app.post('/api/callbacks/payout', (req, res) => {
  const { verified, reason } = verifyCallback(req.body, 'payout');
  if (!verified) {
    return res.status(400).json({ error: reason || 'Invalid signature' });
  }

  // status: 3 = Success, 4 = Failed, other = Processing
  const { morderno, orderno, amount, fee, status, message } = req.body;
  console.log('Verified payout callback:', { morderno, orderno, amount, fee, status, message });

  return res.status(200).send('success');
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(\`Payment server listening on http://localhost:\${PORT}\`);
});
`;
var QUICK_USAGE_MJS_TEMPLATE = `// example.mjs \u2014 Run a quick Pay-in, Query, and Balance check
import 'dotenv/config';
import { createPayin, createPayout, queryPayin, queryPayout, queryBalance } from './paymentGateway.mjs';

const balance = await queryBalance();
console.log('Balance:', balance);

const payin = await createPayin({
  morderno: \`ORD_\${Date.now()}\`,
  amount: '1000.00',
  paycode: 'bdt_bkash',
  callbackurl: \`\${process.env.PAYMENT_CALLBACK_BASE_URL}/api/callbacks/payin\`,
  clientip: '203.0.113.10',
});
console.log('Pay-in:', payin);

if (payin?.code === 200 && payin?.data?.orderno) {
  const status = await queryPayin({ orderno: payin.data.orderno });
  console.log('Pay-in status:', status);
}

const payout = await createPayout({
  morderno: \`WD_\${Date.now()}\`,
  amount: '100.00',
  wdcode: 'BANK',
  bankcode: 'BDT_NAGAD',
  accountname: 'Recipient Name',
  accountno: '01700000000',
  callbackurl: \`\${process.env.PAYMENT_CALLBACK_BASE_URL}/api/callbacks/payout\`,
  clientip: '203.0.113.10',
});
console.log('Payout:', payout);

if (payout?.code === 200 && payout?.data?.orderno) {
  const wdStatus = await queryPayout({ orderno: payout.data.orderno });
  console.log('Payout status:', wdStatus);
}
`;
var DOWNLOADABLE_FILES = {
  "paymentGateway.mjs": {
    filename: "paymentGateway.mjs",
    contentType: "text/javascript; charset=utf-8",
    content: PAYMENT_GATEWAY_MJS_TEMPLATE
  },
  "server.mjs": {
    filename: "server.mjs",
    contentType: "text/javascript; charset=utf-8",
    content: EXPRESS_ROUTES_MJS_TEMPLATE
  },
  "example.mjs": {
    filename: "example.mjs",
    contentType: "text/javascript; charset=utf-8",
    content: QUICK_USAGE_MJS_TEMPLATE
  },
  "env.example": {
    filename: ".env.example",
    contentType: "text/plain; charset=utf-8",
    content: ENV_TEMPLATE
  }
};

// server/walletStore.ts
import crypto2 from "node:crypto";
import fs from "node:fs";
import path from "node:path";
var MAX_CALLBACK_LOGS = 200;
function amountToCents(raw) {
  if (raw === void 0 || raw === null) return null;
  const text = String(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, frac = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  return cents;
}
function centsToAmount(cents) {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}
var WalletStore = class {
  constructor(dataDir) {
    this.filePath = path.resolve(dataDir, "wallet-store.json");
    this.state = this.load();
  }
  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            version: 1,
            wallets: parsed.wallets && typeof parsed.wallets === "object" ? parsed.wallets : {},
            transactions: parsed.transactions && typeof parsed.transactions === "object" ? parsed.transactions : {},
            callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : []
          };
        }
      }
    } catch (err) {
      console.error("Failed to read wallet store, starting fresh:", err);
    }
    return {
      version: 1,
      wallets: {},
      transactions: {},
      callbacks: []
    };
  }
  save() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }
  isValidWalletId(id) {
    return typeof id === "string" && /^[a-f0-9]{48}$/.test(id);
  }
  createWalletId() {
    return crypto2.randomBytes(24).toString("hex");
  }
  ensureWallet(walletId) {
    if (this.isValidWalletId(walletId) && this.state.wallets[walletId]) {
      return { wallet: this.state.wallets[walletId], isNew: false };
    }
    const newId = this.isValidWalletId(walletId) ? walletId : this.createWalletId();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const wallet = {
      id: newId,
      balanceCents: 0,
      createdAt: now,
      updatedAt: now
    };
    this.state.wallets[newId] = wallet;
    this.save();
    return { wallet, isNew: true };
  }
  getTransaction(morderno) {
    return this.state.transactions[morderno];
  }
  findTransactionByOrderOrMerchant(morderno, orderno) {
    const merchantKey = typeof morderno === "string" ? morderno.trim() : "";
    if (merchantKey && this.state.transactions[merchantKey]) {
      return this.state.transactions[merchantKey];
    }
    const platformKey = typeof orderno === "string" ? orderno.trim() : "";
    if (platformKey) {
      return Object.values(this.state.transactions).find((tx) => tx.orderno === platformKey);
    }
    return void 0;
  }
  createTransaction(tx) {
    this.state.transactions[tx.morderno] = tx;
    this.save();
    return tx;
  }
  updateTransaction(morderno, patch) {
    const existing = this.state.transactions[morderno];
    if (!existing) return void 0;
    const updated = {
      ...existing,
      ...patch,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.state.transactions[morderno] = updated;
    this.save();
    return updated;
  }
  /**
   * Idempotently applies a verified Pay-in result (from callback or query).
   * Credits the wallet exactly once using integer cents math.
   */
  applyVerifiedPayinResult(input) {
    const tx = this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== "deposit") {
      return { found: false, credited: false, duplicate: false };
    }
    const numericStatus = Number(input.status);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let credited = false;
    let duplicate = false;
    const actualCents = amountToCents(input.amount);
    const effectiveCents = actualCents !== null && actualCents > 0 ? actualCents : amountToCents(tx.requestedAmount);
    if (typeof input.orderno === "string" && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
    }
    if (input.fee !== void 0 && input.fee !== null && String(input.fee) !== "") {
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
      tx.status = "success";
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
      if (!tx.credited) {
        tx.status = "failed";
        tx.needsReconcile = false;
      }
    } else {
      if (!tx.credited) {
        tx.status = "pending";
      }
    }
    tx.updatedAt = now;
    this.save();
    return {
      found: true,
      tx,
      credited,
      duplicate,
      newBalanceCents: this.state.wallets[tx.walletId]?.balanceCents
    };
  }
  /**
   * Applies a verified Payout result (from callback or query).
   * Explicitly does NOT touch or check the local website wallet balance.
   */
  applyVerifiedPayoutResult(input) {
    const tx = this.findTransactionByOrderOrMerchant(input.morderno, input.orderno);
    if (!tx || tx.kind !== "payout") {
      return { found: false };
    }
    const numericStatus = Number(input.status);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (typeof input.orderno === "string" && input.orderno.trim()) {
      tx.orderno = input.orderno.trim();
    }
    if (input.fee !== void 0 && input.fee !== null && String(input.fee) !== "") {
      tx.fee = String(input.fee);
    }
    const actualCents = amountToCents(input.amount);
    if (actualCents !== null && actualCents > 0) {
      tx.actualAmount = centsToAmount(actualCents);
    }
    if (typeof input.message === "string") {
      tx.message = input.message;
    } else if (input.message === null) {
      tx.message = void 0;
    }
    if (Number.isFinite(numericStatus)) {
      tx.gatewayStatus = numericStatus;
    }
    if (input.fromCallback) {
      tx.callbackVerified = true;
      tx.callbackReceivedAt = now;
    }
    let nextStatus = "processing";
    if (numericStatus === 3) {
      nextStatus = "success";
      tx.needsReconcile = false;
    } else if (numericStatus === 4) {
      nextStatus = "failed";
      tx.needsReconcile = false;
    } else {
      nextStatus = "processing";
    }
    tx.status = nextStatus;
    tx.updatedAt = now;
    this.save();
    return { found: true, tx };
  }
  recordCallback(entry) {
    const record = {
      id: crypto2.randomUUID(),
      receivedAt: (/* @__PURE__ */ new Date()).toISOString(),
      ...entry
    };
    this.state.callbacks.unshift(record);
    if (this.state.callbacks.length > MAX_CALLBACK_LOGS) {
      this.state.callbacks.length = MAX_CALLBACK_LOGS;
    }
    this.save();
    return record;
  }
  getWalletSummary(walletId) {
    const { wallet } = this.ensureWallet(walletId);
    const transactions = Object.values(this.state.transactions).filter((tx) => tx.walletId === wallet.id).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
    let totalDepositedCents = 0;
    let totalPayoutsSucceededCents = 0;
    let pendingCount = 0;
    for (const tx of transactions) {
      if (tx.kind === "deposit" && tx.status === "success" && tx.credited) {
        totalDepositedCents += amountToCents(tx.actualAmount ?? tx.requestedAmount) ?? 0;
      } else if (tx.kind === "payout" && tx.status === "success") {
        totalPayoutsSucceededCents += amountToCents(tx.actualAmount ?? tx.requestedAmount) ?? 0;
      }
      if (tx.status === "pending" || tx.status === "processing") {
        pendingCount += 1;
      }
    }
    const callbacks = this.state.callbacks.filter((cb) => cb.walletId === wallet.id).slice(0, 50);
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
      callbacks
    };
  }
  clearWalletCallbacks(walletId) {
    this.state.callbacks = this.state.callbacks.filter((cb) => cb.walletId !== walletId);
    this.save();
  }
};

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var WALLET_COOKIE_NAME = "wallet_uid";
var COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
var walletStore = new WalletStore(path2.resolve(__dirname, "data"));
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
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
function isSecureRequest(req) {
  if (req.secure) return true;
  const forwarded = req.headers["x-forwarded-proto"];
  if (typeof forwarded === "string") {
    return forwarded.split(",")[0].trim().toLowerCase() === "https";
  }
  return false;
}
function setWalletCookie(req, res, walletId) {
  const secure = isSecureRequest(req);
  const parts = [
    `${WALLET_COOKIE_NAME}=${encodeURIComponent(walletId)}`,
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    "HttpOnly"
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function ensureBrowserWallet(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const existingId = cookies[WALLET_COOKIE_NAME];
  const { wallet, isNew } = walletStore.ensureWallet(existingId);
  if (isNew || existingId !== wallet.id) {
    setWalletCookie(req, res, wallet.id);
  }
  return wallet.id;
}
function requireSameOriginOrHeader(req, res, next) {
  const requestedWith = req.headers["x-requested-with"];
  if (typeof requestedWith === "string" && requestedWith.length > 0) {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (typeof origin === "string" && typeof host === "string") {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(",")[0].trim()) {
        next();
        return;
      }
    } catch {
    }
  }
  res.status(403).json({ error: "Cross-origin wallet mutation blocked." });
}
function resolveClientIp(req, bodyIp) {
  if (typeof bodyIp === "string" && bodyIp.trim().length > 0) {
    return bodyIp.trim().slice(0, 64);
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || "0.0.0.0";
}
function defaultCallbackUrl(req, kind) {
  const config = readGatewayConfigFromEnv();
  if (isValidHttpUrl(config.callbackBaseUrl)) {
    return `${config.callbackBaseUrl}/api/callbacks/${kind}`;
  }
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}/api/callbacks/${kind}`;
}
function parseOptionalSignType(value) {
  if (typeof value !== "string" || !value.trim()) return void 0;
  return normalizeSignType(value);
}
function safeOptionalHttpUrl(raw) {
  if (typeof raw !== "string") return void 0;
  const trimmed = raw.trim();
  return isValidHttpUrl(trimmed) ? trimmed : void 0;
}
function makeOrderNo(prefix) {
  const ts = Date.now();
  const suffix = crypto3.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}${ts}${suffix}`;
}
app.get("/api/payment/config-status", (_req, res) => {
  res.json(getGatewayConfigStatus());
});
app.get("/api/payment/download/:fileKey", (req, res) => {
  const fileKey = String(req.params.fileKey || "");
  const entry = Object.prototype.hasOwnProperty.call(DOWNLOADABLE_FILES, fileKey) ? DOWNLOADABLE_FILES[fileKey] : void 0;
  if (!entry) {
    res.status(404).json({ error: "Requested template file not found." });
    return;
  }
  res.setHeader("Content-Type", entry.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${entry.filename}"`);
  res.send(entry.content);
});
app.get("/api/wallet", (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  res.setHeader("Cache-Control", "no-store");
  res.json(walletStore.getWalletSummary(walletId));
});
app.post("/api/wallet/deposit", requireSameOriginOrHeader, async (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  const body = req.body ?? {};
  let formattedAmount;
  try {
    formattedAmount = formatAmount(String(body.amount ?? ""));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid deposit amount." });
    return;
  }
  const paycode = typeof body.paycode === "string" ? body.paycode.trim() : "";
  if (!paycode) {
    res.status(400).json({ error: "Please select a payment channel (paycode)." });
    return;
  }
  const morderno = typeof body.morderno === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim()) ? body.morderno.trim() : makeOrderNo("DEP");
  if (walletStore.getTransaction(morderno)) {
    res.status(409).json({ error: "Order number already exists. Please try again." });
    return;
  }
  const callbackurl = defaultCallbackUrl(req, "payin");
  const redirecturl = safeOptionalHttpUrl(body.redirecturl) ?? `${defaultCallbackUrl(req, "payin").replace(/\/api\/callbacks\/payin$/, "")}/`;
  const bankcode = typeof body.bankcode === "string" ? body.bankcode.trim() : void 0;
  const realname = typeof body.realname === "string" ? body.realname.trim() : void 0;
  const phoneno = typeof body.phoneno === "string" ? body.phoneno.trim() : void 0;
  const accountno = typeof body.accountno === "string" ? body.accountno.trim() : void 0;
  const userinfo = typeof body.userinfo === "string" ? body.userinfo.trim() : void 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  walletStore.createTransaction({
    morderno,
    walletId,
    kind: "deposit",
    status: "pending",
    requestedAmount: formattedAmount,
    paycode,
    bankcode: bankcode || void 0,
    accountname: realname || void 0,
    accountno: accountno || void 0,
    credited: false,
    callbackVerified: false,
    createdAt: now,
    updatedAt: now
  });
  try {
    const gatewayResult = await createPayin({
      morderno,
      amount: formattedAmount,
      paycode,
      bankcode: bankcode || void 0,
      realname: realname || void 0,
      phoneno: phoneno || void 0,
      accountno: accountno || void 0,
      redirecturl,
      userinfo: userinfo || void 0,
      callbackurl,
      clientip: resolveClientIp(req),
      signType: parseOptionalSignType(body.signType)
    });
    const data = gatewayResult.response?.data;
    if (gatewayResult.ok && data) {
      const updated2 = walletStore.updateTransaction(morderno, {
        orderno: typeof data.orderno === "string" ? data.orderno : void 0,
        payurl: safeOptionalHttpUrl(data.payurl),
        qrcode: typeof data.qrcode === "string" ? data.qrcode : void 0,
        bankname: typeof data.bankname === "string" ? data.bankname : void 0,
        receivingAccount: typeof data.account === "string" ? data.account : void 0,
        receivingName: typeof data.actname === "string" ? data.actname : void 0,
        status: "pending"
      });
      res.status(200).json({
        ok: true,
        transaction: updated2,
        wallet: walletStore.getWalletSummary(walletId),
        callbackurl,
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg
      });
      return;
    }
    const updated = walletStore.updateTransaction(morderno, {
      status: "failed",
      message: gatewayResult.error || gatewayResult.response?.msg || "Deposit creation failed."
    });
    res.status(200).json({
      ok: false,
      error: gatewayResult.error || gatewayResult.response?.msg || "Deposit creation failed.",
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
      gatewayCode: gatewayResult.response?.code,
      gatewayMsg: gatewayResult.response?.msg
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to create deposit.";
    const updated = walletStore.updateTransaction(morderno, {
      status: "failed",
      message: msg
    });
    res.status(400).json({
      ok: false,
      error: msg,
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId)
    });
  }
});
app.post("/api/wallet/payout", requireSameOriginOrHeader, async (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  const body = req.body ?? {};
  let formattedAmount;
  try {
    formattedAmount = formatAmount(String(body.amount ?? ""));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid payout amount." });
    return;
  }
  const wdcode = typeof body.wdcode === "string" && body.wdcode.trim() ? body.wdcode.trim() : "BANK";
  const bankcode = typeof body.bankcode === "string" ? body.bankcode.trim() : "";
  const accountname = typeof body.accountname === "string" ? body.accountname.trim() : "";
  const accountno = typeof body.accountno === "string" ? body.accountno.trim() : "";
  const branchcode = typeof body.branchcode === "string" ? body.branchcode.trim() : void 0;
  if (!bankcode) {
    res.status(400).json({ error: "Please select a bank / wallet code (bankcode)." });
    return;
  }
  if (!accountname) {
    res.status(400).json({ error: "Recipient account name is required." });
    return;
  }
  if (!accountno) {
    res.status(400).json({ error: "Recipient account number is required." });
    return;
  }
  const morderno = typeof body.morderno === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(body.morderno.trim()) ? body.morderno.trim() : makeOrderNo("WDR");
  if (walletStore.getTransaction(morderno)) {
    res.status(409).json({ error: "Order number already exists. Please try again." });
    return;
  }
  const callbackurl = defaultCallbackUrl(req, "payout");
  const now = (/* @__PURE__ */ new Date()).toISOString();
  walletStore.createTransaction({
    morderno,
    walletId,
    kind: "payout",
    status: "processing",
    requestedAmount: formattedAmount,
    wdcode,
    bankcode,
    branchcode: branchcode || void 0,
    accountname,
    accountno,
    credited: false,
    callbackVerified: false,
    createdAt: now,
    updatedAt: now
  });
  try {
    const gatewayResult = await createPayout({
      morderno,
      amount: formattedAmount,
      wdcode,
      bankcode,
      branchcode: branchcode || void 0,
      accountname,
      accountno,
      callbackurl,
      clientip: resolveClientIp(req),
      signType: parseOptionalSignType(body.signType)
    });
    const data = gatewayResult.response?.data;
    if (gatewayResult.ok && data) {
      const gwStatus = Number(data.status);
      const txStatus = gwStatus === 3 ? "success" : gwStatus === 4 ? "failed" : "processing";
      const amtCents = amountToCents(data.amount);
      const updated2 = walletStore.updateTransaction(morderno, {
        orderno: typeof data.orderno === "string" ? data.orderno : void 0,
        actualAmount: amtCents !== null && amtCents > 0 ? centsToAmount(amtCents) : void 0,
        fee: data.fee !== void 0 && data.fee !== null ? String(data.fee) : void 0,
        gatewayStatus: Number.isFinite(gwStatus) ? gwStatus : void 0,
        status: txStatus
      });
      res.status(200).json({
        ok: true,
        transaction: updated2,
        wallet: walletStore.getWalletSummary(walletId),
        callbackurl,
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg
      });
      return;
    }
    const isAmbiguous = Boolean(gatewayResult.advisory) || gatewayResult.httpStatus === 0 || gatewayResult.response?.code === 500;
    const updated = walletStore.updateTransaction(morderno, {
      status: isAmbiguous ? "processing" : "failed",
      needsReconcile: isAmbiguous,
      message: gatewayResult.error || gatewayResult.response?.msg || "Payout request failed."
    });
    res.status(200).json({
      ok: false,
      error: gatewayResult.error || gatewayResult.response?.msg || "Payout request failed.",
      advisory: gatewayResult.advisory,
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId),
      gatewayCode: gatewayResult.response?.code,
      gatewayMsg: gatewayResult.response?.msg
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to submit payout.";
    const updated = walletStore.updateTransaction(morderno, {
      status: "processing",
      needsReconcile: true,
      message: msg
    });
    res.status(400).json({
      ok: false,
      error: msg,
      advisory: "On network errors or code 500, do not reject immediately. Query the payout first to confirm whether it was created.",
      transaction: updated,
      wallet: walletStore.getWalletSummary(walletId)
    });
  }
});
app.post(
  "/api/wallet/transactions/:morderno/refresh",
  requireSameOriginOrHeader,
  async (req, res) => {
    const walletId = ensureBrowserWallet(req, res);
    const morderno = String(req.params.morderno || "").trim();
    const tx = walletStore.getTransaction(morderno);
    if (!tx || tx.walletId !== walletId) {
      res.status(404).json({ error: "Transaction not found for this browser wallet." });
      return;
    }
    try {
      const gatewayResult = tx.kind === "deposit" ? await queryPayin({ orderno: tx.orderno, morderno: tx.morderno }) : await queryPayout({ orderno: tx.orderno, morderno: tx.morderno });
      const data = gatewayResult.response?.data;
      if (gatewayResult.ok && data) {
        if (tx.kind === "deposit") {
          const applied2 = walletStore.applyVerifiedPayinResult({
            morderno: data.morderno ?? tx.morderno,
            orderno: data.orderno ?? tx.orderno,
            status: data.status,
            amount: data.amount,
            fee: data.fee,
            fromCallback: false
          });
          res.json({
            ok: true,
            credited: applied2.credited,
            transaction: applied2.tx,
            wallet: walletStore.getWalletSummary(walletId),
            gatewayCode: gatewayResult.response?.code,
            gatewayMsg: gatewayResult.response?.msg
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
          fromCallback: false
        });
        res.json({
          ok: true,
          transaction: applied.tx,
          wallet: walletStore.getWalletSummary(walletId),
          gatewayCode: gatewayResult.response?.code,
          gatewayMsg: gatewayResult.response?.msg
        });
        return;
      }
      res.json({
        ok: false,
        error: gatewayResult.error || gatewayResult.response?.msg || "Unable to query transaction.",
        transaction: tx,
        wallet: walletStore.getWalletSummary(walletId),
        gatewayCode: gatewayResult.response?.code,
        gatewayMsg: gatewayResult.response?.msg
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Unable to refresh transaction status.",
        wallet: walletStore.getWalletSummary(walletId)
      });
    }
  }
);
app.delete("/api/wallet/callbacks", requireSameOriginOrHeader, (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  walletStore.clearWalletCallbacks(walletId);
  res.json({ cleared: true });
});
app.post("/api/callbacks/payin", (req, res) => {
  const payload = req.body ?? {};
  const config = readGatewayConfigFromEnv();
  const verification = verifyPayinCallback(payload, config.signType, config);
  const morderno = typeof payload.morderno === "string" ? payload.morderno.trim() : void 0;
  const orderno = typeof payload.orderno === "string" ? payload.orderno.trim() : void 0;
  const matchedTx = walletStore.findTransactionByOrderOrMerchant(morderno, orderno);
  if (!verification.verified) {
    walletStore.recordCallback({
      kind: "payin",
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: verification.reason || "Invalid signature",
      payload
    });
    res.status(400).json({ error: verification.reason || "Invalid signature" });
    return;
  }
  if (config.merchantNo && typeof payload.merchantno === "string" && payload.merchantno.trim() && payload.merchantno.trim() !== config.merchantNo) {
    walletStore.recordCallback({
      kind: "payin",
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: "merchantno mismatch",
      payload
    });
    res.status(400).json({ error: "merchantno mismatch" });
    return;
  }
  const applied = walletStore.applyVerifiedPayinResult({
    morderno,
    orderno,
    status: payload.status,
    amount: payload.amount,
    fee: payload.fee,
    fromCallback: true
  });
  walletStore.recordCallback({
    kind: "payin",
    walletId: applied.tx?.walletId ?? matchedTx?.walletId,
    morderno,
    orderno,
    verified: true,
    credited: applied.credited,
    duplicate: applied.duplicate,
    signType: config.signType,
    reason: !applied.found ? "Signature valid, but no matching local order found." : void 0,
    payload
  });
  res.status(200).send("success");
});
app.post("/api/callbacks/payout", (req, res) => {
  const payload = req.body ?? {};
  const config = readGatewayConfigFromEnv();
  const verification = verifyPayoutCallback(payload, config.signType, config);
  const morderno = typeof payload.morderno === "string" ? payload.morderno.trim() : void 0;
  const orderno = typeof payload.orderno === "string" ? payload.orderno.trim() : void 0;
  const matchedTx = walletStore.findTransactionByOrderOrMerchant(morderno, orderno);
  if (!verification.verified) {
    walletStore.recordCallback({
      kind: "payout",
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: verification.reason || "Invalid signature",
      payload
    });
    res.status(400).json({ error: verification.reason || "Invalid signature" });
    return;
  }
  if (config.merchantNo && typeof payload.merchantno === "string" && payload.merchantno.trim() && payload.merchantno.trim() !== config.merchantNo) {
    walletStore.recordCallback({
      kind: "payout",
      walletId: matchedTx?.walletId,
      morderno,
      orderno,
      verified: false,
      signType: config.signType,
      reason: "merchantno mismatch",
      payload
    });
    res.status(400).json({ error: "merchantno mismatch" });
    return;
  }
  const applied = walletStore.applyVerifiedPayoutResult({
    morderno,
    orderno,
    status: payload.status,
    amount: payload.amount,
    fee: payload.fee,
    message: payload.message,
    fromCallback: true
  });
  walletStore.recordCallback({
    kind: "payout",
    walletId: applied.tx?.walletId ?? matchedTx?.walletId,
    morderno,
    orderno,
    verified: true,
    signType: config.signType,
    reason: !applied.found ? "Signature valid, but no matching local payout found." : void 0,
    payload
  });
  res.status(200).send("success");
});
app.post("/api/payment/payin", async (req, res) => {
  try {
    const body = req.body ?? {};
    const callbackurl = typeof body.callbackurl === "string" && body.callbackurl.trim() ? body.callbackurl.trim() : defaultCallbackUrl(req, "payin");
    const result = await createPayin({
      morderno: String(body.morderno ?? ""),
      amount: String(body.amount ?? ""),
      paycode: String(body.paycode ?? ""),
      bankcode: typeof body.bankcode === "string" ? body.bankcode : void 0,
      realname: typeof body.realname === "string" ? body.realname : void 0,
      phoneno: typeof body.phoneno === "string" ? body.phoneno : void 0,
      accountno: typeof body.accountno === "string" ? body.accountno : void 0,
      redirecturl: typeof body.redirecturl === "string" ? body.redirecturl : void 0,
      userinfo: typeof body.userinfo === "string" ? body.userinfo : void 0,
      callbackurl,
      clientip: resolveClientIp(req, body.clientip),
      signType: parseOptionalSignType(body.signType)
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: "",
      signType: readGatewayConfigFromEnv().signType,
      signingString: "",
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : "Invalid Pay-in request."
    });
  }
});
app.post("/api/payment/payout", async (req, res) => {
  try {
    const body = req.body ?? {};
    const callbackurl = typeof body.callbackurl === "string" && body.callbackurl.trim() ? body.callbackurl.trim() : defaultCallbackUrl(req, "payout");
    const result = await createPayout({
      morderno: String(body.morderno ?? ""),
      amount: String(body.amount ?? ""),
      wdcode: String(body.wdcode ?? "BANK"),
      branchcode: typeof body.branchcode === "string" ? body.branchcode : void 0,
      bankcode: String(body.bankcode ?? ""),
      accountname: String(body.accountname ?? ""),
      accountno: String(body.accountno ?? ""),
      callbackurl,
      clientip: resolveClientIp(req, body.clientip),
      signType: parseOptionalSignType(body.signType)
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: "",
      signType: readGatewayConfigFromEnv().signType,
      signingString: "",
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : "Invalid Payout request."
    });
  }
});
app.post("/api/payment/payin/query", async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await queryPayin({
      orderno: typeof body.orderno === "string" ? body.orderno : void 0,
      morderno: typeof body.morderno === "string" ? body.morderno : void 0,
      signType: parseOptionalSignType(body.signType)
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: "",
      signType: readGatewayConfigFromEnv().signType,
      signingString: "",
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : "Invalid Pay-in query request."
    });
  }
});
app.post("/api/payment/payout/query", async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await queryPayout({
      orderno: typeof body.orderno === "string" ? body.orderno : void 0,
      morderno: typeof body.morderno === "string" ? body.morderno : void 0,
      signType: parseOptionalSignType(body.signType)
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: "",
      signType: readGatewayConfigFromEnv().signType,
      signingString: "",
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : "Invalid Payout query request."
    });
  }
});
app.post("/api/payment/balance", async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await queryBalance(parseOptionalSignType(body.signType));
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      httpStatus: 0,
      endpoint: "",
      signType: readGatewayConfigFromEnv().signType,
      signingString: "",
      requestPayload: {},
      response: null,
      error: err instanceof Error ? err.message : "Unable to query balance."
    });
  }
});
app.post("/api/payment/verify-callback", (req, res) => {
  const body = req.body ?? {};
  const kind = body.kind === "payout" ? "payout" : "payin";
  const signType = parseOptionalSignType(body.signType) ?? readGatewayConfigFromEnv().signType;
  const payload = body.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    res.status(400).json({
      verified: false,
      signType,
      signingString: "",
      reason: "Callback payload must be a JSON object."
    });
    return;
  }
  const verification = kind === "payout" ? verifyPayoutCallback(payload, signType) : verifyPayinCallback(payload, signType);
  res.json({
    ...verification,
    kind,
    signType
  });
});
app.get("/api/callbacks/recent", (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  const summary = walletStore.getWalletSummary(walletId);
  res.json({ callbacks: summary.callbacks });
});
app.delete("/api/callbacks/recent", requireSameOriginOrHeader, (req, res) => {
  const walletId = ensureBrowserWallet(req, res);
  walletStore.clearWalletCallbacks(walletId);
  res.json({ cleared: true });
});
async function startServer() {
  const PORT = Number(process.env.PORT || 3e3);
  const isProd = true;
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null
      },
      appType: "spa"
    });
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          "transport.connect(createHMRHandler(handleMessage));",
          "/* HMR WebSocket disabled */"
        );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(code);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(__dirname, "dist");
    if (fs2.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          res.status(404).json({ error: "API route not found." });
          return;
        }
        res.sendFile(path2.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Payment Gateway Wallet server listening on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
