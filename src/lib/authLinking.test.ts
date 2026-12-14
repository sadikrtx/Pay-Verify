import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isSameAccountEmail,
  isValidAuthEmail,
  mapFirebaseAuthLinkingErrorBn,
  normalizeAuthEmail,
  planDuplicateMerchantMerge,
  resolveAuthProvidersSummary,
  shouldAutoSyncVerifiedEmail,
  validateEmailChangeInput,
  validateGoogleLinkSameEmail,
  validatePasswordUpdateInput,
  validateUnlinkGoogle,
} from './authLinking';
import type { PayAccountDoc } from '../types/payment';

function makeAccount(overrides: Partial<PayAccountDoc> = {}): PayAccountDoc {
  return {
    id: 'uid_primary',
    email: 'merchant@example.com',
    displayName: 'Primary Merchant',
    isSuperAdmin: false,
    planStatus: 'trial',
    planTier: 'basic',
    planId: 'plan_standard',
    trialEndsAtMs: 1_750_000_000_000,
    paidUntilMs: null,
    dailySessionCap: 200,
    dailySessionCapOverride: null,
    storeLimitOverride: null,
    ownedAddons: [],
    lastChangelogReadAtMs: null,
    tokensRevokedAtMs: null,
    createdAtMs: 1_740_000_000_000,
    ...overrides,
  };
}

describe('authLinking — provider resolution & Google same-email guard', () => {
  it('normalizes and compares emails case-insensitively', () => {
    assert.equal(normalizeAuthEmail('  Merchant@Example.COM  '), 'merchant@example.com');
    assert.equal(isSameAccountEmail('Merchant@Example.com', 'merchant@example.com'), true);
    assert.equal(isSameAccountEmail('a@example.com', 'b@example.com'), false);
    assert.equal(isValidAuthEmail('merchant@example.com'), true);
    assert.equal(isValidAuthEmail('bad-email'), false);
  });

  it('resolves Google-only vs password-only vs dual-linked accounts accurately', () => {
    const googleOnly = resolveAuthProvidersSummary({
      accountEmail: 'owner@gmail.com',
      providerData: [{ providerId: 'google.com', email: 'owner@gmail.com' }],
    });
    assert.equal(googleOnly.hasGoogleProvider, true);
    assert.equal(googleOnly.hasPasswordProvider, false);
    assert.equal(googleOnly.canUnlinkGoogle, false);
    assert.equal(googleOnly.googleEmailMatchesAccount, true);

    const bothLinked = resolveAuthProvidersSummary({
      accountEmail: 'owner@gmail.com',
      providerData: [
        { providerId: 'password', email: 'owner@gmail.com' },
        { providerId: 'google.com', email: 'OWNER@gmail.com' },
      ],
    });
    assert.equal(bothLinked.hasGoogleProvider, true);
    assert.equal(bothLinked.hasPasswordProvider, true);
    assert.equal(bothLinked.canUnlinkGoogle, true);
    assert.equal(bothLinked.googleEmailMatchesAccount, true);

    const mismatchedAfterEmailTransfer = resolveAuthProvidersSummary({
      accountEmail: 'newmail@gmail.com',
      providerData: [
        { providerId: 'password', email: 'newmail@gmail.com' },
        { providerId: 'google.com', email: 'oldmail@gmail.com' },
      ],
    });
    assert.equal(mismatchedAfterEmailTransfer.googleEmailMatchesAccount, false);
    assert.equal(mismatchedAfterEmailTransfer.canUnlinkGoogle, true);
  });

  it('rejects linking a Google account with a different email in Bangla', () => {
    const mismatch = validateGoogleLinkSameEmail('shop@gmail.com', 'other@gmail.com');
    assert.equal(mismatch.ok, false);
    assert.match(mismatch.error || '', /ভিন্ন ইমেইল অনুমোদিত নয়/);
    assert.match(mismatch.error || '', /shop@gmail\.com/);

    const match = validateGoogleLinkSameEmail('Shop@Gmail.com', 'shop@gmail.com');
    assert.equal(match.ok, true);
    assert.equal(match.error, null);
  });

  it('blocks unlinking Google when no password provider is set', () => {
    const blocked = validateUnlinkGoogle(false);
    assert.equal(blocked.ok, false);
    assert.match(blocked.error || '', /পাসওয়ার্ড সেট করুন/);

    const allowed = validateUnlinkGoogle(true);
    assert.equal(allowed.ok, true);
  });
});

