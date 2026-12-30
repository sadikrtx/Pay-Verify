import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  CreditCard,
  Download,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Settings,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Store,
  UserCircle2,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { buildMerchantMobileNavModel } from '../lib/mobileNav';
import { MobileBottomNav } from './MobileBottomNav';
import {
  countActivePendingSessions,
  getMerchantPlanBadgeLabel,
} from '../lib/merchantTruth';
import {
  buildPrettyMerchantUrl,
  findStoreBySlug,
  getStoreSlug,
  parseMerchantRouteUrl,
} from '../lib/storeRouting';
import {
  isExplicitStoreSettingsTab,
  readStoreSettingsTabFromSearch,
} from '../lib/storeSettingsTabs';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import { StoreSwitcher } from './StoreSwitcher';
import { MarketingPlansView } from './MarketingPlansView';
import { OverviewView } from './OverviewView';
import { SessionsView } from './SessionsView';
import { UnmatchedSmsView } from './UnmatchedSmsView';
import { TransactionsView } from './TransactionsView';
import { PaymentPageSettingsView } from './PaymentPageSettingsView';
import { StoreSettingsView } from './StoreSettingsView';
import { MyStoresView } from './MyStoresView';
import { DeviceConnectionView } from './DeviceConnectionView';
import { ApiDocsView } from './ApiDocsView';
import { ChangelogView } from './ChangelogView';
import { AccountView } from './AccountView';

export type MerchantTab =
  | 'overview'
  | 'sessions'
  | 'unmatched_sms'
  | 'sms'
  | 'payment_page'
  | 'store_settings'
  | 'my_stores'
  | 'device'
  | 'api_docs'
  | 'changelog'
  | 'account';

const MERCHANT_TAB_LABELS: Record<MerchantTab, string> = {
  overview: 'ওভারভিউ',
  sessions: 'লাইভ সেশন',
  unmatched_sms: 'মেলেনি এমন SMS',
  sms: 'SMS লগ',
  payment_page: 'পেমেন্ট পেজ সেটিংস',
  store_settings: 'স্টোর সেটিংস',
  my_stores: 'আমার স্টোরসমূহ',
  device: 'ফোন সংযোগ',
  api_docs: 'API ডকুমেন্ট',
  changelog: 'নতুন কি এসেছে',
  account: 'অ্যাকাউন্ট',
};

const ALL_MERCHANT_TABS = Object.keys(MERCHANT_TAB_LABELS) as MerchantTab[];

interface MerchantPortalShellProps {
  onNavigateDownload: () => void;
  onSignOut: () => void;
  renderSupportWidget?: (activeSectionLabel: string) => React.ReactNode;
}

