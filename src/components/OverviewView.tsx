import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  Circle,
  MessageSquareText,
  Percent,
  Smartphone,
  Store,
  Wallet,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import {
  computeCombinedOverview,
  computeSingleStoreOverview,
  formatSuccessRateBn,
  getOverviewPeriodLabels,
  OVERVIEW_DATE_RANGE_OPTIONS,
  type OverviewDateRange,
} from '../lib/overviewMetrics';
import {
  computeSetupChecklist,
  evaluateDeviceFreshness,
} from '../lib/platformLogic';
import { resolveStoreConnectionStatus } from '../lib/webhookConnection';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { StoreConnectionBadge } from './WalletBadge';

export type OverviewTargetTab =
  | 'sessions'
  | 'unmatched_sms'
  | 'sms'
  | 'store_settings'
  | 'my_stores'
  | 'device'
  | 'download_app'
  | 'api_docs';

interface OverviewViewProps {
  onNavigate: (tab: OverviewTargetTab) => void;
  onStartTestVerification?: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  onNavigate,
  onStartTestVerification,
}) => {
  const {
    account,
    accessibleStores,
    ownedStores,
    storesLoaded,
    selectedStore,
    isAllStoresOverview,
    setSelectedStoreId,
    accountSessions,
    storeSessions,
    smsList,
    devices,
    dataLoading,
    selectedStorePermissions,
    markStoreLiveManually,
  } = usePayVerify();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dateRange, setDateRange] = useState<OverviewDateRange>('7d');
  const [markingLive, setMarkingLive] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const isLoadingOverview = dataLoading || !storesLoaded;
  const showingAllStores = isAllStoresOverview && accessibleStores.length > 1;
  const ownerAccountId = account?.id ?? null;

  const combinedOverview = useMemo(
    () =>
      computeCombinedOverview({
        ownerAccountId,
        stores: ownedStores,
        sessions: accountSessions,
        smsList,
        dateRange,
        nowMs,
      }),
    [ownerAccountId, ownedStores, accountSessions, smsList, dateRange, nowMs]
  );

  const singleOverview = useMemo(() => {
    if (!selectedStore) return null;
    return computeSingleStoreOverview({
      store: selectedStore,
      sessions: accountSessions,
      smsList,
      allVisibleStores: accessibleStores,
      dateRange,
      nowMs,
    });
  }, [selectedStore, accountSessions, smsList, accessibleStores, dateRange, nowMs]);

  const metrics = showingAllStores
    ? combinedOverview.combined
    : (singleOverview?.metrics ?? {
        todayTotalPaisa: 0,
        todayPaidCount: 0,
        last7DaysTotalPaisa: 0,
        rangePaidPaisa: 0,
        rangePaidCount: 0,
        rangeTotalSessions: 0,
        successRatePct: 0,
        liveSessionsCount: 0,
        smsLogCount: 0,
      });

  const chartBuckets = showingAllStores
    ? combinedOverview.chartBuckets
    : (singleOverview?.chartBuckets ?? []);

  const maxBucketPaisa = useMemo(
    () => chartBuckets.reduce((max, b) => (b.totalPaisa > max ? b.totalPaisa : max), 0),
    [chartBuckets]
  );

  const chartTotalPaisa = metrics.rangePaidPaisa;
  const periodLabels = useMemo(() => getOverviewPeriodLabels(dateRange), [dateRange]);

  const activeDevices = useMemo(() => devices.filter((d) => d.active), [devices]);
  const latestDevice = useMemo(() => {
    if (activeDevices.length === 0) return null;
    return [...activeDevices].sort((a, b) => (b.lastSeenAtMs ?? 0) - (a.lastSeenAtMs ?? 0))[0];
  }, [activeDevices]);

  const deviceFreshness = useMemo(
    () => evaluateDeviceFreshness(latestDevice?.lastSeenAtMs ?? null, nowMs),
    [latestDevice, nowMs]
  );

  const checklist = useMemo(
    () => computeSetupChecklist(selectedStore, devices, storeSessions),
    [selectedStore, devices, storeSessions]
  );

  const hasConfirmedTest = useMemo(
    () =>
      storeSessions.some(
        (s) =>
          s.status === 'paid' ||
          s.testResult === 'verified' ||
          s.testResult === 'verified_simulated'
      ),
    [storeSessions]
  );

  const handleMarkLive = async () => {
    if (!selectedStore) return;
    setMarkingLive(true);
    try {
      await markStoreLiveManually(selectedStore.id);
    } finally {
      setMarkingLive(false);
    }
  };

  if (isLoadingOverview) {
    return (
      <div className="space-y-6" data-testid="overview-loading-state">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="h-8 w-44 rounded-xl bg-slate-200/80 animate-pulse" />
          <div className="h-9 w-64 rounded-xl bg-slate-200/80 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3"
            >
              <div className="h-4 w-24 rounded bg-slate-200/80 animate-pulse" />
              <div className="h-7 w-28 rounded bg-slate-200/80 animate-pulse" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="h-56 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs animate-pulse" />
          <div className="lg:col-span-2 h-56 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid={showingAllStores ? 'combined-overview' : 'single-store-overview'}>
      {/* Header Row: Store/Combined Title + Date Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {!showingAllStores && selectedStore && (
            <StoreBrandAvatar
              name={selectedStore.name}
              nameEn={selectedStore.nameEn}
              logoDataUrl={selectedStore.logoDataUrl}
              logoUrl={selectedStore.logoUrl}
              size="sm"
            />
          )}
          <h1
            className="text-xl sm:text-[22px] font-bold text-[#0F172A] tracking-tight truncate"
            data-testid="overview-page-title"
          >
            {showingAllStores
              ? 'সব স্টোর'
              : selectedStore
                ? selectedStore.name
                : 'ওভারভিউ'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(showingAllStores || selectedStore) && (
            <div
              role="group"
              aria-label="তারিখ ফিল্টার"
              data-testid="overview-date-filter"
              className="inline-flex items-center rounded-xl bg-white border border-slate-200 p-1"
            >
              {OVERVIEW_DATE_RANGE_OPTIONS.map((opt) => {
                const active = dateRange === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`overview-range-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setDateRange(opt.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#0F766E] text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {opt.labelBn}
                  </button>
                );
              })}
            </div>
          )}

          {!selectedStore && !showingAllStores && (
            <button
              type="button"
              onClick={() => onNavigate('my_stores')}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#115E59] transition-colors"
            >
              <Store className="w-4 h-4" />
              প্রথম স্টোর তৈরি করুন
            </button>
          )}
        </div>
      </div>

      {/* 5 Live Stat Cards (2-col on mobile, 4-5 on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
        <div
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5"
          data-testid="overview-stat-today"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">আজকের পেমেন্ট</span>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums truncate">
            {formatBdt(metrics.todayTotalPaisa)}
          </div>
        </div>

        <div
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5"
          data-testid="overview-stat-period"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">
              {periodLabels.periodCardTitleBn}
            </span>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <CalendarRange className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums truncate">
            {formatBdt(metrics.rangePaidPaisa)}
          </div>
        </div>

        <div
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5"
          data-testid="overview-stat-success-rate"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">সফলতার হার</span>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Percent className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatSuccessRateBn(metrics.successRatePct)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('sessions')}
          data-testid="overview-stat-live-sessions"
          className="text-left bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-amber-300 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">লাইভ সেশন</span>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-50 text-[#B45309] flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2.5 sm:mt-3 flex items-baseline justify-between">
            <span className="text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
              {metrics.liveSessionsCount.toLocaleString('bn-BD')}
            </span>
            <ArrowUpRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sms')}
          data-testid="overview-stat-sms-count"
          className="col-span-2 lg:col-span-1 text-left bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">SMS লগ সংখ্যা</span>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2.5 sm:mt-3 flex items-baseline justify-between">
            <span className="text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
              {metrics.smsLogCount.toLocaleString('bn-BD')}
            </span>
            <ArrowUpRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>
      </div>

      {/* Combined View: Per-Store Breakdown Cards (full-width tappable rows on mobile, grid on desktop) */}
      {showingAllStores && combinedOverview.perStoreCards.length > 0 && (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          data-testid="all-stores-overview-grid"
        >
          {combinedOverview.perStoreCards.map(({ store: st, metrics: stMetrics }) => {
            const connectionStatus = resolveStoreConnectionStatus(st, accountSessions);
            return (
              <button
                key={st.id}
                type="button"
                data-testid={`all-stores-card-${st.id}`}
                onClick={() => setSelectedStoreId(st.id, { section: 'overview' })}
                className="w-full text-left bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs hover:border-teal-300 transition-colors space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <StoreBrandAvatar
                      name={st.name}
                      nameEn={st.nameEn}
                      logoDataUrl={st.logoDataUrl}
                      logoUrl={st.logoUrl}
                      size="sm"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {st.name}
                      </div>
                      <StoreConnectionBadge
                        status={connectionStatus}
                        compact
                        testId={`all-stores-card-badge-${st.id}`}
                      />
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">আজকের মোট</div>
                    <div
                      className="text-base font-bold text-teal-700 tabular-nums mt-0.5 truncate"
                      data-testid={`all-stores-card-today-${st.id}`}
                    >
                      {formatBdt(stMetrics.todayTotalPaisa)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">লাইভ সেশন</div>
                    <div
                      className="text-base font-bold text-slate-900 tabular-nums mt-0.5"
                      data-testid={`all-stores-card-live-${st.id}`}
                    >
                      {stMetrics.liveSessionsCount.toLocaleString('bn-BD')}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Setup Checklist — shown consistently on every single store's Overview */}
      {!showingAllStores && selectedStore && (
        <div
          className={`bg-white rounded-2xl border p-5 shadow-xs space-y-4 ${
            checklist.allDone ? 'border-emerald-200/80' : 'border-teal-200/80'
          }`}
          data-testid="setup-checklist-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">সেটআপ চেকলিস্ট</h2>
            <span
              data-testid="setup-checklist-progress"
              className={`text-xs font-semibold px-2.5 py-1 rounded-md border tabular-nums ${
                checklist.allDone
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                  : 'text-teal-800 bg-teal-50 border-teal-200'
              }`}
            >
              {`${checklist.completedCount.toLocaleString('bn-BD')} / ${checklist.totalCount.toLocaleString('bn-BD')} সম্পন্ন`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {checklist.steps.map((step) => (
              <div
                key={step.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${
                  step.done
                    ? 'bg-emerald-50/60 border-emerald-200'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-sm font-semibold leading-snug ${
                      step.done ? 'text-emerald-900' : 'text-slate-800'
                    }`}
                  >
                    {step.labelBn}
                  </span>
                </div>

                {!step.done && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {step.id === 'test_payment' && onStartTestVerification ? (
                      <button
                        type="button"
                        onClick={onStartTestVerification}
                        data-testid="checklist-test-verify-btn"
                        className="text-xs font-bold text-[#B45309] hover:text-amber-900 inline-flex items-center gap-1"
                      >
                        <span>{step.actionLabelBn}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate(step.targetTab)}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1"
                      >
                        <span>{step.actionLabelBn}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                    {step.id === 'live' &&
                      hasConfirmedTest &&
                      selectedStorePermissions.canEditSettings && (
                        <button
                          type="button"
                          disabled={markingLive}
                          onClick={() => void handleMarkLive()}
                          className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50"
                        >
                          {markingLive ? '...' : 'সম্পন্ন চিহ্নিত করুন'}
                        </button>
                      )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Device Status + Date-Filtered Paid Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Device Status Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">ফোন সংযোগের অবস্থা</h2>
              {latestDevice ? (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    deviceFreshness.status === 'fresh'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      deviceFreshness.status === 'fresh' ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  {deviceFreshness.labelBn}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border bg-slate-100 text-slate-600 border-slate-200">
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  সংযুক্ত নয়
                </span>
              )}
            </div>

            <div className="mt-5 flex items-center gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  latestDevice && deviceFreshness.status === 'fresh'
                    ? 'bg-teal-100 text-teal-700'
                    : 'bg-slate-200/80 text-slate-500'
                }`}
              >
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {latestDevice ? latestDevice.name : 'কোনো ফোন যুক্ত নেই'}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  শেষ যোগাযোগ: {formatBanglaDateTime(latestDevice?.lastSeenAtMs ?? null)}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('device')}
            className="w-full py-2.5 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            ফোন সংযোগ পরিচালনা করুন
          </button>
        </div>

        {/* Date-Filtered Paid Bar Chart */}
        <div
          className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs"
          data-testid="overview-payment-chart"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h2 className="text-base font-bold text-slate-900">{periodLabels.chartTitleBn}</h2>
            <span className="text-sm font-semibold text-teal-700 tabular-nums">
              মোট: {formatBdt(chartTotalPaisa)}
            </span>
          </div>

          {chartTotalPaisa === 0 ? (
            <div className="h-44 rounded-xl bg-slate-50/80 border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-medium text-slate-600">
                {periodLabels.emptyChartTextBn}
              </p>
            </div>
          ) : (
            <div className="h-48 flex items-end justify-between gap-2 sm:gap-4 pt-6">
              {chartBuckets.map((bucket) => {
                const ratio = maxBucketPaisa > 0 ? bucket.totalPaisa / maxBucketPaisa : 0;
                const heightPct = bucket.totalPaisa > 0 ? Math.max(10, Math.round(ratio * 100)) : 3;
                return (
                  <div
                    key={bucket.dateKey}
                    className="flex-1 flex flex-col items-center gap-2 min-w-0 h-full justify-end"
                  >
                    <div className="text-[11px] font-semibold text-slate-600 tabular-nums truncate max-w-full">
                      {bucket.totalPaisa > 0 ? formatBdt(bucket.totalPaisa) : '৳0'}
                    </div>
                    <div className="w-full max-w-[42px] h-28 bg-slate-100 rounded-lg flex items-end overflow-hidden">
                      <div
                        className={`w-full rounded-t-lg transition-all duration-300 ${
                          bucket.totalPaisa > 0 ? 'bg-[#0F766E]' : 'bg-slate-200'
                        }`}
                        style={{ height: `${heightPct}%` }}
                        title={`${bucket.label}: ${formatBdt(bucket.totalPaisa)} (${bucket.count})`}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 truncate max-w-full">
                      {bucket.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
