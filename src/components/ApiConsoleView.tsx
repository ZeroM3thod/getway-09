import { useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react';
import {
  BANK_CODES,
  PAYOUT_CODES,
  PAY_CODES,
  SIGN_TYPES,
  getErrorDescription,
  type ApiExecutionResult,
  type GatewayConfigStatus,
  type SignType,
} from '../shared/gatewayReference.ts';

export type ConsoleEndpoint =
  | 'payin-create'
  | 'payout-create'
  | 'payin-query'
  | 'payout-query'
  | 'balance';

interface ApiConsoleViewProps {
  activeEndpoint: ConsoleEndpoint;
  onSelectEndpoint: (endpoint: ConsoleEndpoint) => void;
  configStatus: GatewayConfigStatus | null;
  onRefreshConfig: () => void;
}

const ENDPOINT_TABS: { id: ConsoleEndpoint; label: string }[] = [
  { id: 'payin-create', label: 'Pay-in Create' },
  { id: 'payout-create', label: 'Payout Create' },
  { id: 'payin-query', label: 'Pay-in Query' },
  { id: 'payout-query', label: 'Payout Query' },
  { id: 'balance', label: 'Balance' },
];

function generateOrderNo(prefix: string): string {
  return `${prefix}${Date.now()}`;
}

export function ApiConsoleView({
  activeEndpoint,
  onSelectEndpoint,
  configStatus,
  onRefreshConfig,
}: ApiConsoleViewProps) {
  const [signType, setSignType] = useState<SignType>(configStatus?.signType ?? 'MD5');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ApiExecutionResult<Record<string, unknown>> | null>(null);

  // Pay-in Create fields
  const [payinMorderno, setPayinMorderno] = useState(() => generateOrderNo('ORD'));
  const [payinAmount, setPayinAmount] = useState('100.00');
  const [payinPaycode, setPayinPaycode] = useState('bdt_bkash');
  const [payinBankcode, setPayinBankcode] = useState('');
  const [payinCallbackUrl, setPayinCallbackUrl] = useState('');
  const [payinRedirectUrl, setPayinRedirectUrl] = useState('');
  const [payinRealname, setPayinRealname] = useState('');
  const [payinPhoneno, setPayinPhoneno] = useState('');
  const [payinAccountno, setPayinAccountno] = useState('');
  const [payinClientIp, setPayinClientIp] = useState('');
  const [payinUserinfo, setPayinUserinfo] = useState('');

  // Payout Create fields
  const [payoutMorderno, setPayoutMorderno] = useState(() => generateOrderNo('WD'));
  const [payoutAmount, setPayoutAmount] = useState('100.00');
  const [payoutWdcode, setPayoutWdcode] = useState('BANK');
  const [payoutBankcode, setPayoutBankcode] = useState('BDT_NAGAD');
  const [payoutBranchcode, setPayoutBranchcode] = useState('');
  const [payoutAccountname, setPayoutAccountname] = useState('');
  const [payoutAccountno, setPayoutAccountno] = useState('');
  const [payoutCallbackUrl, setPayoutCallbackUrl] = useState('');
  const [payoutClientIp, setPayoutClientIp] = useState('');

  // Query fields
  const [queryOrderno, setQueryOrderno] = useState('');
  const [queryMorderno, setQueryMorderno] = useState('');

  const handleTabChange = (next: ConsoleEndpoint) => {
    onSelectEndpoint(next);
    setResult(null);
  };

  const executeRequest = async (path: string, body: Record<string, unknown>) => {
    setLoading(true);
    setResult(null);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, signType }),
      });
      const data = (await response.json()) as ApiExecutionResult<Record<string, unknown>>;
      setResult(data);
    } catch (err) {
      setResult({
        ok: false,
        httpStatus: 0,
        endpoint: path,
        signType,
        signingString: '',
        requestPayload: {},
        response: null,
        error: err instanceof Error ? err.message : 'Unable to reach server route.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (activeEndpoint === 'payin-create') {
      void executeRequest('/api/payment/payin', {
        morderno: payinMorderno,
        amount: payinAmount,
        paycode: payinPaycode,
        bankcode: payinBankcode,
        callbackurl: payinCallbackUrl,
        redirecturl: payinRedirectUrl,
        realname: payinRealname,
        phoneno: payinPhoneno,
        accountno: payinAccountno,
        clientip: payinClientIp,
        userinfo: payinUserinfo,
      });
    } else if (activeEndpoint === 'payout-create') {
      void executeRequest('/api/payment/payout', {
        morderno: payoutMorderno,
        amount: payoutAmount,
        wdcode: payoutWdcode,
        bankcode: payoutBankcode,
        branchcode: payoutBranchcode,
        accountname: payoutAccountname,
        accountno: payoutAccountno,
        callbackurl: payoutCallbackUrl,
        clientip: payoutClientIp,
      });
    } else if (activeEndpoint === 'payin-query') {
      void executeRequest('/api/payment/payin/query', {
        orderno: queryOrderno,
        morderno: queryMorderno,
      });
    } else if (activeEndpoint === 'payout-query') {
      void executeRequest('/api/payment/payout/query', {
        orderno: queryOrderno,
        morderno: queryMorderno,
      });
    } else {
      void executeRequest('/api/payment/balance', {});
    }
  };

  const responseData = result?.response as { code?: number; msg?: string; data?: Record<string, unknown> } | null;
  const returnedOrderNo =
    responseData?.data && typeof responseData.data.orderno === 'string'
      ? responseData.data.orderno
      : null;

  const jumpToQueryWithOrder = (target: 'payin-query' | 'payout-query', orderNo: string) => {
    setQueryOrderno(orderNo);
    setQueryMorderno('');
    handleTabChange(target);
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:border-teal-600';
  const labelClass = 'block text-xs font-medium text-slate-700 mb-1.5';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            API Console
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Execute signed HTTPS requests through your Express server routes using the credentials stored in <span className="font-mono text-slate-800">.env</span>. Secrets never leave the server.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshConfig}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Recheck .env
        </button>
      </div>

      {configStatus && !configStatus.configured ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-900 space-y-1">
          <div className="font-medium">Server credentials incomplete</div>
          <p className="text-xs text-amber-800 leading-relaxed">
            Configure <span className="font-mono font-semibold">{configStatus.missingFields.join(', ')}</span> in your environment secrets or <span className="font-mono">.env</span> file, then click Recheck .env before sending live requests.
          </p>
        </div>
      ) : null}

      {/* Endpoint tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {ENDPOINT_TABS.map((tab) => {
          const active = activeEndpoint === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                active
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Request Form */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {ENDPOINT_TABS.find((t) => t.id === activeEndpoint)?.label}
              </h2>
              <div className="text-xs text-slate-500 font-mono mt-0.5">
                POST{' '}
                {activeEndpoint === 'payin-create'
                  ? '/pay/payin/create'
                  : activeEndpoint === 'payout-create'
                    ? '/pay/payout/create'
                    : activeEndpoint === 'payin-query'
                      ? '/pay/payin/query'
                      : activeEndpoint === 'payout-query'
                        ? '/pay/payout/query'
                        : '/pay/account/query'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="console-sign-type" className="text-xs text-slate-500">
                signType
              </label>
              <select
                id="console-sign-type"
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

          {activeEndpoint === 'payin-create' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="payin-morderno" className="text-xs font-medium text-slate-700">
                    morderno *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPayinMorderno(generateOrderNo('ORD'))}
                    className="text-xs text-teal-700 hover:underline cursor-pointer"
                  >
                    Generate
                  </button>
                </div>
                <input
                  id="payin-morderno"
                  required
                  value={payinMorderno}
                  onChange={(e) => setPayinMorderno(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payin-amount" className={labelClass}>
                  amount * (up to 2 decimals)
                </label>
                <input
                  id="payin-amount"
                  required
                  value={payinAmount}
                  onChange={(e) => setPayinAmount(e.target.value)}
                  placeholder="100.00"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="payin-paycode" className={labelClass}>
                  paycode *
                </label>
                <select
                  id="payin-paycode"
                  value={payinPaycode}
                  onChange={(e) => setPayinPaycode(e.target.value)}
                  className={`${inputClass} font-mono`}
                >
                  {PAY_CODES.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} ({p.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="payin-bankcode" className={labelClass}>
                  bankcode (optional)
                </label>
                <select
                  id="payin-bankcode"
                  value={payinBankcode}
                  onChange={(e) => setPayinBankcode(e.target.value)}
                  className={`${inputClass} font-mono`}
                >
                  <option value="">None</option>
                  {BANK_CODES.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="payin-callback" className={labelClass}>
                  callbackurl (defaults to server /api/callbacks/payin)
                </label>
                <input
                  id="payin-callback"
                  type="url"
                  value={payinCallbackUrl}
                  onChange={(e) => setPayinCallbackUrl(e.target.value)}
                  placeholder={
                    configStatus?.callbackBaseUrl
                      ? `${configStatus.callbackBaseUrl}/api/callbacks/payin`
                      : 'https://your-domain.com/api/callbacks/payin'
                  }
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>

              <div>
                <label htmlFor="payin-clientip" className={labelClass}>
                  clientip (auto-detected if blank)
                </label>
                <input
                  id="payin-clientip"
                  value={payinClientIp}
                  onChange={(e) => setPayinClientIp(e.target.value)}
                  placeholder="Use real payer IP"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payin-redirect" className={labelClass}>
                  redirecturl (optional)
                </label>
                <input
                  id="payin-redirect"
                  type="url"
                  value={payinRedirectUrl}
                  onChange={(e) => setPayinRedirectUrl(e.target.value)}
                  placeholder="https://your-domain.com/thanks"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>

              <div>
                <label htmlFor="payin-realname" className={labelClass}>
                  realname (optional)
                </label>
                <input
                  id="payin-realname"
                  value={payinRealname}
                  onChange={(e) => setPayinRealname(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="payin-phoneno" className={labelClass}>
                  phoneno (optional)
                </label>
                <input
                  id="payin-phoneno"
                  value={payinPhoneno}
                  onChange={(e) => setPayinPhoneno(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payin-accountno" className={labelClass}>
                  accountno (optional)
                </label>
                <input
                  id="payin-accountno"
                  value={payinAccountno}
                  onChange={(e) => setPayinAccountno(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payin-userinfo" className={labelClass}>
                  userinfo (optional)
                </label>
                <input
                  id="payin-userinfo"
                  value={payinUserinfo}
                  onChange={(e) => setPayinUserinfo(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          )}

          {activeEndpoint === 'payout-create' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="payout-morderno" className="text-xs font-medium text-slate-700">
                    morderno *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPayoutMorderno(generateOrderNo('WD'))}
                    className="text-xs text-teal-700 hover:underline cursor-pointer"
                  >
                    Generate
                  </button>
                </div>
                <input
                  id="payout-morderno"
                  required
                  value={payoutMorderno}
                  onChange={(e) => setPayoutMorderno(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payout-amount" className={labelClass}>
                  amount * (up to 2 decimals)
                </label>
                <input
                  id="payout-amount"
                  required
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="payout-wdcode" className={labelClass}>
                  wdcode *
                </label>
                <select
                  id="payout-wdcode"
                  value={payoutWdcode}
                  onChange={(e) => setPayoutWdcode(e.target.value)}
                  className={`${inputClass} font-mono`}
                >
                  {PAYOUT_CODES.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} ({w.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="payout-bankcode" className={labelClass}>
                  bankcode *
                </label>
                <select
                  id="payout-bankcode"
                  value={payoutBankcode}
                  onChange={(e) => setPayoutBankcode(e.target.value)}
                  className={`${inputClass} font-mono`}
                >
                  {BANK_CODES.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code} ({b.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="payout-accountname" className={labelClass}>
                  accountname *
                </label>
                <input
                  id="payout-accountname"
                  required
                  value={payoutAccountname}
                  onChange={(e) => setPayoutAccountname(e.target.value)}
                  placeholder="Recipient full name"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="payout-accountno" className={labelClass}>
                  accountno *
                </label>
                <input
                  id="payout-accountno"
                  required
                  value={payoutAccountno}
                  onChange={(e) => setPayoutAccountno(e.target.value)}
                  placeholder="Recipient account / wallet number"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payout-branchcode" className={labelClass}>
                  branchcode (optional)
                </label>
                <input
                  id="payout-branchcode"
                  value={payoutBranchcode}
                  onChange={(e) => setPayoutBranchcode(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="payout-clientip" className={labelClass}>
                  clientip (auto-detected if blank)
                </label>
                <input
                  id="payout-clientip"
                  value={payoutClientIp}
                  onChange={(e) => setPayoutClientIp(e.target.value)}
                  placeholder="Use real client IP"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="payout-callback" className={labelClass}>
                  callbackurl (defaults to server /api/callbacks/payout)
                </label>
                <input
                  id="payout-callback"
                  type="url"
                  value={payoutCallbackUrl}
                  onChange={(e) => setPayoutCallbackUrl(e.target.value)}
                  placeholder={
                    configStatus?.callbackBaseUrl
                      ? `${configStatus.callbackBaseUrl}/api/callbacks/payout`
                      : 'https://your-domain.com/api/callbacks/payout'
                  }
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>

              <div className="sm:col-span-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                On network errors or code <span className="font-mono tabular-nums">500</span>, do not reject a payout immediately. Query the payout status first to confirm whether it was created.
              </div>
            </div>
          )}

          {(activeEndpoint === 'payin-query' || activeEndpoint === 'payout-query') && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600">
                Provide either the platform <span className="font-mono">orderno</span> or your merchant <span className="font-mono">morderno</span>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="query-orderno" className={labelClass}>
                    orderno (platform order no.)
                  </label>
                  <input
                    id="query-orderno"
                    value={queryOrderno}
                    onChange={(e) => setQueryOrderno(e.target.value)}
                    placeholder="P260811002832789090"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="query-morderno" className={labelClass}>
                    morderno (merchant order no.)
                  </label>
                  <input
                    id="query-morderno"
                    value={queryMorderno}
                    onChange={(e) => setQueryMorderno(e.target.value)}
                    placeholder="ORD1790623019721"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
            </div>
          )}

          {activeEndpoint === 'balance' && (
            <p className="text-sm text-slate-600 leading-relaxed">
              Queries the configured merchant account balance (<span className="font-mono">balance</span> and available <span className="font-mono">d0balance</span>) and enabled/disabled status using <span className="font-mono">PAYMENT_MERCHANT_NO</span> from <span className="font-mono">.env</span>.
            </p>
          )}

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Sending request
                </>
              ) : (
                'Send signed request'
              )}
            </button>
          </div>
        </form>

        {/* Response Inspector */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">Response &amp; Signature Trace</h2>
            {result ? (
              <span
                className={`text-xs font-medium ${
                  result.ok ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {result.ok ? 'Success' : 'Failed'}
                {typeof responseData?.code === 'number'
                  ? ` · Code ${responseData.code} (${getErrorDescription(responseData.code)})`
                  : result.httpStatus
                    ? ` · HTTP ${result.httpStatus}`
                    : ''}
              </span>
            ) : null}
          </div>

          {!result && !loading ? (
            <div className="p-8 text-center space-y-1.5">
              <div className="text-sm font-medium text-slate-700">No request sent yet</div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Submit the form to inspect the canonical signing string, signed JSON payload, and gateway response.
              </p>
            </div>
          ) : null}

          {loading ? (
            <div className="p-6 space-y-3">
              <div className="h-4 bg-slate-100 rounded w-1/3" />
              <div className="h-20 bg-slate-100 rounded w-full" />
              <div className="h-28 bg-slate-100 rounded w-full" />
            </div>
          ) : null}

          {result && !loading ? (
            <div className="p-4 space-y-4">
              {result.error ? (
                <div className="bg-rose-50 border border-rose-200 rounded-md px-3 py-2 text-xs text-rose-800">
                  {result.error}
                </div>
              ) : null}

              {result.advisory ? (
                <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-900">
                  {result.advisory}
                </div>
              ) : null}

              {returnedOrderNo &&
              (activeEndpoint === 'payin-create' || activeEndpoint === 'payout-create') ? (
                <div className="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
                  <div className="text-xs text-emerald-900">
                    Created order <span className="font-mono font-semibold">{returnedOrderNo}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      jumpToQueryWithOrder(
                        activeEndpoint === 'payin-create' ? 'payin-query' : 'payout-query',
                        returnedOrderNo
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Query order
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {result.signingString ? (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-600">
                    Canonical Signing String ({result.signType})
                  </div>
                  <div className="p-3 bg-slate-950 text-slate-200 rounded-md text-xs font-mono break-all leading-relaxed">
                    {result.signingString}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-600">Signed Request Body</div>
                <pre className="p-3 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-52">
                  {JSON.stringify(result.requestPayload, null, 2)}
                </pre>
              </div>

              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-600">Gateway Response</div>
                <pre className="p-3 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-64">
                  {result.response ? JSON.stringify(result.response, null, 2) : 'No JSON response body'}
                </pre>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
