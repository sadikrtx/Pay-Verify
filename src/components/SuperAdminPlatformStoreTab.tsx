import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  Receipt,
  Save,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { resolveStoreCheckoutOptions, toBanglaDigits } from '../lib/checkoutFlow';
import { copyTextToClipboard } from '../lib/connectors';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import { DEFAULT_STORE_ACCENT, type PaySessionDoc } from '../types/payment';
import { PaymentMethodsManager } from './PaymentMethodsManager';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { XadikConnectorStatusLine } from './XadikConnectorStatusLine';

interface SuperAdminPlatformStoreTabProps {
  onOpenConnectors?: () => void;
}

function sessionStatusPill(status: PaySessionDoc['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: 'পরিশোধিত',
        className: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      };
    case 'waiting':
      return {
        label: 'অপেক্ষমান',
        className: 'bg-amber-50 border-amber-200 text-amber-800',
      };
    case 'expired':
      return {
        label: 'মেয়াদোত্তীর্ণ',
        className: 'bg-slate-100 border-slate-200 text-slate-700',
      };
    case 'cancelled':
    case 'failed':
      return {
        label: status === 'cancelled' ? 'বাতিল' : 'ব্যর্থ',
        className: 'bg-rose-50 border-rose-200 text-rose-800',
      };
  }
}

