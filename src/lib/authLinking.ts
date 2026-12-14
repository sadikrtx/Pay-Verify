import type { OwnedAddonEntry, PayAccountDoc, PlanStatus, PlanTier } from '../types/payment';

export interface AuthProviderDataLike {
  providerId?: string | null;
  email?: string | null;
}

export interface ResolvedAuthProvidersSummary {
  providerIds: string[];
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  googleEmail: string | null;
  googleEmailMatchesAccount: boolean;
  canUnlinkGoogle: boolean;
}

export interface ValidationResult {
  ok: boolean;
  error: string | null;
}

export interface DuplicateAccountMergePlan {
  targetUid: string;
  duplicateUids: string[];
  mergedAccountPatch: {
    displayName: string;
    planStatus: PlanStatus;
    planTier: PlanTier;
    planId: string | null;
    trialEndsAtMs: number;
    paidUntilMs: number | null;
    dailySessionCap: number;
    dailySessionCapOverride: number | null;
    storeLimitOverride: number | null;
    ownedAddons: OwnedAddonEntry[];
    mergedFromUids: string[];
  };
  auditDetail: string;
  auditNote: string;
}

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeAuthEmail(email: string | null | undefined): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidAuthEmail(email: string | null | undefined): boolean {
  const normalized = normalizeAuthEmail(email);
  return normalized.length >= 5 && normalized.length <= 160 && BASIC_EMAIL_RE.test(normalized);
}

export function isSameAccountEmail(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const na = normalizeAuthEmail(a);
  const nb = normalizeAuthEmail(b);
  return Boolean(na && nb && na === nb);
}

export function resolveAuthProvidersSummary(input: {
  accountEmail: string | null | undefined;
  providerData: readonly AuthProviderDataLike[];
}): ResolvedAuthProvidersSummary {
  const providerIds: string[] = [];
  let googleEmail: string | null = null;

  for (const item of input.providerData) {
    const pid = String(item.providerId || '').trim();
    if (!pid) continue;
    if (!providerIds.includes(pid)) {
      providerIds.push(pid);
    }
    if (pid === 'google.com' && item.email) {
      googleEmail = normalizeAuthEmail(item.email);
    }
  }

  const hasPasswordProvider = providerIds.includes('password');
  const hasGoogleProvider = providerIds.includes('google.com');
  const normalizedAccountEmail = normalizeAuthEmail(input.accountEmail);
  const googleEmailMatchesAccount = !hasGoogleProvider
    ? true
    : Boolean(googleEmail && normalizedAccountEmail && googleEmail === normalizedAccountEmail);

  return {
    providerIds,
    hasPasswordProvider,
    hasGoogleProvider,
    googleEmail,
    googleEmailMatchesAccount,
    canUnlinkGoogle: hasGoogleProvider && hasPasswordProvider,
  };
}

export function validateGoogleLinkSameEmail(
  accountEmail: string | null | undefined,
  googleEmail: string | null | undefined
): ValidationResult {
  const expected = normalizeAuthEmail(accountEmail);
  const actual = normalizeAuthEmail(googleEmail);
  if (!expected) {
    return {
      ok: false,
      error: 'আপনার অ্যাকাউন্টের ইমেইল পাওয়া যায়নি।',
    };
  }
  if (!actual) {
    return {
      ok: false,
      error: 'Google অ্যাকাউন্ট থেকে ইমেইল পাওয়া যায়নি। আবার চেষ্টা করুন।',
    };
  }
  if (expected !== actual) {
    return {
      ok: false,
      error: `ভিন্ন ইমেইল অনুমোদিত নয়। শুধুমাত্র আপনার বর্তমান অ্যাকাউন্টের ইমেইল (${expected}) দিয়েই Google যুক্ত করা যাবে।`,
    };
  }
  return { ok: true, error: null };
}

export function validateUnlinkGoogle(hasPasswordProvider: boolean): ValidationResult {
  if (!hasPasswordProvider) {
    return {
      ok: false,
      error:
        'Google বিচ্ছিন্ন করার আগে একটি পাসওয়ার্ড সেট করুন, নাহলে আপনি অ্যাকাউন্টে লগইন করতে পারবেন না।',
    };
  }
  return { ok: true, error: null };
}

export function validatePasswordUpdateInput(input: {
  hasPasswordProvider: boolean;
  currentPassword?: string;
  newPassword: string;
  confirmPassword: string;
}): ValidationResult {
  if (input.hasPasswordProvider && !String(input.currentPassword || '').trim()) {
    return {
      ok: false,
      error: 'পাসওয়ার্ড পরিবর্তন করতে বর্তমান পাসওয়ার্ড দিন।',
    };
  }
  if (!input.newPassword || input.newPassword.length < 6) {
    return {
      ok: false,
      error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
    };
  }
  if (input.newPassword.length > 128) {
    return {
      ok: false,
      error: 'পাসওয়ার্ড সর্বোচ্চ ১২৮ অক্ষরের হতে পারে।',
    };
  }
  if (input.newPassword !== input.confirmPassword) {
    return {
      ok: false,
      error: 'নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মেলেনি।',
    };
  }
  if (input.hasPasswordProvider && input.currentPassword === input.newPassword) {
    return {
      ok: false,
      error: 'নতুন পাসওয়ার্ডটি বর্তমান পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।',
    };
  }
  return { ok: true, error: null };
}

