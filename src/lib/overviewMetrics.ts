import type { PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import {
  buildEnabledStoreNumberIndex,
  isActivePendingSession,
  isSimulatedOrTestSms,
  resolveSmsStoreId,
} from './merchantTruth';
import { filterMerchantVisibleStores } from './storeMappers';
import { BANGLA_MONTH_NAMES_AD, toBanglaDigits, type DailyPaidBucket } from './money';

export type OverviewDateRange = 'today' | '7d' | '30d' | 'all';

export const OVERVIEW_DATE_RANGE_OPTIONS: ReadonlyArray<{
  id: OverviewDateRange;
  labelBn: string;
}> = [
  { id: 'today', labelBn: 'আজ' },
  { id: '7d', labelBn: '৭ দিন' },
  { id: '30d', labelBn: '৩০ দিন' },
  { id: 'all', labelBn: 'সব সময়' },
];

export interface OverviewPeriodLabels {
  periodCardTitleBn: string;
  chartTitleBn: string;
  emptyChartTextBn: string;
}

export function getOverviewPeriodLabels(range: OverviewDateRange): OverviewPeriodLabels {
  switch (range) {
    case 'today':
      return {
        periodCardTitleBn: 'আজকের পরিশোধিত',
        chartTitleBn: 'আজকের পেমেন্ট',
        emptyChartTextBn: 'আজ এখনো কোনো পরিশোধিত পেমেন্ট নেই',
      };
    case '30d':
      return {
        periodCardTitleBn: '৩০ দিনের পেমেন্ট',
        chartTitleBn: 'গত ৩০ দিনের পেমেন্ট',
        emptyChartTextBn: 'গত ৩০ দিনে এখনো কোনো পরিশোধিত পেমেন্ট নেই',
      };
    case 'all':
      return {
        periodCardTitleBn: 'মোট পেমেন্ট',
        chartTitleBn: 'সর্বমোট পেমেন্ট (মাসিক)',
        emptyChartTextBn: 'এখনো কোনো পরিশোধিত পেমেন্ট নেই',
      };
    case '7d':
    default:
      return {
        periodCardTitleBn: '৭ দিনের পেমেন্ট',
        chartTitleBn: 'গত ৭ দিনের পেমেন্ট',
        emptyChartTextBn: 'গত ৭ দিনে এখনো কোনো পরিশোধিত পেমেন্ট নেই',
      };
  }
}

export interface DateRangeBounds {
  todayStartMs: number;
  todayEndMs: number;
  last7StartMs: number;
  rangeStartMs: number | null;
  rangeEndMs: number | null;
}

export function getOverviewDateRangeBounds(
  range: OverviewDateRange,
  nowMs: number
): DateRangeBounds {
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartMs = startOfToday.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const todayEndMs = todayStartMs + dayMs;
  const last7StartMs = todayStartMs - 6 * dayMs;

  if (range === 'today') {
    return {
      todayStartMs,
      todayEndMs,
      last7StartMs,
      rangeStartMs: todayStartMs,
      rangeEndMs: todayEndMs,
    };
  }
  if (range === '7d') {
    return {
      todayStartMs,
      todayEndMs,
      last7StartMs,
      rangeStartMs: last7StartMs,
      rangeEndMs: todayEndMs,
    };
  }
  if (range === '30d') {
    return {
      todayStartMs,
      todayEndMs,
      last7StartMs,
      rangeStartMs: todayStartMs - 29 * dayMs,
      rangeEndMs: todayEndMs,
    };
  }
  return {
    todayStartMs,
    todayEndMs,
    last7StartMs,
    rangeStartMs: null,
    rangeEndMs: null,
  };
}

function isWithinBounds(
  tsMs: number,
  startMs: number | null,
  endMs: number | null
): boolean {
  if (startMs !== null && tsMs < startMs) return false;
  if (endMs !== null && tsMs >= endMs) return false;
  return true;
}

/**
 * Strictly returns ONLY stores owned by `ownerAccountId` (excluding platform subscription stores
 * and deduplicating by store.id). Fail-closed when `ownerAccountId` is missing.
 */
export function filterOwnMerchantStores(
  stores: ReadonlyArray<PayStoreDoc>,
  ownerAccountId: string | null | undefined
): PayStoreDoc[] {
  const uid = (ownerAccountId || '').trim();
  if (!uid) return [];
  const visible = filterMerchantVisibleStores(stores);
  const seen = new Set<string>();
  const own: PayStoreDoc[] = [];
  for (const st of visible) {
    if (st.accountId !== uid) continue;
    if (seen.has(st.id)) continue;
    seen.add(st.id);
    own.push(st);
  }
  return own;
}

/**
 * Strictly filters & deduplicates real (non-test) sessions belonging ONLY to `ownStoreIds`
 * and `ownerAccountId`. Zero double counting, zero cross-merchant leakage.
 */
export function filterOwnScopedSessions(
  sessions: ReadonlyArray<PaySessionDoc>,
  ownStoreIds: ReadonlySet<string>,
  ownerAccountId: string | null | undefined
): PaySessionDoc[] {
  const uid = (ownerAccountId || '').trim();
  if (!uid || ownStoreIds.size === 0) return [];
  const seen = new Set<string>();
  const scoped: PaySessionDoc[] = [];
  for (const s of sessions) {
    if (s.isTest) continue;
    if (s.accountId !== uid) continue;
    if (!ownStoreIds.has(s.storeId)) continue;
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    scoped.push(s);
  }
  return scoped;
}

export interface OwnOverviewSmsPartition {
  byStoreId: Map<string, PaySmsDoc[]>;
  unattributedOwnSms: PaySmsDoc[];
  allOwnRealSms: PaySmsDoc[];
}

/**
 * Strictly filters real (non-simulated) SMS belonging ONLY to `ownerAccountId`,
 * deduplicates by `sms.id`, and attributes each SMS to at most one own store.
 */
export function partitionOwnOverviewSms(
  smsList: ReadonlyArray<PaySmsDoc>,
  ownStores: ReadonlyArray<PayStoreDoc>,
  ownSessions: ReadonlyArray<PaySessionDoc>,
  ownerAccountId: string | null | undefined
): OwnOverviewSmsPartition {
  const uid = (ownerAccountId || '').trim();
  const byStoreId = new Map<string, PaySmsDoc[]>();
  const unattributedOwnSms: PaySmsDoc[] = [];
  const allOwnRealSms: PaySmsDoc[] = [];

  if (!uid) {
    return { byStoreId, unattributedOwnSms, allOwnRealSms };
  }

  const ownStoreIds = new Set(ownStores.map((s) => s.id));
  for (const st of ownStores) {
    byStoreId.set(st.id, []);
  }

  const sessionsById = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  const sessionsByTrxId = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  for (const s of ownSessions) {
    sessionsById.set(s.id, s);
    const trx = (s.trxId || '').trim().toUpperCase();
    if (trx && !sessionsByTrxId.has(trx)) {
      sessionsByTrxId.set(trx, s);
    }
  }
  const enabledNumberIndex = buildEnabledStoreNumberIndex(ownStores);

  const seen = new Set<string>();
  for (const sms of smsList) {
    if (sms.accountId !== uid) continue;
    if (isSimulatedOrTestSms(sms)) continue;
    if (seen.has(sms.id)) continue;
    seen.add(sms.id);

    const resolvedStoreId = resolveSmsStoreId(
      sms,
      sessionsById,
      sessionsByTrxId,
      enabledNumberIndex
    );

    if (resolvedStoreId !== null) {
      if (!ownStoreIds.has(resolvedStoreId)) {
        // Strictly ignore SMS tied to non-owned/foreign stores
        continue;
      }
      byStoreId.get(resolvedStoreId)?.push(sms);
      allOwnRealSms.push(sms);
    } else {
      unattributedOwnSms.push(sms);
      allOwnRealSms.push(sms);
    }
  }

  return { byStoreId, unattributedOwnSms, allOwnRealSms };
}

export interface OverviewMetricsSummary {
  todayTotalPaisa: number;
  todayPaidCount: number;
  last7DaysTotalPaisa: number;
  rangePaidPaisa: number;
  rangePaidCount: number;
  rangeTotalSessions: number;
  successRatePct: number;
  liveSessionsCount: number;
  smsLogCount: number;
}

export function formatSuccessRateBn(ratePct: number): string {
  const safe = Number.isFinite(ratePct) ? Math.max(0, Math.min(100, ratePct)) : 0;
  const rounded = Number.isInteger(safe) ? String(safe) : safe.toFixed(1).replace(/\.0$/, '');
  return `${toBanglaDigits(rounded)}%`;
}

export function computeOverviewChartBuckets(
  scopedRealSessions: ReadonlyArray<PaySessionDoc>,
  range: OverviewDateRange,
  nowMs: number
): DailyPaidBucket[] {
  const bounds = getOverviewDateRangeBounds(range, nowMs);
  const dayMs = 24 * 60 * 60 * 1000;

  if (range === 'today') {
    const slotLabels = ['০০–০৪', '০৪–০৮', '০৮–১২', '১২–১৬', '১৬–২০', '২০–২৪'];
    const buckets: DailyPaidBucket[] = slotLabels.map((label, idx) => ({
      dateKey: `today-slot-${idx}`,
      label,
      totalPaisa: 0,
      count: 0,
    }));
    for (const s of scopedRealSessions) {
      if (s.isTest || s.status !== 'paid') continue;
      const paidMs = s.paidAtMs ?? s.createdAtMs;
      if (!isWithinBounds(paidMs, bounds.todayStartMs, bounds.todayEndMs)) continue;
      const hour = new Date(paidMs).getHours();
      const idx = Math.min(5, Math.max(0, Math.floor(hour / 4)));
      buckets[idx].totalPaisa += s.payablePaisa;
      buckets[idx].count += 1;
    }
    return buckets;
  }

  if (range === '7d') {
    const buckets: DailyPaidBucket[] = [];
    const byKey = new Map<string, DailyPaidBucket>();
    for (let offset = 6; offset >= 0; offset--) {
      const day = new Date(bounds.todayStartMs - offset * dayMs);
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const label = day.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
      const bucket: DailyPaidBucket = { dateKey: key, label, totalPaisa: 0, count: 0 };
      buckets.push(bucket);
      byKey.set(key, bucket);
    }
    for (const s of scopedRealSessions) {
      if (s.isTest || s.status !== 'paid') continue;
      const paidMs = s.paidAtMs ?? s.createdAtMs;
      const d = new Date(paidMs);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.totalPaisa += s.payablePaisa;
        bucket.count += 1;
      }
    }
    return buckets;
  }

  if (range === '30d') {
    // 6 clean 5-day buckets covering the exact 30 local calendar days [todayStart - 29d, todayEnd)
    const buckets: DailyPaidBucket[] = [];
    const windowStart = bounds.rangeStartMs ?? bounds.todayStartMs - 29 * dayMs;
    for (let i = 0; i < 6; i++) {
      const segStart = windowStart + i * 5 * dayMs;
      const segEndDay = new Date(segStart + 4 * dayMs);
      const segStartDay = new Date(segStart);
      const label = `${toBanglaDigits(segStartDay.getDate())}–${segEndDay.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })}`;
      buckets.push({
        dateKey: `30d-seg-${i}`,
        label,
        totalPaisa: 0,
        count: 0,
      });
    }
    for (const s of scopedRealSessions) {
      if (s.isTest || s.status !== 'paid') continue;
      const paidMs = s.paidAtMs ?? s.createdAtMs;
      if (!isWithinBounds(paidMs, windowStart, bounds.todayEndMs)) continue;
      const dayIndex = Math.floor((paidMs - windowStart) / dayMs);
      const bucketIdx = Math.min(5, Math.max(0, Math.floor(dayIndex / 5)));
      buckets[bucketIdx].totalPaisa += s.payablePaisa;
      buckets[bucketIdx].count += 1;
    }
    return buckets;
  }

  // 'all': 6 monthly buckets ending in current month
  const nowDate = new Date(nowMs);
  const buckets: DailyPaidBucket[] = [];
  const byMonthKey = new Map<string, DailyPaidBucket>();
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const monthMeta = BANGLA_MONTH_NAMES_AD.find((m) => m.value === d.getMonth() + 1);
    const label = monthMeta ? monthMeta.labelBn : key;
    const bucket: DailyPaidBucket = { dateKey: key, label, totalPaisa: 0, count: 0 };
    buckets.push(bucket);
    byMonthKey.set(key, bucket);
  }
  for (const s of scopedRealSessions) {
    if (s.isTest || s.status !== 'paid') continue;
    const paidMs = s.paidAtMs ?? s.createdAtMs;
    const d = new Date(paidMs);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = byMonthKey.get(key);
    if (bucket) {
      bucket.totalPaisa += s.payablePaisa;
      bucket.count += 1;
    }
  }
  return buckets;
}

