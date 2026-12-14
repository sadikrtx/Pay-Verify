import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { generateWebhookSecret } from '../lib/crypto';
import { formatBanglaDateTime, parseTimestampMs } from '../lib/money';
import {
  formatStoreKeyCreatedAtLine,
  formatMaskedWebhookSecret,
  resolveWebhookCardSummaryState,
} from '../lib/credentialFormat';
import {
  deriveWebsiteNameFromWebhookUrl,
  resolveStoreConnectionStatus,
} from '../lib/webhookConnection';
import type { PayStoreDoc } from '../types/payment';
import { StoreConnectionBadge } from './WalletBadge';

export interface StoreWebhookCardProps {
  store: PayStoreDoc;
  canEdit: boolean;
  isPaused?: boolean;
  isPlatformStore?: boolean;
}

export const StoreWebhookCard: React.FC<StoreWebhookCardProps> = ({
  store,
  canEdit,
  isPaused = false,
  isPlatformStore = false,
}) => {
  const { saveStoreWebhook, testStoreWebhookConnection } = usePayVerify();

  const [isChanging, setIsChanging] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [secretDraft, setSecretDraft] = useState('');
  const [websiteNameDraft, setWebsiteNameDraft] = useState('');
  const [showSecretDraft, setShowSecretDraft] = useState(false);

  const [editingWebsiteName, setEditingWebsiteName] = useState(false);
  const [inlineWebsiteName, setInlineWebsiteName] = useState('');
  const [savingWebsiteName, setSavingWebsiteName] = useState(false);

  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResultBanner, setTestResultBanner] = useState<{
    ok: boolean;
    messageBn: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // One-time full secret display right after saving a new secret
  const [freshlySavedSecret, setFreshlySavedSecret] = useState<string | null>(null);

  // Copy states
  const [copiedTarget, setCopiedTarget] = useState<'url' | 'draft_secret' | 'fresh_secret' | null>(
    null
  );

  // Strict per-store isolation: clear all transient draft/reveal states when store changes
  useEffect(() => {
    setIsChanging(false);
    setUrlDraft('');
    setSecretDraft('');
    setWebsiteNameDraft('');
    setShowSecretDraft(false);
    setEditingWebsiteName(false);
    setInlineWebsiteName(store.connectedWebsiteName || '');
    setConfirmRemove(false);
    setTestResultBanner(null);
    setError(null);
    setSavedNotice(null);
    setFreshlySavedSecret(null);
    setCopiedTarget(null);
  }, [store.id, store.connectedWebsiteName]);

  const isActionable = canEdit && !isPaused;
  const webhookSummary = resolveWebhookCardSummaryState(store);
  const { hasSavedUrl, hasSavedSecret, hasSavedWebhook, attemptedDestination, unsetStatusLineBn } =
    webhookSummary;

  const connectionStatus = useMemo(() => resolveStoreConnectionStatus(store), [store]);
  const draftDerivedName = useMemo(
    () => deriveWebsiteNameFromWebhookUrl(urlDraft).websiteName,
    [urlDraft]
  );

  const createdAtLine = formatStoreKeyCreatedAtLine(
    store.webhookSecretCreatedAtMs ?? store.webhookUpdatedAtMs ?? null,
    formatBanglaDateTime
  );
  const lastWebhook = store.lastWebhook;
  const lastWebhookMs = lastWebhook ? parseTimestampMs(lastWebhook.at) : null;

  const handleCopy = async (
    value: string,
    target: 'url' | 'draft_secret' | 'fresh_secret'
  ) => {
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((curr) => (curr === target ? null : curr));
      }, 2000);
    }
  };

  const openFreshChangeForm = () => {
    if (!isActionable) return;
    // Always open a completely fresh empty URL/secret entry — never pre-fill old values
    setUrlDraft('');
    setSecretDraft('');
    setWebsiteNameDraft(store.connectedWebsiteName || '');
    setShowSecretDraft(false);
    setEditingWebsiteName(false);
    setConfirmRemove(false);
    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
    setFreshlySavedSecret(null);
    setIsChanging(true);
  };

  const cancelChangeForm = () => {
    setIsChanging(false);
    setUrlDraft('');
    setSecretDraft('');
    setWebsiteNameDraft('');
    setShowSecretDraft(false);
    setError(null);
  };

  const handleGenerateFreshSecret = () => {
    if (!isActionable) return;
    const fresh = generateWebhookSecret(40);
    setSecretDraft(fresh);
    setShowSecretDraft(true);
    setError(null);
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActionable || saving) return;

    const trimmedUrl = urlDraft.trim();
    const trimmedSecret = secretDraft.trim();
    const trimmedWebsiteName = websiteNameDraft.trim();
    const websiteNameChanged = trimmedWebsiteName !== (store.connectedWebsiteName || '').trim();

    if (!trimmedUrl && !trimmedSecret && !websiteNameChanged) {
      setError('সংরক্ষণ করতে নতুন Webhook URL, Webhook Secret অথবা ওয়েবসাইটের নাম দিন।');
      return;
    }

    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      setError('সঠিক Webhook URL দিন (https:// দিয়ে শুরু হতে হবে)।');
      return;
    }

    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
    setSaving(true);

    try {
      await saveStoreWebhook(store.id, {
        ...(trimmedUrl ? { webhookUrl: trimmedUrl } : {}),
        ...(trimmedSecret ? { webhookSecret: trimmedSecret } : {}),
        ...(websiteNameChanged ? { connectedWebsiteName: trimmedWebsiteName } : {}),
      });

      setIsChanging(false);
      setUrlDraft('');
      setSecretDraft('');
      setWebsiteNameDraft('');
      setShowSecretDraft(false);

      if (trimmedSecret) {
        setFreshlySavedSecret(trimmedSecret);
      } else {
        setSavedNotice('Webhook তথ্য সংরক্ষিত হয়েছে।');
        window.setTimeout(() => setSavedNotice(null), 3500);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Webhook সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineWebsiteName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActionable || savingWebsiteName) return;
    setError(null);
    setSavedNotice(null);
    setSavingWebsiteName(true);
    try {
      await saveStoreWebhook(store.id, {
        connectedWebsiteName: inlineWebsiteName.trim().slice(0, 80),
      });
      setEditingWebsiteName(false);
      setSavedNotice('সংযুক্ত ওয়েবসাইটের নাম সংরক্ষিত হয়েছে।');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ওয়েবসাইটের নাম সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingWebsiteName(false);
    }
  };

  const handleTestConnection = async () => {
    if (!isActionable || testing || !hasSavedUrl) return;
    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
    setConfirmRemove(false);
    setTesting(true);
    try {
      const res = await testStoreWebhookConnection(store.id);
      if (res.ok) {
        setTestResultBanner({
          ok: true,
          messageBn: `সংযোগ পরীক্ষা সফল হয়েছে (HTTP ${String(res.status ?? 200)}) — এখন স্টোরটি সংযুক্ত দেখাচ্ছে।`,
        });
      } else {
        setTestResultBanner({
          ok: false,
          messageBn: res.error
            ? `সংযোগ পরীক্ষা ব্যর্থ হয়েছে: ${res.error}`
            : `সংযোগ পরীক্ষা ব্যর্থ হয়েছে (HTTP ${String(res.status ?? 'ERR')})।`,
        });
      }
    } catch (err: unknown) {
      setTestResultBanner({
        ok: false,
        messageBn: err instanceof Error ? err.message : 'সংযোগ পরীক্ষা করা যায়নি।',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleConfirmRemoveWebhook = async () => {
    if (!isActionable || removing) return;
    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
    setRemoving(true);
    try {
      await saveStoreWebhook(store.id, { clearWebhookUrl: true });
      setConfirmRemove(false);
      setSavedNotice('Webhook URL সরানো হয়েছে — স্টোর এখন সংযোগ বিচ্ছিন্ন।');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Webhook মুছে ফেলা যায়নি।');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      data-testid="webhook-config-card"
      data-store-id={store.id}
      className={`bg-white ${isPlatformStore ? 'rounded-2xl sm:rounded-3xl p-5 sm:p-8' : 'rounded-2xl p-5 sm:p-6'} border border-slate-200 shadow-xs space-y-5`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
            <Webhook className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className={`${isPlatformStore ? 'text-lg sm:text-xl' : 'text-lg'} font-bold text-slate-900 leading-snug break-words`}
              >
                Webhook — পেমেন্টের খবর পাঠানোর ঠিকানা
              </h2>
              <StoreConnectionBadge
                status={connectionStatus}
                testId="webhook-connection-badge"
              />
            </div>
            <p className="text-xs text-slate-600">{connectionStatus.statusDescriptionBn}</p>
          </div>
        </div>

        {isActionable && !isChanging && !freshlySavedSecret && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasSavedUrl && (
              <button
                type="button"
                disabled={testing || saving || removing}
                onClick={() => void handleTestConnection()}
                data-testid="test-webhook-connection-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] disabled:opacity-50 transition-colors shadow-xs"
              >
                {testing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Activity className="w-4 h-4" />
                )}
                {testing ? 'পরীক্ষা হচ্ছে...' : 'সংযোগ পরীক্ষা করুন'}
              </button>
            )}
            {hasSavedWebhook && (
              <button
                type="button"
                disabled={testing || removing}
                onClick={openFreshChangeForm}
                data-testid="change-webhook-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className="w-4 h-4 text-[#0F766E]" />
                পরিবর্তন করুন
              </button>
            )}
            {hasSavedUrl && (
              <button
                type="button"
                disabled={testing || removing}
                onClick={() => setConfirmRemove((v) => !v)}
                data-testid="remove-webhook-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                মুছুন
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inline Remove Confirmation */}
      {confirmRemove && !isChanging && !freshlySavedSecret && (
        <div
          data-testid="confirm-remove-webhook-box"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-950 space-y-2.5"
        >
          <div className="font-bold">Webhook URL মুছে সংযোগ বিচ্ছিন্ন করবেন?</div>
          <p className="text-xs text-rose-900 leading-relaxed">
            Webhook URL সরালে এই স্টোরে আর স্বয়ংক্রিয় পেমেন্টের খবর পাঠানো হবে না এবং স্ট্যাটাস “সংযোগ বিচ্ছিন্ন” দেখাবে।
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={removing}
              onClick={() => setConfirmRemove(false)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-300 bg-white text-xs font-semibold text-rose-900 hover:bg-rose-100"
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={removing}
              onClick={() => void handleConfirmRemoveWebhook()}
              data-testid="confirm-remove-webhook-btn"
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-50"
            >
              {removing ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, সংযোগ বিচ্ছিন্ন করুন'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="webhook-error"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
        >
          <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      {savedNotice && (
        <div
          data-testid="webhook-saved-notice"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{savedNotice}</span>
        </div>
      )}

      {testResultBanner && (
        <div
          data-testid="webhook-test-result-banner"
          className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-sm font-medium ${
            testResultBanner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {testResultBanner.ok ? (
            <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{testResultBanner.messageBn}</span>
        </div>
      )}

      {/* ONE-TIME REVEAL VIEW AFTER SAVING A NEW SECRET */}
      {freshlySavedSecret && (
        <div
          data-testid="fresh-webhook-secret-box"
          className="space-y-4 p-4 sm:p-5 rounded-xl bg-amber-50/80 border border-amber-200"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-[15px] font-semibold text-amber-950 leading-relaxed">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span className="break-words">
                নতুন Webhook Secret সংরক্ষিত হয়েছে এবং পুরনোটি বাতিল হয়েছে। এই Secret মাত্র একবারই সম্পূর্ণ দেখানো হচ্ছে — এখনই কপি করে সংযুক্ত অ্যাপে বসান।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFreshlySavedSecret(null)}
              data-testid="dismiss-fresh-webhook-secret-btn"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-amber-900 hover:bg-amber-100 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              কপি করেছি, বন্ধ করুন
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-slate-800">
                Webhook Secret (সম্পূর্ণ — একবারই দেখা যাবে)
              </label>
              <button
                type="button"
                onClick={() => void handleCopy(freshlySavedSecret, 'fresh_secret')}
                data-testid="copy-fresh-webhook-secret-btn"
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
              data-testid="fresh-webhook-secret-value"
              className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white font-mono text-sm text-slate-950 break-all whitespace-pre-wrap select-all leading-relaxed"
            >
              {freshlySavedSecret}
            </div>
          </div>
        </div>
      )}

      {/* SAVED (LOCKED) SUMMARY — ZERO UNSOLICITED EDITABLE URL INPUTS */}
      {!freshlySavedSecret && !isChanging && hasSavedWebhook && (
        <div
          data-testid="webhook-locked-summary"
          className="space-y-4 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200"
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

          {/* Connected Website Display Name (Derived + Editable) */}
          <div
            data-testid="connected-website-name-row"
            className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Globe className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span>সংযুক্ত ওয়েবসাইটের নাম</span>
              </div>
              {isActionable && !editingWebsiteName && (
                <button
                  type="button"
                  data-testid="edit-connected-website-name-btn"
                  onClick={() => {
                    setInlineWebsiteName(store.connectedWebsiteName || '');
                    setEditingWebsiteName(true);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Pencil className="w-3 h-3" />
                  নাম পরিবর্তন
                </button>
              )}
            </div>

            {editingWebsiteName ? (
              <form onSubmit={handleSaveInlineWebsiteName} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={inlineWebsiteName}
                  onChange={(e) => setInlineWebsiteName(e.target.value)}
                  data-testid="connected-website-name-input"
                  placeholder={connectionStatus.derivedWebsiteName || 'যেমন: SendX BD'}
                  className="flex-1 min-w-[180px] min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <button
                  type="submit"
                  disabled={savingWebsiteName}
                  data-testid="save-connected-website-name-btn"
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0B3B36] disabled:opacity-50"
                >
                  {savingWebsiteName ? 'সংরক্ষণ...' : 'সংরক্ষণ'}
                </button>
                <button
                  type="button"
                  disabled={savingWebsiteName}
                  onClick={() => setEditingWebsiteName(false)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  বাতিল
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  data-testid="connected-website-name-value"
                  className="text-sm font-bold text-slate-900"
                >
                  {connectionStatus.websiteDisplayName || 'নির্ধারিত হয়নি'}
                </span>
                {connectionStatus.websiteDomain && (
                  <span className="text-xs font-mono text-slate-500">
                    ডোমেইন: {connectionStatus.websiteDomain}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Connection Telemetry Grid: Last Success Time + Failure Count + Domain */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-semibold text-slate-500">সর্বশেষ সফল Webhook</div>
              <div
                data-testid="webhook-last-success-time"
                className="text-xs font-bold text-slate-900 mt-1"
              >
                {connectionStatus.lastSuccessAtMs
                  ? formatBanglaDateTime(connectionStatus.lastSuccessAtMs)
                  : 'এখনো সফল হয়নি'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-semibold text-slate-500">ব্যর্থতার সংখ্যা</div>
              <div
                data-testid="webhook-failure-count"
                className={`text-xs font-bold tabular-nums mt-1 ${
                  connectionStatus.failureCount > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {`${connectionStatus.failureCount.toLocaleString('bn-BD')} বার`}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-semibold text-slate-500">সংযুক্ত ডোমেইন</div>
              <div
                data-testid="webhook-connected-domain"
                className="text-xs font-mono font-bold text-slate-900 mt-1 truncate"
                title={connectionStatus.websiteDomain || ''}
              >
                {connectionStatus.websiteDomain || '—'}
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            {/* Saved Webhook URL (masked + Copy) */}
            <div>
              <div className="text-sm font-semibold text-slate-700 mb-1.5">
                Webhook URL (মাস্ক করা)
              </div>
              <div className="flex items-start gap-2">
                <div
                  data-testid="saved-webhook-url-value"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-900 break-all select-none leading-relaxed"
                >
                  {hasSavedUrl
                    ? connectionStatus.maskedWebhookUrl || store.webhookUrl
                    : 'সেট করা হয়নি'}
                </div>
                {hasSavedUrl && (
                  <button
                    type="button"
                    data-testid="copy-webhook-url-btn"
                    onClick={() => void handleCopy(store.webhookUrl, 'url')}
                    className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border text-sm font-semibold transition-colors shrink-0 ${
                      copiedTarget === 'url'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {copiedTarget === 'url' ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" />
                        কপি হয়েছে
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        Copy
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Saved Webhook Secret (read-only masked tail) */}
            <div>
              <div className="text-sm font-semibold text-slate-700 mb-1.5">Webhook Secret</div>
              <div
                data-testid="webhook-secret-locked-preview"
                className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-700 flex flex-wrap items-center justify-between gap-2 select-none"
              >
                <span className="break-all">
                  {hasSavedSecret
                    ? formatMaskedWebhookSecret(store.webhookSecretTail)
                    : 'সেট করা হয়নি'}
                </span>
                {hasSavedSecret && (
                  <span className="text-xs font-sans font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full shrink-0">
                    সেট করা আছে
                  </span>
                )}
              </div>
            </div>
          </div>

          {createdAtLine && (
            <div
              data-testid="webhook-created-at"
              className="text-sm text-slate-700 pt-1 border-t border-slate-200/70"
            >
              {createdAtLine}
            </div>
          )}
        </div>
      )}

      {/* EMPTY / UNSET STATE — HONESTLY RECONCILED WITH LAST-DELIVERY RECORD */}
      {!freshlySavedSecret && !isChanging && !hasSavedWebhook && (
        <div
          data-testid="webhook-empty-box"
          className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span
              data-testid="webhook-unset-status-text"
              className="text-[15px] leading-relaxed text-slate-700"
            >
              {unsetStatusLineBn}
            </span>
            {isActionable && (
              <button
                type="button"
                onClick={openFreshChangeForm}
                data-testid="setup-webhook-btn"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] shadow-xs shrink-0 transition-colors"
              >
                <Webhook className="w-4 h-4" />
                Webhook সেট করুন
              </button>
            )}
          </div>

          {(connectionStatus.lastSuccessAtMs !== null || connectionStatus.failureCount > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/80">
              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">সর্বশেষ সফল Webhook</div>
                <div
                  data-testid="webhook-last-success-time"
                  className="text-xs font-bold text-slate-900 mt-0.5"
                >
                  {connectionStatus.lastSuccessAtMs
                    ? formatBanglaDateTime(connectionStatus.lastSuccessAtMs)
                    : 'এখনো সফল হয়নি'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">ব্যর্থতার সংখ্যা</div>
                <div
                  data-testid="webhook-failure-count"
                  className={`text-xs font-bold tabular-nums mt-0.5 ${
                    connectionStatus.failureCount > 0 ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {`${connectionStatus.failureCount.toLocaleString('bn-BD')} বার`}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* FRESH EMPTY ENTRY FORM (FOR SETUP OR REPLACEMENT — NEVER PRE-FILLED WITH OLD URL/SECRET) */}
      {!freshlySavedSecret && isChanging && (
        <form
          onSubmit={handleSaveWebhook}
          data-testid="webhook-fresh-form"
          className="space-y-4 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200"
        >
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-950 leading-relaxed">
            <AlertTriangle className="w-4.5 h-4.5 text-amber-700 shrink-0 mt-0.5" />
            <span>
              নতুন secret বানালে পুরনোটা মরে যাবে। নতুনটা সাথে সাথে সংযুক্ত অ্যাপেও বসাতে হবে।
            </span>
          </div>

          <div className="space-y-2">
            <label
              htmlFor={`webhook-url-fresh-${store.id}`}
              className="block text-[15px] font-semibold text-slate-800"
            >
              {hasSavedWebhook ? 'নতুন Webhook URL' : 'Webhook URL'}
            </label>
            <input
              id={`webhook-url-fresh-${store.id}`}
              data-testid="webhook-url-fresh-input"
              type="url"
              value={urlDraft}
              onChange={(e) => {
                setUrlDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://your-app.com/api/payverify-webhook"
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
            />
            {draftDerivedName && (
              <p className="text-xs font-medium text-[#0F766E]">
                শনাক্ত করা ওয়েবসাইট নাম: {draftDerivedName}
              </p>
            )}
            {hasSavedUrl && (
              <p className="text-xs text-slate-600">
                নতুন URL লিখলে পুরনো URL বদলে যাবে; ফাঁকা রাখলে আগের URL অপরিবর্তিত থাকবে।
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor={`webhook-website-name-${store.id}`}
              className="block text-[15px] font-semibold text-slate-800"
            >
              সংযুক্ত ওয়েবসাইটের নাম (ঐচ্ছিক)
            </label>
            <input
              id={`webhook-website-name-${store.id}`}
              data-testid="webhook-website-name-input"
              type="text"
              maxLength={80}
              value={websiteNameDraft}
              onChange={(e) => setWebsiteNameDraft(e.target.value)}
              placeholder={
                draftDerivedName ||
                connectionStatus.derivedWebsiteName ||
                'ফাঁকা রাখলে ডোমেইন থেকে স্বয়ংক্রিয়ভাবে নেওয়া হবে (যেমন: sendxbd)'
              }
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
            />
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`webhook-secret-fresh-${store.id}`}
                className="text-[15px] font-semibold text-slate-800"
              >
                {hasSavedSecret ? 'নতুন Webhook Secret' : 'Webhook Secret'}
              </label>
              <button
                type="button"
                data-testid="generate-webhook-secret-btn"
                onClick={handleGenerateFreshSecret}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#0F766E]" />
                নতুন তৈরি করুন
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id={`webhook-secret-fresh-${store.id}`}
                  data-testid="webhook-secret-input"
                  type={showSecretDraft ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={secretDraft}
                  onChange={(e) => {
                    setSecretDraft(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="নতুন secret লিখুন অথবা উপরের 'নতুন তৈরি করুন' চাপুন"
                  className="w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                />
                <button
                  type="button"
                  data-testid="toggle-webhook-secret-visibility-btn"
                  onClick={() => setShowSecretDraft((v) => !v)}
                  aria-label={showSecretDraft ? 'সিক্রেট লুকান' : 'সিক্রেট দেখান'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                >
                  {showSecretDraft ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="button"
                disabled={!secretDraft}
                data-testid="copy-webhook-secret-btn"
                onClick={() => void handleCopy(secretDraft, 'draft_secret')}
                className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 shrink-0"
              >
                {copiedTarget === 'draft_secret' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    কপি হয়েছে
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              এই secret দিয়ে পেমেন্টের খবরে সই করা হয়, যাতে অন্য কেউ ভুয়া খবর পাঠাতে না পারে। এটা API Secret থেকে আলাদা।
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200/80">
            <button
              type="button"
              disabled={saving}
              onClick={cancelChangeForm}
              data-testid="cancel-webhook-change-btn"
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="save-webhook-btn"
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] disabled:opacity-50 shadow-xs transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      )}

      {/* শেষ webhook-এর ফল */}
      <div className="pt-4 border-t border-slate-100 space-y-2">
        <div className="text-[15px] font-semibold text-slate-800">শেষ webhook-এর ফল</div>
        {!lastWebhook ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] leading-relaxed text-slate-700">
            এখনো কোনো পেমেন্টের খবর (webhook) পাঠানো হয়নি।
          </div>
        ) : (
          <div
            data-testid="webhook-last-delivery-box"
            className="space-y-1.5 text-[15px] bg-slate-50 border border-slate-200 rounded-xl px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`px-3 py-0.5 rounded-full border text-sm font-semibold ${
                  lastWebhook.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {lastWebhook.ok ? 'সফল' : 'ব্যর্থ'}
              </span>
              {lastWebhook.isTestPing && (
                <span className="px-2 py-0.5 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold">
                  টেস্ট পিং
                </span>
              )}
              <span className="font-mono text-sm text-slate-800 break-all">
                অর্ডার: {lastWebhook.orderId || '—'}
              </span>
              <span className="font-mono text-sm tabular-nums text-slate-800">
                HTTP: {lastWebhook.status !== undefined ? String(lastWebhook.status) : '—'}
              </span>
              <span className="text-sm text-slate-700">{formatBanglaDateTime(lastWebhookMs)}</span>
              {lastWebhook.error && (
                <span className="font-mono text-sm text-rose-700 break-words">
                  {lastWebhook.error}
                </span>
              )}
            </div>
            {attemptedDestination && (
              <div
                data-testid="webhook-last-delivery-destination"
                className="text-xs text-slate-500 font-mono break-all"
              >
                গন্তব্য: {attemptedDestination}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
