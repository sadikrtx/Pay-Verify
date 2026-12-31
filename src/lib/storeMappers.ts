import type { DocumentData } from 'firebase/firestore';
import { parseTimestampMs } from './money';
import { isValidHexColor } from './platformLogic';
import {
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_CLAIM_WAIT_SECONDS,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  enforceEnabledRequiresSavedNumber,
  isValidLogoDataUrl,
  normalizeClaimWaitSeconds,
  normalizePaymentAccounts,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  normalizeStoreSocialLinks,
  syncLegacyNumbersFromAccounts,
  validateStoreLogoUrl,
  validateStoreWebsiteUrl,
} from './checkoutFlow';
import { cloneDefaultLandingConfig, normalizeLandingConfig } from './landingConfig';
import { normalizeStaffRuleMatrix } from './staffRoles';
import { sanitizeActivityRecord } from './activitySanitizer';
import { formatWebhookDestinationHostPath } from './credentialFormat';
import {
  DEFAULT_STORE_ACCENT,
  LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_DEFAULT_BKASH,
  PLATFORM_SUBSCRIPTION_STORE_DEFAULT_NAME,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  SEEDED_PLAN_IDS,
  TRIAL_DURATION_MS,
  type AccountActivationSource,
  type AddonKind,
  type BrowserSessionDoc,
  type LastWebhookInfo,
  type MerchantSupportNoteDoc,
  type OwnedAddonEntry,
  type PairingTokenDoc,
  type PayAccountDoc,
  type PayActivityDoc,
  type PayAddonDoc,
  type PayChangelogDoc,
  type PayCouponDoc,
  type PayDeviceDoc,
  type PayPlanDoc,
  type PayPlanFeatures,
  type PayPlatformConfig,
  type PaySessionDoc,
  type PaySettingsMain,
  type PaySmsDoc,
  type PayStoreDoc,
  type PaySubscriptionPurchaseDoc,
  type PlanStatus,
  type PlanTier,
  type StaffMemberDoc,
  type StaffRoleDoc,
  type StoreMemberRole,
  type SubscriptionPurchaseStatus,
  type WalletMethod,
} from '../types/payment';

export const DEFAULT_PLATFORM_CONFIG: PayPlatformConfig = {
  workerBaseUrl: '',
  migratedFromSettingsMain: false,
  migratedStoreId: null,
  trialPlanId: SEEDED_PLAN_IDS.standard,
  subscriptionStoreId: PLATFORM_SUBSCRIPTION_STORE_ID,
  plansSeeded: false,
  brandLogoUrl: '',
  brandLogoDataUrl: '',
  supportWhatsApp: '',
  supportPhone: '',
  landing: cloneDefaultLandingConfig(),
  chatWidget: null,
  latestAppVersion: '',
  latestAppVersionCode: 0,
  appApkUrl: '',
  appVersionNotes: '',
  appUpdateMandatory: false,
  appUpdatePublishedAtMs: null,
  appReleaseId: null,
  claimWaitSeconds: DEFAULT_CLAIM_WAIT_SECONDS,
  updatedAtMs: null,
};

function mapChatWidgetConfig(raw: unknown): PayPlatformConfig['chatWidget'] {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const providerRaw = String(obj.provider || '').trim().toLowerCase();
  if (providerRaw !== 'none' && providerRaw !== 'xadik' && providerRaw !== 'custom') {
    return null;
  }
  const embedCode = typeof obj.embedCode === 'string' ? obj.embedCode.slice(0, 12_000) : '';
  const updatedAtMs = parseTimestampMs(obj.updatedAtMs ?? obj.updatedAt);
  return {
    provider: providerRaw,
    embedCode,
    updatedAtMs,
  };
}

