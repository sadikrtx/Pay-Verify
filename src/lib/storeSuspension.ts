import { sanitizeActivityText } from './activitySanitizer';
import { isPlatformOwnedStore } from './storeMappers';
import type {
  PayActivityDoc,
  PayDeviceDoc,
  PaySessionDoc,
  PaySmsDoc,
  PayStoreDoc,
  StoreLifecycleStatus,
} from '../types/payment';

export const STORE_CLOSED_HOSTED_PAGE_MSG_BN = 'এই স্টোরটি সাময়িকভাবে বন্ধ আছে';

// Kept as alias for backward compatibility across existing imports
export const STORE_SUSPENDED_HOSTED_PAGE_MSG_BN = STORE_CLOSED_HOSTED_PAGE_MSG_BN;

export const STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN = 'Super Admin এই স্টোরটি স্থগিত করেছেন';

export const STORE_SUSPENDED_SESSION_ERROR_BN =
  'এই স্টোরটি সাময়িকভাবে বন্ধ আছে। নতুন পেমেন্ট সেশন তৈরি করা যাবে না।';

export const STORE_INACTIVE_SESSION_ERROR_BN =
  'এই স্টোরটি নিষ্ক্রিয় আছে। নতুন পেমেন্ট সেশন তৈরি করা যাবে না।';

export const STORE_SUSPENDED_SMS_PAUSED_BN =
  'এই স্টোরটি সাময়িকভাবে স্থগিত থাকায় SMS মিলানো বন্ধ আছে।';

export const STORE_INACTIVE_SMS_PAUSED_BN =
  'এই স্টোরটি নিষ্ক্রিয় থাকায় SMS মিলানো বন্ধ আছে।';

export const STORE_STATUS_LABELS_BN: Record<StoreLifecycleStatus, string> = {
  active: 'সক্রিয়',
  inactive: 'নিষ্ক্রিয়',
  suspended: 'স্থগিত',
};

export type AdminStoreStatusFilter = 'all' | StoreLifecycleStatus;

type StoreStatusLike = Pick<PayStoreDoc, 'id' | 'accountId' | 'type' | 'suspended' | 'status'>;

/**
 * Resolves the canonical 3-state store lifecycle status:
 *  - Platform store (`store_platform_subscription`) is ALWAYS 'active' and has NO lifecycle controls.
 *  - Admin-set 'suspended' takes precedence over merchant 'inactive'.
 */
export function getStoreLifecycleStatus(
  store: StoreStatusLike | null | undefined
): StoreLifecycleStatus {
  if (!store) return 'active';
  if (isPlatformOwnedStore(store)) return 'active';
  if (store.suspended === true || store.status === 'suspended') return 'suspended';
  if (store.status === 'inactive') return 'inactive';
  return 'active';
}

export function isStoreSuspended(store: StoreStatusLike | null | undefined): boolean {
  return getStoreLifecycleStatus(store) === 'suspended';
}

export function isStoreInactive(store: StoreStatusLike | null | undefined): boolean {
  return getStoreLifecycleStatus(store) === 'inactive';
}

export function isStoreOff(store: StoreStatusLike | null | undefined): boolean {
  const st = getStoreLifecycleStatus(store);
  return st === 'inactive' || st === 'suspended';
}

export function assertStoreCanCreateSession(store: StoreStatusLike | null | undefined): void {
  const status = getStoreLifecycleStatus(store);
  if (status === 'suspended') {
    throw new Error(STORE_SUSPENDED_SESSION_ERROR_BN);
  }
  if (status === 'inactive') {
    throw new Error(STORE_INACTIVE_SESSION_ERROR_BN);
  }
}

export function assertStoreCanMatchSms(store: StoreStatusLike | null | undefined): void {
  const status = getStoreLifecycleStatus(store);
  if (status === 'suspended') {
    throw new Error(STORE_SUSPENDED_SMS_PAUSED_BN);
  }
  if (status === 'inactive') {
    throw new Error(STORE_INACTIVE_SMS_PAUSED_BN);
  }
}

export type AdminStoreStatusChipVariant = 'active' | 'inactive' | 'suspended';

export interface AdminStoreRowControlState {
  isPlatform: boolean;
  status: StoreLifecycleStatus;
  chipLabelBn: 'সক্রিয়' | 'নিষ্ক্রিয়' | 'স্থগিত';
  chipVariant: AdminStoreStatusChipVariant;
  hasLifecycleControls: boolean;
  actionType: 'suspend' | 'unsuspend' | null;
  actionLabelBn: 'স্থগিত করুন' | 'স্থগিত তুলুন' | null;
  requiresConfirmDialog: boolean;
}

