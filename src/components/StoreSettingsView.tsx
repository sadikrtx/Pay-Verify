import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Palette,
  Save,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatStoreWebsiteDisplay, validateStoreWebsiteUrl } from '../lib/checkoutFlow';
import { getMerchantStoreRoleLabel } from '../lib/merchantTruth';
import {
  readStoreSettingsTabFromSearch,
  STORE_SETTINGS_TABS,
  type StoreSettingsTab,
} from '../lib/storeSettingsTabs';
import {
  buildPrettyMerchantUrl,
  getStoreSlug,
} from '../lib/storeRouting';
import {
  getStoreLifecycleStatus,
  isStoreSuspended,
  STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN,
} from '../lib/storeSuspension';
import { DEFAULT_STORE_ACCENT, type StoreMemberRole } from '../types/payment';
import { PaymentMethodsManager } from './PaymentMethodsManager';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { StoreApiKeyCard } from './StoreApiKeyCard';
import { StoreLogoUploader } from './StoreLogoUploader';
import { StoreWebhookCard } from './StoreWebhookCard';
import { StoreStatusPill } from './WalletBadge';

const ROLE_LABELS_BN: Record<StoreMemberRole, string> = {
  'co-owner': 'সহ-মালিক (Co-owner)',
  manager: 'ম্যানেজার (Manager)',
  viewer: 'দর্শক (Viewer)',
};

type PendingConfirmAction = { kind: 'remove_member'; uid: string } | null;