export function mapPlatformConfig(d: DocumentData): PayPlatformConfig {
  const rawBrandLogoDataUrl = typeof d.brandLogoDataUrl === 'string' ? d.brandLogoDataUrl : '';
  return {
    workerBaseUrl: String(d.workerBaseUrl || ''),
    migratedFromSettingsMain: Boolean(d.migratedFromSettingsMain),
    migratedStoreId: d.migratedStoreId ? String(d.migratedStoreId) : null,
    trialPlanId:
      d.trialPlanId === undefined
        ? SEEDED_PLAN_IDS.standard
        : d.trialPlanId
          ? String(d.trialPlanId)
          : '',
    subscriptionStoreId: PLATFORM_SUBSCRIPTION_STORE_ID,
    plansSeeded: Boolean(d.plansSeeded),
    brandLogoUrl: typeof d.brandLogoUrl === 'string' ? d.brandLogoUrl.trim() : '',
    brandLogoDataUrl: isValidLogoDataUrl(rawBrandLogoDataUrl) ? rawBrandLogoDataUrl : '',
    supportWhatsApp: typeof d.supportWhatsApp === 'string' ? d.supportWhatsApp.trim() : '',
    supportPhone: typeof d.supportPhone === 'string' ? d.supportPhone.trim() : '',
    landing: normalizeLandingConfig(d.landing),
    chatWidget: mapChatWidgetConfig(d.chatWidget),
    latestAppVersion: typeof d.latestAppVersion === 'string' ? d.latestAppVersion.trim().slice(0, 40) : '',
    latestAppVersionCode: Math.max(0, Math.trunc(Number(d.latestAppVersionCode ?? 0))),
    appApkUrl: typeof d.appApkUrl === 'string' ? d.appApkUrl.trim().slice(0, 2000) : '',
    appVersionNotes: typeof d.appVersionNotes === 'string' ? d.appVersionNotes.trim().slice(0, 4000) : '',
    appUpdateMandatory: Boolean(d.appUpdateMandatory),
    appUpdatePublishedAtMs: parseTimestampMs(d.appUpdatePublishedAt),
    appReleaseId: typeof d.appReleaseId === 'string' && d.appReleaseId.trim() ? d.appReleaseId.trim() : null,
    claimWaitSeconds: normalizeClaimWaitSeconds(d.claimWaitSeconds),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function mapSubscriptionPurchase(id: string, d: DocumentData): PaySubscriptionPurchaseDoc {
  const rawStatus = String(d.status || 'pending').toLowerCase();
  const status: SubscriptionPurchaseStatus = (
    ['pending', 'paid', 'failed', 'expired', 'cancelled'].includes(rawStatus)
      ? rawStatus
      : 'pending'
  ) as SubscriptionPurchaseStatus;
  const rawMethod = String(d.method || '').trim().toLowerCase();
  const method: WalletMethod | null = ['bkash', 'nagad', 'rocket', 'upay'].includes(rawMethod)
    ? (rawMethod as WalletMethod)
    : null;
  const rawBuyerEmail = typeof d.buyerEmail === 'string' ? d.buyerEmail.trim().toLowerCase() : '';

  return {
    id,
    reference: String(d.reference || id),
    planId: String(d.planId || ''),
    planName: String(d.planName || 'প্যাকেজ'),
    billingCycle: d.billingCycle === 'yearly' ? 'yearly' : 'monthly',
    amountPaisa: Math.max(0, Math.trunc(Number(d.amountPaisa ?? 0))),
    method,
    buyerName: String(d.buyerName || ''),
    buyerPhone: String(d.buyerPhone || ''),
    buyerEmail: rawBuyerEmail || null,
    sessionId: d.sessionId ? String(d.sessionId) : null,
    status,
    trxId: d.trxId ? String(d.trxId) : null,
    claimedAccountId: d.claimedAccountId ? String(d.claimedAccountId) : null,
    claimedEmail: d.claimedEmail ? String(d.claimedEmail) : null,
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    paidAtMs: parseTimestampMs(d.paidAt),
    expiresAtMs: parseTimestampMs(d.expiresAt),
    claimedAtMs: parseTimestampMs(d.claimedAt),
  };
}

export function mapLegacySettings(d: DocumentData): PaySettingsMain {
  const nums = (d.numbers || {}) as Record<string, unknown>;
  const en = (d.numberEnabled || {}) as Record<string, unknown>;
  return {
    ownerUid: String(d.ownerUid || ''),
    numbers: {
      bkash: String(nums.bkash || ''),
      nagad: String(nums.nagad || ''),
      rocket: String(nums.rocket || ''),
      upay: String(nums.upay || ''),
    },
    numberEnabled: {
      bkash: en.bkash !== undefined ? Boolean(en.bkash) : true,
      nagad: en.nagad !== undefined ? Boolean(en.nagad) : true,
      rocket: en.rocket !== undefined ? Boolean(en.rocket) : true,
      upay: en.upay !== undefined ? Boolean(en.upay) : true,
    },
    uniquePaisa: Boolean(d.uniquePaisa),
    sessionMinutes: Number(d.sessionMinutes ?? 15),
    storeName: String(d.storeName || 'KenaX BD'),
    deviceConnected: Boolean(d.deviceConnected),
    deviceName: String(d.deviceName || ''),
    deviceLastSeenMs: parseTimestampMs(d.deviceLastSeen),
    workerBaseUrl: String(d.workerBaseUrl || ''),
    lastWebhook:
      d.lastWebhook && typeof d.lastWebhook === 'object' ? (d.lastWebhook as LastWebhookInfo) : null,
  };
}

export function mapPlan(id: string, d: DocumentData): PayPlanDoc {
  const f = (d.features || {}) as Record<string, unknown>;
  const features: PayPlanFeatures = {
    rotation: Boolean(f.rotation),
    branding: Boolean(f.branding),
    embedded: Boolean(f.embedded),
    apiAccess: Boolean(f.apiAccess),
    woocommerce: Boolean(f.woocommerce),
    analytics: Boolean(f.analytics),
    csvExport: Boolean(f.csvExport),
    manualMatch: Boolean(f.manualMatch),
    members: Math.max(0, Math.trunc(Number(f.members ?? 0))),
  };
  const customPerks = Array.isArray(d.customPerks)
    ? d.customPerks.map((x) => String(x || '').trim()).filter(Boolean)
    : [];

  return {
    id,
    name: String(d.name || 'প্ল্যান'),
    priceMonthly:
      d.priceMonthly === null || d.priceMonthly === undefined
        ? 0
        : Math.max(0, Math.trunc(Number(d.priceMonthly))),
    priceYearly:
      d.priceYearly === null || d.priceYearly === undefined
        ? 0
        : Math.max(0, Math.trunc(Number(d.priceYearly))),
    storeLimit: Math.max(0, Math.trunc(Number(d.storeLimit ?? 0))),
    dailySessionCap: Math.max(0, Math.trunc(Number(d.dailySessionCap ?? 0))),
    deviceLimit: Math.max(0, Math.trunc(Number(d.deviceLimit ?? 0))),
    features,
    customPerks,
    visibleOnMarketing: Boolean(d.visibleOnMarketing),
    highlight: Boolean(d.highlight),
    archived: Boolean(d.archived),
    sortOrder: Math.max(0, Math.trunc(Number(d.sortOrder ?? 0))),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };
}

export function mapAddon(id: string, d: DocumentData): PayAddonDoc {
  const rawKind = String(d.kind || '+store');
  const kind: AddonKind =
    rawKind === '+device' || rawKind === '+dailySessions' ? rawKind : '+store';
  return {
    id,
    name: String(d.name || 'অ্যাড-অন'),
    kind,
    amount: Math.max(1, Math.trunc(Number(d.amount ?? 1))),
    price: Math.max(0, Math.trunc(Number(d.price ?? 0))),
    active: d.active !== undefined ? Boolean(d.active) : true,
    sortOrder: Math.max(0, Math.trunc(Number(d.sortOrder ?? 0))),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };
}

export function mapCoupon(id: string, d: DocumentData): PayCouponDoc {
  return {
    id,
    code: String(d.code || id).toUpperCase(),
    percentOff: Math.min(100, Math.max(1, Math.trunc(Number(d.percentOff ?? 10)))),
    expiresAtMs: parseTimestampMs(d.expiresAt),
    maxUses: Math.max(0, Math.trunc(Number(d.maxUses ?? 0))),
    planId: d.planId ? String(d.planId) : null,
    usedCount: Math.max(0, Math.trunc(Number(d.usedCount ?? 0))),
    active: d.active !== undefined ? Boolean(d.active) : true,
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };
}

export function mapPairingToken(id: string, d: DocumentData): PairingTokenDoc {
  return {
    id,
    code: String(d.code || ''),
    accountId: String(d.accountId || ''),
    deviceName: typeof d.deviceName === 'string' ? d.deviceName : undefined,
    expiresAtMs: parseTimestampMs(d.expiresAt) ?? Date.now(),
    usedAtMs: parseTimestampMs(d.usedAt),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };
}

export function mapChangelog(id: string, d: DocumentData): PayChangelogDoc {
  return {
    id,
    title: String(d.title || ''),
    body: String(d.body || ''),
    date: String(d.date || ''),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };
}

export function mapAccount(id: string, d: DocumentData): PayAccountDoc {
  const createdMs = parseTimestampMs(d.createdAt) ?? Date.now();
  const ownedAddons: OwnedAddonEntry[] = Array.isArray(d.ownedAddons)
    ? d.ownedAddons
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => {
          const rawKind = String(x.kind || '+store');
          const kind: AddonKind =
            rawKind === '+device' || rawKind === '+dailySessions' ? rawKind : '+store';
          return {
            addonId: String(x.addonId || ''),
            name: String(x.name || ''),
            kind,
            amount: Math.max(1, Math.trunc(Number(x.amount ?? 1))),
            purchasedAtMs: parseTimestampMs(x.purchasedAtMs ?? x.purchasedAt) ?? createdMs,
            expiresAtMs: parseTimestampMs(x.expiresAtMs ?? x.expiresAt),
          };
        })
    : [];

  return {
    id,
    email: String(d.email || ''),
    displayName: String(d.displayName || ''),
    isSuperAdmin: Boolean(d.isSuperAdmin),
    planStatus: (['trial', 'active', 'suspended'].includes(String(d.planStatus))
      ? String(d.planStatus)
      : 'trial') as PlanStatus,
    planTier: (d.planTier === 'pro' ? 'pro' : 'basic') as PlanTier,
    planId: d.planId ? String(d.planId) : null,
    trialEndsAtMs: parseTimestampMs(d.trialEndsAt) ?? createdMs + TRIAL_DURATION_MS,
    paidUntilMs: parseTimestampMs(d.paidUntil),
    dailySessionCap: Math.max(0, Math.trunc(Number(d.dailySessionCap ?? 200))),
    dailySessionCapOverride:
      d.dailySessionCapOverride === null || d.dailySessionCapOverride === undefined
        ? null
        : Math.max(0, Math.trunc(Number(d.dailySessionCapOverride))),
    storeLimitOverride:
      d.storeLimitOverride === null || d.storeLimitOverride === undefined
        ? null
        : Math.max(0, Math.trunc(Number(d.storeLimitOverride))),
    ownedAddons,
    activationSource:
      d.activationSource === 'purchase_claim' ||
      d.activationSource === 'admin_created' ||
      d.activationSource === 'self_registered'
        ? (d.activationSource as AccountActivationSource)
        : null,
    purchaseId: d.purchaseId ? String(d.purchaseId) : null,
    createdByAdminUid: d.createdByAdminUid ? String(d.createdByAdminUid) : null,
    appDownloadedAtMs: parseTimestampMs(d.appDownloadedAt),
    lastChangelogReadAtMs: parseTimestampMs(d.lastChangelogReadAt),
    tokensRevokedAtMs: parseTimestampMs(d.tokensRevokedAt),
    pendingEmailChange:
      d.pendingEmailChange &&
      typeof d.pendingEmailChange === 'object' &&
      typeof (d.pendingEmailChange as Record<string, unknown>).newEmail === 'string'
        ? {
            newEmail: String((d.pendingEmailChange as Record<string, unknown>).newEmail || '')
              .trim()
              .toLowerCase(),
            previousEmail: String(
              (d.pendingEmailChange as Record<string, unknown>).previousEmail || d.email || ''
            )
              .trim()
              .toLowerCase(),
            requestedAtMs:
              parseTimestampMs((d.pendingEmailChange as Record<string, unknown>).requestedAtMs) ??
              parseTimestampMs((d.pendingEmailChange as Record<string, unknown>).requestedAt) ??
              Date.now(),
          }
        : null,
    mergedFromUids: Array.isArray(d.mergedFromUids)
      ? d.mergedFromUids.map((x) => String(x || '').trim()).filter(Boolean)
      : [],
    createdAtMs: createdMs,
  };
}

export function mapStore(id: string, d: DocumentData): PayStoreDoc {
  const nums = (d.numbers || {}) as Record<string, unknown>;
  const en = (d.numberEnabled || {}) as Record<string, unknown>;
  const rawRoles = (d.memberRoles || {}) as Record<string, unknown>;
  const memberRoles: Record<string, StoreMemberRole> = {};
  for (const [k, v] of Object.entries(rawRoles)) {
    if (v === 'co-owner' || v === 'manager' || v === 'viewer') {
      memberRoles[k] = v;
    }
  }
  const rawEmails = (d.memberEmails || {}) as Record<string, unknown>;
  const memberEmails: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawEmails)) {
    if (typeof v === 'string') memberEmails[k] = v;
  }
  const memberUids = Array.isArray(d.memberUids)
    ? d.memberUids.map((x) => String(x)).filter(Boolean)
    : Object.keys(memberRoles);

  const legacyNumbers = {
    bkash: String(nums.bkash || ''),
    nagad: String(nums.nagad || ''),
    rocket: String(nums.rocket || ''),
    upay: String(nums.upay || ''),
  };
  const paymentAccounts = normalizePaymentAccounts(
    d.paymentAccounts && typeof d.paymentAccounts === 'object'
      ? (d.paymentAccounts as Record<string, never>)
      : undefined,
    legacyNumbers
  );
  const syncedNumbers = syncLegacyNumbersFromAccounts(paymentAccounts);
  const rawEnabled = {
    bkash: en.bkash !== undefined ? Boolean(en.bkash) : paymentAccounts.bkash.length > 0,
    nagad: en.nagad !== undefined ? Boolean(en.nagad) : paymentAccounts.nagad.length > 0,
    rocket: en.rocket !== undefined ? Boolean(en.rocket) : paymentAccounts.rocket.length > 0,
    upay: en.upay !== undefined ? Boolean(en.upay) : paymentAccounts.upay.length > 0,
  };
  const numberEnabled = enforceEnabledRequiresSavedNumber(rawEnabled, paymentAccounts);
  const rawLogoDataUrl = typeof d.logoDataUrl === 'string' ? d.logoDataUrl : '';

  const rawAccountId = typeof d.accountId === 'string' ? d.accountId.trim() : '';
  const rawType = typeof d.type === 'string' ? d.type.trim() : '';
  const rawOwnerUid = typeof d.ownerUid === 'string' ? d.ownerUid.trim() : '';
  const rawLegacyOwnerId = typeof d.ownerId === 'string' ? d.ownerId.trim() : '';
  const rawLegacyMerchantId = typeof d.merchantId === 'string' ? d.merchantId.trim() : '';
  const rawOwnerEmailTrimmed = typeof d.ownerEmail === 'string' ? d.ownerEmail.trim() : '';
  const rawOwnerEmail = rawOwnerEmailTrimmed.toLowerCase();

  const isPlatformStore =
    id === PLATFORM_SUBSCRIPTION_STORE_ID ||
    d.type === 'platform' ||
    rawAccountId === PLATFORM_STORE_ACCOUNT_ID;

  const resolvedNonPlatformAccountId =
    rawAccountId || rawOwnerUid || rawLegacyOwnerId || rawLegacyMerchantId;
  const resolvedOwnerUid = rawOwnerUid || rawLegacyOwnerId || rawLegacyMerchantId || null;

  return {
    id,
    accountId: isPlatformStore ? PLATFORM_STORE_ACCOUNT_ID : resolvedNonPlatformAccountId,
    ownerUid: resolvedOwnerUid,
    legacyOwnerId: rawLegacyOwnerId || null,
    legacyMerchantId: rawLegacyMerchantId || null,
    ownerEmail: rawOwnerEmail || null,
    rawOwnerEmail: rawOwnerEmailTrimmed,
    rawAccountId,
    rawType,
    name: String(d.name || 'স্টোর'),
    nameEn: typeof d.nameEn === 'string' ? d.nameEn.trim() : '',
    type: isPlatformStore
      ? 'platform'
      : d.type === 'own' && id !== LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID
        ? 'own'
        : 'customer',
    numbers: syncedNumbers,
    numberEnabled,
    paymentAccounts,
    paymentCategories: normalizeStorePaymentCategories(d.paymentCategories),
    bankDetails: normalizeStoreBankDetails(d.bankDetails),
    banglaQr: normalizeStoreBanglaQr(d.banglaQr),
    uniquePaisa: Boolean(d.uniquePaisa),
    sessionMinutes: Math.min(120, Math.max(5, Math.trunc(Number(d.sessionMinutes ?? 15)))),
    cancelRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      d.cancelRedirectDelaySeconds,
      DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
    ),
    successRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      d.successRedirectDelaySeconds,
      DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
    ),
    paymentPageTheme: normalizePaymentPageTheme(d.paymentPageTheme),
    storeKeyHash: String(d.storeKeyHash || ''),
    storeKeyLegacy: Boolean(d.storeKeyLegacy),
    storeKeyCreatedAtMs: parseTimestampMs(d.storeKeyCreatedAt),
    webhookUrl: String(d.webhookUrl || ''),
    webhookSecretSet: Boolean(d.webhookSecretSet),
    webhookSecretTail:
      typeof d.webhookSecretTail === 'string' && d.webhookSecretTail.trim()
        ? d.webhookSecretTail.trim().slice(-8)
        : null,
    webhookSecretCreatedAtMs: parseTimestampMs(d.webhookSecretCreatedAt),
    webhookUpdatedAtMs: parseTimestampMs(d.webhookUpdatedAt),
    lastWebhook:
      d.lastWebhook && typeof d.lastWebhook === 'object'
        ? (() => {
            const raw = d.lastWebhook as LastWebhookInfo;
            const cleanDest = formatWebhookDestinationHostPath(
              raw.url ?? raw.targetUrl ?? raw.destination ?? null
            );
            return {
              ...raw,
              ...(cleanDest ? { url: cleanDest } : {}),
            };
          })()
        : null,
    connectedWebsiteName:
      typeof d.connectedWebsiteName === 'string' ? d.connectedWebsiteName.trim().slice(0, 80) : '',
    lastWebhookSuccessAtMs:
      parseTimestampMs(d.lastWebhookSuccessAt) ??
      (d.lastWebhook && typeof d.lastWebhook === 'object' && (d.lastWebhook as LastWebhookInfo).ok
        ? parseTimestampMs((d.lastWebhook as LastWebhookInfo).at)
        : null),
    webhookFailureCount:
      typeof d.webhookFailureCount === 'number' && Number.isFinite(d.webhookFailureCount)
        ? Math.max(0, Math.trunc(d.webhookFailureCount))
        : d.lastWebhook &&
            typeof d.lastWebhook === 'object' &&
            (d.lastWebhook as LastWebhookInfo).ok === false
          ? 1
          : 0,
    logoUrl: (() => {
      const rawLogo = typeof d.logoUrl === 'string' ? d.logoUrl.trim() : '';
      if (!rawLogo) return '';
      const check = validateStoreLogoUrl(rawLogo);
      return check.valid ? check.normalized : rawLogo.slice(0, 512);
    })(),
    logoDataUrl: isValidLogoDataUrl(rawLogoDataUrl) ? rawLogoDataUrl : '',
    websiteUrl: validateStoreWebsiteUrl(typeof d.websiteUrl === 'string' ? d.websiteUrl : '').normalized,
    socialLinks: normalizeStoreSocialLinks(d.socialLinks),
    accentColor:
      typeof d.accentColor === 'string' && isValidHexColor(d.accentColor)
        ? d.accentColor
        : DEFAULT_STORE_ACCENT,
    memberRoles,
    memberEmails,
    memberUids,
    liveConfirmedManually: Boolean(d.liveConfirmedManually),
    status: isPlatformStore
      ? 'active'
      : d.suspended === true || d.status === 'suspended'
        ? 'suspended'
        : d.status === 'inactive'
          ? 'inactive'
          : 'active',
    suspended: isPlatformStore ? false : Boolean(d.suspended === true || d.status === 'suspended'),
    apiCredential:
      d.apiCredential && typeof d.apiCredential === 'object'
        ? {
            key: String(d.apiCredential.key || ''),
            secretMasked: String(d.apiCredential.secretMasked || ''),
            secretHash: String(d.apiCredential.secretHash || ''),
            createdAtMs: parseTimestampMs(d.apiCredential.createdAt) ?? Date.now(),
          }
        : null,
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function isPlatformOwnedStore(
  store: Pick<PayStoreDoc, 'id' | 'accountId' | 'type'> | null | undefined
): boolean {
  if (!store) return false;
  return (
    store.id === PLATFORM_SUBSCRIPTION_STORE_ID ||
    store.type === 'platform' ||
    store.accountId === PLATFORM_STORE_ACCOUNT_ID
  );
}