/**
 * Super Admin "All Stores" role-split resolver (Prompt 65):
 * - Platform store: NO lifecycle controls at all.
 * - Merchant stores: ONLY Suspend / Un-suspend (`স্থগিত করুন` / `স্থগিত তুলুন`). NEVER delete.
 */
export function resolveAdminStoreRowControl(
  store: StoreStatusLike,
  canEditStores: boolean
): AdminStoreRowControlState {
  if (isPlatformOwnedStore(store)) {
    return {
      isPlatform: true,
      status: 'active',
      chipLabelBn: 'সক্রিয়',
      chipVariant: 'active',
      hasLifecycleControls: false,
      actionType: null,
      actionLabelBn: null,
      requiresConfirmDialog: false,
    };
  }

  const status = getStoreLifecycleStatus(store);
  if (status === 'suspended') {
    return {
      isPlatform: false,
      status: 'suspended',
      chipLabelBn: 'স্থগিত',
      chipVariant: 'suspended',
      hasLifecycleControls: canEditStores,
      actionType: canEditStores ? 'unsuspend' : null,
      actionLabelBn: canEditStores ? 'স্থগিত তুলুন' : null,
      requiresConfirmDialog: false,
    };
  }

  return {
    isPlatform: false,
    status,
    chipLabelBn: status === 'inactive' ? 'নিষ্ক্রিয়' : 'সক্রিয়',
    chipVariant: status === 'inactive' ? 'inactive' : 'active',
    hasLifecycleControls: canEditStores,
    actionType: canEditStores ? 'suspend' : null,
    actionLabelBn: canEditStores ? 'স্থগিত করুন' : null,
    requiresConfirmDialog: canEditStores,
  };
}

export interface MerchantStoreMenuControlState {
  isPlatform: boolean;
  status: StoreLifecycleStatus;
  chipLabelBn: 'সক্রিয়' | 'নিষ্ক্রিয়' | 'স্থগিত';
  isAdminSuspended: boolean;
  lockedNoteBn: string | null;
  showMenu: boolean;
  canToggleInactive: boolean;
  toggleTargetStatus: 'inactive' | 'active' | null;
  toggleLabelBn: 'নিষ্ক্রিয় করুন' | 'সক্রিয় করুন' | null;
  canDelete: boolean;
}

/**
 * Merchant "My Stores" role-split resolver (Prompt 65):
 * - Platform store: NO lifecycle controls at all.
 * - Admin-suspended store: menu replaced by locked note ("Super Admin এই স্টোরটি স্থগিত করেছেন").
 * - Own store (primary owner): three-dot menu with সেটিংস, নিষ্ক্রিয় করুন / সক্রিয় করুন, মুছে ফেলুন.
 * - Shared non-owner store: সেটিংস only (no lifecycle mutations).
 */
export function resolveMerchantStoreMenuControl(
  store: StoreStatusLike,
  isPrimaryOwner: boolean
): MerchantStoreMenuControlState {
  if (isPlatformOwnedStore(store)) {
    return {
      isPlatform: true,
      status: 'active',
      chipLabelBn: 'সক্রিয়',
      isAdminSuspended: false,
      lockedNoteBn: null,
      showMenu: false,
      canToggleInactive: false,
      toggleTargetStatus: null,
      toggleLabelBn: null,
      canDelete: false,
    };
  }

  const status = getStoreLifecycleStatus(store);
  if (status === 'suspended') {
    return {
      isPlatform: false,
      status: 'suspended',
      chipLabelBn: 'স্থগিত',
      isAdminSuspended: true,
      lockedNoteBn: STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN,
      showMenu: false,
      canToggleInactive: false,
      toggleTargetStatus: null,
      toggleLabelBn: null,
      canDelete: false,
    };
  }

  if (!isPrimaryOwner) {
    return {
      isPlatform: false,
      status,
      chipLabelBn: status === 'inactive' ? 'নিষ্ক্রিয়' : 'সক্রিয়',
      isAdminSuspended: false,
      lockedNoteBn: null,
      showMenu: true,
      canToggleInactive: false,
      toggleTargetStatus: null,
      toggleLabelBn: null,
      canDelete: false,
    };
  }

  return {
    isPlatform: false,
    status,
    chipLabelBn: status === 'inactive' ? 'নিষ্ক্রিয়' : 'সক্রিয়',
    isAdminSuspended: false,
    lockedNoteBn: null,
    showMenu: true,
    canToggleInactive: true,
    toggleTargetStatus: status === 'inactive' ? 'active' : 'inactive',
    toggleLabelBn: status === 'inactive' ? 'সক্রিয় করুন' : 'নিষ্ক্রিয় করুন',
    canDelete: true,
  };
}

