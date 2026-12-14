import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminDashboardAttention,
  computeAdminDashboardMerchants,
  computeAdminDashboardMoney,
  computeDashboardRecentLists,
  computeIncomeSeries,
  computePermittedQuickActions,
  computeSystemStripMetrics,
  formatDeltaBadgeBn,
  isDashboardAreaPermitted,
  readAdminAreaFromSearch,
  resolveDefaultAdminTab,
} from './adminDashboard';
import { buildSeededPlans } from './planEngine';
import {
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  SEEDED_PLAN_IDS,
  type AppReleaseDoc,
  type PayAccountDoc,
  type PayActivityDoc,
  type PayDeviceDoc,
  type PayPlatformConfig,
  type PaySessionDoc,
  type PaySmsDoc,
  type PayStoreDoc,
  type PaySubscriptionPurchaseDoc,
  type StaffActionKey,
  type StaffAreaKey,
} from '../types/payment';
import {
  checkAdminPermission,
  makeEmptyStaffRuleMatrix,
  toggleStaffRuleSwitch,
} from './staffRoles';
import { pingWorkerHealth } from './workerClient';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW_MS = new Date(2026, 11, 14, 15, 0, 0, 0).getTime(); // Dec 14, 2026 15:00 local

function makeAccount(overrides: Partial<PayAccountDoc> & { id: string }): PayAccountDoc {
  return {
    email: `${overrides.id}@example.com`,
    displayName: overrides.id,
    isSuperAdmin: false,
    planStatus: 'active',
    planTier: 'basic',
    planId: SEEDED_PLAN_IDS.starter,
    trialEndsAtMs: NOW_MS + 14 * DAY_MS,
    paidUntilMs: NOW_MS + 30 * DAY_MS,
    dailySessionCap: 100,
    dailySessionCapOverride: null,
    storeLimitOverride: null,
    ownedAddons: [],
    lastChangelogReadAtMs: null,
    tokensRevokedAtMs: null,
    createdAtMs: NOW_MS - 5 * DAY_MS,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PaySessionDoc> & { id: string }): PaySessionDoc {
  return {
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
    orderId: `ORD-${overrides.id}`,
    method: 'bkash',
    number: '01887713212',
    amountPaisa: 50000,
    payablePaisa: 50000,
    status: 'paid',
    trxId: `TRX-${overrides.id}`,
    sender: '01700000000',
    createdAtMs: NOW_MS - 60_000,
    expiresAtMs: NOW_MS + 15 * 60_000,
    paidAtMs: NOW_MS - 30_000,
    source: 'kenax',
    ...overrides,
  };
}

function makeStore(overrides: Partial<PayStoreDoc> & { id: string }): PayStoreDoc {
  return {
    accountId: 'acc_1',
    name: `Store ${overrides.id}`,
    type: 'own',
    numbers: { bkash: '', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
    uniquePaisa: true,
    sessionMinutes: 15,
    storeKeyHash: 'hash',
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
    logoUrl: '',
    accentColor: '#0F766E',
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    createdAtMs: NOW_MS - 2 * DAY_MS,
    ...overrides,
  };
}

function makeDevice(overrides: Partial<PayDeviceDoc> & { id: string }): PayDeviceDoc {
  return {
    accountId: 'acc_1',
    name: `Phone ${overrides.id}`,
    keyHash: 'h',
    createdAtMs: NOW_MS - DAY_MS,
    lastSeenAtMs: NOW_MS - 60_000,
    active: true,
    ...overrides,
  };
}

function makeStaffCanAdmin(rules: ReturnType<typeof makeEmptyStaffRuleMatrix>) {
  return (area: StaffAreaKey, action: StaffActionKey) =>
    checkAdminPermission(
      false,
      {
        id: 'staff_1',
        name: 'Staff',
        email: 'staff@payverify.app',
        phone: '01700000000',
        roleId: 'role_1',
        roleName: 'Staff',
        hasCustomOverride: false,
        overrideRules: null,
        effectiveRules: rules,
        status: 'active',
        mustChangePassword: false,
        lastLoginAtMs: NOW_MS,
        createdAtMs: NOW_MS - DAY_MS,
        updatedAtMs: NOW_MS,
      },
      area,
      action
    );
}

test('admin routing defaults to dashboard when no ?area= param and keeps existing deep links working', () => {
  assert.equal(readAdminAreaFromSearch(''), null);
  assert.equal(resolveDefaultAdminTab(readAdminAreaFromSearch(''), true), 'dashboard');
  assert.equal(resolveDefaultAdminTab(readAdminAreaFromSearch(''), false), 'dashboard');

  assert.equal(readAdminAreaFromSearch('?area=dashboard'), 'dashboard');
  assert.equal(readAdminAreaFromSearch('?area=summary'), 'summary');
  assert.equal(readAdminAreaFromSearch('?area=reports'), 'summary');
  assert.equal(readAdminAreaFromSearch('?area=accounts'), 'accounts');
  assert.equal(readAdminAreaFromSearch('?area=merchants'), 'accounts');
  assert.equal(readAdminAreaFromSearch('?area=platform_store'), 'platform_store');
  assert.equal(readAdminAreaFromSearch('?area=payments'), 'payments');
  assert.equal(readAdminAreaFromSearch('?area=purchases'), 'payments');

  // Super Admin keeps payments redirected to platform_store; staff keeps payments
  assert.equal(resolveDefaultAdminTab('payments', true), 'platform_store');
  assert.equal(resolveDefaultAdminTab('payments', false), 'payments');

  // Dashboard permission: Super Admin and reports.view staff only
  const reportsOnly = toggleStaffRuleSwitch(makeEmptyStaffRuleMatrix(), 'reports', 'view', true);
  const noReports = toggleStaffRuleSwitch(makeEmptyStaffRuleMatrix(), 'notifications', 'view', true);

  assert.equal(isDashboardAreaPermitted('dashboard', true, () => true), true);
  assert.equal(isDashboardAreaPermitted('dashboard', false, makeStaffCanAdmin(reportsOnly)), true);
  assert.equal(isDashboardAreaPermitted('dashboard', false, makeStaffCanAdmin(noReports)), false);
});

test('computeAdminDashboardMoney calculates today, month, count, success rate, deltas, and excludes test sessions', () => {
  const sessions: PaySessionDoc[] = [
    // Today: 2 paid (৳500 + ৳1,000), 1 failed, 1 test paid (must exclude!)
    makeSession({ id: 's1', payablePaisa: 50000, status: 'paid', createdAtMs: NOW_MS - 3600_000, paidAtMs: NOW_MS - 3500_000 }),
    makeSession({ id: 's2', payablePaisa: 100000, status: 'paid', createdAtMs: NOW_MS - 2000_000, paidAtMs: NOW_MS - 1900_000 }),
    makeSession({ id: 's3', payablePaisa: 30000, status: 'failed', createdAtMs: NOW_MS - 1000_000, paidAtMs: null }),
    makeSession({ id: 's_test', payablePaisa: 999900, status: 'paid', isTest: true, createdAtMs: NOW_MS - 500_000, paidAtMs: NOW_MS - 400_000 }),
    // Yesterday: 1 paid (৳1,000), 1 waiting -> 50%
    makeSession({ id: 's_y1', payablePaisa: 100000, status: 'paid', createdAtMs: NOW_MS - DAY_MS, paidAtMs: NOW_MS - DAY_MS }),
    makeSession({ id: 's_y2', payablePaisa: 50000, status: 'expired', createdAtMs: NOW_MS - DAY_MS - 1000, paidAtMs: null }),
    // Last month (Nov 15, 2026): 1 paid (৳2,000)
    makeSession({
      id: 's_lm',
      payablePaisa: 200000,
      status: 'paid',
      createdAtMs: new Date(2026, 10, 15, 12, 0, 0).getTime(),
      paidAtMs: new Date(2026, 10, 15, 12, 5, 0).getTime(),
    }),
  ];

  const m = computeAdminDashboardMoney(sessions, NOW_MS);
  assert.equal(m.todayIncomePaisa, 150000);
  assert.equal(m.yesterdayIncomePaisa, 100000);
  assert.equal(m.todayIncomeDeltaPct, 50);
  assert.equal(m.monthIncomePaisa, 250000);
  assert.equal(m.lastMonthIncomePaisa, 200000);
  assert.equal(m.monthIncomeDeltaPct, 25);
  assert.equal(m.todayPaidCount, 2);
  assert.equal(m.yesterdayPaidCount, 1);
  assert.equal(m.todayPaidCountDeltaPct, 100);
  // 2 paid out of 3 real sessions today = 67% vs 50% yesterday => +17%
  assert.equal(m.todaySuccessRatePct, 67);
  assert.equal(m.yesterdaySuccessRatePct, 50);
  assert.equal(m.successRateDeltaPct, 17);

  const badge = formatDeltaBadgeBn(m.todayIncomeDeltaPct, 'গতকালের চেয়ে');
  assert.equal(badge?.tone, 'positive');
  assert.ok(badge?.text.includes('▲ ৫০%'));

  // Zero sessions case gives null success rate (renders as "—")
  const emptyM = computeAdminDashboardMoney([], NOW_MS);
  assert.equal(emptyM.todaySuccessRatePct, null);
  assert.equal(emptyM.todayIncomeDeltaPct, null);
});

test('computeAdminDashboardMerchants classifies merchant statuses, expiring in 7 days, and plan distribution accurately', () => {
  const plans = buildSeededPlans(NOW_MS);
  const config: Pick<PayPlatformConfig, 'trialPlanId'> = {
    trialPlanId: SEEDED_PLAN_IDS.starter,
  };

  const accounts: PayAccountDoc[] = [
    makeAccount({ id: 'sa', isSuperAdmin: true }), // Excluded from merchant stats
    makeAccount({
      id: 'm_active_far',
      planStatus: 'active',
      planId: SEEDED_PLAN_IDS.standard,
      paidUntilMs: NOW_MS + 25 * DAY_MS,
    }),
    makeAccount({
      id: 'm_active_expiring',
      planStatus: 'active',
      planId: SEEDED_PLAN_IDS.vip,
      paidUntilMs: NOW_MS + 4 * DAY_MS,
    }),
    makeAccount({
      id: 'm_trial_expiring',
      planStatus: 'trial',
      planId: null,
      trialEndsAtMs: NOW_MS + 3 * DAY_MS,
      paidUntilMs: null,
    }),
    makeAccount({
      id: 'm_expired',
      planStatus: 'active',
      planId: SEEDED_PLAN_IDS.starter,
      paidUntilMs: NOW_MS - 10 * DAY_MS,
    }),
  ];

  const stats = computeAdminDashboardMerchants(accounts, plans, config, NOW_MS);
  assert.equal(stats.totalMerchants, 4);
  assert.equal(stats.activeSubscriptions, 2);
  assert.equal(stats.trialRunning, 1);
  assert.equal(stats.expiringIn7Days, 2); // m_active_expiring + m_trial_expiring
  assert.equal(stats.expiredCount, 1);

  const starterDist = stats.planDistribution.find((d) => d.planId === SEEDED_PLAN_IDS.starter);
  const stdDist = stats.planDistribution.find((d) => d.planId === SEEDED_PLAN_IDS.standard);
  const vipDist = stats.planDistribution.find((d) => d.planId === SEEDED_PLAN_IDS.vip);
  assert.equal(starterDist?.count, 2); // m_trial_expiring + m_expired
  assert.equal(stdDist?.count, 1);
  assert.equal(vipDist?.count, 1);
});

test('computeAdminDashboardAttention filters zero counts and strictly enforces per-area staff permissions', () => {
  const devices: PayDeviceDoc[] = [
    makeDevice({ id: 'd_stale', active: true, lastSeenAtMs: NOW_MS - 45 * 60_000 }),
    makeDevice({ id: 'd_fresh', active: true, lastSeenAtMs: NOW_MS - 5 * 60_000 }),
    makeDevice({ id: 'd_inactive', active: false, lastSeenAtMs: NOW_MS - 120 * 60_000 }),
  ];
  const stores: PayStoreDoc[] = [
    makeStore({
      id: 'st_fail',
      webhookUrl: 'https://shop.example.com/hook',
      lastWebhook: { ok: false, status: 500, at: NOW_MS - 10_000, url: 'https://shop.example.com/hook' },
      webhookFailureCount: 2,
    }),
    makeStore({
      id: 'st_ok',
      webhookUrl: 'https://good.example.com/hook',
      lastWebhook: { ok: true, status: 200, at: NOW_MS - 10_000, url: 'https://good.example.com/hook' },
    }),
  ];
  const platformStoreSessions: PaySessionDoc[] = [
    makeSession({ id: 'ps_wait', status: 'waiting', paidAtMs: null, expiresAtMs: NOW_MS + 600_000 }),
    makeSession({ id: 'ps_paid', status: 'paid' }),
  ];
  const subscriptionPurchases: PaySubscriptionPurchaseDoc[] = [
    {
      id: 'pur_unlinked',
      reference: 'REF1',
      planId: SEEDED_PLAN_IDS.standard,
      planName: 'স্ট্যান্ডার্ড',
      billingCycle: 'monthly',
      amountPaisa: 50000,
      method: 'bkash',
      buyerName: 'করিম',
      buyerPhone: '01711111111',
      sessionId: null,
      status: 'pending',
      trxId: null,
      claimedAccountId: null,
      claimedEmail: null,
      createdAtMs: NOW_MS - 10_000,
      paidAtMs: null,
      expiresAtMs: NOW_MS + 600_000,
      claimedAtMs: null,
    },
  ];
  const platformStoreSms: PaySmsDoc[] = [
    {
      id: 'sms_unmatched',
      accountId: PLATFORM_STORE_ACCOUNT_ID,
      storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
      method: 'bkash',
      amountPaisa: 50000,
      sender: '01722222222',
      trxId: 'ABC123',
      smsTimeMs: NOW_MS - 5000,
      receivedAtMs: NOW_MS - 5000,
      raw: 'raw',
      matchResult: 'unmatched',
      matched: false,
      sessionId: null,
    },
  ];

  const superAlerts = computeAdminDashboardAttention({
    isSuperAdmin: true,
    canAdmin: () => true,
    devices,
    stores,
    platformStoreSessions,
    subscriptionPurchases,
    platformStoreSms,
    unreadNotificationsCount: 3,
    nowMs: NOW_MS,
  });

  assert.deepEqual(
    superAlerts.map((a) => [a.id, a.count, a.targetTab]),
    [
      ['offline_phones', 1, 'stores'],
      ['pending_manual_approval', 2, 'platform_store'],
      ['unmatched_sms', 1, 'payments'],
      ['webhook_failed', 1, 'payments'],
      ['unread_notifications', 3, 'notifications'],
    ]
  );

  // Staff with reports.view ONLY sees zero target-tab alerts
  const reportsOnly = toggleStaffRuleSwitch(makeEmptyStaffRuleMatrix(), 'reports', 'view', true);
  const restrictedAlerts = computeAdminDashboardAttention({
    isSuperAdmin: false,
    canAdmin: makeStaffCanAdmin(reportsOnly),
    devices,
    stores,
    platformStoreSessions,
    subscriptionPurchases,
    platformStoreSms,
    unreadNotificationsCount: 3,
    nowMs: NOW_MS,
  });
  assert.equal(restrictedAlerts.length, 0);

  // Staff with stores.view sees ONLY offline_phones
  let storesStaff = toggleStaffRuleSwitch(reportsOnly, 'stores', 'view', true);
  storesStaff = toggleStaffRuleSwitch(storesStaff, 'notifications', 'view', true);
  const partialAlerts = computeAdminDashboardAttention({
    isSuperAdmin: false,
    canAdmin: makeStaffCanAdmin(storesStaff),
    devices,
    stores,
    platformStoreSessions,
    subscriptionPurchases,
    platformStoreSms,
    unreadNotificationsCount: 0, // Zero unread -> filtered out!
    nowMs: NOW_MS,
  });
  assert.deepEqual(
    partialAlerts.map((a) => a.id),
    ['offline_phones']
  );
});

test('computeIncomeSeries produces accurate 7-day and 30-day buckets with zero days as 0', () => {
  const sessions: PaySessionDoc[] = [
    makeSession({ id: 'today', payablePaisa: 50000, status: 'paid', paidAtMs: NOW_MS - 1000 }),
    makeSession({ id: 'd10', payablePaisa: 120000, status: 'paid', paidAtMs: NOW_MS - 10 * DAY_MS }),
    makeSession({ id: 'test', payablePaisa: 900000, status: 'paid', isTest: true, paidAtMs: NOW_MS }),
  ];

  const s7 = computeIncomeSeries(sessions, 7, NOW_MS);
  assert.equal(s7.buckets.length, 7);
  assert.equal(s7.totalPaisa, 50000);
  assert.equal(s7.totalCount, 1);
  assert.equal(s7.buckets[0].totalPaisa, 0);
  assert.equal(s7.buckets[6].totalPaisa, 50000);

  const s30 = computeIncomeSeries(sessions, 30, NOW_MS);
  assert.equal(s30.buckets.length, 30);
  assert.equal(s30.totalPaisa, 170000);
  assert.equal(s30.totalCount, 2);
});

test('recent lists and quick actions never expose merchant lists or actions without permission', () => {
  const plans = buildSeededPlans(NOW_MS);
  const config: PayPlatformConfig = {
    workerBaseUrl: 'https://worker.example.com',
    migratedFromSettingsMain: true,
    migratedStoreId: null,
    trialPlanId: SEEDED_PLAN_IDS.starter,
    subscriptionStoreId: PLATFORM_SUBSCRIPTION_STORE_ID,
    plansSeeded: true,
    brandLogoUrl: '',
    brandLogoDataUrl: '',
    supportWhatsApp: '',
    supportPhone: '',
    landing: {} as PayPlatformConfig['landing'],
    chatWidget: null,
    latestAppVersion: '2.1.0',
    latestAppVersionCode: 4,
    updatedAtMs: NOW_MS,
  };

  const accounts = [
    makeAccount({ id: 'a1', displayName: 'মার্চেন্ট ১' }),
    makeAccount({ id: 'a2', displayName: 'মার্চেন্ট ২', createdAtMs: NOW_MS - 1000 }),
  ];
  const sessions = [makeSession({ id: 'ps1', payablePaisa: 50000 })];
  const activities: PayActivityDoc[] = [
    {
      id: 'act_1',
      actorAccountId: 'admin',
      actorName: 'অ্যাডমিন',
      action: 'update',
      targetType: 'plan',
      targetId: 'p1',
      detail: 'প্ল্যান আপডেট',
      note: '',
      createdAtMs: NOW_MS - 5000,
    },
  ];

  let staffRules = toggleStaffRuleSwitch(makeEmptyStaffRuleMatrix(), 'reports', 'view', true);
  staffRules = toggleStaffRuleSwitch(staffRules, 'plans', 'view', true); // view only, no create!
  const staffCan = makeStaffCanAdmin(staffRules);

  const recentForStaff = computeDashboardRecentLists({
    isSuperAdmin: false,
    canAdmin: staffCan,
    accounts,
    plans,
    platformConfig: config,
    platformStoreSessions: sessions,
    subscriptionPurchases: [],
    activityLog: activities,
    nowMs: NOW_MS,
  });

  assert.equal(recentForStaff.recentMerchants, null);
  assert.equal(recentForStaff.recentSubscriptions, null);
  assert.equal(recentForStaff.recentActivities.length, 1);

  assert.deepEqual(computePermittedQuickActions(false, staffCan), []);

  const superActions = computePermittedQuickActions(true, () => true);
  assert.deepEqual(
    superActions.map((a) => a.id),
    ['create_plan', 'publish_app', 'send_notification', 'find_merchant']
  );

  const releases: AppReleaseDoc[] = [
    {
      id: 'rel_1',
      versionName: '2.2.0',
      versionCode: 5,
      apkUrl: 'https://github.com/org/repo/releases/download/v2.2.0/app.apk',
      storagePath: null,
      fileSize: 0,
      releaseNotes: 'Fix',
      mandatory: false,
      published: true,
      publishedAtMs: NOW_MS - 1000,
      downloadCount: 0,
      createdAtMs: NOW_MS - 2000,
      updatedAtMs: NOW_MS - 1000,
    },
  ];

  const strip = computeSystemStripMetrics({
    publishedAppRelease: releases[0],
    appReleases: releases,
    platformConfig: config,
    stores: [makeStore({ id: 's1' }), makeStore({ id: 's2' })],
    devices: [
      makeDevice({ id: 'd1', active: true, lastSeenAtMs: NOW_MS - 60_000 }),
      makeDevice({ id: 'd2', active: true, lastSeenAtMs: NOW_MS - 60 * 60_000 }),
    ],
    nowMs: NOW_MS,
  });
  assert.equal(strip.appVersionLabelBn, 'v2.2.0 (৫)');
  assert.equal(strip.totalStoresCount, 2);
  assert.equal(strip.onlineDevicesCount, 1);
  assert.equal(strip.totalActiveDevicesCount, 2);
});

test('pingWorkerHealth performs GET /health and handles ok, error, and unconfigured URLs cleanly', async () => {
  const unconf = await pingWorkerHealth('');
  assert.equal(unconf.configured, false);
  assert.equal(unconf.ok, false);

  let calledUrl = '';
  const okRes = await pingWorkerHealth('https://payverify.workers.dev/', async (input) => {
    calledUrl = String(input);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  assert.equal(calledUrl, 'https://payverify.workers.dev/health');
  assert.equal(okRes.configured, true);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, 200);

  const downRes = await pingWorkerHealth('https://payverify.workers.dev', async () => {
    throw new Error('network error');
  });
  assert.equal(downRes.configured, true);
  assert.equal(downRes.ok, false);
});
