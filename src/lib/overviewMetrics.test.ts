import test from 'node:test';
import assert from 'node:assert/strict';
import type { PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import {
  computeCombinedOverview,
  computeSingleStoreOverview,
  filterOwnMerchantStores,
  formatSuccessRateBn,
} from './overviewMetrics';
import {
  buildPrettyMerchantUrl,
  getStoreSlug,
  parseMerchantRouteUrl,
  resolveInitialStoreSelection,
} from './storeRouting';

const NOW_MS = new Date(2026, 11, 14, 15, 0, 0, 0).getTime(); // 2026-12-14 15:00 local
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function makeStore(
  overrides: Partial<PayStoreDoc> & { id: string; accountId: string; name: string }
): PayStoreDoc {
  return {
    nameEn: overrides.name,
    type: 'own',
    status: 'active',
    suspended: false,
    numbers: { bkash: '', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
    paymentAccounts: { bkash: [], nagad: [], rocket: [], upay: [] },
    uniquePaisa: false,
    sessionMinutes: 15,
    storeKeyHash: '',
    storeKeyLegacy: false,
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
    connectedWebsiteName: '',
    lastWebhookSuccessAtMs: null,
    webhookFailureCount: 0,
    logoUrl: '',
    logoDataUrl: '',
    websiteUrl: '',
    accentColor: '#0F766E',
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    createdAtMs: NOW_MS - 60 * DAY_MS,
    ...overrides,
  };
}

function makeSession(
  overrides: Partial<PaySessionDoc> & { id: string; accountId: string; storeId: string }
): PaySessionDoc {
  return {
    orderId: `ORD-${overrides.id}`,
    amountPaisa: 10000,
    payablePaisa: 10000,
    method: 'bkash',
    number: '01700000000',
    status: 'paid',
    trxId: `TRX_${overrides.id}`,
    sender: null,
    source: 'kenax',
    createdAtMs: NOW_MS - 2 * HOUR_MS,
    expiresAtMs: NOW_MS + 15 * 60 * 1000,
    paidAtMs: NOW_MS - 1 * HOUR_MS,
    isTest: false,
    ...overrides,
  };
}

function makeSms(
  overrides: Partial<PaySmsDoc> & { id: string; accountId: string }
): PaySmsDoc {
  return {
    storeId: null,
    receiverNumber: null,
    method: 'bkash',
    amountPaisa: 10000,
    sender: 'bKash',
    trxId: `TRX_SMS_${overrides.id}`,
    smsTimeMs: NOW_MS - HOUR_MS,
    receivedAtMs: NOW_MS - HOUR_MS,
    raw: 'You have received Tk 100.00',
    matchResult: 'matched',
    matched: true,
    dismissed: false,
    sessionId: null,
    simulated: false,
    ...overrides,
  };
}

const OWNER_UID = 'merchant_owner_1';
const OTHER_UID = 'other_merchant_99';

const FOUR_OWN_STORES: PayStoreDoc[] = [
  makeStore({ id: 'st_1', accountId: OWNER_UID, name: 'SendX BD', webhookUrl: 'https://sendxbd.com/hook', lastWebhookSuccessAtMs: NOW_MS - 5000 }),
  makeStore({ id: 'st_2', accountId: OWNER_UID, name: 'Deshi Mart' }),
  makeStore({ id: 'st_3', accountId: OWNER_UID, name: 'Tech Hub BD' }),
  makeStore({ id: 'st_4', accountId: OWNER_UID, name: 'Book Corner' }),
];

const FOREIGN_STORE: PayStoreDoc = makeStore({
  id: 'st_foreign',
  accountId: OTHER_UID,
  name: 'Foreign Competitor Store',
});

const DATASET_SESSIONS: PaySessionDoc[] = [
  // Store 1 (SendX BD): today paid ৳500 + ৳250 = ৳750 (75000 paisa), 1 live waiting, 1 expired 3 days ago, 1 paid 15 days ago (৳1000), 1 paid 45 days ago (৳2000)
  makeSession({ id: 's1_today_1', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 50000, paidAtMs: NOW_MS - 2 * HOUR_MS, createdAtMs: NOW_MS - 2 * HOUR_MS }),
  makeSession({ id: 's1_today_2', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 25000, paidAtMs: NOW_MS - 1 * HOUR_MS, createdAtMs: NOW_MS - 1 * HOUR_MS }),
  makeSession({ id: 's1_live_1', accountId: OWNER_UID, storeId: 'st_1', status: 'waiting', payablePaisa: 30000, paidAtMs: null, createdAtMs: NOW_MS - 5 * 60 * 1000, expiresAtMs: NOW_MS + 10 * 60 * 1000 }),
  makeSession({ id: 's1_exp_3d', accountId: OWNER_UID, storeId: 'st_1', status: 'expired', payablePaisa: 40000, paidAtMs: null, createdAtMs: NOW_MS - 3 * DAY_MS, expiresAtMs: NOW_MS - 3 * DAY_MS + 1000 }),
  makeSession({ id: 's1_15d', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 100000, paidAtMs: NOW_MS - 15 * DAY_MS, createdAtMs: NOW_MS - 15 * DAY_MS }),
  makeSession({ id: 's1_45d', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 200000, paidAtMs: NOW_MS - 45 * DAY_MS, createdAtMs: NOW_MS - 45 * DAY_MS }),
  // Test session on store 1 — MUST be excluded from real totals
  makeSession({ id: 's1_test', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 999900, isTest: true, paidAtMs: NOW_MS - 1000 }),

  // Store 2 (Deshi Mart): today paid ৳300 (30000 paisa), 2 live waiting, 1 paid 4 days ago (৳400)
  makeSession({ id: 's2_today_1', accountId: OWNER_UID, storeId: 'st_2', payablePaisa: 30000, paidAtMs: NOW_MS - 3 * HOUR_MS, createdAtMs: NOW_MS - 3 * HOUR_MS }),
  makeSession({ id: 's2_live_1', accountId: OWNER_UID, storeId: 'st_2', status: 'waiting', payablePaisa: 12000, paidAtMs: null, createdAtMs: NOW_MS - 4 * 60 * 1000, expiresAtMs: NOW_MS + 11 * 60 * 1000 }),
  makeSession({ id: 's2_live_2', accountId: OWNER_UID, storeId: 'st_2', status: 'waiting', payablePaisa: 15000, paidAtMs: null, createdAtMs: NOW_MS - 2 * 60 * 1000, expiresAtMs: NOW_MS + 13 * 60 * 1000 }),
  makeSession({ id: 's2_4d', accountId: OWNER_UID, storeId: 'st_2', payablePaisa: 40000, paidAtMs: NOW_MS - 4 * DAY_MS, createdAtMs: NOW_MS - 4 * DAY_MS }),

  // Store 3 (Tech Hub BD): today paid ৳1200 (120000 paisa), 0 live waiting
  makeSession({ id: 's3_today_1', accountId: OWNER_UID, storeId: 'st_3', payablePaisa: 120000, paidAtMs: NOW_MS - 30 * 60 * 1000, createdAtMs: NOW_MS - 30 * 60 * 1000 }),

  // Store 4 (Book Corner): today paid ৳0, 1 live waiting, 1 paid 2 days ago (৳150)
  makeSession({ id: 's4_live_1', accountId: OWNER_UID, storeId: 'st_4', status: 'waiting', payablePaisa: 15000, paidAtMs: null, createdAtMs: NOW_MS - 60 * 1000, expiresAtMs: NOW_MS + 14 * 60 * 1000 }),
  makeSession({ id: 's4_2d', accountId: OWNER_UID, storeId: 'st_4', payablePaisa: 15000, paidAtMs: NOW_MS - 2 * DAY_MS, createdAtMs: NOW_MS - 2 * DAY_MS }),

  // Duplicate session id for Store 1 — MUST NOT double count
  makeSession({ id: 's1_today_1', accountId: OWNER_UID, storeId: 'st_1', payablePaisa: 50000, paidAtMs: NOW_MS - 2 * HOUR_MS, createdAtMs: NOW_MS - 2 * HOUR_MS }),

  // Other merchant's session — MUST NEVER appear anywhere
  makeSession({ id: 's_foreign_1', accountId: OTHER_UID, storeId: 'st_foreign', payablePaisa: 9990000, paidAtMs: NOW_MS - 1000 }),
  makeSession({ id: 's_foreign_spoof_store', accountId: OTHER_UID, storeId: 'st_1', payablePaisa: 8880000, paidAtMs: NOW_MS - 1000 }),
];

const DATASET_SMS: PaySmsDoc[] = [
  makeSms({ id: 'sms_1', accountId: OWNER_UID, storeId: 'st_1', receivedAtMs: NOW_MS - HOUR_MS }),
  makeSms({ id: 'sms_2', accountId: OWNER_UID, storeId: 'st_1', receivedAtMs: NOW_MS - 15 * DAY_MS }),
  makeSms({ id: 'sms_3', accountId: OWNER_UID, storeId: 'st_2', receivedAtMs: NOW_MS - 2 * DAY_MS }),
  makeSms({ id: 'sms_4', accountId: OWNER_UID, storeId: 'st_3', receivedAtMs: NOW_MS - 30 * 60 * 1000 }),
  // Simulated SMS — MUST be excluded
  makeSms({ id: 'sms_sim', accountId: OWNER_UID, storeId: 'st_1', simulated: true, receivedAtMs: NOW_MS - 1000 }),
  // Foreign merchant SMS — MUST NEVER appear
  makeSms({ id: 'sms_foreign', accountId: OTHER_UID, storeId: 'st_foreign', receivedAtMs: NOW_MS - 1000 }),
];

test('Verify #1: With 4 stores, combined today total, 7d total, and live sessions equal EXACT sum of the 4 per-store cards (zero double counting)', () => {
  const result = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: [...FOUR_OWN_STORES, FOREIGN_STORE],
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: '7d',
    nowMs: NOW_MS,
  });

  assert.equal(result.ownStores.length, 4);
  assert.equal(result.perStoreCards.length, 4);

  const sumTodayPaisa = result.perStoreCards.reduce((sum, c) => sum + c.metrics.todayTotalPaisa, 0);
  const sum7dPaisa = result.perStoreCards.reduce((sum, c) => sum + c.metrics.last7DaysTotalPaisa, 0);
  const sumLiveSessions = result.perStoreCards.reduce((sum, c) => sum + c.metrics.liveSessionsCount, 0);

  // Store 1: 75000, Store 2: 30000, Store 3: 120000, Store 4: 0 -> total = 225000 (৳2,250)
  assert.equal(result.perStoreCards[0].metrics.todayTotalPaisa, 75000);
  assert.equal(result.perStoreCards[1].metrics.todayTotalPaisa, 30000);
  assert.equal(result.perStoreCards[2].metrics.todayTotalPaisa, 120000);
  assert.equal(result.perStoreCards[3].metrics.todayTotalPaisa, 0);

  assert.equal(result.combined.todayTotalPaisa, sumTodayPaisa);
  assert.equal(result.combined.todayTotalPaisa, 225000);

  // 7-day total: 225000 (today) + 40000 (st_2 4d ago) + 15000 (st_4 2d ago) = 280000
  assert.equal(result.combined.last7DaysTotalPaisa, sum7dPaisa);
  assert.equal(result.combined.last7DaysTotalPaisa, 280000);
  assert.equal(result.combined.rangePaidPaisa, 280000);

  // Live sessions: 1 + 2 + 0 + 1 = 4
  assert.equal(result.combined.liveSessionsCount, sumLiveSessions);
  assert.equal(result.combined.liveSessionsCount, 4);

  // Chart buckets sum equals exact 7-day paid total
  const chartSum = result.chartBuckets.reduce((sum, b) => sum + b.totalPaisa, 0);
  assert.equal(chartSum, result.combined.rangePaidPaisa);
});