export interface StoreDeleteBlockingCounts {
  paidCount: number;
  sessionCount: number;
  smsCount: number;
  apiCredentialCount: number;
  connectedAppCount: number;
}

export interface StoreDeleteEligibilityResult {
  allowed: boolean;
  reasonBn: string | null;
  offerInactivate: boolean;
  counts: StoreDeleteBlockingCounts;
}

/**
 * Safe-delete gate (Prompt 65 Part 2):
 * A store may be deleted ONLY by its primary owner when:
 *  - Not the platform store
 *  - Not admin-suspended
 *  - 0 payment sessions ever, 0 payments, 0 SMS records, 0 issued API credentials, 0 connected apps
 */
export function evaluateStoreDeleteEligibility(input: {
  store: Pick<PayStoreDoc, 'id' | 'accountId' | 'type' | 'suspended' | 'status' | 'apiCredential'>;
  isPrimaryOwner: boolean;
  sessions: ReadonlyArray<Pick<PaySessionDoc, 'storeId' | 'status'>>;
  smsList: ReadonlyArray<Pick<PaySmsDoc, 'storeId'>>;
  devices: ReadonlyArray<Pick<PayDeviceDoc, 'storeId' | 'active'>>;
  workerApiCredentialExists?: boolean;
}): StoreDeleteEligibilityResult {
  const {
    store,
    isPrimaryOwner,
    sessions,
    smsList,
    devices,
    workerApiCredentialExists = false,
  } = input;

  const storeSessions = sessions.filter((s) => s.storeId === store.id);
  const paidCount = storeSessions.filter((s) => s.status === 'paid').length;
  const sessionCount = storeSessions.length;
  const smsCount = smsList.filter((m) => m.storeId === store.id).length;
  const apiCredentialCount =
    Boolean(store.apiCredential && store.apiCredential.key) || workerApiCredentialExists ? 1 : 0;
  const connectedAppCount = devices.filter(
    (d) => d.storeId === store.id && d.active !== false
  ).length;

  const counts: StoreDeleteBlockingCounts = {
    paidCount,
    sessionCount,
    smsCount,
    apiCredentialCount,
    connectedAppCount,
  };

  if (isPlatformOwnedStore(store)) {
    return {
      allowed: false,
      reasonBn: 'প্ল্যাটফর্ম স্টোর মুছে ফেলা যাবে না।',
      offerInactivate: false,
      counts,
    };
  }

  const status = getStoreLifecycleStatus(store);
  if (status === 'suspended') {
    return {
      allowed: false,
      reasonBn: 'Super Admin এই স্টোরটি স্থগিত করেছেন — মুছে ফেলা যাবে না।',
      offerInactivate: false,
      counts,
    };
  }

  if (!isPrimaryOwner) {
    return {
      allowed: false,
      reasonBn: 'শুধুমাত্র স্টোরের মূল মালিক এই স্টোরটি মুছে ফেলতে পারবেন।',
      offerInactivate: false,
      counts,
    };
  }

  const canOfferInactivate = status === 'active';
  const suffix = canOfferInactivate ? ' বদলে নিষ্ক্রিয় করুন।' : '';

  if (paidCount > 0) {
    return {
      allowed: false,
      reasonBn: `এই স্টোরে ${paidCount.toLocaleString('bn-BD')}টি পেমেন্ট আছে — মুছে ফেলা যাবে না।${suffix}`,
      offerInactivate: canOfferInactivate,
      counts,
    };
  }

  if (sessionCount > 0) {
    return {
      allowed: false,
      reasonBn: `এই স্টোরে ${sessionCount.toLocaleString('bn-BD')}টি পেমেন্ট সেশন আছে — মুছে ফেলা যাবে না।${suffix}`,
      offerInactivate: canOfferInactivate,
      counts,
    };
  }

  if (smsCount > 0) {
    return {
      allowed: false,
      reasonBn: `এই স্টোরে ${smsCount.toLocaleString('bn-BD')}টি SMS রেকর্ড আছে — মুছে ফেলা যাবে না।${suffix}`,
      offerInactivate: canOfferInactivate,
      counts,
    };
  }

  if (apiCredentialCount > 0) {
    return {
      allowed: false,
      reasonBn: `এই স্টোরে ১টি ইস্যু করা API Credential আছে — মুছে ফেলা যাবে না।${suffix}`,
      offerInactivate: canOfferInactivate,
      counts,
    };
  }

  if (connectedAppCount > 0) {
    return {
      allowed: false,
      reasonBn: `এই স্টোরে ${connectedAppCount.toLocaleString('bn-BD')}টি সংযুক্ত অ্যাপ আছে — মুছে ফেলা যাবে না।${suffix}`,
      offerInactivate: canOfferInactivate,
      counts,
    };
  }

  return {
    allowed: true,
    reasonBn: null,
    offerInactivate: false,
    counts,
  };
}

