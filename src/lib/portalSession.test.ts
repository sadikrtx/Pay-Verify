import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_NO_PERMISSION_ERROR_BN,
  clearLegacySharedPortalStorage,
  clearStoredPortalContext,
  clearTabBrowserSessionId,
  parseBrowserDeviceDetails,
  readStoredPortalContext,
  readTabBrowserSessionId,
  readTabSelectedStoreId,
  resolveAppScreenMode,
  resolvePortalFromPath,
  resolveRouteFromPath,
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
  assert.equal(ADMIN_NO_PERMISSION_ERROR_BN, 'এই অ্যাকাউন্টের অ্যাডমিন অনুমতি নেই');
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

test('per-tab sessionStorage isolates merchant (/login), admin (/admin), and multiple merchant tabs cleanly', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const sharedLocalStorage = createMemoryStorage();
  sharedLocalStorage.setItem('payverify_bd_portal_context_v1', JSON.stringify({ uid: 'old', portal: 'admin' }));

  const tabAStorage = createMemoryStorage(); // Tab A: Merchant X
  const tabBStorage = createMemoryStorage(); // Tab B: Super Admin (same UID as Merchant X!)
  const tabCStorage = createMemoryStorage(); // Tab C: Merchant Y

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

    // Tab A signs in as Merchant X (uid_dual)
    assert.equal(resolvePortalFromPath('/login'), 'merchant');
    writeStoredPortalContext('uid_dual', 'merchant');
    writeTabBrowserSessionId('merchant', 'uid_dual', 'bsess_tabA');
    writeTabSelectedStoreId('uid_dual', 'store_x_1');

    // Tab B signs in as Admin with SAME Gmail/UID (uid_dual)
    setMockTabWindow('/admin', tabBStorage);
    assert.equal(resolvePortalFromPath('/admin'), 'admin');
    writeStoredPortalContext('uid_dual', 'admin');
    writeTabBrowserSessionId('admin', 'uid_dual', 'bsess_tabB');

    // Tab C signs in as Merchant Y (uid_other)
    setMockTabWindow('/login', tabCStorage);
    writeStoredPortalContext('uid_other', 'merchant');
    writeTabBrowserSessionId('merchant', 'uid_other', 'bsess_tabC');
    writeTabSelectedStoreId('uid_other', 'store_y_9');

    // Verify all 3 tabs kept their own isolated portal context, session ID, and store selection
    setMockTabWindow('/login', tabAStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), 'merchant');
    assert.equal(readStoredPortalContext('uid_dual', 'admin'), null);
    assert.equal(readTabBrowserSessionId('merchant', 'uid_dual'), 'bsess_tabA');
    assert.equal(readTabSelectedStoreId('uid_dual'), 'store_x_1');

    setMockTabWindow('/admin', tabBStorage);
    assert.equal(readStoredPortalContext('uid_dual', 'admin'), 'admin');
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), null);
    assert.equal(readTabBrowserSessionId('admin', 'uid_dual'), 'bsess_tabB');

    setMockTabWindow('/login', tabCStorage);
    assert.equal(readStoredPortalContext('uid_other', 'merchant'), 'merchant');
    assert.equal(readStoredPortalContext('uid_dual', 'merchant'), null);
    assert.equal(readTabBrowserSessionId('merchant', 'uid_other'), 'bsess_tabC');
    assert.equal(readTabSelectedStoreId('uid_other'), 'store_y_9');

    // Signing out Tab A only clears Tab A; Tab B and Tab C remain untouched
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