test('Verify #2: Clicking one store card opens single-store overview with ONLY that store data, pretty URL, and stays after refresh', () => {
  const sendxStore = FOUR_OWN_STORES[0];
  const single = computeSingleStoreOverview({
    store: sendxStore,
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    allVisibleStores: FOUR_OWN_STORES,
    dateRange: '7d',
    nowMs: NOW_MS,
  });

  // Only SendX BD's own metrics (not Deshi Mart, Tech Hub, Book Corner, or Foreign Store)
  assert.equal(single.metrics.todayTotalPaisa, 75000);
  assert.equal(single.metrics.last7DaysTotalPaisa, 75000);
  assert.equal(single.metrics.liveSessionsCount, 1);
  // In 7d window: 2 paid + 1 waiting + 1 expired = 4 sessions -> 2/4 = 50%
  assert.equal(single.metrics.successRatePct, 50);
  assert.equal(formatSuccessRateBn(single.metrics.successRatePct), '৫০%');
  // Real SMS for st_1 in 7d: only sms_1 (sms_2 is 15d ago, sms_sim is simulated)
  assert.equal(single.metrics.smsLogCount, 1);

  const prettyUrl = buildPrettyMerchantUrl({
    mode: 'store',
    storeSlug: getStoreSlug(sendxStore.id, FOUR_OWN_STORES),
    section: 'overview',
  });
  assert.equal(prettyUrl, '/store/sendx-bd/overview');

  // Refreshing /store/sendx-bd/overview stays on SendX BD
  const refreshed = resolveInitialStoreSelection({
    stores: FOUR_OWN_STORES,
    parsedUrl: parseMerchantRouteUrl(prettyUrl, ''),
    savedStoreId: sendxStore.id,
  });
  assert.equal(refreshed.mode, 'store');
  assert.equal(refreshed.selectedStoreId, sendxStore.id);
  assert.equal(refreshed.section, 'overview');
});

