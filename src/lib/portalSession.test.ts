import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_NO_PERMISSION_ERROR_BN,
  clearStoredPortalContext,
  readStoredPortalContext,
  resolveAppScreenMode,
  resolveRouteFromPath,
  writeStoredPortalContext,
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

test('portalContext storage binds strictly to uid and handles missing window safely', () => {
  assert.equal(readStoredPortalContext('uid_1'), null);
  writeStoredPortalContext('uid_1', 'admin');
  clearStoredPortalContext();
  assert.equal(readStoredPortalContext('uid_1'), null);
});
