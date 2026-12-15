import { isSuperAdminEmail, type StaffMemberDoc } from '../types/payment';
import { normalizeAuthEmail } from './authLinking';

export const ADMIN_ACCESS_DENIED_BN =
  'এই অ্যাকাউন্টের Admin Portal-এ প্রবেশের অনুমতি নেই।';

export const SUPER_ADMIN_EMAIL_VERIFICATION_REQUIRED_BN =
  'আপনার ইমেইল এখনো যাচাই করা হয়নি। যাচাই লিংক পাঠানো হয়েছে — ইনবক্স থেকে যাচাই করে আবার সাইন ইন করুন।';

export type AdminSignInMethod = 'google' | 'password' | 'unknown';

export interface AuthProviderInfoLike {
  providerId?: string | null;
  email?: string | null;
}

export type AdminAllowlistDecision =
  | {
      allowed: true;
      role: 'super_admin';
      reason: null;
    }
  | {
      allowed: true;
      role: 'staff';
      staff: StaffMemberDoc;
      reason: null;
    }
  | {
      allowed: false;
      role: null;
      needsEmailVerification: true;
      reason: string;
    }
  | {
      allowed: false;
      role: null;
      needsEmailVerification?: false;
      reason: string;
    };

const ADMIN_SIGNIN_METHOD_STORAGE_PREFIX = 'payverify_bd_admin_signin_method_v1:';

function getSafeLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getAdminSignInMethodStorageKey(uid: string): string {
  return `${ADMIN_SIGNIN_METHOD_STORAGE_PREFIX}${uid}`;
}

export function writeAdminSignInMethod(uid: string | null | undefined, method: AdminSignInMethod): void {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid) return;
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(getAdminSignInMethodStorageKey(cleanUid), method);
  } catch {
    // Ignore storage restrictions
  }
}

export function readAdminSignInMethod(uid: string | null | undefined): AdminSignInMethod {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid) return 'unknown';
  const storage = getSafeLocalStorage();
  if (!storage) return 'unknown';
  try {
    const raw = storage.getItem(getAdminSignInMethodStorageKey(cleanUid));
    if (raw === 'google' || raw === 'password') return raw;
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function clearAdminSignInMethod(uid?: string | null): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    const cleanUid = typeof uid === 'string' ? uid.trim() : '';
    if (cleanUid) {
      storage.removeItem(getAdminSignInMethodStorageKey(cleanUid));
      return;
    }
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(ADMIN_SIGNIN_METHOD_STORAGE_PREFIX)) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Checks whether Firebase providerData contains a Google provider entry whose
 * email matches the signed-in email (case-insensitive). Google verifies Gmail/Google
 * accounts on its side even if Firebase's cached emailVerified flag lags.
 */
export function hasVerifiedGoogleProviderForEmail(
  email: string | null | undefined,
  providerData?: ReadonlyArray<AuthProviderInfoLike> | null
): boolean {
  const normalizedEmail = normalizeAuthEmail(email);
  if (!normalizedEmail || !providerData || providerData.length === 0) {
    return false;
  }
  return providerData.some(
    (entry) =>
      entry?.providerId === 'google.com' &&
      normalizeAuthEmail(entry.email) === normalizedEmail
  );
}

/**
 * Returns true ONLY when the email is a designated Super Admin email AND either:
 * - Firebase reports emailVerified === true, OR
 * - signInMethod is 'google' (Google verifies accounts directly), OR
 * - providerData contains a 'google.com' entry with the matching email.
 */
export function isSuperAdminEmailVerified(input: {
  email: string | null | undefined;
  emailVerified: boolean;
  signInMethod?: AdminSignInMethod;
  providerData?: ReadonlyArray<AuthProviderInfoLike> | null;
}): boolean {
  const normalizedEmail = normalizeAuthEmail(input.email);
  if (!normalizedEmail || !isSuperAdminEmail(normalizedEmail)) {
    return false;
  }
  if (input.emailVerified === true) {
    return true;
  }
  if (input.signInMethod === 'google') {
    return true;
  }
  return hasVerifiedGoogleProviderForEmail(normalizedEmail, input.providerData);
}

/**
 * Exact allowlist check for entering the Admin Portal (/admin):
 * 1. Super Admin: ONLY designated Super Admin email(s) with a verified email
 *    (or Google sign-in / google.com provider with matching email).
 *    If a designated Super Admin signs in via email/password while emailVerified === false,
 *    returns needsEmailVerification: true (still blocked from admin UI/data, but routed to
 *    the Bangla verification screen instead of "অনুমতি নেই").
 * 2. Staff: ONLY an active staff record explicitly created by Super Admin whose
 *    email matches the signed-in user (and for Google sign-in, verified email).
 * Every other account (arbitrary Google account, merchant, disabled/removed staff,
 * newly created account) is rejected unconditionally with ADMIN_ACCESS_DENIED_BN.
 */