export function computeStoreOverviewMetrics(input: {
  sessions: ReadonlyArray<PaySessionDoc>;
  realSms: ReadonlyArray<PaySmsDoc>;
  dateRange: OverviewDateRange;
  nowMs: number;
}): OverviewMetricsSummary {
  const { sessions, realSms, dateRange, nowMs } = input;
  const bounds = getOverviewDateRangeBounds(dateRange, nowMs);

  let todayTotalPaisa = 0;
  let todayPaidCount = 0;
  let last7DaysTotalPaisa = 0;
  let rangePaidPaisa = 0;
  let rangePaidCount = 0;
  let rangeTotalSessions = 0;
  let liveSessionsCount = 0;

  for (const s of sessions) {
    if (s.isTest) continue;
    const eventTimeMs = s.status === 'paid' ? (s.paidAtMs ?? s.createdAtMs) : s.createdAtMs;

    if (s.status === 'paid') {
      if (isWithinBounds(eventTimeMs, bounds.todayStartMs, bounds.todayEndMs)) {
        todayTotalPaisa += s.payablePaisa;
        todayPaidCount += 1;
      }
      if (isWithinBounds(eventTimeMs, bounds.last7StartMs, bounds.todayEndMs)) {
        last7DaysTotalPaisa += s.payablePaisa;
      }
      if (isWithinBounds(eventTimeMs, bounds.rangeStartMs, bounds.rangeEndMs)) {
        rangePaidPaisa += s.payablePaisa;
        rangePaidCount += 1;
        rangeTotalSessions += 1;
      }
    } else {
      if (isActivePendingSession(s, nowMs)) {
        liveSessionsCount += 1;
      }
      if (isWithinBounds(eventTimeMs, bounds.rangeStartMs, bounds.rangeEndMs)) {
        rangeTotalSessions += 1;
      }
    }
  }

  let smsLogCount = 0;
  for (const sms of realSms) {
    if (isSimulatedOrTestSms(sms)) continue;
    if (isWithinBounds(sms.receivedAtMs, bounds.rangeStartMs, bounds.rangeEndMs)) {
      smsLogCount += 1;
    }
  }

  const successRatePct =
    rangeTotalSessions > 0
      ? Math.round((rangePaidCount / rangeTotalSessions) * 1000) / 10
      : 0;

  return {
    todayTotalPaisa,
    todayPaidCount,
    last7DaysTotalPaisa,
    rangePaidPaisa,
    rangePaidCount,
    rangeTotalSessions,
    successRatePct,
    liveSessionsCount,
    smsLogCount,
  };
}