export const StoreSettingsView: React.FC = () => {
  const {
    accessibleStores,
    storesLoaded,
    selectedStore,
    selectedStorePermissions,
    selectedStoreIsPaused,
    effectivePlan,
    saveStorePaymentMethods,
    saveStoreSettings,
    addStoreMember,
    removeStoreMember,
  } = usePayVerify();

  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [uniquePaisa, setUniquePaisa] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [logoUrl, setLogoUrl] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedStoreId, setCopiedStoreId] = useState(false);
  const [copiedWebsite, setCopiedWebsite] = useState(false);

  // Team Member Form
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<StoreMemberRole>('manager');
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberSuccess, setMemberSuccess] = useState<string | null>(null);

  // Lightweight confirmation for destructive actions (NO re-login prompt)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction>(null);

  const [activeTab, setActiveTab] = useState<StoreSettingsTab>(() =>
    typeof window !== 'undefined' ? readStoreSettingsTabFromSearch(window.location.search) : 'general'
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !storesLoaded || !selectedStore) return;
    const slug = getStoreSlug(selectedStore.id, accessibleStores);
    const syncedUrl = buildPrettyMerchantUrl({
      mode: 'store',
      storeSlug: slug,
      section: 'store_settings',
      settingsTab: activeTab,
      currentSearch: window.location.search,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (syncedUrl !== currentUrl) {
      window.history.replaceState({}, '', syncedUrl);
    }
  }, [activeTab, storesLoaded, selectedStore, accessibleStores]);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(readStoreSettingsTabFromSearch(window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSelectTab = (nextTab: StoreSettingsTab) => {
    setActiveTab(nextTab);
    if (typeof window !== 'undefined' && selectedStore) {
      const slug = getStoreSlug(selectedStore.id, accessibleStores);
      const nextUrl = buildPrettyMerchantUrl({
        mode: 'store',
        storeSlug: slug,
        section: 'store_settings',
        settingsTab: nextTab,
        currentSearch: window.location.search,
      });
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        window.history.pushState({}, '', nextUrl);
      }
    }
  };

  useEffect(() => {
    if (!selectedStore) return;
    setName(selectedStore.name);
    setNameEn(selectedStore.nameEn || '');
    setUniquePaisa(selectedStore.uniquePaisa);
    setSessionMinutes(selectedStore.sessionMinutes);
    setLogoUrl(selectedStore.logoUrl);
    setLogoDataUrl(selectedStore.logoDataUrl || '');
    setWebsiteUrl(selectedStore.websiteUrl || '');
    setAccentColor(selectedStore.accentColor || DEFAULT_STORE_ACCENT);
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

  const storeStatus = getStoreLifecycleStatus(selectedStore);
  const isSuspendedByAdmin = isStoreSuspended(selectedStore);
  const isSettingsLocked = selectedStoreIsPaused || isSuspendedByAdmin;
  const canEdit = selectedStorePermissions.canEditSettings && !isSettingsLocked;
  const merchantRoleLabel = getMerchantStoreRoleLabel(selectedStorePermissions.roleLabelBn);

  const persistStoreSettings = async () => {
    setError(null);
    setSavedNotice(false);
    const websiteCheck = validateStoreWebsiteUrl(websiteUrl);
    if (!websiteCheck.valid) {
      setError(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট ঠিকানা লিখুন।');
      return;
    }
    setSaving(true);
    try {
      await saveStoreSettings(selectedStore.id, {
        name,
        nameEn,
        uniquePaisa,
        sessionMinutes,
        logoUrl,
        logoDataUrl,
        websiteUrl: websiteCheck.normalized,
        accentColor,
      });
      setWebsiteUrl(websiteCheck.normalized);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    await persistStoreSettings();
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSettingsLocked) return;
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
    if (action.kind === 'remove_member') {
      await executeRemoveMember(action.uid);
    }
  };

  const memberEntries = Object.entries(selectedStore.memberRoles) as Array<
    [string, StoreMemberRole]
  >;

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">স্টোর সেটিংস</h1>
          <StoreStatusPill
            status={storeStatus}
            testId="store-settings-status-pill"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedStoreIsPaused && (
            <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-sm font-semibold text-amber-900">
              প্ল্যান লিমিটের বাইরে — পজ
            </span>
          )}
          <span className="px-3 py-1 rounded-full bg-white border border-slate-200 text-sm font-semibold text-slate-800">
            আপনার ভূমিকা: {merchantRoleLabel}
          </span>
        </div>
      </div>

      {isSuspendedByAdmin && (
        <div
          data-testid="store-settings-admin-suspended-note"
          className="px-4 py-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007] text-sm font-semibold text-[#142523]"
        >
          {STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN}
        </div>
      )}

      {selectedStoreIsPaused && (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-[15px] leading-relaxed text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <span className="break-words">
            <strong>প্ল্যান লিমিটের বাইরে — পজ:</strong> আপনার বর্তমান প্ল্যানের স্টোর সীমার বাইরে থাকায় এই স্টোরটি শুধু পড়ার জন্য পজ করা আছে। প্ল্যান আপগ্রেড বা লিমিট বাড়ালে এটি স্বয়ংক্রিয়ভাবে পুনরায় চালু হবে।
          </span>
        </div>
      )}

      {!isSettingsLocked && !selectedStorePermissions.canEditSettings && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-[15px] leading-relaxed text-amber-950">
          এই স্টোরে আপনার ভূমিকা ({merchantRoleLabel}) হওয়ায় সেটিংস পরিবর্তন করা যাবে না।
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

      {/* ৪-ট্যাব নেভিগেশন (URL ?tab= এর সাথে সিঙ্ক করা) */}
      <div
        role="tablist"
        aria-label="স্টোর সেটিংস ট্যাব"
        data-testid="store-settings-tablist"
        className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-1"
      >
        {STORE_SETTINGS_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`store-settings-tab-${tab.id}`}
              onClick={() => handleSelectTab(tab.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[15px] font-medium transition-colors border ${
                isActive
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white text-[#0F766E] border-[#0F766E]/35 hover:bg-teal-50/50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ট্যাব ১: সাধারণ */}
      {activeTab === 'general' && (
        <div className="space-y-4" data-testid="store-settings-panel-general">
          {/* স্টোর পরিচিতি ও Store ID কপি কার্ড */}
          <div
            data-testid="store-settings-id-card"
            className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
        <div className="flex items-start gap-3.5 min-w-0">
          <StoreBrandAvatar
            name={selectedStore.name}
            nameEn={selectedStore.nameEn}
            logoUrl={selectedStore.logoUrl}
            logoDataUrl={selectedStore.logoDataUrl}
            size="md"
            testId="store-settings-avatar"
          />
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
            {(() => {
              const websiteCheck = validateStoreWebsiteUrl(selectedStore.websiteUrl);
              if (!websiteCheck.valid || !websiteCheck.normalized) return null;
              const displayWebsite =
                formatStoreWebsiteDisplay(websiteCheck.normalized) || websiteCheck.normalized;
              return (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={websiteCheck.normalized}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="store-settings-card-website"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F766E] hover:underline"
                  >
                    <Globe className="w-4 h-4 shrink-0" />
                    <span className="break-all">{displayWebsite}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(websiteCheck.normalized).then((ok) => {
                        if (ok) {
                          setCopiedWebsite(true);
                          window.setTimeout(() => setCopiedWebsite(false), 2000);
                        }
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {copiedWebsite ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedWebsite ? 'কপি হয়েছে' : 'কপি'}</span>
                  </button>
                </div>
              );
            })()}
            <p className="text-[15px] leading-relaxed text-slate-700 break-words">
              API ডকুমেন্টেশন বা সংযুক্ত অ্যাপে এই স্টোর যুক্ত করতে Store ID-টি কপি করুন।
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

          <form onSubmit={handleSave} className="space-y-4">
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
                স্টোরের নাম (বাংলা)
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="যেমন: আমার অনলাইন শপ"
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                স্টোরের নাম (ইংরেজি — ঐচ্ছিক)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={80}
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="e.g. My Online Shop"
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[15px] font-semibold text-slate-800 mb-1.5">
                স্টোর লোগো (ঐচ্ছিক)
              </label>
              <StoreLogoUploader
                name={name}
                nameEn={nameEn}
                logoDataUrl={logoDataUrl}
                logoUrl={logoUrl}
                disabled={!canEdit}
                onChangeLogoDataUrl={setLogoDataUrl}
                onRemoveLogo={() => {
                  setLogoDataUrl('');
                  setLogoUrl('');
                }}
                testIdPrefix="settings-store-logo"
              />
            </div>

            <div>
              <label
                htmlFor="store-settings-website-input"
                className="block text-[15px] font-semibold text-slate-800 mb-1.5"
              >
                ওয়েবসাইট URL (ঐচ্ছিক)
              </label>
              <input
                id="store-settings-website-input"
                data-testid="store-settings-website-input"
                type="url"
                disabled={!canEdit}
                maxLength={512}
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://your-shop.com"
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
              <p className="text-xs text-slate-500 mt-1">
                অবশ্যই https:// দিয়ে শুরু হতে হবে — চেকআউট পেজে ক্রেতা দেখতে পাবেন।
              </p>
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
          {canEdit && (
            <div className="flex justify-end pt-3 border-t border-slate-100">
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
            </div>
          </form>
        </div>
      )}

      {/* ট্যাব ২: পেমেন্ট নম্বর */}
      {activeTab === 'numbers' && (
        <section className="space-y-4" data-testid="store-settings-panel-numbers">
          <h2 className="text-lg font-bold text-slate-900">রিসিভিং পেমেন্ট নম্বর ও মাধ্যম</h2>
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
      )}

      {/* ট্যাব ৩: সংযোগ */}
      {activeTab === 'connections' && (
        <div className="space-y-4" data-testid="store-settings-panel-connections">
          {/* Webhook — পেমেন্টের খবর পাঠানোর ঠিকানা (লকড কার্ড) */}
          <StoreWebhookCard
            store={selectedStore}
            canEdit={selectedStorePermissions.canEditSettings && !isSuspendedByAdmin}
            isPaused={isSettingsLocked}
          />

          {/* স্টোর API কী (x-store-key) (লকড কার্ড) */}
          <StoreApiKeyCard
            store={selectedStore}
            canRotate={selectedStorePermissions.canRotateStoreKey && !isSuspendedByAdmin}
            isPaused={isSettingsLocked}
          />

          {/* API Credential (সংযুক্ত অ্যাপের জন্য) — Worker v5.1 backed (লকড কার্ড) */}
          <StoreApiCredentialCard
            storeId={selectedStore.id}
            canEdit={selectedStorePermissions.canEditSettings && !isSuspendedByAdmin}
            isPaused={isSettingsLocked}
          />
        </div>
      )}

      {/* ট্যাব ৪: টিম */}
      {activeTab === 'team' && (
        <div
          data-testid="store-settings-panel-team"
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4"
        >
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

        {selectedStorePermissions.canManageMembers && !isSettingsLocked && (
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
                {selectedStorePermissions.canManageMembers && !isSettingsLocked && (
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
      )}

      {/* Simple Inline Confirmation Dialog for Member Removal */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">টিম মেম্বার সরাবেন?</h2>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[15px] text-slate-700 leading-relaxed">
              এই টিম মেম্বার আর এই স্টোরে অ্যাক্সেস করতে পারবেন না।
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
    </div>
  );
};
