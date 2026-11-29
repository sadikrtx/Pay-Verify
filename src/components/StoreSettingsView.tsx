import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Palette,
  RefreshCw,
  Save,
  Store,
  Trash2,
  UserPlus,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/connectors';
import { generateWebhookSecret } from '../lib/crypto';
import { formatBanglaDateTime, parseTimestampMs } from '../lib/money';
import { DEFAULT_STORE_ACCENT, type StoreMemberRole } from '../types/payment';
import { PaymentMethodsManager } from './PaymentMethodsManager';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { XadikConnectorStatusLine } from './XadikConnectorStatusLine';

const ROLE_LABELS_BN: Record<StoreMemberRole, string> = {
  'co-owner': 'সহ-মালিক (Co-owner)',
  manager: 'ম্যানেজার (Manager)',
  viewer: 'দর্শক (Viewer)',
};

type PendingConfirmAction =
  | { kind: 'rotate_key' }
  | { kind: 'remove_member'; uid: string }
  | null;

interface StoreSettingsViewProps {
  onOpenXadikConnector?: () => void;
}

export const StoreSettingsView: React.FC<StoreSettingsViewProps> = ({
  onOpenXadikConnector,
}) => {
  const {
    account,
    platformConfig,
    selectedStore,
    selectedStorePermissions,
    selectedStoreIsPaused,
    effectivePlan,
    saveStorePaymentMethods,
    saveStoreSettings,
    rotateStoreKey,
    addStoreMember,
    removeStoreMember,
  } = usePayVerify();

  const [name, setName] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedWebhookSecret, setCopiedWebhookSecret] = useState(false);
  const [confirmReplaceSecret, setConfirmReplaceSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  // Store Key Rotation Modal (one-time display)
  const [rotating, setRotating] = useState(false);
  const [newStoreKey, setNewStoreKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedStoreId, setCopiedStoreId] = useState(false);

  // Team Member Form
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<StoreMemberRole>('manager');
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberSuccess, setMemberSuccess] = useState<string | null>(null);

  // Lightweight confirmation for destructive actions (NO re-login prompt)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction>(null);

  useEffect(() => {
    if (!selectedStore) return;
    setName(selectedStore.name);
    setUniquePaisa(selectedStore.uniquePaisa);
    setSessionMinutes(selectedStore.sessionMinutes);
    setLogoUrl(selectedStore.logoUrl);
    setAccentColor(selectedStore.accentColor || DEFAULT_STORE_ACCENT);
    setWebhookUrl(selectedStore.webhookUrl);
    setWebhookSecretInput('');
    setShowWebhookSecret(false);
    setCopiedWebhookUrl(false);
    setCopiedWebhookSecret(false);
    setConfirmReplaceSecret(false);
    setError(null);
    setSavedNotice(false);
  }, [selectedStore]);

  if (!selectedStore) {
    return (
      <div className="space-y-5 max-w-4xl">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">স্টোর সেটিংস</h1>
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center text-[15px] leading-relaxed text-slate-700 shadow-xs">
          প্রথমে একটি স্টোর নির্বাচন করুন অথবা নতুন স্টোর তৈরি করুন।
        </div>
      </div>
    );
  }

  const canEdit = selectedStorePermissions.canEditSettings && !selectedStoreIsPaused;
  const lastWebhook = selectedStore.lastWebhook;
  const lastWebhookMs = lastWebhook ? parseTimestampMs(lastWebhook.at) : null;

  const persistStoreSettings = async () => {
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      await saveStoreSettings(selectedStore.id, {
        name,
        uniquePaisa,
        sessionMinutes,
        logoUrl,
        accentColor,
        webhookUrl,
        webhookSecret: webhookSecretInput || undefined,
      });
      setWebhookSecretInput('');
      setShowWebhookSecret(false);
      setCopiedWebhookSecret(false);
      setConfirmReplaceSecret(false);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const applyFreshGeneratedSecret = () => {
    const fresh = generateWebhookSecret(40);
    setWebhookSecretInput(fresh);
    setConfirmReplaceSecret(false);
    setCopiedWebhookSecret(false);
  };

  const handleGenerateWebhookSecretClick = () => {
    if (!canEdit) return;
    if (webhookSecretInput.length > 0) {
      setConfirmReplaceSecret(true);
      return;
    }
    applyFreshGeneratedSecret();
  };

  const handleCopyWebhookUrl = async () => {
    const cleanUrl = webhookUrl.trim();
    if (!cleanUrl) return;
    const ok = await copyTextToClipboard(cleanUrl);
    if (ok) {
      setCopiedWebhookUrl(true);
      window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
    }
  };

  const handleCopyWebhookSecret = async () => {
    if (!webhookSecretInput) return;
    const ok = await copyTextToClipboard(webhookSecretInput);
    if (ok) {
      setCopiedWebhookSecret(true);
      window.setTimeout(() => setCopiedWebhookSecret(false), 2000);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    await persistStoreSettings();
  };

  const executeRotateKey = async () => {
    setError(null);
    setRotating(true);
    try {
      const rawKey = await rotateStoreKey(selectedStore.id);
      setNewStoreKey(rawKey);
      setCopiedKey(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'স্টোর কী পরিবর্তন করা যায়নি।');
    } finally {
      setRotating(false);
    }
  };

  const handleCopyKey = async () => {
    if (!newStoreKey) return;
    const ok = await copyTextToClipboard(newStoreKey);
    if (ok) {
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStoreIsPaused) return;
    await executeAddMember(memberEmail.trim(), memberRole);
  };

  const executeAddMember = async (email: string, role: StoreMemberRole) => {
    setMemberError(null);
    setMemberSuccess(null);
    setMemberBusy(true);
    try {
      await addStoreMember(selectedStore.id, email, role);
      setMemberEmail('');
      setMemberSuccess('মেম্বার সফলভাবে যুক্ত হয়েছেন।');
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'মেম্বার যুক্ত করা যায়নি।');
    } finally {
      setMemberBusy(false);
    }
  };

  const executeRemoveMember = async (uid: string) => {
    setMemberError(null);
    setMemberSuccess(null);
    setMemberBusy(true);
    try {
      await removeStoreMember(selectedStore.id, uid);
      setMemberSuccess('মেম্বার সরানো হয়েছে।');
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'মেম্বার সরানো যায়নি।');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleConfirmDestructive = async () => {
    const action = pendingConfirm;
    setPendingConfirm(null);
    if (!action) return;
    if (action.kind === 'rotate_key') {
      await executeRotateKey();
    } else if (action.kind === 'remove_member') {
      await executeRemoveMember(action.uid);
    }
  };

  const memberEntries = Object.entries(selectedStore.memberRoles) as Array<
    [string, StoreMemberRole]
  >;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">স্টোর সেটিংস</h1>
        <div className="flex flex-wrap items-center gap-2">
          {selectedStoreIsPaused && (
            <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-sm font-semibold text-amber-900">
              প্ল্যান লিমিটের বাইরে — পজ
            </span>
          )}
          <span className="px-3 py-1 rounded-full bg-white border border-slate-200 text-sm font-semibold text-slate-800">
            আপনার ভূমিকা: {selectedStorePermissions.roleLabelBn}
          </span>
        </div>
      </div>

      {selectedStoreIsPaused && (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-[15px] leading-relaxed text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <span className="break-words">
            <strong>প্ল্যান লিমিটের বাইরে — পজ:</strong> আপনার বর্তমান প্ল্যানের স্টোর সীমার বাইরে থাকায় এই স্টোরটি শুধু পড়ার জন্য পজ করা আছে। প্ল্যান আপগ্রেড বা লিমিট বাড়ালে এটি স্বয়ংক্রিয়ভাবে পুনরায় চালু হবে।
          </span>
        </div>
      )}

      {!selectedStoreIsPaused && !selectedStorePermissions.canEditSettings && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-[15px] leading-relaxed text-amber-950">
          এই স্টোরে আপনার ভূমিকা ({selectedStorePermissions.roleLabelBn}) হওয়ায় সেটিংস পরিবর্তন করা যাবে না।
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-[15px] leading-relaxed text-rose-800">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="flex items-center gap-2.5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-[15px] leading-relaxed font-medium text-emerald-900">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          <span>স্টোর সেটিংস সংরক্ষিত হয়েছে।</span>
        </div>
      )}

      {/* স্টোর পরিচিতি ও Store ID কপি কার্ড */}
      <div
        data-testid="store-settings-id-card"
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-base sm:text-lg font-bold text-slate-900 break-words">
                {selectedStore.name}
              </span>
              <span
                className={`px-3 py-0.5 rounded-full border text-sm font-semibold ${
                  selectedStoreIsPaused
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {selectedStoreIsPaused ? 'পজ করা' : 'সক্রিয়'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold text-slate-700">Store ID:</span>
              <code
                data-testid="store-settings-store-id"
                className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 font-mono text-sm text-slate-900 break-all select-all"
              >
                {selectedStore.id}
              </code>
            </div>
            <p className="text-[15px] leading-relaxed text-slate-700 break-words">
              API ডকুমেন্টেশন বা XADIK AI-এর মতো এক্সটার্নাল অ্যাপে এই স্টোর যুক্ত করতে Store ID-টি কপি করুন।
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="copy-store-id-btn"
          onClick={() => {
            void copyTextToClipboard(selectedStore.id).then((ok) => {
              if (ok) {
                setCopiedStoreId(true);
                window.setTimeout(() => setCopiedStoreId(false), 2000);
              }
            });
          }}
          className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors shrink-0 min-h-[44px] ${
            copiedStoreId
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
          }`}
        >
          {copiedStoreId ? (
            <>
              <Check className="w-4 h-4 text-emerald-600" />
              কপি হয়েছে
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              Store ID কপি করুন
            </>
          )}
        </button>
      </div>

      {/* Unified Single-Source Payment Methods & Numbers (independent explicit save per number) */}
      <section className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <h2 className="text-lg font-bold text-slate-900">রিসিভিং পেমেন্ট নম্বর ও মাধ্যম</h2>
          <span className="text-sm leading-relaxed text-slate-700">
            পেমেন্ট পেজ সেটিংস এবং স্টোর সেটিংস একই তালিকা ব্যবহার করে
          </span>
        </div>
        <PaymentMethodsManager
          store={selectedStore}
          canEdit={canEdit}
          onSaveMethods={(nextAccounts, nextEnabled) =>
            saveStorePaymentMethods(selectedStore.id, nextAccounts, nextEnabled)
          }
          showBulkRuleBar={false}
          showHonestCustomerPreview
          layout="grid"
        />
      </section>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Store General + Payment Page Branding */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
              <Palette className="w-4.5 h-4.5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">স্টোর তথ্য ও পেমেন্ট পেজ ব্র্যান্ডিং</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <div>
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                স্টোরের নাম
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                সেশনের মেয়াদ (মিনিট)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                required
                disabled={!canEdit}
                value={sessionMinutes}
                onChange={(e) => setSessionMinutes(Number(e.target.value))}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] tabular-nums text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                লোগো URL (ঐচ্ছিক)
              </label>
              <input
                type="url"
                disabled={!canEdit}
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://your-shop.com/logo.png"
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                অ্যাকসেন্ট রঙ
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  disabled={!canEdit}
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="w-12 h-[46px] rounded-xl border border-slate-300 p-1 bg-white cursor-pointer disabled:opacity-50 shrink-0"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  maxLength={7}
                  className="flex-1 min-w-0 min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-100">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[15px] font-semibold text-slate-900 leading-snug">
                ইউনিক পয়সা চালু করুন (uniquePaisa)
              </div>
              <p className="text-[15px] leading-relaxed text-slate-700 break-words">
                একই সময়ে সমপরিমাণ অর্ডার আলাদা করতে সামান্য পয়সা যোগ হয়
              </p>
            </div>
            <button
              type="button"
              disabled={!canEdit}
              role="switch"
              aria-checked={uniquePaisa}
              aria-label="ইউনিক পয়সা চালু বা বন্ধ করুন"
              onClick={() => setUniquePaisa((v) => !v)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                uniquePaisa ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition-transform ${
                  uniquePaisa ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Webhook — পেমেন্টের খবর পাঠানোর ঠিকানা (আলাদা পরিষ্কার কার্ড) */}
        <div
          data-testid="webhook-config-card"
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5"
        >
          {/* Header + Corner Generate Button + Adjacent Warning */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3.5 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                <Webhook className="w-5 h-5" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug break-words">
                Webhook — পেমেন্টের খবর পাঠানোর ঠিকানা
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 lg:max-w-lg lg:justify-end">
              <p className="text-sm leading-relaxed text-amber-950 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 break-words">
                নতুন secret বানালে পুরনোটা মরে যাবে। নতুনটা সাথে সাথে connected app-এর (যেমন XADIK AI) connector-এও বসাতে হবে।
              </p>
              <button
                type="button"
                disabled={!canEdit}
                data-testid="generate-webhook-secret-btn"
                onClick={handleGenerateWebhookSecretClick}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 shrink-0 transition-colors"
              >
                <RefreshCw className="w-4 h-4 text-[#0F766E]" />
                Generate
              </button>
            </div>
          </div>

          {/* Row 1: Webhook URL + Copy button */}
          <div className="space-y-2">
            <label
              htmlFor="store-webhook-url-input"
              className="block text-[15px] font-semibold text-slate-800"
            >
              Webhook URL
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                id="store-webhook-url-input"
                type="url"
                disabled={!canEdit}
                value={webhookUrl}
                onChange={(e) => {
                  setWebhookUrl(e.target.value);
                  if (copiedWebhookUrl) setCopiedWebhookUrl(false);
                }}
                placeholder="https://your-shop.com/api/payverify-webhook"
                className="flex-1 min-w-0 min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
              <button
                type="button"
                disabled={!webhookUrl.trim()}
                data-testid="copy-webhook-url-btn"
                onClick={() => void handleCopyWebhookUrl()}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[46px] px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors shrink-0 disabled:opacity-50 ${
                  copiedWebhookUrl
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {copiedWebhookUrl ? (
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
          </div>

          {/* Row 2: Webhook Secret (শেষ ৪ অক্ষর + "সেট করা আছে" সবুজ pill) */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="store-webhook-secret-input"
                className="text-[15px] font-semibold text-slate-800"
              >
                Webhook Secret
              </label>
              {selectedStore.webhookSecretSet && (
                <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  সেট করা আছে
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                {selectedStore.webhookSecretSet && !webhookSecretInput ? (
                  <div
                    data-testid="webhook-secret-locked-preview"
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm sm:text-[15px] text-slate-900 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="break-all">whsec_••••••••••••••••••••9042</span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 font-sans text-xs font-semibold text-emerald-800 shrink-0">
                      সেট করা আছে
                    </span>
                  </div>
                ) : (
                  <>
                    <input
                      id="store-webhook-secret-input"
                      data-testid="webhook-secret-input"
                      type={showWebhookSecret ? 'text' : 'password'}
                      disabled={!canEdit}
                      autoComplete="new-password"
                      value={webhookSecretInput}
                      onChange={(e) => {
                        setWebhookSecretInput(e.target.value);
                        if (confirmReplaceSecret) setConfirmReplaceSecret(false);
                        if (copiedWebhookSecret) setCopiedWebhookSecret(false);
                      }}
                      placeholder={
                        selectedStore.webhookSecretSet
                          ? 'নতুন secret বানাতে উপরের Generate বোতাম চাপুন'
                          : 'নতুন secret লিখুন বা উপরের Generate চাপুন'
                      }
                      className="w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                    <button
                      type="button"
                      disabled={!canEdit}
                      data-testid="toggle-webhook-secret-visibility-btn"
                      onClick={() => setShowWebhookSecret((v) => !v)}
                      aria-label={showWebhookSecret ? 'সিক্রেট লুকান' : 'সিক্রেট দেখান'}
                      title={showWebhookSecret ? 'সিক্রেট লুকান' : 'সিক্রেট দেখান'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30"
                    >
                      {showWebhookSecret ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={!webhookSecretInput}
                data-testid="copy-webhook-secret-btn"
                onClick={() => void handleCopyWebhookSecret()}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[46px] px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors shrink-0 disabled:opacity-50 ${
                  copiedWebhookSecret
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {copiedWebhookSecret ? (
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

            {confirmReplaceSecret && (
              <div
                data-testid="confirm-replace-webhook-secret"
                className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-950"
              >
                <span className="font-semibold">আগের secret বদলে যাবে</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="confirm-replace-webhook-secret-yes"
                    onClick={applyFreshGeneratedSecret}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800 transition-colors"
                  >
                    বদলে দিন
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-replace-webhook-secret-cancel"
                    onClick={() => setConfirmReplaceSecret(false)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-amber-300 bg-white text-amber-900 text-sm font-semibold hover:bg-amber-100 transition-colors"
                  >
                    বাতিল
                  </button>
                </div>
              </div>
            )}

            <p className="text-[15px] leading-relaxed text-slate-700 break-words">
              এই secret দিয়ে পেমেন্টের খবরে সই করা হয়, যাতে অন্য কেউ ভুয়া খবর পাঠাতে না পারে। এটা API Secret থেকে আলাদা।
            </p>
          </div>

          {/* Row 3: শেষ webhook-এর ফল */}
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="text-[15px] font-semibold text-slate-800">শেষ webhook-এর ফল</div>
            {!lastWebhook ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] leading-relaxed text-slate-700">
                এখনো কোনো পেমেন্টের খবর (webhook) পাঠানো হয়নি।
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-[15px] bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                <span
                  className={`px-3 py-0.5 rounded-full border text-sm font-semibold ${
                    lastWebhook.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {lastWebhook.ok ? 'সফল' : 'ব্যর্থ'}
                </span>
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
            )}
          </div>
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              data-testid="save-store-general-settings-btn"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0F766E] text-white text-[15px] font-semibold hover:bg-[#0B3B36] disabled:opacity-60 shadow-xs transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'স্টোর তথ্য সংরক্ষণ করুন'}
            </button>
          </div>
        )}
      </form>

      {/* Store Key & Rotation (Primary Owner ONLY + Re-auth Gated) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
              <KeyRound className="w-4.5 h-4.5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">স্টোর API কী (x-store-key)</h2>
          </div>

          {selectedStorePermissions.canRotateStoreKey && !selectedStoreIsPaused && (
            <button
              type="button"
              disabled={rotating}
              onClick={() => setPendingConfirm({ kind: 'rotate_key' })}
              data-testid="rotate-store-key-btn"
              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              {rotating ? 'তৈরি হচ্ছে...' : 'নতুন কী তৈরি করুন (রোটেট)'}
            </button>
          )}
        </div>

        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-[15px] leading-relaxed text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="font-mono text-sm text-slate-900 break-all">
            {selectedStore.storeKeyLegacy
              ? 'পূর্ববর্তী স্টোর কী সক্রিয় রয়েছে (কোনো পরিবর্তন ছাড়াই চলবে)'
              : `কী হ্যাশ: ${selectedStore.storeKeyHash.slice(0, 12)}••••••••••••`}
          </span>
          <span className="text-sm text-slate-700 shrink-0">নিরাপত্তার জন্য আসল কী পুনরায় দেখানো হয় না</span>
        </div>
      </div>

      {/* API Credential for Connected Apps (e.g. XADIK AI) — Worker v5.1 backed */}
      <StoreApiCredentialCard
        storeId={selectedStore.id}
        canEdit={selectedStorePermissions.canEditSettings}
        isPaused={selectedStoreIsPaused}
      />

      {/* Slim XADIK AI Connector status line — ONLY when Super Admin views the platform subscription store */}
      {Boolean(account?.isSuperAdmin) &&
        Boolean(platformConfig.subscriptionStoreId) &&
        selectedStore.id === platformConfig.subscriptionStoreId &&
        onOpenXadikConnector && (
          <XadikConnectorStatusLine
            storeId={selectedStore.id}
            onOpenConnector={onOpenXadikConnector}
          />
        )}

      {/* Shared Access / Store Members (Re-auth Gated) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">টিম মেম্বার (শেয়ার্ড অ্যাক্সেস)</h2>
          </div>
          {effectivePlan && (
            <span className="text-sm font-medium text-slate-700 tabular-nums">
              প্ল্যান মেম্বার সীমা: {effectivePlan.features.members.toLocaleString('bn-BD')} জন
            </span>
          )}
        </div>

        {memberError && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-[15px] leading-relaxed text-rose-800">
            {memberError}
          </div>
        )}
        {memberSuccess && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[15px] leading-relaxed text-emerald-900">
            {memberSuccess}
          </div>
        )}

        {selectedStorePermissions.canManageMembers && !selectedStoreIsPaused && (
          <form onSubmit={handleAddMemberSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="email"
              required
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              placeholder="মেম্বারের অ্যাকাউন্ট ইমেইল লিখুন"
              className="sm:col-span-6 min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as StoreMemberRole)}
              className="sm:col-span-3 min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-[15px] bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
            >
              <option value="co-owner">সহ-মালিক</option>
              <option value="manager">ম্যানেজার</option>
              <option value="viewer">দর্শক</option>
            </select>
            <button
              type="submit"
              disabled={memberBusy}
              className="sm:col-span-3 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-[15px] font-semibold hover:bg-[#0B3B36] disabled:opacity-50 transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              যুক্ত করুন
            </button>
          </form>
        )}

        {memberEntries.length === 0 ? (
          <div className="text-[15px] leading-relaxed text-slate-700 py-1">
            এখনো কোনো অতিরিক্ত মেম্বার যুক্ত করা হয়নি।
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {memberEntries.map(([uid, role]) => (
              <div
                key={uid}
                className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
              >
                <div className="min-w-0">
                  <div className="font-mono text-sm font-semibold text-slate-900 break-all">
                    {selectedStore.memberEmails[uid] || uid}
                  </div>
                  <div className="text-sm text-slate-700 mt-0.5">{ROLE_LABELS_BN[role]}</div>
                </div>
                {selectedStorePermissions.canManageMembers && !selectedStoreIsPaused && (
                  <button
                    type="button"
                    disabled={memberBusy}
                    onClick={() => setPendingConfirm({ kind: 'remove_member', uid })}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-sm font-semibold text-rose-800 hover:bg-rose-100 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                    সরান
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Simple Inline Confirmation Dialog for Destructive Actions (no re-login required) */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {pendingConfirm.kind === 'rotate_key'
                  ? 'স্টোর কী পরিবর্তন করবেন?'
                  : 'টিম মেম্বার সরাবেন?'}
              </h2>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[15px] text-slate-700 leading-relaxed">
              {pendingConfirm.kind === 'rotate_key'
                ? 'নতুন স্টোর কী তৈরি করলে পুরোনো কী সাথে সাথেই বাতিল হয়ে যাবে।'
                : 'এই টিম মেম্বার আর এই স্টোরে অ্যাক্সেস করতে পারবেন না।'}
            </p>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDestructive()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
              >
                নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Time Store Key Display Modal */}
      {newStoreKey && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="rotated-store-key-modal"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">নতুন স্টোর কী</h2>
              <button
                type="button"
                onClick={() => setNewStoreKey(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-[15px] leading-relaxed text-amber-950">
              এই কীটি শুধুমাত্র <strong>একবারই</strong> দেখানো হচ্ছে। নিরাপদ স্থানে সংরক্ষণ করুন।
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={newStoreKey}
                className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 font-mono text-sm text-slate-900"
              />
              <button
                type="button"
                onClick={() => void handleCopyKey()}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B3B36] shrink-0"
              >
                {copiedKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedKey ? 'কপি হয়েছে' : 'কপি'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setNewStoreKey(null)}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-[15px] font-semibold"
            >
              সংরক্ষণ করেছি, বন্ধ করুন
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
