import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Pencil,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  normalizePaymentPageTheme,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  resolveStoreCheckoutOptions,
  toBanglaDigits,
} from '../lib/checkoutFlow';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatBanglaDateTime } from '../lib/money';
import { buildPlatformSubscriptionStoreSeed } from '../lib/storeMappers';
import { DEFAULT_STORE_ACCENT, PLATFORM_SUBSCRIPTION_STORE_ID } from '../types/payment';
import { StorePaymentCategorySettings } from './StorePaymentCategorySettings';
import { PlatformStoreActivitySection } from './PlatformStoreActivitySection';

export const SuperAdminPlatformStoreTab: React.FC = () => {
  const {
    canAdmin,
    allStores,
    saveStorePaymentMethods,
    saveStorePaymentCategories,
    saveStoreSettings,
  } = usePayVerify();

  const canViewPlatformStore = canAdmin('platform_store', 'view');
  const canEditPlatformStore = canAdmin('platform_store', 'edit');

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedStoreId, setCopiedStoreId] = useState(false);

  // Editable store settings state for the platform-owned store (locked by default)
  const [editingGeneral, setEditingGeneral] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(true);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalSavedAt, setGeneralSavedAt] = useState<number | null>(null);
  const lastStoreIdRef = useRef<string | null>(null);

  const fallbackPlatformStore = useMemo(() => buildPlatformSubscriptionStoreSeed(), []);
  const subStore = useMemo(
    () =>
      allStores.find(
        (s) => s.id === PLATFORM_SUBSCRIPTION_STORE_ID || s.type === 'platform'
      ) || fallbackPlatformStore,
    [allStores, fallbackPlatformStore]
  );

  useEffect(() => {
    const storeChanged = lastStoreIdRef.current !== subStore.id;
    lastStoreIdRef.current = subStore.id;
    if (storeChanged) {
      setEditingGeneral(false);
    }
    if (storeChanged || !editingGeneral) {
      setNameInput(subStore.name);
      setUniquePaisa(subStore.uniquePaisa);
      setSessionMinutes(subStore.sessionMinutes);
      setLogoUrl(subStore.logoUrl || '');
      setAccentColor(subStore.accentColor || DEFAULT_STORE_ACCENT);
    }
  }, [subStore, editingGeneral]);

  const savedCategories = useMemo(
    () => normalizeStorePaymentCategories(subStore.paymentCategories),
    [subStore.paymentCategories]
  );
  const savedBank = useMemo(
    () => normalizeStoreBankDetails(subStore.bankDetails),
    [subStore.bankDetails]
  );
  const savedQr = useMemo(
    () => normalizeStoreBanglaQr(subStore.banglaQr),
    [subStore.banglaQr]
  );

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

  const activeCategoryLabels = useMemo(() => {
    const labels: string[] = [];
    if (savedCategories.mobileBanking && activeNumbersCount > 0) {
      labels.push(`মোবাইল ব্যাংকিং (${toBanglaDigits(String(activeNumbersCount))}টি)`);
    }
    if (
      savedCategories.bank &&
      Boolean(savedBank.bankName || savedBank.accountName || savedBank.accountNumber || savedBank.routingNumber)
    ) {
      labels.push('ব্যাংক');
    }
    if (savedCategories.banglaQr && Boolean(savedQr.qrImageDataUrl || savedQr.merchantId)) {
      labels.push('বাংলা QR');
    }
    return labels;
  }, [savedCategories, activeNumbersCount, savedBank, savedQr]);

  const isCheckoutReady = activeCategoryLabels.length > 0;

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

  const handleCancelGeneral = () => {
    setNameInput(subStore.name);
    setUniquePaisa(subStore.uniquePaisa);
    setSessionMinutes(subStore.sessionMinutes);
    setLogoUrl(subStore.logoUrl || '');
    setAccentColor(subStore.accentColor || DEFAULT_STORE_ACCENT);
    setError(null);
    setEditingGeneral(false);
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
        paymentPageTheme: normalizePaymentPageTheme(subStore.paymentPageTheme),
        logoUrl,
        accentColor,
      });
      setGeneralSavedAt(Date.now());
      setEditingGeneral(false);
      setSuccess('প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোরের সাধারণ সেটিংস সংরক্ষণ করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingGeneral(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="super-admin-platform-store-tab">
      {/* Top Overview Card (Clean, Single Card, Status Pills — Permanent Admin-Only Platform Store) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-xs font-semibold text-[#0F766E]">
                <ShieldCheck className="w-3.5 h-3.5" />
                শুধুমাত্র অ্যাডমিন · প্ল্যাটফর্ম সাবস্ক্রিপশন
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
                  isCheckoutReady
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {isCheckoutReady
                  ? `চেকআউট প্রস্তুত (${activeCategoryLabels.join(' · ')})`
                  : 'কোনো পেমেন্ট মাধ্যম চালু নেই'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              প্ল্যাটফর্ম সাবস্ক্রিপশন পেমেন্ট (শুধুমাত্র অ্যাডমিন)
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              প্ল্যান ও অ্যাড-অন বিক্রির টাকা যে প্ল্যাটফর্ম অ্যাকাউন্টে জমা হবে, তার পেমেন্ট মাধ্যম ও সেটিংস শুধু এখান থেকে নিয়ন্ত্রণ হয়। এটি মার্চেন্টদের ব্যক্তিগত স্টোর থেকে সম্পূর্ণ আলাদা।
            </p>
          </div>
        </div>

        {/* Store Identity & Copyable Store ID Bar */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-semibold text-slate-500">সক্রিয় প্ল্যাটফর্ম স্টোর ও Store ID</div>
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

        {/* ১. রিসিভিং পেমেন্ট নম্বর ও মাধ্যম (মোবাইল ব্যাংকিং, কার্ড, ব্যাংক, বাংলা QR) */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  ১
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  রিসিভিং পেমেন্ট নম্বর ও মাধ্যম
                </h2>
              </div>
              <p className="text-sm text-slate-600">
                মোবাইল ব্যাংকিং (বিকাশ/নগদ/রকেট/উপায়), ব্যাংক ও বাংলা QR চালু বা কনফিগার করুন — গ্রাহক প্ল্যান কেনার সময় এখান থেকেই মাধ্যম দেখবেন।
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full border text-xs font-bold shrink-0 ${
                isCheckoutReady
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {isCheckoutReady ? activeCategoryLabels.join(' · ') : 'মাধ্যম যোগ করা নেই'}
            </span>
          </div>

          <StorePaymentCategorySettings
            store={subStore}
            canEdit={canEditPlatformStore}
            onSaveMethods={async (accounts, enabled) => {
              setError(null);
              await saveStorePaymentMethods(subStore.id, accounts, enabled);
              setSuccess('প্ল্যাটফর্ম সাবস্ক্রিপশন পেমেন্ট নম্বর সফলভাবে আপডেট হয়েছে।');
            }}
            onSavePaymentCategories={async (input) => {
              setError(null);
              await saveStorePaymentCategories(subStore.id, input);
              setSuccess('প্ল্যাটফর্ম সাবস্ক্রিপশন পেমেন্ট মাধ্যম সফলভাবে আপডেট হয়েছে।');
            }}
          />
        </section>

        {/* ২. সাধারণ সেটিংস */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                ২
              </span>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                সাধারণ সেটিংস
              </h2>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {generalSavedAt && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                  সর্বশেষ সেভ: {formatBanglaDateTime(generalSavedAt)}
                </span>
              )}
              {canEditPlatformStore && !editingGeneral && (
                <button
                  type="button"
                  data-testid="edit-platform-store-general-btn"
                  onClick={() => {
                    setError(null);
                    setEditingGeneral(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  সম্পাদনা
                </button>
              )}
            </div>
          </div>

          {editingGeneral ? (
            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="platform-store-name-input"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    প্ল্যাটফর্ম পেমেন্ট টাইটেল
                  </label>
                  <input
                    id="platform-store-name-input"
                    type="text"
                    required
                    maxLength={80}
                    disabled={savingGeneral}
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
                    disabled={savingGeneral}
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
                  disabled={savingGeneral}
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
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={savingGeneral}
                    onClick={handleCancelGeneral}
                    data-testid="cancel-platform-store-general-btn"
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                  >
                    বাতিল
                  </button>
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
          ) : (
            <dl
              data-testid="platform-store-general-locked-view"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3.5"
            >
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">প্ল্যাটফর্ম পেমেন্ট টাইটেল</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 break-words">
                  {subStore.name}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">পেমেন্ট সেশনের মেয়াদ</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {toBanglaDigits(String(subStore.sessionMinutes))} মিনিট
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">ইউনিক পয়সা (uniquePaisa)</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900">
                  {subStore.uniquePaisa ? 'চালু' : 'বন্ধ'}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
    </div>
  );
};