export function filterMerchantVisibleStores<
  T extends Pick<PayStoreDoc, 'id' | 'accountId' | 'type'>,
>(stores: ReadonlyArray<T>): T[] {
  return stores.filter((s) => !isPlatformOwnedStore(s));
}

export function buildPlatformSubscriptionStoreSeed(
  legacySource?: DocumentData | PayStoreDoc | null,
  nowMs = Date.now()
): PayStoreDoc {
  const mappedLegacy = legacySource
    ? mapStore(LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID, legacySource as DocumentData)
    : null;

  const hasValidLegacyBkash =
    Boolean(mappedLegacy) &&
    Array.isArray(mappedLegacy?.paymentAccounts?.bkash) &&
    (mappedLegacy?.paymentAccounts?.bkash.length ?? 0) > 0;

  const defaultPaymentAccounts = normalizePaymentAccounts({
    bkash: [
      {
        number: PLATFORM_SUBSCRIPTION_STORE_DEFAULT_BKASH,
        type: 'personal',
        actionType: 'send_money',
        active: true,
      },
    ],
    nagad: [],
    rocket: [],
    upay: [],
  });

  const paymentAccounts = hasValidLegacyBkash
    ? normalizePaymentAccounts(mappedLegacy?.paymentAccounts, mappedLegacy?.numbers)
    : defaultPaymentAccounts;

  const numbers = syncLegacyNumbersFromAccounts(paymentAccounts);
  const rawEnabled = hasValidLegacyBkash
    ? {
        bkash: Boolean(mappedLegacy?.numberEnabled.bkash),
        nagad: Boolean(mappedLegacy?.numberEnabled.nagad),
        rocket: Boolean(mappedLegacy?.numberEnabled.rocket),
        upay: Boolean(mappedLegacy?.numberEnabled.upay),
      }
    : {
        bkash: true,
        nagad: false,
        rocket: false,
        upay: false,
      };
  const numberEnabled = enforceEnabledRequiresSavedNumber(rawEnabled, paymentAccounts);

  return {
    id: PLATFORM_SUBSCRIPTION_STORE_ID,
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    name:
      mappedLegacy?.name && mappedLegacy.name !== 'স্টোর'
        ? mappedLegacy.name
        : PLATFORM_SUBSCRIPTION_STORE_DEFAULT_NAME,
    nameEn: mappedLegacy?.nameEn || '',
    type: 'platform',
    numbers,
    numberEnabled,
    paymentAccounts,
    paymentCategories: normalizeStorePaymentCategories(mappedLegacy?.paymentCategories),
    bankDetails: normalizeStoreBankDetails(mappedLegacy?.bankDetails),
    banglaQr: normalizeStoreBanglaQr(mappedLegacy?.banglaQr),
    uniquePaisa: mappedLegacy ? mappedLegacy.uniquePaisa : true,
    sessionMinutes: mappedLegacy ? mappedLegacy.sessionMinutes : 15,
    cancelRedirectDelaySeconds: mappedLegacy
      ? normalizeRedirectDelaySeconds(
          mappedLegacy.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        )
      : DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
    successRedirectDelaySeconds: mappedLegacy
      ? normalizeRedirectDelaySeconds(
          mappedLegacy.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        )
      : DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
    storeKeyHash: mappedLegacy?.storeKeyHash || 'platform_subscription_store_hash',
    storeKeyLegacy: false,
    storeKeyCreatedAtMs: mappedLegacy?.storeKeyCreatedAtMs ?? null,
    webhookUrl: mappedLegacy?.webhookUrl || '',
    webhookSecretSet: Boolean(mappedLegacy?.webhookSecretSet),
    webhookSecretTail: mappedLegacy?.webhookSecretTail ?? null,
    webhookSecretCreatedAtMs: mappedLegacy?.webhookSecretCreatedAtMs ?? null,
    webhookUpdatedAtMs: mappedLegacy?.webhookUpdatedAtMs ?? null,
    lastWebhook: mappedLegacy?.lastWebhook || null,
    connectedWebsiteName: mappedLegacy?.connectedWebsiteName || '',
    lastWebhookSuccessAtMs: mappedLegacy?.lastWebhookSuccessAtMs ?? null,
    webhookFailureCount: mappedLegacy?.webhookFailureCount ?? 0,
    logoUrl: mappedLegacy?.logoUrl || '',
    logoDataUrl: mappedLegacy?.logoDataUrl || '',
    websiteUrl: mappedLegacy?.websiteUrl || '',
    socialLinks: normalizeStoreSocialLinks(mappedLegacy?.socialLinks),
    accentColor: mappedLegacy?.accentColor || DEFAULT_STORE_ACCENT,
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    liveConfirmedManually: Boolean(mappedLegacy?.liveConfirmedManually),
    apiCredential: mappedLegacy?.apiCredential || null,
    createdAtMs: mappedLegacy?.createdAtMs || nowMs,
  };
}

