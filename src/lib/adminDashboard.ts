import {
  type AppReleaseDoc,
  type PayAccountDoc,
  type PayActivityDoc,
  type PayDeviceDoc,
  type PayPlanDoc,
  type PayPlatformConfig,
  type PaySessionDoc,
  type PaySmsDoc,
  type PayStoreDoc,
  type PaySubscriptionPurchaseDoc,
  type StaffActionKey,
  type StaffAreaKey,
} from '../types/payment';
import { formatBanglaDateTime, formatBdt, toBanglaDigits } from './money';
import {
  getPlatformUnmatchedSms,
  isStrictlyPlatformActivitySession,
} from './platformActivity';
import { resolveEffectiveAccountPlan } from './planEngine';
import {
  evaluateAccountPlan,
  evaluateDeviceFreshness,
  type EvaluatedAccountPlan,
} from './platformLogic';
import { resolveStoreConnectionStatus } from './webhookConnection';

import {
  isAdminTabPermitted as checkAdminSectionTabPermitted,
  type AdminSectionTabId,
} from './staffRoles';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * DAY_MS;

export type AdminTab = 'dashboard' | AdminSectionTabId | 'chat_widget';

export const ALL_ADMIN_TABS: ReadonlySet<string> = new Set([
  'dashboard',
  'summary',
  'accounts',
  'plans',
  'payments',
  'app_updates',
  'merchant_notes',
  'staff',
  'landing',
  'chat_widget',
  'notifications',
  'stores',
  'changelog',
  'platform_store',
]);

export function readAdminAreaFromSearch(search: string): AdminTab | null {
  const raw = new URLSearchParams(search).get('area');
  if (!raw) return null;
  if (raw === 'reports' || raw === 'connectors') return 'summary';
  if (raw === 'merchants') return 'accounts';
  if (raw === 'purchases') return 'payments';
  if (ALL_ADMIN_TABS.has(raw)) return raw as AdminTab;
  return null;
}

export function resolveDefaultAdminTab(
  initial: AdminTab | null,
  isSuperAdmin: boolean
): AdminTab {
  if (initial === 'payments' && isSuperAdmin) return 'platform_store';
  return initial ?? 'dashboard';
}

export function isDashboardAreaPermitted(
  t: AdminTab,
  isSuperAdmin: boolean,
  canAdmin: CanAdminFn
): boolean {
  if (t === 'dashboard') {
    return isSuperAdmin || canAdmin('reports', 'view');
  }
  if (t === 'chat_widget') {
    return checkAdminSectionTabPermitted('landing', isSuperAdmin, canAdmin);
  }
  return checkAdminSectionTabPermitted(t, isSuperAdmin, canAdmin);
}

export type DashboardTargetTab =
  | 'dashboard'
  | 'summary'
  | 'accounts'
  | 'plans'
  | 'platform_store'
  | 'payments'
  | 'notifications'
  | 'stores'
  | 'app_updates';

export type CanAdminFn = (area: StaffAreaKey, action: StaffActionKey) => boolean;

export interface AdminDashboardMoneyMetrics {
  todayIncomePaisa: number;
  yesterdayIncomePaisa: number;
  todayIncomeDeltaPct: number | null;
  monthIncomePaisa: number;
  lastMonthIncomePaisa: number;
  monthIncomeDeltaPct: number | null;
  todayPaidCount: number;
  yesterdayPaidCount: number;
  todayPaidCountDeltaPct: number | null;
  todaySuccessRatePct: number | null;
  yesterdaySuccessRatePct: number | null;
  successRateDeltaPct: number | null;
  todayTotalSessions: number;
}

export interface PlanDistributionItem {
  planId: string;
  planName: string;
  count: number;
  pct: number;
}

export interface AdminDashboardMerchantMetrics {
  totalMerchants: number;
  activeSubscriptions: number;
  trialRunning: number;
  expiringIn7Days: number;
  expiredCount: number;
  planDistribution: PlanDistributionItem[];
}

