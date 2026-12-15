import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  Receipt,
  Save,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  computeLast7DaysPaid,
  formatBanglaDateTime,
  formatBdt,
  formatIsoDateBn,
} from '../lib/money';
import { computeTodayStoreStats, evaluateAccountPlan } from '../lib/platformLogic';
import { getPermittedAdminSections } from '../lib/staffRoles';
import {
  isDashboardAreaPermitted,
  readAdminAreaFromSearch,
  resolveDefaultAdminTab,
  type AdminTab,
} from '../lib/adminDashboard';
import {
  formatEffectiveLimitLineBn,
  formatLimitBn,
  normalizeLimitOverride,
  parseStoredOverrideToDraft,
  resolveEffectiveAccountPlan,
  resolveOverrideDraftToStored,
  type LimitOverrideDraft,
  type LimitOverrideMode,
} from '../lib/planEngine';
import { isPlatformOwnedStore } from '../lib/storeMappers';
import {
  MAX_CLAIM_WAIT_SECONDS,
  MIN_CLAIM_WAIT_SECONDS,
  normalizeClaimWaitSeconds,
  toBanglaDigits,
  validateClaimWaitSecondsInput,
} from '../lib/checkoutFlow';
import {
  getStoreLifecycleStatus,
  resolveAdminStoreRowControl,
  type AdminStoreStatusFilter,
} from '../lib/storeSuspension';
import type {
  MerchantSupportNoteDoc,
  PayAccountDoc,
  PayStoreDoc,
  PlanStatus,
  StaffActionKey,
  StaffAreaKey,
} from '../types/payment';
import { SuperAdminPlansTab } from './SuperAdminPlansTab';
import { SuperAdminChangelogTab } from './SuperAdminChangelogTab';
import { SuperAdminLandingTab } from './SuperAdminLandingTab';
import { SuperAdminChatWidgetCard } from './SuperAdminChatWidgetCard';
import { SuperAdminAppUpdatesTab } from './SuperAdminAppUpdatesTab';
import { SuperAdminPlatformStoreTab } from './SuperAdminPlatformStoreTab';
import { SuperAdminStaffTab } from './SuperAdminStaffTab';
import { PlatformStoreActivitySection } from './PlatformStoreActivitySection';
import { resolveLatestSignInMs } from '../lib/merchantTruth';
import { auditStoreOwnership } from '../lib/storeOwnershipAudit';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import { BanglaDateInput } from './BanglaDateInput';
import { StoreStatusPill } from './WalletBadge';
import { UserSessionsSecurityCard } from './UserSessionsSecurityCard';
import { SuperAdminDashboardTab } from './SuperAdminDashboardTab';

export type { AdminTab };
export { resolveDefaultAdminTab };

export function readInitialUrlArea(): AdminTab | null {
  if (typeof window === 'undefined') return null;
  return readAdminAreaFromSearch(window.location.search);
}

export interface AdminNavItemMeta {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const ADMIN_TAB_ICONS: Record<AdminTab, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  summary: Activity,
  accounts: Users,
  plans: Layers,
  platform_store: Building2,
  payments: Receipt,
  staff: UserCog,
  landing: Megaphone,
  chat_widget: MessageSquare,
  notifications: Bell,
  stores: Store,
  app_updates: Smartphone,
  changelog: Sparkles,
  merchant_notes: MessageSquarePlus,
};

export function isAdminTabPermitted(
  t: AdminTab,
  isSuperAdmin: boolean,
  canAdmin: (area: StaffAreaKey, action: StaffActionKey) => boolean
): boolean {
  return isDashboardAreaPermitted(t, isSuperAdmin, canAdmin);
}

export function buildAdminNavItems(params: {
  isSuperAdmin: boolean;
  canAdmin: (area: StaffAreaKey, action: StaffActionKey) => boolean;
  counts: {
    accounts: number;
    plans: number;
    platformSessions: number;
    appReleases: number;
    merchantNotes: number;
    staffMembers: number;
    unreadNotifications: number;
    stores: number;
    changelog: number;
  };
}): AdminNavItemMeta[] {
  const { isSuperAdmin, canAdmin, counts } = params;
  const badgeMap: Partial<Record<AdminTab, number>> = {
    accounts: counts.accounts,
    plans: counts.plans,
    platform_store: counts.platformSessions,
    payments: counts.platformSessions,
    app_updates: counts.appReleases,
    merchant_notes: counts.merchantNotes,
    staff: counts.staffMembers,
    notifications: counts.unreadNotifications,
    stores: counts.stores,
    changelog: counts.changelog,
  };
  const items: AdminNavItemMeta[] = [];
  if (isSuperAdmin || canAdmin('reports', 'view')) {
    items.push({
      id: 'dashboard',
      label: 'ড্যাশবোর্ড',
      icon: ADMIN_TAB_ICONS.dashboard,
    });
  }
  for (const sec of getPermittedAdminSections(isSuperAdmin, canAdmin)) {
    items.push({
      id: sec.tabId,
      label: sec.labelBn,
      icon: ADMIN_TAB_ICONS[sec.tabId],
      badge: badgeMap[sec.tabId],
    });
    if (sec.tabId === 'landing') {
      items.push({
        id: 'chat_widget',
        label: 'চ্যাট উইজেট',
        icon: ADMIN_TAB_ICONS.chat_widget,
      });
    }
  }
  return items;
}