export function evaluateAdminAllowlist(input: {
  email: string | null | undefined;
  emailVerified: boolean;
  staffDoc: StaffMemberDoc | null | undefined;
  signInMethod?: AdminSignInMethod;
  providerData?: ReadonlyArray<AuthProviderInfoLike> | null;
}): AdminAllowlistDecision {
  const normalizedEmail = normalizeAuthEmail(input.email);
  if (!normalizedEmail) {
    return {
      allowed: false,
      role: null,
      needsEmailVerification: false,
      reason: ADMIN_ACCESS_DENIED_BN,
    };
  }

  // 1) Designated Super Admin: verified email or Google sign-in/provider enters;
  //    unverified email/password routes to dedicated Bangla verification screen (still locked).
  if (isSuperAdminEmail(normalizedEmail)) {
    if (
      isSuperAdminEmailVerified({
        email: normalizedEmail,
        emailVerified: input.emailVerified,
        signInMethod: input.signInMethod,
        providerData: input.providerData,
      })
    ) {
      return {
        allowed: true,
        role: 'super_admin',
        reason: null,
      };
    }
    return {
      allowed: false,
      role: null,
      needsEmailVerification: true,
      reason: SUPER_ADMIN_EMAIL_VERIFICATION_REQUIRED_BN,
    };
  }

  // 2) Active Staff explicitly added by Super Admin
  const staff = input.staffDoc ?? null;
  if (!staff) {
    return {
      allowed: false,
      role: null,
      needsEmailVerification: false,
      reason: ADMIN_ACCESS_DENIED_BN,
    };
  }

  if (staff.status !== 'active') {
    return {
      allowed: false,
      role: null,
      needsEmailVerification: false,
      reason: ADMIN_ACCESS_DENIED_BN,
    };
  }

  const staffEmail = normalizeAuthEmail(staff.email);
  if (!staffEmail || staffEmail !== normalizedEmail) {
    return {
      allowed: false,
      role: null,
      needsEmailVerification: false,
      reason: ADMIN_ACCESS_DENIED_BN,
    };
  }

  if (input.signInMethod === 'google' && input.emailVerified !== true) {
    return {
      allowed: false,
      role: null,
      needsEmailVerification: false,
      reason: ADMIN_ACCESS_DENIED_BN,
    };
  }

  return {
    allowed: true,
    role: 'staff',
    staff,
    reason: null,
  };
}

/**
 * Determines whether a signed-in staff member MUST set a new password before
 * reaching any admin screen (no sidebar, no tabs, no admin data).
 * - First email/password login (or after Super Admin password reset) with
 *   mustChangePassword === true -> REQUIRED (cannot skip).
 * - Google sign-in -> staff enters directly with only their role's tabs.
 */
export function shouldRequireStaffPasswordChange(input: {
  isSuperAdmin: boolean;
  staff: StaffMemberDoc | null | undefined;
  signInMethod: AdminSignInMethod;
  providerIds?: readonly string[];
}): boolean {
  if (input.isSuperAdmin) return false;
  const staff = input.staff ?? null;
  if (!staff || staff.status !== 'active') return false;
  if (!staff.mustChangePassword) return false;

  if (input.signInMethod === 'google') {
    return false;
  }
  if (input.signInMethod === 'password') {
    return true;
  }

  // Fallback when signInMethod was not recorded (e.g. legacy restored session):
  // If user only has google.com provider and no password provider, do not trap on password form.
  const providers = input.providerIds ?? [];
  if (providers.includes('google.com') && !providers.includes('password')) {
    return false;
  }
  return true;
}

/**
 * Pure helper verifying whether a Super Admin account flag is legitimate.
 * Client-side defense-in-depth matching Firestore rules: isSuperAdmin is ONLY
 * valid for designated verified Super Admin emails (or Google-verified provider).
 */
export function isVerifiedSuperAdminSession(input: {
  isAutoTest?: boolean;
  accountIsSuperAdmin?: boolean;
  email: string | null | undefined;
  emailVerified: boolean;
  signInMethod?: AdminSignInMethod;
  providerData?: ReadonlyArray<AuthProviderInfoLike> | null;
}): boolean {
  if (input.isAutoTest) {
    return Boolean(input.accountIsSuperAdmin);
  }
  return Boolean(
    input.accountIsSuperAdmin &&
      isSuperAdminEmailVerified({
        email: input.email,
        emailVerified: input.emailVerified,
        signInMethod: input.signInMethod,
        providerData: input.providerData,
      })
  );
}
