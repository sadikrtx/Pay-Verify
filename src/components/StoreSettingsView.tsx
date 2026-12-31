import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Palette,
  Pencil,
  Save,
  Share2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  createEmptyStoreSocialLinks,
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_PAYMENT_PAGE_THEME,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  formatSocialLinkHref,
  formatStoreWebsiteDisplay,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  normalizeStoreSocialLinks,
  PAYMENT_PAGE_THEME_LABELS_BN,
  PAYMENT_PAGE_THEMES,
  STORE_SOCIAL_FIELDS,
  toBanglaDigits,
  validateRedirectDelaySecondsInput,
  validateStoreLogoUrl,
  validateStoreSocialLinks,
  validateStoreWebsiteUrl,
  type NormalizedStoreSocialLinks,
} from '../lib/checkoutFlow';
import {
  readStoreSettingsTabFromSearch,
  STORE_SETTINGS_TABS,
  type StoreSettingsTab,
} from '../lib/storeSettingsTabs';
import { buildPrettyMerchantUrl, getStoreSlug } from '../lib/storeRouting';
import {
  getStoreLifecycleStatus,
  isStoreSuspended,
  STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN,
} from '../lib/storeSuspension';
import {
  DEFAULT_STORE_ACCENT,
  type PaymentPageTheme,
  type StoreMemberRole,
  type StoreSocialLinkKey,
} from '../types/payment';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { StoreApiCredentialCard } from './StoreApiCredentialCard';
import { StoreApiKeyCard } from './StoreApiKeyCard';
import { StoreLogoUploader } from './StoreLogoUploader';
import { StorePaymentCategorySettings } from './StorePaymentCategorySettings';
import { StoreWebhookCard } from './StoreWebhookCard';
import { StoreStatusPill } from './WalletBadge';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';

const ROLE_LABELS_BN: Record<StoreMemberRole, string> = {
  'co-owner': 'সহ-মালিক (Co-owner)',
  manager: 'ম্যানেজার (Manager)',
  viewer: 'দর্শক (Viewer)',
};

