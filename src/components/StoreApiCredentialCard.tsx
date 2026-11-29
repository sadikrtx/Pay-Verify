import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  formatMaskedApiSecretFromTail,
  resolvePublicWorkerBaseUrl,
  type StoreApiCredentialCreated,
  type StoreApiCredentialStatus,
} from '../lib/workerClient';
import { formatBanglaDateTime } from '../lib/money';

export interface StoreApiCredentialCardProps {
  storeId: string;
  canEdit: boolean;
  isPaused?: boolean;
  isPlatformStore?: boolean;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below (important inside sandboxed iframes)
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    el.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(el);
    return copied;
  } catch {
    return false;
  }
}

export const StoreApiCredentialCard: React.FC<StoreApiCredentialCardProps> = ({
  storeId,
  canEdit,
  isPaused = false,
  isPlatformStore = false,
}) => {
  const {
    dataLoading,
    platformConfig,
    getStoreApiCredentialStatus,
    generateStoreApiCredential,
    revokeStoreApiCredential,
  } = usePayVerify();

  // Strictly Worker-backed status (GET /store/:id/api-credential)
  const [statusLoading, setStatusLoading] = useState(true);
  const [savedStatus, setSavedStatus] = useState<StoreApiCredentialStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // One-time full credential view directly from POST /store/:id/api-credential
  const [freshlyCreated, setFreshlyCreated] = useState<StoreApiCredentialCreated | null>(null);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);

  // Action states
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Copy feedback states
  const [copiedTarget, setCopiedTarget] = useState<'fresh_key' | 'fresh_secret' | 'saved_key' | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const activeStoreIdRef = useRef(storeId);
  const statusReqSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const effectiveWorkerUrl = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
  const waitingForPlatformConfig = dataLoading && !effectiveWorkerUrl;

  const loadStatus = useCallback(
    async (targetStoreId: string): Promise<StoreApiCredentialStatus | null> => {
      const seq = ++statusReqSeqRef.current;
      setStatusLoading(true);
      setStatusError(null);
      try {
        const result = await getStoreApiCredentialStatus(targetStoreId);
        if (activeStoreIdRef.current !== targetStoreId || statusReqSeqRef.current !== seq) {
          return null;
        }
        setSavedStatus(result);
        setStatusError(null);
        return result;
      } catch (err: unknown) {
        if (activeStoreIdRef.current !== targetStoreId || statusReqSeqRef.current !== seq) {
          return null;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'API Credential স্ট্যাটাস সার্ভার থেকে লোড করা যায়নি।';
        setSavedStatus(null);
        setStatusError(message);
        return null;
      } finally {
        if (activeStoreIdRef.current === targetStoreId && statusReqSeqRef.current === seq) {
          setStatusLoading(false);
        }
      }
    },
    [getStoreApiCredentialStatus]
  );

  // Strict per-store isolation: reset all transient state whenever storeId changes
  useEffect(() => {
    activeStoreIdRef.current = storeId;
    statusReqSeqRef.current += 1;
    setFreshlyCreated(null);
    setSavedStatus(null);
    setStatusError(null);
    setActionError(null);
    setPersistenceWarning(null);
    setConfirmRotate(false);
    setConfirmRevoke(false);
    setCopiedTarget(null);
    setCopyError(null);
    setStatusLoading(true);
  }, [storeId]);

  // Load status from Worker v5.1 on mount, store change, or once platformConfig finishes loading
  useEffect(() => {
    if (!storeId || waitingForPlatformConfig) return;
    void loadStatus(storeId);
  }, [storeId, waitingForPlatformConfig, loadStatus]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (value: string, target: 'fresh_key' | 'fresh_secret' | 'saved_key') => {
    setCopyError(null);
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedTarget(target);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTarget((curr) => (curr === target ? null : curr));
      }, 2200);
    } else {
      setCopyError('ক্লিপবোর্ডে কপি করা যায়নি — উপরের ঘর থেকে সম্পূর্ণ টেক্সট সিলেক্ট করে কপি করুন।');
    }
  };

  const handleCreateOrRotate = async () => {
    if (!canEdit || isPaused || creating || revoking) return;
    const targetStoreId = storeId;
    setConfirmRotate(false);
    setConfirmRevoke(false);
    setActionError(null);
    setPersistenceWarning(null);
    setCopyError(null);
    setCreating(true);
    try {
      const created = await generateStoreApiCredential(targetStoreId);
      if (activeStoreIdRef.current !== targetStoreId) return;
      // Show complete API key & secret verbatim (one-time full view)
      setFreshlyCreated(created);

      // Immediately verify persistence via GET /store/:id/api-credential
      const verified = await loadStatus(targetStoreId);
      if (activeStoreIdRef.current !== targetStoreId) return;
      if (verified && !verified.exists) {
        setPersistenceWarning(
          'সতর্কতা: সার্ভার নতুন API Credential রিটার্ন করলেও স্ট্যাটাস যাচাইয়ে (GET /store/:id/api-credential) সেটি সংরক্ষিত দেখায়নি (exists: false)। দয়া করে Worker ডেপ্লয়মেন্ট বা ডেটাবেজ সংরক্ষণ যাচাই করুন।'
        );
      }
    } catch (err: unknown) {
      if (activeStoreIdRef.current !== targetStoreId) return;
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'API Credential তৈরি করা যায়নি।'
      );
    } finally {
      if (activeStoreIdRef.current === targetStoreId) {
        setCreating(false);
      }
    }
  };

  const handleRevoke = async () => {
    if (!canEdit || isPaused || revoking || creating) return;
    const targetStoreId = storeId;
    setConfirmRevoke(false);
    setConfirmRotate(false);
    setActionError(null);
    setPersistenceWarning(null);
    setCopyError(null);
    setRevoking(true);
    try {
      await revokeStoreApiCredential(targetStoreId);
      if (activeStoreIdRef.current !== targetStoreId) return;
      setFreshlyCreated(null);
      const verified = await loadStatus(targetStoreId);
      if (activeStoreIdRef.current !== targetStoreId) return;
      if (verified && verified.exists) {
        setPersistenceWarning(
          'সতর্কতা: বাতিল (Revoke) অনুরোধ সফল হলেও সার্ভার এখনো সক্রিয় credential দেখাচ্ছে। অনুগ্রহ করে আবার রিফ্রেশ করে যাচাই করুন।'
        );
      }
    } catch (err: unknown) {
      if (activeStoreIdRef.current !== targetStoreId) return;
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'API Credential বাতিল করা যায়নি।'
      );
    } finally {
      if (activeStoreIdRef.current === targetStoreId) {
        setRevoking(false);
      }
    }
  };

  const isActionable = canEdit && !isPaused;
  const showHeaderActions =
    isActionable &&
    !statusLoading &&
    !statusError &&
    Boolean(savedStatus?.exists) &&
    !freshlyCreated;

  return (
    <div
      className={`bg-white ${isPlatformStore ? 'rounded-2xl sm:rounded-3xl p-5 sm:p-8' : 'rounded-2xl p-5 sm:p-6'} border border-slate-200 shadow-xs space-y-4`}
      data-testid="store-api-credential-card"
      data-store-id={storeId}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
            <KeyRound className="w-4.5 h-4.5" />
          </div>
          <h2 className={`${isPlatformStore ? 'text-lg sm:text-xl' : 'text-lg'} font-bold text-slate-900 leading-snug break-words`}>
            API Credential (সংযুক্ত অ্যাপের জন্য যেমন XADIK AI)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showHeaderActions && (
            <>
              <button
                type="button"
                disabled={creating || revoking}
                onClick={() => {
                  setConfirmRevoke(false);
                  setConfirmRotate(true);
                }}
                data-testid="rotate-api-credential-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${creating ? 'animate-spin' : ''}`} />
                {creating ? 'তৈরি হচ্ছে...' : 'নতুন তৈরি (রোটেট)'}
              </button>
              <button
                type="button"
                disabled={revoking || creating}
                onClick={() => {
                  setConfirmRotate(false);
                  setConfirmRevoke(true);
                }}
                data-testid="revoke-api-credential-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                {revoking ? 'বাতিল হচ্ছে...' : 'বাতিল করুন'}
              </button>
            </>
          )}
        </div>
      </div>

      <p className="text-[15px] text-slate-700 leading-relaxed break-words">
        {isPlatformStore
          ? 'সংযুক্ত অ্যাপ (যেমন XADIK AI Billing Settings) থেকে এই প্ল্যাটফর্ম স্টোরে কল করার জন্য API Key এবং Secret এখানে তৈরি করুন।'
          : 'সংযুক্ত অ্যাপ (যেমন XADIK AI Billing Settings) থেকে এই স্টোরে কল করার জন্য API Key এবং Secret এখানে তৈরি করুন।'}
      </p>

      {/* Action Error */}
      {actionError && (
        <div
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2"
          role="alert"
          data-testid="api-credential-action-error"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{actionError}</span>
        </div>
      )}

      {/* Copy Error */}
      {copyError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>{copyError}</span>
        </div>
      )}

      {/* Persistence Mismatch Warning (POST succeeded, GET returned exists: false) */}
      {persistenceWarning && (
        <div
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start justify-between gap-3"
          role="alert"
          data-testid="api-credential-persistence-warning"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{persistenceWarning}</span>
          </div>
          <button
            type="button"
            disabled={statusLoading}
            onClick={() => void loadStatus(storeId)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 bg-white text-[11px] font-semibold text-rose-800 hover:bg-rose-100 shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${statusLoading ? 'animate-spin' : ''}`} />
            আবার যাচাই করুন
          </button>
        </div>
      )}

      {/* ONE-TIME CREATION VIEW — Full API Key + Full Secret (NO masking, NO truncation) */}
      {freshlyCreated && (
        <div
          className="space-y-4 p-4 sm:p-5 rounded-xl bg-amber-50/80 border border-amber-200"
          data-testid="fresh-api-credential-box"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-[15px] font-semibold text-amber-950 leading-relaxed">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span className="break-words">
                এই API Secret মাত্র একবারই সম্পূর্ণ দেখানো হচ্ছে। এখনই কপি করে সংযুক্ত অ্যাপে সংরক্ষণ করুন — বন্ধ করলে বা পাতা রিফ্রেশ করলে আর পুরোটা দেখতে পাবেন না।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFreshlyCreated(null)}
              data-testid="dismiss-fresh-api-credential-btn"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-amber-900 hover:bg-amber-100 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              কপি করেছি, বন্ধ করুন
            </button>
          </div>

          <div className="space-y-3.5">
            {/* Full API Key */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-slate-800">API Key (সম্পূর্ণ)</label>
                <button
                  type="button"
                  onClick={() => void handleCopy(freshlyCreated.apiKey, 'fresh_key')}
                  data-testid="copy-fresh-api-key-btn"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  {copiedTarget === 'fresh_key' ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4 text-slate-600" />
                  )}
                  {copiedTarget === 'fresh_key' ? 'কপি হয়েছে' : 'Copy API Key'}
                </button>
              </div>
              <div
                data-testid="fresh-api-key-value"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 break-all whitespace-pre-wrap select-all leading-relaxed"
              >
                {freshlyCreated.apiKey}
              </div>
            </div>

            {/* Full API Secret — plain visible monospace, wraps completely, NO password masking, NO truncation */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-slate-800">
                  API Secret (সম্পূর্ণ — একবারই দেখা যাবে)
                </label>
                <button
                  type="button"
                  onClick={() => void handleCopy(freshlyCreated.secret, 'fresh_secret')}
                  data-testid="copy-fresh-api-secret-btn"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] text-sm font-semibold text-white hover:bg-[#0B3B36] transition-colors"
                >
                  {copiedTarget === 'fresh_secret' ? (
                    <Check className="w-4 h-4 text-emerald-200" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  {copiedTarget === 'fresh_secret' ? 'কপি হয়েছে' : 'Copy Secret'}
                </button>
              </div>
              <div
                data-testid="fresh-api-secret-value"
                className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white font-mono text-sm text-slate-950 break-all whitespace-pre-wrap select-all leading-relaxed"
              >
                {freshlyCreated.secret}
              </div>
            </div>
          </div>

          {/* Live verification status footer inside creation box */}
          {statusLoading ? (
            <div className="flex items-center gap-2 text-[11px] text-amber-800 pt-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>সার্ভারে সংরক্ষণ যাচাই করা হচ্ছে...</span>
            </div>
          ) : savedStatus?.exists ? (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 pt-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                সার্ভারে সংরক্ষিত হয়েছে — এটি বন্ধ করলে সংরক্ষিত (লকড) রেকর্ড দেখাবে।
              </span>
            </div>
          ) : null}
        </div>
      )}

      {/* WORKER STATUS SECTION (Single source of truth: GET /store/:id/api-credential) */}
      {!freshlyCreated && (
        <>
          {statusLoading || waitingForPlatformConfig ? (
            <div
              className="flex items-center gap-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200 text-[15px] text-slate-700"
              data-testid="api-credential-loading"
            >
              <Loader2 className="w-4.5 h-4.5 text-[#0F766E] animate-spin shrink-0" />
              <span>সার্ভার থেকে API Credential স্ট্যাটাস লোড হচ্ছে...</span>
            </div>
          ) : statusError ? (
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-rose-50 border border-rose-200 text-[15px] text-rose-800"
              role="alert"
              data-testid="api-credential-status-error"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed break-words">{statusError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadStatus(storeId)}
                data-testid="retry-api-credential-status-btn"
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-rose-300 bg-white text-sm font-semibold text-rose-800 hover:bg-rose-100 shrink-0 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                আবার চেষ্টা করুন
              </button>
            </div>
          ) : savedStatus?.exists ? (
            <div
              className="space-y-4 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200"
              data-testid="saved-api-credential-box"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                  <span className="text-[15px] font-bold text-slate-900">সেট করা আছে</span>
                </div>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-0.5 rounded-full">
                  <Lock className="w-3.5 h-3.5" />
                  সংরক্ষিত (লকড)
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                {/* Saved API Key (full + Copy) */}
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                    API Key
                  </label>
                  <div className="flex items-start gap-2">
                    <div
                      data-testid="saved-api-key-value"
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 break-all select-all leading-relaxed"
                    >
                      {savedStatus.apiKey || '—'}
                    </div>
                    {savedStatus.apiKey && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(savedStatus.apiKey!, 'saved_key')}
                        data-testid="copy-saved-api-key-btn"
                        aria-label="API Key কপি করুন"
                        className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 shrink-0 transition-colors"
                      >
                        {copiedTarget === 'saved_key' ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                        {copiedTarget === 'saved_key' ? 'কপি হয়েছে' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Masked Secret (locked to secretTail) */}
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                    API Secret (লকড)
                  </label>
                  <div
                    data-testid="saved-api-secret-masked"
                    className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-700 flex items-center justify-between gap-2 select-none"
                  >
                    <span className="break-all">
                      {formatMaskedApiSecretFromTail(savedStatus.secretTail)}
                    </span>
                    <span className="text-xs font-sans font-semibold text-slate-500 shrink-0">
                      লকড
                    </span>
                  </div>
                </div>
              </div>

              {savedStatus.createdAtMs !== null && (
                <div
                  className="text-sm text-slate-700"
                  data-testid="saved-api-credential-created-at"
                >
                  তৈরি হয়েছে: {formatBanglaDateTime(savedStatus.createdAtMs)}
                </div>
              )}
            </div>
          ) : (
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200"
              data-testid="empty-api-credential-box"
            >
              <span className="text-[15px] leading-relaxed text-slate-700">
                {isPlatformStore
                  ? 'এই প্ল্যাটফর্ম স্টোরের জন্য এখনো কোনো API Credential তৈরি করা হয়নি।'
                  : 'এই স্টোরের জন্য এখনো কোনো API Credential তৈরি করা হয়নি।'}
              </span>
              {isActionable && (
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleCreateOrRotate()}
                  data-testid="generate-api-credential-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] disabled:opacity-50 shadow-xs shrink-0 transition-colors"
                >
                  {creating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  {creating ? 'তৈরি হচ্ছে...' : 'API Credential তৈরি করুন'}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* If freshlyCreated is visible AND status GET errored, still surface the GET error + retry */}
      {freshlyCreated && statusError && (
        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
          role="alert"
          data-testid="api-credential-post-create-status-error"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              সংরক্ষণ যাচাই ব্যর্থ হয়েছে: {statusError}
            </span>
          </div>
          <button
            type="button"
            disabled={statusLoading}
            onClick={() => void loadStatus(storeId)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-xs font-semibold text-rose-800 hover:bg-rose-100 shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
            আবার যাচাই করুন
          </button>
        </div>
      )}

      {/* Inline Rotate Confirmation */}
      {confirmRotate && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-[15px] text-amber-950 space-y-2.5">
          <div className="font-bold">নতুন API Credential তৈরি (রোটেট) করবেন?</div>
          <div className="text-sm text-amber-900 leading-relaxed">
            পুরনো Key ও Secret কাজ করা বন্ধ করে দেবে এবং নতুন জোড়া তৈরি হবে যা সংযুক্ত অ্যাপে আপডেট করতে হবে।
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreateOrRotate()}
              data-testid="confirm-rotate-api-credential-btn"
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800 disabled:opacity-50 transition-colors"
            >
              {creating ? 'তৈরি হচ্ছে...' : 'হ্যাঁ, রোটেট করুন'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRotate(false)}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-amber-300 bg-white text-amber-900 text-sm font-semibold hover:bg-amber-100 transition-colors"
            >
              বাতিল
            </button>
          </div>
        </div>
      )}

      {/* Inline Revoke Confirmation */}
      {confirmRevoke && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-[15px] text-rose-950 space-y-2.5">
          <div className="font-bold">এই স্টোরের API Credential সম্পূর্ণ বাতিল (Revoke) করতে চান?</div>
          <div className="text-sm text-rose-900 leading-relaxed">
            সংযুক্ত অ্যাপ থেকে এই স্টোরে আর পেমেন্ট বা API রিকোয়েস্ট পাঠানো যাবে না যতক্ষণ না নতুন credential তৈরি করে বসানো হয়।
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={revoking}
              onClick={() => void handleRevoke()}
              data-testid="confirm-revoke-api-credential-btn"
              className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-50 transition-colors"
            >
              {revoking ? 'বাতিল হচ্ছে...' : 'হ্যাঁ, বাতিল করুন'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRevoke(false)}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-300 bg-white text-rose-900 text-sm font-semibold hover:bg-rose-100 transition-colors"
            >
              ফিরে যান
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
