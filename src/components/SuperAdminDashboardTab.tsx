import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Layers,
  RefreshCw,
  Search,
  Server,
  Smartphone,
  Store,
  Users,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  computeAdminDashboardAttention,
  computeAdminDashboardMerchants,
  computeAdminDashboardMoney,
  computeDashboardRecentLists,
  computeIncomeSeries,
  computePermittedQuickActions,
  computeSystemStripMetrics,
  formatBanglaHeaderDate,
  formatDeltaBadgeBn,
  type DashboardTargetTab,
  type QuickActionItem,
} from '../lib/adminDashboard';
import { formatBdt, toBanglaDigits } from '../lib/money';
import { pingWorkerHealth, type WorkerHealthPingResult } from '../lib/workerClient';

interface SuperAdminDashboardTabProps {
  onSelectTab: (nextTab: DashboardTargetTab) => void;
}

const PLAN_SEGMENT_COLORS = [
  'bg-teal-600',
  'bg-indigo-600',
  'bg-amber-500',
  'bg-slate-600',
  'bg-emerald-600',
];

const PLAN_DOT_COLORS = [
  'bg-teal-600',
  'bg-indigo-600',
  'bg-amber-500',
  'bg-slate-600',
  'bg-emerald-600',
];

function quickActionIcon(id: QuickActionItem['id']): React.ReactNode {
  switch (id) {
    case 'create_plan':
      return <Layers className="w-4 h-4 shrink-0" />;
    case 'publish_app':
      return <Smartphone className="w-4 h-4 shrink-0" />;
    case 'send_notification':
      return <Bell className="w-4 h-4 shrink-0" />;
    case 'find_merchant':
      return <Search className="w-4 h-4 shrink-0" />;
  }
}

function formatShortTimeBn(ms: number | null): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderStatusChipClass(tone: 'emerald' | 'teal' | 'rose' | 'amber'): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'teal':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'amber':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'rose':
      return 'bg-rose-50 text-rose-800 border-rose-200';
  }
}

