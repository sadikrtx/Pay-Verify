import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_ACCESS_DENIED_BN,
  clearAdminSignInMethod,
  evaluateAdminAllowlist,
  isVerifiedSuperAdminSession,
  readAdminSignInMethod,
  shouldRequireStaffPasswordChange,
  writeAdminSignInMethod,
} from './adminAccess';
import { ADMIN_NO_PERMISSION_ERROR_BN, resolveAppScreenMode } from './portalSession';
import { checkAdminPermission, makeEmptyStaffRuleMatrix } from './staffRoles';
import type { StaffMemberDoc } from '../types/payment';

function makeStaff(overrides: Partial<StaffMemberDoc> = {}): StaffMemberDoc {
  const rules = makeEmptyStaffRuleMatrix();
  rules.merchants.view = true;
  rules.merchant_notes.view = true;
  rules.merchant_notes.create = true;
  return {
    id: 'staff_uid_1',
    name: 'রহিম সাপোর্ট',
    email: 'staff.support@payverify.bd',
    phone: '01711000001',
    roleId: 'role_support',
    roleName: 'সাপোর্ট স্টাফ',
    hasCustomOverride: false,
    overrideRules: null,
    effectiveRules: rules,
    status: 'active',
    mustChangePassword: true,
    lastLoginAtMs: null,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

test('Case 1: Random Google account is unconditionally rejected with exact Bangla message', () => {
  const res = evaluateAdminAllowlist({
    email: 'random.stranger@gmail.com',
    emailVerified: true,
    staffDoc: null,
    signInMethod: 'google',
  });
  assert.equal(res.allowed, false);
  assert.equal(res.role, null);
  assert.equal(res.reason, 'এই অ্যাকাউন্টের Admin Portal-এ প্রবেশের অনুমতি নেই।');
  assert.equal(ADMIN_ACCESS_DENIED_BN, ADMIN_NO_PERMISSION_ERROR_BN);
});

test('Case 2: Signed-in merchant account without active staff record is rejected on /admin', () => {
  const res = evaluateAdminAllowlist({
    email: 'merchant.owner@sendxbd.com',
    emailVerified: true,
    staffDoc: null,
    signInMethod: 'password',
  });
  assert.equal(res.allowed, false);
  assert.equal(res.reason, ADMIN_ACCESS_DENIED_BN);

  // Even if screen mode checks /admin with isAdminPortalUser=false, it stays on admin_login (never admin_portal or merchant_portal)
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
  // Merchant portal itself remains unaffected
  assert.equal(
    resolveAppScreenMode({
      isAuthenticated: true,
      publicRoute: 'login',
      portalContext: 'merchant',
      isAdminPortalUser: false,
      hasMerchantAccount: true,
    }),
    'merchant_portal'
  );
});

test('Case 3: Designated Super Admin enters ONLY with verified email (unverified spoof rejected)', () => {
  for (const email of ['ayshamukta00@gmail.com', 'SADIKRTX3060@GMAIL.COM']) {
    const allowed = evaluateAdminAllowlist({
      email,
      emailVerified: true,
      staffDoc: null,
      signInMethod: 'google',
    });
    assert.equal(allowed.allowed, true);
    assert.equal(allowed.role, 'super_admin');

    const unverified = evaluateAdminAllowlist({
      email,
      emailVerified: false,
      staffDoc: null,
      signInMethod: 'password',
    });
    assert.equal(unverified.allowed, false);
    assert.equal(unverified.reason, ADMIN_ACCESS_DENIED_BN);
  }

  // Defense-in-depth client check: spoofed accountIsSuperAdmin=true on non-designated email is rejected
  assert.equal(
    isVerifiedSuperAdminSession({
      accountIsSuperAdmin: true,
      email: 'attacker@gmail.com',
      emailVerified: true,
    }),
    false
  );
  assert.equal(
    isVerifiedSuperAdminSession({
      accountIsSuperAdmin: true,
      email: 'sadikrtx3060@gmail.com',
      emailVerified: false,
    }),
    false
  );
  assert.equal(
    isVerifiedSuperAdminSession({
      accountIsSuperAdmin: true,
      email: 'sadikrtx3060@gmail.com',
      emailVerified: true,
    }),
    true
  );
});

test('Case 4: Active staff Google login enters directly with role-only tabs; email+tempPassword forces password change first', () => {
  const staff = makeStaff({ mustChangePassword: true });

  // 4a. Google login with exact matching verified email enters directly (no forced password screen)
  const googleDecision = evaluateAdminAllowlist({
    email: 'STAFF.SUPPORT@payverify.bd',
    emailVerified: true,
    staffDoc: staff,
    signInMethod: 'google',
  });
  assert.equal(googleDecision.allowed, true);
  assert.equal(googleDecision.role, 'staff');
  assert.equal(
    shouldRequireStaffPasswordChange({
      isSuperAdmin: false,
      staff,
      signInMethod: 'google',
      providerIds: ['google.com', 'password'],
    }),
    false
  );

  // Google login with unverified email is rejected
  const unverifiedGoogle = evaluateAdminAllowlist({
    email: staff.email,
    emailVerified: false,
    staffDoc: staff,
    signInMethod: 'google',
  });
  assert.equal(unverifiedGoogle.allowed, false);

  // Staff permissions strictly match role matrix (never widened)
  assert.equal(checkAdminPermission(false, staff, 'merchants', 'view'), true);
  assert.equal(checkAdminPermission(false, staff, 'merchant_notes', 'create'), true);
  assert.equal(checkAdminPermission(false, staff, 'staff', 'view'), false);
  assert.equal(checkAdminPermission(false, staff, 'plans', 'edit'), false);
  assert.equal(checkAdminPermission(false, staff, 'payments', 'view'), false);

  // 4b. Email + temporary password login enters allowlist, MUST complete password change first
  const passwordDecision = evaluateAdminAllowlist({
    email: staff.email,
    emailVerified: false,
    staffDoc: staff,
    signInMethod: 'password',
  });
  assert.equal(passwordDecision.allowed, true);
  assert.equal(passwordDecision.role, 'staff');
  assert.equal(
    shouldRequireStaffPasswordChange({
      isSuperAdmin: false,
      staff,
      signInMethod: 'password',
      providerIds: ['password'],
    }),
    true
  );

  // 4c. After password change (mustChangePassword: false), forced screen clears
  const staffAfterChange = makeStaff({ mustChangePassword: false });
  assert.equal(
    shouldRequireStaffPasswordChange({
      isSuperAdmin: false,
      staff: staffAfterChange,
      signInMethod: 'password',
      providerIds: ['password'],
    }),
    false
  );

  // 4d. After Super Admin resets password (mustChangePassword: true again), email/password login forces change again
  const staffAfterReset = makeStaff({ mustChangePassword: true });
  assert.equal(
    shouldRequireStaffPasswordChange({
      isSuperAdmin: false,
      staff: staffAfterReset,
      signInMethod: 'password',
      providerIds: ['password'],
    }),
    true
  );
});

test('Case 5: Disabled or removed staff is rejected for both Google and email/password login', () => {
  const disabledStaff = makeStaff({ status: 'disabled' });
  for (const method of ['google', 'password', 'unknown'] as const) {
    const resDisabled = evaluateAdminAllowlist({
      email: disabledStaff.email,
      emailVerified: true,
      staffDoc: disabledStaff,
      signInMethod: method,
    });
    assert.equal(resDisabled.allowed, false);
    assert.equal(resDisabled.reason, ADMIN_ACCESS_DENIED_BN);

    // Removed staff (doc deleted -> staffDoc: null)
    const resRemoved = evaluateAdminAllowlist({
      email: disabledStaff.email,
      emailVerified: true,
      staffDoc: null,
      signInMethod: method,
    });
    assert.equal(resRemoved.allowed, false);
    assert.equal(resRemoved.reason, ADMIN_ACCESS_DENIED_BN);
  }

  // Mismatched email on staff doc is also rejected
  const wrongEmailStaff = makeStaff({ email: 'other.staff@payverify.bd' });
  const mismatch = evaluateAdminAllowlist({
    email: 'staff.support@payverify.bd',
    emailVerified: true,
    staffDoc: wrongEmailStaff,
    signInMethod: 'google',
  });
  assert.equal(mismatch.allowed, false);
});

test('Admin sign-in method storage persists cleanly and clears on sign-out', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const map = new Map<string, string>();
  const storage: Storage = {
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
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  try {
    writeAdminSignInMethod('uid_staff_1', 'password');
    assert.equal(readAdminSignInMethod('uid_staff_1'), 'password');
    writeAdminSignInMethod('uid_staff_1', 'google');
    assert.equal(readAdminSignInMethod('uid_staff_1'), 'google');
    clearAdminSignInMethod('uid_staff_1');
    assert.equal(readAdminSignInMethod('uid_staff_1'), 'unknown');
  } finally {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test('Zero-flash pre-render allowlist gate, orphan auth cleanup, and standalone forced-password screen are wired in store/App/AdminPortalShell', () => {
  const storeSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/store.tsx'), 'utf8');
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const shellSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminPortalShell.tsx'),
    'utf8'
  );

  // Pre-render allowlist verification inside onAuthStateChanged on /admin
  assert.match(storeSource, /verifyAdminAllowlistPreRender/);
  assert.match(storeSource, /if \(routePortal === 'admin'\)/);

  // Non-allowlisted /admin user NEVER falls through to payAccounts creation
  assert.match(storeSource, /rejectUnauthorizedAdminSession/);

  // Brand-new orphan Firebase Auth user created during rejected /admin popup is deleted immediately
  assert.match(storeSource, /getAdditionalUserInfo\(cred\)\?\.isNewUser/);
  assert.match(storeSource, /if \(options\?\.isNewUser === true\)/);
  assert.match(storeSource, /signedInUser\.delete\(\)/);

  // Staff listeners do NOT load admin data while mustChangeStaffPassword is true
  assert.match(storeSource, /shouldRequireStaffPasswordChange/);

  // App.tsx keeps neutral loader until admin authorization resolves (zero flash)
  assert.match(appSource, /publicRoute === 'admin' &&[\s\S]*\(dataLoading \|\| !isAdminPortalUser\)/);

  // AdminPortalShell blocks ALL sidebar/nav/data when mustChangeStaffPassword is true
  assert.match(shellSource, /if \(mustChangeStaffPassword\)/);
  assert.match(shellSource, /staff-forced-password-change-screen/);
  assert.match(shellSource, /admin-change-password-btn/);
});