export function validateEmailChangeInput(input: {
  currentEmail: string | null | undefined;
  newEmail: string;
  hasPasswordProvider: boolean;
  currentPassword?: string;
  existingOwnerUid?: string | null;
  currentUid: string;
}): ValidationResult {
  const current = normalizeAuthEmail(input.currentEmail);
  const next = normalizeAuthEmail(input.newEmail);

  if (!isValidAuthEmail(next)) {
    return {
      ok: false,
      error: 'সঠিক নতুন ইমেইল ঠিকানা লিখুন।',
    };
  }
  if (current && next === current) {
    return {
      ok: false,
      error: 'নতুন ইমেইলটি আপনার বর্তমান ইমেইলের চেয়ে আলাদা হতে হবে।',
    };
  }
  if (input.hasPasswordProvider && !String(input.currentPassword || '').trim()) {
    return {
      ok: false,
      error: 'ইমেইল পরিবর্তন করতে বর্তমান পাসওয়ার্ড দিন।',
    };
  }
  if (input.existingOwnerUid && input.existingOwnerUid !== input.currentUid) {
    return {
      ok: false,
      error: 'এই ইমেইল দিয়ে ইতিমধ্যেই অন্য একটি অ্যাকাউন্ট রয়েছে। অন্য একটি ইমেইল ব্যবহার করুন।',
    };
  }
  return { ok: true, error: null };
}

export function shouldAutoSyncVerifiedEmail(input: {
  authEmail: string | null | undefined;
  authEmailVerified: boolean;
  accountEmail: string | null | undefined;
}): boolean {
  if (!input.authEmailVerified) return false;
  const authNormalized = normalizeAuthEmail(input.authEmail);
  const accountNormalized = normalizeAuthEmail(input.accountEmail);
  if (!isValidAuthEmail(authNormalized)) return false;
  return authNormalized !== accountNormalized;
}