function renderDeltaPill(
  delta: { text: string; tone: 'positive' | 'negative' | 'neutral' } | null
): React.ReactNode {
  if (!delta) return null;
  const cls =
    delta.tone === 'positive'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200/80'
      : delta.tone === 'negative'
        ? 'text-rose-700 bg-rose-50 border-rose-200/80'
        : 'text-slate-600 bg-slate-100 border-slate-200';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold tabular-nums ${cls}`}
    >
      {delta.text}
    </span>
  );
}

const DashboardSkeleton: React.FC = () => (
  <div className="space-y-5 animate-pulse" data-testid="admin-dashboard-skeleton">
    <div className="flex items-center justify-between gap-3">
      <div className="h-7 w-32 bg-slate-200 rounded-lg" />
      <div className="h-5 w-44 bg-slate-200 rounded-lg" />
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <div className="h-3.5 w-24 bg-slate-200 rounded" />
          <div className="h-7 w-28 bg-slate-200 rounded" />
          <div className="h-4 w-20 bg-slate-100 rounded" />
        </div>
      ))}
    </div>
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 rounded-xl bg-slate-100" />
        ))}
      </div>
      <div className="h-3 w-full rounded-full bg-slate-100" />
    </div>
    <div className="h-14 rounded-2xl bg-white border border-slate-200/80" />
    <div className="h-64 rounded-2xl bg-white border border-slate-200/80" />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div className="h-56 rounded-2xl bg-white border border-slate-200/80" />
      <div className="h-56 rounded-2xl bg-white border border-slate-200/80" />
    </div>
  </div>
);

export const SuperAdminDashboardTab: React.FC<SuperAdminDashboardTabProps> = ({
  onSelectTab,
}) => {
  const {
    dataLoading,
    account,
    currentStaff,
    canAdmin,
    platformConfig,
    plans,
    appReleases,
    publishedAppRelease,
    allAccounts,
    allStores,
    platformStoreSessions,
    platformStoreSms,
    subscriptionPurchases,
    allDevices,
    activityLog,
    unreadAdminNotificationsCount,
  } = usePayVerify();

  const isSuperAdmin = Boolean(account?.isSuperAdmin);
  const nowMs = Date.now();

  const [chartDays, setChartDays] = useState<7 | 30>(7);
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [healthState, setHealthState] = useState<WorkerHealthPingResult | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const runHealthCheck = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const res = await pingWorkerHealth(platformConfig.workerBaseUrl);
      setHealthState(res);
    } finally {
      setCheckingHealth(false);
    }
  }, [platformConfig.workerBaseUrl]);

  useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  const navigateTarget = useCallback(
    (targetTab: DashboardTargetTab) => {
      if (targetTab === 'payments' && isSuperAdmin) {
        onSelectTab('platform_store');
        return;
      }
      onSelectTab(targetTab);
    },
    [isSuperAdmin, onSelectTab]
  );

  const headerDateBn = useMemo(() => formatBanglaHeaderDate(nowMs), [nowMs]);

  const money = useMemo(
    () => computeAdminDashboardMoney(platformStoreSessions, nowMs),
    [platformStoreSessions, nowMs]
  );

  const merchantMetrics = useMemo(
    () => computeAdminDashboardMerchants(allAccounts, plans, platformConfig, nowMs),
    [allAccounts, plans, platformConfig, nowMs]
  );

  const attentionAlerts = useMemo(
    () =>
      computeAdminDashboardAttention({
        isSuperAdmin,
        canAdmin,
        devices: allDevices,
        stores: allStores,
        platformStoreSessions,
        subscriptionPurchases,
        platformStoreSms,
        unreadNotificationsCount: unreadAdminNotificationsCount,
        nowMs,
      }),
    [
      isSuperAdmin,
      canAdmin,
      allDevices,
      allStores,
      platformStoreSessions,
      subscriptionPurchases,
      platformStoreSms,
      unreadAdminNotificationsCount,
      nowMs,
    ]
  );

  const incomeSeries = useMemo(
    () => computeIncomeSeries(platformStoreSessions, chartDays, nowMs),
    [platformStoreSessions, chartDays, nowMs]
  );

  const recentLists = useMemo(
    () =>
      computeDashboardRecentLists({
        isSuperAdmin,
        canAdmin,
        accounts: allAccounts,
        plans,
        platformConfig,
        platformStoreSessions,
        subscriptionPurchases,
        activityLog,
        nowMs,
      }),
    [
      isSuperAdmin,
      canAdmin,
      allAccounts,
      plans,
      platformConfig,
      platformStoreSessions,
      subscriptionPurchases,
      activityLog,
      nowMs,
    ]
  );

  const quickActions = useMemo(
    () => computePermittedQuickActions(isSuperAdmin, canAdmin),
    [isSuperAdmin, canAdmin]
  );

  const systemStrip = useMemo(
    () =>
      computeSystemStripMetrics({
        publishedAppRelease,
        appReleases,
        platformConfig,
        stores: allStores,
        devices: allDevices,
        nowMs,
      }),
    [publishedAppRelease, appReleases, platformConfig, allStores, allDevices, nowMs]
  );

  const activeBucket = useMemo(() => {
    if (!selectedBucketKey) return null;
    return incomeSeries.buckets.find((b) => b.dateKey === selectedBucketKey) ?? null;
  }, [incomeSeries.buckets, selectedBucketKey]);

  if (dataLoading) {
    return <DashboardSkeleton />;
  }

  const todayIncomeDelta = formatDeltaBadgeBn(money.todayIncomeDeltaPct, 'গতকালের চেয়ে');
  const monthIncomeDelta = formatDeltaBadgeBn(money.monthIncomeDeltaPct, 'গত মাসের চেয়ে');
  const todayCountDelta = formatDeltaBadgeBn(money.todayPaidCountDeltaPct, 'গতকালের চেয়ে');
  const successRateDelta = formatDeltaBadgeBn(
    money.successRateDeltaPct,
    'গতকালের চেয়ে',
    true
  );

  const canNavigateToMerchants = isSuperAdmin || canAdmin('merchants', 'view');
  const subscriptionsTargetTab: DashboardTargetTab =
    isSuperAdmin || canAdmin('platform_store', 'view') ? 'platform_store' : 'payments';

  const merchantTileCards: Array<{
    key: string;
    label: string;
    value: number;
    toneClass: string;
  }> = [
    {
      key: 'total',
      label: 'মোট মার্চেন্ট',
      value: merchantMetrics.totalMerchants,
      toneClass: 'bg-slate-50/90 border-slate-200/80 text-slate-900',
    },
    {
      key: 'active',
      label: 'সক্রিয় সাবস্ক্রিপশন',
      value: merchantMetrics.activeSubscriptions,
      toneClass: 'bg-emerald-50/60 border-emerald-200/80 text-emerald-900',
    },
    {
      key: 'trial',
      label: 'Trial চলছে',
      value: merchantMetrics.trialRunning,
      toneClass: 'bg-teal-50/60 border-teal-200/80 text-teal-900',
    },
    {
      key: 'expiring7',
      label: '৭ দিনে মেয়াদ শেষ হবে',
      value: merchantMetrics.expiringIn7Days,
      toneClass:
        merchantMetrics.expiringIn7Days > 0
          ? 'bg-amber-50 border-amber-300/80 text-amber-950'
          : 'bg-slate-50/90 border-slate-200/80 text-slate-900',
    },
    {
      key: 'expired',
      label: 'মেয়াদ শেষ',
      value: merchantMetrics.expiredCount,
      toneClass:
        merchantMetrics.expiredCount > 0
          ? 'bg-rose-50 border-rose-300/80 text-rose-950'
          : 'bg-slate-50/90 border-slate-200/80 text-slate-900',
    },
  ];

  const showTwoTopLists =
    recentLists.recentMerchants !== null && recentLists.recentSubscriptions !== null;

  return (
    <div className="space-y-5 min-w-0" data-testid="super-admin-dashboard-tab">
      {/* 1. Header Row */}
      <header
        className="flex flex-wrap items-center justify-between gap-2"
        data-testid="dashboard-header-row"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            ড্যাশবোর্ড
          </h1>
          {currentStaff && !isSuperAdmin && (
            <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-xs font-bold text-teal-800">
              {currentStaff.roleName}
            </span>
          )}
        </div>
        <time className="text-xs sm:text-sm font-medium text-slate-500">
          {headerDateBn}
        </time>
      </header>

      {/* 2. Money Row (2x2 on mobile, 4 across on desktop) */}
      <section
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        data-testid="dashboard-money-row"
      >
        {/* আজকের আয় */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="text-xs font-medium text-slate-500 truncate">আজকের আয়</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {formatBdt(money.todayIncomePaisa)}
          </div>
          <div className="min-h-[22px] flex items-center">
            {renderDeltaPill(todayIncomeDelta) || (
              <span className="text-[11px] text-slate-400">আজ</span>
            )}
          </div>
        </div>

        {/* এই মাসের আয় */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="text-xs font-medium text-slate-500 truncate">এই মাসের আয়</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {formatBdt(money.monthIncomePaisa)}
          </div>
          <div className="min-h-[22px] flex items-center">
            {renderDeltaPill(monthIncomeDelta) || (
              <span className="text-[11px] text-slate-400">চলতি মাস</span>
            )}
          </div>
        </div>

        {/* আজকের সফল পেমেন্ট */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="text-xs font-medium text-slate-500 truncate">আজকের সফল পেমেন্ট</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {toBanglaDigits(money.todayPaidCount)}
          </div>
          <div className="min-h-[22px] flex items-center">
            {renderDeltaPill(todayCountDelta) || (
              <span className="text-[11px] text-slate-400">সফল লেনদেন</span>
            )}
          </div>
        </div>

        {/* পেমেন্ট সফলতার হার */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="text-xs font-medium text-slate-500 truncate">পেমেন্ট সফলতার হার</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {money.todaySuccessRatePct !== null
              ? `${toBanglaDigits(money.todaySuccessRatePct)}%`
              : '—'}
          </div>
          <div className="min-h-[22px] flex items-center">
            {renderDeltaPill(successRateDelta) || (
              <span className="text-[11px] text-slate-400">
                {money.todayTotalSessions > 0
                  ? `${toBanglaDigits(money.todayTotalSessions)}টি সেশন`
                  : 'আজ কোনো সেশন নেই'}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 3. Merchant Row (5 compact stat tiles + proportional plan-distribution bar) */}
      <section
        className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4"
        data-testid="dashboard-merchant-row"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          {merchantTileCards.map((tile) => (
            <div
              key={tile.key}
              className={`rounded-xl border px-3.5 py-3 flex flex-col justify-between gap-1 min-w-0 ${tile.toneClass}`}
            >
              <div className="text-[11px] sm:text-xs font-medium opacity-80 truncate">
                {tile.label}
              </div>
              <div className="text-lg sm:text-xl font-bold tabular-nums">
                {toBanglaDigits(tile.value)}
              </div>
            </div>
          ))}
        </div>

        {/* Plan Distribution Horizontal Bar */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">প্ল্যান অনুযায়ী বণ্টন</span>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              মোট {toBanglaDigits(merchantMetrics.totalMerchants)} জন
            </span>
          </div>

          {merchantMetrics.totalMerchants === 0 || merchantMetrics.planDistribution.length === 0 ? (
            <div className="h-2.5 w-full rounded-full bg-slate-100" />
          ) : (
            <>
              <div
                className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5"
                role="img"
                aria-label="প্ল্যান অনুযায়ী মার্চেন্ট বণ্টন"
              >
                {merchantMetrics.planDistribution.map((item, idx) => {
                  if (item.count <= 0) return null;
                  const widthPct = (item.count / merchantMetrics.totalMerchants) * 100;
                  return (
                    <div
                      key={item.planId}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full ${PLAN_SEGMENT_COLORS[idx % PLAN_SEGMENT_COLORS.length]}`}
                      title={`${item.planName}: ${toBanglaDigits(item.count)}`}
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                {merchantMetrics.planDistribution.map((item, idx) => (
                  <div key={item.planId} className="inline-flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        PLAN_DOT_COLORS[idx % PLAN_DOT_COLORS.length]
                      }`}
                    />
                    <span className="font-medium text-slate-700 truncate">{item.planName}</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {toBanglaDigits(item.count)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* 4. সতর্কতা (Attention) Panel */}
      <section
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
        data-testid="dashboard-attention-panel"
      >
        {attentionAlerts.length === 0 ? (
          <div className="px-4 sm:px-5 py-3.5 bg-emerald-50/70 flex items-center gap-2.5 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
            <span>সব ঠিক আছে, কোনো সতর্কতা নেই</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50/80 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <h2 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                মনোযোগ প্রয়োজন
              </h2>
            </div>
            {attentionAlerts.map((alert) => {
              const badgeCls =
                alert.tone === 'rose'
                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                  : alert.tone === 'amber'
                    ? 'bg-amber-100 text-amber-900 border-amber-200'
                    : 'bg-indigo-100 text-indigo-800 border-indigo-200';
              const dotCls =
                alert.tone === 'rose'
                  ? 'bg-rose-500'
                  : alert.tone === 'amber'
                    ? 'bg-amber-500'
                    : 'bg-indigo-500';
              return (
                <button
                  key={alert.id}
                  type="button"
                  data-testid={`dashboard-alert-${alert.id}`}
                  onClick={() => navigateTarget(alert.targetTab)}
                  className="w-full min-h-[44px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
                    <span className="text-sm font-semibold text-slate-800 truncate">
                      {alert.labelBn}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-xs font-bold tabular-nums ${badgeCls}`}
                    >
                      {toBanglaDigits(alert.count)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Chart Panel ("আয় ও পেমেন্ট" with ৭ দিন / ৩০ দিন toggle) */}
      <section
        className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs space-y-4"
        data-testid="dashboard-income-chart"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-base font-bold text-slate-900">আয় ও পেমেন্ট</h2>
            <span className="text-sm font-bold text-teal-700 tabular-nums">
              মোট: {formatBdt(incomeSeries.totalPaisa)}
            </span>
          </div>

          <div
            className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200/80"
            role="group"
            aria-label="সময়সীমা নির্বাচন"
          >
            <button
              type="button"
              data-testid="dashboard-chart-range-7"
              onClick={() => {
                setChartDays(7);
                setSelectedBucketKey(null);
              }}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                chartDays === 7
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ৭ দিন
            </button>
            <button
              type="button"
              data-testid="dashboard-chart-range-30"
              onClick={() => {
                setChartDays(30);
                setSelectedBucketKey(null);
              }}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                chartDays === 30
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ৩০ দিন
            </button>
          </div>
        </div>

        {activeBucket && (
          <div className="px-3 py-2 rounded-xl bg-teal-50/70 border border-teal-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-teal-900">{activeBucket.label}</span>
            <span className="font-bold text-teal-800 tabular-nums">
              {formatBdt(activeBucket.totalPaisa)} ({toBanglaDigits(activeBucket.count)}টি পেমেন্ট)
            </span>
          </div>
        )}

        {incomeSeries.totalPaisa === 0 ? (
          <div className="h-40 rounded-xl bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-sm text-slate-500 px-4 text-center">
            গত {toBanglaDigits(chartDays)} দিনে কোনো পেমেন্ট রেকর্ড হয়নি
          </div>
        ) : (
          <div className="pt-2">
            <div
              className={`h-44 flex items-end justify-between ${
                chartDays === 7 ? 'gap-2 sm:gap-4' : 'gap-[3px] sm:gap-1.5'
              }`}
            >
              {incomeSeries.buckets.map((b, idx) => {
                const ratio =
                  incomeSeries.maxDailyPaisa > 0 ? b.totalPaisa / incomeSeries.maxDailyPaisa : 0;
                const hPct = b.totalPaisa > 0 ? Math.max(8, Math.round(ratio * 100)) : 2;
                const isSelected = selectedBucketKey === b.dateKey;
                const show30DayLabel =
                  idx === 0 ||
                  idx === incomeSeries.buckets.length - 1 ||
                  (idx + 1) % 6 === 0;

                return (
                  <button
                    key={b.dateKey}
                    type="button"
                    onClick={() =>
                      setSelectedBucketKey((prev) => (prev === b.dateKey ? null : b.dateKey))
                    }
                    title={`${b.label}: ${formatBdt(b.totalPaisa)}`}
                    aria-label={`${b.label}: ${formatBdt(b.totalPaisa)}`}
                    className="flex-1 h-full flex flex-col items-center justify-end gap-1.5 min-w-0 group focus:outline-none"
                  >
                    {chartDays === 7 && (
                      <span className="text-[10px] sm:text-[11px] font-semibold text-slate-600 tabular-nums truncate max-w-full">
                        {b.totalPaisa > 0 ? formatBdt(b.totalPaisa) : '৳0'}
                      </span>
                    )}
                    <div
                      className={`w-full ${
                        chartDays === 7 ? 'max-w-[44px]' : 'max-w-[18px]'
                      } h-28 bg-slate-100 rounded-md flex items-end overflow-hidden`}
                    >
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          b.totalPaisa > 0
                            ? isSelected
                              ? 'bg-teal-700'
                              : 'bg-teal-600 group-hover:bg-teal-700'
                            : 'bg-slate-200'
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] sm:text-[11px] text-slate-500 truncate max-w-full tabular-nums min-h-[16px]">
                      {chartDays === 7 ? b.label : show30DayLabel ? b.label : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 6. Two-Column Area (stacked on mobile, distinct list styling) */}
      <section
        className="grid grid-cols-1 lg:grid-cols-2 gap-5"
        data-testid="dashboard-recent-lists"
      >
        {/* সাম্প্রতিক মার্চেন্ট (Permission-gated: merchants.view) */}
        {recentLists.recentMerchants !== null && (
          <div
            className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col"
            data-testid="dashboard-recent-merchants"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-teal-700 shrink-0" />
                <h2 className="text-sm font-bold text-slate-900 truncate">সাম্প্রতিক মার্চেন্ট</h2>
              </div>
              {canNavigateToMerchants && (
                <button
                  type="button"
                  onClick={() => navigateTarget('accounts')}
                  className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-bold text-teal-700 hover:text-teal-800 shrink-0"
                >
                  সব দেখুন
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {recentLists.recentMerchants.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                এখনো কোনো মার্চেন্ট যোগ হয়নি
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentLists.recentMerchants.map((item) => {
                  const initial = (item.displayName || item.email || 'ম')
                    .trim()
                    .charAt(0)
                    .toUpperCase();
                  return (
                    <div
                      key={item.account.id}
                      className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0">
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                            {item.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.planName} · {item.joinedLabelBn}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${renderStatusChipClass(
                          item.evaluation.badgeTone
                        )}`}
                      >
                        {item.evaluation.labelBn}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* সাম্প্রতিক সাবস্ক্রিপশন কেনা (Permission-gated: platform_store.view or payments.view) */}
        {recentLists.recentSubscriptions !== null && (
          <div
            className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col"
            data-testid="dashboard-recent-subscriptions"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CreditCard className="w-4 h-4 text-indigo-700 shrink-0" />
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  সাম্প্রতিক সাবস্ক্রিপশন কেনা
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigateTarget(subscriptionsTargetTab)}
                className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-bold text-indigo-700 hover:text-indigo-800 shrink-0"
              >
                সব দেখুন
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentLists.recentSubscriptions.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                এখনো কোনো সাবস্ক্রিপশন পেমেন্ট হয়নি
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentLists.recentSubscriptions.map((sub) => (
                  <div
                    key={sub.sessionId}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {sub.merchantLabel}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {sub.planLabel} · {sub.timeLabelBn}
                      </div>
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-emerald-700 tabular-nums shrink-0">
                      {formatBdt(sub.amountPaisa)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* সাম্প্রতিক অ্যাক্টিভিটি (Timeline style) */}
        <div
          className={`bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden ${
            showTwoTopLists ? 'lg:col-span-2' : ''
          }`}
          data-testid="dashboard-recent-activity"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-4 h-4 text-slate-700 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900 truncate">সাম্প্রতিক অ্যাক্টিভিটি</h2>
            </div>
            <button
              type="button"
              onClick={() => navigateTarget('summary')}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-bold text-slate-700 hover:text-slate-900 shrink-0"
            >
              সব দেখুন
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentLists.recentActivities.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentLists.recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                    <span className="font-medium text-slate-800 break-words">
                      {act.actionLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 pl-4 sm:pl-0 shrink-0">
                    <span className="font-semibold text-slate-700">{act.actorLabel}</span>
                    <span>·</span>
                    <span className="tabular-nums">{act.timeLabelBn}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 7. Quick Actions Row */}
      {quickActions.length > 0 && (
        <section
          className="flex flex-wrap items-center gap-2.5"
          data-testid="dashboard-quick-actions"
        >
          {quickActions.map((qa) => (
            <button
              key={qa.id}
              type="button"
              data-testid={`dashboard-quick-action-${qa.id}`}
              onClick={() => navigateTarget(qa.targetTab)}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-colors"
            >
              <span className="text-teal-700">{quickActionIcon(qa.id)}</span>
              <span>{qa.labelBn}</span>
            </button>
          ))}
        </section>
      )}

      {/* 8. System Strip (One slim row) */}
      <section
        className="bg-white rounded-2xl border border-slate-200/80 px-4 sm:px-5 py-3 shadow-xs flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 text-xs"
        data-testid="dashboard-system-strip"
      >
        {/* Worker অবস্থা */}
        <div className="flex items-center gap-2 min-w-0">
          <Server className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="text-slate-500 font-medium">Worker অবস্থা:</span>
          {checkingHealth && !healthState ? (
            <span className="font-semibold text-slate-600">পরীক্ষা হচ্ছে...</span>
          ) : healthState?.ok ? (
            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              চালু
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-bold text-rose-700">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              সাড়া নেই
            </span>
          )}
          {healthState?.checkedAtMs && (
            <span className="text-[11px] text-slate-400 tabular-nums">
              ({formatShortTimeBn(healthState.checkedAtMs)})
            </span>
          )}
          <button
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={checkingHealth}
            data-testid="dashboard-worker-health-refresh"
            aria-label="Worker অবস্থা পুনরায় পরীক্ষা করুন"
            className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] p-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {/* বর্তমান App version */}
          <div className="flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="text-slate-500 font-medium">বর্তমান App version:</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {systemStrip.appVersionLabelBn}
            </span>
          </div>

          {/* মোট স্টোর */}
          <div className="flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="text-slate-500 font-medium">মোট স্টোর:</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {toBanglaDigits(systemStrip.totalStoresCount)}
            </span>
          </div>

          {/* সংযুক্ত ফোন */}
          <div className="flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="text-slate-500 font-medium">সংযুক্ত ফোন:</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {toBanglaDigits(systemStrip.onlineDevicesCount)}/
              {toBanglaDigits(systemStrip.totalActiveDevicesCount)}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
