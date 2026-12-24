export type SignType = 'MD5' | 'SHA256' | 'RSA';

export const SIGN_TYPES: readonly SignType[] = ['MD5', 'SHA256', 'RSA'];

export const DEFAULT_API_BASE_URL = 'https://xsapi.aeeapi.com';

export const ENDPOINTS = {
  payinCreate: '/pay/payin/create',
  payoutCreate: '/pay/payout/create',
  payinQuery: '/pay/payin/query',
  payoutQuery: '/pay/payout/query',
  balanceQuery: '/pay/account/query',
} as const;

export const SIGNED_FIELDS = {
  payinCreate: [
    'merchantno',
    'morderno',
    'amount',
    'paycode',
    'timestamp',
    'callbackurl',
    'clientip',
  ] as const,
  payinCallback: [
    'merchantno',
    'orderno',
    'morderno',
    'paycode',
    'amount',
    'fee',
    'timestamp',
    'status',
  ] as const,
  payoutCreate: [
    'merchantno',
    'morderno',
    'amount',
    'wdcode',
    'bankcode',
    'accountname',
    'accountno',
    'callbackurl',
    'timestamp',
    'clientip',
  ] as const,
  payoutCallback: [
    'merchantno',
    'orderno',
    'morderno',
    'branchcode',
    'bankcode',
    'accountname',
    'accountno',
    'amount',
    'fee',
    'status',
    'timestamp',
  ] as const,
  payinQuery: ['merchantno', 'orderno', 'morderno', 'timestamp'] as const,
  payoutQuery: ['merchantno', 'orderno', 'morderno', 'timestamp'] as const,
  balanceQuery: ['merchantno', 'timestamp'] as const,
} as const;

export const BANK_CODES = [
  { code: 'BDT_NAGAD', name: 'NAGAD' },
  { code: 'BDT_BKASH', name: 'BKASH' },
  { code: 'BDT_ROCKET', name: 'ROCKET' },
  { code: 'BDT_UPAY', name: 'UPAY' },
] as const;

export const PAY_CODES = [
  { code: 'qrcode', name: 'qrcode' },
  { code: 'transfer', name: 'transfer' },
  { code: 'ewallet', name: 'e-wallet' },
  { code: 'bdt_upay', name: 'upay' },
  { code: 'bdt_nagad', name: 'nagad' },
  { code: 'bdt_bkash', name: 'bkash' },
  { code: 'bdt_rocket', name: 'rocket' },
] as const;

export const PAYOUT_CODES = [{ code: 'BANK', name: 'Bank' }] as const;

export const RESPONSE_CODES: readonly { code: number; description: string; note?: string }[] = [
  { code: 200, description: 'success' },
  { code: 401, description: 'unauthorized' },
  { code: 403, description: 'forbidden' },
  {
    code: 500,
    description: 'unknown error',
    note: 'For Payout requests, do not reject immediately. Query the payout first to confirm whether it was created.',
  },
  { code: 501, description: 'merchant missing' },
  { code: 502, description: 'API unset' },
  { code: 503, description: 'low balance' },
  { code: 504, description: 'IP not whitelisted' },
  { code: 505, description: 'too many requests' },
  { code: 506, description: 'order number exists' },
  { code: 507, description: 'client IP not blacklisted' },
  { code: 508, description: 'bank code missing' },
  { code: 509, description: 'channel unconfigured' },
  { code: 511, description: 'invalid merchant rate' },
  { code: 512, description: 'channel is closed' },
  { code: 513, description: 'pay code missing' },
  { code: 514, description: 'data missing' },
  { code: 515, description: 'data error' },
  { code: 516, description: 'signature error' },
  { code: 517, description: 'parameter error' },
];

export const PAYIN_CALLBACK_STATUS_LABELS: Record<number, string> = {
  1: 'Success',
  2: 'Failed',
};

export const PAYOUT_STATUS_LABELS: Record<number, string> = {
  3: 'Success',
  4: 'Failed',
};

export const ACCOUNT_STATUS_LABELS: Record<number, string> = {
  0: 'Enabled',
  1: 'Disabled',
};

export interface GatewayConfigStatus {
  configured: boolean;
  hasBaseUrl: boolean;
  hasMerchantNo: boolean;
  hasSigningKey: boolean;
  hasRsaPrivateKey: boolean;
  hasRsaSystemPublicKey: boolean;
  baseUrl: string;
  merchantNoMasked: string | null;
  signType: SignType;
  callbackBaseUrl: string;
  missingFields: string[];
}

export interface ApiExecutionResult<T = unknown> {
  ok: boolean;
  httpStatus: number;
  endpoint: string;
  signType: SignType;
  signingString: string;
  requestPayload: Record<string, string>;
  response: T | null;
  error?: string;
  advisory?: string;
}

export interface ReceivedCallbackEntry {
  id: string;
  kind: 'payin' | 'payout';
  walletId?: string;
  morderno?: string;
  orderno?: string;
  receivedAt: string;
  verified: boolean;
  credited?: boolean;
  duplicate?: boolean;
  signType: SignType;
  reason?: string;
  payload: Record<string, unknown>;
}

export type TransactionKind = 'deposit' | 'payout';

export type TransactionStatus = 'pending' | 'processing' | 'success' | 'failed';

export interface WalletTransaction {
  morderno: string;
  orderno?: string;
  walletId: string;
  kind: TransactionKind;
  status: TransactionStatus;
  gatewayStatus?: number;
  requestedAmount: string;
  actualAmount?: string;
  fee?: string;
  paycode?: string;
  wdcode?: string;
  bankcode?: string;
  branchcode?: string;
  accountname?: string;
  accountno?: string;
  payurl?: string;
  qrcode?: string;
  bankname?: string;
  receivingAccount?: string;
  receivingName?: string;
  message?: string;
  credited: boolean;
  callbackVerified: boolean;
  callbackReceivedAt?: string;
  needsReconcile?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WalletSummary {
  walletId: string;
  walletShortId: string;
  balance: string;
  balanceCents: number;
  totalDeposited: string;
  totalPayoutsSucceeded: string;
  pendingCount: number;
  createdAt: string;
  updatedAt: string;
  transactions: WalletTransaction[];
  callbacks: ReceivedCallbackEntry[];
}

export function getErrorDescription(code: number | undefined): string {
  if (typeof code !== 'number') return 'Unknown response code';
  return RESPONSE_CODES.find((entry) => entry.code === code)?.description ?? `Code ${code}`;
}