export type AttentionAlertId =
  | 'offline_phones'
  | 'pending_manual_approval'
  | 'unmatched_sms'
  | 'webhook_failed'
  | 'unread_notifications';

export interface AttentionAlertItem {
  id: AttentionAlertId;
  labelBn: string;
  count: number;
  targetTab: DashboardTargetTab;
  tone: 'amber' | 'rose' | 'indigo';
}

export interface IncomeChartBucket {
  dateKey: string;
  label: string;
  shortLabel: string;
  totalPaisa: number;
  count: number;
}

export interface IncomeChartSeries {
  days: 7 | 30;
  buckets: IncomeChartBucket[];
  totalPaisa: number;
  totalCount: number;
  maxDailyPaisa: number;
}

export interface RecentMerchantRow {
  account: PayAccountDoc;
  displayName: string;
  email: string;
  planName: string;
  joinedLabelBn: string;
  evaluation: EvaluatedAccountPlan;
}

export interface RecentSubscriptionRow {
  sessionId: string;
  merchantLabel: string;
  planLabel: string;
  amountPaisa: number;
  paidAtMs: number;
  timeLabelBn: string;
}

export interface RecentActivityRow {
  id: string;
  actionLabel: string;
  actorLabel: string;
  timeLabelBn: string;
  createdAtMs: number;
}

export interface QuickActionItem {
  id: 'create_plan' | 'publish_app' | 'send_notification' | 'find_merchant';
  labelBn: string;
  targetTab: DashboardTargetTab;
}

export interface SystemStripMetrics {
  appVersionLabelBn: string;
  totalStoresCount: number;
  onlineDevicesCount: number;
  totalActiveDevicesCount: number;
}

function getLocalDayBounds(nowMs: number): {
  todayStartMs: number;
  tomorrowStartMs: number;
  yesterdayStartMs: number;
} {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  const todayStartMs = d.getTime();
  return {
    todayStartMs,
    tomorrowStartMs: todayStartMs + DAY_MS,
    yesterdayStartMs: todayStartMs - DAY_MS,
  };
}

function getLocalMonthBounds(nowMs: number): {
  thisMonthStartMs: number;
  nextMonthStartMs: number;
  lastMonthStartMs: number;
} {
  const d = new Date(nowMs);
  const thisMonthStartMs = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0).getTime();
  const nextMonthStartMs = new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0).getTime();
  const lastMonthStartMs = new Date(d.getFullYear(), d.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
  return {
    thisMonthStartMs,
    nextMonthStartMs,
    lastMonthStartMs,
  };
}

function computeRelativeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function formatBanglaHeaderDate(nowMs: number): string {
  return new Date(nowMs).toLocaleDateString('bn-BD', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatDeltaBadgeBn(
  deltaPct: number | null,
  periodWordBn: string,
  isPercentagePointDelta = false
): { text: string; tone: 'positive' | 'negative' | 'neutral' } | null {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return null;
  const absVal = Math.abs(Math.round(deltaPct));
  const numBn = toBanglaDigits(absVal);
  const suffix = isPercentagePointDelta ? '%' : '%';
  if (deltaPct > 0) {
    return {
      text: `▲ ${numBn}${suffix} ${periodWordBn}`,
      tone: 'positive',
    };
  }
  if (deltaPct < 0) {
    return {
      text: `▼ ${numBn}${suffix} ${periodWordBn}`,
      tone: 'negative',
    };
  }
  return {
    text: `০% ${periodWordBn}`,
    tone: 'neutral',
  };
}

/**
 * Computes Section 2 (Money row) strictly from real platform store sessions.
 * Test sessions (`isTest === true`) are excluded.
 */
export function computeAdminDashboardMoney(
  platformSessions: ReadonlyArray<PaySessionDoc>,
  nowMs: number
): AdminDashboardMoneyMetrics {
  const { todayStartMs, tomorrowStartMs, yesterdayStartMs } = getLocalDayBounds(nowMs);
  const { thisMonthStartMs, nextMonthStartMs, lastMonthStartMs } = getLocalMonthBounds(nowMs);

  let todayIncomePaisa = 0;
  let yesterdayIncomePaisa = 0;
  let monthIncomePaisa = 0;
  let lastMonthIncomePaisa = 0;
  let todayPaidCount = 0;
  let yesterdayPaidCount = 0;
  let todayCreatedSessions = 0;
  let yesterdayCreatedSessions = 0;

  for (const s of platformSessions) {
    if (s.isTest) continue;

    if (s.createdAtMs >= todayStartMs && s.createdAtMs < tomorrowStartMs) {
      todayCreatedSessions += 1;
    } else if (s.createdAtMs >= yesterdayStartMs && s.createdAtMs < todayStartMs) {
      yesterdayCreatedSessions += 1;
    }

    if (s.status === 'paid') {
      const paidMs = s.paidAtMs ?? s.createdAtMs;
      if (paidMs >= todayStartMs && paidMs < tomorrowStartMs) {
        todayIncomePaisa += s.payablePaisa;
        todayPaidCount += 1;
      } else if (paidMs >= yesterdayStartMs && paidMs < todayStartMs) {
        yesterdayIncomePaisa += s.payablePaisa;
        yesterdayPaidCount += 1;
      }

      if (paidMs >= thisMonthStartMs && paidMs < nextMonthStartMs) {
        monthIncomePaisa += s.payablePaisa;
      } else if (paidMs >= lastMonthStartMs && paidMs < thisMonthStartMs) {
        lastMonthIncomePaisa += s.payablePaisa;
      }
    }
  }

  const todayDenom =
    todayCreatedSessions === 0 && todayPaidCount === 0
      ? 0
      : Math.max(todayCreatedSessions, todayPaidCount);
  const yesterdayDenom =
    yesterdayCreatedSessions === 0 && yesterdayPaidCount === 0
      ? 0
      : Math.max(yesterdayCreatedSessions, yesterdayPaidCount);

  const todaySuccessRatePct =
    todayDenom > 0 ? Math.min(100, Math.round((todayPaidCount / todayDenom) * 100)) : null;
  const yesterdaySuccessRatePct =
    yesterdayDenom > 0
      ? Math.min(100, Math.round((yesterdayPaidCount / yesterdayDenom) * 100))
      : null;

  const successRateDeltaPct =
    todaySuccessRatePct !== null && yesterdaySuccessRatePct !== null
      ? todaySuccessRatePct - yesterdaySuccessRatePct
      : null;

  return {
    todayIncomePaisa,
    yesterdayIncomePaisa,
    todayIncomeDeltaPct: computeRelativeDeltaPct(todayIncomePaisa, yesterdayIncomePaisa),
    monthIncomePaisa,
    lastMonthIncomePaisa,
    monthIncomeDeltaPct: computeRelativeDeltaPct(monthIncomePaisa, lastMonthIncomePaisa),
    todayPaidCount,
    yesterdayPaidCount,
    todayPaidCountDeltaPct: computeRelativeDeltaPct(todayPaidCount, yesterdayPaidCount),
    todaySuccessRatePct,
    yesterdaySuccessRatePct,
    successRateDeltaPct,
    todayTotalSessions: todayDenom,
  };
}

/**
 * Computes Section 3 (Merchant counts + plan distribution) from real accounts & plans.
 * Super Admin accounts are excluded from merchant counts.
 */
export function computeAdminDashboardMerchants(
  accounts: ReadonlyArray<PayAccountDoc>,
  plans: ReadonlyArray<PayPlanDoc>,
  platformConfig: Pick<PayPlatformConfig, 'trialPlanId'>,
  nowMs: number
): AdminDashboardMerchantMetrics {
  const merchants = accounts.filter((a) => !a.isSuperAdmin);
  const plansArr = Array.from(plans);

  let activeSubscriptions = 0;
  let trialRunning = 0;
  let expiringIn7Days = 0;
  let expiredCount = 0;

  const countByPlanId = new Map<string, { planName: string; count: number }>();
  const sortedActivePlans = plansArr
    .filter((p) => !p.archived)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  for (const p of sortedActivePlans) {
    countByPlanId.set(p.id, { planName: p.name, count: 0 });
  }

  for (const acc of merchants) {
    const evalPlan = evaluateAccountPlan(acc, nowMs);
    if (evalPlan.code === 'active' || evalPlan.code === 'grace') {
      activeSubscriptions += 1;
    } else if (evalPlan.code === 'trial_active') {
      trialRunning += 1;
    } else if (evalPlan.code === 'trial_expired' || evalPlan.code === 'paid_expired') {
      expiredCount += 1;
    }

    if (
      evalPlan.isActive &&
      evalPlan.expiresAtMs !== null &&
      evalPlan.expiresAtMs > nowMs &&
      evalPlan.expiresAtMs - nowMs <= SEVEN_DAYS_MS
    ) {
      expiringIn7Days += 1;
    }

    const eff = resolveEffectiveAccountPlan(acc, plansArr, platformConfig, nowMs);
    const existing = countByPlanId.get(eff.plan.id);
    if (existing) {
      existing.count += 1;
    } else {
      countByPlanId.set(eff.plan.id, { planName: eff.plan.name, count: 1 });
    }
  }

  const totalMerchants = merchants.length;
  const planDistribution: PlanDistributionItem[] = [];
  for (const [planId, info] of countByPlanId.entries()) {
    planDistribution.push({
      planId,
      planName: info.planName,
      count: info.count,
      pct: totalMerchants > 0 ? Math.round((info.count / totalMerchants) * 100) : 0,
    });
  }

  return {
    totalMerchants,
    activeSubscriptions,
    trialRunning,
    expiringIn7Days,
    expiredCount,
    planDistribution,
  };
}

/**
 * Computes Section 4 (সতর্কতা / Attention panel).
 * Strictly filters to items with `count > 0` AND permitted for the user's target tab.
 */
export function computeAdminDashboardAttention(params: {
  isSuperAdmin: boolean;
  canAdmin: CanAdminFn;
  devices: ReadonlyArray<PayDeviceDoc>;
  stores: ReadonlyArray<PayStoreDoc>;
  platformStoreSessions: ReadonlyArray<PaySessionDoc>;
  subscriptionPurchases: ReadonlyArray<PaySubscriptionPurchaseDoc>;
  platformStoreSms: ReadonlyArray<PaySmsDoc>;
  unreadNotificationsCount: number;
  nowMs: number;
}): AttentionAlertItem[] {
  const {
    isSuperAdmin,
    canAdmin,
    devices,
    stores,
    platformStoreSessions,
    subscriptionPurchases,
    platformStoreSms,
    unreadNotificationsCount,
    nowMs,
  } = params;

  const purchaseSessionIds = new Set<string>();
  for (const p of subscriptionPurchases) {
    if (p.sessionId) purchaseSessionIds.add(p.sessionId);
  }

  const strictPlatformSessions = platformStoreSessions.filter(
    (s) => !s.isTest && isStrictlyPlatformActivitySession(s, purchaseSessionIds)
  );
  const platformSessionIds = new Set(strictPlatformSessions.map((s) => s.id));

  const alerts: AttentionAlertItem[] = [];

  // 1. অফলাইন ফোন -> stores
  if (isSuperAdmin || canAdmin('stores', 'view')) {
    const offlinePhonesCount = devices.filter(
      (d) => d.active && evaluateDeviceFreshness(d.lastSeenAtMs, nowMs).status === 'stale'
    ).length;
    if (offlinePhonesCount > 0) {
      alerts.push({
        id: 'offline_phones',
        labelBn: 'অফলাইন ফোন',
        count: offlinePhonesCount,
        targetTab: 'stores',
        tone: 'amber',
      });
    }
  }

  // 2. অপেক্ষমাণ manual approval -> platform_store
  if (isSuperAdmin || canAdmin('platform_store', 'view')) {
    const waitingSessionIds = new Set<string>();
    for (const s of strictPlatformSessions) {
      if (s.status === 'waiting' && (s.expiresAtMs <= 0 || nowMs < s.expiresAtMs)) {
        waitingSessionIds.add(s.id);
      }
    }
    let unlinkedPendingPurchases = 0;
    for (const p of subscriptionPurchases) {
      if (p.status !== 'pending') continue;
      if (p.expiresAtMs && p.expiresAtMs > 0 && nowMs >= p.expiresAtMs) continue;
      if (p.sessionId && waitingSessionIds.has(p.sessionId)) continue;
      unlinkedPendingPurchases += 1;
    }
    const pendingManualCount = waitingSessionIds.size + unlinkedPendingPurchases;
    if (pendingManualCount > 0) {
      alerts.push({
        id: 'pending_manual_approval',
        labelBn: 'অপেক্ষমাণ manual approval',
        count: pendingManualCount,
        targetTab: 'platform_store',
        tone: 'indigo',
      });
    }
  }

  // 3. Unmatched SMS -> payments
  if (isSuperAdmin || canAdmin('payments', 'view')) {
    const unmatchedSmsCount = getPlatformUnmatchedSms(
      platformStoreSms,
      platformSessionIds
    ).length;
    if (unmatchedSmsCount > 0) {
      alerts.push({
        id: 'unmatched_sms',
        labelBn: 'Unmatched SMS',
        count: unmatchedSmsCount,
        targetTab: 'payments',
        tone: 'amber',
      });
    }

    // 4. Webhook ব্যর্থ -> payments
    const webhookFailedCount = stores.filter(
      (s) => resolveStoreConnectionStatus(s).tone === 'failed'
    ).length;
    if (webhookFailedCount > 0) {
      alerts.push({
        id: 'webhook_failed',
        labelBn: 'Webhook ব্যর্থ',
        count: webhookFailedCount,
        targetTab: 'payments',
        tone: 'rose',
      });
    }
  }

  // 5. পড়া হয়নি বিজ্ঞপ্তি -> notifications
  if (isSuperAdmin || canAdmin('notifications', 'view')) {
    const unread = Math.max(0, Math.trunc(unreadNotificationsCount));
    if (unread > 0) {
      alerts.push({
        id: 'unread_notifications',
        labelBn: 'পড়া হয়নি বিজ্ঞপ্তি',
        count: unread,
        targetTab: 'notifications',
        tone: 'rose',
      });
    }
  }

  return alerts;
}

/**
 * Computes Section 5 ("আয় ও পেমেন্ট") 7-day or 30-day bar series from real paid platform sessions.
 * Zero days remain zero. Test sessions excluded.
 */
export function computeIncomeSeries(
  platformSessions: ReadonlyArray<PaySessionDoc>,
  days: 7 | 30,
  nowMs: number
): IncomeChartSeries {
  const base = new Date(nowMs);
  base.setHours(0, 0, 0, 0);

  const buckets: IncomeChartBucket[] = [];
  const byKey = new Map<string, IncomeChartBucket>();

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(base.getTime() - offset * DAY_MS);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const label = day.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
    const shortLabel = toBanglaDigits(day.getDate());
    const bucket: IncomeChartBucket = {
      dateKey: key,
      label,
      shortLabel,
      totalPaisa: 0,
      count: 0,
    };
    buckets.push(bucket);
    byKey.set(key, bucket);
  }

  let totalPaisa = 0;
  let totalCount = 0;

  for (const s of platformSessions) {
    if (s.isTest || s.status !== 'paid') continue;
    const paidMs = s.paidAtMs ?? s.createdAtMs;
    const d = new Date(paidMs);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const bucket = byKey.get(key);
    if (bucket) {
      bucket.totalPaisa += s.payablePaisa;
      bucket.count += 1;
      totalPaisa += s.payablePaisa;
      totalCount += 1;
    }
  }

  const maxDailyPaisa = buckets.reduce(
    (max, b) => (b.totalPaisa > max ? b.totalPaisa : max),
    0
  );

  return {
    days,
    buckets,
    totalPaisa,
    totalCount,
    maxDailyPaisa,
  };
}

/**
 * Computes Section 6 lists strictly respecting per-area staff permissions.
 */
export function computeDashboardRecentLists(params: {
  isSuperAdmin: boolean;
  canAdmin: CanAdminFn;
  accounts: ReadonlyArray<PayAccountDoc>;
  plans: ReadonlyArray<PayPlanDoc>;
  platformConfig: Pick<PayPlatformConfig, 'trialPlanId'>;
  platformStoreSessions: ReadonlyArray<PaySessionDoc>;
  subscriptionPurchases: ReadonlyArray<PaySubscriptionPurchaseDoc>;
  activityLog: ReadonlyArray<PayActivityDoc>;
  nowMs: number;
}): {
  recentMerchants: RecentMerchantRow[] | null;
  recentSubscriptions: RecentSubscriptionRow[] | null;
  recentActivities: RecentActivityRow[];
} {
  const {
    isSuperAdmin,
    canAdmin,
    accounts,
    plans,
    platformConfig,
    platformStoreSessions,
    subscriptionPurchases,
    activityLog,
    nowMs,
  } = params;

  const canSeeMerchants = isSuperAdmin || canAdmin('merchants', 'view');
  const canSeeSubscriptions =
    isSuperAdmin || canAdmin('platform_store', 'view') || canAdmin('payments', 'view');

  const plansArr = Array.from(plans);

  let recentMerchants: RecentMerchantRow[] | null = null;
  if (canSeeMerchants) {
    recentMerchants = accounts
      .filter((a) => !a.isSuperAdmin)
      .slice()
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 5)
      .map((acc) => {
        const eff = resolveEffectiveAccountPlan(acc, plansArr, platformConfig, nowMs);
        const evaluation = evaluateAccountPlan(acc, nowMs);
        return {
          account: acc,
          displayName: acc.displayName?.trim() || acc.email,
          email: acc.email,
          planName: eff.plan.name,
          joinedLabelBn: formatBanglaDateTime(acc.createdAtMs),
          evaluation,
        };
      });
  }

  let recentSubscriptions: RecentSubscriptionRow[] | null = null;
  if (canSeeSubscriptions) {
    const purchaseBySessionId = new Map<string, PaySubscriptionPurchaseDoc>();
    const purchaseSessionIds = new Set<string>();
    for (const p of subscriptionPurchases) {
      if (p.sessionId) {
        purchaseBySessionId.set(p.sessionId, p);
        purchaseSessionIds.add(p.sessionId);
      }
    }

    const accountById = new Map<string, PayAccountDoc>();
    if (canSeeMerchants) {
      for (const acc of accounts) {
        accountById.set(acc.id, acc);
      }
    }

    recentSubscriptions = platformStoreSessions
      .filter(
        (s) =>
          !s.isTest &&
          s.status === 'paid' &&
          isStrictlyPlatformActivitySession(s, purchaseSessionIds)
      )
      .slice()
      .sort((a, b) => (b.paidAtMs ?? b.createdAtMs) - (a.paidAtMs ?? a.createdAtMs))
      .slice(0, 5)
      .map((session) => {
        const purchase = purchaseBySessionId.get(session.id) ?? null;
        const refAcc =
          canSeeMerchants && session.subscriptionRefAccountId
            ? accountById.get(session.subscriptionRefAccountId) ?? null
            : null;
        const merchantLabel =
          purchase?.buyerName?.trim() ||
          purchase?.buyerEmail?.trim() ||
          session.buyerEmail?.trim() ||
          refAcc?.displayName?.trim() ||
          refAcc?.email?.trim() ||
          purchase?.buyerPhone?.trim() ||
          session.displayOrderId?.trim() ||
          session.orderId;
        const planLabel = purchase
          ? `${purchase.planName} (${purchase.billingCycle === 'yearly' ? 'বাৎসরিক' : 'মাসিক'})`
          : session.subscriptionItemName?.trim() || 'প্ল্যান / অ্যাড-অন';
        const paidAtMs = session.paidAtMs ?? session.createdAtMs;
        return {
          sessionId: session.id,
          merchantLabel,
          planLabel,
          amountPaisa: session.payablePaisa,
          paidAtMs,
          timeLabelBn: formatBanglaDateTime(paidAtMs),
        };
      });
  }

  const recentActivities: RecentActivityRow[] = activityLog
    .slice()
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 5)
    .map((entry) => ({
      id: entry.id,
      actionLabel: entry.detail || entry.action,
      actorLabel:
        entry.actorName?.trim() ||
        entry.actorEmail?.trim() ||
        entry.actorAccountId ||
        'সিস্টেম',
      timeLabelBn: formatBanglaDateTime(entry.createdAtMs),
      createdAtMs: entry.createdAtMs,
    }));

  return {
    recentMerchants,
    recentSubscriptions,
    recentActivities,
  };
}

