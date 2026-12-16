import {
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PayAccountDoc,
  type PayStoreDoc,
} from '../types/payment';

export type StoreOwnershipIssueCode =
  | 'missing_account_id'
  | 'platform_owner_on_merchant_store'
  | 'unknown_account_id'
  | 'owner_uid_mismatch'
  | 'owner_email_mismatch'
  | 'missing_owner_metadata';

export interface StoreOwnershipAuditItem {
  store: PayStoreDoc;
  severity: 'critical' | 'backfill';
  codes: StoreOwnershipIssueCode[];
  issueLabelsBn: string[];
  currentAccountId: string;
  currentOwnerUid: string;
  currentOwnerEmail: string;
  suggestedAccountId: string | null;
  suggestedOwnerEmail: string | null;
  suggestedType: 'customer' | 'own';
}

export interface StoreOwnershipAuditSummary {
  totalMerchantStores: number;
  healthyCount: number;
  criticalCount: number;
  backfillCount: number;
  items: StoreOwnershipAuditItem[];
}

export interface StoreOwnershipRepairPatch {
  accountId: string;
  ownerUid: string;
  ownerEmail: string;
  type: 'customer' | 'own';
}

/**
 * Pure audit comparing every non-platform store's accountId / ownerUid / ownerEmail / type
 * against canonical payAccounts records so Super Admin can detect and backfill/repair
 * any ownership mismatch that would cause Firestore permission errors.
 */