interface SuperAdminViewProps {
  initialArea?: AdminTab | null;
  deepLinkNonce?: number;
  embeddedInAdminShell?: boolean;
  activeTabOverride?: AdminTab | null;
  onSelectAdminTab?: (nextTab: AdminTab) => void;
  onSignedOut?: () => void;
}

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  initialArea = null,
  deepLinkNonce = 0,
  embeddedInAdminShell = false,
  activeTabOverride = null,
  onSelectAdminTab,
  onSignedOut,
}) => {
  const {
    account,
    currentStaff,
    isAdminPortalUser,
    mustChangeStaffPassword,
    canAdmin,
    staffRoles,
    staffMembers,
    merchantSupportNotes,
    platformConfig,
    plans,
    changelog,
    appReleases,
    allAccounts,
    allStores,
    platformStoreSessions,
    allDevices,
    activityLog,
    adminNotifications,
    unreadAdminNotificationsCount,
    markAdminNotificationRead,
    markAllAdminNotificationsRead,
    dismissAdminNotification,
    authMetadata,
    loginHistory,
    userSessions,
    currentBrowserSessionId,
    newDeviceLoginAlert,
    dismissNewDeviceLoginAlert,
    revokeUserSession,
    revokeOtherUserSessions,
    signOutAllSessions,
    signOutUser,
    completeStaffFirstLoginPasswordChange,
    adminSaveWorkerBaseUrl,
    adminSavePlatformSettings,
    adminUpdateAccount,
    adminDeleteMerchantAccount,
    adminSetStoreSuspended,
    adminRepairStoreOwnership,
    saveMerchantSupportNote,
    deleteMerchantSupportNote,
    logAdminReportExport,
  } = usePayVerify();

  const adminLatestSignInMs = useMemo(
    () => resolveLatestSignInMs(loginHistory, authMetadata.lastSignInTime),
    [loginHistory, authMetadata.lastSignInTime]
  );

  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  // Determine which tabs this actor (Super Admin or Staff Member) is permitted to view
  const isTabPermitted = useMemo(() => {
    return (t: AdminTab): boolean => isAdminTabPermitted(t, isSuperAdmin, canAdmin);
  }, [isSuperAdmin, canAdmin]);

  const nowMs = Date.now();

  const visibleTabs = useMemo(
    () =>
      buildAdminNavItems({
        isSuperAdmin,
        canAdmin,
        counts: {
          accounts: allAccounts.length,
          plans: plans.length,
          platformSessions: platformStoreSessions.length,
          appReleases: appReleases.length,
          merchantNotes: merchantSupportNotes.length,
          staffMembers: staffMembers.length,
          unreadNotifications: unreadAdminNotificationsCount,
          stores: allStores.length,
          changelog: changelog.length,
        },
      }),
    [
      isSuperAdmin,
      canAdmin,
      allAccounts.length,
      plans.length,
      platformStoreSessions.length,
      appReleases.length,
      merchantSupportNotes.length,
      staffMembers.length,
      unreadAdminNotificationsCount,
      allStores.length,
      changelog.length,
    ]
  );

  const [tab, setTab] = useState<AdminTab>(() => {
    const candidate = activeTabOverride ?? initialArea ?? readInitialUrlArea();
    return resolveDefaultAdminTab(candidate, isSuperAdmin);
  });

  // Sync tab when driven by standalone AdminPortalShell sidebar
  useEffect(() => {
    if (activeTabOverride && activeTabOverride !== tab) {
      setTab(activeTabOverride);
    }
  }, [activeTabOverride, tab]);

  // Sync deep-links from parent
  useEffect(() => {
    if (!initialArea) return;
    setTab(initialArea);
  }, [initialArea, deepLinkNonce]);

  // Auto-select first permitted tab if no URL ?area= was explicitly requested and current tab is forbidden
  useEffect(() => {
    const fromUrl = readInitialUrlArea();
    if (
      !fromUrl &&
      !initialArea &&
      !activeTabOverride &&
      !isTabPermitted(tab) &&
      visibleTabs.length > 0
    ) {
      setTab(visibleTabs[0].id);
    }
  }, [isTabPermitted, tab, visibleTabs, initialArea, activeTabOverride]);

  const selectAdminTab = (nextTab: AdminTab) => {
    setTab(nextTab);
    onSelectAdminTab?.(nextTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('area', nextTab);
      url.searchParams.delete('connector');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  const [highlightedAccountId, setHighlightedAccountId] = useState<string | null>(null);

  // Forced First-Login Password Change State (Part D.4)
  const [firstLoginCurrentPass, setFirstLoginCurrentPass] = useState('');
  const [firstLoginNewPass, setFirstLoginNewPass] = useState('');
  const [firstLoginConfirmPass, setFirstLoginConfirmPass] = useState('');
  const [firstLoginBusy, setFirstLoginBusy] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState<string | null>(null);

  // Platform Worker URL editor (Super Admin ONLY — Hard Rule)
  const [workerUrl, setWorkerUrl] = useState(platformConfig.workerBaseUrl);
  const [workerSaving, setWorkerSaving] = useState(false);
  const [workerNotice, setWorkerNotice] = useState<string | null>(null);

  // TrxID Claim Wait Seconds setting (Super Admin ONLY — locked saved view with edit button)
  const savedClaimWaitSeconds = normalizeClaimWaitSeconds(platformConfig.claimWaitSeconds);
  const [claimWaitEditing, setClaimWaitEditing] = useState(false);
  const [claimWaitDraft, setClaimWaitDraft] = useState<string>(String(savedClaimWaitSeconds));
  const [claimWaitSaving, setClaimWaitSaving] = useState(false);
  const [claimWaitError, setClaimWaitError] = useState<string | null>(null);
  const [claimWaitNotice, setClaimWaitNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!claimWaitEditing) {
      setClaimWaitDraft(String(savedClaimWaitSeconds));
    }
  }, [savedClaimWaitSeconds, claimWaitEditing]);

  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalSuccess, setGlobalSuccess] = useState<string | null>(null);

  // Activity Log Filters (Part H: Super Admin can filter by staff member and by role)
  const [activityStaffFilter, setActivityStaffFilter] = useState<string>('all');
  const [activityRoleFilter, setActivityRoleFilter] = useState<string>('all');

  // Account action modal (locked-first summary + explicit edit mode + 3-mode overrides)
  const [editAccountTarget, setEditAccountTarget] = useState<PayAccountDoc | null>(null);
  const [accountModalEditMode, setAccountModalEditMode] = useState(false);
  const [editPlanStatus, setEditPlanStatus] = useState<PlanStatus>('active');
  const [editPlanId, setEditPlanId] = useState<string>('');
  const [editPaidUntil, setEditPaidUntil] = useState('');
  const [editStoreOverrideDraft, setEditStoreOverrideDraft] = useState<LimitOverrideDraft>({
    mode: 'default',
    customValue: '',
  });
  const [editDailyCapOverrideDraft, setEditDailyCapOverrideDraft] = useState<LimitOverrideDraft>({
    mode: 'default',
    customValue: '',
  });
  const [editAccountNote, setEditAccountNote] = useState('');
  const [accountModalError, setAccountModalError] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  // Delete merchant modal
  const [deleteMerchantTarget, setDeleteMerchantTarget] = useState<PayAccountDoc | null>(null);
  const [deleteMerchantNote, setDeleteMerchantNote] = useState('');
  const [deleteMerchantBusy, setDeleteMerchantBusy] = useState(false);

  // Prompt 65: All Stores status filter, fixed three-dot menu, and suspend confirmation
  const [storeStatusFilter, setStoreStatusFilter] = useState<AdminStoreStatusFilter>('all');
  const [openStoreMenu, setOpenStoreMenu] = useState<{
    store: PayStoreDoc;
    actionType: 'suspend' | 'unsuspend';
    actionLabelBn: string;
    top: number;
    right: number;
  } | null>(null);
  const [suspendStoreTarget, setSuspendStoreTarget] = useState<PayStoreDoc | null>(null);
  const [storeBusyId, setStoreBusyId] = useState<string | null>(null);
  const [repairOwnerSelections, setRepairOwnerSelections] = useState<Record<string, string>>({});
  const [repairingStoreId, setRepairingStoreId] = useState<string | null>(null);
  const [repairingAllStores, setRepairingAllStores] = useState(false);

  const ownershipAudit = useMemo(
    () => auditStoreOwnership(allStores, allAccounts),
    [allStores, allAccounts]
  );

  useEffect(() => {
    if (!openStoreMenu) return;
    const closeMenu = () => setOpenStoreMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenStoreMenu(null);
    };
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openStoreMenu]);

  // Merchant Support Notes state (Part C.6)
  const [noteMerchantFilter, setNoteMerchantFilter] = useState<string>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteAccountId, setNoteAccountId] = useState<string>('');
  const [noteContent, setNoteContent] = useState<string>('');
  const [noteSaving, setNoteSaving] = useState(false);

  const platformToday = useMemo(() => {
    const start = new Date(nowMs);
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    const endMs = startMs + 24 * 60 * 60 * 1000;
    const stats = computeTodayStoreStats(platformStoreSessions, nowMs);
    const newAccountsToday = allAccounts.filter(
      (a) => a.createdAtMs >= startMs && a.createdAtMs < endMs
    ).length;
    return {
      ...stats,
      newAccountsToday,
    };
  }, [platformStoreSessions, allAccounts, nowMs]);

  const platform7Days = useMemo(
    () => computeLast7DaysPaid(platformStoreSessions, nowMs),
    [platformStoreSessions, nowMs]
  );

  const maxDailyPaisa = useMemo(
    () => platform7Days.reduce((m, b) => (b.totalPaisa > m ? b.totalPaisa : m), 0),
    [platform7Days]
  );

  const total7DayPaisa = useMemo(
    () => platform7Days.reduce((s, b) => s + b.totalPaisa, 0),
    [platform7Days]
  );

  const accountById = useMemo(() => {
    const map = new Map<string, PayAccountDoc>();
    for (const a of allAccounts) map.set(a.id, a);
    return map;
  }, [allAccounts]);

  const storeById = useMemo(() => {
    const map = new Map<string, PayStoreDoc>();
    for (const s of allStores) map.set(s.id, s);
    return map;
  }, [allStores]);

  const filteredActivityLog = useMemo(() => {
    return activityLog.filter((entry) => {
      if (activityStaffFilter !== 'all' && entry.actorAccountId !== activityStaffFilter) {
        return false;
      }
      if (activityRoleFilter !== 'all') {
        if (
          entry.actorRoleId !== activityRoleFilter &&
          entry.actorRoleName !== activityRoleFilter
        ) {
          return false;
        }
      }
      return true;
    });
  }, [activityLog, activityStaffFilter, activityRoleFilter]);

  const filteredMerchantNotes = useMemo(() => {
    if (noteMerchantFilter === 'all') return merchantSupportNotes;
    return merchantSupportNotes.filter((n) => n.merchantAccountId === noteMerchantFilter);
  }, [merchantSupportNotes, noteMerchantFilter]);

  if (!isAdminPortalUser) {
    return null;
  }

  // ─── PART D.4: FORCED FIRST-LOGIN PASSWORD CHANGE FOR STAFF ───
  if (mustChangeStaffPassword) {
    const handleFirstLoginSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFirstLoginError(null);
      if (firstLoginNewPass.trim().length < 6) {
        setFirstLoginError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        return;
      }
      if (firstLoginNewPass !== firstLoginConfirmPass) {
        setFirstLoginError('নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মেলেনি।');
        return;
      }
      setFirstLoginBusy(true);
      try {
        await completeStaffFirstLoginPasswordChange(firstLoginNewPass, firstLoginCurrentPass);
      } catch (err) {
        setFirstLoginError(
          err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন ব্যর্থ হয়েছে।'
        );
      } finally {
        setFirstLoginBusy(false);
      }
    };

    return (
      <div
        className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5 my-8"
        data-testid="staff-forced-password-change-card"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">নতুন পাসওয়ার্ড সেট করুন</h1>
            <p className="text-xs text-slate-500">
              প্রথমবার লগইনের পর নিরাপত্তার জন্য আপনার নিজস্ব পাসওয়ার্ড সেট করা বাধ্যতামূলক।
            </p>
          </div>
        </div>

        {firstLoginError && (
          <div className="flex items-center gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{firstLoginError}</span>
          </div>
        )}

        <form onSubmit={handleFirstLoginSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              বর্তমান (অস্থায়ী) পাসওয়ার্ড
            </label>
            <input
              type="password"
              required
              data-testid="first-login-current-password"
              value={firstLoginCurrentPass}
              onChange={(e) => setFirstLoginCurrentPass(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)
            </label>
            <input
              type="password"
              required
              minLength={6}
              data-testid="first-login-new-password"
              value={firstLoginNewPass}
              onChange={(e) => setFirstLoginNewPass(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              নতুন পাসওয়ার্ড নিশ্চিত করুন
            </label>
            <input
              type="password"
              required
              minLength={6}
              data-testid="first-login-confirm-password"
              value={firstLoginConfirmPass}
              onChange={(e) => setFirstLoginConfirmPass(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => void signOutUser().finally(() => onSignedOut?.())}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              লগআউট
            </button>
            <button
              type="submit"
              data-testid="first-login-submit-btn"
              disabled={firstLoginBusy}
              className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
            >
              {firstLoginBusy ? 'সংরক্ষণ হচ্ছে...' : 'পাসওয়ার্ড সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const openAccountModal = (acc: PayAccountDoc) => {
    const eff = resolveEffectiveAccountPlan(acc, plans, platformConfig, nowMs);
    setEditAccountTarget(acc);
    setAccountModalEditMode(false);
    setEditPlanStatus(acc.planStatus);
    setEditPlanId(acc.planId || eff.plan.id);
    setEditPaidUntil(
      acc.paidUntilMs ? new Date(acc.paidUntilMs).toISOString().slice(0, 10) : ''
    );
    setEditStoreOverrideDraft(parseStoredOverrideToDraft(acc.storeLimitOverride));
    setEditDailyCapOverrideDraft(parseStoredOverrideToDraft(acc.dailySessionCapOverride));
    setEditAccountNote('');
    setAccountModalError(null);
    setGlobalError(null);
  };

  const handleSaveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    setWorkerNotice(null);
    setWorkerSaving(true);
    try {
      await adminSaveWorkerBaseUrl(workerUrl, 'প্ল্যাটফর্ম Worker Base URL আপডেট');
      setWorkerNotice('প্ল্যাটফর্ম Worker Base URL সংরক্ষিত হয়েছে।');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setWorkerSaving(false);
    }
  };

  const handleSaveClaimWait = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimWaitError(null);
    setClaimWaitNotice(null);
    const check = validateClaimWaitSecondsInput(claimWaitDraft);
    if (!check.valid) {
      setClaimWaitError(check.errorBn || 'সঠিক সংখ্যা লিখুন (১০–৩০০ সেকেন্ড)।');
      return;
    }
    setClaimWaitSaving(true);
    try {
      await adminSavePlatformSettings(
        { claimWaitSeconds: check.value },
        'TrxID যাচাই অপেক্ষার সময় আপডেট'
      );
      setClaimWaitDraft(String(check.value));
      setClaimWaitEditing(false);
      setClaimWaitNotice('TrxID যাচাই অপেক্ষার সময় সংরক্ষিত হয়েছে।');
    } catch (err) {
      setClaimWaitError(err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setClaimWaitSaving(false);
    }
  };

  const handleExportReportsCsv = async () => {
    setGlobalError(null);
    setGlobalSuccess(null);
    try {
      const headers = ['তারিখ', 'মোট পরিশোধিত (টাকা)'];
      const rows = platform7Days.map((b) => [
        b.dateKey,
        (b.totalPaisa / 100).toFixed(2),
      ]);
      const csvContent =
        '\uFEFF' +
        [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payverify-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      await logAdminReportExport('৭ দিনের প্ল্যাটফর্ম পেমেন্ট রিপোর্ট সিএসভি এক্সপোর্ট');
      setGlobalSuccess('রিপোর্ট সিএসভি এক্সপোর্ট সম্পন্ন হয়েছে।');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'এক্সপোর্ট ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAccountTarget) return;
    setGlobalError(null);
    setAccountModalError(null);

    const storeRes = resolveOverrideDraftToStored(
      editStoreOverrideDraft,
      'স্টোর সীমা ওভাররাইড'
    );
    if (!storeRes.ok) {
      setAccountModalError(storeRes.errorBn);
      return;
    }
    const capRes = resolveOverrideDraftToStored(
      editDailyCapOverrideDraft,
      'দৈনিক সেশন ওভাররাইড'
    );
    if (!capRes.ok) {
      setAccountModalError(capRes.errorBn);
      return;
    }

    setAccountBusy(true);
    try {
      const paidUntilMs = editPaidUntil
        ? new Date(`${editPaidUntil}T23:59:59`).getTime()
        : null;
      const chosenPlanName = plans.find((p) => p.id === editPlanId)?.name || editPlanId;
      const detail = `${editAccountTarget.email}: স্ট্যাটাস ${editAccountTarget.planStatus}→${editPlanStatus}, প্ল্যান ${chosenPlanName}`;
      await adminUpdateAccount(
        editAccountTarget.id,
        {
          planStatus: editPlanStatus,
          planId: editPlanId || null,
          paidUntilMs,
          storeLimitOverride: storeRes.value,
          dailySessionCapOverride: capRes.value,
        },
        detail,
        editAccountNote
      );
      setEditAccountTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'অ্যাকাউন্ট আপডেট ব্যর্থ হয়েছে।';
      setAccountModalError(msg);
      setGlobalError(msg);
    } finally {
      setAccountBusy(false);
    }
  };

  const handleConfirmDeleteMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteMerchantTarget) return;
    setGlobalError(null);
    setDeleteMerchantBusy(true);
    try {
      await adminDeleteMerchantAccount(deleteMerchantTarget.id, deleteMerchantNote);
      setDeleteMerchantTarget(null);
      setDeleteMerchantNote('');
      setGlobalSuccess('মার্চেন্ট অ্যাকাউন্ট মুছে ফেলা হয়েছে।');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'মার্চেন্ট মুছে ফেলা যায়নি।');
    } finally {
      setDeleteMerchantBusy(false);
    }
  };

  const handleConfirmSuspendStore = async () => {
    if (!suspendStoreTarget) return;
    setGlobalError(null);
    setStoreBusyId(suspendStoreTarget.id);
    try {
      await adminSetStoreSuspended(suspendStoreTarget.id, true);
      setGlobalSuccess(`"${suspendStoreTarget.name}" স্টোরটি স্থগিত করা হয়েছে।`);
      setSuspendStoreTarget(null);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessageBn(err, 'স্টোর স্থগিত করা যায়নি।'));
    } finally {
      setStoreBusyId(null);
    }
  };

  const handleUnsuspendStore = async (store: PayStoreDoc) => {
    setGlobalError(null);
    setStoreBusyId(store.id);
    try {
      await adminSetStoreSuspended(store.id, false);
      setGlobalSuccess(`"${store.name}" স্টোরের স্থগিতাদেশ তোলা হয়েছে।`);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessageBn(err, 'স্থগিতাদেশ তোলা যায়নি।'));
    } finally {
      setStoreBusyId(null);
    }
  };

  const handleRepairSingleStoreOwnership = async (storeId: string, targetAccountId: string) => {
    if (!targetAccountId) {
      setGlobalError('মেরামতের জন্য একটি লক্ষ্য মার্চেন্ট অ্যাকাউন্ট নির্বাচন করুন।');
      return;
    }
    setGlobalError(null);
    setGlobalSuccess(null);
    setRepairingStoreId(storeId);
    try {
      await adminRepairStoreOwnership(storeId, targetAccountId);
      setGlobalSuccess('স্টোরের মালিকানা তথ্য (accountId, ownerUid, ownerEmail) সফলভাবে ঠিক করা হয়েছে।');
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessageBn(err, 'স্টোরের মালিকানা ঠিক করা যায়নি।'));
    } finally {
      setRepairingStoreId(null);
    }
  };

  const handleRepairAllSuggestedStores = async () => {
    const repairable = ownershipAudit.items.filter((item) => {
      const chosen = repairOwnerSelections[item.store.id] || item.suggestedAccountId;
      return Boolean(chosen);
    });
    if (repairable.length === 0) return;

    setGlobalError(null);
    setGlobalSuccess(null);
    setRepairingAllStores(true);
    let fixedCount = 0;
    try {
      for (const item of repairable) {
        const chosen = repairOwnerSelections[item.store.id] || item.suggestedAccountId;
        if (!chosen) continue;
        await adminRepairStoreOwnership(item.store.id, chosen);
        fixedCount += 1;
      }
      setGlobalSuccess(`${fixedCount.toLocaleString('bn-BD')}টি স্টোরের মালিকানা তথ্য ব্যাকফিল ও ঠিক করা হয়েছে।`);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessageBn(err, 'কিছু স্টোরের মালিকানা ঠিক করা যায়নি।'));
    } finally {
      setRepairingAllStores(false);
    }
  };

  const handleSaveSupportNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    setNoteSaving(true);
    try {
      const targetAcc = accountById.get(noteAccountId);
      await saveMerchantSupportNote(
        {
          merchantAccountId: noteAccountId,
          merchantEmail: targetAcc?.email || noteAccountId,
          body: noteContent.trim(),
        },
        editingNoteId || undefined
      );
      setEditingNoteId(null);
      setNoteContent('');
      setGlobalSuccess(editingNoteId ? 'মার্চেন্ট নোট আপডেট হয়েছে।' : 'নতুন মার্চেন্ট নোট সংরক্ষিত হয়েছে।');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'নোট সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setNoteSaving(false);
    }
  };

  const startEditSupportNote = (n: MerchantSupportNoteDoc) => {
    setEditingNoteId(n.id);
    setNoteAccountId(n.merchantAccountId);
    setNoteContent(n.body);
  };

  const handleDeleteSupportNoteClick = async (noteId: string) => {
    setGlobalError(null);
    try {
      await deleteMerchantSupportNote(noteId);
      if (editingNoteId === noteId) {
        setEditingNoteId(null);
        setNoteContent('');
      }
      setGlobalSuccess('মার্চেন্ট নোট মুছে ফেলা হয়েছে।');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'নোট মুছে ফেলা যায়নি।');
    }
  };

  const jumpToAccount = (accountId: string) => {
    setHighlightedAccountId(accountId);
    selectAdminTab('accounts');
  };

  const currentTabPermitted = isTabPermitted(tab);
  const currentTabMeta = visibleTabs.find((t) => t.id === tab);

  return (
    <div className="space-y-6">
      {/* Top Admin Header & Sub-navigation — hidden when embedded inside standalone AdminPortalShell */}
      {!embeddedInAdminShell ? (
        <>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <PayVerifyBrandMark mode="icon" size="sm" />
              <div>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                  {isSuperAdmin ? 'সুপার অ্যাডমিন' : 'অ্যাডমিন প্যানেল'}
                </h1>
                {currentStaff && !isSuperAdmin && (
                  <div
                    className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 mt-0.5"
                    data-testid="staff-header-identity"
                  >
                    <span className="font-bold text-slate-900">{currentStaff.name}</span>
                    <span>·</span>
                    <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-bold">
                      {currentStaff.roleName}
                    </span>
                    {currentStaff.hasCustomOverride && (
                      <span className="px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-[#0F766E] font-semibold">
                        কাস্টম নিয়ম
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!isSuperAdmin && currentStaff && (
              <button
                type="button"
                onClick={() => void signOutUser().finally(() => onSignedOut?.())}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                লগআউট
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {visibleTabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`super-admin-tab-${t.id}`}
                  onClick={() => selectAdminTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                  {typeof t.badge === 'number' && t.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {t.badge.toLocaleString('bn-BD')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      ) : !(tab === 'dashboard' && currentTabPermitted) ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {currentTabMeta?.label || 'অ্যাডমিন পোর্টাল'}
            </h1>
            {currentStaff && !isSuperAdmin && (
              <div
                className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 mt-1"
                data-testid="staff-header-identity"
              >
                <span className="font-bold text-slate-900">{currentStaff.name}</span>
                <span>·</span>
                <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-bold">
                  {currentStaff.roleName}
                </span>
                {currentStaff.hasCustomOverride && (
                  <span className="px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-[#0F766E] font-semibold">
                    কাস্টম নিয়ম
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {globalError && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{globalError}</span>
        </div>
      )}

      {globalSuccess && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{globalSuccess}</span>
        </div>
      )}

      {/* ─── PART F.3: FORBIDDEN AREA PAGE ("অনুমতি নেই") WHEN ACCESSED BY DIRECT URL ─── */}
      {!currentTabPermitted && (
        <div
          className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4 shadow-xs"
          data-testid="staff-forbidden-area-view"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">অনুমতি নেই</h2>
            <p className="text-xs text-slate-600">
              আপনার রোলে এই সেকশনটি দেখার বা পরিচালনা করার অনুমতি দেওয়া হয়নি।
            </p>
          </div>
          {visibleTabs.length > 0 && (
            <button
              type="button"
              onClick={() => selectAdminTab(visibleTabs[0].id)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700"
            >
              অনুমোদিত সেকশনে ফিরুন ({visibleTabs[0].label})
            </button>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: ড্যাশবোর্ড (Super Admin & reports.view staff)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'dashboard' && (
        <SuperAdminDashboardTab onSelectTab={(nextTab) => selectAdminTab(nextTab)} />
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: রিপোর্ট ও সারসংক্ষেপ (reports)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'summary' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">রিপোর্ট ও সারসংক্ষেপ</h2>
            {canAdmin('reports', 'export') && (
              <button
                type="button"
                data-testid="admin-reports-export-btn"
                onClick={() => void handleExportReportsCsv()}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs sm:text-sm font-semibold hover:bg-[#115E59] transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" />
                সিএসভি এক্সপোর্ট
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500">আজকের মোট সেশন</div>
              <div className="mt-2 text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
                {platformToday.sessionsToday.toLocaleString('bn-BD')}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500">আজকের মোট পরিশোধিত</div>
              <div className="mt-2 text-xl sm:text-2xl font-bold text-[#059669] tabular-nums">
                {formatBdt(platformToday.paidTodayPaisa)}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500">আজ নতুন অ্যাকাউন্ট</div>
              <div className="mt-2 text-xl sm:text-2xl font-bold text-[#0F766E] tabular-nums">
                {platformToday.newAccountsToday.toLocaleString('bn-BD')}
              </div>
            </div>
          </div>

          {/* 7-Day Platform Bar Chart */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="text-base font-bold text-slate-900">প্ল্যাটফর্মের গত ৭ দিনের পেমেন্ট</h2>
              <span className="text-sm font-semibold text-teal-700 tabular-nums">
                মোট: {formatBdt(total7DayPaisa)}
              </span>
            </div>

            {total7DayPaisa === 0 ? (
              <div className="h-40 rounded-xl bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-sm text-slate-500">
                গত ৭ দিনে কোনো প্ল্যাটফর্ম পেমেন্ট রেকর্ড হয়নি
              </div>
            ) : (
              <div className="h-48 flex items-end justify-between gap-2 sm:gap-4 pt-6">
                {platform7Days.map((b) => {
                  const ratio = maxDailyPaisa > 0 ? b.totalPaisa / maxDailyPaisa : 0;
                  const hPct = b.totalPaisa > 0 ? Math.max(10, Math.round(ratio * 100)) : 3;
                  return (
                    <div
                      key={b.dateKey}
                      className="flex-1 flex flex-col items-center gap-2 min-w-0 h-full justify-end"
                    >
                      <div className="text-[11px] font-semibold text-slate-600 tabular-nums truncate max-w-full">
                        {b.totalPaisa > 0 ? formatBdt(b.totalPaisa) : '৳0'}
                      </div>
                      <div className="w-full max-w-[44px] h-28 bg-slate-100 rounded-lg flex items-end overflow-hidden">
                        <div
                          className={`w-full rounded-t-lg ${
                            b.totalPaisa > 0 ? 'bg-[#0F766E]' : 'bg-slate-200'
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-full">
                        {b.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Platform Worker Base URL Config — HARD RULE: SUPER ADMIN ONLY */}
          {isSuperAdmin && (
            <form
              onSubmit={handleSaveWorker}
              className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">প্ল্যাটফর্ম Worker Base URL</h2>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="url"
                  value={workerUrl}
                  onChange={(e) => setWorkerUrl(e.target.value)}
                  placeholder="https://payverify-worker.your-subdomain.workers.dev"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="submit"
                  disabled={workerSaving}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {workerSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
              {workerNotice && (
                <div className="flex items-center gap-2 text-xs text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  {workerNotice}
                </div>
              )}
            </form>
          )}

          {/* TrxID Claim Wait Seconds Config — HARD RULE: SUPER ADMIN ONLY, LOCKED SAVED VIEW */}
          {isSuperAdmin && (
            <div
              className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4"
              data-testid="admin-claim-wait-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-teal-700 shrink-0" />
                  <h2 className="text-base font-bold text-slate-900">
                    TrxID যাচাই অপেক্ষার সময় (সেকেন্ড)
                  </h2>
                </div>
                {!claimWaitEditing && (
                  <button
                    type="button"
                    data-testid="claim-wait-edit-btn"
                    onClick={() => {
                      setClaimWaitDraft(String(savedClaimWaitSeconds));
                      setClaimWaitError(null);
                      setClaimWaitNotice(null);
                      setClaimWaitEditing(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    সম্পাদনা করুন
                  </button>
                )}
              </div>

              {!claimWaitEditing ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span
                      className="text-xl font-bold text-slate-900 tabular-nums"
                      data-testid="claim-wait-saved-value"
                    >
                      {toBanglaDigits(savedClaimWaitSeconds)} সেকেন্ড
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      ({savedClaimWaitSeconds}s · সীমা {toBanglaDigits(MIN_CLAIM_WAIT_SECONDS)}–
                      {toBanglaDigits(MAX_CLAIM_WAIT_SECONDS)} সেকেন্ড)
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    ক্রেতা TrxID জমা দেওয়ার পর এই সময়ের মধ্যে SMS না মিললে পেমেন্ট পেজের স্পিনার থেমে যাবে এবং ব্যাকগ্রাউন্ডে প্রতি ১০ সেকেন্ডে যাচাই চলতে থাকবে।
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSaveClaimWait} noValidate className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-claim-wait-seconds"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      TrxID যাচাই অপেক্ষার সময় (সেকেন্ড)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="admin-claim-wait-seconds"
                        type="number"
                        inputMode="numeric"
                        min={MIN_CLAIM_WAIT_SECONDS}
                        max={MAX_CLAIM_WAIT_SECONDS}
                        step={1}
                        value={claimWaitDraft}
                        onChange={(e) => {
                          setClaimWaitDraft(e.target.value);
                          if (claimWaitError) setClaimWaitError(null);
                        }}
                        placeholder="30"
                        data-testid="claim-wait-input"
                        className={`flex-1 max-w-[220px] px-3.5 py-2.5 rounded-xl border text-sm font-mono font-semibold focus:outline-none focus:ring-2 ${
                          claimWaitError
                            ? 'border-rose-300 bg-rose-50/40 focus:ring-rose-500'
                            : 'border-slate-200 bg-white text-slate-900 focus:ring-teal-500'
                        }`}
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={claimWaitSaving}
                          data-testid="claim-wait-save-btn"
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
                        >
                          <Save className="w-4 h-4" />
                          {claimWaitSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                        </button>
                        <button
                          type="button"
                          disabled={claimWaitSaving}
                          data-testid="claim-wait-cancel-btn"
                          onClick={() => {
                            setClaimWaitDraft(String(savedClaimWaitSeconds));
                            setClaimWaitError(null);
                            setClaimWaitEditing(false);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
                        >
                          <X className="w-4 h-4" />
                          বাতিল
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500">
                      ন্যূনতম ১০ সেকেন্ড, সর্বোচ্চ ৩০০ সেকেন্ড (ডিফল্ট ৩০ সেকেন্ড)।
                    </p>
                  </div>

                  {claimWaitError && (
                    <div className="flex items-center gap-2 text-xs font-semibold text-rose-600">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{claimWaitError}</span>
                    </div>
                  )}
                </form>
              )}

              {claimWaitNotice && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{claimWaitNotice}</span>
                </div>
              )}
            </div>
          )}

          {/* PART H — Activity Log with Staff Member & Role Filtering */}
          <div
            className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
            data-testid="admin-activity-log-card"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">অ্যাক্টিভিটি লগ</h2>

              {isSuperAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Filter className="w-3.5 h-3.5" />
                    <span>ফিল্টার:</span>
                  </div>
                  <select
                    aria-label="স্টাফ অনুযায়ী ফিল্টার"
                    data-testid="activity-filter-staff"
                    value={activityStaffFilter}
                    onChange={(e) => setActivityStaffFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-700"
                  >
                    <option value="all">সব স্টাফ / অ্যাডমিন</option>
                    {staffMembers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.email})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="রোল অনুযায়ী ফিল্টার"
                    data-testid="activity-filter-role"
                    value={activityRoleFilter}
                    onChange={(e) => setActivityRoleFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-700"
                  >
                    <option value="all">সব রোল</option>
                    <option value="super_admin">সুপার অ্যাডমিন</option>
                    {staffRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {filteredActivityLog.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredActivityLog.slice(0, 40).map((entry) => (
                  <div
                    key={entry.id}
                    className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900">{entry.detail}</div>
                      <div className="text-slate-600">নোট: {entry.note}</div>
                    </div>
                    <div className="text-slate-500 whitespace-nowrap sm:text-right space-y-0.5">
                      <div className="flex items-center sm:justify-end gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-800">
                          {entry.actorName || entry.actorEmail || entry.actorAccountId}
                        </span>
                        {entry.actorRoleName && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                            {entry.actorRoleName}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatBanglaDateTime(entry.createdAtMs)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <UserSessionsSecurityCard
            testId="admin-login-security-section"
            userSessions={userSessions}
            currentBrowserSessionId={currentBrowserSessionId}
            loginHistory={loginHistory}
            latestSignInMs={adminLatestSignInMs}
            tokensRevokedAtMs={account?.tokensRevokedAtMs ?? null}
            newDeviceLoginAlert={newDeviceLoginAlert}
            onDismissNewDeviceLoginAlert={dismissNewDeviceLoginAlert}
            onRevokeSession={revokeUserSession}
            onRevokeOtherSessions={revokeOtherUserSessions}
            onSignOutAll={async () => {
              await signOutAllSessions();
            }}
            onSignedOut={onSignedOut}
          />
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: প্ল্যাটফর্ম স্টোর ও স্টাফ (Permission-gated)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'platform_store' && <SuperAdminPlatformStoreTab />}
      {currentTabPermitted && tab === 'staff' && <SuperAdminStaffTab />}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: বিজ্ঞপ্তি (Time + Unread/Read + Mark All Read + Dismiss)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'notifications' && (
        <div
          className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
          data-testid="super-admin-notifications-tab"
        >
          <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">প্ল্যাটফর্ম বিজ্ঞপ্তি</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                মোট {adminNotifications.length.toLocaleString('bn-BD')}টি বিজ্ঞপ্তি · অপঠিত{' '}
                <strong className="text-slate-800">
                  {unreadAdminNotificationsCount.toLocaleString('bn-BD')}টি
                </strong>
              </p>
            </div>
            {adminNotifications.length > 0 && unreadAdminNotificationsCount > 0 && (
              <button
                type="button"
                data-testid="mark-all-notifications-read-btn"
                onClick={markAllAdminNotificationsRead}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-bold text-teal-800 hover:bg-teal-100 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                সব পড়া হয়েছে করুন
              </button>
            )}
          </div>

          {adminNotifications.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">বর্তমানে কোনো নতুন বিজ্ঞপ্তি নেই</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {adminNotifications.map((n) => (
                <div
                  key={n.id}
                  data-testid={`admin-notification-row-${n.id}`}
                  className={`px-5 sm:px-6 py-4 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    n.isRead ? 'bg-white hover:bg-slate-50/70' : 'bg-sky-50/45 hover:bg-sky-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      markAdminNotificationRead(n.id);
                      jumpToAccount(n.accountId);
                    }}
                    className="flex-1 text-left flex items-start gap-3 min-w-0"
                  >
                    <span
                      className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${
                        n.isRead
                          ? 'bg-slate-300'
                          : n.severity === 'danger'
                            ? 'bg-rose-500'
                            : n.severity === 'warning'
                              ? 'bg-amber-500'
                              : 'bg-teal-600'
                      }`}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm ${
                            n.isRead ? 'font-medium text-slate-700' : 'font-bold text-slate-900'
                          }`}
                        >
                          {n.messageBn}
                        </span>
                        {!n.isRead && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                            নতুন
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        সময়: {formatBanglaDateTime(n.timestampMs)}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0">
                    <button
                      type="button"
                      onClick={() => {
                        markAdminNotificationRead(n.id);
                        jumpToAccount(n.accountId);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      অ্যাকাউন্ট দেখুন →
                    </button>
                    <button
                      type="button"
                      data-testid={`dismiss-notification-${n.id}`}
                      onClick={() => dismissAdminNotification(n.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      মুছে দিন
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: ল্যান্ডিং পেজ ও ব্র্যান্ড (Permission-gated) */}
      {currentTabPermitted && tab === 'landing' && (
        <SuperAdminLandingTab onNavigateTab={(nextTab) => selectAdminTab(nextTab)} />
      )}

      {/* TAB: চ্যাট উইজেট (Permission-gated — ল্যান্ডিং পেজ ও ব্র্যান্ড থেকে আলাদা) */}
      {currentTabPermitted && tab === 'chat_widget' && (
        <div className="space-y-6" data-testid="super-admin-chat-widget-tab">
          <SuperAdminChatWidgetCard />
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: লেনদেন ও SMS (single platform-store activity component — no duplicate table)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'payments' && (
        <div data-testid="super-admin-payments-tab">
          {isSuperAdmin ? (
            <SuperAdminPlatformStoreTab />
          ) : (
            <PlatformStoreActivitySection />
          )}
        </div>
      )}

      {/* TAB: প্ল্যান (plans) */}
      {currentTabPermitted && tab === 'plans' && <SuperAdminPlansTab />}

      {/* TAB: Android App আপডেট (app_updates) */}
      {currentTabPermitted && tab === 'app_updates' && <SuperAdminAppUpdatesTab />}

      {/* TAB: নতুন কি এসেছে (changelog — Permission-gated) */}
      {currentTabPermitted && tab === 'changelog' && <SuperAdminChangelogTab />}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: মার্চেন্ট নোট / সাপোর্ট মন্তব্য (merchant_notes — Part C.6)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'merchant_notes' && (
        <div className="space-y-5" data-testid="super-admin-merchant-notes-tab">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-700">
            এই নোটগুলো শুধুমাত্র অ্যাডমিন ও অনুমোদিত স্টাফরা দেখতে পান — মার্চেন্ট কখনোই দেখতে পান না।
          </div>

          {(editingNoteId
            ? canAdmin('merchant_notes', 'edit')
            : canAdmin('merchant_notes', 'create')) && (
            <form
              onSubmit={handleSaveSupportNoteSubmit}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {editingNoteId ? 'মার্চেন্ট নোট সম্পাদনা' : 'নতুন মার্চেন্ট নোট / সাপোর্ট মন্তব্য'}
                </h2>
                {editingNoteId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(null);
                      setNoteContent('');
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    বাতিল
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    মার্চেন্ট নির্বাচন করুন
                  </label>
                  <select
                    required
                    data-testid="merchant-note-account-select"
                    value={noteAccountId}
                    onChange={(e) => setNoteAccountId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {allAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.email} ({a.displayName || '—'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    সাপোর্ট মন্তব্য / নোট
                  </label>
                  <textarea
                    required
                    rows={2}
                    data-testid="merchant-note-content-input"
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="মার্চেন্টের সমস্যা, কল সারাংশ বা ফলো-আপ নোট লিখুন"
                    className="w-full p-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  data-testid="save-merchant-note-btn"
                  disabled={noteSaving}
                  className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
                >
                  {noteSaving
                    ? 'সংরক্ষণ হচ্ছে...'
                    : editingNoteId
                      ? 'নোট আপডেট করুন'
                      : 'নোট যোগ করুন'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">সব মার্চেন্ট নোট</h3>
              <select
                value={noteMerchantFilter}
                onChange={(e) => setNoteMerchantFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="all">সব মার্চেন্ট</option>
                {allAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.email}
                  </option>
                ))}
              </select>
            </div>

            {filteredMerchantNotes.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                এখনো কোনো মার্চেন্ট নোট বা সাপোর্ট মন্তব্য নেই
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredMerchantNotes.map((n) => (
                  <div
                    key={n.id}
                    className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-teal-800">
                          {n.merchantEmail || n.merchantAccountId}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-semibold text-slate-700">{n.authorName}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-bold text-slate-600">
                          {n.authorRoleName}
                        </span>
                        <span className="text-slate-400">
                          {formatBanglaDateTime(n.updatedAtMs)}
                        </span>
                      </div>
                      <p className="text-slate-800 whitespace-pre-wrap">{n.body}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canAdmin('merchant_notes', 'edit') && (
                        <button
                          type="button"
                          onClick={() => startEditSupportNote(n)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          সম্পাদনা
                        </button>
                      )}
                      {canAdmin('merchant_notes', 'delete') && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteSupportNoteClick(n.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB: মার্চেন্ট (accounts — Part C.1)
         ═══════════════════════════════════════════════════════════════════ */}
      {currentTabPermitted && tab === 'accounts' && (
        <div
          className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
          data-testid="super-admin-merchants-tab"
        >
          {allAccounts.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">কোনো অ্যাকাউন্ট নেই</div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">অ্যাকাউন্ট</th>
                      <th className="py-3 px-4">প্ল্যান ও অবস্থা</th>
                      <th className="py-3 px-4">ট্রায়াল / পেইড মেয়াদ</th>
                      <th className="py-3 px-4">স্টোর</th>
                      <th className="py-3 px-4">দৈনিক সেশন সীমা</th>
                      <th className="py-3 px-4">যোগদান</th>
                      <th className="py-3 px-4 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {allAccounts.map((acc) => {
                      const evalPlan = evaluateAccountPlan(acc, nowMs);
                      const effPlan = resolveEffectiveAccountPlan(acc, plans, platformConfig, nowMs);
                      const accStoresCount = allStores.filter(
                        (s) => s.accountId === acc.id && !isPlatformOwnedStore(s)
                      ).length;
                      const highlighted = highlightedAccountId === acc.id;
                      const canEditMerchant = canAdmin('merchants', 'edit');
                      const canDeleteMerchant = canAdmin('merchants', 'delete');

                      const chipClass =
                        evalPlan.badgeTone === 'emerald'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : evalPlan.badgeTone === 'teal'
                            ? 'bg-teal-50 text-teal-800 border-teal-200'
                            : evalPlan.badgeTone === 'amber'
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200';

                      return (
                        <tr
                          key={acc.id}
                          className={highlighted ? 'bg-teal-50/60' : 'hover:bg-slate-50/60'}
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">
                              {acc.displayName || '—'}
                            </div>
                            <div className="text-xs font-mono text-slate-500">{acc.email}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${chipClass}`}
                              >
                                {evalPlan.labelBn}
                              </span>
                              <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                {effPlan.plan.name}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">
                            <div>ট্রায়াল: {formatBanglaDateTime(acc.trialEndsAtMs)}</div>
                            <div>
                              পেইড:{' '}
                              {acc.paidUntilMs ? formatBanglaDateTime(acc.paidUntilMs) : 'সেট নেই'}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold text-slate-800 tabular-nums">
                            <div>
                              {accStoresCount.toLocaleString('bn-BD')} /{' '}
                              {formatLimitBn(effPlan.storeLimit)}
                            </div>
                            <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                              ডিভাইস: {formatLimitBn(effPlan.deviceLimit)}
                            </div>
                            {!acc.isSuperAdmin &&
                              (() => {
                                const storeOv = normalizeLimitOverride(acc.storeLimitOverride);
                                return storeOv !== null ? (
                                  <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-700">
                                    ওভাররাইড: {storeOv.toLocaleString('bn-BD')}
                                  </span>
                                ) : (
                                  <div className="text-[10px] font-normal text-slate-400 mt-0.5">
                                    প্ল্যান অনুযায়ী
                                  </div>
                                );
                              })()}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-mono text-slate-800 tabular-nums">
                            <div>{formatLimitBn(effPlan.dailySessionCap)}</div>
                            {!acc.isSuperAdmin &&
                              (() => {
                                const capOv = normalizeLimitOverride(acc.dailySessionCapOverride);
                                return capOv !== null ? (
                                  <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-sans text-[10px] font-medium text-slate-700">
                                    ওভাররাইড: {capOv.toLocaleString('bn-BD')}
                                  </span>
                                ) : (
                                  <div className="font-sans text-[10px] font-normal text-slate-400 mt-0.5">
                                    প্ল্যান অনুযায়ী
                                  </div>
                                );
                              })()}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                            {formatBanglaDateTime(acc.createdAtMs)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {!acc.isSuperAdmin ? (
                              <div className="inline-flex items-center gap-1.5">
                                {canEditMerchant && (
                                  <button
                                    type="button"
                                    onClick={() => openAccountModal(acc)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    পরিচালনা
                                  </button>
                                )}
                                {canDeleteMerchant && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteMerchantTarget(acc);
                                      setDeleteMerchantNote('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    মুছুন
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">সুপার অ্যাডমিন</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {allAccounts.map((acc) => {
                  const evalPlan = evaluateAccountPlan(acc, nowMs);
                  const effPlan = resolveEffectiveAccountPlan(acc, plans, platformConfig, nowMs);
                  const accStoresCount = allStores.filter(
                    (s) => s.accountId === acc.id && !isPlatformOwnedStore(s)
                  ).length;
                  const canEditMerchant = canAdmin('merchants', 'edit');
                  const canDeleteMerchant = canAdmin('merchants', 'delete');
                  const mobileStoreOv = normalizeLimitOverride(acc.storeLimitOverride);
                  const mobileCapOv = normalizeLimitOverride(acc.dailySessionCapOverride);
                  return (
                    <div key={acc.id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-sm truncate">
                            {acc.displayName || '—'}
                          </div>
                          <div className="font-mono text-slate-500 truncate">{acc.email}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-800 shrink-0">
                          {effPlan.plan.name} · {evalPlan.labelBn}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                        <div>
                          <div className="text-[10px] text-slate-500">স্টোর</div>
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {accStoresCount.toLocaleString('bn-BD')} /{' '}
                            {formatLimitBn(effPlan.storeLimit)}
                          </div>
                          {!acc.isSuperAdmin && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {mobileStoreOv !== null
                                ? `ওভাররাইড: ${mobileStoreOv.toLocaleString('bn-BD')}`
                                : 'প্ল্যান অনুযায়ী'}
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">দৈনিক সেশন</div>
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {formatLimitBn(effPlan.dailySessionCap)}
                          </div>
                          {!acc.isSuperAdmin && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {mobileCapOv !== null
                                ? `ওভাররাইড: ${mobileCapOv.toLocaleString('bn-BD')}`
                                : 'প্ল্যান অনুযায়ী'}
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">ডিভাইস</div>
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {formatLimitBn(effPlan.deviceLimit)}
                          </div>
                        </div>
                      </div>
                      {!acc.isSuperAdmin && (canEditMerchant || canDeleteMerchant) && (
                        <div className="flex items-center gap-2 pt-1">
                          {canEditMerchant && (
                            <button
                              type="button"
                              onClick={() => openAccountModal(acc)}
                              className="flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold"
                            >
                              পরিচালনা
                            </button>
                          )}
                          {canDeleteMerchant && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteMerchantTarget(acc);
                                setDeleteMerchantNote('');
                              }}
                              className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold"
                            >
                              মুছুন
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: সব স্টোর (Permission-gated — Prompt 65: Suspend / Un-suspend ONLY, no delete, platform omitted) */}
      {currentTabPermitted && tab === 'stores' && (() => {
        const statusCounts = {
          all: allStores.length,
          active: allStores.filter((s) => getStoreLifecycleStatus(s) === 'active').length,
          inactive: allStores.filter((s) => getStoreLifecycleStatus(s) === 'inactive').length,
          suspended: allStores.filter((s) => getStoreLifecycleStatus(s) === 'suspended').length,
        };
        const filteredStores =
          storeStatusFilter === 'all'
            ? allStores
            : allStores.filter((s) => getStoreLifecycleStatus(s) === storeStatusFilter);

        const filterOptions: Array<{ id: AdminStoreStatusFilter; label: string; count: number }> = [
          { id: 'all', label: 'সব', count: statusCounts.all },
          { id: 'active', label: 'সক্রিয়', count: statusCounts.active },
          { id: 'inactive', label: 'নিষ্ক্রিয়', count: statusCounts.inactive },
          { id: 'suspended', label: 'স্থগিত', count: statusCounts.suspended },
        ];

        return (
          <div className="space-y-4">
            {/* Super Admin Store Ownership Audit & Backfill Card */}
            {isSuperAdmin && (
              <div
                data-testid="admin-store-ownership-audit-card"
                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      {ownershipAudit.items.length === 0 ? (
                        <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4.5 h-4.5 text-amber-600 shrink-0" />
                      )}
                      <h3 className="text-sm font-bold text-slate-900">
                        স্টোর মালিকানা অডিট ও ব্যাকফিল
                      </h3>
                    </div>
                    <p className="text-xs text-slate-600">
                      মোট {ownershipAudit.totalMerchantStores.toLocaleString('bn-BD')}টি মার্চেন্ট স্টোরের মধ্যে{' '}
                      {ownershipAudit.healthyCount.toLocaleString('bn-BD')}টি সঠিক
                      {ownershipAudit.criticalCount > 0
                        ? ` · ${ownershipAudit.criticalCount.toLocaleString('bn-BD')}টিতে মালিকানা অমিল`
                        : ''}
                      {ownershipAudit.backfillCount > 0
                        ? ` · ${ownershipAudit.backfillCount.toLocaleString('bn-BD')}টিতে ব্যাকফিল বাকি`
                        : ''}
                    </p>
                  </div>

                  {ownershipAudit.items.some(
                    (i) => Boolean(repairOwnerSelections[i.store.id] || i.suggestedAccountId)
                  ) && (
                    <button
                      type="button"
                      disabled={repairingAllStores || Boolean(repairingStoreId)}
                      onClick={() => void handleRepairAllSuggestedStores()}
                      data-testid="admin-repair-all-stores-btn"
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {repairingAllStores ? 'মেরামত হচ্ছে...' : 'সব ঠিক ও ব্যাকফিল করুন'}
                    </button>
                  )}
                </div>

                {ownershipAudit.items.length === 0 ? (
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                    সব স্টোরের accountId, ownerUid এবং ownerEmail সঠিকভাবে মিলে আছে।
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <th className="py-2.5 px-3">স্টোর</th>
                          <th className="py-2.5 px-3">শনাক্তকৃত সমস্যা</th>
                          <th className="py-2.5 px-3">লক্ষ্য মালিক (অ্যাকাউন্ট)</th>
                          <th className="py-2.5 px-3 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {ownershipAudit.items.map((item) => {
                          const selectedUid =
                            repairOwnerSelections[item.store.id] ?? item.suggestedAccountId ?? '';
                          const busy = repairingStoreId === item.store.id || repairingAllStores;
                          return (
                            <tr
                              key={item.store.id}
                              data-testid={`ownership-audit-row-${item.store.id}`}
                              className="hover:bg-slate-50/60"
                            >
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-900">{item.store.name}</div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {item.store.id}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap gap-1">
                                  {item.issueLabelsBn.map((lbl, idx) => (
                                    <span
                                      key={idx}
                                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                        item.severity === 'critical'
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                      }`}
                                    >
                                      {lbl}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 min-w-[200px]">
                                <select
                                  aria-label={`${item.store.name} মালিক নির্বাচন`}
                                  value={selectedUid}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setRepairOwnerSelections((prev) => ({
                                      ...prev,
                                      [item.store.id]: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                                >
                                  <option value="">অ্যাকাউন্ট নির্বাচন করুন</option>
                                  {allAccounts.map((acc) => (
                                    <option key={acc.id} value={acc.id}>
                                      {acc.email} ({acc.id.slice(0, 8)}…)
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  disabled={busy || !selectedUid}
                                  onClick={() =>
                                    void handleRepairSingleStoreOwnership(item.store.id, selectedUid)
                                  }
                                  data-testid={`repair-store-owner-btn-${item.store.id}`}
                                  className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0B3B36] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                                >
                                  {repairingStoreId === item.store.id ? 'ঠিক হচ্ছে...' : 'ঠিক করুন'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Status Filter Bar */}
            <div
              data-testid="admin-stores-status-filter"
              className="flex flex-wrap items-center gap-2"
            >
              {filterOptions.map((opt) => {
                const active = storeStatusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`admin-stores-filter-${opt.id}`}
                    onClick={() => {
                      setOpenStoreMenu(null);
                      setStoreStatusFilter(opt.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {opt.count.toLocaleString('bn-BD')}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              {filteredStores.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">কোনো স্টোর নেই</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                        <th className="py-3 px-4">স্টোরের নাম</th>
                        <th className="py-3 px-4">মালিক</th>
                        <th className="py-3 px-4">ধরন</th>
                        <th className="py-3 px-4">আজকের সেশন</th>
                        <th className="py-3 px-4">আজকের পেমেন্ট</th>
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredStores.map((st) => {
                        const isPlatformStore = isPlatformOwnedStore(st);
                        const canEditStores =
                          canAdmin('stores', 'edit') || canAdmin('merchants', 'edit');
                        const rowControl = resolveAdminStoreRowControl(st, canEditStores);
                        const owner = accountById.get(st.accountId);
                        const stStats = isPlatformStore
                          ? computeTodayStoreStats(platformStoreSessions, nowMs)
                          : null;
                        const typeBadgeClass = isPlatformStore
                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                          : st.type === 'own'
                            ? 'bg-slate-100 text-slate-800 border-slate-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200';
                        const typeLabelBn = isPlatformStore
                          ? 'প্ল্যাটফর্ম'
                          : st.type === 'own'
                            ? 'নিজের'
                            : 'কাস্টমার';

                        return (
                          <tr
                            key={st.id}
                            data-testid={`admin-store-row-${st.id}`}
                            className="hover:bg-slate-50/60"
                          >
                            <td className="py-3.5 px-4 font-semibold text-slate-900">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span>{st.name}</span>
                                <StoreStatusPill
                                  status={rowControl.status}
                                  testId={`admin-store-status-pill-${st.id}`}
                                />
                              </div>
                            </td>
                            <td
                              className="py-3.5 px-4 text-xs"
                              data-testid={`admin-store-owner-${st.id}`}
                            >
                              {isPlatformStore ? (
                                <span className="font-semibold text-[#0F766E]">প্ল্যাটফর্ম</span>
                              ) : (
                                <span className="font-mono text-slate-600">
                                  {owner?.email || st.accountId}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                data-testid={`admin-store-type-${st.id}`}
                                className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${typeBadgeClass}`}
                              >
                                {typeLabelBn}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 tabular-nums">
                              {stStats ? (
                                stStats.sessionsToday.toLocaleString('bn-BD')
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-[#0F766E] tabular-nums">
                              {stStats ? (
                                formatBdt(stStats.paidTodayPaisa)
                              ) : (
                                <span className="text-slate-400 font-normal">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {!rowControl.isPlatform &&
                              rowControl.hasLifecycleControls &&
                              rowControl.actionType &&
                              rowControl.actionLabelBn ? (
                                <button
                                  type="button"
                                  disabled={storeBusyId === st.id}
                                  aria-label="স্টোর অ্যাকশন"
                                  aria-haspopup="menu"
                                  aria-expanded={openStoreMenu?.store.id === st.id}
                                  data-testid={`admin-store-menu-btn-${st.id}`}
                                  onClick={(e) => {
                                    if (openStoreMenu?.store.id === st.id) {
                                      setOpenStoreMenu(null);
                                      return;
                                    }
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const menuHeight = 48;
                                    const top =
                                      rect.bottom + 6 + menuHeight > window.innerHeight
                                        ? Math.max(8, rect.top - menuHeight - 6)
                                        : rect.bottom + 6;
                                    const right = Math.max(8, window.innerWidth - rect.right);
                                    setOpenStoreMenu({
                                      store: st,
                                      actionType: rowControl.actionType!,
                                      actionLabelBn: rowControl.actionLabelBn!,
                                      top,
                                      right,
                                    });
                                  }}
                                  className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                              ) : (
                                <span
                                  data-testid={`admin-store-no-controls-${st.id}`}
                                  className="text-slate-300 text-xs"
                                >
                                  —
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Fixed-position three-dot popover so table overflow never clips it */}
            {openStoreMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setOpenStoreMenu(null)}
                />
                <div
                  role="menu"
                  data-testid={`admin-store-menu-${openStoreMenu.store.id}`}
                  style={{ top: openStoreMenu.top, right: openStoreMenu.right }}
                  className="fixed z-50 w-40 rounded-xl bg-white border border-slate-200 shadow-lg py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid={`admin-store-menu-action-${openStoreMenu.store.id}`}
                    onClick={() => {
                      const target = openStoreMenu.store;
                      const act = openStoreMenu.actionType;
                      setOpenStoreMenu(null);
                      if (act === 'suspend') {
                        setSuspendStoreTarget(target);
                      } else {
                        void handleUnsuspendStore(target);
                      }
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {openStoreMenu.actionLabelBn}
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* Modal: Delete Merchant Account */}
      {deleteMerchantTarget && (
        <div className="pv-modal-backdrop">
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">মার্চেন্ট অ্যাকাউন্ট মুছবেন?</h2>
              <button
                type="button"
                onClick={() => setDeleteMerchantTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              মার্চেন্ট: <strong className="font-mono">{deleteMerchantTarget.email}</strong>
            </div>
            <form onSubmit={handleConfirmDeleteMerchant} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  মোছার কারণ / নোট (বাধ্যতামূলক)
                </label>
                <textarea
                  required
                  rows={2}
                  value={deleteMerchantNote}
                  onChange={(e) => setDeleteMerchantNote(e.target.value)}
                  placeholder="কেন এই মার্চেন্ট মুছে ফেলা হচ্ছে তা লিখুন"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteMerchantTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={deleteMerchantBusy}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                >
                  {deleteMerchantBusy ? 'মুছে ফেলা হচ্ছে...' : 'মার্চেন্ট মুছুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Account Manage (Locked summary first → click সম্পাদনা to edit) */}
      {editAccountTarget && (() => {
        const selectedModalPlan = plans.find((p) => p.id === editPlanId) || plans[0];
        const targetEvalPlan = evaluateAccountPlan(editAccountTarget, nowMs);
        const targetEffPlan = resolveEffectiveAccountPlan(editAccountTarget, plans, platformConfig, nowMs);
        const canEditThisMerchant = canAdmin('merchants', 'edit');
        const effectiveStoreLimitLine = formatEffectiveLimitLineBn(
          'কার্যকর স্টোর সীমা',
          targetEffPlan.storeLimit,
          editAccountTarget.storeLimitOverride
        );
        const effectiveDailyCapLine = formatEffectiveLimitLineBn(
          'কার্যকর দৈনিক সেশন সীমা',
          targetEffPlan.dailySessionCap,
          editAccountTarget.dailySessionCapOverride
        );
        return (
          <div className="pv-modal-backdrop">
            <div className="pv-modal-sheet sm:max-w-lg p-5 sm:p-6 space-y-4">
              <div className="sm:hidden flex justify-center -mt-1">
                <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">অ্যাকাউন্ট পরিচালনা</h2>
                  {!accountModalEditMode && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                      <Lock className="w-3 h-3" />
                      লক করা সারাংশ
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setEditAccountTarget(null)}
                  aria-label="বন্ধ করুন"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700">
                {editAccountTarget.email}
              </div>

              {!accountModalEditMode ? (
                <div className="space-y-3" data-testid="account-modal-locked-summary">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs">
                    <div>
                      <div className="text-slate-500 mb-0.5">প্ল্যান স্ট্যাটাস</div>
                      <div className="font-bold text-slate-900">{targetEvalPlan.labelBn}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 mb-0.5">বর্তমান প্ল্যান</div>
                      <div className="font-bold text-slate-900">{targetEffPlan.plan.name}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 mb-0.5">পেইড মেয়াদ</div>
                      <div className="font-semibold text-slate-800">
                        {editAccountTarget.paidUntilMs
                          ? formatBanglaDateTime(editAccountTarget.paidUntilMs)
                          : 'নির্ধারিত নয়'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 mb-0.5">ট্রায়াল শেষ</div>
                      <div className="font-semibold text-slate-800">
                        {formatBanglaDateTime(editAccountTarget.trialEndsAtMs)}
                      </div>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-slate-200/70 space-y-1">
                      <div
                        data-testid="account-effective-store-limit"
                        className="font-bold text-slate-900 tabular-nums"
                      >
                        {effectiveStoreLimitLine}
                      </div>
                      <div
                        data-testid="account-effective-daily-cap"
                        className="font-bold text-slate-900 tabular-nums"
                      >
                        {effectiveDailyCapLine}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditAccountTarget(null)}
                      className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      বন্ধ করুন
                    </button>
                    {canEditThisMerchant && (
                      <button
                        type="button"
                        data-testid="account-modal-unlock-edit-btn"
                        onClick={() => {
                          setAccountModalError(null);
                          setAccountModalEditMode(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
                      >
                        <Edit3 className="w-4 h-4" />
                        সম্পাদনা
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {selectedModalPlan && (
                    <div className="p-2.5 rounded-xl bg-slate-50/70 border border-slate-200/80 text-xs text-slate-600">
                      প্ল্যান অনুযায়ী ({selectedModalPlan.name}): স্টোর{' '}
                      <strong className="text-slate-900">{formatLimitBn(selectedModalPlan.storeLimit)}</strong>{' '}
                      · দৈনিক সেশন{' '}
                      <strong className="text-slate-900">{formatLimitBn(selectedModalPlan.dailySessionCap)}</strong>{' '}
                      · ডিভাইস{' '}
                      <strong className="text-slate-900">{formatLimitBn(selectedModalPlan.deviceLimit)}</strong>
                    </div>
                  )}

                  {accountModalError && (
                    <div
                      className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-start gap-2"
                      data-testid="account-modal-error"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{accountModalError}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveAccount} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          প্ল্যান স্ট্যাটাস
                        </label>
                        <select
                          value={editPlanStatus}
                          onChange={(e) => setEditPlanStatus(e.target.value as PlanStatus)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                        >
                          <option value="active">সক্রিয়</option>
                          <option value="trial">ট্রায়াল</option>
                          <option value="suspended">স্থগিত</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          প্ল্যান নির্বাচন করুন
                        </label>
                        <select
                          value={editPlanId}
                          onChange={(e) => setEditPlanId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                        >
                          {plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                              {p.archived ? ' (আর্কাইভ)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        পেইড মেয়াদ
                      </label>
                      <BanglaDateInput
                        value={editPaidUntil}
                        onChange={setEditPaidUntil}
                        mode="date"
                        ariaLabel="পেইড মেয়াদ"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/40">
                        <label className="block text-xs font-semibold text-slate-700">
                          স্টোর সীমা ওভাররাইড
                        </label>
                        <select
                          data-testid="account-store-override-mode"
                          value={editStoreOverrideDraft.mode}
                          onChange={(e) => {
                            const mode = e.target.value as LimitOverrideMode;
                            setAccountModalError(null);
                            setEditStoreOverrideDraft((prev) => ({
                              mode,
                              customValue: mode === 'custom' ? prev.customValue : '',
                            }));
                          }}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-medium bg-white"
                        >
                          <option value="default">
                            প্ল্যান অনুযায়ী ({selectedModalPlan ? formatLimitBn(selectedModalPlan.storeLimit) : 'প্ল্যান'})
                          </option>
                          <option value="custom">কাস্টম সংখ্যা (১+)</option>
                        </select>
                        {editStoreOverrideDraft.mode === 'custom' ? (
                          <input
                            type="number"
                            min={1}
                            step={1}
                            required
                            data-testid="account-store-override-custom"
                            placeholder="কমপক্ষে ১ লিখুন"
                            value={editStoreOverrideDraft.customValue}
                            onChange={(e) => {
                              setAccountModalError(null);
                              setEditStoreOverrideDraft({
                                mode: 'custom',
                                customValue: e.target.value,
                              });
                            }}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm bg-white tabular-nums"
                          />
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            নির্বাচিত প্ল্যানের স্টোর সীমা প্রযোজ্য হবে।
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/40">
                        <label className="block text-xs font-semibold text-slate-700">
                          দৈনিক সেশন ওভাররাইড
                        </label>
                        <select
                          data-testid="account-daily-cap-override-mode"
                          value={editDailyCapOverrideDraft.mode}
                          onChange={(e) => {
                            const mode = e.target.value as LimitOverrideMode;
                            setAccountModalError(null);
                            setEditDailyCapOverrideDraft((prev) => ({
                              mode,
                              customValue: mode === 'custom' ? prev.customValue : '',
                            }));
                          }}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-medium bg-white"
                        >
                          <option value="default">
                            প্ল্যান অনুযায়ী ({selectedModalPlan ? formatLimitBn(selectedModalPlan.dailySessionCap) : 'প্ল্যান'})
                          </option>
                          <option value="custom">কাস্টম সংখ্যা (১+)</option>
                        </select>
                        {editDailyCapOverrideDraft.mode === 'custom' ? (
                          <input
                            type="number"
                            min={1}
                            step={1}
                            required
                            data-testid="account-daily-cap-override-custom"
                            placeholder="কমপক্ষে ১ লিখুন"
                            value={editDailyCapOverrideDraft.customValue}
                            onChange={(e) => {
                              setAccountModalError(null);
                              setEditDailyCapOverrideDraft({
                                mode: 'custom',
                                customValue: e.target.value,
                              });
                            }}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm bg-white tabular-nums"
                          />
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            নির্বাচিত প্ল্যানের দৈনিক সেশন সীমা প্রযোজ্য হবে।
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        নিশ্চিতকরণ নোট (বাধ্যতামূলক)
                      </label>
                      <textarea
                        required
                        rows={2}
                        maxLength={300}
                        value={editAccountNote}
                        onChange={(e) => setEditAccountNote(e.target.value)}
                        placeholder="যেমন: ১ মাসের সাবস্ক্রিপশন ফি পাওয়া গেছে"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => openAccountModal(editAccountTarget)}
                        className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
                      >
                        বাতিল
                      </button>
                      <button
                        type="submit"
                        disabled={accountBusy}
                        className="px-4 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
                      >
                        {accountBusy ? 'সংরক্ষণ হচ্ছে...' : 'নিশ্চিত করুন'}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal: Suspend Store Confirmation (Prompt 65: centred desktop / bottom sheet mobile, Marigold confirm, label + control only) */}
      {suspendStoreTarget && (
        <div
          className="pv-modal-backdrop"
          data-testid="admin-suspend-store-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-sm p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F172A]">স্টোর স্থগিত করুন</h2>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setSuspendStoreTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div
              data-testid="admin-suspend-store-name"
              className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-sm font-bold text-amber-900"
            >
              {suspendStoreTarget.name}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="admin-suspend-store-cancel-btn"
                onClick={() => setSuspendStoreTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={storeBusyId === suspendStoreTarget.id}
                data-testid="admin-suspend-store-confirm-btn"
                onClick={() => void handleConfirmSuspendStore()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-50"
              >
                {storeBusyId === suspendStoreTarget.id ? 'স্থগিত হচ্ছে...' : 'স্থগিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
