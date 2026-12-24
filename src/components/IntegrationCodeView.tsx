import { useState } from 'react';
import { CodeBlock } from './CodeBlock.tsx';
import type { GatewayConfigStatus } from '../shared/gatewayReference.ts';
import {
  ENV_TEMPLATE,
  EXPRESS_ROUTES_MJS_TEMPLATE,
  PAYMENT_GATEWAY_MJS_TEMPLATE,
  QUICK_USAGE_MJS_TEMPLATE,
  RSA_KEYGEN_TEMPLATE,
} from '../../server/codeTemplates.ts';

type CodeTab = 'sdk' | 'express' | 'example' | 'env' | 'rsa';

interface IntegrationCodeViewProps {
  configStatus: GatewayConfigStatus | null;
}

const TABS: { id: CodeTab; label: string }[] = [
  { id: 'sdk', label: 'paymentGateway.mjs' },
  { id: 'express', label: 'server.mjs' },
  { id: 'example', label: 'example.mjs' },
  { id: 'env', label: '.env' },
  { id: 'rsa', label: 'RSA Keys' },
];

export function IntegrationCodeView({ configStatus }: IntegrationCodeViewProps) {
  const [activeTab, setActiveTab] = useState<CodeTab>('sdk');

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Node.js Integration Code
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          Drop-in ES module code written for Node.js 18+ using built-in <span className="font-mono text-slate-800">node:crypto</span> and <span className="font-mono text-slate-800">fetch</span>. All merchant credentials, signing keys, and the base API URL are read strictly from server-side <span className="font-mono text-slate-800">.env</span> variables.
        </p>
      </div>

      {/* Compact environment readiness summary (unboxed typographic row) */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1">
          <div className="text-xs text-slate-500">API Base URL</div>
          <div className="text-sm font-medium text-slate-900 font-mono truncate">
            {configStatus?.baseUrl || 'https://xsapi.aeeapi.com'}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-slate-500">Active Signing Method</div>
          <div className="text-sm font-medium text-slate-900 font-mono">
            {configStatus?.signType || 'MD5'}
            <span className="text-slate-400 font-sans font-normal"> · UTF-8 JSON POST</span>
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-slate-500">Server .env Status</div>
          <div className="text-sm font-medium text-slate-900">
            {configStatus?.configured ? (
              <span className="text-emerald-700">
                Ready ({configStatus.merchantNoMasked})
              </span>
            ) : (
              <span className="text-amber-700">
                Missing: {configStatus?.missingFields.join(', ') || 'PAYMENT_MERCHANT_NO, PAYMENT_SIGNING_KEY'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* File tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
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

      {activeTab === 'sdk' && (
        <CodeBlock
          title="paymentGateway.mjs"
          subtitle="Core client covering MD5, HMAC-SHA256, RSA-SHA256 signing, all 5 API endpoints, and timing-safe callback verification."
          code={PAYMENT_GATEWAY_MJS_TEMPLATE}
          downloadKey="paymentGateway.mjs"
          downloadLabel="Download .mjs"
        />
      )}

      {activeTab === 'express' && (
        <CodeBlock
          title="server.mjs"
          subtitle="Express route handlers reading real client IPs via trust proxy, plus Pay-in and Payout webhook endpoints."
          code={EXPRESS_ROUTES_MJS_TEMPLATE}
          downloadKey="server.mjs"
          downloadLabel="Download .mjs"
        />
      )}

      {activeTab === 'example' && (
        <CodeBlock
          title="example.mjs"
          subtitle="End-to-end usage script for balance check, Pay-in create/query, and Payout create/query."
          code={QUICK_USAGE_MJS_TEMPLATE}
          downloadKey="example.mjs"
          downloadLabel="Download .mjs"
        />
      )}

      {activeTab === 'env' && (
        <CodeBlock
          title=".env"
          subtitle="Store real merchant secrets only in your server .env file (never commit .env to Git or prefix keys with VITE_)."
          code={ENV_TEMPLATE}
          downloadKey="env.example"
          downloadLabel="Download .env.example"
        />
      )}

      {activeTab === 'rsa' && (
        <CodeBlock
          title="RSA-2048 Key Pair Generation (Optional)"
          subtitle="Required only when Security Settings in the merchant portal is switched from MD5 or SHA256 to RSA."
          code={RSA_KEYGEN_TEMPLATE}
        />
      )}

      {/* Setup steps */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Quick Setup Checklist</h2>
        <ol className="space-y-3 text-sm text-slate-700">
          <li className="flex gap-3">
            <span className="font-mono text-xs text-slate-500 pt-0.5 tabular-nums shrink-0">01.</span>
            <span>
              Install runtime packages in your Node.js project: <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">npm install express dotenv</code>. Node 18+ provides built-in <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">fetch</code> and <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">node:crypto</code>.
            </span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-slate-500 pt-0.5 tabular-nums shrink-0">02.</span>
            <span>
              Add your real <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">PAYMENT_API_BASE_URL</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">PAYMENT_MERCHANT_NO</code>, and <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">PAYMENT_SIGNING_KEY</code> to <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">.env</code> (from Portal &gt; User Management &gt; Security).
            </span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-slate-500 pt-0.5 tabular-nums shrink-0">03.</span>
            <span>
              Whitelist your server outbound IP under Portal &gt; Security &gt; API Whitelist to avoid error code <span className="font-mono tabular-nums">504</span> (IP not whitelisted).
            </span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-slate-500 pt-0.5 tabular-nums shrink-0">04.</span>
            <span>
              Always compare the callback <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-900">amount</code> with your stored order amount before crediting a user, and query Payout status before rejecting on network error or code <span className="font-mono tabular-nums">500</span>.
            </span>
          </li>
        </ol>
      </div>
    </div>
  );
}