test('Verify #3: Switching back to সব স্টোর goes to /stores/overview and stays combined on refresh and root reopen', () => {
  const combinedUrl = buildPrettyMerchantUrl({ mode: 'all_stores' });
  assert.equal(combinedUrl, '/stores/overview');

  // Refresh on /stores/overview stays combined
  const refreshedCombined = resolveInitialStoreSelection({
    stores: FOUR_OWN_STORES,
    parsedUrl: parseMerchantRouteUrl(combinedUrl, ''),
    savedStoreId: null,
  });
  assert.equal(refreshedCombined.mode, 'all_stores');
  assert.equal(refreshedCombined.selectedStoreId, null);

  // Default landing for 2+ stores with no saved single store -> combined all-stores overview
  const defaultMulti = resolveInitialStoreSelection({
    stores: FOUR_OWN_STORES,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: null,
  });
  assert.equal(defaultMulti.mode, 'all_stores');

  // Default landing for 1 store -> that single store
  const defaultSingle = resolveInitialStoreSelection({
    stores: [FOUR_OWN_STORES[0]],
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: null,
  });
  assert.equal(defaultSingle.mode, 'store');
  assert.equal(defaultSingle.selectedStoreId, FOUR_OWN_STORES[0].id);
});

test('Verify #4: Date filter (today, 7d, 30d, all) updates both combined and single-store views accurately', () => {
  const combinedToday = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: FOUR_OWN_STORES,
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: 'today',
    nowMs: NOW_MS,
  });
  const combined7d = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: FOUR_OWN_STORES,
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: '7d',
    nowMs: NOW_MS,
  });
  const combined30d = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: FOUR_OWN_STORES,
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: '30d',
    nowMs: NOW_MS,
  });
  const combinedAll = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: FOUR_OWN_STORES,
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: 'all',
    nowMs: NOW_MS,
  });

  assert.equal(combinedToday.combined.rangePaidPaisa, 225000);
  assert.equal(combined7d.combined.rangePaidPaisa, 280000);
  assert.equal(combined30d.combined.rangePaidPaisa, 380000); // +100000 from s1_15d
  assert.equal(combinedAll.combined.rangePaidPaisa, 580000); // +200000 from s1_45d

  // SMS count responds to date filter on combined view
  assert.equal(combinedToday.combined.smsLogCount, 2); // sms_1, sms_4
  assert.equal(combined7d.combined.smsLogCount, 3); // + sms_3 (2d ago)
  assert.equal(combined30d.combined.smsLogCount, 4); // + sms_2 (15d ago)

  // Chart sums match exact window totals for today, 7d, and 30d
  assert.equal(
    combinedToday.chartBuckets.reduce((s, b) => s + b.totalPaisa, 0),
    combinedToday.combined.rangePaidPaisa
  );
  assert.equal(
    combined30d.chartBuckets.reduce((s, b) => s + b.totalPaisa, 0),
    combined30d.combined.rangePaidPaisa
  );

  // Date filter also updates single-store overview accurately
  const st1Today = computeSingleStoreOverview({
    store: FOUR_OWN_STORES[0],
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    allVisibleStores: FOUR_OWN_STORES,
    dateRange: 'today',
    nowMs: NOW_MS,
  });
  const st1_30d = computeSingleStoreOverview({
    store: FOUR_OWN_STORES[0],
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    allVisibleStores: FOUR_OWN_STORES,
    dateRange: '30d',
    nowMs: NOW_MS,
  });
  const st1All = computeSingleStoreOverview({
    store: FOUR_OWN_STORES[0],
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    allVisibleStores: FOUR_OWN_STORES,
    dateRange: 'all',
    nowMs: NOW_MS,
  });

  assert.equal(st1Today.metrics.rangePaidPaisa, 75000);
  assert.equal(st1_30d.metrics.rangePaidPaisa, 175000);
  assert.equal(st1All.metrics.rangePaidPaisa, 375000);
  assert.equal(st1Today.metrics.smsLogCount, 1);
  assert.equal(st1_30d.metrics.smsLogCount, 2);
});

test('Verify #5: Strict own-merchant isolation ensures no other merchant store, session, or SMS appears anywhere', () => {
  const ownOnly = filterOwnMerchantStores([...FOUR_OWN_STORES, FOREIGN_STORE], OWNER_UID);
  assert.equal(ownOnly.some((s) => s.id === FOREIGN_STORE.id), false);
  assert.equal(ownOnly.length, 4);

  // Fail-closed when ownerAccountId is missing
  assert.equal(filterOwnMerchantStores([...FOUR_OWN_STORES, FOREIGN_STORE], null).length, 0);

  const combined = computeCombinedOverview({
    ownerAccountId: OWNER_UID,
    stores: [...FOUR_OWN_STORES, FOREIGN_STORE],
    sessions: DATASET_SESSIONS,
    smsList: DATASET_SMS,
    dateRange: 'all',
    nowMs: NOW_MS,
  });

  // Neither foreign store nor foreign sessions (9990000 / 8880000) nor foreign SMS appear
  assert.equal(combined.perStoreCards.some((c) => c.store.id === FOREIGN_STORE.id), false);
  assert.equal(combined.combined.rangePaidPaisa, 580000);
  assert.equal(combined.combined.smsLogCount, 4);
});
