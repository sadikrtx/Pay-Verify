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
  getStoreSlug,
  parseMerchantRouteUrl,
  readPersistedSelectedStoreId,
  resolveInitialStoreSelection,
  writePersistedSelectedStoreId,
} from './storeRouting';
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