describe('authLinking — password change/set & email transfer validation', () => {
  it('requires current password for password-enabled accounts and allows Google-only accounts to set password', () => {
    const missingCurrent = validatePasswordUpdateInput({
      hasPasswordProvider: true,
      currentPassword: '',
      newPassword: 'newPassword123',
      confirmPassword: 'newPassword123',
    });
    assert.equal(missingCurrent.ok, false);
    assert.match(missingCurrent.error || '', /বর্তমান পাসওয়ার্ড/);

    const validChange = validatePasswordUpdateInput({
      hasPasswordProvider: true,
      currentPassword: 'oldPassword123',
      newPassword: 'newPassword456',
      confirmPassword: 'newPassword456',
    });
    assert.equal(validChange.ok, true);

    const googleOnlySet = validatePasswordUpdateInput({
      hasPasswordProvider: false,
      newPassword: 'brandNewPassword123',
      confirmPassword: 'brandNewPassword123',
    });
    assert.equal(googleOnlySet.ok, true);

    const mismatchConfirm = validatePasswordUpdateInput({
      hasPasswordProvider: false,
      newPassword: 'password123',
      confirmPassword: 'password999',
    });
    assert.equal(mismatchConfirm.ok, false);
  });

  it('rejects email transfer if new email belongs to another account or matches current email', () => {
    const belongsToOther = validateEmailChangeInput({
      currentEmail: 'old@gmail.com',
      newEmail: 'taken@gmail.com',
      hasPasswordProvider: true,
      currentPassword: 'secret123',
      existingOwnerUid: 'uid_someone_else',
      currentUid: 'uid_me',
    });
    assert.equal(belongsToOther.ok, false);
    assert.match(belongsToOther.error || '', /অন্য একটি অ্যাকাউন্ট/);

    const sameAsCurrent = validateEmailChangeInput({
      currentEmail: 'old@gmail.com',
      newEmail: 'OLD@gmail.com',
      hasPasswordProvider: false,
      existingOwnerUid: 'uid_me',
      currentUid: 'uid_me',
    });
    assert.equal(sameAsCurrent.ok, false);

    const validTransfer = validateEmailChangeInput({
      currentEmail: 'old@gmail.com',
      newEmail: 'fresh@gmail.com',
      hasPasswordProvider: true,
      currentPassword: 'secret123',
      existingOwnerUid: null,
      currentUid: 'uid_me',
    });
    assert.equal(validTransfer.ok, true);
  });

  it('triggers verified email sync only after Firebase Auth confirms verified new email', () => {
    assert.equal(
      shouldAutoSyncVerifiedEmail({
        authEmail: 'new@gmail.com',
        authEmailVerified: false,
        accountEmail: 'old@gmail.com',
      }),
      false
    );
    assert.equal(
      shouldAutoSyncVerifiedEmail({
        authEmail: 'new@gmail.com',
        authEmailVerified: true,
        accountEmail: 'old@gmail.com',
      }),
      true
    );
    assert.equal(
      shouldAutoSyncVerifiedEmail({
        authEmail: 'OLD@gmail.com',
        authEmailVerified: true,
        accountEmail: 'old@gmail.com',
      }),
      false
    );
  });
});

describe('authLinking — duplicate merchant account merge planner', () => {
  it('merges duplicate same-email merchant docs while preserving paid plan, overrides, addons, and audit note', () => {
    const primaryTrial = makeAccount({
      id: 'uid_google_new',
      email: 'merchant@gmail.com',
      displayName: '',
      planStatus: 'trial',
      planTier: 'basic',
      planId: 'plan_standard',
      paidUntilMs: null,
      dailySessionCap: 200,
      ownedAddons: [],
    });
    const duplicatePaid = makeAccount({
      id: 'uid_password_old',
      email: 'Merchant@Gmail.com',
      displayName: 'SendX Owner',
      planStatus: 'active',
      planTier: 'pro',
      planId: 'plan_pro',
      paidUntilMs: 1_800_000_000_000,
      dailySessionCap: 1000,
      storeLimitOverride: 5,
      dailySessionCapOverride: 2500,
      ownedAddons: [
        {
          addonId: 'addon_store_1',
          name: '+1 Store',
          kind: '+store',
          amount: 1,
          purchasedAtMs: 1_745_000_000_000,
          expiresAtMs: 1_800_000_000_000,
        },
      ],
    });
    const unrelatedOtherEmail = makeAccount({
      id: 'uid_other',
      email: 'someoneelse@gmail.com',
      planStatus: 'active',
    });

    const plan = planDuplicateMerchantMerge({
      primaryAccount: primaryTrial,
      duplicateAccounts: [duplicatePaid, unrelatedOtherEmail],
    });

    assert.ok(plan);
    assert.equal(plan.targetUid, 'uid_google_new');
    assert.deepEqual(plan.duplicateUids, ['uid_password_old']);
    assert.equal(plan.mergedAccountPatch.planStatus, 'active');
    assert.equal(plan.mergedAccountPatch.planTier, 'pro');
    assert.equal(plan.mergedAccountPatch.planId, 'plan_pro');
    assert.equal(plan.mergedAccountPatch.paidUntilMs, 1_800_000_000_000);
    assert.equal(plan.mergedAccountPatch.storeLimitOverride, 5);
    assert.equal(plan.mergedAccountPatch.dailySessionCapOverride, 2500);
    assert.equal(plan.mergedAccountPatch.ownedAddons.length, 1);
    assert.equal(plan.mergedAccountPatch.displayName, 'SendX Owner');
    assert.deepEqual(plan.mergedAccountPatch.mergedFromUids, ['uid_password_old']);
    assert.match(plan.auditDetail, /ডুপ্লিকেট মার্চেন্ট অ্যাকাউন্ট/);
  });

  it('never merges a Super Admin account or lifts a suspended status during merge', () => {
    const primary = makeAccount({
      id: 'uid_a',
      email: 'shop@gmail.com',
      planStatus: 'active',
    });
    const suspendedDup = makeAccount({
      id: 'uid_b',
      email: 'shop@gmail.com',
      planStatus: 'suspended',
    });
    const superAdminDup = makeAccount({
      id: 'uid_admin',
      email: 'shop@gmail.com',
      isSuperAdmin: true,
    });

    const plan = planDuplicateMerchantMerge({
      primaryAccount: primary,
      duplicateAccounts: [suspendedDup, superAdminDup],
    });

    assert.ok(plan);
    assert.deepEqual(plan.duplicateUids, ['uid_b']);
    assert.equal(plan.mergedAccountPatch.planStatus, 'suspended');
  });

  it('maps Firebase linking error codes to clear Bangla text', () => {
    assert.match(
      mapFirebaseAuthLinkingErrorBn({ code: 'auth/account-exists-with-different-credential' }),
      /পাসওয়ার্ড নিশ্চিত করুন/
    );
    assert.match(
      mapFirebaseAuthLinkingErrorBn({ code: 'auth/credential-already-in-use' }),
      /অন্য একটি অ্যাকাউন্টের সাথে যুক্ত/
    );
  });
});
