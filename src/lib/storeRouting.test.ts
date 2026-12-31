import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_STORES_SWITCHER_VALUE,
  SELECTED_STORE_STORAGE_KEY,
  buildPrettyMerchantUrl,
  buildStoreSlugMap,
  clearPersistedSelectedStoreId,
  findStoreBySlug,
  getSelectedStoreStorageKey,
  getStoreSlug,
  parseMerchantRouteUrl,
  readPersistedSelectedStoreId,
  resolveInitialStoreSelection,
  writePersistedSelectedStoreId,
} from './storeRouting';
import { partitionSmsForAllStores, partitionSmsForStore } from './merchantTruth';
import type { PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import { resolveAppScreenMode, resolveRouteFromPath } from './portalSession';
import { resolveSupportWidgetMode } from './supportWidget';

const PAYVERIFY_SUB_STORE = {
  id: 'store_sub_0001',
  name: 'PayVerify Subscription',
  nameEn: 'PayVerify Subscription',
};

const SENDX_STORE = {
  id: 'store_b87236c9bb6d092a6b9c',
  name: 'SendX BD',
  nameEn: 'SendX BD',
};

const THIRD_STORE = {
  id: 'store_998877665544',
  name: 'Alpha Shop 24',
  nameEn: 'Alpha Shop 24',
};

function installMockLocalStorage() {
  const data = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
  (globalThis as unknown as { window?: { localStorage: Storage } }).window = {
    localStorage: mockStorage,
  };
  return data;
}

test('SELECTED_STORE_STORAGE_KEY matches exact required localStorage key', () => {
  assert.equal(SELECTED_STORE_STORAGE_KEY, 'payverify.selectedStoreId');
  assert.equal(ALL_STORES_SWITCHER_VALUE, '__all__');
});

test('buildStoreSlugMap derives lowercase English slugs and suffixes collisions deterministically', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE, THIRD_STORE];
  const slugs = buildStoreSlugMap(stores);
  assert.equal(slugs.get(PAYVERIFY_SUB_STORE.id), 'payverify-subscription');
  assert.equal(slugs.get(SENDX_STORE.id), 'sendx-bd');
  assert.equal(slugs.get(THIRD_STORE.id), 'alpha-shop-24');

  // Collision case: two stores with identical names get deterministic store-id suffixes
  const colliding = [
    { id: 'store_aaaa1111', name: 'SendX BD' },
    { id: 'store_bbbb2222', name: 'SendX BD' },
  ];
  const collisionSlugs = buildStoreSlugMap(colliding);
  assert.equal(collisionSlugs.get('store_aaaa1111'), 'sendx-bd-1111');
  assert.equal(collisionSlugs.get('store_bbbb2222'), 'sendx-bd-2222');
  assert.notEqual(
    collisionSlugs.get('store_aaaa1111'),
    collisionSlugs.get('store_bbbb2222')
  );

  // Bangla-only name falls back cleanly to nameEn or store-{shortId}
  const banglaOnly = [
    { id: 'store_cc998877', name: 'আমার দোকান', nameEn: 'Amar Dokan' },
    { id: 'store_dd112233', name: 'বাংলা স্টোর' },
  ];
  const banglaSlugs = buildStoreSlugMap(banglaOnly);
  assert.equal(banglaSlugs.get('store_cc998877'), 'amar-dokan');
  assert.equal(banglaSlugs.get('store_dd112233'), 'store-112233');
});

test('Scenario 1: SendX BD store settings builds /store/sendx-bd/store-settings and stays after refresh', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE];
  const sendxSlug = getStoreSlug(SENDX_STORE.id, stores);
  assert.equal(sendxSlug, 'sendx-bd');

  const url = buildPrettyMerchantUrl({
    mode: 'store',
    storeSlug: sendxSlug,
    section: 'store_settings',
    settingsTab: 'general',
  });
  assert.equal(url, '/store/sendx-bd/store-settings');

  // Simulated browser refresh on /store/sendx-bd/store-settings (even if saved store was different)
  const parsedAfterRefresh = parseMerchantRouteUrl('/store/sendx-bd/store-settings', '');
  assert.equal(parsedAfterRefresh.kind, 'store_route');
  assert.equal(parsedAfterRefresh.storeSlug, 'sendx-bd');
  assert.equal(parsedAfterRefresh.section, 'store_settings');

  const resolved = resolveInitialStoreSelection({
    stores,
    parsedUrl: parsedAfterRefresh,
    savedStoreId: PAYVERIFY_SUB_STORE.id,
  });
  assert.equal(resolved.mode, 'store');
  assert.equal(resolved.selectedStoreId, SENDX_STORE.id);
  assert.equal(resolved.section, 'store_settings');
  assert.equal(resolved.shouldClearSavedStorage, false);
});