export function isPlatformSubscriptionSession(
  session: Pick<PaySessionDoc, 'id' | 'storeId' | 'subscriptionItemType'>,
  subscriptionPurchases: ReadonlyArray<Pick<PaySubscriptionPurchaseDoc, 'sessionId'>> = []
): boolean {
  if (session.storeId === PLATFORM_SUBSCRIPTION_STORE_ID) return true;
  if (session.storeId === LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID) return true;
  if (session.subscriptionItemType) return true;
  return subscriptionPurchases.some((p) => p.sessionId === session.id);
}

export function mapSession(id: string, d: DocumentData): PaySessionDoc {
  const rawMethod = String(d.method || '').trim().toLowerCase();
  const method: WalletMethod | null = ['bkash', 'nagad', 'rocket', 'upay'].includes(rawMethod)
    ? (rawMethod as WalletMethod)
    : null;
  const rawBuyerEmail = typeof d.buyerEmail === 'string' ? d.buyerEmail.trim().toLowerCase() : '';
  return {
    id,
    accountId: String(d.accountId || ''),
    storeId: String(d.storeId || ''),
    orderId: String(d.orderId || ''),
    displayOrderId:
      typeof d.displayOrderId === 'string' && d.displayOrderId.trim()
        ? d.displayOrderId.trim()
        : null,
    method,
    number: String(d.number || ''),
    amountPaisa: Math.trunc(Number(d.amountPaisa || 0)),
    payablePaisa: Math.trunc(Number(d.payablePaisa || 0)),
    status: String(d.status || 'waiting') as PaySessionDoc['status'],
    trxId: d.trxId ? String(d.trxId) : null,
    sender: d.sender ? String(d.sender) : null,
    buyerEmail: rawBuyerEmail || null,
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    expiresAtMs: parseTimestampMs(d.expiresAt) ?? Date.now(),
    paidAtMs: parseTimestampMs(d.paidAt),
    source: d.source === 'manual' ? 'manual' : 'kenax',
    manual: Boolean(d.manual),
    manualNote: typeof d.manualNote === 'string' ? d.manualNote : undefined,
    successUrl: typeof d.successUrl === 'string' ? d.successUrl : undefined,
    returnUrl: typeof d.returnUrl === 'string' ? d.returnUrl : undefined,
    failUrl: typeof d.failUrl === 'string' ? d.failUrl : undefined,
    memberUids: Array.isArray(d.memberUids) ? d.memberUids.map(String) : undefined,
    isTest: Boolean(d.isTest),
    testType:
      d.testType === 'simulation' || d.testType === 'real' ? d.testType : undefined,
    testResult:
      d.testResult === 'pending' ||
      d.testResult === 'verified' ||
      d.testResult === 'verified_simulated' ||
      d.testResult === 'failed'
        ? d.testResult
        : undefined,
    failureReason: typeof d.failureReason === 'string' ? d.failureReason : null,
    expectedAmountPaisa:
      typeof d.expectedAmountPaisa === 'number' ? Math.trunc(d.expectedAmountPaisa) : null,
    receivedAmountPaisa:
      typeof d.receivedAmountPaisa === 'number' ? Math.trunc(d.receivedAmountPaisa) : null,
    simulated: Boolean(d.simulated),
    webhookFired: typeof d.webhookFired === 'boolean' ? d.webhookFired : undefined,
    subscriptionRefAccountId: d.subscriptionRefAccountId
      ? String(d.subscriptionRefAccountId)
      : null,
    subscriptionItemName: d.subscriptionItemName ? String(d.subscriptionItemName) : null,
    subscriptionItemType:
      d.subscriptionItemType === 'plan' || d.subscriptionItemType === 'addon'
        ? d.subscriptionItemType
        : null,
    subscriptionResultingPaidUntilMs: parseTimestampMs(d.subscriptionResultingPaidUntil),
    couponCode: d.couponCode ? String(d.couponCode) : null,
  };
}

function normalizeSmsReceivingPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  let normalized = digits;
  if (normalized.length === 13 && normalized.startsWith('8801')) {
    normalized = normalized.slice(2);
  } else if (normalized.length === 10 && normalized.startsWith('1')) {
    normalized = `0${normalized}`;
  }
  return /^01[3-9]\d{8}$/.test(normalized) ? normalized : null;
}

export function mapSms(id: string, d: DocumentData): PaySmsDoc {
  const matchResult = String(d.matchResult || 'unmatched') as PaySmsDoc['matchResult'];
  const matched = d.matched !== undefined ? Boolean(d.matched) : matchResult === 'matched';
  const rawReceiver =
    d.receiverNumber ??
    d.receivingNumber ??
    d.simNumber ??
    d.toNumber ??
    d.recipientNumber ??
    d.receiver ??
    d.walletNumber ??
    d.simPhone ??
    d.deviceNumber ??
    d.to ??
    null;
  const receiverNumber = normalizeSmsReceivingPhone(rawReceiver);
  return {
    id,
    accountId: String(d.accountId || ''),
    storeId: d.storeId ? String(d.storeId) : null,
    receiverNumber,
    method: String(d.method || 'bkash').toLowerCase() as WalletMethod,
    amountPaisa: Math.trunc(Number(d.amountPaisa || 0)),
    sender: String(d.sender || ''),
    trxId: String(d.trxId || ''),
    smsTimeMs: parseTimestampMs(d.smsTime),
    receivedAtMs: parseTimestampMs(d.receivedAt) ?? Date.now(),
    raw: String(d.raw || ''),
    matchResult,
    matched,
    dismissed: Boolean(d.dismissed),
    sessionId: d.sessionId ? String(d.sessionId) : null,
    simulated: Boolean(d.simulated),
  };
}