/**
 * Resolves Section 7 Quick Actions gated by each target area's permission.
 */
export function computePermittedQuickActions(
  isSuperAdmin: boolean,
  canAdmin: CanAdminFn
): QuickActionItem[] {
  const actions: QuickActionItem[] = [];
  if (isSuperAdmin || canAdmin('plans', 'create')) {
    actions.push({
      id: 'create_plan',
      labelBn: 'প্ল্যান তৈরি করুন',
      targetTab: 'plans',
    });
  }
  if (isSuperAdmin || canAdmin('app_updates', 'create') || canAdmin('app_updates', 'edit')) {
    actions.push({
      id: 'publish_app',
      labelBn: 'App আপডেট প্রকাশ',
      targetTab: 'app_updates',
    });
  }
  if (isSuperAdmin || canAdmin('notifications', 'view')) {
    actions.push({
      id: 'send_notification',
      labelBn: 'বিজ্ঞপ্তি পাঠান',
      targetTab: 'notifications',
    });
  }
  if (isSuperAdmin || canAdmin('merchants', 'view')) {
    actions.push({
      id: 'find_merchant',
      labelBn: 'মার্চেন্ট খুঁজুন',
      targetTab: 'accounts',
    });
  }
  return actions;
}

/**
 * Computes Section 8 System strip summary from real release, store, and device state.
 */