export function auditStoreOwnership(
  stores: ReadonlyArray<PayStoreDoc>,
  accounts: ReadonlyArray<PayAccountDoc>
): StoreOwnershipAuditSummary {
  const accountById = new Map<string, PayAccountDoc>();
  const accountByEmail = new Map<string, PayAccountDoc>();

  for (const acc of accounts) {
    accountById.set(acc.id, acc);
    const emailLower = (acc.email || '').trim().toLowerCase();
    if (emailLower) {
      const existing = accountByEmail.get(emailLower);
      // Prefer Super Admin or active paid account if duplicate email docs ever exist
      if (!existing || (acc.isSuperAdmin && !existing.isSuperAdmin)) {
        accountByEmail.set(emailLower, acc);
      }
    }
  }

  const merchantStores = stores.filter((s) => s.id !== PLATFORM_SUBSCRIPTION_STORE_ID);
  const items: StoreOwnershipAuditItem[] = [];

  for (const store of merchantStores) {
    const rawAccountId = (store.rawAccountId ?? store.accountId ?? '').trim();
    const rawType = (store.rawType ?? store.type ?? '').trim();
    const currentOwnerUid = (store.ownerUid || '').trim();
    const legacyOwnerId = (store.legacyOwnerId || '').trim();
    const legacyMerchantId = (store.legacyMerchantId || '').trim();
    const currentOwnerEmail = (store.ownerEmail || '').trim().toLowerCase();

    const codes: StoreOwnershipIssueCode[] = [];
    const issueLabelsBn: string[] = [];

    const accountByCurrentId = rawAccountId ? accountById.get(rawAccountId) || null : null;
    const accountByOwnerUid = currentOwnerUid ? accountById.get(currentOwnerUid) || null : null;
    const accountByLegacyOwnerId = legacyOwnerId ? accountById.get(legacyOwnerId) || null : null;
    const accountByLegacyMerchantId = legacyMerchantId
      ? accountById.get(legacyMerchantId) || null
      : null;
    const accountByOwnerEmail = currentOwnerEmail
      ? accountByEmail.get(currentOwnerEmail) || null
      : null;

    if (!rawAccountId) {
      codes.push('missing_account_id');
      issueLabelsBn.push('accountId ফাঁকা');
    } else if (rawAccountId === PLATFORM_STORE_ACCOUNT_ID || rawType === 'platform') {
      codes.push('platform_owner_on_merchant_store');
      issueLabelsBn.push('মার্চেন্ট স্টোরে platform মালিকানা সেট করা আছে');
    } else if (!accountByCurrentId) {
      codes.push('unknown_account_id');
      issueLabelsBn.push('accountId কোনো বৈধ অ্যাকাউন্টের সাথে মিলছে না');
    }

    const resolvedOwner =
      accountByCurrentId ||
      accountByOwnerUid ||
      accountByLegacyOwnerId ||
      accountByLegacyMerchantId ||
      accountByOwnerEmail ||
      null;

    if (currentOwnerUid && rawAccountId && currentOwnerUid !== rawAccountId) {
      codes.push('owner_uid_mismatch');
      issueLabelsBn.push('ownerUid ও accountId আলাদা');
    }

    if (
      resolvedOwner &&
      currentOwnerEmail &&
      resolvedOwner.email &&
      currentOwnerEmail !== resolvedOwner.email.trim().toLowerCase()
    ) {
      codes.push('owner_email_mismatch');
      issueLabelsBn.push('ownerEmail মালিকের ইমেইলের সাথে মিলছে না');
    }

    const rawOwnerEmailTrimmed = (store.rawOwnerEmail ?? store.ownerEmail ?? '').trim();
    const hasEmailCaseMismatch =
      Boolean(rawOwnerEmailTrimmed) && rawOwnerEmailTrimmed !== currentOwnerEmail;

    if (
      resolvedOwner &&
      (!currentOwnerUid || !currentOwnerEmail || hasEmailCaseMismatch) &&
      !codes.includes('owner_uid_mismatch') &&
      !codes.includes('owner_email_mismatch')
    ) {
      codes.push('missing_owner_metadata');
      issueLabelsBn.push(
        hasEmailCaseMismatch
          ? 'ownerEmail ছোট হাতের অক্ষরে সংরক্ষিত নয়'
          : 'ownerUid / ownerEmail ব্যাকফিল বাকি'
      );
    }

    if (codes.length === 0) continue;

    const isCritical = codes.some(
      (c) =>
        c === 'missing_account_id' ||
        c === 'platform_owner_on_merchant_store' ||
        c === 'unknown_account_id' ||
        c === 'owner_uid_mismatch' ||
        c === 'owner_email_mismatch'
    );

    items.push({
      store,
      severity: isCritical ? 'critical' : 'backfill',
      codes,
      issueLabelsBn,
      currentAccountId: rawAccountId,
      currentOwnerUid,
      currentOwnerEmail,
      suggestedAccountId: resolvedOwner?.id ?? null,
      suggestedOwnerEmail: resolvedOwner?.email?.trim().toLowerCase() ?? null,
      suggestedType: rawType === 'own' ? 'own' : 'customer',
    });
  }

  // Sort critical issues first so Super Admin sees broken stores immediately
  items.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.store.name.localeCompare(b.store.name);
  });

  const criticalCount = items.filter((i) => i.severity === 'critical').length;
  const backfillCount = items.filter((i) => i.severity === 'backfill').length;

  return {
    totalMerchantStores: merchantStores.length,
    healthyCount: merchantStores.length - items.length,
    criticalCount,
    backfillCount,
    items,
  };
}

/**
 * Builds the strictly admin-only ownership repair payload (never touches merchant settings,
 * paymentAccounts, branding, webhook, or storeKeyHash).
 */
export function buildStoreOwnershipRepairPatch(
  store: Pick<PayStoreDoc, 'type' | 'rawType'>,
  targetAccount: Pick<PayAccountDoc, 'id' | 'email'>
): StoreOwnershipRepairPatch {
  const rawType = (store.rawType ?? store.type ?? '').trim();
  return {
    accountId: targetAccount.id,
    ownerUid: targetAccount.id,
    ownerEmail: (targetAccount.email || '').trim().toLowerCase(),
    type: rawType === 'own' ? 'own' : 'customer',
  };
}
