import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  Plug,
  RefreshCw,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  DEFAULT_PAYVERIFY_WORKER_BASE_URL,
  copyTextToClipboard,
  formatMaskedXadikSecret,
  readTextFromClipboard,
  validateXadikApiKeyInput,
  validateXadikSecretInput,
} from '../lib/connectors';
import { formatBanglaDateTime } from '../lib/money';
import type { XadikConnectorStatus, XadikConnectorTestResult } from '../lib/workerClient';

interface SuperAdminConnectorsTabProps {
  initialConnector?: 'xadik' | null;
  onOpenPlatformStore: () => void;
  onOpenApiDocs?: () => void;
}

export const SuperAdminConnectorsTab: React.FC<SuperAdminConnectorsTabProps> = ({
  initialConnector = null,
  onOpenPlatformStore,
  onOpenApiDocs,
}) => {
  const {
    account,
    platformConfig,
    allStores,
    getXadikConnectorStatus,
    connectXadikConnector,
    testXadikConnector,
    disconnectXadikConnector,
  } = usePayVerify();

  const isSuperAdmin = Boolean(account?.isSuperAdmin);
  const subStoreId = platformConfig.subscriptionStoreId || null;
  const subStore = useMemo(
    () => (subStoreId ? allStores.find((s) => s.id === subStoreId) || null : null),
    [allStores, subStoreId]
  );

  const workerBaseUrlDisplay =
    (platformConfig.workerBaseUrl || '').trim().replace(/\/+$/, '') ||
    DEFAULT_PAYVERIFY_WORKER_BASE_URL;

  const [selectedConnector, setSelectedConnector] = useState<'xadik' | null>(initialConnector);

  // Sync if parent explicitly requests opening XADIK detail (e.g. from Store Settings or Platform Store link)
  useEffect(() => {
    if (initialConnector === 'xadik') {
      setSelectedConnector('xadik');
    }
  }, [initialConnector]);

  // Live Worker-backed status (NEVER faked, NEVER stored in localStorage)
  const [status, setStatus] = useState<XadikConnectorStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Connect / Replace form state
  const [isReplacing, setIsReplacing] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [touchedApiKey, setTouchedApiKey] = useState(false);
  const [touchedSecret, setTouchedSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Test connection state
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<XadikConnectorTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // Disconnect confirmation state
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Copy & Paste feedback state
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [pasteHintField, setPasteHintField] = useState<'apiKey' | 'secret' | null>(null);

  const apiKeyRef = useRef<HTMLInputElement | null>(null);
  const secretRef = useRef<HTMLInputElement | null>(null);

  const loadStatus = useCallback(async () => {
    if (!isSuperAdmin || !subStoreId) {
      setStatus(null);
      setStatusError(null);
      return;
    }
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const next = await getXadikConnectorStatus(subStoreId);
      setStatus(next);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'XADIK AI সংযোগের স্ট্যাটাস লোড করা যায়নি।'
      );
    } finally {
      setLoadingStatus(false);
    }
  }, [isSuperAdmin, subStoreId, getXadikConnectorStatus]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const apiKeyCheck = useMemo(() => validateXadikApiKeyInput(apiKeyInput), [apiKeyInput]);
  const secretCheck = useMemo(() => validateXadikSecretInput(secretInput), [secretInput]);

  if (!isSuperAdmin) {
    return (
      <div
        className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2 shadow-xs"
        data-testid="connectors-forbidden-view"
      >
        <h2 className="text-base font-bold text-slate-900">অনুমতি নেই</h2>
        <p className="text-xs text-slate-600">
          সংযোগ (Connectors) শুধুমাত্র সুপার অ্যাডমিন পরিচালনা করতে পারেন।
        </p>
      </div>
    );
  }

  const handleCopy = async (fieldId: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedField(fieldId);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === fieldId ? null : prev));
      }, 2000);
    }
  };

  const handlePaste = async (field: 'apiKey' | 'secret') => {
    setPasteHintField(null);
    const inputEl = field === 'apiKey' ? apiKeyRef.current : secretRef.current;
    inputEl?.focus();
    const res = await readTextFromClipboard();
    if (res.ok) {
      if (field === 'apiKey') {
        setApiKeyInput(res.text);
        setTouchedApiKey(true);
      } else {
        setSecretInput(res.text);
        setTouchedSecret(true);
      }
      setFormError(null);
    } else {
      // Browser blocked automatic clipboard read — field is focused so user can press Ctrl+V / long-press Paste
      setPasteHintField(field);
      window.setTimeout(() => {
        setPasteHintField((prev) => (prev === field ? null : prev));
      }, 3500);
    }
  };

  const handleSaveAndVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subStoreId) return;

    setTouchedApiKey(true);
    setTouchedSecret(true);
    setFormError(null);
    setFormSuccess(null);
    setTestError(null);

    if (!apiKeyCheck.isValidForSubmit) {
      setFormError(apiKeyCheck.errorBn || 'সঠিক API Key দিন।');
      apiKeyRef.current?.focus();
      return;
    }
    if (!secretCheck.isValidForSubmit) {
      setFormError(secretCheck.errorBn || 'সঠিক Secret দিন।');
      secretRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const saved = await connectXadikConnector(subStoreId, {
        apiKey: apiKeyCheck.trimmed,
        secret: secretCheck.trimmed,
      });

      // Clear sensitive secret from form state immediately after handshake succeeds
      setApiKeyInput('');
      setSecretInput('');
      setTouchedApiKey(false);
      setTouchedSecret(false);
      setIsReplacing(false);
      setConfirmDisconnect(false);
      setStatus(saved);
      setFormSuccess('XADIK AI সফলভাবে যাচাই ও সংযুক্ত হয়েছে।');

      // Read back from Worker to verify persistence
      try {
        const verified = await getXadikConnectorStatus(subStoreId);
        setStatus(verified);
      } catch {
        // Keep the verified connect response if immediate status re-read fails transiently
      }
    } catch (err) {
      // On failure: form stays editable with real Bangla error; any existing working connection stays intact
      setFormError(
        err instanceof Error ? err.message : 'XADIK AI সংযোগ যাচাই করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!subStoreId) return;
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      const res = await testXadikConnector(subStoreId);
      setTestResult(res);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।');
    } finally {
      setTesting(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!subStoreId) return;
    setDisconnecting(true);
    setFormError(null);
    setFormSuccess(null);
    setTestError(null);
    setTestResult(null);
    try {
      await disconnectXadikConnector(subStoreId);
      setConfirmDisconnect(false);
      setIsReplacing(false);
      setApiKeyInput('');
      setSecretInput('');
      setTouchedApiKey(false);
      setTouchedSecret(false);
      setStatus({
        connected: false,
        apiKey: null,
        secretMasked: null,
        secretHead: null,
        secretTail: null,
        connectedAtMs: null,
      });
      setFormSuccess(
        'XADIK AI বিলিং সংযোগ বিচ্ছিন্ন করা হয়েছে। সাইটের Chat Widget অপরিবর্তিত রয়েছে।'
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'সংযোগ বিচ্ছিন্ন করা যায়নি।');
    } finally {
      setDisconnecting(false);
    }
  };

  const isConnected = Boolean(status?.connected);
  const showCredentialForm = !isConnected || isReplacing;

  // Guided setup progress ticks (Part C.1)
  const step1Done = isConnected || (!apiKeyCheck.isEmpty && !secretCheck.isEmpty);
  const step2Done = isConnected || (apiKeyCheck.isValidForSubmit && secretCheck.isValidForSubmit);
  const step3Done = isConnected;

  // ───────────────────────────────────────────────────────────────────────────
  // DETAIL VIEW: XADIK AI BILLING CONNECTOR
  // ───────────────────────────────────────────────────────────────────────────
  if (selectedConnector === 'xadik') {
    return (
      <div className="space-y-5 max-w-3xl" data-testid="xadik-connector-detail">
        {/* Top Navigation & Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedConnector(null);
                setIsReplacing(false);
                setConfirmDisconnect(false);
                setFormError(null);
                setFormSuccess(null);
                setTestError(null);
                setTestResult(null);
              }}
              data-testid="xadik-connector-back-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              সব সংযোগে ফিরুন
            </button>

            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loadingStatus || !subStoreId}
              data-testid="xadik-connector-refresh-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
              স্ট্যাটাস রিফ্রেশ
            </button>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-slate-900">
                  XADIK AI
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
                  Billing Connector
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                XADIK AI প্ল্যানের পেমেন্ট ও ওয়েবহুক সংযোগ (শুধু বিলিং — সাইটের Chat Widget এর সাথে সম্পর্কিত নয়)।
              </p>
            </div>

            <div>
              {loadingStatus ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
                  যাচাই হচ্ছে...
                </span>
              ) : isConnected ? (
                <span
                  data-testid="xadik-detail-status-chip"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  সংযুক্ত ✓
                </span>
              ) : (
                <span
                  data-testid="xadik-detail-status-chip"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold"
                >
                  সংযুক্ত নয়
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Missing Platform Subscription Store Blocker */}
        {!subStoreId ? (
          <div
            className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-3"
            data-testid="xadik-missing-substore-card"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-950">
                  আগে প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর নির্ধারণ করুন
                </h3>
                <p className="text-xs text-amber-900 leading-relaxed">
                  XADIK AI Connector শুধুমাত্র প্ল্যাটফর্মের সাবস্ক্রিপশন স্টোরের জন্য কাজ করে। প্রথমে একটি স্টোর নির্ধারণ করে এখানে ফিরে আসুন।
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPlatformStore}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-700 text-white text-xs font-bold hover:bg-amber-800"
            >
              প্ল্যাটফর্ম স্টোর সেট করুন
            </button>
          </div>
        ) : (
          <>
            {/* Part C.1 — Guided Setup Checklist */}
            <div
              className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3"
              data-testid="xadik-guided-steps"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">সংযোগ করার ৩টি সহজ ধাপ</h3>
                <span className="text-[11px] font-semibold text-slate-500">
                  {step3Done ? 'সম্পন্ন ✓' : 'দ্রুত সেটআপ গাইড'}
                </span>
              </div>

              <ol className="space-y-2.5">
                {[
                  {
                    num: '১',
                    done: step1Done,
                    text: 'XADIK AI → Admin → Billing Settings খুলুন, নতুন API Key + Secret তৈরি করুন এবং Copy করুন।',
                  },
                  {
                    num: '২',
                    done: step2Done,
                    text: 'নিচের API Key ও Secret ঘরে Paste করুন।',
                  },
                  {
                    num: '৩',
                    done: step3Done,
                    text: '“সংরক্ষণ ও যাচাই করুন” চাপুন — PayVerify নিজেই XADIK AI-এর সাথে যাচাই করে নেবে।',
                  },
                ].map((step) => (
                  <li
                    key={step.num}
                    className={`flex items-start gap-3 p-3 rounded-xl border text-xs leading-relaxed ${
                      step.done
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-slate-50 border-slate-200/80 text-slate-700'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        step.done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white border border-slate-300 text-slate-700'
                      }`}
                    >
                      {step.done ? <Check className="w-3.5 h-3.5" /> : step.num}
                    </span>
                    <span className="pt-0.5">{step.text}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Part C.2 — Copy-Paste Aids (PayVerify values that XADIK asks for) */}
            <div
              className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3"
              data-testid="xadik-copy-paste-aids"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    XADIK AI-এ বসানোর জন্য PayVerify তথ্য
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    এক ক্লিকে কপি করে XADIK AI-এর Billing Settings-এ ব্যবহার করতে পারেন।
                  </p>
                </div>
                {onOpenApiDocs && (
                  <button
                    type="button"
                    onClick={onOpenApiDocs}
                    data-testid="xadik-open-api-docs-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-teal-700" />
                    API ডকুমেন্ট দেখুন
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Platform Store ID */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                      PayVerify Store ID {subStore ? `(${subStore.name})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('storeId', subStoreId)}
                      data-testid="copy-platform-store-id-btn"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                        copiedField === 'storeId'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {copiedField === 'storeId' ? (
                        <>
                          <Check className="w-3 h-3" />
                          কপি হয়েছে
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="font-mono text-xs text-slate-900 break-all select-all">
                    {subStoreId}
                  </div>
                </div>

                {/* PayVerify Worker Base URL */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                      PayVerify Worker Base URL
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('workerUrl', workerBaseUrlDisplay)}
                      data-testid="copy-worker-base-url-btn"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                        copiedField === 'workerUrl'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {copiedField === 'workerUrl' ? (
                        <>
                          <Check className="w-3 h-3" />
                          কপি হয়েছে
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="font-mono text-xs text-slate-900 break-all select-all">
                    {workerBaseUrlDisplay}
                  </div>
                </div>
              </div>
            </div>

            {/* Real Worker Status Error */}
            {statusError && (
              <div
                className="flex items-start gap-2.5 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
                data-testid="xadik-status-error"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">সার্ভার থেকে সংযোগের তথ্য পাওয়া যায়নি</div>
                  <div>{statusError}</div>
                </div>
              </div>
            )}

            {/* Form Success Banner */}
            {formSuccess && (
              <div
                className="flex items-start gap-2.5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900"
                data-testid="xadik-form-success"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span className="font-semibold">{formSuccess}</span>
              </div>
            )}

            {/* CONNECTED & LOCKED STATE CARD */}
            {isConnected && status && (
              <div
                className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-6 shadow-xs space-y-5"
                data-testid="xadik-connected-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">XADIK AI সংযুক্ত ✓</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {status.connectedAtMs
                          ? `সংযুক্ত হয়েছে: ${formatBanglaDateTime(status.connectedAtMs)}`
                          : 'প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোরের বিলিং সংযোগ সক্রিয় আছে'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5">
                  {/* Full API Key + Copy */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">API Key</span>
                      {status.apiKey && (
                        <button
                          type="button"
                          onClick={() => void handleCopy('connectedApiKey', status.apiKey!)}
                          data-testid="copy-connected-xadik-apikey-btn"
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            copiedField === 'connectedApiKey'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {copiedField === 'connectedApiKey' ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              কপি হয়েছে
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <div
                      data-testid="xadik-connected-apikey"
                      className="font-mono text-xs text-slate-900 break-all select-all"
                    >
                      {status.apiKey || 'সংরক্ষিত'}
                    </div>
                  </div>

                  {/* LOCKED & MASKED Secret — NEVER shows full secret again */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-slate-500" />
                        Secret
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100/80 text-emerald-800 text-[11px] font-bold">
                        লকড ও সুরক্ষিত
                      </span>
                    </div>
                    <div
                      data-testid="xadik-connected-secret-masked"
                      className="font-mono text-xs text-slate-700 break-all"
                    >
                      {formatMaskedXadikSecret(status)}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      নিরাপত্তার জন্য সংরক্ষিত Secret আর পুরোটা দেখানো হয় না। পরিবর্তন করতে চাইলে নিচ থেকে নতুন জোড়া বসান।
                    </p>
                  </div>
                </div>

                {/* Live Test Feedback */}
                {testResult && (
                  <div
                    data-testid="xadik-test-success"
                    className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      সংযোগ পরীক্ষা সফল হয়েছে
                      {typeof testResult.latencyMs === 'number'
                        ? ` (${testResult.latencyMs.toLocaleString('bn-BD')} ms)`
                        : ''}
                      {testResult.detail ? ` — ${testResult.detail}` : ''}।
                    </span>
                  </div>
                )}

                {testError && (
                  <div
                    data-testid="xadik-test-error"
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{testError}</span>
                  </div>
                )}

                {/* Connected Action Buttons */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    disabled={testing || disconnecting}
                    data-testid="xadik-test-connection-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50 min-h-[42px]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                    {testing ? 'পরীক্ষা চলছে...' : 'সংযোগ পরীক্ষা'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsReplacing((v) => !v);
                      setFormError(null);
                      setFormSuccess(null);
                    }}
                    disabled={disconnecting}
                    data-testid="xadik-replace-credentials-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 min-h-[42px]"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {isReplacing ? 'বদলানো বাতিল' : 'Key / Secret বদলান'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(true)}
                    disabled={disconnecting}
                    data-testid="xadik-disconnect-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 min-h-[42px]"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    সংযোগ বিচ্ছিন্ন করুন
                  </button>
                </div>

                {/* Inline Disconnect Confirmation */}
                {confirmDisconnect && (
                  <div
                    data-testid="xadik-disconnect-confirm-box"
                    className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3"
                  >
                    <div className="text-xs font-bold text-rose-900">
                      XADIK AI বিলিং সংযোগ বিচ্ছিন্ন করবেন?
                    </div>
                    <p className="text-xs text-rose-800 leading-relaxed">
                      সংযোগ বিচ্ছিন্ন করলে XADIK AI প্ল্যানের স্বয়ংক্রিয় পেমেন্ট ও ওয়েবহুক কাজ করা বন্ধ হবে। সাইটের Chat Widget এতে প্রভাবিত হবে না।
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleConfirmDisconnect()}
                        disabled={disconnecting}
                        data-testid="xadik-disconnect-confirm-yes"
                        className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                      >
                        {disconnecting ? 'বিচ্ছিন্ন হচ্ছে...' : 'হ্যাঁ, সংযোগ বিচ্ছিন্ন করুন'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect(false)}
                        disabled={disconnecting}
                        className="px-4 py-2 rounded-xl border border-rose-300 bg-white text-rose-900 text-xs font-bold hover:bg-rose-100"
                      >
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* CREDENTIAL PASTE & HANDSHAKE FORM (Not connected OR Replacing) */}
            {showCredentialForm && (
              <form
                onSubmit={handleSaveAndVerify}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs space-y-5"
                data-testid="xadik-credential-form"
              >
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    {isReplacing
                      ? 'নতুন API Key ও Secret বসান'
                      : 'XADIK AI API Key ও Secret বসান'}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {isReplacing
                      ? 'নতুন জোড়া সফলভাবে যাচাই না হওয়া পর্যন্ত আপনার আগের সংযোগ সচল থাকবে।'
                      : 'সংরক্ষণ করলে PayVerify Worker সরাসরি XADIK AI-এর নির্ধারিত সংযোগ ঠিকানায় একবার যাচাই (handshake) করবে। কোনো URL টাইপ করতে হবে না।'}
                  </p>
                </div>

                {formError && (
                  <div
                    data-testid="xadik-form-error"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Field 1: API Key */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="xadik-api-key-input"
                      className="text-xs font-bold text-slate-800"
                    >
                      API Key <span className="text-rose-600">*</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePaste('apiKey')}
                        data-testid="xadik-paste-apikey-btn"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        Paste
                      </button>
                      {apiKeyInput.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setApiKeyInput('');
                            setTouchedApiKey(false);
                            apiKeyRef.current?.focus();
                          }}
                          aria-label="API Key মুছুন"
                          data-testid="xadik-clear-apikey-btn"
                          className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    ref={apiKeyRef}
                    id="xadik-api-key-input"
                    data-testid="xadik-api-key-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={apiKeyInput}
                    onChange={(e) => {
                      setApiKeyInput(e.target.value);
                      setTouchedApiKey(true);
                      setFormError(null);
                    }}
                    placeholder="XADIK AI থেকে কপি করা API Key এখানে Paste করুন"
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  {pasteHintField === 'apiKey' && (
                    <p className="text-[11px] text-teal-700 font-medium">
                      ব্রাউজার সরাসরি Paste আটকেছে — ঘরটি সিলেক্ট করা আছে, এখন Ctrl+V বা লং-প্রেস করে Paste করুন।
                    </p>
                  )}
                  {touchedApiKey && apiKeyCheck.errorBn && (
                    <p className="text-[11px] text-rose-700 font-medium">{apiKeyCheck.errorBn}</p>
                  )}
                  {apiKeyCheck.noticeBn && !apiKeyCheck.errorBn && (
                    <p className="text-[11px] text-teal-700 font-medium">{apiKeyCheck.noticeBn}</p>
                  )}
                  {apiKeyCheck.warningBn && !apiKeyCheck.errorBn && (
                    <p className="text-[11px] text-amber-700 font-medium">{apiKeyCheck.warningBn}</p>
                  )}
                </div>

                {/* Field 2: Secret (password-type) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="xadik-secret-input"
                      className="text-xs font-bold text-slate-800"
                    >
                      Secret <span className="text-rose-600">*</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePaste('secret')}
                        data-testid="xadik-paste-secret-btn"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        Paste
                      </button>
                      {secretInput.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSecretInput('');
                            setTouchedSecret(false);
                            secretRef.current?.focus();
                          }}
                          aria-label="Secret মুছুন"
                          data-testid="xadik-clear-secret-btn"
                          className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    ref={secretRef}
                    id="xadik-secret-input"
                    data-testid="xadik-secret-input"
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    value={secretInput}
                    onChange={(e) => {
                      setSecretInput(e.target.value);
                      setTouchedSecret(true);
                      setFormError(null);
                    }}
                    placeholder="XADIK AI থেকে কপি করা Secret এখানে Paste করুন"
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  {pasteHintField === 'secret' && (
                    <p className="text-[11px] text-teal-700 font-medium">
                      ব্রাউজার সরাসরি Paste আটকেছে — ঘরটি সিলেক্ট করা আছে, এখন Ctrl+V বা লং-প্রেস করে Paste করুন।
                    </p>
                  )}
                  {touchedSecret && secretCheck.errorBn && (
                    <p className="text-[11px] text-rose-700 font-medium">{secretCheck.errorBn}</p>
                  )}
                  {secretCheck.noticeBn && !secretCheck.errorBn && (
                    <p className="text-[11px] text-teal-700 font-medium">{secretCheck.noticeBn}</p>
                  )}
                  {secretCheck.warningBn && !secretCheck.errorBn && (
                    <p className="text-[11px] text-amber-700 font-medium">{secretCheck.warningBn}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                  {isReplacing && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsReplacing(false);
                        setApiKeyInput('');
                        setSecretInput('');
                        setFormError(null);
                      }}
                      disabled={saving}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 min-h-[42px]"
                    >
                      বাতিল
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving || !apiKeyCheck.isValidForSubmit || !secretCheck.isValidForSubmit}
                    data-testid="xadik-save-verify-btn"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50 min-h-[44px] shadow-xs"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {saving ? 'XADIK AI-এর সাথে যাচাই হচ্ছে...' : 'সংরক্ষণ ও যাচাই করুন'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // LIST VIEW: CONNECTORS (Built for future connectors, currently ONLY XADIK AI)
  // ───────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5" data-testid="super-admin-connectors-tab">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Plug className="w-4 h-4 text-teal-700" />
            সংযোগ (Connectors)
          </h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            প্ল্যাটফর্মের সাবস্ক্রিপশন স্টোরের সাথে বহিরাগত বিলিং ও পেমেন্ট সার্ভিসের সংযোগ পরিচালনা করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loadingStatus || !subStoreId}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          রিফ্রেশ
        </button>
      </div>

      {!subStoreId && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              কোনো প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর নির্ধারিত নেই — সংযোগ চালু করার আগে স্টোর নির্ধারণ করুন।
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenPlatformStore}
            className="px-3.5 py-2 rounded-xl bg-amber-700 text-white font-bold hover:bg-amber-800 shrink-0"
          >
            প্ল্যাটফর্ম স্টোর খুলুন
          </button>
        </div>
      )}

      {statusError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{statusError}</span>
        </div>
      )}

      {/* Connectors Grid — Designed to grow cleanly, currently ONLY ONE real connector card */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div
          className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between gap-5"
          data-testid="connector-card-xadik"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-extrabold tracking-tight text-slate-900">
                  XADIK AI
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  XADIK AI প্ল্যানের পেমেন্ট সংযোগ
                </div>
              </div>

              {loadingStatus ? (
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-semibold shrink-0">
                  লোড হচ্ছে...
                </span>
              ) : isConnected ? (
                <span
                  data-testid="connector-card-xadik-status"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold shrink-0"
                >
                  সংযুক্ত ✓
                </span>
              ) : (
                <span
                  data-testid="connector-card-xadik-status"
                  className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold shrink-0"
                >
                  সংযুক্ত নয়
                </span>
              )}
            </div>

            {isConnected && status?.connectedAtMs && (
              <div className="text-[11px] text-slate-500">
                সংযুক্ত: {formatBanglaDateTime(status.connectedAtMs)}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedConnector('xadik')}
            data-testid="connector-card-xadik-open-btn"
            className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors min-h-[42px] ${
              isConnected
                ? 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                : 'bg-teal-600 text-white hover:bg-teal-700'
            }`}
          >
            {isConnected ? 'পরিচালনা করুন' : 'Connect'}
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