export const MerchantPortalShell: React.FC<MerchantPortalShellProps> = ({
  onNavigateDownload,
  onSignOut,
  renderSupportWidget,
}) => {
  const {
    user,
    platformConfig,
    planEvaluation,
    effectivePlan,
    hasUnreadChangelog,
    accessibleStores,
    storesLoaded,
    selectedStore,
    selectedStoreId,
    isAllStoresOverview,
    setSelectedStoreId,
    selectAllStoresOverview,
    storeSessions,
    storeSmsPartition,
    deviceRejectedAlerts,
    newDeviceLoginAlert,
    dismissNewDeviceLoginAlert,
    publishedAppRelease,
  } = usePayVerify();

  const [activeTab, setActiveTab] = useState<MerchantTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    const parsed = parseMerchantRouteUrl(window.location.pathname, window.location.search);
    if (ALL_MERCHANT_TABS.includes(parsed.section)) {
      return parsed.section;
    }
    return 'overview';
  });
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [showInAppPlans, setShowInAppPlans] = useState(false);
  const [autoOpenTestModal, setAutoOpenTestModal] = useState(false);
  const [dismissedAppReleaseCode, setDismissedAppReleaseCode] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem('payverify_dismissed_app_release_code');
      return raw ? Number(raw) : null;
    } catch {
      return null;
    }
  });

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab, showInAppPlans]);

  // Canonicalize legacy (?section=...&tab=...), root (/), or /login URLs into pretty URLs
  // ONLY AFTER storesLoaded === true so we never redirect to the wrong store while loading.
  useEffect(() => {
    if (!storesLoaded || typeof window === 'undefined') return;

    const parsed = parseMerchantRouteUrl(window.location.pathname, window.location.search);

    if (isAllStoresOverview) {
      const settingsTab =
        activeTab === 'store_settings' ? parsed.settingsTab : null;
      const canonical = buildPrettyMerchantUrl({
        mode: 'all_stores',
        section: activeTab,
        settingsTab,
        currentSearch: window.location.search,
      });
      const current = `${window.location.pathname}${window.location.search}`;
      if (canonical !== current) {
        window.history.replaceState({}, '', canonical);
      }
      return;
    }

    if (selectedStore) {
      const slug = getStoreSlug(selectedStore.id, accessibleStores);
      const settingsTab =
        activeTab === 'store_settings' ? parsed.settingsTab : null;
      const canonical = buildPrettyMerchantUrl({
        mode: 'store',
        storeSlug: slug,
        section: activeTab,
        settingsTab,
        currentSearch: window.location.search,
      });
      const current = `${window.location.pathname}${window.location.search}`;
      if (canonical !== current) {
        window.history.replaceState({}, '', canonical);
      }
    }
  }, [storesLoaded, isAllStoresOverview, selectedStore, accessibleStores, activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseMerchantRouteUrl(window.location.pathname, window.location.search);
      const nextTab = ALL_MERCHANT_TABS.includes(parsed.section) ? parsed.section : 'overview';
      if (parsed.kind === 'all_stores_overview' && accessibleStores.length > 1) {
        selectAllStoresOverview({
          section: nextTab,
          settingsTab: parsed.settingsTab,
          skipUrlUpdate: true,
          skipStorageClear: true,
        });
        setActiveTab(nextTab);
        return;
      }
      if (parsed.kind === 'store_route' && parsed.storeSlug) {
        const matched = findStoreBySlug(parsed.storeSlug, accessibleStores);
        if (matched && matched.id !== selectedStoreId) {
          setSelectedStoreId(matched.id, {
            skipStorageWrite: true,
            skipUrlUpdate: true,
          });
        }
      }
      setActiveTab(nextTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [accessibleStores, selectedStoreId, selectAllStoresOverview, setSelectedStoreId]);

  const waitingCount = useMemo(
    () => countActivePendingSessions(storeSessions, nowMs),
    [storeSessions, nowMs]
  );
  const unmatchedSmsCount =
    !isAllStoresOverview && accessibleStores.length > 1
      ? storeSmsPartition.storeUnmatchedRealSms.length
      : storeSmsPartition.totalVisibleUnmatchedRealCount;

  const activeSectionLabel = showInAppPlans
    ? 'প্যাকেজ ও মূল্য'
    : MERCHANT_TAB_LABELS[activeTab] || 'ড্যাশবোর্ড';

  if (showInAppPlans) {
    return (
      <>
        <MarketingPlansView
          onBack={() => setShowInAppPlans(false)}
          backLabel="অ্যাকাউন্টে ফিরুন"
          currentPlanId={effectivePlan?.plan.id || null}
          onSelectPlan={() => {
            setShowInAppPlans(false);
            setActiveTab('account');
          }}
          actionLabel="এই প্ল্যান নিন"
        />
        {renderSupportWidget?.('প্যাকেজ ও মূল্য')}
      </>
    );
  }

  // Strictly the 11 merchant nav items — NEVER Super Admin, NEVER admin_app_updates
  const navItems: Array<{
    id: MerchantTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    unreadDot?: boolean;
  }> = [
    { id: 'overview', label: 'ওভারভিউ', icon: LayoutDashboard },
    { id: 'sessions', label: 'লাইভ সেশন', icon: Activity, badge: waitingCount },
    { id: 'unmatched_sms', label: 'মেলেনি এমন SMS', icon: Inbox, badge: unmatchedSmsCount },
    { id: 'sms', label: 'SMS লগ', icon: MessageSquareText },
    { id: 'payment_page', label: 'পেমেন্ট পেজ সেটিংস', icon: CreditCard },
    { id: 'store_settings', label: 'স্টোর সেটিংস', icon: Settings },
    { id: 'my_stores', label: 'আমার স্টোরসমূহ', icon: Store },
    { id: 'device', label: 'ফোন সংযোগ', icon: Smartphone },
    { id: 'api_docs', label: 'API ডকুমেন্ট', icon: BookOpen },
    {
      id: 'changelog',
      label: 'নতুন কি এসেছে',
      icon: Sparkles,
      unreadDot: hasUnreadChangelog,
    },
    { id: 'account', label: 'অ্যাকাউন্ট', icon: UserCircle2 },
  ];

  const mobileNavModel = buildMerchantMobileNavModel(navItems, activeTab);

  const selectTab = (tab: MerchantTab) => {
    setMoreSheetOpen(false);
    setActiveTab(tab);
    if (typeof window === 'undefined') return;

    const currentTabParam = new URLSearchParams(window.location.search).get('tab');
    const preservedTab =
      tab === 'store_settings' && isExplicitStoreSettingsTab(currentTabParam)
        ? readStoreSettingsTabFromSearch(window.location.search)
        : null;

    if (isAllStoresOverview) {
      const nextUrl = buildPrettyMerchantUrl({
        mode: 'all_stores',
        section: tab,
        settingsTab: preservedTab,
        currentSearch: window.location.search,
      });
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      return;
    }

    if (selectedStore) {
      const slug = getStoreSlug(selectedStore.id, accessibleStores);
      const nextUrl = buildPrettyMerchantUrl({
        mode: 'store',
        storeSlug: slug,
        section: tab,
        settingsTab: preservedTab,
        currentSearch: window.location.search,
      });
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        window.history.pushState({}, '', nextUrl);
      }
    }
  };

  const handleSelectAllStoresFromSwitcher = () => {
    const keepCurrentSection =
      activeTab === 'overview' ||
      activeTab === 'sessions' ||
      activeTab === 'unmatched_sms' ||
      activeTab === 'sms' ||
      activeTab === 'my_stores' ||
      activeTab === 'changelog' ||
      activeTab === 'account';
    const nextSection: MerchantTab = keepCurrentSection ? activeTab : 'overview';
    if (nextSection !== activeTab) {
      setActiveTab(nextSection);
    }
    selectAllStoresOverview({ section: nextSection });
  };

  const handleSelectSingleStoreFromSwitcher = (nextStoreId: string) => {
    if (!nextStoreId) return;
    const currentTabParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('tab')
        : null;
    const preservedTab =
      activeTab === 'store_settings' && isExplicitStoreSettingsTab(currentTabParam)
        ? readStoreSettingsTabFromSearch(window.location.search)
        : null;
    setSelectedStoreId(nextStoreId, {
      section: activeTab,
      settingsTab: preservedTab,
    });
  };

  const showStoreSwitcher = accessibleStores.length > 1;
  const planInactive = Boolean(planEvaluation && !planEvaluation.isActive);
  const inGrace = Boolean(planEvaluation?.inGrace);

  return (
    <div
      className="min-h-screen bg-[#F6F8F7] text-[#334155] flex flex-col lg:flex-row"
      data-testid="merchant-portal-shell"
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200">
          <div className="min-w-0">
            <PayVerifyBrandMark
              logoUrl={platformConfig.brandLogoUrl}
              logoDataUrl={platformConfig.brandLogoDataUrl}
              variant="dark"
              size="md"
            />
          </div>
        </div>

        {/* Store Switcher (shown after stores resolve when account has >1 store) */}
        {!storesLoaded ? (
          <div className="px-3.5 pt-3.5">
            <div className="h-10 rounded-xl bg-slate-100 animate-pulse" />
          </div>
        ) : (
          showStoreSwitcher && (
            <div className="px-3.5 pt-3.5">
              <StoreSwitcher
                stores={accessibleStores}
                selectedStore={selectedStore}
                isAllStoresOverview={isAllStoresOverview}
                onSelectAllStores={handleSelectAllStoresFromSwitcher}
                onSelectStore={handleSelectSingleStoreFromSwitcher}
                variant="desktop"
              />
            </div>
          )
        )}

        <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="মার্চেন্ট নেভিগেশন">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                onClick={() => selectTab(item.id)}
                className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                    : 'text-[#334155] hover:bg-slate-50 hover:text-[#0F172A] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active ? 'text-[#0F766E]' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {item.unreadDot && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-[#0F766E] ring-2 ring-teal-100"
                      data-testid="changelog-unread-dot"
                      aria-label="নতুন অপঠিত আপডেট"
                    />
                  )}
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 border border-amber-200 text-[#B45309] tabular-nums">
                      {item.badge.toLocaleString('bn-BD')}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          {planEvaluation && (
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-[#64748B] truncate">
                {effectivePlan?.plan.name || 'প্ল্যান'}
              </span>
              <span
                className={`font-semibold shrink-0 ${
                  inGrace
                    ? 'text-[#B45309]'
                    : planEvaluation.isActive
                      ? 'text-[#059669]'
                      : 'text-[#E11D48]'
                }`}
              >
                {getMerchantPlanBadgeLabel(planEvaluation)}
              </span>
            </div>
          )}
          <div className="text-xs text-[#64748B] truncate font-mono">{user?.email}</div>
          <button
            type="button"
            data-testid="merchant-portal-signout-btn"
            onClick={onSignOut}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            সাইন আউট
          </button>
        </div>
      </aside>

      {/* Mobile Slim Top Bar (logo left, updates + profile right — no hamburger menu) */}
      <header
        className="lg:hidden sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-2"
        data-testid="merchant-mobile-top-header"
      >
        <div className="flex items-center gap-2 min-w-0">
          <PayVerifyBrandMark
            logoUrl={platformConfig.brandLogoUrl}
            logoDataUrl={platformConfig.brandLogoDataUrl}
            variant="dark"
            size="sm"
          />
          {storesLoaded && showStoreSwitcher && (
            <StoreSwitcher
              stores={accessibleStores}
              selectedStore={selectedStore}
              isAllStoresOverview={isAllStoresOverview}
              onSelectAllStores={handleSelectAllStoresFromSwitcher}
              onSelectStore={handleSelectSingleStoreFromSwitcher}
              variant="mobile"
            />
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="merchant-mobile-updates-btn"
            onClick={() => selectTab('changelog')}
            className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              activeTab === 'changelog'
                ? 'bg-teal-50 text-[#0F766E]'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
            aria-label="নতুন কি এসেছে"
          >
            <Bell className="w-5 h-5" />
            {hasUnreadChangelog && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-[#0F766E] ring-2 ring-white absolute top-2.5 right-2.5"
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            data-testid="merchant-mobile-profile-btn"
            onClick={() => selectTab('account')}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              activeTab === 'account'
                ? 'bg-teal-50 text-[#0F766E]'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
            aria-label="অ্যাকাউন্ট"
          >
            <UserCircle2 className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 min-w-0">
        <div className="max-w-6xl mx-auto px-4 lg:px-6 pt-4 sm:pt-6 pb-24 lg:pb-12 space-y-4">
          {/* Plain Suspended Store Banner for Merchant */}
          {selectedStore?.suspended && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900"
              data-testid="merchant-store-suspended-banner"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold">
                      &ldquo;{selectedStore.name}&rdquo; স্টোরটি সাময়িকভাবে স্থগিত আছে
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                      স্থগিত
                    </span>
                  </div>
                  <div className="text-xs text-rose-800 mt-0.5">
                    স্থগিত থাকায় এই স্টোরে নতুন পেমেন্ট সেশন তৈরি ও SMS মিলানো বন্ধ রয়েছে, তবে ইতিমধ্যে খোলা সেশন স্বাভাবিক নিয়মে শেষ হতে পারবে।
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Merchant Android App Update Notice */}
          {publishedAppRelease &&
            dismissedAppReleaseCode !== publishedAppRelease.versionCode && (
              <div
                data-testid="merchant-app-update-notice"
                className={`flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border shadow-2xs ${
                  publishedAppRelease.mandatory
                    ? 'bg-rose-50 border-rose-300 text-rose-950'
                    : 'bg-white border-teal-200/90 text-slate-900'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      publishedAppRelease.mandatory
                        ? 'bg-rose-600 text-white'
                        : 'bg-teal-50 border border-teal-200 text-teal-700'
                    }`}
                  >
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">
                        PayVerify Android App — সর্বশেষ ভার্সন {publishedAppRelease.versionName}
                      </span>
                      {publishedAppRelease.mandatory && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          জরুরি আপডেট
                        </span>
                      )}
                    </div>
                    {publishedAppRelease.releaseNotes && (
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {publishedAppRelease.releaseNotes.split(/\r?\n/)[0]}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="merchant-app-update-download-btn"
                    onClick={onNavigateDownload}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition-colors ${
                      publishedAppRelease.mandatory
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    আপডেট ডাউনলোড করুন
                  </button>
                  <button
                    type="button"
                    data-testid="merchant-app-update-dismiss-btn"
                    onClick={() => {
                      setDismissedAppReleaseCode(publishedAppRelease.versionCode);
                      try {
                        window.localStorage.setItem(
                          'payverify_dismissed_app_release_code',
                          String(publishedAppRelease.versionCode)
                        );
                      } catch {
                        // Ignore
                      }
                    }}
                    className={`p-1.5 rounded-lg transition-colors ${
                      publishedAppRelease.mandatory
                        ? 'text-rose-700 hover:bg-rose-100'
                        : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                    aria-label="বন্ধ করুন"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

          {/* 3-Day Grace Period Warning Banner */}
          {inGrace && planEvaluation && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950"
              data-testid="grace-warning-banner"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <div className="font-bold">
                    প্ল্যানের মেয়াদ শেষ হয়েছে — {planEvaluation.labelBn}
                  </div>
                  <div className="text-xs text-amber-900 mt-0.5">
                    গ্রেস সময়ে আপনার সব পেমেন্ট সচল থাকবে। সংযোগ বিচ্ছিন্ন হওয়া এড়াতে এখনই প্ল্যান নবায়ন করুন।
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => selectTab('account')}
                className="px-3.5 py-2 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 shrink-0"
              >
                নবায়ন করুন
              </button>
            </div>
          )}

          {/* Honest Inactive / Trial Expired / Suspended Banner */}
          {planInactive && planEvaluation && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900"
              data-testid="plan-inactive-banner"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <div className="font-bold">
                    {planEvaluation.code === 'suspended'
                      ? 'আপনার অ্যাকাউন্ট স্থগিত করা হয়েছে'
                      : 'আপনার প্ল্যানের মেয়াদ শেষ হয়েছে'}
                  </div>
                  <div className="text-xs text-rose-800 mt-0.5">
                    নতুন পেমেন্ট সেশন তৈরি করা বর্তমানে বন্ধ আছে। পুনরায় চালু করতে প্ল্যান নবায়ন করুন অথবা সাপোর্টের সাথে যোগাযোগ করুন।
                  </div>
                </div>
              </div>
              {planEvaluation.code !== 'suspended' && (
                <button
                  type="button"
                  onClick={() => selectTab('account')}
                  className="px-3.5 py-2 rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 shrink-0"
                >
                  নবায়ন করুন
                </button>
              )}
            </div>
          )}

          {/* New Device / Browser Login In-App Notification */}
          {newDeviceLoginAlert && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-[#0F172A] text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldAlert className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span>
                  নতুন ডিভাইস বা ব্রাউজার থেকে আপনার অ্যাকাউন্টে লগইন হয়েছে। বিস্তারিত জানতে{' '}
                  <button
                    type="button"
                    onClick={() => selectTab('account')}
                    className="underline font-bold text-[#0F766E]"
                  >
                    অ্যাকাউন্ট নিরাপত্তা
                  </button>{' '}
                  দেখুন।
                </span>
              </div>
              <button
                type="button"
                onClick={dismissNewDeviceLoginAlert}
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#0F766E] hover:bg-teal-100 shrink-0"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Device Rejected Alert Banner */}
          {deviceRejectedAlerts.length > 0 && activeTab !== 'device' && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  একটি অঅনুমোদিত বা বাতিল ফোন থেকে SMS পাঠানোর চেষ্টা প্রত্যাখ্যাত হয়েছে (
                  {deviceRejectedAlerts.length.toLocaleString('bn-BD')}টি সতর্কতা)।
                </span>
              </div>
              <button
                type="button"
                onClick={() => selectTab('device')}
                className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-semibold hover:bg-rose-800"
              >
                ফোন সংযোগ দেখুন
              </button>
            </div>
          )}

          {!storesLoaded && activeTab !== 'overview' && activeTab !== 'account' && activeTab !== 'changelog' ? (
            <div className="space-y-4" data-testid="merchant-section-loading">
              <div className="h-8 w-44 rounded-xl bg-slate-200/80 animate-pulse" />
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                <div className="h-5 w-48 rounded bg-slate-200/80 animate-pulse" />
                <div className="h-12 w-full rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-12 w-full rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-12 w-full rounded-xl bg-slate-100 animate-pulse" />
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  onNavigate={(t) => {
                    if (t === 'download_app') {
                      onNavigateDownload();
                      return;
                    }
                    selectTab(t);
                  }}
                  onStartTestVerification={() => {
                    setAutoOpenTestModal(true);
                    selectTab('sessions');
                  }}
                />
              )}
              {activeTab === 'sessions' && (
                <SessionsView
                  autoOpenTestModal={autoOpenTestModal}
                  onConsumedAutoOpen={() => setAutoOpenTestModal(false)}
                />
              )}
              {activeTab === 'unmatched_sms' && <UnmatchedSmsView />}
              {activeTab === 'sms' && <TransactionsView />}
              {activeTab === 'payment_page' && (
                <PaymentPageSettingsView onOpenStoreSettings={() => selectTab('store_settings')} />
              )}
              {activeTab === 'store_settings' && <StoreSettingsView />}
              {activeTab === 'my_stores' && (
                <MyStoresView
                  onOpenStoreSettings={(storeId) => {
                    setActiveTab('store_settings');
                    setSelectedStoreId(storeId, {
                      section: 'store_settings',
                      settingsTab: null,
                    });
                  }}
                />
              )}
              {activeTab === 'device' && <DeviceConnectionView />}
              {activeTab === 'api_docs' && (
                <ApiDocsView onOpenStoreSettings={() => selectTab('store_settings')} />
              )}
              {activeTab === 'changelog' && <ChangelogView />}
              {activeTab === 'account' && (
                <AccountView
                  onOpenPlanComparison={() => setShowInAppPlans(true)}
                  onSignedOut={onSignOut}
                />
              )}
            </>
          )}
        </div>
      </main>

      {/* Fixed Mobile Bottom Navigation + আরও Sheet (< lg) */}
      <MobileBottomNav
        portal="merchant"
        model={mobileNavModel}
        activeTab={activeTab}
        onSelectTab={selectTab}
        moreOpen={moreSheetOpen}
        onMoreOpenChange={setMoreSheetOpen}
        sheetTitle="আরও মেনু"
        sheetHeaderContent={
          <div className="px-3 py-2.5 rounded-xl bg-[#F6F8F7] border border-slate-200 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[#64748B] truncate">{user?.email}</span>
            {planEvaluation && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 border ${
                  inGrace
                    ? 'bg-amber-50 text-[#B45309] border-amber-200'
                    : planEvaluation.isActive
                      ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                      : 'bg-rose-50 text-[#E11D48] border-rose-200'
                }`}
              >
                {getMerchantPlanBadgeLabel(planEvaluation)}
              </span>
            )}
          </div>
        }
        sheetFooterContent={
          <button
            type="button"
            data-testid="merchant-portal-mobile-signout-btn"
            onClick={() => {
              setMoreSheetOpen(false);
              onSignOut();
            }}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            সাইন আউট
          </button>
        }
      />

      {renderSupportWidget?.(activeSectionLabel)}
    </div>
  );
};