test('Scenario 2: Switching store updates slug and localStorage; refresh stays on switched store', () => {
  const mockData = installMockLocalStorage();
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE, THIRD_STORE];

  writePersistedSelectedStoreId(THIRD_STORE.id);
  assert.equal(mockData.get('payverify.selectedStoreId'), THIRD_STORE.id);
  assert.equal(readPersistedSelectedStoreId(), THIRD_STORE.id);

  const switchedUrl = buildPrettyMerchantUrl({
    mode: 'store',
    storeSlug: getStoreSlug(THIRD_STORE.id, stores),
    section: 'sms',
  });
  assert.equal(switchedUrl, '/store/alpha-shop-24/sms-log');

  const parsed = parseMerchantRouteUrl('/store/alpha-shop-24/sms-log', '');
  const resolved = resolveInitialStoreSelection({
    stores,
    parsedUrl: parsed,
    savedStoreId: readPersistedSelectedStoreId(),
  });
  assert.equal(resolved.mode, 'store');
  assert.equal(resolved.selectedStoreId, THIRD_STORE.id);
  assert.equal(resolved.section, 'sms');

  // Also opening "/" with saved store restores THIRD_STORE via tier (b) localStorage
  const resolvedRoot = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: readPersistedSelectedStoreId(),
  });
  assert.equal(resolvedRoot.mode, 'store');
  assert.equal(resolvedRoot.selectedStoreId, THIRD_STORE.id);

  clearPersistedSelectedStoreId();
  assert.equal(readPersistedSelectedStoreId(), null);
});

test('Scenario 3: Legacy ?section=store_settings&tab=connections redirects to pretty URL for selected store', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE];
  const parsed = parseMerchantRouteUrl('/login', '?section=store_settings&tab=connections');
  assert.equal(parsed.kind, 'legacy_query');
  assert.equal(parsed.isLegacyQuery, true);
  assert.equal(parsed.section, 'store_settings');
  assert.equal(parsed.settingsTab, 'connections');

  const resolved = resolveInitialStoreSelection({
    stores,
    parsedUrl: parsed,
    savedStoreId: SENDX_STORE.id,
  });
  assert.equal(resolved.mode, 'store');
  assert.equal(resolved.selectedStoreId, SENDX_STORE.id);
  assert.equal(resolved.section, 'store_settings');
  assert.equal(resolved.settingsTab, 'connections');

  const redirectedUrl = buildPrettyMerchantUrl({
    mode: 'store',
    storeSlug: getStoreSlug(resolved.selectedStoreId!, stores),
    section: resolved.section,
    settingsTab: resolved.settingsTab,
    currentSearch: '?section=store_settings&tab=connections',
  });
  assert.equal(redirectedUrl, '/store/sendx-bd/store-settings?tab=connections');

  // Without tab param: ?section=store_settings -> /store/sendx-bd/store-settings
  const parsedNoTab = parseMerchantRouteUrl('/', '?section=store_settings');
  const resolvedNoTab = resolveInitialStoreSelection({
    stores,
    parsedUrl: parsedNoTab,
    savedStoreId: SENDX_STORE.id,
  });
  const redirectedNoTab = buildPrettyMerchantUrl({
    mode: 'store',
    storeSlug: getStoreSlug(resolvedNoTab.selectedStoreId!, stores),
    section: resolvedNoTab.section,
    settingsTab: resolvedNoTab.settingsTab,
    currentSearch: '?section=store_settings',
  });
  assert.equal(redirectedNoTab, '/store/sendx-bd/store-settings');
});

