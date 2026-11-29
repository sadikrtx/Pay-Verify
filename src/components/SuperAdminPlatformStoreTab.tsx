import React, { useState, useEffect } from 'react';
import {
  Store,
  Check,
  Trash2,
  Save,
  ShieldCheck,
  Receipt,
  AlertCircle,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { PaymentMethodsManager } from './PaymentMethodsManager';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { XadikConnectorStatusLine } from './XadikConnectorStatusLine';
import { formatBanglaDateTime } from '../lib/money';
import { DEFAULT_STORE_ACCENT } from '../types/payment';

interface SuperAdminPlatformStoreTabProps {
  onOpenConnectors?: () => void;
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
  const [newStoreName, setNewStoreName] = useState('প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Editable store settings state when subscriptionStoreId is active
  const [nameInput, setNameInput] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const subStoreId = platformConfig.subscriptionStoreId;
  const subStore = allStores.find((s) => s.id === subStoreId) || null;

  useEffect(() => {
    if (subStore) {
      setNameInput(subStore.name);
      setUniquePaisa(subStore.uniquePaisa);
      setSessionMinutes(subStore.sessionMinutes);
      setLogoUrl(subStore.logoUrl);
      setAccentColor(subStore.accentColor || DEFAULT_STORE_ACCENT);
    }
  }, [subStore]);

  if (!isSuperAdmin) {
    return (
      <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-600">
        এই পাতাটি শুধুমাত্র সুপার অ্যাডমিনদের জন্য নির্ধারিত।
      </div>
    );
  }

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
        'বিদ্যমান স্টোর প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর হিসেবে সেট করা হয়েছে'
      );
      setSuccess('প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর সফলভাবে যুক্ত হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'স্টোর লিংক করা যায়নি।');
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
        'নতুন প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর তৈরি ও সেট করা হয়েছে'
      );
      setSuccess('নতুন প্ল্যাটফর্ম স্টোর তৈরি এবং সফলভাবে সেট করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'স্টোর তৈরি করা যায়নি।');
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
        'প্ল্যাটফর্ম সাবস্ক্রিপশন স্টোর আনলিংক করা হয়েছে'
      );
      setSuccess('প্ল্যাটফর্ম স্টোর সফলভাবে আনলিংক করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'আনলিংক করা যায়নি।');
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
        webhookUrl: subStore.webhookUrl,
      });
      setSuccess('প্ল্যাটফর্ম স্টোরের তথ্য সফলভাবে সংরক্ষণ করা হয়েছে।');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingGeneral(false);
    }
  };

  // Recent subscription sessions associated with this store
  const storeSessions = allSessions.filter(
    (s) => subStoreId && (s.storeId === subStoreId || subscriptionPurchases.some((p) => p.sessionId === s.id))
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-teal-900 to-indigo-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 border border-teal-400/30 text-teal-300 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            সুপার অ্যাডমিন প্ল্যাটফর্ম কন্ট্রোল
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">প্ল্যাটফর্ম স্টোর (সাবস্ক্রিপশন)</h1>
          <p className="text-sm text-teal-100/80 max-w-2xl leading-relaxed">
            যে স্টোরটি প্ল্যাটফর্মের প্ল্যান বিক্রি করে এবং প্ল্যাটফর্মের নিজের পেমেন্ট রিসিভ করে, তার নম্বর ও সেটিংস এখান থেকে সরাসরি পরিচালনা করুন। এখানে এডিট করা নম্বরই চেকআউটে গ্রাহকদের দেখানো হবে।
          </p>
        </div>
        {subStore && (
          <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/20">
            <div className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />
            <div>
              <div className="text-xs text-teal-200">সক্রিয় প্ল্যাটফর্ম স্টোর</div>
              <div className="text-sm font-bold truncate max-w-[200px]">{subStore.name}</div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {!subStoreId || !subStore ? (
        /* Setup / Picker Card */
        <div className="bg-white rounded-3xl border border-slate-200/80 p-8 shadow-xs space-y-8">
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">কোনো প্ল্যাটফর্ম স্টোর নির্ধারিত নেই</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              প্ল্যাটফর্মের জন্য একটি নির্দিষ্ট স্টোর নির্ধারণ করতে হবে যা ব্যবহারকারীদের সাবস্ক্রিপশন পেমেন্ট গ্রহণ করবে। আপনি চাইলে আপনার বিদ্যমান কোনো স্টোর লিংক করতে পারেন অথবা নতুন একটি প্ল্যাটফর্ম স্টোর তৈরি করতে পারেন।
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Option A: Link Existing */}
            <form onSubmit={handleLinkExisting} className="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
              <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Store className="w-4 h-4 text-teal-700" />
                বিদ্যমান স্টোর নির্বাচন করুন
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">আপনার অ্যাকাউন্ট বা সিস্টেমের স্টোর তালিকা</label>
                <select
                  value={selectedExistingId}
                  onChange={(e) => setSelectedExistingId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 shadow-xs"
              >
                <Check className="w-4 h-4" />
                এই স্টোরটি প্ল্যাটফর্ম স্টোর হিসেবে সেট করুন
              </button>
            </form>

            {/* Option B: Create New */}
            <form onSubmit={handleCreateNew} className="p-6 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-4">
              <div className="font-bold text-sm text-indigo-950 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-700" />
                নতুন প্ল্যাটফর্ম স্টোর তৈরি করুন
              </div>
              <div>
                <label className="block text-xs font-semibold text-indigo-900 mb-1.5">স্টোরের নাম</label>
                <input
                  type="text"
                  required
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="যেমন: PayVerify Subscription"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-indigo-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 shadow-xs"
              >
                <Store className="w-4 h-4" />
                স্টোর তৈরি করে প্ল্যাটফর্ম স্টোর সেট করুন
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Management View when subStore is active */
        <div className="space-y-8">
          {/* Unlink bar */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-teal-50 text-teal-700">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-slate-500">সংযুক্ত প্ল্যাটফর্ম স্টোর আইডি</div>
                <div className="font-mono text-sm font-bold text-slate-900">{subStore.id}</div>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setConfirmUnlink(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
                প্ল্যাটফর্ম স্টোর পরিবর্তন / আনলিংক করুন
              </button>
            </div>
          </div>

          {confirmUnlink && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <div className="font-bold">আপনি কি নিশ্চিত যে এই স্টোরটিকে প্ল্যাটফর্ম স্টোর থেকে সরাতে চান?</div>
              <div className="text-slate-700">এর ফলে কোনো স্টোর ডেটা মুছে যাবে না, তবে প্ল্যাটফর্মের পেমেন্ট রিসিভ করার স্টোর সংযোগ বিচ্ছিন্ন হবে।</div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleUnlink}
                  className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800"
                >
                  হ্যাঁ, আনলিংক করুন
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmUnlink(false)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-900 font-semibold hover:bg-amber-100"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}

          {/* Slim status line linking to the dedicated Super Admin Connectors tab */}
          {onOpenConnectors && (
            <XadikConnectorStatusLine
              storeId={subStore.id}
              onOpenConnector={onOpenConnectors}
            />
          )}

          {/* 1. Payment Numbers & Methods Manager */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-teal-700" />
                পেমেন্ট নম্বরসমূহ (বিকাশ / নগদ / রকেট / উপায়)
              </h2>
              <span className="text-xs text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                এখানে পরিবর্তন করলে সরাসরি চেকআউটে আপডেট হবে
              </span>
            </div>
            <PaymentMethodsManager
              store={subStore}
              canEdit={true}
              onSaveMethods={async (accounts, enabled) => {
                await saveStorePaymentMethods(subStore.id, accounts, enabled);
              }}
            />
          </div>

          {/* 2. General Store Settings */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Store className="w-5 h-5 text-teal-700" />
              স্টোর পরিচিতি ও সাধারণ সেটিংস
            </h2>
            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">স্টোরের নাম</label>
                  <input
                    type="text"
                    required
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">সেশনের মেয়াদ (মিনিট)</label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={sessionMinutes}
                    onChange={(e) => setSessionMinutes(Number(e.target.value) || 15)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingGeneral}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 shadow-xs"
                >
                  <Save className="w-4 h-4" />
                  {savingGeneral ? 'সংরক্ষণ হচ্ছে...' : 'স্টোর তথ্য সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>

          {/* 3. API Credential Card for Connected Apps (e.g. XADIK AI) — Worker v5.1 backed */}
          <StoreApiCredentialCard
            storeId={subStore.id}
            canEdit={true}
            isPlatformStore={true}
          />

          {/* 4. Recent Platform Subscription Sessions / Transactions */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-4">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-5 h-5 text-teal-700" />
              এই প্ল্যাটফর্ম স্টোরের সাম্প্রতিক লেনদেন সেশন ({storeSessions.length})
            </h2>
            {storeSessions.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">এখনো কোনো লেনদেন সেশন নেই।</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">সেশন আইডি / অর্ডার</th>
                      <th className="px-4 py-3">পদ্ধতি</th>
                      <th className="px-4 py-3">পরিমাণ</th>
                      <th className="px-4 py-3">স্ট্যাটাস</th>
                      <th className="px-4 py-3">TrxID</th>
                      <th className="px-4 py-3">সময়</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {storeSessions.slice(0, 10).map((sess) => (
                      <tr key={sess.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-slate-900">{sess.id.slice(0, 10)}...</td>
                        <td className="px-4 py-3 uppercase">{sess.method}</td>
                        <td className="px-4 py-3 font-bold text-slate-800">৳{(sess.amountPaisa / 100).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold ${
                              sess.status === 'paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : sess.status === 'waiting'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {sess.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">{sess.trxId || '—'}</td>
                        <td className="px-4 py-3 text-slate-500 text-[11px]">
                          {formatBanglaDateTime(sess.createdAtMs || Date.now())}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