export interface PerStoreOverviewCardData {
  store: PayStoreDoc;
  metrics: OverviewMetricsSummary;
}

export interface CombinedOverviewResult {
  ownStores: PayStoreDoc[];
  perStoreCards: PerStoreOverviewCardData[];
  combined: OverviewMetricsSummary;
  chartBuckets: DailyPaidBucket[];
}

/**
 * Computes combined "সব স্টোর" overview metrics across ONLY `ownerAccountId`'s own stores.
 * Guarantees by construction:
 * - combined.todayTotalPaisa === sum(perStoreCards.todayTotalPaisa)
 * - combined.last7DaysTotalPaisa === sum(perStoreCards.last7DaysTotalPaisa)
 * - combined.rangePaidPaisa === sum(perStoreCards.rangePaidPaisa)
 * - combined.liveSessionsCount === sum(perStoreCards.liveSessionsCount)
 * - Zero double counting, zero other merchant data.
 */
export function computeCombinedOverview(input: {
  ownerAccountId: string | null | undefined;
  stores: ReadonlyArray<PayStoreDoc>;
  sessions: ReadonlyArray<PaySessionDoc>;
  smsList: ReadonlyArray<PaySmsDoc>;
  dateRange: OverviewDateRange;
  nowMs: number;
}): CombinedOverviewResult {
  const { ownerAccountId, stores, sessions, smsList, dateRange, nowMs } = input;
  const ownStores = filterOwnMerchantStores(stores, ownerAccountId);
  const ownStoreIds = new Set(ownStores.map((s) => s.id));
  const ownSessions = filterOwnScopedSessions(sessions, ownStoreIds, ownerAccountId);
  const smsPartition = partitionOwnOverviewSms(smsList, ownStores, ownSessions, ownerAccountId);

  const sessionsByStoreId = new Map<string, PaySessionDoc[]>();
  for (const st of ownStores) {
    sessionsByStoreId.set(st.id, []);
  }
  for (const s of ownSessions) {
    sessionsByStoreId.get(s.storeId)?.push(s);
  }

  const perStoreCards: PerStoreOverviewCardData[] = ownStores.map((store) => ({
    store,
    metrics: computeStoreOverviewMetrics({
      sessions: sessionsByStoreId.get(store.id) || [],
      realSms: smsPartition.byStoreId.get(store.id) || [],
      dateRange,
      nowMs,
    }),
  }));

  let todayTotalPaisa = 0;
  let todayPaidCount = 0;
  let last7DaysTotalPaisa = 0;
  let rangePaidPaisa = 0;
  let rangePaidCount = 0;
  let rangeTotalSessions = 0;
  let liveSessionsCount = 0;

  for (const card of perStoreCards) {
    todayTotalPaisa += card.metrics.todayTotalPaisa;
    todayPaidCount += card.metrics.todayPaidCount;
    last7DaysTotalPaisa += card.metrics.last7DaysTotalPaisa;
    rangePaidPaisa += card.metrics.rangePaidPaisa;
    rangePaidCount += card.metrics.rangePaidCount;
    rangeTotalSessions += card.metrics.rangeTotalSessions;
    liveSessionsCount += card.metrics.liveSessionsCount;
  }

  const bounds = getOverviewDateRangeBounds(dateRange, nowMs);
  let smsLogCount = 0;
  for (const sms of smsPartition.allOwnRealSms) {
    if (isWithinBounds(sms.receivedAtMs, bounds.rangeStartMs, bounds.rangeEndMs)) {
      smsLogCount += 1;
    }
  }

  const successRatePct =
    rangeTotalSessions > 0
      ? Math.round((rangePaidCount / rangeTotalSessions) * 1000) / 10
      : 0;

  const chartBuckets = computeOverviewChartBuckets(ownSessions, dateRange, nowMs);

  return {
    ownStores,
    perStoreCards,
    combined: {
      todayTotalPaisa,
      todayPaidCount,
      last7DaysTotalPaisa,
      rangePaidPaisa,
      rangePaidCount,
      rangeTotalSessions,
      successRatePct,
      liveSessionsCount,
      smsLogCount,
    },
    chartBuckets,
  };
}

