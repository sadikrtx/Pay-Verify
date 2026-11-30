import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Globe,
  KeyRound,
  Layers,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';

type CodeLang = 'curl' | 'js' | 'php';

interface ApiDocsViewProps {
  onOpenStoreSettings?: () => void;
}

export const STORE_KEY_LIFECYCLE_NOTE_BN =
  'নতুন স্টোর তৈরি বা কী পরিবর্তন (rotate) করার সময় আসল Store Key শুধুমাত্র একবারই সম্পূর্ণ দেখানো হয়। নিরাপত্তার জন্য স্টোর সেটিংসে পরে আর আসল কী দেখানো হয় না—শুধু কী হ্যাশ দেখা যায়। আসল কী হারিয়ে গেলে স্টোর সেটিংস → স্টোর API কী (x-store-key) → "পরিবর্তন করুন" চেপে নতুন কী তৈরি করুন (এতে পুরোনো কী সাথে সাথে বাতিল হয়ে যাবে) এবং তখনই কপি করে নিরাপদে সংরক্ষণ করুন।';

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ onOpenStoreSettings }) => {
  const { platformConfig, selectedStore } = usePayVerify();
  const [mode, setMode] = useState<'hosted' | 'embedded'>('hosted');
  const [lang, setLang] = useState<CodeLang>('curl');
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);

  const workerUrl = platformConfig.workerBaseUrl || 'https://example-worker.workers.dev';
  const appOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://example-payverify.com';
  const hasRealStoreId = Boolean(selectedStore?.id);
  const storeIdValue = selectedStore?.id || 'store_example_id_here';

  // SECURITY: Never print a real key — always use obvious example placeholders.
  const EXAMPLE_STORE_KEY = 'YOUR_STORE_KEY_HERE';
  const EXAMPLE_ORDER_ID = 'ORD-EXAMPLE-001';
  const EXAMPLE_SESSION_ID = 'ps_example_session_001';
  const EXAMPLE_RECEIVING_NUMBER = '01700000000';
  const EXAMPLE_SENDER_NUMBER = '01800000000';
  const EXAMPLE_TRX_ID = 'TRX_EXAMPLE_001';
  const EXAMPLE_SITE = 'https://example-shop.com';

  const storeIdComment = hasRealStoreId
    ? ' // আপনার আসল Store ID'
    : ' // উদাহরণ: আপনার আসল Store ID বসান';

  const createExamples: Record<CodeLang, string> = {
    curl: `curl -X POST "${workerUrl}/session/create" \\
  -H "Content-Type: application/json" \\
  -H "x-store-key: ${EXAMPLE_STORE_KEY}" \\
  -d '{
    "storeId": "${storeIdValue}",
    "orderId": "${EXAMPLE_ORDER_ID}",
    "amountPaisa": 125000,
    "method": "bkash",
    "successUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
    "failUrl": "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed"
  }'`,
    js: `const res = await fetch("${workerUrl}/session/create", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-store-key": process.env.PAYVERIFY_STORE_KEY // উদাহরণ: ${EXAMPLE_STORE_KEY}
  },
  body: JSON.stringify({
    storeId: "${storeIdValue}",${storeIdComment}
    orderId: "${EXAMPLE_ORDER_ID}", // উদাহরণ
    amountPaisa: 125000, // উদাহরণ: ৳১,২৫০.০০ (টাকা × 100)
    method: "bkash",
    successUrl: "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/success",
    failUrl: "${EXAMPLE_SITE}/order/${EXAMPLE_ORDER_ID}/failed"
  })
});
const data = await res.json();
// রেসপন্স: { sessionId, payablePaisa, number, expiresAt }`,
    php: `<?php
$ch = curl_init("${workerUrl}/session/create");
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    "Content-Type: application/json",
    "x-store-key: " . getenv("PAYVERIFY_STORE_KEY"), // উদাহরণ: ${EXAMPLE_STORE_KEY}
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "storeId" => "${storeIdValue}",${storeIdComment}
    "orderId" => "${EXAMPLE_ORDER_ID}", // উদাহরণ
    "amountPaisa" => 125000, // উদাহরণ: টাকা × 100
    "method" => "bkash",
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

  const statusCheckExample = `GET ${workerUrl}/session/${EXAMPLE_SESSION_ID}/status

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

  const connectedAppExample = `# উদাহরণ: সংযুক্ত অ্যাপের সেটিংসে যে মানগুলো বসাবেন
PAYVERIFY_API_BASE_URL=${workerUrl}
PAYVERIFY_STORE_ID=${storeIdValue}${hasRealStoreId ? '   # আপনার আসল Store ID' : '   # উদাহরণ'}
PAYVERIFY_API_KEY=pvk_EXAMPLE_API_KEY_HERE
PAYVERIFY_API_SECRET=EXAMPLE_API_SECRET_HERE`;

  const webhookVerifyExample = `// উদাহরণ ওয়েববুক POST পেলোড (Header: x-payverify-signature = HMAC-SHA256 hex)
{
  "event": "payment.confirmed",
  "storeId": "${storeIdValue}",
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
// স্টোর সেটিংস-এর Webhook Secret-টাই PAYVERIFY_WEBHOOK_SECRET ভ্যারিয়েবলে বসবে
import crypto from "node:crypto";
const expected = crypto
  .createHmac("sha256", process.env.PAYVERIFY_WEBHOOK_SECRET)
  .update(rawRequestBody)
  .digest("hex");
const isValid = crypto.timingSafeEqual(
  Buffer.from(expected),
  Buffer.from(req.headers["x-payverify-signature"] || "")
);`;

  const copyCode = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedBlock(id);
      window.setTimeout(() => setCopiedBlock((prev) => (prev === id ? null : prev)), 2000);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl" data-testid="api-docs-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">API ডকুমেন্ট</h1>
        {onOpenStoreSettings && (
          <button
            type="button"
            onClick={onOpenStoreSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
          >
            <span>স্টোর সেটিংসে যান</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>

      {/* Real Connection Details (clearly labelled as REAL vs examples below) */}
      <div
        className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4"
        data-testid="api-docs-real-identifiers"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Globe className="w-4 h-4 text-teal-700 shrink-0" />
          <span>আপনার স্টোরের আসল সংযোগ তথ্য</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">API বেস ঠিকানা (Worker URL)</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900 truncate select-all">
                {workerUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyCode('base', workerUrl)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
              >
                {copiedBlock === 'base' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{copiedBlock === 'base' ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">আপনার আসল Store ID</span>
              {selectedStore && (
                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                  আসল মান
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <code
                data-testid="api-docs-real-store-id"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900 truncate select-all"
              >
                {selectedStore ? selectedStore.id : 'প্রথমে একটি স্টোর নির্বাচন করুন'}
              </code>
              {selectedStore && (
                <button
                  type="button"
                  onClick={() => void copyCode('store_id', selectedStore.id)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  {copiedBlock === 'store_id' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{copiedBlock === 'store_id' ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Both Credentials Clearly Separated */}
      <div
        className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4"
        data-testid="api-docs-credentials-section"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-teal-700 shrink-0" />
          <h2 className="text-base font-bold text-slate-900">
            দুটি আলাদা ক্রেডেনশিয়াল — কোনটি কোথায় ব্যবহার করবেন
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Credential 1: Store API Key (x-store-key) */}
          <div
            className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            data-testid="credential-store-key-card"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900">১. স্টোর API কী</h3>
              <code className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] font-bold text-teal-800">
                x-store-key
              </code>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              স্টোর মালিকের <strong>নিজের ওয়েবসাইট বা সার্ভার</strong> থেকে সরাসরি{' '}
              <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">
                POST /session/create
              </code>{' '}
              কল করে পেমেন্ট সেশন তৈরি করতে এই কী ব্যবহার হয়।
            </p>
            <div
              data-testid="store-key-lifecycle-note"
              className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{STORE_KEY_LIFECYCLE_NOTE_BN}</span>
            </div>
          </div>

          {/* Credential 2: API Credential (pvk_...) for a Connected App */}
          <div
            className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            data-testid="credential-connected-app-card"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900">২. API Credential (সংযুক্ত অ্যাপ)</h3>
              <code className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] font-bold text-indigo-800">
                pvk_… + Secret
              </code>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              স্টোর মালিকের নিজের স্টোরে <strong>কোনো একটি সংযুক্ত অ্যাপ</strong> যুক্ত করার জন্য{' '}
              <strong>স্টোর সেটিংস → API Credential</strong> থেকে আলাদা Key (
              <code className="font-mono">pvk_…</code>) ও Secret তৈরি করা হয়। মূল{' '}
              <code className="font-mono">x-store-key</code> না ছুঁয়েই যেকোনো সময় এই জোড়াটি পরিবর্তন বা বাতিল (Revoke) করা যায়।
            </p>
            <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 leading-relaxed flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                API Secret তৈরির সময় মাত্র একবারই দেখানো হয়—সেটি তখনই কপি করে সংযুক্ত অ্যাপের ড্যাশবোর্ডে বসান। এটি সরাসরি{' '}
                <code className="font-mono">x-store-key</code> হেডারে বসাবেন না।
              </span>
            </div>
          </div>
        </div>

        {/* Connected App Credential Separate Example (never mixed with x-store-key) */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-800">
              সংযুক্ত অ্যাপের জন্য উদাহরণ কনফিগারেশন (শুধু API Credential-এর জন্য)
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
              উদাহরণ
            </span>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => void copyCode('connected_app', connectedAppExample)}
              className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700"
            >
              {copiedBlock === 'connected_app' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{copiedBlock === 'connected_app' ? 'কপি হয়েছে' : 'কপি'}</span>
            </button>
            <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {connectedAppExample}
            </pre>
          </div>
        </div>
      </div>

      {/* Integration Modes Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">পেমেন্ট পেজ যুক্ত করার ধরন</h2>
          </div>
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
          <ol className="space-y-2.5 text-sm text-slate-700 list-decimal list-inside leading-relaxed">
            <li>
              আপনার সার্ভার থেকে <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">x-store-key</code> হেডারসহ{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">POST /session/create</code> কল করে একটি{' '}
              <code className="font-mono text-xs">sessionId</code> তৈরি করুন (সাথে{' '}
              <code className="font-mono text-xs">successUrl</code> ও{' '}
              <code className="font-mono text-xs">failUrl</code> দিন)।
            </li>
            <li>
              কাস্টমারকে এই ঠিকানায় রিডাইরেক্ট করুন:{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded break-all">
                {appOrigin}/pay/{'{sessionId}'}?worker={encodeURIComponent(workerUrl)}
              </code>
            </li>
            <li>
              পেমেন্ট নিশ্চিত হলে পেজটি নিজেই কাস্টমারকে আপনার{' '}
              <code className="font-mono text-xs">successUrl</code>-এ ফিরিয়ে দেবে (আর ব্যর্থ বা মেয়াদ শেষ হলে{' '}
              <code className="font-mono text-xs">failUrl</code>-এ), এবং আপনার সার্ভারে ওয়েববুক পৌঁছে যাবে।
            </li>
          </ol>
        ) : (
          <ol
            className="space-y-2.5 text-sm text-slate-700 list-decimal list-inside leading-relaxed"
            data-testid="embedded-mode-steps"
          >
            <li>
              আপনার সার্ভার (ব্যাকএন্ড) থেকে <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">x-store-key</code> হেডারসহ{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">POST /session/create</code> কল করে{' '}
              <code className="font-mono text-xs">sessionId</code>, <code className="font-mono text-xs">number</code>,{' '}
              <code className="font-mono text-xs">payablePaisa</code> ও <code className="font-mono text-xs">expiresAt</code> নিন। (নিরাপত্তার জন্য{' '}
              <code className="font-mono text-xs">x-store-key</code> কখনোই ব্রাউজার বা ফ্রন্টএন্ড কোডে রাখবেন না।)
            </li>
            <li>
              আপনার নিজের চেকআউট পেজে রিসিভিং নম্বর (<code className="font-mono text-xs">number</code>), সঠিক টাকার পরিমাণ (
              <code className="font-mono text-xs">payablePaisa / 100</code>) ও কাউন্টডাউন (<code className="font-mono text-xs">expiresAt</code>) দেখান। প্রয়োজনে কাস্টমারের দেওয়া TrxID ও প্রেরকের নম্বর{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">POST /session/{'{sessionId}'}/verify</code>-এ{' '}
              <code className="font-mono text-xs">{'{ method, trxId, sender }'}</code> আকারে পাঠাতে পারেন।
            </li>
            <li>
              আপনার পেজ থেকে প্রতি ৩ সেকেন্ড পরপর{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">GET /session/{'{sessionId}'}/status</code> কল করে অবস্থা দেখুন—
              <code className="font-mono text-xs">status</code> এর মান <code className="font-mono text-xs">&quot;paid&quot;</code>,{' '}
              <code className="font-mono text-xs">&quot;expired&quot;</code> বা{' '}
              <code className="font-mono text-xs">&quot;cancelled&quot;</code> হলে পোলিং বন্ধ করুন।
            </li>
            <li>
              অর্ডার চূড়ান্ত করার আগে আপনার সার্ভারে আসা ওয়েববুকের{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">x-payverify-signature</code> যাচাই করে পেমেন্ট নিশ্চিত করুন (নিচের ৩ নম্বর ধাপ দেখুন)।
            </li>
          </ol>
        )}
      </div>

      {/* Examples Clarity Banner */}
      <div
        className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200/80 text-xs text-teal-950 leading-relaxed"
        data-testid="api-docs-example-notice"
      >
        <strong>উদাহরণ নোট:</strong> নিচের ডিরেক্ট API উদাহরণগুলো শুধু{' '}
        <strong>স্টোর API কী (<code className="font-mono">x-store-key</code>)</strong> ব্যবহারের জন্য।{' '}
        {hasRealStoreId ? (
          <>
            কোডে <code className="font-mono">storeId</code>-এর ঘরে <strong>আপনার আসল Store ID</strong> (
            <code className="font-mono">{selectedStore!.id}</code>) বসানো আছে; বাকি সব মান (
            <code className="font-mono">{EXAMPLE_STORE_KEY}</code>,{' '}
            <code className="font-mono">{EXAMPLE_ORDER_ID}</code>,{' '}
            <code className="font-mono">{EXAMPLE_SESSION_ID}</code>,{' '}
            <code className="font-mono">{EXAMPLE_RECEIVING_NUMBER}</code>,{' '}
            <code className="font-mono">{EXAMPLE_TRX_ID}</code>) শুধুই <strong>উদাহরণ</strong>—বাস্তব ব্যবহারে এগুলো আপনার আসল মান দিয়ে বদলে নেবেন।
          </>
        ) : (
          <>
            নিচের সব মানই শুধুই <strong>উদাহরণ</strong>—বাস্তব ব্যবহারে আপনার আসল Store ID ও মান বসিয়ে নেবেন।
          </>
        )}
      </div>

      {/* 1. Create Session Endpoint & Code Samples */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Code2 className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">১. পেমেন্ট সেশন তৈরি</h2>
            <code className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs text-slate-700">
              POST /session/create
            </code>
          </div>

          <div className="flex items-center gap-1.5">
            {(['curl', 'js', 'php'] as CodeLang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                  lang === l
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {l === 'curl' ? 'cURL' : l === 'js' ? 'JavaScript' : 'PHP'}
              </button>
            ))}
          </div>
        </div>

        <div className="text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3 space-y-1.5 leading-relaxed">
          <div>
            <strong>x-store-key ব্যবহারের নিয়ম:</strong> {STORE_KEY_LIFECYCLE_NOTE_BN}
          </div>
          <div>
            সব টাকার মান পূর্ণসংখ্যার <strong>পয়সায়</strong> (<code className="font-mono">amountPaisa = টাকা × 100</code>) পাঠাতে হবে এবং <code className="font-mono">x-store-key</code> শুধু আপনার সার্ভার এনভায়রনমেন্টেই ব্যবহার করবেন।
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold">রিকোয়েস্ট উদাহরণ (শুধু x-store-key ব্যবহার করুন):</span>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold">
              উদাহরণ
            </span>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => void copyCode('create', createExamples[lang])}
              className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700"
            >
              {copiedBlock === 'create' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{copiedBlock === 'create' ? 'কপি হয়েছে' : 'কপি'}</span>
            </button>
            <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {createExamples[lang]}
            </pre>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold">রেসপন্স উদাহরণ:</span>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold">
              উদাহরণ
            </span>
          </div>
          <pre className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto">
            {createResponseExample}
          </pre>
        </div>
      </div>

      {/* 2. Session Status Check */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-900">২. সেশনের অবস্থা যাচাই</h2>
            <code className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs text-slate-700">
              GET /session/{'{sessionId}'}/status
            </code>
          </div>
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
            উদাহরণ
          </span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          এই এন্ডপয়েন্টটি পাবলিক—কোনো <code className="font-mono">x-store-key</code> পাঠাতে হয় না।
        </p>
        <div className="relative">
          <button
            type="button"
            onClick={() => void copyCode('status', statusCheckExample)}
            className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700"
          >
            {copiedBlock === 'status' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{copiedBlock === 'status' ? 'কপি হয়েছে' : 'কপি'}</span>
          </button>
          <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            {statusCheckExample}
          </pre>
        </div>
      </div>

      {/* 3. Webhook Payload & Signature Verification */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Webhook className="w-4 h-4 text-indigo-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">৩. ওয়েববুক পেলোড ও সিগনেচার যাচাই</h2>
          </div>
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
            উদাহরণ
          </span>
        </div>

        <div
          data-testid="webhook-secret-equivalence-note"
          className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 leading-relaxed"
        >
          <strong>Webhook Secret-এর নাম মিলিয়ে নিন:</strong> স্টোর সেটিংস-এর{' '}
          <strong>Webhook Secret</strong>-টাই নিচের কোডের{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">
            PAYVERIFY_WEBHOOK_SECRET
          </code>{' '}
          ভ্যারিয়েবলে বসবে—এ দুটি আলাদা কোনো সিক্রেট নয়।
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => void copyCode('webhook', webhookVerifyExample)}
            className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700"
          >
            {copiedBlock === 'webhook' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{copiedBlock === 'webhook' ? 'কপি হয়েছে' : 'কপি'}</span>
          </button>
          <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            {webhookVerifyExample}
          </pre>
        </div>
      </div>
    </div>
  );
};