/**
 * Strips secrets/keys (Prompt 63) and BD payment phone numbers from lifecycle audit text
 * so logs NEVER contain keys, secrets, or payment numbers.
 */
export function sanitizeLifecycleLogText(raw: string): string {
  const withoutSecrets = sanitizeActivityText(String(raw || ''));
  return withoutSecrets
    .replace(/(?:\+?88)?01[3-9]\d{8}\b/g, '[নম্বর গোপন]')
    .trim();
}

export interface AdminActorMetaInput {
  actorAccountId: string;
  actorEmail?: string;
  actorName?: string | null;
  actorRoleId?: string | null;
  actorRoleName?: string | null;
}

export function buildStoreSuspensionAuditEntry(input: {
  actId: string;
  actor: AdminActorMetaInput;
  store: Pick<PayStoreDoc, 'id' | 'accountId' | 'name' | 'type' | 'status' | 'suspended'>;
  suspended: boolean;
  nowMs?: number;
}): PayActivityDoc {
  const { actId, actor, store, suspended, nowMs = Date.now() } = input;
  if (isPlatformOwnedStore(store)) {
    throw new Error('প্ল্যাটফর্মের নিজস্ব স্টোর স্থগিত করা যাবে না।');
  }
  const safeStoreName = sanitizeLifecycleLogText(store.name || 'স্টোর').slice(0, 80);
  const prevStatus = getStoreLifecycleStatus(store);
  const prevLabelBn = STORE_STATUS_LABELS_BN[prevStatus];
  const detail = sanitizeLifecycleLogText(
    suspended ? `${safeStoreName}: ${prevLabelBn} → স্থগিত` : `${safeStoreName}: স্থগিত → সক্রিয়`
  ).slice(0, 400);
  const note = sanitizeLifecycleLogText(
    suspended
      ? `স্টোর স্থগিত করা হয়েছে: ${safeStoreName}`
      : `স্টোরের স্থগিতাদেশ তোলা হয়েছে: ${safeStoreName}`
  ).slice(0, 300);

  return {
    id: actId,
    ...actor,
    accountId: store.accountId,
    type: 'admin_action',
    action: suspended ? 'suspend_store' : 'unsuspend_store',
    targetType: 'store',
    targetId: store.id,
    detail,
    note,
    createdAtMs: nowMs,
  };
}

export type MerchantStoreLifecycleAction = 'inactivate_store' | 'activate_store' | 'delete_store';

export function buildMerchantStoreLifecycleAuditEntry(input: {
  actId: string;
  actorAccountId: string;
  actorEmail?: string;
  actorName?: string | null;
  store: Pick<PayStoreDoc, 'id' | 'accountId' | 'name' | 'type'>;
  action: MerchantStoreLifecycleAction;
  nowMs?: number;
}): PayActivityDoc {
  const {
    actId,
    actorAccountId,
    actorEmail,
    actorName,
    store,
    action,
    nowMs = Date.now(),
  } = input;
  if (isPlatformOwnedStore(store)) {
    throw new Error('প্ল্যাটফর্ম স্টোরে এই অ্যাকশন করা যাবে না।');
  }
  const safeStoreName = sanitizeLifecycleLogText(store.name || 'স্টোর').slice(0, 80);
  const detail = sanitizeLifecycleLogText(
    action === 'inactivate_store'
      ? `${safeStoreName}: সক্রিয় → নিষ্ক্রিয়`
      : action === 'activate_store'
        ? `${safeStoreName}: নিষ্ক্রিয় → সক্রিয়`
        : `${safeStoreName}: স্টোর মুছে ফেলা হয়েছে`
  ).slice(0, 400);

  const note = sanitizeLifecycleLogText(
    action === 'inactivate_store'
      ? `স্টোর নিষ্ক্রিয় করা হয়েছে: ${safeStoreName}`
      : action === 'activate_store'
        ? `স্টোর সক্রিয় করা হয়েছে: ${safeStoreName}`
        : `স্টোর মুছে ফেলা হয়েছে: ${safeStoreName}`
  ).slice(0, 300);

  return {
    id: actId,
    actorAccountId,
    ...(actorEmail ? { actorEmail } : {}),
    ...(actorName ? { actorName } : {}),
    accountId: store.accountId,
    type: 'store_lifecycle',
    action,
    targetType: 'store',
    targetId: store.id,
    detail,
    note,
    createdAtMs: nowMs,
  };
}