type EditingGeneralSection = 'branding' | 'social' | 'session' | null;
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
    saveStorePaymentCategories,
    saveStoreSettings,
    addStoreMember,
    removeStoreMember,
  } = usePayVerify();

  // Which section is currently in Edit mode (all start CLOSED)
  const [editingSection, setEditingSection] = useState<EditingGeneralSection>(null);

  // Branding & general drafts
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [accentColor, setAccentColor] = useState(DEFAULT_STORE_ACCENT);

  // Social links draft
  const [socialDraft, setSocialDraft] = useState<NormalizedStoreSocialLinks>(
    createEmptyStoreSocialLinks
  );

  // Session settings draft
  const [uniquePaisa, setUniquePaisa] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(15);
  const [cancelRedirectDelayInput, setCancelRedirectDelayInput] = useState(
    String(DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS)
  );
  const [successRedirectDelayInput, setSuccessRedirectDelayInput] = useState(
    String(DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS)
  );
  const [paymentPageTheme, setPaymentPageTheme] = useState<PaymentPageTheme>(
    DEFAULT_PAYMENT_PAGE_THEME
  );

  const [saving, setSaving] = useState(false);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [copiedStoreId, setCopiedStoreId] = useState(false);
  const [copiedWebsite, setCopiedWebsite] = useState(false);

  // Team Member Form (closed by default)
  const [showAddMemberForm, setShowAddMemberForm] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<StoreMemberRole>('manager');
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberSuccess, setMemberSuccess] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction>(null);

  const [activeTab, setActiveTab] = useState<StoreSettingsTab>(() =>
    typeof window !== 'undefined' ? readStoreSettingsTabFromSearch(window.location.search) : 'general'
  );

  const lastStoreIdRef = useRef<string | null>(null);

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

  // Sync drafts safely:
  // - On switching stores (selectedStore.id changes): close all edit forms, clear notices, hydrate from new store
  // - On same-store snapshot refresh: ONLY sync sections that are NOT actively being edited so user typing is never wiped
  useEffect(() => {
    if (!selectedStore) {
      lastStoreIdRef.current = null;
      return;
    }

    const storeChanged = lastStoreIdRef.current !== selectedStore.id;
    lastStoreIdRef.current = selectedStore.id;

    if (storeChanged) {
      setEditingSection(null);
      setSectionError(null);
      setSavedBanner(null);
      setShowAddMemberForm(false);
      setMemberEmail('');
      setMemberError(null);
      setMemberSuccess(null);
      setPendingConfirm(null);
    }

    if (storeChanged || editingSection !== 'branding') {
      setName(selectedStore.name);
      setNameEn(selectedStore.nameEn || '');
      setLogoUrl(selectedStore.logoUrl || '');
      setLogoDataUrl(selectedStore.logoDataUrl || '');
      setWebsiteUrl(selectedStore.websiteUrl || '');
      setAccentColor(selectedStore.accentColor || DEFAULT_STORE_ACCENT);
    }

    if (storeChanged || editingSection !== 'social') {
      setSocialDraft(normalizeStoreSocialLinks(selectedStore.socialLinks));
    }

    if (storeChanged || editingSection !== 'session') {
      setUniquePaisa(selectedStore.uniquePaisa);
      setSessionMinutes(selectedStore.sessionMinutes);
      setCancelRedirectDelayInput(
        String(
          normalizeRedirectDelaySeconds(
            selectedStore.cancelRedirectDelaySeconds,
            DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
          )
        )
      );
      setSuccessRedirectDelayInput(
        String(
          normalizeRedirectDelaySeconds(
            selectedStore.successRedirectDelaySeconds,
            DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
          )
        )
      );
      setPaymentPageTheme(normalizePaymentPageTheme(selectedStore.paymentPageTheme));
    }
  }, [selectedStore, editingSection]);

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

  const savedSocial = normalizeStoreSocialLinks(selectedStore.socialLinks);
  const savedWebsiteCheck = validateStoreWebsiteUrl(selectedStore.websiteUrl);
  const savedWebsiteNormalized =
    savedWebsiteCheck.valid && savedWebsiteCheck.normalized ? savedWebsiteCheck.normalized : '';
  const savedWebsiteDisplay = savedWebsiteNormalized
    ? formatStoreWebsiteDisplay(savedWebsiteNormalized) || savedWebsiteNormalized
    : '';

  const showTransientSavedBanner = (message: string) => {
    setSavedBanner(message);
    window.setTimeout(() => {
      setSavedBanner((curr) => (curr === message ? null : curr));
    }, 3500);
  };

  const openEditBranding = () => {
    if (!canEdit || saving) return;
    setName(selectedStore.name);
    setNameEn(selectedStore.nameEn || '');
    setLogoUrl(selectedStore.logoUrl || '');
    setLogoDataUrl(selectedStore.logoDataUrl || '');
    setWebsiteUrl(selectedStore.websiteUrl || '');
    setAccentColor(selectedStore.accentColor || DEFAULT_STORE_ACCENT);
    setSectionError(null);
    setSavedBanner(null);
    setEditingSection('branding');
  };

  const openEditSocial = () => {
    if (!canEdit || saving) return;
    setSocialDraft(normalizeStoreSocialLinks(selectedStore.socialLinks));
    setSectionError(null);
    setSavedBanner(null);
    setEditingSection('social');
  };

  const openEditSession = () => {
    if (!canEdit || saving) return;
    setUniquePaisa(selectedStore.uniquePaisa);
    setSessionMinutes(selectedStore.sessionMinutes);
    setCancelRedirectDelayInput(
      String(
        normalizeRedirectDelaySeconds(
          selectedStore.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        )
      )
    );
    setSuccessRedirectDelayInput(
      String(
        normalizeRedirectDelaySeconds(
          selectedStore.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        )
      )
    );
    setPaymentPageTheme(normalizePaymentPageTheme(selectedStore.paymentPageTheme));
    setSectionError(null);
    setSavedBanner(null);
    setEditingSection('session');
  };

  const cancelEditing = () => {
    if (saving) return;
    setSectionError(null);
    setName(selectedStore.name);
    setNameEn(selectedStore.nameEn || '');
    setLogoUrl(selectedStore.logoUrl || '');
    setLogoDataUrl(selectedStore.logoDataUrl || '');
    setWebsiteUrl(selectedStore.websiteUrl || '');
    setAccentColor(selectedStore.accentColor || DEFAULT_STORE_ACCENT);
    setSocialDraft(normalizeStoreSocialLinks(selectedStore.socialLinks));
    setUniquePaisa(selectedStore.uniquePaisa);
    setSessionMinutes(selectedStore.sessionMinutes);
    setCancelRedirectDelayInput(
      String(
        normalizeRedirectDelaySeconds(
          selectedStore.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        )
      )
    );
    setSuccessRedirectDelayInput(
      String(
        normalizeRedirectDelaySeconds(
          selectedStore.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        )
      )
    );
    setPaymentPageTheme(normalizePaymentPageTheme(selectedStore.paymentPageTheme));
    setEditingSection(null);
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSectionError(null);
    setSavedBanner(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setSectionError('স্টোরের নাম লিখুন।');
      return;
    }

    const websiteCheck = validateStoreWebsiteUrl(websiteUrl);
    if (!websiteCheck.valid) {
      setSectionError(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট ঠিকানা লিখুন।');
      return;
    }

    const logoCheck = validateStoreLogoUrl(logoUrl);
    if (!logoCheck.valid) {
      setSectionError(logoCheck.errorBn || 'সঠিক লোগো URL লিখুন।');
      return;
    }

    setSaving(true);
    try {
      await saveStoreSettings(selectedStore.id, {
        name: trimmedName,
        nameEn: nameEn.trim(),
        uniquePaisa: selectedStore.uniquePaisa,
        sessionMinutes: selectedStore.sessionMinutes,
        cancelRedirectDelaySeconds: normalizeRedirectDelaySeconds(
          selectedStore.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        ),
        successRedirectDelaySeconds: normalizeRedirectDelaySeconds(
          selectedStore.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        ),
        paymentPageTheme: normalizePaymentPageTheme(selectedStore.paymentPageTheme),
        logoUrl: logoCheck.normalized,
        logoDataUrl,
        websiteUrl: websiteCheck.normalized,
        socialLinks: savedSocial,
        accentColor,
      });
      setWebsiteUrl(websiteCheck.normalized);
      setLogoUrl(logoCheck.normalized);
      setEditingSection(null);
      showTransientSavedBanner('স্টোর তথ্য ও ব্র্যান্ডিং সংরক্ষিত হয়েছে।');
    } catch (err) {
      // Keep user's typed values intact in edit mode on any failure!
      setSectionError(formatFirestoreErrorMessageBn(err, 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSectionError(null);
    setSavedBanner(null);

    const socialCheck = validateStoreSocialLinks(socialDraft);
    if (!socialCheck.valid) {
      setSectionError(socialCheck.errorBn || 'সঠিক সোশ্যাল লিংক লিখুন।');
      return;
    }

    setSaving(true);
    try {
      await saveStoreSettings(selectedStore.id, {
        name: selectedStore.name,
        nameEn: selectedStore.nameEn || '',
        uniquePaisa: selectedStore.uniquePaisa,
        sessionMinutes: selectedStore.sessionMinutes,
        cancelRedirectDelaySeconds: normalizeRedirectDelaySeconds(
          selectedStore.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        ),
        successRedirectDelaySeconds: normalizeRedirectDelaySeconds(
          selectedStore.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        ),
        paymentPageTheme: normalizePaymentPageTheme(selectedStore.paymentPageTheme),
        logoUrl: selectedStore.logoUrl || '',
        logoDataUrl: selectedStore.logoDataUrl || '',
        websiteUrl: selectedStore.websiteUrl || '',
        socialLinks: socialCheck.normalized,
        accentColor: selectedStore.accentColor || DEFAULT_STORE_ACCENT,
      });
      setSocialDraft(socialCheck.normalized);
      setEditingSection(null);
      showTransientSavedBanner('সোশ্যাল লিংক সংরক্ষিত হয়েছে।');
    } catch (err) {
      // Keep user's typed values intact in edit mode on any failure!
      setSectionError(formatFirestoreErrorMessageBn(err, 'সোশ্যাল লিংক সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSectionError(null);
    setSavedBanner(null);

    if (
      !Number.isFinite(sessionMinutes) ||
      !Number.isInteger(sessionMinutes) ||
      sessionMinutes < 5 ||
      sessionMinutes > 120
    ) {
      setSectionError('সেশনের মেয়াদ ৫ থেকে ১২০ মিনিটের মধ্যে হতে হবে।');
      return;
    }

    const cancelDelayCheck = validateRedirectDelaySecondsInput(
      cancelRedirectDelayInput,
      DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
    );
    if (!cancelDelayCheck.valid) {
      setSectionError(cancelDelayCheck.errorBn || '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।');
      return;
    }

    const successDelayCheck = validateRedirectDelaySecondsInput(
      successRedirectDelayInput,
      DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
    );
    if (!successDelayCheck.valid) {
      setSectionError(successDelayCheck.errorBn || '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।');
      return;
    }

    setSaving(true);
    try {
      await saveStoreSettings(selectedStore.id, {
        name: selectedStore.name,
        nameEn: selectedStore.nameEn || '',
        uniquePaisa,
        sessionMinutes,
        cancelRedirectDelaySeconds: cancelDelayCheck.value,
        successRedirectDelaySeconds: successDelayCheck.value,
        paymentPageTheme,
        logoUrl: selectedStore.logoUrl || '',
        logoDataUrl: selectedStore.logoDataUrl || '',
        websiteUrl: selectedStore.websiteUrl || '',
        socialLinks: savedSocial,
        accentColor: selectedStore.accentColor || DEFAULT_STORE_ACCENT,
      });
      setEditingSection(null);
      showTransientSavedBanner('পেমেন্ট সেশন সেটিংস সংরক্ষিত হয়েছে।');
    } catch (err) {
      setSectionError(formatFirestoreErrorMessageBn(err, 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'));
    } finally {
      setSaving(false);
    }
  };

  const handleSocialFieldChange = (key: StoreSocialLinkKey, value: string) => {
    setSocialDraft((prev) => ({ ...prev, [key]: value }));
    if (sectionError) setSectionError(null);
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSettingsLocked || memberBusy) return;
    setMemberError(null);
    setMemberSuccess(null);
    setMemberBusy(true);
    try {
      await addStoreMember(selectedStore.id, memberEmail.trim(), memberRole);
      setMemberEmail('');
      setShowAddMemberForm(false);
      setMemberSuccess('মেম্বার সফলভাবে যুক্ত হয়েছেন।');
    } catch (err) {
      setMemberError(formatFirestoreErrorMessageBn(err, 'মেম্বার যুক্ত করা যায়নি, আবার চেষ্টা করুন।'));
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
      setMemberError(formatFirestoreErrorMessageBn(err, 'মেম্বার সরানো যায়নি, আবার চেষ্টা করুন।'));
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
    <div className="space-y-4 max-w-4xl min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            স্টোর সেটিংস
          </h1>
          <StoreStatusPill status={storeStatus} testId="store-settings-status-pill" />
        </div>
        {selectedStoreIsPaused && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900">
              প্ল্যান লিমিটের বাইরে — পজ
            </span>
          </div>
        )}
      </div>

      {isSuspendedByAdmin && (
        <div
          data-testid="store-settings-admin-suspended-note"
          className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-sm font-semibold text-amber-900"
        >
          {STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN}
        </div>
      )}

      {selectedStoreIsPaused && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm leading-relaxed text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span className="break-words">
            <strong>পজ করা স্টোর:</strong> প্ল্যান সীমার বাইরে থাকায় শুধুমাত্র দেখা যাবে, পরিবর্তন করা যাবে না।
          </span>
        </div>
      )}

      {!isSettingsLocked && !selectedStorePermissions.canEditSettings && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm leading-relaxed text-amber-950">
          এই স্টোরের সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।
        </div>
      )}

      {savedBanner && (
        <div
          data-testid="store-settings-saved-banner"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* ৪-ট্যাব নেভিগেশন (Prompt 57 Deep Teal Pill Bar + Single-Row Scroll) */}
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
        <div className="space-y-4 min-w-0" data-testid="store-settings-panel-general">
          {/* Store Summary Card */}
          <div
            data-testid="store-settings-id-card"
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <StoreBrandAvatar
                name={selectedStore.name}
                nameEn={selectedStore.nameEn}
                logoUrl={selectedStore.logoUrl}
                logoDataUrl={selectedStore.logoDataUrl}
                size="md"
                testId="store-settings-avatar"
              />
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base sm:text-lg font-bold text-slate-900 break-words">
                    {selectedStore.name}
                  </span>
                  {selectedStore.nameEn?.trim() && (
                    <span className="text-xs font-medium text-slate-500">
                      ({selectedStore.nameEn.trim()})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">Store ID:</span>
                  <code
                    data-testid="store-settings-store-id"
                    className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-xs text-slate-900 break-all select-all"
                  >
                    {selectedStore.id}
                  </code>
                </div>

                {savedWebsiteNormalized && (
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={savedWebsiteNormalized}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="store-settings-card-website"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline min-w-0"
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span className="break-all">{savedWebsiteDisplay}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextToClipboard(savedWebsiteNormalized).then((ok) => {
                          if (ok) {
                            setCopiedWebsite(true);
                            window.setTimeout(() => setCopiedWebsite(false), 2000);
                          }
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedWebsite ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedWebsite ? 'কপি হয়েছে' : 'কপি'}</span>
                    </button>
                  </div>
                )}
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
              className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors shrink-0 min-h-[42px] ${
                copiedStoreId
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {copiedStoreId ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>কপি হয়েছে</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Store ID কপি</span>
                </>
              )}
            </button>
          </div>

          {/* Card 1: স্টোর তথ্য ও ব্র্যান্ডিং (Closed by default) */}
          <section
            data-testid="store-branding-card"
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Palette className="w-4 h-4" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  স্টোর তথ্য ও ব্র্যান্ডিং
                </h2>
              </div>

              {canEdit && editingSection !== 'branding' && (
                <button
                  type="button"
                  onClick={openEditBranding}
                  data-testid="edit-store-branding-btn"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>সম্পাদনা</span>
                </button>
              )}
            </div>

            {editingSection === 'branding' ? (
              <form onSubmit={handleSaveBranding} className="space-y-4" data-testid="branding-edit-form">
                {sectionError && (
                  <div
                    data-testid="branding-edit-error"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span className="break-words">{sectionError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="store-settings-name-input"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      স্টোরের নাম (বাংলা)
                    </label>
                    <input
                      id="store-settings-name-input"
                      data-testid="store-settings-name-input"
                      type="text"
                      required
                      disabled={saving}
                      maxLength={80}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (sectionError) setSectionError(null);
                      }}
                      placeholder="আমার অনলাইন শপ"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="store-settings-name-en-input"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      স্টোরের নাম (ইংরেজি)
                    </label>
                    <input
                      id="store-settings-name-en-input"
                      data-testid="store-settings-name-en-input"
                      type="text"
                      disabled={saving}
                      maxLength={80}
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder="My Online Shop"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="store-settings-website-input"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      ওয়েবসাইট URL
                    </label>
                    <input
                      id="store-settings-website-input"
                      data-testid="store-settings-website-input"
                      type="url"
                      disabled={saving}
                      maxLength={512}
                      value={websiteUrl}
                      onChange={(e) => {
                        setWebsiteUrl(e.target.value);
                        if (sectionError) setSectionError(null);
                      }}
                      placeholder="https://your-shop.com"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="store-settings-logo-url-input"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      লোগো URL
                    </label>
                    <input
                      id="store-settings-logo-url-input"
                      data-testid="store-settings-logo-url-input"
                      type="url"
                      disabled={saving}
                      maxLength={512}
                      value={logoUrl}
                      onChange={(e) => {
                        const nextUrl = e.target.value;
                        setLogoUrl(nextUrl);
                        // If merchant enters/changes a linked logo URL, clear stale uploaded data URL so the linked logo previews & displays
                        if (nextUrl.trim() && logoDataUrl) {
                          setLogoDataUrl('');
                        }
                        if (sectionError) setSectionError(null);
                      }}
                      placeholder="https://your-shop.com/logo.png"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      স্টোর লোগো আপলোড
                    </label>
                    <StoreLogoUploader
                      name={name}
                      nameEn={nameEn}
                      logoDataUrl={logoDataUrl}
                      logoUrl={logoUrl}
                      disabled={saving}
                      onChangeLogoDataUrl={(nextData) => {
                        setLogoDataUrl(nextData);
                        if (sectionError) setSectionError(null);
                      }}
                      onRemoveLogo={() => {
                        setLogoDataUrl('');
                        setLogoUrl('');
                      }}
                      testIdPrefix="settings-store-logo"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="store-settings-accent-input"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      অ্যাকসেন্ট রঙ
                    </label>
                    <div className="flex items-center gap-2.5">
                      <input
                        type="color"
                        aria-label="অ্যাকসেন্ট রঙ বাছাই"
                        disabled={saving}
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        className="w-11 h-[44px] rounded-xl border border-slate-300 p-1 bg-white cursor-pointer disabled:opacity-50 shrink-0"
                      />
                      <input
                        id="store-settings-accent-input"
                        type="text"
                        disabled={saving}
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        maxLength={7}
                        className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={cancelEditing}
                    data-testid="cancel-store-branding-btn"
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    data-testid="save-store-general-settings-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm font-semibold disabled:opacity-60 shadow-xs transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <dl
                data-testid="branding-locked-view"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
              >
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                  <dt className="text-xs font-semibold text-slate-600">স্টোরের নাম (বাংলা)</dt>
                  <dd
                    data-testid="locked-value-name"
                    className="mt-1 text-sm font-semibold text-slate-900 break-words"
                  >
                    {selectedStore.name}
                  </dd>
                </div>

                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                  <dt className="text-xs font-semibold text-slate-600">স্টোরের নাম (ইংরেজি)</dt>
                  <dd
                    data-testid="locked-value-name-en"
                    className="mt-1 text-sm font-medium text-slate-900 break-words"
                  >
                    {selectedStore.nameEn?.trim() || (
                      <span className="text-slate-400">সেট করা হয়নি</span>
                    )}
                  </dd>
                </div>

                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                  <dt className="text-xs font-semibold text-slate-600">ওয়েবসাইট URL</dt>
                  <dd data-testid="locked-value-website" className="mt-1 text-sm break-all">
                    {savedWebsiteNormalized ? (
                      <a
                        href={savedWebsiteNormalized}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs sm:text-sm font-semibold text-[#0F766E] hover:underline break-all"
                      >
                        <span>{savedWebsiteNormalized}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-slate-400">সেট করা হয়নি</span>
                    )}
                  </dd>
                </div>

                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                  <dt className="text-xs font-semibold text-slate-600">লোগো URL</dt>
                  <dd data-testid="locked-value-logo-url" className="mt-1 text-sm break-all">
                    {selectedStore.logoUrl?.trim() ? (
                      <a
                        href={selectedStore.logoUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs sm:text-sm font-semibold text-[#0F766E] hover:underline break-all"
                      >
                        {selectedStore.logoUrl.trim()}
                      </a>
                    ) : selectedStore.logoDataUrl?.trim() ? (
                      <span className="text-xs font-semibold text-slate-700">
                        আপলোডকৃত লোগো সংরক্ষিত
                      </span>
                    ) : (
                      <span className="text-slate-400">সেট করা হয়নি</span>
                    )}
                  </dd>
                </div>

                <div className="sm:col-span-2 rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <StoreBrandAvatar
                      name={selectedStore.name}
                      nameEn={selectedStore.nameEn}
                      logoUrl={selectedStore.logoUrl}
                      logoDataUrl={selectedStore.logoDataUrl}
                      size="sm"
                      testId="locked-store-logo-preview"
                    />
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-600">লোগো প্রিভিউ</dt>
                      <dd className="text-xs font-medium text-slate-700 mt-0.5">
                        {selectedStore.logoDataUrl?.trim()
                          ? 'আপলোডকৃত লোগো সক্রিয়'
                          : selectedStore.logoUrl?.trim()
                            ? 'লোগো URL সক্রিয়'
                            : 'ডিফল্ট অক্ষর ব্যাজ'}
                      </dd>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-slate-600">অ্যাকসেন্ট:</span>
                    <span
                      className="w-5 h-5 rounded-md border border-slate-300 inline-block"
                      style={{ backgroundColor: selectedStore.accentColor || DEFAULT_STORE_ACCENT }}
                    />
                    <code className="font-mono text-xs text-slate-800">
                      {selectedStore.accentColor || DEFAULT_STORE_ACCENT}
                    </code>
                  </div>
                </div>
              </dl>
            )}
          </section>

          {/* Card 2: সোশ্যাল লিংক (Closed by default) */}
          <section
            data-testid="store-social-card"
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Share2 className="w-4 h-4" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">সোশ্যাল লিংক</h2>
              </div>

              {canEdit && editingSection !== 'social' && (
                <button
                  type="button"
                  onClick={openEditSocial}
                  data-testid="edit-store-social-btn"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>সম্পাদনা</span>
                </button>
              )}
            </div>

            {editingSection === 'social' ? (
              <form onSubmit={handleSaveSocial} className="space-y-4" data-testid="social-edit-form">
                {sectionError && (
                  <div
                    data-testid="social-edit-error"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span className="break-words">{sectionError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {STORE_SOCIAL_FIELDS.map((field) => (
                    <div key={field.key}>
                      <label
                        htmlFor={`social-input-${field.key}`}
                        className="block text-sm font-semibold text-slate-800 mb-1.5"
                      >
                        {field.label}
                      </label>
                      <input
                        id={`social-input-${field.key}`}
                        data-testid={`input-social-${field.key}`}
                        type={field.key === 'whatsapp' ? 'text' : 'url'}
                        disabled={saving}
                        maxLength={300}
                        value={socialDraft[field.key]}
                        onChange={(e) => handleSocialFieldChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={cancelEditing}
                    data-testid="cancel-store-social-btn"
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    data-testid="save-store-social-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm font-semibold disabled:opacity-60 shadow-xs transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <dl
                data-testid="social-locked-view"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
              >
                {STORE_SOCIAL_FIELDS.map((field) => {
                  const val = savedSocial[field.key] || '';
                  const href = formatSocialLinkHref(field.key as StoreSocialLinkKey, val);
                  return (
                    <div
                      key={field.key}
                      className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0"
                    >
                      <dt className="text-xs font-semibold text-slate-600">{field.label}</dt>
                      <dd
                        data-testid={`locked-social-${field.key}`}
                        className="mt-1 text-sm break-all"
                      >
                        {val ? (
                          href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs sm:text-sm font-semibold text-[#0F766E] hover:underline break-all"
                            >
                              <span>{val}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          ) : (
                            <span className="font-mono text-xs sm:text-sm font-semibold text-slate-900 break-all">
                              {val}
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">সেট করা হয়নি</span>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </section>

          {/* Card 3: পেমেন্ট সেশন সেটিংস (Closed by default) */}
          <section
            data-testid="store-session-card"
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  পেমেন্ট সেশন সেটিংস
                </h2>
              </div>

              {canEdit && editingSection !== 'session' && (
                <button
                  type="button"
                  onClick={openEditSession}
                  data-testid="edit-store-session-btn"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>সম্পাদনা</span>
                </button>
              )}
            </div>

            {editingSection === 'session' ? (
              <form
                onSubmit={handleSaveSession}
                noValidate
                className="space-y-4"
                data-testid="session-edit-form"
              >
                {sectionError && (
                  <div
                    data-testid="session-edit-error"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span className="break-words">{sectionError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div>
                    <label
                      htmlFor="store-settings-session-minutes"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      সেশনের মেয়াদ (মিনিট)
                    </label>
                    <input
                      id="store-settings-session-minutes"
                      data-testid="store-settings-session-minutes"
                      type="number"
                      min={5}
                      max={120}
                      required
                      disabled={saving}
                      value={sessionMinutes}
                      onChange={(e) => setSessionMinutes(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                    <span className="text-sm font-semibold text-slate-800">
                      ইউনিক পয়সা (uniquePaisa)
                    </span>
                    <button
                      type="button"
                      disabled={saving}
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                  <div>
                    <label
                      htmlFor="store-settings-cancel-redirect-delay"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      বাতিল হলে ফিরবে (সেকেন্ড)
                    </label>
                    <input
                      id="store-settings-cancel-redirect-delay"
                      data-testid="store-settings-cancel-redirect-delay"
                      type="number"
                      min={0}
                      max={60}
                      step={1}
                      inputMode="numeric"
                      disabled={saving}
                      value={cancelRedirectDelayInput}
                      onChange={(e) => {
                        setCancelRedirectDelayInput(e.target.value);
                        if (sectionError) setSectionError(null);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="store-settings-success-redirect-delay"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      সফল হলে ফিরবে (সেকেন্ড)
                    </label>
                    <input
                      id="store-settings-success-redirect-delay"
                      data-testid="store-settings-success-redirect-delay"
                      type="number"
                      min={0}
                      max={60}
                      step={1}
                      inputMode="numeric"
                      disabled={saving}
                      value={successRedirectDelayInput}
                      onChange={(e) => {
                        setSuccessRedirectDelayInput(e.target.value);
                        if (sectionError) setSectionError(null);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <span
                    id="store-settings-payment-page-theme-label"
                    className="block text-sm font-semibold text-slate-800 mb-2"
                  >
                    পেমেন্ট পেজের থিম
                  </span>
                  <div
                    role="radiogroup"
                    aria-labelledby="store-settings-payment-page-theme-label"
                    data-testid="store-settings-payment-page-theme"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  >
                    {PAYMENT_PAGE_THEMES.map((option) => {
                      const selected = paymentPageTheme === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={saving}
                          data-testid={`store-settings-theme-option-${option}`}
                          onClick={() => {
                            setPaymentPageTheme(option);
                            if (sectionError) setSectionError(null);
                          }}
                          className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm font-semibold text-center transition-colors disabled:opacity-60 ${
                            selected
                              ? 'border-[#0F766E] bg-teal-50 text-[#0F766E] ring-1 ring-[#0F766E]'
                              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          {PAYMENT_PAGE_THEME_LABELS_BN[option]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={cancelEditing}
                    data-testid="cancel-store-session-btn"
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    data-testid="save-store-session-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm font-semibold disabled:opacity-60 shadow-xs transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <dl
                data-testid="session-locked-view"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
              >
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3">
                  <dt className="text-xs font-semibold text-slate-600">সেশনের মেয়াদ</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {toBanglaDigits(selectedStore.sessionMinutes)} মিনিট
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3">
                  <dt className="text-xs font-semibold text-slate-600">ইউনিক পয়সা (uniquePaisa)</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900">
                    {selectedStore.uniquePaisa ? 'চালু' : 'বন্ধ'}
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3">
                  <dt className="text-xs font-semibold text-slate-600">বাতিল হলে ফিরবে (সেকেন্ড)</dt>
                  <dd
                    data-testid="store-settings-cancel-redirect-delay-value"
                    className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                  >
                    {toBanglaDigits(
                      normalizeRedirectDelaySeconds(
                        selectedStore.cancelRedirectDelaySeconds,
                        DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
                      )
                    )}{' '}
                    সেকেন্ড
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3">
                  <dt className="text-xs font-semibold text-slate-600">সফল হলে ফিরবে (সেকেন্ড)</dt>
                  <dd
                    data-testid="store-settings-success-redirect-delay-value"
                    className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                  >
                    {toBanglaDigits(
                      normalizeRedirectDelaySeconds(
                        selectedStore.successRedirectDelaySeconds,
                        DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
                      )
                    )}{' '}
                    সেকেন্ড
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 sm:col-span-2">
                  <dt className="text-xs font-semibold text-slate-600">পেমেন্ট পেজের থিম</dt>
                  <dd
                    data-testid="store-settings-payment-page-theme-value"
                    className="mt-1 text-sm font-semibold text-slate-900"
                  >
                    {PAYMENT_PAGE_THEME_LABELS_BN[normalizePaymentPageTheme(selectedStore.paymentPageTheme)]}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        </div>
      )}

      {/* ট্যাব ২: পেমেন্ট নম্বর */}
      {activeTab === 'numbers' && (
        <section className="space-y-4 min-w-0" data-testid="store-settings-panel-numbers">
          <StorePaymentCategorySettings
            store={selectedStore}
            canEdit={canEdit}
            onSaveMethods={(nextAccounts, nextEnabled) =>
              saveStorePaymentMethods(selectedStore.id, nextAccounts, nextEnabled)
            }
            onSavePaymentCategories={(input) =>
              saveStorePaymentCategories(selectedStore.id, input)
            }
          />
        </section>
      )}

      {/* ট্যাব ৩: সংযোগ */}
      {activeTab === 'connections' && (
        <div className="space-y-4 min-w-0" data-testid="store-settings-panel-connections">
          <StoreWebhookCard
            store={selectedStore}
            canEdit={selectedStorePermissions.canEditSettings && !isSuspendedByAdmin}
            isPaused={isSettingsLocked}
          />
          <StoreApiKeyCard
            store={selectedStore}
            canRotate={selectedStorePermissions.canRotateStoreKey && !isSuspendedByAdmin}
            isPaused={isSettingsLocked}
          />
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
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">টিম মেম্বার</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {effectivePlan && (
                <span className="text-xs sm:text-sm font-medium text-slate-600 tabular-nums">
                  সীমা: {effectivePlan.features.members.toLocaleString('bn-BD')} জন
                </span>
              )}
              {selectedStorePermissions.canManageMembers && !isSettingsLocked && !showAddMemberForm && (
                <button
                  type="button"
                  data-testid="open-add-member-btn"
                  onClick={() => {
                    setMemberError(null);
                    setMemberSuccess(null);
                    setShowAddMemberForm(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-xs sm:text-sm font-semibold transition-colors"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>মেম্বার যুক্ত করুন</span>
                </button>
              )}
            </div>
          </div>

          {memberError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
              {memberError}
            </div>
          )}
          {memberSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
              {memberSuccess}
            </div>
          )}

          {selectedStorePermissions.canManageMembers && !isSettingsLocked && showAddMemberForm && (
            <form
              onSubmit={handleAddMemberSubmit}
              data-testid="add-member-form"
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label
                    htmlFor="team-member-email-input"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    মেম্বারের ইমেইল
                  </label>
                  <input
                    id="team-member-email-input"
                    type="email"
                    required
                    disabled={memberBusy}
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="member@example.com"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label
                    htmlFor="team-member-role-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    ভূমিকা
                  </label>
                  <select
                    id="team-member-role-select"
                    disabled={memberBusy}
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as StoreMemberRole)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  >
                    <option value="co-owner">সহ-মালিক (Co-owner)</option>
                    <option value="manager">ম্যানেজার (Manager)</option>
                    <option value="viewer">দর্শক (Viewer)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={memberBusy}
                  onClick={() => {
                    setShowAddMemberForm(false);
                    setMemberEmail('');
                    setMemberError(null);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={memberBusy}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{memberBusy ? 'যুক্ত হচ্ছে...' : 'যুক্ত করুন'}</span>
                </button>
              </div>
            </form>
          )}

          {memberEntries.length === 0 ? (
            <div className="text-sm text-slate-600 py-1">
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
                    <div className="text-xs font-medium text-slate-600 mt-0.5">
                      {ROLE_LABELS_BN[role]}
                    </div>
                  </div>
                  {selectedStorePermissions.canManageMembers && !isSettingsLocked && (
                    <button
                      type="button"
                      disabled={memberBusy}
                      onClick={() => setPendingConfirm({ kind: 'remove_member', uid })}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-semibold text-rose-800 hover:bg-rose-100 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>সরান</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog for Member Removal */}
      {pendingConfirm && (
        <div
          className="pv-modal-backdrop"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">টিম মেম্বার সরাবেন?</h2>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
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
