import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { resolveStoreCheckoutOptions, toBanglaDigits } from '../lib/checkoutFlow';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatBanglaDateTime } from '../lib/money';
import { buildPlatformSubscriptionStoreSeed } from '../lib/storeMappers';
import { DEFAULT_STORE_ACCENT, PLATFORM_SUBSCRIPTION_STORE_ID } from '../types/payment';
import { PaymentMethodsManager } from './PaymentMethodsManager';
import { PlatformStoreActivitySection } from './PlatformStoreActivitySection';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { StoreApiKeyCard } from './StoreApiKeyCard';
import { StoreWebhookCard } from './StoreWebhookCard';

export const SuperAdminPlatformStoreTab: React.FC = () => {
  const { canAdmin, allStores, saveStorePaymentMethods, saveStoreSettings } = usePayVerify();

  const canViewPlatformStore = canAdmin('platform_store', 'view');
  const canEditPlatformStore = canAdmin('platform_store', 'edit');

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedStoreId, setCopiedStoreId] = useState(false);

  // Editable store settings state for the platform-owned store
  const [nameInput, setNameInput] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(true);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalSavedAt, setGeneralSavedAt] = useState<number | null>(null);

  const fallbackPlatformStore = useMemo(() => buildPlatformSubscriptionStoreSeed(), []);
  const subStore = useMemo(
    () =>
      allStores.find(
        (s) => s.id === PLATFORM_SUBSCRIPTION_STORE_ID || s.type === 'platform'
      ) || fallbackPlatformStore,
    [allStores, fallbackPlatformStore]
  );

  useEffect(() => {
    setNameInput(subStore.name);
    setUniquePaisa(subStore.uniquePaisa);
    setSessionMinutes(subStore.sessionMinutes);
    setLogoUrl(subStore.logoUrl || '');
    setAccentColor(subStore.accentColor || DEFAULT_STORE_ACCENT);
  }, [subStore]);

  const activeCheckoutOptions = useMemo(() => {
    return resolveStoreCheckoutOptions({
      numberEnabled: subStore.numberEnabled,
      numbers: subStore.numbers,
      paymentAccounts: subStore.paymentAccounts,
    });
  }, [subStore]);

  const activeNumbersCount = useMemo(
    () => activeCheckoutOptions.reduce((sum, opt) => sum + (opt.accountCount || 0), 0),
    [activeCheckoutOptions]
  );

  if (!canViewPlatformStore) {
    return (
      <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-600">
        এই পাতা দেখার অনুমতি আপনার নেই।
      </div>
    );
  }

  const handleCopyStoreId = async () => {
    const ok = await copyTextToClipboard(subStore.id);
    if (ok) {
      setCopiedStoreId(true);
      window.setTimeout(() => setCopiedStoreId(false), 2000);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPlatformStore) return;
    setError(null);
    setSuccess(null);
    setSavingGeneral(true);
    try {
      await saveStoreSettings(subStore.id, {
        name: nameInput,
        uniquePaisa,
        sessionMinutes,
        logoUrl,
        accentColor,
      });
      setGeneralSavedAt(Date.now());
      setSuccess('প্ল্যাটফর্ম স্টোরের সাধারণ সেটিংস সংরক্ষণ করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingGeneral(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="super-admin-platform-store-tab">
      {/* Top Overview Card (Clean, Single Card, Status Pills — Permanent Platform-Owned Store) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                প্ল্যাটফর্ম মালিকানাধীন
              </span>
              <span
                data-testid="platform-store-status-pill"
                className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800"
              >
                সক্রিয়
              </span>
              <span
                data-testid="platform-store-readiness-pill"
                className={`px-2.5 py-1 rounded-full border text-xs font-bold ${
                  activeNumbersCount > 0
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {activeNumbersCount > 0
                  ? `চেকআউটে নম্বর চালু (${toBanglaDigits(String(activeNumbersCount))}টি)`
                  : 'কোনো পেমেন্ট নম্বর চালু নেই'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              প্ল্যাটফর্ম স্টোর (সাবস্ক্রিপশন)
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              প্ল্যান বিক্রির টাকা যে স্টোরে জমা হবে, তার পেমেন্ট নম্বর, সাধারণ সেটিংস ও API সংযোগ এখান থেকেই সরাসরি পরিচালনা করুন।
            </p>
          </div>
        </div>

        {/* Store Identity & Copyable Store ID Bar */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-semibold text-slate-500">সক্রিয় স্টোর ও Store ID</div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">{subStore.name}</span>
              <span className="text-slate-300">·</span>
              <code
                data-testid="platform-store-id-text"
                className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-xs text-slate-800 break-all select-all"
              >
                {subStore.id}
              </code>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyStoreId()}
            data-testid="copy-platform-store-id-btn"
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors shrink-0 min-h-[40px] ${
              copiedStoreId
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
            }`}
          >
            {copiedStoreId ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                কপি হয়েছে
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Store ID কপি করুন
              </>
            )}
          </button>
        </div>
      </section>

      {error && (
        <div
          data-testid="platform-store-error"
          className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2"
        >
          <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          data-testid="platform-store-success"
          className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2"
        >
          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      <div className="space-y-6">
          {/* প্রধান অংশ: লেনদেন ও SMS (প্ল্যাটফর্ম স্টোরের একমাত্র সেশন, মেলেনি SMS ও SMS লগ তালিকা) */}
          <PlatformStoreActivitySection />

          {/* ১. পেমেন্ট নম্বরসমূহ (বিকাশ / নগদ / রকেট / উপায়) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    ১
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    পেমেন্ট নম্বরসমূহ (বিকাশ / নগদ / রকেট / উপায়)
                  </h2>
                </div>
                <p className="text-sm text-slate-600">
                  এখানে যে নম্বর যোগ ও চালু করবেন, গ্রাহক প্ল্যান কেনার সময় সেই নম্বরেই টাকা পাঠাবেন।
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full border text-xs font-bold shrink-0 ${
                  activeNumbersCount > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {activeNumbersCount > 0
                  ? `${toBanglaDigits(String(activeNumbersCount))}টি নম্বর সক্রিয়`
                  : 'নম্বর যোগ করা নেই'}
              </span>
            </div>

            <PaymentMethodsManager
              store={subStore}
              canEdit={canEditPlatformStore}
              onSaveMethods={async (accounts, enabled) => {
                setError(null);
                await saveStorePaymentMethods(subStore.id, accounts, enabled);
                setSuccess('প্ল্যাটফর্ম স্টোরের পেমেন্ট নম্বর সফলভাবে আপডেট হয়েছে।');
              }}
            />
          </section>

          {/* ২. সাধারণ স্টোর সেটিংস */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  ২
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  সাধারণ স্টোর সেটিংস
                </h2>
              </div>
              {generalSavedAt && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                  সর্বশেষ সেভ: {formatBanglaDateTime(generalSavedAt)}
                </span>
              )}
            </div>

            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="platform-store-name-input"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    স্টোরের নাম
                  </label>
                  <input
                    id="platform-store-name-input"
                    type="text"
                    required
                    maxLength={80}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="platform-store-session-minutes"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    পেমেন্ট সেশনের মেয়াদ (মিনিট)
                  </label>
                  <input
                    id="platform-store-session-minutes"
                    type="number"
                    min={5}
                    max={120}
                    required
                    value={sessionMinutes}
                    onChange={(e) => setSessionMinutes(Number(e.target.value) || 15)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    ইউনিক পয়সা যোগ করুন (uniquePaisa)
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    একই সময়ে একাধিক পেমেন্ট আলাদা করতে সামান্য পয়সা যোগ হয়
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={uniquePaisa}
                  aria-label="ইউনিক পয়সা চালু বা বন্ধ করুন"
                  onClick={() => setUniquePaisa((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    uniquePaisa ? 'bg-teal-600' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      uniquePaisa ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {canEditPlatformStore && (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingGeneral}
                    data-testid="save-platform-store-general-btn"
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B3B36] disabled:opacity-50 shadow-xs"
                  >
                    <Save className="w-4 h-4" />
                    {savingGeneral ? 'সংরক্ষণ হচ্ছে...' : 'স্টোর সেটিংস সংরক্ষণ করুন'}
                  </button>
                </div>
              )}
            </form>
          </section>

          {/* ৩. Webhook, স্টোর API কী এবং API Credential (সবগুলো লকড কার্ড) */}
          <div className="space-y-6">
            <StoreWebhookCard
              store={subStore}
              canEdit={canEditPlatformStore}
              isPlatformStore={true}
            />

            <StoreApiKeyCard
              store={subStore}
              canRotate={canEditPlatformStore}
              isPlatformStore={true}
            />

            <StoreApiCredentialCard
              storeId={subStore.id}
              canEdit={canEditPlatformStore}
              isPlatformStore={true}
            />
          </div>
      </div>
    </div>
  );
};