export interface SingleStoreOverviewResult {
  metrics: OverviewMetricsSummary;
  chartBuckets: DailyPaidBucket[];
  scopedSessions: PaySessionDoc[];
}

/**
 * Computes single-store overview metrics strictly scoped to ONE store owned by or accessible to the merchant.
 */
export function computeSingleStoreOverview(input: {
  store: PayStoreDoc;
  sessions: ReadonlyArray<PaySessionDoc>;
  smsList: ReadonlyArray<PaySmsDoc>;
  allVisibleStores: ReadonlyArray<PayStoreDoc>;
  dateRange: OverviewDateRange;
  nowMs: number;
}): SingleStoreOverviewResult {
  const { store, sessions, smsList, allVisibleStores, dateRange, nowMs } = input;
  const seenSessions = new Set<string>();
  const scopedSessions: PaySessionDoc[] = [];
  for (const s of sessions) {
    if (s.isTest) continue;
    if (s.storeId !== store.id) continue;
    if (s.accountId !== store.accountId) continue;
    if (seenSessions.has(s.id)) continue;
    seenSessions.add(s.id);
    scopedSessions.push(s);
  }

  const sessionsById = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  const sessionsByTrxId = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  for (const s of scopedSessions) {
    sessionsById.set(s.id, s);
    const trx = (s.trxId || '').trim().toUpperCase();
    if (trx && !sessionsByTrxId.has(trx)) {
      sessionsByTrxId.set(trx, s);
    }
  }
  const enabledNumberIndex = buildEnabledStoreNumberIndex(allVisibleStores);

  const seenSms = new Set<string>();
  const storeRealSms: PaySmsDoc[] = [];
  for (const sms of smsList) {
    if (sms.accountId !== store.accountId) continue;
    if (isSimulatedOrTestSms(sms)) continue;
    if (seenSms.has(sms.id)) continue;
    seenSms.add(sms.id);
    const resolvedStoreId = resolveSmsStoreId(
      sms,
      sessionsById,
      sessionsByTrxId,
      enabledNumberIndex
    );
    if (resolvedStoreId === store.id) {
      storeRealSms.push(sms);
    }
  }

  const metrics = computeStoreOverviewMetrics({
    sessions: scopedSessions,
    realSms: storeRealSms,
    dateRange,
    nowMs,
  });
  const chartBuckets = computeOverviewChartBuckets(scopedSessions, dateRange, nowMs);

  return {
    metrics,
    chartBuckets,
    scopedSessions,
  };
}