export const SuperAdminPlatformStoreTab: React.FC<SuperAdminPlatformStoreTabProps> = ({
  onOpenConnectors,
}) => {
  const {
    account,
    platformConfig,
    allStores,
    allSessions,
    subscriptionPurchases,
    adminSavePlatformSettings,
    createStore,
    saveStorePaymentMethods,
    saveStoreSettings,
  } = usePayVerify();

  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [newStoreName, setNewStoreName] = useState('PayVerify Subscription');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedStoreId, setCopiedStoreId] = useState(false);

  // Editable store settings state when subscriptionStoreId is active
  const [nameInput, setNameInput] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [webhookUrlInput, setWebhookUrlInput] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalSavedAt, setGeneralSavedAt] = useState<number | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const subStoreId = platformConfig.subscriptionStoreId;
  const subStore = useMemo(
    () => (subStoreId ? allStores.find((s) => s.id === subStoreId) || null : null),
    [allStores, subStoreId]
  );

  useEffect(() => {
    if (subStore) {
      setNameInput(subStore.name);
      setUniquePaisa(subStore.uniquePaisa);
      setSessionMinutes(subStore.sessionMinutes);
      setWebhookUrlInput(subStore.webhookUrl || '');
      setLogoUrl(subStore.logoUrl || '');
      setAccentColor(subStore.accentColor || DEFAULT_STORE_ACCENT);
    }
  }, [subStore]);

  const activeCheckoutOptions = useMemo(() => {
    if (!subStore) return [];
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

  if (!isSuperAdmin) {
    return (
      <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-600">
        এই পাতাটি শুধুমাত্র সুপার অ্যাডমিনদের জন্য নির্ধারিত।
      </div>
    );
  }

  const handleCopyStoreId = async () => {
    if (!subStore) return;
    const ok = await copyTextToClipboard(subStore.id);
    if (ok) {
      setCopiedStoreId(true);
      window.setTimeout(() => setCopiedStoreId(false), 2000);
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExistingId) {
      setError('একটি স্টোর নির্বাচন করুন।');
      return;
    }
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await adminSavePlatformSettings(
        { subscriptionStoreId: selectedExistingId },
        'বিদ্যমান স্টোর প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর হিসেবে সেট করা হয়েছে'
      );
      setSuccess('প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর সফলভাবে নির্ধারণ করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'স্টোর নির্ধারণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStoreName.trim().slice(0, 80);
    if (!trimmed) {
      setError('স্টোরের নাম লিখুন।');
      return;
    }
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const { store } = await createStore(trimmed);
      await adminSavePlatformSettings(
        { subscriptionStoreId: store.id },
        'নতুন প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর তৈরি ও সেট করা হয়েছে'
      );
      setSuccess('নতুন প্ল্যাটফর্ম স্টোর তৈরি করে সাবস্ক্রিপশন স্টোর হিসেবে চালু করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'স্টোর তৈরি করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setConfirmUnlink(false);
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await adminSavePlatformSettings(
        { subscriptionStoreId: null },
        'প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর আনলিংক করা হয়েছে'
      );
      setSuccess('প্ল্যাটফর্ম স্টোর সংযোগ সরানো হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'আনলিংক করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subStore) return;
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
        webhookUrl: webhookUrlInput,
      });
      setGeneralSavedAt(Date.now());
      setSuccess('প্ল্যাটফর্ম স্টোরের সাধারণ সেটিংস সংরক্ষণ করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingGeneral(false);
    }
  };

  const storeSessions = allSessions.filter(
    (s) => subStoreId && (s.storeId === subStoreId || subscriptionPurchases.some((p) => p.sessionId === s.id))
  );

  return (
    <div className="space-y-6" data-testid="super-admin-platform-store-tab">
      {/* Top Overview Card (Clean, Single Card, Status Pills) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                সুপার অ্যাডমিন
              </span>
              {subStore ? (
                <span
                  data-testid="platform-store-status-pill"
                  className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800"
                >
                  সক্রিয়
                </span>
              ) : (
                <span
                  data-testid="platform-store-status-pill"
                  className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800"
                >
                  নির্ধারিত নয়
                </span>
              )}
              {subStore && (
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
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              প্ল্যাটফর্ম স্টোর (সাবস্ক্রিপশন)
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              প্ল্যান বিক্রির টাকা যে স্টোরে জমা হবে, তার পেমেন্ট নম্বর, সাধারণ সেটিংস ও API সংযোগ এখান থেকেই সরাসরি পরিচালনা করুন।
            </p>
          </div>

          {subStore && (
            <button
              type="button"
              onClick={() => setConfirmUnlink(true)}
              disabled={busy}
              data-testid="platform-store-unlink-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 min-h-[42px]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              স্টোর বদলান / আনলিংক
            </button>
          )}
        </div>

        {/* Store Identity & Copyable Store ID Bar */}
        {subStore && (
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
        )}

        {confirmUnlink && (
          <div
            data-testid="platform-store-unlink-confirm"
            className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-sm text-amber-950"
          >
            <div className="font-bold">প্ল্যাটফর্ম স্টোর থেকে এই স্টোরটি সরাতে চান?</div>
            <p className="text-xs text-amber-900 leading-relaxed">
              স্টোরের কোনো তথ্য মুছে যাবে না, তবে নতুন সাবস্ক্রিপশন পেমেন্টের জন্য আবার একটি স্টোর নির্ধারণ করতে হবে।
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUnlink()}
                className="px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-bold hover:bg-amber-800 disabled:opacity-50 min-h-[40px]"
              >
                {busy ? 'সরানো হচ্ছে...' : 'হ্যাঁ, আনলিংক করুন'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmUnlink(false)}
                className="px-4 py-2 rounded-xl border border-amber-300 bg-white text-amber-900 text-xs font-bold hover:bg-amber-100 min-h-[40px]"
              >
                বাতিল
              </button>
            </div>
          </div>
        )}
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

      {!subStoreId || !subStore ? (
        /* Setup / Picker Section */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Option 1: Pick Existing Store */}
          <form
            onSubmit={handleLinkExisting}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                ১
              </span>
              <h2 className="text-base font-bold text-slate-900">বিদ্যমান স্টোর নির্বাচন করুন</h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              আগে থেকে তৈরি কোনো স্টোরকে সাবস্ক্রিপশন পেমেন্ট গ্রহণের জন্য নির্ধারণ করুন।
            </p>
            <div>
              <label
                htmlFor="existing-sub-store-select"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                স্টোরের তালিকা
              </label>
              <select
                id="existing-sub-store-select"
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="">-- স্টোর নির্বাচন করুন --</option>
                {allStores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={busy || !selectedExistingId}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B3B36] disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              এই স্টোর সেট করুন
            </button>
          </form>

          {/* Option 2: Create New Store */}
          <form
            onSubmit={handleCreateNew}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                ২
              </span>
              <h2 className="text-base font-bold text-slate-900">নতুন প্ল্যাটফর্ম স্টোর তৈরি করুন</h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              সাবস্ক্রিপশনের জন্য একদম আলাদা নতুন একটি স্টোর খুলে সরাসরি চালু করুন।
            </p>
            <div>
              <label
                htmlFor="new-sub-store-name"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                নতুন স্টোরের নাম
              </label>
              <input
                id="new-sub-store-name"
                type="text"
                required
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="যেমন: PayVerify Subscription"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              তৈরি করে সেট করুন
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-6">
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
              canEdit={true}
              onSaveMethods={async (accounts, enabled) => {
                setError(null);
                await saveStorePaymentMethods(subStore.id, accounts, enabled);
                setSuccess('প্ল্যাটফর্ম স্টোরের পেমেন্ট নম্বর সফলভাবে আপডেট হয়েছে।');
              }}
            />
          </section>

          {/* ২. সাধারণ স্টোর ও ওয়েববুক সেটিংস */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  ২
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  সাধারণ স্টোর ও ওয়েববুক সেটিংস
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
                <div className="sm:col-span-2">
                  <label
                    htmlFor="platform-store-webhook-url"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    Webhook URL (ঐচ্ছিক)
                  </label>
                  <input
                    id="platform-store-webhook-url"
                    type="url"
                    value={webhookUrlInput}
                    onChange={(e) => setWebhookUrlInput(e.target.value)}
                    placeholder="https://your-service.example.com/api/payverify-webhook"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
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
            </form>
          </section>

          {/* ৩. সংযুক্ত সার্ভিস ও API (Slim XADIK Billing link + API Credential card) */}
          <div className="space-y-4">
            {onOpenConnectors && (
              <XadikConnectorStatusLine
                storeId={subStore.id}
                onOpenConnector={onOpenConnectors}
              />
            )}

            <StoreApiCredentialCard
              storeId={subStore.id}
              canEdit={true}
              isPlatformStore={true}
            />
          </div>

          {/* ৪. সাম্প্রতিক সাবস্ক্রিপশন লেনদেন সেশন */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Receipt className="w-4.5 h-4.5 text-teal-700" />
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  সাম্প্রতিক সাবস্ক্রিপশন সেশন
                </h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 tabular-nums">
                {toBanglaDigits(String(storeSessions.length))}টি সেশন
              </span>
            </div>

            {storeSessions.length === 0 ? (
              <div className="py-8 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-sm text-slate-500">
                এই প্ল্যাটফর্ম স্টোরে এখনো কোনো সাবস্ক্রিপশন সেশন তৈরি হয়নি।
              </div>
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="space-y-2.5 sm:hidden">
                  {storeSessions.slice(0, 10).map((sess) => {
                    const pill = sessionStatusPill(sess.status);
                    return (
                      <div
                        key={sess.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900 tabular-nums">
                            {formatBdt(sess.amountPaisa)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${pill.className}`}
                          >
                            {pill.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <span className="uppercase font-semibold">{sess.method}</span>
                          <span className="font-mono">{sess.trxId || 'TrxID নেই'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="font-mono truncate max-w-[160px]">{sess.id}</span>
                          <span>{formatBanglaDateTime(sess.createdAtMs || Date.now())}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3 font-bold">সেশন আইডি</th>
                        <th className="px-4 py-3 font-bold">মাধ্যম</th>
                        <th className="px-4 py-3 font-bold">পরিমাণ</th>
                        <th className="px-4 py-3 font-bold">অবস্থা</th>
                        <th className="px-4 py-3 font-bold">TrxID</th>
                        <th className="px-4 py-3 font-bold">সময়</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {storeSessions.slice(0, 10).map((sess) => {
                        const pill = sessionStatusPill(sess.status);
                        return (
                          <tr key={sess.id} className="hover:bg-slate-50/60">
                            <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                              {sess.id.slice(0, 14)}...
                            </td>
                            <td className="px-4 py-3 uppercase font-semibold text-slate-700">
                              {sess.method}
                            </td>
                            <td className="px-4 py-3 font-bold text-slate-900 tabular-nums">
                              {formatBdt(sess.amountPaisa)}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${pill.className}`}
                              >
                                {pill.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-700">
                              {sess.trxId || '—'}
                            </td>
                            <td className="px-4 py-3 text-slate-500">
                              {formatBanglaDateTime(sess.createdAtMs || Date.now())}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