export function mapDevice(id: string, d: DocumentData): PayDeviceDoc {
  return {
    id,
    accountId: String(d.accountId || ''),
    storeId: d.storeId ? String(d.storeId) : null,
    name: String(d.name || ''),
    model: d.model ? String(d.model) : null,
    installId: d.installId ? String(d.installId) : null,
    keyHash: String(d.keyHash || ''),
    pairedAtMs: parseTimestampMs(d.pairedAt) ?? parseTimestampMs(d.createdAt),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    lastSeenAtMs: parseTimestampMs(d.lastSeenAt) ?? parseTimestampMs(d.lastSeen),
    active: Boolean(d.active),
  };
}

const VALID_ACTIVITY_TARGETS = [
  'account',
  'store',
  'platform',
  'plan',
  'addon',
  'coupon',
  'changelog',
  'device',
  'session',
  'app_release',
  'staff',
  'role',
  'merchant_note',
] as const;

export function mapActivity(id: string, d: DocumentData): PayActivityDoc {
  const rawTarget = String(d.targetType || 'platform');
  const targetType = (VALID_ACTIVITY_TARGETS as readonly string[]).includes(rawTarget)
    ? (rawTarget as PayActivityDoc['targetType'])
    : 'platform';

  const baseEntry: PayActivityDoc = {
    id,
    actorAccountId: String(d.actorAccountId || ''),
    actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : undefined,
    actorName: typeof d.actorName === 'string' ? d.actorName : null,
    actorRoleId: typeof d.actorRoleId === 'string' ? d.actorRoleId : null,
    actorRoleName: typeof d.actorRoleName === 'string' ? d.actorRoleName : null,
    accountId: typeof d.accountId === 'string' ? d.accountId : undefined,
    type: typeof d.type === 'string' ? d.type : undefined,
    action: String(d.action || ''),
    targetType,
    targetId: String(d.targetId || ''),
    detail: String(d.detail || ''),
    note: String(d.note || ''),
    ip: d.ip ? String(d.ip) : null,
    deviceInfo: d.deviceInfo ? String(d.deviceInfo) : null,
    deviceFingerprint: d.deviceFingerprint ? String(d.deviceFingerprint) : null,
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
  };

  return sanitizeActivityRecord(baseEntry);
}

