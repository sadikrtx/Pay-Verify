import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_NO_PERMISSION_ERROR_BN,
  SESSION_ACTIVITY_THROTTLE_MS,
  SESSION_EXPIRED_3D_MESSAGE_BN,
  SESSION_INACTIVITY_LIMIT_MS,
  clearLegacySharedPortalStorage,
  clearPortalLastActiveAt,
  clearStoredPortalContext,
  clearTabBrowserSessionId,
  evaluatePortalSessionActivity,
  getPortalContextStorageKey,
  getPortalLastActiveStorageKey,
  parseBrowserDeviceDetails,
  readPortalLastActiveAt,
  readStoredPortalContext,
  readTabBrowserSessionId,
  readTabSelectedStoreId,
  resolveAppScreenMode,
  resolvePortalFromPath,
  resolveRouteFromPath,
  writePortalLastActiveAt,
  writeStoredPortalContext,
  writeTabBrowserSessionId,
  writeTabSelectedStoreId,
} from './portalSession';

test('resolveRouteFromPath routes /admin and /admin/* strictly to admin portal', () => {
  assert.equal(resolveRouteFromPath('/admin'), 'admin');
  assert.equal(resolveRouteFromPath('/admin/'), 'admin');
  assert.equal(resolveRouteFromPath('/admin/merchants'), 'admin');
  assert.equal(resolveRouteFromPath('/admin/connectors/xadik'), 'admin');

  assert.equal(resolveRouteFromPath('/login'), 'login');
  assert.equal(resolveRouteFromPath('/'), 'landing');
  assert.equal(resolveRouteFromPath('/pricing'), 'pricing');
  assert.equal(resolveRouteFromPath('/plans'), 'pricing');
  assert.equal(resolveRouteFromPath('/setup-account'), 'setup_account');
  assert.equal(resolveRouteFromPath('/download'), 'app_download');
  assert.equal(resolveRouteFromPath('/app'), 'app_download');
});

test('resolveAppScreenMode keeps dual-role account separated by entry portal', () => {
  // Dual-role signed in via /admin -> admin_portal on /admin
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'admin',
      portalContext: 'admin',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'admin_portal'
  );

  // Dual-role signed in via /login -> merchant_portal on /login and /
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'login',
      portalContext: 'merchant',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'merchant_portal'
  );
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'landing',
      portalContext: 'merchant',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'merchant_portal'
  );
});

test('resolveAppScreenMode blocks cross-route access without separate portal sign-in', () => {
  // Live merchant session manually opening /admin sees admin_login screen
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'admin',
      portalContext: 'merchant',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'admin_login'
  );

  // Live admin session manually opening /login sees merchant_login screen; opening / keeps the public landing page intact
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'login',
      portalContext: 'admin',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'merchant_login'
  );
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'landing',
      portalContext: 'admin',
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'public_logged_out'
  );
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'landing',
      portalContext: null,
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'public_logged_out'
  );
});

test('resolveAppScreenMode prevents non-admin user from entering admin_portal or falling into merchant_portal on /admin', () => {
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'admin',
      portalContext: 'admin',
      isAdminPortalUser: false,
      hasMerchantAccount: true,
    }),
    'admin_login'
  );

  // Unset portal context must also ask for that portal's sign-in
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'admin',
      portalContext: null,
      isAdminPortalUser: true,
      hasMerchantAccount: true,
    }),
    'admin_login'
  );
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'login',
      portalContext: null,
      isAdminPortalUser: false,
      hasMerchantAccount: true,
    }),
    'merchant_login'
  );
});

test('resolveAppScreenMode handles logged-out and /download routes cleanly', () => {
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: false,
      publicRoute: 'admin',
      portalContext: null,
      isAdminPortalUser: false,
      hasMerchantAccount: false,
    }),
    'public_logged_out'
  );
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'app_download',
      portalContext: 'merchant',
      isAdminPortalUser: false,
      hasMerchantAccount: true,
    }),
    'app_download'
  );
  assert.equal(
    ADMIN_NO_PERMISSION_ERROR_BN,
    'এই অ্যাকাউন্টের Admin Portal-এ প্রবেশের অনুমতি নেই।'
  );
});

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('portalContext storage handles missing window safely', () => {
  assert.equal(readStoredPortalContext('uid_1'), null);
  writeStoredPortalContext('uid_1', 'admin');
  clearStoredPortalContext();
  assert.equal(readStoredPortalContext('uid_1'), null);
});

