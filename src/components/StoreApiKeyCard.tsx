import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatBanglaDateTime } from '../lib/money';
import {
  formatStoreKeyCreatedAtLine,
  formatMaskedStoreKeyHash,
  resolveEffectiveStoreKeyCreatedAtMs,
} from '../lib/credentialFormat';
import type { PayStoreDoc } from '../types/payment';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';

export interface StoreApiKeyCardProps {
  store: PayStoreDoc;
  canRotate: boolean;
  isPaused?: boolean;
  isPlatformStore?: boolean;
}

export const StoreApiKeyCard: React.FC<StoreApiKeyCardProps> = ({
  store,
  canRotate,
  isPaused = false,
  isPlatformStore = false,
}) => {
  const { rotateStoreKey, accountActivities, activityLog } = usePayVerify();

  const [isChanging, setIsChanging] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freshlyRotatedKey, setFreshlyRotatedKey] = useState<string | null>(null);
  const [copiedFreshKey, setCopiedFreshKey] = useState(false);

  // Strict per-store isolation: reset transient UI state whenever storeId changes
  useEffect(() => {
    setIsChanging(false);
    setRotating(false);
    setError(null);
    setFreshlyRotatedKey(null);
    setCopiedFreshKey(false);
  }, [store.id]);

  const isActionable = canRotate && !isPaused;
  const effectiveKeyCreatedAtMs = resolveEffectiveStoreKeyCreatedAtMs(store, [
    ...accountActivities,
    ...activityLog,
  ]);
  const createdAtLine = formatStoreKeyCreatedAtLine(effectiveKeyCreatedAtMs, formatBanglaDateTime);

  const handleConfirmRotate = async () => {
    if (!isActionable || rotating) return;
    setError(null);
    setRotating(true);
    try {
      const rawKey = await rotateStoreKey(store.id);
      setIsChanging(false);
      setFreshlyRotatedKey(rawKey);
      setCopiedFreshKey(false);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'স্টোর কী পরিবর্তন করা যায়নি।'));
    } finally {
      setRotating(false);
    }
  };

  const handleCopyFreshKey = async () => {
    if (!freshlyRotatedKey) return;
    const ok = await copyTextToClipboard(freshlyRotatedKey);
    if (ok) {
      setCopiedFreshKey(true);
      window.setTimeout(() => setCopiedFreshKey(false), 2000);
    }
  };

  return (
    <div
      data-testid="store-api-key-card"
      data-store-id={store.id}
      className={`bg-white ${isPlatformStore ? 'rounded-2xl sm:rounded-3xl p-5 sm:p-8' : 'rounded-2xl p-5 sm:p-6'} border border-slate-200 shadow-xs space-y-4`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
            <KeyRound className="w-4.5 h-4.5" />
          </div>
          <h2
            className={`${isPlatformStore ? 'text-lg sm:text-xl' : 'text-lg'} font-bold text-slate-900 leading-snug break-words`}
          >
            স্টোর API কী (x-store-key)
          </h2>
        </div>

        {isActionable && !isChanging && !freshlyRotatedKey && (
          <button
            type="button"
            disabled={rotating}
            onClick={() => {
              setError(null);
              setIsChanging(true);
            }}
            data-testid="rotate-store-key-btn"
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors shrink-0"
          >
            <RefreshCw className="w-4 h-4 text-[#0F766E]" />
            পরিবর্তন করুন
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          data-testid="store-api-key-error"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
        >
          <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      {/* ONE-TIME REVEAL VIEW AFTER ROTATION */}
      {freshlyRotatedKey && (
        <div
          data-testid="rotated-store-key-box"
          className="space-y-4 p-4 sm:p-5 rounded-xl bg-amber-50/80 border border-amber-200"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-[15px] font-semibold text-amber-950 leading-relaxed">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span className="break-words">
                নতুন স্টোর API কী তৈরি হয়েছে এবং পুরনো কী সাথে সাথে বাতিল হয়েছে। এই কীটি শুধুমাত্র একবারই দেখানো হচ্ছে — এখনই কপি করে নিরাপদে রাখুন।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFreshlyRotatedKey(null)}
              data-testid="dismiss-fresh-store-key-btn"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-amber-900 hover:bg-amber-100 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              কপি করেছি, বন্ধ করুন
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-slate-800">
                নতুন স্টোর API কী (x-store-key)
              </label>
              <button
                type="button"
                onClick={() => void handleCopyFreshKey()}
                data-testid="copy-fresh-store-key-btn"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] text-sm font-semibold text-white hover:bg-[#0B3B36] transition-colors"
              >
                {copiedFreshKey ? (
                  <Check className="w-4 h-4 text-emerald-200" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedFreshKey ? 'কপি হয়েছে' : 'Copy কী'}
              </button>
            </div>
            <div
              data-testid="fresh-store-key-value"
              className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white font-mono text-sm text-slate-950 break-all whitespace-pre-wrap select-all leading-relaxed"
            >
              {freshlyRotatedKey}
            </div>
          </div>
        </div>
      )}

      {/* SAVED (LOCKED) SUMMARY — ZERO EDITABLE INPUT FIELDS */}
      {!freshlyRotatedKey && !isChanging && (
        <div
          data-testid="store-api-key-locked-box"
          className="space-y-3.5 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200"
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

          <div className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-800 flex flex-wrap items-center justify-between gap-2 select-none">
            <span className="break-all">{formatMaskedStoreKeyHash(store)}</span>
            <span className="text-xs font-sans font-semibold text-slate-500 shrink-0">
              লকড
            </span>
          </div>

          {createdAtLine && (
            <div
              data-testid="store-api-key-created-at"
              className="text-xs text-slate-500"
            >
              {createdAtLine}
            </div>
          )}
        </div>
      )}

      {/* FRESH GENERATION / REPLACEMENT PANEL */}
      {!freshlyRotatedKey && isChanging && (
        <div
          data-testid="store-api-key-change-panel"
          className="p-4 sm:p-5 rounded-xl bg-amber-50 border border-amber-200 space-y-3"
        >
          <div className="flex items-start gap-2.5 text-[15px] text-amber-950">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">নতুন স্টোর API কী তৈরি করবেন?</div>
              <p className="text-sm text-amber-900 leading-relaxed">
                নতুন কী তৈরি করে সংরক্ষণ করলে পুরোনো কী সাথে সাথে বাতিল হয়ে যাবে। যেখানে এই কী ব্যবহার করছেন, সেখানে নতুন কী বসাতে হবে।
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={rotating}
              onClick={() => setIsChanging(false)}
              data-testid="cancel-rotate-store-key-btn"
              className="min-h-[40px] px-4 py-2 rounded-xl border border-amber-300 bg-white text-amber-900 text-sm font-semibold hover:bg-amber-100 disabled:opacity-50 transition-colors"
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={rotating}
              onClick={() => void handleConfirmRotate()}
              data-testid="confirm-rotate-store-key-btn"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${rotating ? 'animate-spin' : ''}`} />
              {rotating ? 'তৈরি হচ্ছে...' : 'নতুন তৈরি ও সংরক্ষণ করুন'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