export function mapAppRelease(id: string, d: DocumentData) {
  return {
    id,
    versionName: String(d.versionName || '').trim(),
    versionCode: Math.max(1, Math.trunc(Number(d.versionCode ?? 1))),
    apkUrl: String(d.apkUrl || '').trim(),
    storagePath: typeof d.storagePath === 'string' && d.storagePath.trim() ? d.storagePath.trim() : null,
    fileSize: Math.max(0, Math.trunc(Number(d.fileSize ?? 0))),
    releaseNotes: typeof d.releaseNotes === 'string' ? d.releaseNotes : '',
    mandatory: Boolean(d.mandatory),
    published: Boolean(d.published),
    publishedAtMs: parseTimestampMs(d.publishedAt),
    downloadCount: Math.max(0, Math.trunc(Number(d.downloadCount ?? 0))),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function mapStaffRole(id: string, d: DocumentData): StaffRoleDoc {
  return {
    id,
    name: String(d.name || 'রোল').trim(),
    rules: normalizeStaffRuleMatrix(d.rules),
    isStarter: Boolean(d.isStarter),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function mapStaffMember(id: string, d: DocumentData): StaffMemberDoc {
  const hasCustomOverride = Boolean(d.hasCustomOverride);
  const overrideRules =
    hasCustomOverride && d.overrideRules ? normalizeStaffRuleMatrix(d.overrideRules) : null;
  const effectiveRules = normalizeStaffRuleMatrix(d.effectiveRules ?? d.overrideRules);
  return {
    id,
    name: String(d.name || '').trim(),
    email: String(d.email || '').trim().toLowerCase(),
    phone: String(d.phone || '').trim(),
    roleId: String(d.roleId || '').trim(),
    roleName: String(d.roleName || 'রোল').trim(),
    hasCustomOverride,
    overrideRules,
    effectiveRules,
    status: d.status === 'disabled' ? 'disabled' : 'active',
    mustChangePassword: Boolean(d.mustChangePassword),
    lastLoginAtMs: parseTimestampMs(d.lastLoginAt),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function mapMerchantSupportNote(id: string, d: DocumentData): MerchantSupportNoteDoc {
  return {
    id,
    merchantAccountId: String(d.merchantAccountId || '').trim(),
    merchantEmail: String(d.merchantEmail || '').trim(),
    body: String(d.body || '').trim(),
    authorUid: String(d.authorUid || '').trim(),
    authorName: String(d.authorName || '').trim(),
    authorEmail: String(d.authorEmail || '').trim(),
    authorRoleName: String(d.authorRoleName || '').trim(),
    createdAtMs: parseTimestampMs(d.createdAt) ?? Date.now(),
    updatedAtMs: parseTimestampMs(d.updatedAt),
  };
}

export function mapBrowserSession(id: string, d: DocumentData): BrowserSessionDoc {
  const createdAtMs = parseTimestampMs(d.createdAt) ?? Date.now();
  return {
    id,
    accountId: String(d.accountId || '').trim(),
    portal: d.portal === 'admin' ? 'admin' : 'merchant',
    deviceLabel: String(d.deviceLabel || 'ব্রাউজার · ডিভাইস').trim(),
    browser: String(d.browser || 'ব্রাউজার').trim(),
    os: String(d.os || 'ডিভাইস').trim(),
    deviceFingerprint: String(d.deviceFingerprint || '').trim(),
    status: d.status === 'revoked' ? 'revoked' : 'active',
    createdAtMs,
    lastActiveAtMs: parseTimestampMs(d.lastActiveAt) ?? createdAtMs,
    revokedAtMs: parseTimestampMs(d.revokedAt),
  };
}