test('localStorage portalContext persists across tabs/restarts, clears mismatched uid, and isolates merchant vs admin', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const sharedLocalStorage = createMemoryStorage();
  sharedLocalStorage.setItem('payverify_bd_portal_context_v1', JSON.stringify({ uid: 'old', portal: 'admin' }));

  const tabAStorage = createMemoryStorage(); // Tab A: Merchant session tab 1
  tabAStorage.setItem(getPortalContextStorageKey('merchant'), JSON.stringify({ uid: 'stale', portal: 'merchant' }));
  const tabBStorage = createMemoryStorage(); // Tab B: Super Admin (same UID!)
  const tabCStorage = createMemoryStorage(); // Tab C: Reopened Merchant tab after browser restart (fresh sessionStorage!)

  const setMockTabWindow = (pathname: string, sessionStorage: Storage) => {
    (globalThis as { window?: unknown }).window = {
      location: { pathname },
      sessionStorage,
      localStorage: sharedLocalStorage,
    };
  };

  try {
    setMockTabWindow('/login', tabAStorage);
    clearLegacySharedPortalStorage();
    assert.equal(sharedLocalStorage.getItem('payverify_bd_portal_context_v1'), null);
    assert.equal(tabAStorage.getItem(getPortalContextStorageKey('merchant')), null);

    // Tab A signs in as Merchant (uid_dual) -> written to localStorage
    assert.equal(resolvePortalFromPath('/login'), 'merchant');
    writeStoredPortalContext('uid_dual', 'merchant');
    writeTabBrowserSessionId('merchant', 'uid_dual', 'bsess_tabA');
    writeTabSelectedStoreId('uid_dual', 'store_x_1');
    assert.ok(sharedLocalStorage.getItem(getPortalContextStorageKey('merchant')));

    // Tab B signs in as Admin with SAME Gmail/UID (uid_dual)
    setMockTabWindow('/admin', tabBStorage);
    assert.equal(resolvePortalFromPath('/admin'), 'admin');
    writeStoredPortalContext('uid_dual', 'admin');
    writeTabBrowserSessionId('admin', 'uid_dual', 'bsess_tabB');

    // Tab C simulates closing & reopening browser (brand-new sessionStorage): localStorage portalContext survives!
    setMockTabWindow('/store/sendx-bd/overview', tabCStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), 'merchant');
    assert.equal(readTabBrowserSessionId('merchant', 'uid_dual'), null);

    // Stored portalContext bound to a different uid must be ignored AND cleared from localStorage
    assert.equal(readStoredPortalContext('uid_other', 'merchant'), null);
    assert.equal(sharedLocalStorage.getItem(getPortalContextStorageKey('merchant')), null);

    // Re-write merchant for uid_dual, then sign out merchant -> Admin (same uid_dual) remains untouched!
    writeStoredPortalContext('uid_dual', 'merchant');
    setMockTabWindow('/login', tabAStorage);
    clearStoredPortalContext('merchant');
    clearTabBrowserSessionId('merchant');
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), null);
    assert.equal(readTabBrowserSessionId('merchant', 'uid_dual'), null);

    setMockTabWindow('/admin', tabBStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'admin'), 'admin');
    assert.equal(readTabBrowserSessionId('admin', 'uid_dual'), 'bsess_tabB');
  } finally {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test('3-day sliding expiry refreshes within 3 days, throttles writes to 5 minutes, and expires only the idle portal', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const sharedLocalStorage = createMemoryStorage();
  const merchantSessionStorage = createMemoryStorage();
  const adminSessionStorage = createMemoryStorage();

  const setMockPortal = (pathname: string, sessionStorage: Storage) => {
    (globalThis as { window?: unknown }).window = {
      location: { pathname },
      sessionStorage,
      localStorage: sharedLocalStorage,
    };
  };

  try {
    assert.equal(SESSION_INACTIVITY_LIMIT_MS, 3 * 24 * 60 * 60 * 1000);
    assert.equal(SESSION_ACTIVITY_THROTTLE_MS, 5 * 60 * 1000);
    assert.equal(
      SESSION_EXPIRED_3D_MESSAGE_BN,
      '৩ দিন ব্যবহার না করায় সেশন শেষ হয়েছে, আবার সাইন ইন করুন।'
    );

    const day0 = 1_700_000_000_000;
    const hourMs = 60 * 60 * 1000;
    const minMs = 60 * 1000;

    // Login both portals with SAME uid at Day 0
    setMockPortal('/login', merchantSessionStorage);
    writeStoredPortalContext('uid_dual', 'merchant');
    writePortalLastActiveAt('merchant', 'uid_dual', day0);
    writeTabBrowserSessionId('merchant', 'uid_dual', 'sess_m1');

    setMockPortal('/admin', adminSessionStorage);
    writeStoredPortalContext('uid_dual', 'admin');
    writePortalLastActiveAt('admin', 'uid_dual', day0);
    writeTabBrowserSessionId('admin', 'uid_dual', 'sess_a1');

    assert.equal(
      getPortalLastActiveStorageKey('merchant', 'uid_dual'),
      'payverify_bd_last_active_v1:merchant:uid_dual'
    );
    assert.equal(
      getPortalLastActiveStorageKey('admin', 'uid_dual'),
      'payverify_bd_last_active_v1:admin:uid_dual'
    );

    // Merchant activity at +2 minutes -> throttled (no write)
    setMockPortal('/login', merchantSessionStorage);
    const throttledRes = evaluatePortalSessionActivity({
      portal: 'merchant',
      uid: 'uid_dual',
      nowMs: day0 + 2 * minMs,
    });
    assert.equal(throttledRes.expired, false);
    assert.equal(throttledRes.wrote, false);
    assert.equal(readPortalLastActiveAt('merchant', 'uid_dual'), day0);

    // Merchant returns at Day 2 (+48 hours) -> within 3 days, slides window to Day 5!
    const day2 = day0 + 48 * hourMs;
    const day2Res = evaluatePortalSessionActivity({
      portal: 'merchant',
      uid: 'uid_dual',
      nowMs: day2,
    });
    assert.equal(day2Res.expired, false);
    assert.equal(day2Res.wrote, true);
    assert.equal(readPortalLastActiveAt('merchant', 'uid_dual'), day2);

    // Check at Day 4.5 (+108 hours from Day 0):
    // Merchant was active on Day 2 (60h ago <= 72h) -> STILL SIGNED IN!
    const day4Half = day0 + 108 * hourMs;
    setMockPortal('/login', merchantSessionStorage);
    const merchantAtDay4Half = evaluatePortalSessionActivity({
      portal: 'merchant',
      uid: 'uid_dual',
      nowMs: day4Half,
    });
    assert.equal(merchantAtDay4Half.expired, false);
    assert.equal(merchantAtDay4Half.wrote, true);
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), 'merchant');

    // Admin has been idle since Day 0 (108h > 72h) -> ADMIN EXPIRES ONLY, merchant stays signed in!
    setMockPortal('/admin', adminSessionStorage);
    const adminAtDay4Half = evaluatePortalSessionActivity({
      portal: 'admin',
      uid: 'uid_dual',
      nowMs: day4Half,
    });
    assert.equal(adminAtDay4Half.expired, true);
    assert.equal(readStoredPortalContext('uid_dual', 'admin'), null);
    assert.equal(readPortalLastActiveAt('admin', 'uid_dual'), null);
    assert.equal(readTabBrowserSessionId('admin', 'uid_dual'), null);

    // Verify Merchant portal remained completely intact after Admin expiry
    setMockPortal('/login', merchantSessionStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), 'merchant');
    assert.equal(readPortalLastActiveAt('merchant', 'uid_dual'), day4Half);
    assert.equal(readTabBrowserSessionId('merchant', 'uid_dual'), 'sess_m1');

    // Now simulate Merchant idle > 72h from day4Half (+72h + 1ms): Merchant expires while a fresh Admin stays signed in
    setMockPortal('/admin', adminSessionStorage);
    writeStoredPortalContext('uid_dual', 'admin');
    writePortalLastActiveAt('admin', 'uid_dual', day4Half + 70 * hourMs);

    setMockPortal('/login', merchantSessionStorage);
    const merchantExpired = evaluatePortalSessionActivity({
      portal: 'merchant',
      uid: 'uid_dual',
      nowMs: day4Half + 72 * hourMs + 1,
    });
    assert.equal(merchantExpired.expired, true);
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), null);
    assert.equal(readPortalLastActiveAt('merchant', 'uid_dual'), null);

    setMockPortal('/admin', adminSessionStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'admin'), 'admin');

    // Clearing without uid removes all lastActive entries for that portal only
    writePortalLastActiveAt('merchant', 'uid_1', day0);
    writePortalLastActiveAt('merchant', 'uid_2', day0);
    clearPortalLastActiveAt('merchant');
    assert.equal(readPortalLastActiveAt('merchant', 'uid_1'), null);
    assert.equal(readPortalLastActiveAt('merchant', 'uid_2'), null);
    assert.ok(readPortalLastActiveAt('admin', 'uid_dual') !== null);
  } finally {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test('firebase.ts and store.tsx wire browserLocalPersistence and pre-render 3-day expiry cleanly', () => {
  const firebaseSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
  assert.match(firebaseSource, /browserLocalPersistence/);
  assert.doesNotMatch(firebaseSource, /browserSessionPersistence/);
  assert.match(firebaseSource, /payverify-merchant/);
  assert.match(firebaseSource, /payverify-admin/);

  const storeSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/store.tsx'), 'utf8');
  assert.match(storeSource, /evaluatePortalSessionActivity/);
  assert.match(storeSource, /SESSION_EXPIRED_3D_MESSAGE_BN/);
  assert.match(storeSource, /if \(activityCheck\.expired\)/);
});

test('parseBrowserDeviceDetails formats readable browser and OS labels', () => {
  const winChrome = parseBrowserDeviceDetails(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Win32'
  );
  assert.equal(winChrome.browser, 'Chrome');
  assert.equal(winChrome.os, 'Windows');
  assert.equal(winChrome.deviceLabel, 'Chrome · Windows');

  const androidEdge = parseBrowserDeviceDetails(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 Edg/130.0',
    'Linux armv8l'
  );
  assert.equal(androidEdge.browser, 'Edge');
  assert.equal(androidEdge.os, 'Android');
  assert.equal(androidEdge.deviceLabel, 'Edge · Android');

  const macSafari = parseBrowserDeviceDetails(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
    'MacIntel'
  );
  assert.equal(macSafari.browser, 'Safari');
  assert.equal(macSafari.os, 'macOS');
});
