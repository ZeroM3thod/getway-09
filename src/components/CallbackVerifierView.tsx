import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  SIGN_TYPES,
  type GatewayConfigStatus,
  type ReceivedCallbackEntry,
  type SignType,
} from '../shared/gatewayReference.ts';

const SAMPLE_PAYIN_CALLBACK = JSON.stringify(
  {
    amount: '200000.00',
    fee: '1400.00',
    merchantno: 'U260118153332656044',
    morderno: 'AW8PD2518501',
    orderno: 'P260807173022289064',
    paycode: 'transfer',
    sign: '0d3381b29e95b0617bcfd4c86361fc7c',
    status: 1,
    timestamp: 1786095090486,
  },
  null,
  2
);

const SAMPLE_PAYOUT_CALLBACK = JSON.stringify(
  {
    accountname: '4RPLK',
    accountno: 'gioMVngN',
    amount: '100',
    bankcode: 'THB_SCB',
    branchcode: 'THB_SCB',
    fee: '2.80',
    merchantno: 'U251111110066088888',
    message: 'Channel not configured',
    morderno: '599952',
    orderno: 'W260811200627621028',
    sign: '38abe718816884909641f5b634aefa79',
    status: 4,
    timestamp: 1786449987686,
  },
  null,
  2
);

interface VerificationResult {
  verified: boolean;
  kind: 'payin' | 'payout';
  signType: SignType;
  signingString: string;
  reason?: string;
}

interface CallbackVerifierViewProps {
  configStatus: GatewayConfigStatus | null;
}