test('Scenario 4: Reopening /store/sendx-bd/overview directly (empty storage) loads SendX BD without jumping to PayVerify Subscription', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE];
  assert.equal(resolveRouteFromPath('/store/sendx-bd/overview'), 'merchant_store');
  assert.equal(resolveRouteFromPath('/stores/overview'), 'merchant_store');

  // Logged-out user opening deep link gets public_logged_out -> merchant login gate (widget off)
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: false,
      publicRoute: 'merchant_store',
      portalContext: null,
      isAdminPortalUser: false,
      hasMerchantAccount: false,
    }),
    'public_logged_out'
  );
  assert.equal(
    resolveSupportWidgetMode({
      isHostedPaymentPage: false,
      authReady: true,
      isAuthenticated: false,
      publicRoute: 'merchant_store',
    }),
    'none'
  );

  // Logged-in merchant opening deep link directly enters merchant_portal
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'merchant_store',
      portalContext: 'merchant',
      isAdminPortalUser: false,
      hasMerchantAccount: true,
    }),
    'merchant_portal'
  );

  const parsed = parseMerchantRouteUrl('/store/sendx-bd/overview', '');
  const resolved = resolveInitialStoreSelection({
    stores,
    parsedUrl: parsed,
    savedStoreId: null,
  });
  assert.equal(resolved.mode, 'store');
  assert.equal(resolved.selectedStoreId, SENDX_STORE.id);
  assert.equal(resolved.section, 'overview');
  assert.equal(resolved.shouldClearSavedStorage, false);
});

test('Scenario 5: All-stores overview (/stores/overview) and deleted saved store fallback behave cleanly', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE];

  // Neither URL slug nor localStorage with 2+ stores -> all-stores overview (/stores/overview)
  const resolvedDefaultMulti = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: null,
  });
  assert.equal(resolvedDefaultMulti.mode, 'all_stores');
  assert.equal(resolvedDefaultMulti.selectedStoreId, null);
  assert.equal(resolvedDefaultMulti.shouldClearSavedStorage, false);
  assert.equal(buildPrettyMerchantUrl({ mode: 'all_stores' }), '/stores/overview');

  // Explicit /stores/overview stays on all-stores overview even if localStorage has a store
  const resolvedExplicitAll = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/stores/overview', ''),
    savedStoreId: SENDX_STORE.id,
  });
  assert.equal(resolvedExplicitAll.mode, 'all_stores');
  assert.equal(resolvedExplicitAll.selectedStoreId, null);
  assert.equal(resolvedExplicitAll.shouldClearSavedStorage, false);

  // Deleted saved store with 2+ remaining stores -> marks shouldClearSavedStorage=true and falls back to all_stores
  const resolvedDeletedMulti = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: 'store_deleted_xyz',
  });
  assert.equal(resolvedDeletedMulti.mode, 'all_stores');
  assert.equal(resolvedDeletedMulti.selectedStoreId, null);
  assert.equal(resolvedDeletedMulti.shouldClearSavedStorage, true);

  // Deleted saved store with 1 remaining store -> marks shouldClearSavedStorage=true and falls back to single store
  const resolvedDeletedSingle = resolveInitialStoreSelection({
    stores: [SENDX_STORE],
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: 'store_deleted_xyz',
  });
  assert.equal(resolvedDeletedSingle.mode, 'store');
  assert.equal(resolvedDeletedSingle.selectedStoreId, SENDX_STORE.id);
  assert.equal(resolvedDeletedSingle.shouldClearSavedStorage, true);

  // Lookup by slug works case-insensitively and returns null for unknown slug
  assert.equal(findStoreBySlug('SENDX-BD', stores)?.id, SENDX_STORE.id);
  assert.equal(findStoreBySlug('non-existent', stores), null);
});

test('firebase.json includes SPA rewrites serving /index.html for /store/** and /stores/**', () => {
  const firebaseJsonPath = path.resolve(process.cwd(), 'firebase.json');
  const raw = JSON.parse(fs.readFileSync(firebaseJsonPath, 'utf8')) as {
    hosting?: { rewrites?: Array<{ source?: string; destination?: string }> };
  };
  const rewrites = raw.hosting?.rewrites || [];
  assert.ok(
    rewrites.some((r) => r.source === '/store/**' && r.destination === '/index.html'),
    'Expected /store/** -> /index.html rewrite in firebase.json'
  );
  assert.ok(
    rewrites.some((r) => r.source === '/stores/**' && r.destination === '/index.html'),
    'Expected /stores/** -> /index.html rewrite in firebase.json'
  );
});

