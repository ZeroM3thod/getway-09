import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  BANK_CODES,
  ENDPOINTS,
  PAYOUT_CODES,
  PAY_CODES,
  RESPONSE_CODES,
  SIGNED_FIELDS,
} from '../shared/gatewayReference.ts';

const SIGNED_MATRIX: { name: string; endpoint: string; signed: readonly string[]; unsigned: string }[] = [
  {
    name: 'Pay-in Create',
    endpoint: ENDPOINTS.payinCreate,
    signed: SIGNED_FIELDS.payinCreate,
    unsigned: 'bankcode, realname, phoneno, accountno, redirecturl, userinfo, signType, sign',
  },
  {
    name: 'Pay-in Callback',
    endpoint: 'Your callbackurl',
    signed: SIGNED_FIELDS.payinCallback,
    unsigned: 'sign',
  },
  {
    name: 'Payout Create',
    endpoint: ENDPOINTS.payoutCreate,
    signed: SIGNED_FIELDS.payoutCreate,
    unsigned: 'branchcode, signType, sign',
  },
  {
    name: 'Payout Callback',
    endpoint: 'Your callbackurl',
    signed: SIGNED_FIELDS.payoutCallback,
    unsigned: 'message, sign',
  },
  {
    name: 'Pay-in Query',
    endpoint: ENDPOINTS.payinQuery,
    signed: SIGNED_FIELDS.payinQuery,
    unsigned: 'signType, sign (provide orderno or morderno)',
  },
  {
    name: 'Payout Query',
    endpoint: ENDPOINTS.payoutQuery,
    signed: SIGNED_FIELDS.payoutQuery,
    unsigned: 'signType, sign (provide orderno or morderno)',
  },
  {
    name: 'Balance Query',
    endpoint: ENDPOINTS.balanceQuery,
    signed: SIGNED_FIELDS.balanceQuery,
    unsigned: 'signType, sign',
  },
];

export function ReferenceView() {
  const [codeFilter, setCodeFilter] = useState('');

  const filteredCodes = useMemo(() => {
    const q = codeFilter.trim().toLowerCase();
    if (!q) return RESPONSE_CODES;
    return RESPONSE_CODES.filter(
      (item) =>
        String(item.code).includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.note?.toLowerCase().includes(q) ?? false)
    );
  }, [codeFilter]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          API Reference &amp; Codes
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          Exact signing field rules, payment channel codes, and status codes from the gateway specification. All requests use HTTPS POST with UTF-8 JSON bodies.
        </p>
      </div>

      {/* Signing rules summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 font-mono">MD5</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sort signed fields in ascending ASCII order, join as <code className="font-mono text-slate-800">k=v&amp;...</code>, append <code className="font-mono text-slate-800">&amp;key=SECRET</code>, compute MD5 digest, lowercase hex. Default when <code className="font-mono text-slate-800">signType</code> is omitted.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 font-mono">SHA256</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Calculate <code className="font-mono text-slate-800">HMAC-SHA256</code> over the sorted QueryString using the signing key, then Base64-encode the digest. Do not append <code className="font-mono text-slate-800">&amp;key=</code>.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 font-mono">RSA</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            PKCS#8 RSA-2048 with <code className="font-mono text-slate-800">SHA256withRSA</code>, Base64-encoded. Do not append <code className="font-mono text-slate-800">&amp;key=</code>. Verify callbacks with the portal System Public Key.
          </p>
        </div>
      </div>

      {/* Signed fields matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Signing Field Matrix</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2.5 px-4 font-medium">API</th>
                <th className="py-2.5 px-4 font-medium">Path</th>
                <th className="py-2.5 px-4 font-medium">Signed Fields</th>
                <th className="py-2.5 px-4 font-medium">Excluded from Signature</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SIGNED_MATRIX.map((row) => (
                <tr key={row.name} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{row.name}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{row.endpoint}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-800">{row.signed.join(', ')}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">{row.unsigned}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Appendix 7.1, 7.2, 7.3 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">7.1 Bank Codes</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2 px-4 font-medium">bankcode</th>
                <th className="py-2 px-4 font-medium">Name</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {BANK_CODES.map((b) => (
                <tr key={b.code} className="hover:bg-slate-50/60">
                  <td className="py-2 px-4 font-mono text-slate-900">{b.code}</td>
                  <td className="py-2 px-4 text-slate-600">{b.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">7.2 Pay Codes</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2 px-4 font-medium">paycode</th>
                <th className="py-2 px-4 font-medium">Name</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PAY_CODES.map((p) => (
                <tr key={p.code} className="hover:bg-slate-50/60">
                  <td className="py-2 px-4 font-mono text-slate-900">{p.code}</td>
                  <td className="py-2 px-4 text-slate-600">{p.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">7.3 Payout Codes</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2 px-4 font-medium">wdcode</th>
                <th className="py-2 px-4 font-medium">Name</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PAYOUT_CODES.map((w) => (
                <tr key={w.code} className="hover:bg-slate-50/60">
                  <td className="py-2 px-4 font-mono text-slate-900">{w.code}</td>
                  <td className="py-2 px-4 text-slate-600">{w.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div>Pay-in callback status: 1 Success · 2 Failed</div>
            <div>Payout status: 3 Success · 4 Failed · Other Processing</div>
            <div>Account status: 0 Enabled · 1 Disabled</div>
          </div>
        </div>
      </div>

      {/* Appendix 7.4 Response Codes */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">7.4 Response &amp; Error Codes</h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={codeFilter}
              onChange={(e) => setCodeFilter(e.target.value)}
              placeholder="Filter by code or text"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2 px-4 font-medium w-24">Code</th>
                <th className="py-2 px-4 font-medium w-56">Description</th>
                <th className="py-2 px-4 font-medium">Handling Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCodes.map((entry) => (
                <tr key={entry.code} className="hover:bg-slate-50/60">
                  <td
                    className={`py-2 px-4 font-mono tabular-nums font-semibold ${
                      entry.code === 200 ? 'text-emerald-700' : 'text-slate-900'
                    }`}
                  >
                    {entry.code}
                  </td>
                  <td className="py-2 px-4 text-slate-700">{entry.description}</td>
                  <td className="py-2 px-4 text-slate-500">{entry.note || '—'}</td>
                </tr>
              ))}
              {filteredCodes.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 px-4 text-center text-slate-500">
                    No matching response codes.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