function mergeOwnedAddons(lists: readonly (readonly OwnedAddonEntry[])[]): OwnedAddonEntry[] {
  const seen = new Set<string>();
  const result: OwnedAddonEntry[] = [];
  for (const list of lists) {
    for (const entry of list) {
      if (!entry || !entry.addonId) continue;
      const key = `${entry.addonId}::${entry.kind}::${entry.amount}::${entry.purchasedAtMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...entry });
      if (result.length >= 25) return result;
    }
  }
  return result;
}

function pickBestPlanStatus(accounts: readonly PayAccountDoc[]): PlanStatus {
  // Security rule: never let merging lift an admin suspension
  if (accounts.some((a) => a.planStatus === 'suspended')) return 'suspended';
  if (accounts.some((a) => a.planStatus === 'active')) return 'active';
  return 'trial';
}

function pickMaxNullablePositive(values: readonly (number | null | undefined)[]): number | null {
  let best: number | null = null;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      if (best === null || v > best) best = v;
    }
  }
  return best;
}

/**
 * Deterministically plans merging one or more duplicate merchant accounts sharing
 * the exact same email into the surviving primary UID without losing any paid plan,
 * overrides, add-ons, or audit trail.
 */
export function planDuplicateMerchantMerge(input: {
  primaryAccount: PayAccountDoc;
  duplicateAccounts: readonly PayAccountDoc[];
}): DuplicateAccountMergePlan | null {
  const primaryEmail = normalizeAuthEmail(input.primaryAccount.email);
  if (!primaryEmail) return null;

  const eligibleDuplicates = input.duplicateAccounts.filter(
    (dup) =>
      dup.id !== input.primaryAccount.id &&
      !dup.isSuperAdmin &&
      normalizeAuthEmail(dup.email) === primaryEmail
  );

  if (eligibleDuplicates.length === 0) return null;

  const allDocs: PayAccountDoc[] = [input.primaryAccount, ...eligibleDuplicates];
  const mergedPlanStatus = pickBestPlanStatus(allDocs);
  const mergedPlanTier: PlanTier = allDocs.some((a) => a.planTier === 'pro') ? 'pro' : 'basic';
  const mergedPaidUntilMs = pickMaxNullablePositive(allDocs.map((a) => a.paidUntilMs));
  const mergedTrialEndsAtMs = Math.max(
    ...allDocs.map((a) => (Number.isFinite(a.trialEndsAtMs) ? a.trialEndsAtMs : 0))
  );
  const mergedDailySessionCap = Math.max(
    ...allDocs.map((a) => (Number.isFinite(a.dailySessionCap) ? a.dailySessionCap : 0))
  );
  const mergedDailySessionCapOverride = pickMaxNullablePositive(
    allDocs.map((a) => a.dailySessionCapOverride)
  );
  const mergedStoreLimitOverride = pickMaxNullablePositive(
    allDocs.map((a) => a.storeLimitOverride)
  );
  const mergedOwnedAddons = mergeOwnedAddons(allDocs.map((a) => a.ownedAddons || []));

  // Pick planId from the richest active/paid account first, else primary, else first non-null
  const sortedForPlanId = [...allDocs].sort((a, b) => {
    const activeDiff = (b.planStatus === 'active' ? 1 : 0) - (a.planStatus === 'active' ? 1 : 0);
    if (activeDiff !== 0) return activeDiff;
    const paidDiff = (b.paidUntilMs || 0) - (a.paidUntilMs || 0);
    if (paidDiff !== 0) return paidDiff;
    return a.id === input.primaryAccount.id ? -1 : b.id === input.primaryAccount.id ? 1 : 0;
  });
  const mergedPlanId =
    sortedForPlanId.find((a) => Boolean(a.planId))?.planId ?? input.primaryAccount.planId ?? null;

  const mergedDisplayName =
    allDocs.find((a) => a.displayName && a.displayName.trim().length > 0)?.displayName.trim() ||
    input.primaryAccount.displayName ||
    primaryEmail;

  const duplicateUids = eligibleDuplicates.map((d) => d.id);
  const existingMerged = Array.isArray(input.primaryAccount.mergedFromUids)
    ? input.primaryAccount.mergedFromUids
    : [];
  const mergedFromUids = Array.from(new Set([...existingMerged, ...duplicateUids])).slice(0, 10);

  return {
    targetUid: input.primaryAccount.id,
    duplicateUids,
    mergedAccountPatch: {
      displayName: mergedDisplayName,
      planStatus: mergedPlanStatus,
      planTier: mergedPlanTier,
      planId: mergedPlanId,
      trialEndsAtMs: mergedTrialEndsAtMs,
      paidUntilMs: mergedPaidUntilMs,
      dailySessionCap: mergedDailySessionCap,
      dailySessionCapOverride: mergedDailySessionCapOverride,
      storeLimitOverride: mergedStoreLimitOverride,
      ownedAddons: mergedOwnedAddons,
      mergedFromUids,
    },
    auditDetail: `একই ইমেইলের (${primaryEmail}) ${duplicateUids.length}টি ডুপ্লিকেট মার্চেন্ট অ্যাকাউন্ট একীভূত করা হয়েছে।`,
    auditNote: `ডুপ্লিকেট অ্যাকাউন্ট মার্জ সম্পন্ন (${duplicateUids.length}টি ডুপ্লিকেট সরানো হয়েছে)`,
  };
}

export function mapFirebaseAuthLinkingErrorBn(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'এই ইমেইলে আগে থেকেই পাসওয়ার্ড অ্যাকাউন্ট রয়েছে। Google যুক্ত করতে একবার আপনার পাসওয়ার্ড নিশ্চিত করুন।';
    case 'auth/credential-already-in-use':
      return 'এই Google অ্যাকাউন্টটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টের সাথে যুক্ত আছে।';
    case 'auth/email-already-in-use':
      return 'এই ইমেইল দিয়ে ইতিমধ্যেই অন্য একটি অ্যাকাউন্ট রয়েছে।';
    case 'auth/provider-already-linked':
      return 'এই লগইন পদ্ধতি ইতিমধ্যেই আপনার অ্যাকাউন্টে যুক্ত আছে।';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'পাসওয়ার্ড সঠিক নয়। সঠিক পাসওয়ার্ড দিয়ে আবার চেষ্টা করুন।';
    case 'auth/weak-password':
      return 'পাসওয়ার্ডটি খুবই দুর্বল। কমপক্ষে ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।';
    case 'auth/invalid-email':
      return 'ইমেইল ঠিকানাটি সঠিক নয়।';
    case 'auth/requires-recent-login':
      return 'নিরাপত্তার জন্য পুনরায় যাচাই প্রয়োজন। বর্তমান পাসওয়ার্ড বা Google দিয়ে আবার চেষ্টা করুন।';
    case 'auth/popup-closed-by-user':
      return 'Google পপআপ বন্ধ করা হয়েছে। সম্পন্ন করতে আবার চেষ্টা করুন।';
    case 'auth/popup-blocked':
      return 'ব্রাউজার পপআপ ব্লক করেছে। পপআপ অনুমতি দিয়ে আবার চেষ্টা করুন।';
    case 'auth/operation-not-allowed':
      return 'এই লগইন পদ্ধতি বর্তমানে সক্রিয় নেই।';
    case 'auth/too-many-requests':
      return 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
    default:
      if (err instanceof Error && err.message) {
        return err.message;
      }
      return 'অ্যাকাউন্ট নিরাপত্তা অপারেশন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।';
  }
}