export function CallbackVerifierView({ configStatus }: CallbackVerifierViewProps) {
  const [subTab, setSubTab] = useState<'inbox' | 'verify'>('inbox');
  const [kind, setKind] = useState<'payin' | 'payout'>('payin');
  const [signType, setSignType] = useState<SignType>(configStatus?.signType ?? 'MD5');
  const [jsonText, setJsonText] = useState(SAMPLE_PAYIN_CALLBACK);
  const [parseError, setParseError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);

  const [inbox, setInbox] = useState<ReceivedCallbackEntry[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(false);

  const loadInbox = async () => {
    setLoadingInbox(true);
    try {
      const res = await fetch('/api/callbacks/recent', { credentials: 'same-origin' });
      const data = (await res.json()) as { callbacks: ReceivedCallbackEntry[] };
      setInbox(Array.isArray(data.callbacks) ? data.callbacks : []);
    } catch {
      setInbox([]);
    } finally {
      setLoadingInbox(false);
    }
  };

  useEffect(() => {
    if (subTab === 'inbox') {
      void loadInbox();
    }
  }, [subTab]);

  const handleClearInbox = async () => {
    await fetch('/api/wallet/callbacks', {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'wallet-app' },
      credentials: 'same-origin',
    });
    setInbox([]);
  };

  const handleLoadSample = (nextKind: 'payin' | 'payout') => {
    setKind(nextKind);
    setJsonText(nextKind === 'payin' ? SAMPLE_PAYIN_CALLBACK : SAMPLE_PAYOUT_CALLBACK);
    setParseError(null);
    setResult(null);
  };

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault();
    setParseError(null);
    setResult(null);

    let parsed: Record<string, unknown>;
    try {
      const candidate = JSON.parse(jsonText);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        setParseError('Payload must be a JSON object.');
        return;
      }
      parsed = candidate as Record<string, unknown>;
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid JSON.');
      return;
    }

    setVerifying(true);
    try {
      const res = await fetch('/api/payment/verify-callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, signType, payload: parsed }),
      });
      const data = (await res.json()) as VerificationResult;
      setResult(data);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setVerifying(false);
    }
  };

  const payinWebhookUrl = configStatus?.callbackBaseUrl
    ? `${configStatus.callbackBaseUrl}/api/callbacks/payin`
    : `${window.location.origin}/api/callbacks/payin`;
  const payoutWebhookUrl = configStatus?.callbackBaseUrl
    ? `${configStatus.callbackBaseUrl}/api/callbacks/payout`
    : `${window.location.origin}/api/callbacks/payout`;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Callbacks &amp; Signature Verifier
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          View verified Pay-in and Payout webhooks matched to this browser&apos;s wallet, including auto-credit and duplicate protection status, or manually test any callback JSON signature.
        </p>
      </div>

      {/* Endpoint URLs */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-xs text-slate-500">Pay-in Callback URL (auto-credits balance)</div>
          <div className="text-xs font-mono text-slate-900 truncate">{payinWebhookUrl}</div>
        </div>
        <div className="space-y-1 min-w-0">
          <div className="text-xs text-slate-500">Payout Callback URL (updates payout status)</div>
          <div className="text-xs font-mono text-slate-900 truncate">{payoutWebhookUrl}</div>
        </div>
      </div>

      {/* Mode switch */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setSubTab('inbox')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'inbox'
              ? 'bg-white text-slate-900 border border-slate-200'
              : 'text-slate-600 hover:text-slate-900 border border-transparent'
          }`}
        >
          Received Webhooks
        </button>
        <button
          type="button"
          onClick={() => setSubTab('verify')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'verify'
              ? 'bg-white text-slate-900 border border-slate-200'
              : 'text-slate-600 hover:text-slate-900 border border-transparent'
          }`}
        >
          Verify JSON Payload
        </button>
      </div>

      {subTab === 'verify' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleVerify}
            className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleLoadSample('payin')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    kind === 'payin'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Pay-in Callback
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadSample('payout')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    kind === 'payout'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Payout Callback
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="verify-sign-type" className="text-xs text-slate-500">
                  Method
                </label>
                <select
                  id="verify-sign-type"
                  value={signType}
                  onChange={(e) => setSignType(e.target.value as SignType)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                >
                  {SIGN_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="callback-json-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                Callback JSON Payload
              </label>
              <textarea
                id="callback-json-input"
                rows={13}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                className="w-full p-3 font-mono text-xs bg-slate-950 text-slate-100 rounded-md border border-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                spellCheck={false}
              />
            </div>

            {parseError ? (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                {parseError}
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {kind === 'payin'
                  ? 'Signed: merchantno, orderno, morderno, paycode, amount, fee, timestamp, status'
                  : 'Signed: merchantno, orderno, morderno, branchcode, bankcode, accountname, accountno, amount, fee, status, timestamp'}
              </span>
              <button
                type="submit"
                disabled={verifying}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1"
              >
                {verifying ? 'Verifying...' : 'Verify signature'}
              </button>
            </div>
          </form>

          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
              <h2 className="text-sm font-semibold text-slate-900">Verification Result</h2>
            </div>
            <div className="p-4 space-y-4">
              {!result ? (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Paste any callback JSON payload and click Verify signature to check it against the signing key configured in your server <span className="font-mono">.env</span>.
                </p>
              ) : (
                <>
                  <div
                    className={`rounded-md border px-3 py-2.5 text-sm font-medium ${
                      result.verified
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    {result.verified ? 'Signature verified' : 'Signature invalid'}
                    {result.reason ? (
                      <div className="text-xs font-normal mt-1">{result.reason}</div>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-slate-600">
                      Canonical Signing String ({result.signType})
                    </div>
                    <div className="p-3 bg-slate-950 text-slate-200 rounded-md text-xs font-mono break-all leading-relaxed">
                      {result.signingString || '(empty)'}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {result.kind === 'payin'
                      ? 'Reminder: The actual paid amount in a Pay-in callback may differ from the original order amount. Our callback handler validates and credits the exact verified amount once.'
                      : 'Reminder: The "message" field is excluded from Payout callback signature calculation.'}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">
              Webhooks for This Browser Wallet
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadInbox()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => void handleClearInbox()}
                disabled={inbox.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>

          {loadingInbox ? (
            <div className="p-6 text-xs text-slate-500">Loading webhook log...</div>
          ) : inbox.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <div className="text-sm font-medium text-slate-700">No callbacks received for this wallet yet</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Incoming POST requests to <span className="font-mono">/api/callbacks/payin</span> and <span className="font-mono">/api/callbacks/payout</span> matching your orders appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {inbox.map((entry) => (
                <div key={entry.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-600">
                      <span className="font-semibold text-slate-900">
                        {entry.kind === 'payin' ? 'Pay-in' : 'Payout'}
                      </span>
                      {entry.morderno ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-800">{entry.morderno}</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{entry.signType}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          entry.verified
                            ? 'text-emerald-700 font-medium'
                            : 'text-rose-700 font-medium'
                        }
                      >
                        {entry.verified
                          ? 'Verified'
                          : `Invalid (${entry.reason || 'signature mismatch'})`}
                      </span>
                      {entry.credited ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-teal-700 font-medium">Balance credited</span>
                        </>
                      ) : entry.duplicate ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">Duplicate ignored</span>
                        </>
                      ) : null}
                    </div>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {new Date(entry.receivedAt).toLocaleString()}
                    </span>
                  </div>
                  <pre className="p-3 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto">
                    {JSON.stringify(entry.payload, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