export function computeSystemStripMetrics(params: {
  publishedAppRelease: AppReleaseDoc | null;
  appReleases: ReadonlyArray<AppReleaseDoc>;
  platformConfig: Pick<PayPlatformConfig, 'latestAppVersion' | 'latestAppVersionCode'>;
  stores: ReadonlyArray<PayStoreDoc>;
  devices: ReadonlyArray<PayDeviceDoc>;
  nowMs: number;
}): SystemStripMetrics {
  const {
    publishedAppRelease,
    appReleases,
    platformConfig,
    stores,
    devices,
    nowMs,
  } = params;

  const latestFromReleases =
    appReleases
      .filter((r) => r.published)
      .slice()
      .sort((a, b) => b.versionCode - a.versionCode)[0] ?? null;

  const activeRelease = publishedAppRelease ?? latestFromReleases;
  const versionName =
    activeRelease?.versionName?.trim() || platformConfig.latestAppVersion?.trim() || '';
  const versionCode =
    activeRelease?.versionCode || platformConfig.latestAppVersionCode || 0;

  let appVersionLabelBn = 'প্রকাশিত নেই';
  if (versionName && versionCode > 0) {
    appVersionLabelBn = `v${versionName} (${toBanglaDigits(versionCode)})`;
  } else if (versionName) {
    appVersionLabelBn = `v${versionName}`;
  } else if (versionCode > 0) {
    appVersionLabelBn = `কোড ${toBanglaDigits(versionCode)}`;
  }

  const activeDevices = devices.filter((d) => d.active);
  const onlineDevicesCount = activeDevices.filter(
    (d) => evaluateDeviceFreshness(d.lastSeenAtMs, nowMs).status === 'fresh'
  ).length;

  return {
    appVersionLabelBn,
    totalStoresCount: stores.length,
    onlineDevicesCount,
    totalActiveDevicesCount: activeDevices.length,
  };
}

export function formatChartBdtCompact(paisa: number): string {
  return formatBdt(paisa);
}
