export const ENV_TEMPLATE = `# Payment Gateway Environment Variables (keep private on server)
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

export const PAYMENT_GATEWAY_MJS_TEMPLATE = `// paymentGateway.mjs — Zero-dependency Node.js client (Node 18+)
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

// 1. Pay-in Create — POST /pay/payin/create
export function createPayin({ morderno, amount, paycode, callbackurl, clientip, bankcode, realname, phoneno, accountno, redirecturl, userinfo, signType }) {
  return postGateway(
    '/pay/payin/create',
    { morderno, amount: String(amount), paycode, callbackurl, clientip, bankcode, realname, phoneno, accountno, redirecturl, userinfo },
    SIGNED_FIELDS.payinCreate,
    signType
  );
}

// 2. Payout Create — POST /pay/payout/create
// Note: On network error or code 500, do NOT reject immediately; query the payout first.
export function createPayout({ morderno, amount, wdcode = 'BANK', branchcode, bankcode, accountname, accountno, callbackurl, clientip, signType }) {
  return postGateway(
    '/pay/payout/create',
    { morderno, amount: String(amount), wdcode, branchcode, bankcode, accountname, accountno, callbackurl, clientip },
    SIGNED_FIELDS.payoutCreate,
    signType
  );
}

// 3. Pay-in Query — POST /pay/payin/query
export function queryPayin({ orderno, morderno, signType }) {
  return postGateway('/pay/payin/query', { orderno, morderno }, SIGNED_FIELDS.payinQuery, signType);
}

// 4. Payout Query — POST /pay/payout/query
export function queryPayout({ orderno, morderno, signType }) {
  return postGateway('/pay/payout/query', { orderno, morderno }, SIGNED_FIELDS.payoutQuery, signType);
}

// 5. Balance Query — POST /pay/account/query
export function queryBalance(signType) {
  return postGateway('/pay/account/query', {}, SIGNED_FIELDS.balanceQuery, signType);
}
`;

export const EXPRESS_ROUTES_MJS_TEMPLATE = `// server.mjs — Express integration routes with webhook verification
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

export const QUICK_USAGE_MJS_TEMPLATE = `// example.mjs — Run a quick Pay-in, Query, and Balance check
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

export const RSA_KEYGEN_TEMPLATE = `# Generate PKCS#8 RSA 2048 key pair for PAYMENT_SIGN_TYPE=RSA
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out merchant_private_pkcs8.pem
openssl rsa -pubout -in merchant_private_pkcs8.pem -out merchant_public.pem

# 1. Paste merchant_public.pem into Portal > User Management > Security > My Public Key
# 2. Copy System Public Key from Portal > Security > System Public Key into PAYMENT_RSA_SYSTEM_PUBLIC_KEY
# 3. Copy merchant_private_pkcs8.pem into PAYMENT_RSA_PRIVATE_KEY (convert newlines to \\n for .env)
`;

export const DOWNLOADABLE_FILES: Record<string, { filename: string; contentType: string; content: string }> = {
  'paymentGateway.mjs': {
    filename: 'paymentGateway.mjs',
    contentType: 'text/javascript; charset=utf-8',
    content: PAYMENT_GATEWAY_MJS_TEMPLATE,
  },
  'server.mjs': {
    filename: 'server.mjs',
    contentType: 'text/javascript; charset=utf-8',
    content: EXPRESS_ROUTES_MJS_TEMPLATE,
  },
  'example.mjs': {
    filename: 'example.mjs',
    contentType: 'text/javascript; charset=utf-8',
    content: QUICK_USAGE_MJS_TEMPLATE,
  },
  'env.example': {
    filename: '.env.example',
    contentType: 'text/plain; charset=utf-8',
    content: ENV_TEMPLATE,
  },
};
