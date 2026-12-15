import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  buildFullIntegrationGuideText,
  buildGuideInfoRows,
  buildGuideSteps,
  PLACEHOLDER_STORE_API_KEY,
  PLACEHOLDER_STORE_ID,
  PLACEHOLDER_WEBHOOK_SECRET,
  resolveGuideAppOrigin,
  resolveGuideBaseUrl,
  SECURITY_RULES_BN,
} from '../lib/apiDocsGuide';

type CodeLang = 'curl' | 'js' | 'php';

interface ApiDocsViewProps {
  onOpenStoreSettings?: () => void;
}

export const STORE_KEY_LIFECYCLE_NOTE_BN =
  'নতুন স্টোর তৈরি বা কী পরিবর্তন (rotate) করার সময় আসল Store Key শুধুমাত্র একবারই সম্পূর্ণ দেখানো হয়। নিরাপত্তার জন্য স্টোর সেটিংসে পরে আর আসল কী দেখানো হয় না—শুধু কী হ্যাশ দেখা যায়। আসল কী হারিয়ে গেলে স্টোর সেটিংস → স্টোর API কী (x-store-key) → "পরিবর্তন করুন" চেপে নতুন কী তৈরি করুন (এতে পুরোনো কী সাথে সাথে বাতিল হয়ে যাবে) এবং তখনই কপি করে নিরাপদে সংরক্ষণ করুন।';

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ onOpenStoreSettings }) => {
  const { platformConfig } = usePayVerify();
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [mode, setMode] = useState<'hosted' | 'embedded'>('hosted');
  const [lang, setLang] = useState<CodeLang>('curl');

  const baseUrl = useMemo(
    () => resolveGuideBaseUrl(platformConfig.workerBaseUrl),
    [platformConfig.workerBaseUrl]
  );

  const appOrigin = useMemo(
    () =>
      resolveGuideAppOrigin(
        typeof window !== 'undefined' ? window.location.origin : 'https://payverify.bd'
      ),
    []
  );

  const infoRows = useMemo(() => buildGuideInfoRows(baseUrl), [baseUrl]);
  const guideSteps = useMemo(
    () => buildGuideSteps({ baseUrl, appOrigin }),
    [baseUrl, appOrigin]
  );
  const fullGuideText = useMemo(
    () => buildFullIntegrationGuideText({ baseUrl, appOrigin }),
    [baseUrl, appOrigin]
  );

  const copyCode = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedBlock(id);
      window.setTimeout(() => setCopiedBlock((prev) => (prev === id ? null : prev)), 2000);
    }
  };

  // Preserved reference code blocks (strictly placeholders only — never prints real IDs or secrets)
  const EXAMPLE_ORDER_ID = 'ORD-EXAMPLE-001';
  const EXAMPLE_SESSION_ID = 'ps_example_session_001';
  const EXAMPLE_RECEIVING_NUMBER = '01700000000';
  const EXAMPLE_SENDER_NUMBER = '01800000000';
  const EXAMPLE_TRX_ID = 'TRX_EXAMPLE_001';
  const EXAMPLE_SITE = 'https://example-shop.com';

  const createExamples: Record<CodeLang, string> = {
    curl: `curl -X POST "${baseUrl}/session/create" \\
  -H "Content-Type: application/json" \\
  -H "x-store-key: ${PLACEHOLDER_STORE_API_KEY}" \\
  -d '{
    "storeId": "${PLACEHOLDER_STORE_ID}",
    "orderId": "${EXAMPLE_ORDER_ID}",
    "amountPaisa": 125000,
    "buyerName": "রহিম উদ্দিন",
    "buyerPhone": "01700000000",
    "buyerEmail": "buyer@example.com",
    "successUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
    "failUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed"
  }'`,
    js: `// এখানে তোমার Store API Key বসাও (env variable থেকে)
const res = await fetch("${baseUrl}/session/create", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-store-key": process.env.PAYVERIFY_STORE_KEY || "${PLACEHOLDER_STORE_API_KEY}"
  },
  body: JSON.stringify({
    // এখানে তোমার Store ID বসাও
    storeId: "${PLACEHOLDER_STORE_ID}",
    orderId: "${EXAMPLE_ORDER_ID}",
    amountPaisa: 125000, // ৳১,২৫০.০০ (টাকা × 100)
    buyerName: "রহিম উদ্দিন",
    buyerPhone: "01700000000",
    buyerEmail: "buyer@example.com",
    successUrl: "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
    failUrl: "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed"
  })
});
const data = await res.json();
// রেসপন্স: { sessionId, payablePaisa, number, expiresAt }`,
    php: `<?php
$ch = curl_init("${baseUrl}/session/create");
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    "Content-Type: application/json",
    // এখানে তোমার Store API Key বসাও
    "x-store-key: " . (getenv("PAYVERIFY_STORE_KEY") ?: "${PLACEHOLDER_STORE_API_KEY}"),
  ],
  CURLOPT_POSTFIELDS => json_encode([
    // এখানে তোমার Store ID বসাও
    "storeId" => "${PLACEHOLDER_STORE_ID}",
    "orderId" => "${EXAMPLE_ORDER_ID}",
    "amountPaisa" => 125000, // টাকা × 100
    "buyerName" => "রহিম উদ্দিন",
    "buyerPhone" => "01700000000",
    "buyerEmail" => "buyer@example.com",
    "successUrl" => "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
    "failUrl" => "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed",
  ]),
]);
$response = json_decode(curl_exec($ch), true);`,
  };

  const createResponseExample = `{
  "sessionId": "${EXAMPLE_SESSION_ID}",
  "payablePaisa": 125037,
  "number": "${EXAMPLE_RECEIVING_NUMBER}",
  "expiresAt": 1764000900000
}`;

  const statusCheckExample = `GET ${baseUrl}/session/${EXAMPLE_SESSION_ID}/status

// উদাহরণ রেসপন্স:
{
  "status": "waiting" | "paid" | "expired" | "cancelled",
  "method": "bkash",
  "number": "${EXAMPLE_RECEIVING_NUMBER}",
  "numberType": "personal" | "agent",
  "actionType": "send_money" | "cash_in" | "cash_out" | "payment",
  "customInstruction": "",
  "payablePaisa": 125037,
  "expiresAt": 1764000900000,
  "trxId": "${EXAMPLE_TRX_ID}",
  "storeName": "EXAMPLE_STORE_NAME",
  "logoUrl": "${EXAMPLE_SITE}/logo.png",
  "accentColor": "#0F766E",
  "enabledMethods": ["bkash", "nagad"],
  "methodNumbers": {
    "bkash": {
      "number": "${EXAMPLE_RECEIVING_NUMBER}",
      "type": "personal",
      "actionType": "send_money",
      "customInstruction": ""
    }
  },
  "successUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
  "failUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed"
}`;

  const connectedAppExample = `# সংযুক্ত অ্যাপের সেটিংস (placeholder মান বসাবে)
PAYVERIFY_API_BASE_URL=${baseUrl}
# এখানে তোমার Store ID বসাও
PAYVERIFY_STORE_ID=${PLACEHOLDER_STORE_ID}
PAYVERIFY_API_KEY=<তোমার API Credential Key (pvk_...)>
PAYVERIFY_API_SECRET=<তোমার API Credential Secret>`;

  const webhookVerifyExample = `// ওয়েববুক POST পেলোড (Header: x-payverify-signature = HMAC-SHA256 hex)
{
  "event": "payment.confirmed",
  "storeId": "${PLACEHOLDER_STORE_ID}",
  "sessionId": "${EXAMPLE_SESSION_ID}",
  "orderId": "${EXAMPLE_ORDER_ID}",
  "method": "bkash",
  "amountPaisa": 125000,
  "payablePaisa": 125037,
  "trxId": "${EXAMPLE_TRX_ID}",
  "sender": "${EXAMPLE_SENDER_NUMBER}",
  "paidAt": 1764000123000
}

// Node.js সিগনেচার যাচাই:
import crypto from "node:crypto";
// এখানে তোমার Webhook Secret বসাও
const secret = process.env.PAYVERIFY_WEBHOOK_SECRET || "${PLACEHOLDER_WEBHOOK_SECRET}";
const expected = crypto
  .createHmac("sha256", secret)
  .update(rawRequestBody)
  .digest("hex");
const signature = String(req.headers["x-payverify-signature"] || "");
const isValid =
  signature.length === expected.length &&
  crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));`;

  return (
    <div className="space-y-6 max-w-4xl" data-testid="api-docs-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">API ডকুমেন্ট</h1>
        {onOpenStoreSettings && (
          <button
            type="button"
            onClick={onOpenStoreSettings}
            data-testid="api-docs-open-store-settings-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
          >
            <span>স্টোর সেটিংস</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>

      {/* 1. TOP BOX — AI দিয়ে integrate করালে */}
      <section
        data-testid="api-docs-ai-top-box"
        className="rounded-2xl bg-teal-50/60 border border-teal-200 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-bold text-slate-900">AI দিয়ে integrate করালে</h2>
            <p className="text-sm text-slate-700">
              পুরো গাইডটি কপি করে AI Studio বা যেকোনো AI builder-এ পেস্ট করলেই ধাপে ধাপে ইন্টিগ্রেশন হয়ে যাবে।
            </p>
          </div>
          <button
            type="button"
            data-testid="copy-full-guide-btn"
            onClick={() => void copyCode('full_guide', fullGuideText)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs sm:text-sm font-semibold hover:bg-[#0D665F] transition-colors shrink-0 whitespace-nowrap"
          >
            {copiedBlock === 'full_guide' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 shrink-0" />
            )}
            <span>{copiedBlock === 'full_guide' ? 'কপি হয়েছে' : 'পুরো গাইড কপি করুন'}</span>
          </button>
        </div>
      </section>

      {/* 2. তোমার তথ্য কোথায় পাবে */}
      <section
        data-testid="api-docs-where-to-find-section"
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">তোমার তথ্য কোথায় পাবে</h2>
        </div>

        <div className="divide-y divide-slate-100">
          {infoRows.map((row) => (
            <div
              key={row.id}
              data-testid={`info-row-${row.id}`}
              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs sm:text-sm"
            >
              <div className="font-bold text-slate-900 sm:w-44 shrink-0">{row.labelBn}</div>
              <div className="text-slate-600 flex-1 min-w-0">
                {row.id === 'base_url' ? (
                  <code
                    data-testid="api-docs-full-base-url"
                    className="font-mono text-xs text-[#0F766E] font-semibold break-all select-all"
                  >
                    {row.valueText}
                  </code>
                ) : (
                  <span>{row.whereBn}</span>
                )}
              </div>
              <div className="shrink-0">
                {row.copyable ? (
                  <button
                    type="button"
                    data-testid="copy-base-url-btn"
                    onClick={() => void copyCode('base_url', row.valueText)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F] transition-colors"
                  >
                    {copiedBlock === 'base_url' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === 'base_url' ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                ) : (
                  <code className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-800">
                    {row.valueText}
                  </code>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. THE FOUR STEPS */}
      <section className="space-y-4" data-testid="api-docs-steps-section">
        {guideSteps.map((step) => (
          <div
            key={step.id}
            data-testid={`guide-step-${step.id}`}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {step.stepNumberBn}
              </span>
              <h3 className="text-base font-bold text-slate-900">{step.titleBn}</h3>
              {step.badgeBn && (
                <span
                  data-testid="step3-urgent-badge"
                  className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[#B45309] text-[11px] font-semibold"
                >
                  {step.badgeBn}
                </span>
              )}
            </div>

            <p className="text-sm text-slate-700">{step.summaryBn}</p>

            {step.extraRuleBn && (
              <p
                data-testid="step3-idempotency-note"
                className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2"
              >
                {step.extraRuleBn}
              </p>
            )}

            <div className="space-y-1.5">
              <div
                data-testid={`where-to-put-${step.id}`}
                className="text-xs font-semibold text-[#0F766E]"
              >
                {step.whereToPutBn}
              </div>

              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="flex items-center justify-end px-3 py-2 border-b border-slate-800 bg-slate-950/60">
                  <button
                    type="button"
                    data-testid={`copy-${step.id}-btn`}
                    onClick={() => void copyCode(step.id, step.code)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F] transition-colors"
                  >
                    {copiedBlock === step.id ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === step.id ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
                <pre
                  data-testid={`code-${step.id}`}
                  className="p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed"
                >
                  <code>{step.code}</code>
                </pre>
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* 4. SECURITY — three short lines only */}
      <section
        data-testid="api-docs-security-section"
        className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-2.5"
      >
        <h2 className="text-base font-bold text-slate-900">নিরাপত্তা নিয়ম</h2>
        <ul className="space-y-1.5 text-sm text-slate-800 list-disc list-inside">
          {SECURITY_RULES_BN.map((rule, idx) => (
            <li key={idx}>{rule}</li>
          ))}
        </ul>
      </section>

      {/* 5. EXISTING REFERENCE — collapsed below the guide */}
      <section
        data-testid="api-docs-reference-section"
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
      >
        <button
          type="button"
          data-testid="api-docs-reference-toggle"
          aria-expanded={referenceOpen}
          onClick={() => setReferenceOpen((prev) => !prev)}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
        >
          <span className="text-base font-bold text-slate-900">বিস্তারিত রেফারেন্স</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] shrink-0">
            <span>{referenceOpen ? 'লুকান' : 'দেখুন'}</span>
            {referenceOpen ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </span>
        </button>

        {referenceOpen && (
          <div
            data-testid="api-docs-reference-body"
            className="p-5 sm:p-6 border-t border-slate-100 space-y-6"
          >
            {/* Credentials Separation */}
            <div className="space-y-4" data-testid="api-docs-credentials-section">
              <h3 className="text-sm font-bold text-slate-900">
                দুটি আলাদা ক্রেডেনশিয়াল — কোনটি কোথায় ব্যবহার করবেন
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  data-testid="credential-store-key-card"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-slate-900">১. স্টোর API কী</h4>
                    <code className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] font-bold text-[#0F766E]">
                      x-store-key
                    </code>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    আপনার নিজের ওয়েবসাইট বা সার্ভার থেকে সরাসরি{' '}
                    <code className="font-mono">POST /session/create</code> কল করে পেমেন্ট সেশন তৈরি করতে এই কী ব্যবহার হয়।
                  </p>
                  <div
                    data-testid="store-key-lifecycle-note"
                    className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed"
                  >
                    {STORE_KEY_LIFECYCLE_NOTE_BN}
                  </div>
                </div>

                <div
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  data-testid="credential-connected-app-card"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-slate-900">২. API Credential (সংযুক্ত অ্যাপ)</h4>
                    <code className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] font-bold text-slate-700">
                      pvk_… + Secret
                    </code>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    তৃতীয় পক্ষের বা সংযুক্ত অ্যাপের জন্য স্টোর সেটিংস → API Credential থেকে আলাদা Key (
                    <code className="font-mono">pvk_…</code>) ও Secret তৈরি করা হয়। এটি সরাসরি{' '}
                    <code className="font-mono">x-store-key</code> হেডারে বসাবেন না।
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-slate-950/60">
                  <span className="text-[11px] font-semibold text-slate-300">
                    সংযুক্ত অ্যাপের কনফিগারেশন উদাহরণ
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyCode('ref_connected_app', connectedAppExample)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F]"
                  >
                    {copiedBlock === 'ref_connected_app' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === 'ref_connected_app' ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
                  <code>{connectedAppExample}</code>
                </pre>
              </div>
            </div>

            {/* Integration Modes */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-slate-900">পেমেন্ট পেজ যুক্ত করার ধরন</h3>
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    data-testid="mode-hosted-btn"
                    onClick={() => setMode('hosted')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      mode === 'hosted' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    হোস্টেড পেমেন্ট পেজ
                  </button>
                  <button
                    type="button"
                    data-testid="mode-embedded-btn"
                    onClick={() => setMode('embedded')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      mode === 'embedded' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    নিজের পেজে চেকআউট (এমবেডেড)
                  </button>
                </div>
              </div>

              {mode === 'hosted' ? (
                <ol className="space-y-2 text-xs text-slate-700 list-decimal list-inside leading-relaxed">
                  <li>
                    সার্ভার থেকে <code className="font-mono">x-store-key</code> হেডারসহ{' '}
                    <code className="font-mono">POST /session/create</code> কল করে{' '}
                    <code className="font-mono">sessionId</code> নিন।
                  </li>
                  <li>
                    কাস্টমারকে{' '}
                    <code className="font-mono break-all">
                      {appOrigin}/pay/{'{sessionId}'}?worker={encodeURIComponent(baseUrl)}
                    </code>{' '}
                    ঠিকানায় পাঠান; কাস্টমার সক্রিয় পেমেন্ট মাধ্যম ও নম্বর পেমেন্ট পেজের ভেতর থেকেই বেছে নেবে।
                  </li>
                  <li>
                    পেমেন্ট নিশ্চিত হলে আপনার সার্ভারে ওয়েববুক পৌঁছে যাবে এবং কাস্টমার{' '}
                    <code className="font-mono">successUrl</code>-এ ফিরে যাবে।
                  </li>
                </ol>
              ) : (
                <ol
                  className="space-y-2 text-xs text-slate-700 list-decimal list-inside leading-relaxed"
                  data-testid="embedded-mode-steps"
                >
                  <li>
                    সার্ভার থেকে <code className="font-mono">POST /session/create</code> কল করে{' '}
                    <code className="font-mono">sessionId</code>, <code className="font-mono">payablePaisa</code> ও{' '}
                    <code className="font-mono">expiresAt</code> নিন।
                  </li>
                  <li>
                    সেশনের সক্রিয় মাধ্যম জানতে <code className="font-mono">GET /session/{'{sessionId}'}/status</code> কল করুন এবং কাস্টমার যে মাধ্যম বাছবে তা{' '}
                    <code className="font-mono">POST /session/{'{sessionId}'}/select-method</code>-এ পাঠাতে পারেন।
                  </li>
                  <li>
                    TrxID ও প্রেরক নম্বর <code className="font-mono">POST /session/{'{sessionId}'}/verify</code>-এ পাঠান এবং প্রতি ৩ সেকেন্ডে{' '}
                    <code className="font-mono">GET /session/{'{sessionId}'}/status</code> পোল করুন।
                  </li>
                  <li>
                    অর্ডার চূড়ান্ত করার আগে <code className="font-mono">x-payverify-signature</code> ওয়েববুক সিগনেচার যাচাই করুন।
                  </li>
                </ol>
              )}
            </div>

            {/* Endpoint 1: POST /session/create */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">POST /session/create</h3>
                  <span className="text-xs text-slate-500">সার্ভার-সাইড (x-store-key)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['curl', 'js', 'php'] as CodeLang[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLang(l)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        lang === l
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {l === 'curl' ? 'cURL' : l === 'js' ? 'JavaScript' : 'PHP'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="flex items-center justify-end px-3 py-2 border-b border-slate-800 bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => void copyCode('ref_create', createExamples[lang])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F]"
                  >
                    {copiedBlock === 'ref_create' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === 'ref_create' ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
                  <code>{createExamples[lang]}</code>
                </pre>
              </div>

              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-600">রেসপন্স উদাহরণ:</div>
                <pre className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto">
                  {createResponseExample}
                </pre>
              </div>
            </div>

            {/* Endpoint 2: GET /session/{sessionId}/status */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900">
                  GET /session/{'{sessionId}'}/status
                </h3>
                <span className="text-xs text-slate-500">পাবলিক (কোনো key লাগে না)</span>
              </div>
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="flex items-center justify-end px-3 py-2 border-b border-slate-800 bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => void copyCode('ref_status', statusCheckExample)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F]"
                  >
                    {copiedBlock === 'ref_status' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === 'ref_status' ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
                  <code>{statusCheckExample}</code>
                </pre>
              </div>
            </div>

            {/* Endpoint 3: Webhook Signature Reference */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                Webhook পেলোড ও সিগনেচার (x-payverify-signature)
              </h3>
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="flex items-center justify-end px-3 py-2 border-b border-slate-800 bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => void copyCode('ref_webhook', webhookVerifyExample)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F]"
                  >
                    {copiedBlock === 'ref_webhook' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedBlock === 'ref_webhook' ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
                  <code>{webhookVerifyExample}</code>
                </pre>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