test('Scenario 6: Per-account localStorage keys isolate merchant accounts and persist ALL_STORES_SWITCHER_VALUE', () => {
  const mockData = installMockLocalStorage();
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE, THIRD_STORE];

  assert.equal(getSelectedStoreStorageKey('uid_merchant_a'), 'payverify.selectedStoreId.uid_merchant_a');
  assert.equal(getSelectedStoreStorageKey('uid_merchant_b'), 'payverify.selectedStoreId.uid_merchant_b');

  writePersistedSelectedStoreId(SENDX_STORE.id, 'uid_merchant_a');
  writePersistedSelectedStoreId(ALL_STORES_SWITCHER_VALUE, 'uid_merchant_b');

  assert.equal(readPersistedSelectedStoreId('uid_merchant_a'), SENDX_STORE.id);
  assert.equal(readPersistedSelectedStoreId('uid_merchant_b'), ALL_STORES_SWITCHER_VALUE);
  assert.equal(mockData.get('payverify.selectedStoreId.uid_merchant_a'), SENDX_STORE.id);
  assert.equal(mockData.get('payverify.selectedStoreId.uid_merchant_b'), ALL_STORES_SWITCHER_VALUE);

  // Reopening "/" for merchant A restores SENDX_STORE; merchant B restores All-Stores
  const resolvedA = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: readPersistedSelectedStoreId('uid_merchant_a'),
  });
  assert.equal(resolvedA.mode, 'store');
  assert.equal(resolvedA.selectedStoreId, SENDX_STORE.id);

  const resolvedB = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: readPersistedSelectedStoreId('uid_merchant_b'),
  });
  assert.equal(resolvedB.mode, 'all_stores');
  assert.equal(resolvedB.selectedStoreId, null);
  assert.equal(resolvedB.shouldClearSavedStorage, false);

  // When only 1 store exists, saved __all__ cleanly selects that single store
  const resolvedBSingle = resolveInitialStoreSelection({
    stores: [SENDX_STORE],
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: readPersistedSelectedStoreId('uid_merchant_b'),
  });
  assert.equal(resolvedBSingle.mode, 'store');
  assert.equal(resolvedBSingle.selectedStoreId, SENDX_STORE.id);

  clearPersistedSelectedStoreId('uid_merchant_a');
  assert.equal(readPersistedSelectedStoreId('uid_merchant_a'), null);
  assert.equal(readPersistedSelectedStoreId('uid_merchant_b'), ALL_STORES_SWITCHER_VALUE);
});

test('Scenario 7: All-Stores sections (/stores/sessions, /stores/sms-log, /stores/unmatched-sms) parse, build, and resolve without switching to a single store', () => {
  const stores = [PAYVERIFY_SUB_STORE, SENDX_STORE, THIRD_STORE];

  assert.equal(
    buildPrettyMerchantUrl({ mode: 'all_stores', section: 'sessions' }),
    '/stores/sessions'
  );
  assert.equal(
    buildPrettyMerchantUrl({ mode: 'all_stores', section: 'sms' }),
    '/stores/sms-log'
  );
  assert.equal(
    buildPrettyMerchantUrl({ mode: 'all_stores', section: 'unmatched_sms' }),
    '/stores/unmatched-sms'
  );

  for (const [urlPath, expectedSection] of [
    ['/stores/overview', 'overview'],
    ['/stores/sessions', 'sessions'],
    ['/stores/sms-log', 'sms'],
    ['/stores/unmatched-sms', 'unmatched_sms'],
  ] as const) {
    const parsed = parseMerchantRouteUrl(urlPath, '');
    assert.equal(parsed.kind, 'all_stores_overview');
    assert.equal(parsed.section, expectedSection);

    const resolved = resolveInitialStoreSelection({
      stores,
      parsedUrl: parsed,
      savedStoreId: SENDX_STORE.id,
    });
    assert.equal(resolved.mode, 'all_stores');
    assert.equal(resolved.selectedStoreId, null);
    assert.equal(resolved.section, expectedSection);
    assert.equal(resolved.shouldClearSavedStorage, false);
  }

  // Unknown store slug falls back to first accessible store while keeping section
  const resolvedMissing = resolveInitialStoreSelection({
    stores,
    parsedUrl: parseMerchantRouteUrl('/store/deleted-store/sms-log', ''),
    savedStoreId: null,
  });
  assert.equal(resolvedMissing.mode, 'store');
  assert.equal(resolvedMissing.selectedStoreId, PAYVERIFY_SUB_STORE.id);
  assert.equal(resolvedMissing.section, 'sms');
});

