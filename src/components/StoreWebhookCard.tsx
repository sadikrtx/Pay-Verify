import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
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
import { validateStoreWebsiteUrl } from '../lib/checkoutFlow';
import {
  formatStoreKeyCreatedAtLine,
  formatMaskedWebhookSecret,
  resolveWebhookCardSummaryState,
} from '../lib/credentialFormat';
import {
  resolveStoreConnectionStatus,
  resolveWebhookUrlPreservingSaved,
  UNKNOWN_CONNECTED_WEBSITE_BN,
  type ConnectedWebsiteSource,
} from '../lib/webhookConnection';
import type { PayStoreDoc } from '../types/payment';
import { StoreConnectionBadge } from './WalletBadge';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';

export interface StoreWebhookCardProps {
  store: PayStoreDoc;
  canEdit: boolean;
  isPaused?: boolean;
  isPlatformStore?: boolean;
}

const WEBSITE_SOURCE_LABEL_BN: Record<ConnectedWebsiteSource, string | null> = {
  owner_override: 'মালিক নির্ধারিত',
  store_website: 'স্টোর ওয়েবসাইট',
  session_url: 'সেশন থেকে শনাক্ত',
  webhook_host: 'ডোমেইন থেকে শনাক্ত',
  unknown: null,
};

export const StoreWebhookCard: React.FC<StoreWebhookCardProps> = ({
  store,
  canEdit,
  isPaused = false,
  isPlatformStore = false,
}) => {
  const { accountSessions, saveStoreWebhook, testStoreWebhookConnection } = usePayVerify();

  // Connected Website Edit (pre-filled, never wipes saved values)
  const [editingWebsite, setEditingWebsite] = useState(false);
  const [websiteNameDraft, setWebsiteNameDraft] = useState('');
  const [websiteUrlDraft, setWebsiteUrlDraft] = useState('');
  const [savingWebsite, setSavingWebsite] = useState(false);

  // Webhook URL Edit (pre-filled with current saved URL; empty submit keeps old URL)
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [savingUrl, setSavingUrl] = useState(false);

  // Webhook Secret Rotation (dedicated "পরিবর্তন করুন" flow with explicit confirmation warning)
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [secretDraft, setSecretDraft] = useState('');
  const [showSecretDraft, setShowSecretDraft] = useState(false);
  const [savingSecret, setSavingSecret] = useState(false);

  // Explicit remove Webhook URL confirmation
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  // Connection test ping
  const [testing, setTesting] = useState(false);
  const [testResultBanner, setTestResultBanner] = useState<{
    ok: boolean;
    messageBn: string;
  } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // One-time full secret display right after rotating/saving a new secret
  const [freshlySavedSecret, setFreshlySavedSecret] = useState<string | null>(null);

  // Copy states
  const [copiedTarget, setCopiedTarget] = useState<'url' | 'draft_secret' | 'fresh_secret' | null>(
    null
  );

  // Strict per-store isolation: reset transient UI when switching stores
  useEffect(() => {
    setEditingWebsite(false);
    setWebsiteNameDraft(store.connectedWebsiteName || '');
    setWebsiteUrlDraft(store.websiteUrl || '');
    setEditingUrl(false);
    setUrlDraft(store.webhookUrl || '');
    setRotatingSecret(false);
    setSecretDraft('');
    setShowSecretDraft(false);
    setConfirmRemove(false);
    setTestResultBanner(null);
    setError(null);
    setSavedNotice(null);
    setFreshlySavedSecret(null);
    setCopiedTarget(null);
  }, [store.id]);

  const isActionable = canEdit && !isPaused;
  const webhookSummary = resolveWebhookCardSummaryState(store);
  const { hasSavedUrl, hasSavedSecret, attemptedDestination, unsetStatusLineBn } = webhookSummary;

  const storeSessionsForDetection = useMemo(
    () => accountSessions.filter((s) => s.storeId === store.id),
    [accountSessions, store.id]
  );

  const connectionStatus = useMemo(
    () => resolveStoreConnectionStatus(store, storeSessionsForDetection),
    [store, storeSessionsForDetection]
  );

  const createdAtLine = formatStoreKeyCreatedAtLine(
    store.webhookSecretCreatedAtMs ?? store.webhookUpdatedAtMs ?? null,
    formatBanglaDateTime
  );
  const lastWebhook = store.lastWebhook;
  const lastWebhookMs = lastWebhook ? parseTimestampMs(lastWebhook.at) : null;
  const websiteSourceBadge = WEBSITE_SOURCE_LABEL_BN[connectionStatus.websiteSource];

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

  // Pre-filled Edit for Connected Website (name + URL)
  const openWebsiteEdit = () => {
    if (!isActionable) return;
    setWebsiteNameDraft(store.connectedWebsiteName || '');
    setWebsiteUrlDraft(store.websiteUrl || '');
    setEditingWebsite(true);
    setError(null);
    setSavedNotice(null);
  };

  const handleSaveWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActionable || savingWebsite) return;

    const trimmedName = websiteNameDraft.trim().slice(0, 80);
    const trimmedUrl = websiteUrlDraft.trim();

    if (trimmedUrl) {
      const check = validateStoreWebsiteUrl(trimmedUrl);
      if (!check.valid) {
        setError(check.errorBn || 'সঠিক ওয়েবসাইট URL লিখুন (https:// দিয়ে শুরু হতে হবে)।');
        return;
      }
    }

    const existingName = (store.connectedWebsiteName || '').trim();
    const existingUrl = (store.websiteUrl || '').trim();

    // Safeguard: empty submit keeps existing saved values
    const nextNameToSave = trimmedName || existingName;
    const nextUrlToSave = trimmedUrl ? validateStoreWebsiteUrl(trimmedUrl).normalized : existingUrl;

    const nameChanged = nextNameToSave !== existingName;
    const urlChanged = nextUrlToSave !== existingUrl;

    if (!nameChanged && !urlChanged) {
      setEditingWebsite(false);
      return;
    }

    setError(null);
    setSavedNotice(null);
    setSavingWebsite(true);
    try {
      await saveStoreWebhook(store.id, {
        ...(nameChanged ? { connectedWebsiteName: nextNameToSave } : {}),
        ...(urlChanged ? { websiteUrl: nextUrlToSave } : {}),
      });
      setEditingWebsite(false);
      setSavedNotice('সংযুক্ত ওয়েবসাইটের তথ্য সংরক্ষিত হয়েছে।');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'ওয়েবসাইটের তথ্য সংরক্ষণ করা যায়নি।'));
    } finally {
      setSavingWebsite(false);
    }
  };

  const handleResetWebsiteOverride = async () => {
    if (!isActionable || savingWebsite) return;
    setError(null);
    setSavedNotice(null);
    setSavingWebsite(true);
    try {
      await saveStoreWebhook(store.id, { clearConnectedWebsiteName: true });
      setWebsiteNameDraft('');
      setEditingWebsite(false);
      setSavedNotice('ওয়েবসাইটের নাম স্বয়ংক্রিয় শনাক্তকরণে ফিরিয়ে নেওয়া হয়েছে।');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'ওয়েবসাইটের নাম পরিবর্তন করা যায়নি।'));
    } finally {
      setSavingWebsite(false);
    }
  };

  // Pre-filled Edit for Webhook URL (NEVER blank existing saved URL)
  const openWebhookUrlEdit = () => {
    if (!isActionable) return;
    setUrlDraft(store.webhookUrl || '');
    setEditingUrl(true);
    setConfirmRemove(false);
    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
  };

  const handleSaveWebhookUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActionable || savingUrl) return;

    const resolvedUrl = resolveWebhookUrlPreservingSaved(urlDraft, store.webhookUrl, false);
    if (!resolvedUrl) {
      setError('সঠিক Webhook URL দিন (https:// দিয়ে শুরু হতে হবে)।');
      return;
    }
    if (!/^https?:\/\//i.test(resolvedUrl)) {
      setError('সঠিক Webhook URL দিন (https:// দিয়ে শুরু হতে হবে)।');
      return;
    }

    if (resolvedUrl === (store.webhookUrl || '').trim()) {
      setEditingUrl(false);
      setSavedNotice('পূর্বের Webhook URL অপরিবর্তিত রাখা হয়েছে।');
      window.setTimeout(() => setSavedNotice(null), 3000);
      return;
    }

    setError(null);
    setSavedNotice(null);
    setTestResultBanner(null);
    setSavingUrl(true);
    try {
      await saveStoreWebhook(store.id, { webhookUrl: resolvedUrl });
      setEditingUrl(false);
      setSavedNotice('Webhook URL সংরক্ষিত হয়েছে।');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'Webhook URL সংরক্ষণ করা যায়নি।'));
    } finally {
      setSavingUrl(false);
    }
  };

  // Dedicated Secret Rotation ("পরিবর্তন করুন") — NEVER touches Webhook URL or Website fields
  const openSecretRotate = () => {
    if (!isActionable) return;
    setSecretDraft('');
    setShowSecretDraft(false);
    setRotatingSecret(true);
    setConfirmRemove(false);
    setFreshlySavedSecret(null);
    setError(null);
    setSavedNotice(null);
  };

  const handleGenerateFreshSecret = () => {
    if (!isActionable) return;
    const fresh = generateWebhookSecret(40);
    setSecretDraft(fresh);
    setShowSecretDraft(true);
    setError(null);
  };

  const handleSaveRotatedSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActionable || savingSecret) return;

    const trimmedSecret = secretDraft.trim();
    if (!trimmedSecret) {
      setError('নতুন Webhook Secret লিখুন অথবা "নতুন তৈরি করুন" বাটনে চাপুন।');
      return;
    }

    setError(null);
    setSavedNotice(null);
    setSavingSecret(true);
    try {
      await saveStoreWebhook(store.id, { webhookSecret: trimmedSecret });
      setRotatingSecret(false);
      setSecretDraft('');
      setShowSecretDraft(false);
      setFreshlySavedSecret(trimmedSecret);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'Webhook Secret পরিবর্তন করা যায়নি।'));
    } finally {
      setSavingSecret(false);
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
        messageBn: formatFirestoreErrorMessageBn(err, 'সংযোগ পরীক্ষা করা যায়নি।'),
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
      setEditingUrl(false);
      setSavedNotice('Webhook URL সরানো হয়েছে — স্টোর এখন বিচ্ছিন্ন।');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err: unknown) {
      setError(formatFirestoreErrorMessageBn(err, 'Webhook মুছে ফেলা যায়নি।'));
    } finally {
      setRemoving(false);
    }
  };

  const isBusy = savingWebsite || savingUrl || savingSecret || removing || testing;

  return (
    <div
      data-testid="webhook-config-card"
      data-store-id={store.id}
      className={`bg-white ${isPlatformStore ? 'rounded-2xl sm:rounded-3xl p-5 sm:p-8' : 'rounded-2xl p-5 sm:p-6'} border border-slate-200 shadow-xs space-y-5`}
    >
      {/* Card Header: Status Badge + Test Button */}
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

        {isActionable && hasSavedUrl && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleTestConnection()}
              data-testid="test-webhook-connection-btn"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] disabled:opacity-50 transition-colors shadow-xs"
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Activity className="w-4 h-4" />
              )}
              {testing ? 'পরীক্ষা হচ্ছে...' : 'সংযোগ পরীক্ষা'}
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banners */}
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

      {/* ONE-TIME REVEAL VIEW AFTER ROTATING SECRET */}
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

      {/* SECTION 1: Connected Website (Auto-detected + Pre-filled Edit) */}
      <div
        data-testid="connected-website-name-row"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Globe className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>সংযুক্ত ওয়েবসাইট</span>
            {websiteSourceBadge && (
              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-600">
                {websiteSourceBadge}
              </span>
            )}
          </div>

          {isActionable && !editingWebsite && (
            <button
              type="button"
              disabled={isBusy}
              data-testid="edit-connected-website-btn"
              onClick={openWebsiteEdit}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-[#0F766E]" />
              সম্পাদনা
            </button>
          )}
        </div>

        {editingWebsite ? (
          <form
            onSubmit={handleSaveWebsite}
            data-testid="connected-website-edit-form"
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor={`connected-website-name-${store.id}`}
                  className="block text-xs font-semibold text-slate-700"
                >
                  ওয়েবসাইটের নাম (ঐচ্ছিক)
                </label>
                <input
                  id={`connected-website-name-${store.id}`}
                  type="text"
                  maxLength={80}
                  value={websiteNameDraft}
                  onChange={(e) => setWebsiteNameDraft(e.target.value)}
                  data-testid="connected-website-name-input"
                  placeholder={connectionStatus.websiteDomain || 'যেমন: আমার অনলাইন শপ'}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`connected-website-url-${store.id}`}
                  className="block text-xs font-semibold text-slate-700"
                >
                  ওয়েবসাইট URL (https://)
                </label>
                <input
                  id={`connected-website-url-${store.id}`}
                  type="url"
                  maxLength={512}
                  value={websiteUrlDraft}
                  onChange={(e) => {
                    setWebsiteUrlDraft(e.target.value);
                    if (error) setError(null);
                  }}
                  data-testid="connected-website-url-input"
                  placeholder="https://your-website.com"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500">
              ফাঁকা রেখে সংরক্ষণ করলে পূর্বের মান অপরিবর্তিত থাকবে। এখানে সেট করা ওয়েবসাইট স্বয়ংক্রিয় শনাক্তকরণকে ওভাররাইড করবে।
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                {store.connectedWebsiteName && (
                  <button
                    type="button"
                    disabled={savingWebsite}
                    onClick={() => void handleResetWebsiteOverride()}
                    data-testid="reset-website-name-override-btn"
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline"
                  >
                    স্বয়ংক্রিয় শনাক্তকরণে ফিরুন
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingWebsite}
                  onClick={() => {
                    setEditingWebsite(false);
                    setError(null);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingWebsite}
                  data-testid="save-connected-website-btn"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0B3B36] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingWebsite ? 'সংরক্ষণ...' : 'সংরক্ষণ'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200/90 px-3.5 py-2.5">
            {connectionStatus.websiteUnknown ? (
              <span
                data-testid="connected-website-name-value"
                className="text-sm font-medium text-slate-500"
              >
                {UNKNOWN_CONNECTED_WEBSITE_BN}
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <span
                  data-testid="connected-website-name-value"
                  className="text-sm font-bold text-slate-900 break-all"
                >
                  {connectionStatus.websiteDisplayName}
                </span>
                {connectionStatus.websiteDomain &&
                  connectionStatus.websiteDomain !== connectionStatus.websiteDisplayName && (
                    <a
                      href={connectionStatus.websiteUrl || `https://${connectionStatus.websiteDomain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="webhook-connected-domain"
                      className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#0F766E] hover:underline break-all"
                    >
                      <span>{connectionStatus.websiteDomain}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
                {connectionStatus.websiteDomain &&
                  connectionStatus.websiteDomain === connectionStatus.websiteDisplayName && (
                    <a
                      href={connectionStatus.websiteUrl || `https://${connectionStatus.websiteDomain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="webhook-connected-domain"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                    >
                      <span>খুলুন</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: Connection Metrics (Last Success + Failure Count) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="text-xs font-semibold text-slate-500">সর্বশেষ সফল</div>
          <div
            data-testid="webhook-last-success-time"
            className="text-sm font-bold text-slate-900 mt-1"
          >
            {connectionStatus.lastSuccessAtMs
              ? formatBanglaDateTime(connectionStatus.lastSuccessAtMs)
              : 'এখনো সফল হয়নি'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="text-xs font-semibold text-slate-500">ব্যর্থতার সংখ্যা</div>
          <div
            data-testid="webhook-failure-count"
            className={`text-sm font-bold tabular-nums mt-1 ${
              connectionStatus.failureCount > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {`${connectionStatus.failureCount.toLocaleString('bn-BD')} বার`}
          </div>
        </div>
      </div>

      {/* SECTION 3: Webhook URL (Pre-filled Edit + Copy + Explicit Remove) */}
      <div
        data-testid="webhook-url-section"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-900">Webhook URL</span>
            {hasSavedUrl && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                <Lock className="w-3 h-3" />
                সংরক্ষিত
              </span>
            )}
          </div>

          {isActionable && !editingUrl && (
            <div className="flex flex-wrap items-center gap-2">
              {hasSavedUrl ? (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={openWebhookUrlEdit}
                    data-testid="edit-webhook-url-btn"
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#0F766E]" />
                    সম্পাদনা
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmRemove((v) => !v)}
                    data-testid="remove-webhook-btn"
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    মুছুন
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={openWebhookUrlEdit}
                  data-testid="setup-webhook-btn"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0B3B36] disabled:opacity-50 transition-colors"
                >
                  <Webhook className="w-3.5 h-3.5" />
                  Webhook URL যোগ করুন
                </button>
              )}
            </div>
          )}
        </div>

        {/* Inline Remove Confirmation */}
        {confirmRemove && !editingUrl && (
          <div
            data-testid="confirm-remove-webhook-box"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-950 space-y-2.5"
          >
            <div className="font-bold">Webhook URL মুছে সংযোগ বিচ্ছিন্ন করবেন?</div>
            <p className="text-xs text-rose-900 leading-relaxed">
              Webhook URL সরালে এই স্টোরে আর স্বয়ংক্রিয় পেমেন্টের খবর পাঠানো হবে না এবং স্ট্যাটাস “বিচ্ছিন্ন” দেখাবে।
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemove(false)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-rose-300 bg-white text-xs font-semibold text-rose-900 hover:bg-rose-100"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleConfirmRemoveWebhook()}
                data-testid="confirm-remove-webhook-btn"
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-50"
              >
                {removing ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
              </button>
            </div>
          </div>
        )}

        {editingUrl ? (
          <form
            onSubmit={handleSaveWebhookUrl}
            data-testid="webhook-url-edit-form"
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
          >
            <div className="space-y-1.5">
              <label
                htmlFor={`webhook-url-edit-${store.id}`}
                className="block text-xs font-semibold text-slate-700"
              >
                Webhook URL
              </label>
              <input
                id={`webhook-url-edit-${store.id}`}
                data-testid="webhook-url-edit-input"
                type="url"
                value={urlDraft}
                onChange={(e) => {
                  setUrlDraft(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="https://your-app.com/api/payverify-webhook"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
              {hasSavedUrl && (
                <p className="text-xs text-slate-500">
                  বর্তমান সংরক্ষিত URL এখানে দেখানো আছে। ফাঁকা রেখে সংরক্ষণ করলে পুরনো URL অপরিবর্তিত থাকবে।
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingUrl}
                onClick={() => {
                  setEditingUrl(false);
                  setUrlDraft(store.webhookUrl || '');
                  setError(null);
                }}
                data-testid="cancel-webhook-url-edit-btn"
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={savingUrl}
                data-testid="save-webhook-url-btn"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0B3B36] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingUrl ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </form>
        ) : hasSavedUrl ? (
          <div className="flex items-start gap-2">
            <div
              data-testid="saved-webhook-url-value"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-900 break-all select-none leading-relaxed"
            >
              {connectionStatus.maskedWebhookUrl || store.webhookUrl}
            </div>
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
          </div>
        ) : (
          <div
            data-testid="webhook-unset-status-text"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-600"
          >
            {unsetStatusLineBn}
          </div>
        )}
      </div>

      {/* SECTION 4: Webhook Secret ("পরিবর্তন করুন" strictly for rotating/regenerating secret) */}
      <div
        data-testid="webhook-secret-section"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-900">Webhook Secret</span>
            {hasSavedSecret && (
              <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                সেট করা আছে
              </span>
            )}
          </div>

          {isActionable && !rotatingSecret && (
            <button
              type="button"
              disabled={isBusy}
              onClick={openSecretRotate}
              data-testid="rotate-webhook-secret-btn"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#0F766E]" />
              {hasSavedSecret ? 'পরিবর্তন করুন' : 'Secret সেট করুন'}
            </button>
          )}
        </div>

        {rotatingSecret ? (
          <form
            onSubmit={handleSaveRotatedSecret}
            data-testid="webhook-secret-rotate-form"
            className="space-y-3.5 rounded-xl border border-amber-200 bg-white p-4"
          >
            {hasSavedSecret && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  নতুন Webhook Secret সংরক্ষণ করলে পুরনো Secret সাথে সাথে বাতিল হয়ে যাবে। নতুন Secret সংযুক্ত অ্যাপেও বসাতে হবে। আপনার Webhook URL অপরিবর্তিত থাকবে।
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`webhook-secret-rotate-${store.id}`}
                className="text-xs font-semibold text-slate-800"
              >
                {hasSavedSecret ? 'নতুন Webhook Secret' : 'Webhook Secret'}
              </label>
              <button
                type="button"
                data-testid="generate-webhook-secret-btn"
                onClick={handleGenerateFreshSecret}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#0F766E]" />
                নতুন তৈরি করুন
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id={`webhook-secret-rotate-${store.id}`}
                  data-testid="webhook-secret-input"
                  type={showSecretDraft ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={secretDraft}
                  onChange={(e) => {
                    setSecretDraft(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="নতুন secret লিখুন অথবা 'নতুন তৈরি করুন' চাপুন"
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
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
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 shrink-0"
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
              এই secret দিয়ে পেমেন্টের খবরে সই করা হয়, যাতে অন্য কেউ ভুয়া খবর পাঠাতে না পারে।
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingSecret}
                onClick={() => {
                  setRotatingSecret(false);
                  setSecretDraft('');
                  setShowSecretDraft(false);
                  setError(null);
                }}
                data-testid="cancel-webhook-secret-rotate-btn"
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={savingSecret}
                data-testid="save-webhook-secret-btn"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0B3B36] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingSecret
                  ? 'সংরক্ষণ হচ্ছে...'
                  : hasSavedSecret
                    ? 'নিশ্চিত করে পরিবর্তন করুন'
                    : 'Secret সংরক্ষণ করুন'}
              </button>
            </div>
          </form>
        ) : (
          <div
            data-testid="webhook-secret-locked-preview"
            className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-sm text-slate-700 flex flex-wrap items-center justify-between gap-2 select-none"
          >
            <span className="break-all">
              {hasSavedSecret
                ? formatMaskedWebhookSecret(store.webhookSecretTail)
                : 'সেট করা হয়নি'}
            </span>
            {createdAtLine && (
              <span
                data-testid="webhook-created-at"
                className="text-xs font-sans text-slate-500"
              >
                {createdAtLine}
              </span>
            )}
          </div>
        )}
      </div>

      {/* SECTION 5: Last Webhook Delivery Result */}
      <div className="pt-4 border-t border-slate-100 space-y-2">
        <div className="text-[15px] font-semibold text-slate-800">শেষ webhook-এর ফল</div>
        {!lastWebhook ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
            এখনো কোনো পেমেন্টের খবর (webhook) পাঠানো হয়নি।
          </div>
        ) : (
          <div
            data-testid="webhook-last-delivery-box"
            className="space-y-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`px-3 py-0.5 rounded-full border text-xs font-semibold ${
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
              <span className="font-mono text-xs text-slate-800 break-all">
                অর্ডার: {lastWebhook.orderId || '—'}
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-800">
                HTTP: {lastWebhook.status !== undefined ? String(lastWebhook.status) : '—'}
              </span>
              <span className="text-xs text-slate-700">{formatBanglaDateTime(lastWebhookMs)}</span>
              {lastWebhook.error && (
                <span className="font-mono text-xs text-rose-700 break-words">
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