test('Scenario 8: partitionSmsForStore vs partitionSmsForAllStores cleanly isolate per-store SMS and aggregate All-Stores + unassigned SMS', () => {
  const xadikStore: Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts' | 'numberEnabled'> = {
    id: 'store_xadik',
    numbers: { bkash: '01711111111', nagad: '', rocket: '', upay: '' },
    paymentAccounts: {
      bkash: [{ number: '01711111111', type: 'personal', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
  };
  const xonaStore: Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts' | 'numberEnabled'> = {
    id: 'store_xona',
    numbers: { bkash: '01822222222', nagad: '', rocket: '', upay: '' },
    paymentAccounts: {
      bkash: [{ number: '01822222222', type: 'personal', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
  };
  const sessions: Array<Pick<PaySessionDoc, 'id' | 'storeId' | 'trxId'>> = [
    { id: 'sess_1', storeId: 'store_xadik', trxId: 'TX111' },
  ];
  const smsList: PaySmsDoc[] = [
    {
      id: 'sms_xadik',
      accountId: 'uid_1',
      storeId: 'store_xadik',
      method: 'bkash',
      sender: '01900000001',
      amountPaisa: 10000,
      trxId: 'TX111',
      raw: 'You have received Tk 100.00 from 01900000001. TrxID TX111',
      receivedAtMs: 1000,
      smsTimeMs: 1000,
      matched: true,
      matchResult: 'matched',
      sessionId: 'sess_1',
    },
    {
      id: 'sms_orphan',
      accountId: 'uid_1',
      storeId: null,
      method: 'bkash',
      sender: '01900000002',
      amountPaisa: 25000,
      trxId: 'ORPHAN1',
      raw: 'You have received Tk 250.00 from 01900000002. TrxID ORPHAN1',
      receivedAtMs: 2000,
      smsTimeMs: 2000,
      matched: false,
      matchResult: 'unmatched',
      sessionId: null,
    },
  ];

  // Single-store partition for Xona Test has 0 storeSms (never leaks Xadik or orphan into storeSms)
  const xonaPart = partitionSmsForStore(smsList, 'store_xona', sessions, [xadikStore, xonaStore]);
  assert.equal(xonaPart.storeSms.length, 0);
  assert.equal(xonaPart.storeUnmatchedRealSms.length, 0);

  // All-stores partition aggregates Xadik's SMS in storeSms + orphan in unattributedRealSms
  const allPart = partitionSmsForAllStores(smsList, [xadikStore, xonaStore], sessions);
  assert.deepEqual(allPart.storeSms.map((m) => m.id), ['sms_xadik']);
  assert.deepEqual(allPart.unattributedRealSms.map((m) => m.id), ['sms_orphan']);
  assert.equal(allPart.totalVisibleUnmatchedRealCount, 1);
});

test('Scenario 9: Regression guards for multi-bucket load waiting, All-Stores navigation, and single-store SMS Log scoping', () => {
  const storeSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/store.tsx'), 'utf8');
  assert.ok(
    storeSource.includes('haveAllBucketsSettled'),
    'Expected store.tsx to wait until all owned-store discovery buckets settle before marking ownedStoresLoaded'
  );
  assert.ok(
    storeSource.includes('partitionSmsForAllStores'),
    'Expected store.tsx to use partitionSmsForAllStores in All-Stores mode'
  );
  assert.ok(
    storeSource.includes('ALL_STORES_SWITCHER_VALUE'),
    'Expected store.tsx to persist ALL_STORES_SWITCHER_VALUE when selecting All-Stores'
  );

  const shellSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MerchantPortalShell.tsx'),
    'utf8'
  );
  assert.ok(
    !shellSource.includes('setSelectedStoreId(targetStore.id'),
    'MerchantPortalShell must NOT silently exit All-Stores mode into accessibleStores[0] on tab navigation'
  );
  assert.ok(
    shellSource.includes('merchant-section-loading'),
    'MerchantPortalShell must show loading state instead of wrong-store/empty flash before storesLoaded'
  );

  const txSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/TransactionsView.tsx'),
    'utf8'
  );
  assert.ok(
    !txSource.includes('স্টোর ও স্টোর নির্ধারণ হয়নি এমন SMS ইতিহাস'),
    'Single-store SMS Log must never claim to show unassigned SMS'
  );
  assert.ok(
    txSource.includes('isAllStoresOverview\n        ? [...storeSmsPartition.unattributedRealSms]'),
    'TransactionsView must restrict unattributedRealSms strictly to isAllStoresOverview'
  );

  const sessionsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SessionsView.tsx'),
    'utf8'
  );
  assert.ok(
    sessionsSource.includes('data-testid="session-store-name"'),
    'SessionsView must label each session with its store name in All-Stores mode'
  );
});

test('Scenario 10: Fresh-tab direct entry to /stores/overview, /stores/sessions, and /stores/sms-log NEVER redirects to a single store (even with 0 or 1 store loaded or stale localStorage)', () => {
  const XONA_TEST_STORE = {
    id: 'store_xona_test_1',
    name: 'Xona Test',
    nameEn: 'Xona Test',
  };
  const allStores = [PAYVERIFY_SUB_STORE, SENDX_STORE, XONA_TEST_STORE];

  const directRoutes: Array<[string, 'overview' | 'sessions' | 'sms']> = [
    ['/stores/overview', 'overview'],
    ['/stores/sessions', 'sessions'],
    ['/stores/sms-log', 'sms'],
  ];

  // Test across 0 stores, 1 store (PayVerify Subscription arriving first), and full store list,
  // and across null / __all__ / single-store / stale deleted-store savedStoreId values.
  const storeSnapshots = [[], [PAYVERIFY_SUB_STORE], allStores];
  const savedValues: Array<string | null> = [
    null,
    ALL_STORES_SWITCHER_VALUE,
    PAYVERIFY_SUB_STORE.id,
    SENDX_STORE.id,
    'store_deleted_legacy',
  ];

  for (const [urlPath, expectedSection] of directRoutes) {
    assert.equal(resolveRouteFromPath(urlPath), 'merchant_store');
    const parsedUrl = parseMerchantRouteUrl(urlPath, '');
    assert.equal(parsedUrl.kind, 'all_stores_overview');
    assert.equal(parsedUrl.section, expectedSection);

    for (const snapshot of storeSnapshots) {
      for (const savedStoreId of savedValues) {
        const resolved = resolveInitialStoreSelection({
          stores: snapshot,
          parsedUrl,
          savedStoreId,
        });
        assert.equal(resolved.mode, 'all_stores');
        assert.equal(resolved.selectedStoreId, null);
        assert.equal(resolved.section, expectedSection);
        assert.equal(resolved.shouldClearSavedStorage, false);
      }
    }
  }

  // Explicit single-store direct links still override __all__ and PayVerify Subscription
  for (const [urlPath, expectedStoreId, expectedSection] of [
    ['/store/sendx-bd/overview', SENDX_STORE.id, 'overview'],
    ['/store/xona-test/sms-log', XONA_TEST_STORE.id, 'sms'],
  ] as const) {
    const resolved = resolveInitialStoreSelection({
      stores: allStores,
      parsedUrl: parseMerchantRouteUrl(urlPath, ''),
      savedStoreId: ALL_STORES_SWITCHER_VALUE,
    });
    assert.equal(resolved.mode, 'store');
    assert.equal(resolved.selectedStoreId, expectedStoreId);
    assert.equal(resolved.section, expectedSection);
    assert.equal(resolved.shouldClearSavedStorage, false);
  }

  // Bare root "/" still uses localStorage (including collapsing __all__ when only 1 store exists)
  const rootSingleWithAllSaved = resolveInitialStoreSelection({
    stores: [PAYVERIFY_SUB_STORE],
    parsedUrl: parseMerchantRouteUrl('/', ''),
    savedStoreId: ALL_STORES_SWITCHER_VALUE,
  });
  assert.equal(rootSingleWithAllSaved.mode, 'store');
  assert.equal(rootSingleWithAllSaved.selectedStoreId, PAYVERIFY_SUB_STORE.id);

  // Source guards: post-init guard, OverviewView, and popstate must never collapse explicit /stores/... routes
  const storeSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/store.tsx'), 'utf8');
  assert.ok(
    storeSource.includes('isExplicitAllStoresUrl'),
    'Expected store.tsx post-init guard to protect explicit /stores/... URLs from collapsing to accessibleStores[0]'
  );

  const overviewSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/OverviewView.tsx'),
    'utf8'
  );
  assert.ok(
    overviewSource.includes('const showingAllStores = isAllStoresOverview;'),
    'Expected OverviewView to honor isAllStoresOverview directly without requiring accessibleStores.length > 1'
  );

  const shellSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MerchantPortalShell.tsx'),
    'utf8'
  );
  assert.ok(
    !shellSource.includes("parsed.kind === 'all_stores_overview' && accessibleStores.length > 1"),
    'MerchantPortalShell popstate must not drop explicit /stores/... routes when accessibleStores.length <= 1'
  );
});
