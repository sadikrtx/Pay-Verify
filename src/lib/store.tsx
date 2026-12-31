import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getAdditionalUserInfo,
  getAuth,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  unlink,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref as storageRef } from 'firebase/storage';
import {
  adminFirebaseRuntime,
  createGoogleAuthProvider,
  firebaseProjectConfig,
  getPortalFirebaseRuntime,
  handleFirestoreError,
  merchantFirebaseRuntime,
  OperationType,
  type FirebasePortalScope,
} from './firebase';
import {
  generateDocId,
  generatePairingTokenCode,
  generateRotatedRevokedHash,
  generateStoreKey,
  hashEmailForDirectory,
  isSafeHttpUrl,
  sha256Hex,
} from './crypto';
import { normalizeBdPhone } from './money';
import {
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
import {
  applyNotificationReadState,
  buildAdminNotifications,
  countSessionsToday,
  countUnreadNotifications,
  dismissNotificationState,
  evaluateAccountPlan,
  getStorePermissions,
  isValidHexColor,
  markAllNotificationsReadState,
  markNotificationReadState,
  type AdminNotification,
  type EvaluatedAccountPlan,
  type NotificationReadStateMap,
  type NotificationWithStatus,
  type StorePermissions,
} from './platformLogic';
import {
  partitionSmsForAllStores,
  partitionSmsForStore,
  planSmsStoreReattribution,
  type StoreScopedSmsPartition,
} from './merchantTruth';
import {
  buildPairingQrPayload,
  buildSeededPlans,
  canCreateStoreUnderPlan,
  canPairAnotherDevice,
  computePairingTokenExpiry,
  computePausedStoreIds,
  detectNewLoginDevice,
  getBrowserDeviceInfo,
  normalizeLimitOverride,
  resolveEffectiveAccountPlan,
  type EffectiveAccountPlan,
} from './planEngine';
import {
  activityNeedsScrubbing,
  sanitizeActivityNote,
  sanitizeActivityText,
} from './activitySanitizer';
import {
  planA2PlanSystemMigration,
  planCollectionBackfill,
  planLegacySettingsMigration,
} from './migration';
import { formatWebhookDestinationHostPath } from './credentialFormat';
import {
  buildWorkerWebhookSecretFields,
  resolveWebhookUrlPreservingSaved,
} from './webhookConnection';
import { buildStoreOwnershipRepairPatch } from './storeOwnershipAudit';
import {
  cacheWorkerConfigLocally,
  createStoreApiCredentialViaWorker,
  createStoreViaWorker,
  createTestWorkerSession,
  createWorkerSession,
  fetchStoreApiCredentialStatus,
  normalizeWorkerBaseUrl,
  redeemSubscriptionClaimToken,
  resolvePublicWorkerBaseUrl,
  revokeStoreApiCredentialViaWorker,
  saveStoreViaWorker,
  submitSmsIngestWithSimulation,
  testStoreWebhookViaWorker,
  type StoreApiCredentialCreated,
  type StoreApiCredentialStatus,
} from './workerClient';
import {
  evaluateSmsAgainstSession,
  generateSampleWalletSms,
  getStoreEnabledMethodOptions,
  TEST_SESSION_TTL_MS,
  type GeneratedSampleWalletSms,
} from './testVerification';
import {
  buildPlatformSubscriptionStoreSeed,
  DEFAULT_PLATFORM_CONFIG,
  filterMerchantVisibleStores,
  isPlatformOwnedStore,
  mapAccount,
  mapActivity,
  mapAddon,
  mapAppRelease,
  mapChangelog,
  mapCoupon,
  mapDevice,
  mapLegacySettings,
  mapMerchantSupportNote,
  mapPairingToken,
  mapPlan,
  mapPlatformConfig,
  mapSession,
  mapSms,
  mapStaffMember,
  mapStaffRole,
  mapStore,
  mapSubscriptionPurchase,
} from './storeMappers';
import {
  buildReleaseFromPlatformConfig,
  buildSharedAppUpdateConfigPatch,
  isBlobUrl,
  PERMANENT_HTTPS_URL_ERROR_BN,
  pickLatestPublishedRelease,
  validatePermanentApkUrl,
  validateVersionCode,
  validateVersionName,
} from './appReleases';
import {
  ADMIN_NO_PERMISSION_ERROR_BN,
  SESSION_EXPIRED_3D_MESSAGE_BN,
  STAFF_USE_ADMIN_PORTAL_ERROR_BN,
  clearLegacySharedPortalStorage,
  clearPortalLastActiveAt,
  clearStoredPortalContext,
  clearTabBrowserSessionId,
  evaluatePortalSessionActivity,
  getPortalContextStorageKey,
  parseBrowserDeviceDetails,
  readStoredPortalContext,
  readTabBrowserSessionId,
  resolvePortalFromPath,
  writePortalLastActiveAt,
  writeStoredPortalContext,
  writeTabBrowserSessionId,
  type PortalContext,
} from './portalSession';
import {
  ADMIN_ACCESS_DENIED_BN,
  clearAdminSignInMethod,
  evaluateAdminAllowlist,
  hasVerifiedGoogleProviderForEmail,
  isSuperAdminEmailVerified,
  isVerifiedSuperAdminSession,
  readAdminSignInMethod,
  shouldRequireStaffPasswordChange,
  writeAdminSignInMethod,
  type AdminAllowlistDecision,
  type AdminSignInMethod,
} from './adminAccess';
import {
  ALL_STORES_SWITCHER_VALUE,
  buildPrettyMerchantUrl,
  clearPersistedSelectedStoreId,
  getStoreSlug,
  parseMerchantRouteUrl,
  readPersistedSelectedStoreId,
  resolveInitialStoreSelection,
  writePersistedSelectedStoreId,
  type MerchantSection,
} from './storeRouting';
import {
  applyStoreSettingsFreshOverlay,
  applyStoreSettingsFreshOverlays,
  clearAllStoreSettingsFreshOverlays,
  clearStoreSettingsFreshOverlay,
  pickNewerStoreDoc,
  recordStoreSettingsFreshOverlay,
} from './storeSettingsFreshness';
import type { StoreSettingsTab } from './storeSettingsTabs';
import {
  mapBrowserSession,
} from './storeMappers';
import {
  buildStarterStaffRoles,
  checkAdminPermission,
  normalizeStaffRuleMatrix,
  resolveStaffEffectiveRules,
} from './staffRoles';
import { normalizeLandingConfig } from './landingConfig';
import { selectMarketingVisiblePlans } from './funnelLogic';
import {
  assertStoreCanCreateSession,
  assertStoreCanMatchSms,
  buildMerchantStoreLifecycleAuditEntry,
  buildStoreSuspensionAuditEntry,
  evaluateStoreDeleteEligibility,
  isStoreInactive,
  isStoreSuspended,
  STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN,
  type StoreDeleteEligibilityResult,
} from './storeSuspension';
import {
  DEFAULT_STORE_ACCENT,
  isSuperAdminEmail,
  LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
  LEGACY_MIGRATED_STORE_ID,
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  SEEDED_PLAN_IDS,
  SUPER_ADMIN_EMAIL,
  TRIAL_DURATION_MS,
  type AddonKind,
  type AppReleaseDoc,
  type AppReleaseDraftInput,
  type BrowserSessionDoc,
  type BrowserSessionPortal,
  type ChatWidgetConfig,
  type ChatWidgetProvider,
  type LandingPageConfig,
  type LastWebhookInfo,
  type MerchantSupportNoteDoc,
  type PairingTokenDoc,
  type PayAccountDoc,
  type PayActivityDoc,
  type PayAddonDoc,
  type PayChangelogDoc,
  type PayCouponDoc,
  type PayDeviceDoc,
  type PaymentAccountsMap,
  type PaymentPageTheme,
  type NormalizedPaymentAccountsMap,
  type PayPlanDoc,
  type PayPlanFeatures,
  type PayPlatformConfig,
  type PaySessionDoc,
  type PaySmsDoc,
  type PayStoreDoc,
  type PaySubscriptionPurchaseDoc,
  type PlanStatus,
  type StaffActionKey,
  type StaffAreaKey,
  type StaffMemberDoc,
  type StaffMemberStatus,
  type StaffRoleDoc,
  type StaffRuleMatrix,
  type StoreBankDetails,
  type StoreBanglaQrConfig,
  type StoreMemberRole,
  type StorePaymentCategories,
  type StoreSocialLinks,
  type StoreType,
  type TestVerificationType,
  type WalletEnabledMap,
  type WalletMethod,
  type WalletNumbersMap,
  type WorkerCreateSessionResponse,
} from '../types/payment';
import {
  buildEmptyEnabledMap,
  buildEmptyPaymentAccounts,
  CHECKOUT_METHODS,
  enforceEnabledRequiresSavedNumber,
  isValidLogoDataUrl,
  MAX_CLAIM_WAIT_SECONDS,
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_PAYMENT_PAGE_THEME,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  MIN_CLAIM_WAIT_SECONDS,
  normalizeClaimWaitSeconds,
  normalizePaymentAccounts,
  normalizePaymentActionType,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  normalizeStoreSocialLinks,
  normalizeStoreThemeLookupName,
  sanitizeCustomInstruction,
  syncLegacyNumbersFromAccounts,
  validateRedirectDelaySecondsInput,
  validateStoreBanglaQr,
  validateStoreBankDetails,
  validateStoreLogoUrl,
  validateStoreSocialLinks,
  validateStoreWebsiteUrl,
} from './checkoutFlow';

export function getAutomatedTestRole(): 'superadmin' | 'merchant' | 'grace' | 'staff' | null {
  if (typeof window === 'undefined') return null;
  const val = new URLSearchParams(window.location.search).get('autostart');
  if (val === '1' || val === 'superadmin') return 'superadmin';
  if (val === 'merchant') return 'merchant';
  if (val === 'grace') return 'grace';
  if (val === 'staff') return 'staff';
  return null;
}

function isFirestorePermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : '';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /permission[-_\s]?denied|missing or insufficient permissions/i.test(msg);
}

function isFirestoreUnauthenticatedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : '';
  if (
    code === 'unauthenticated' ||
    code === 'firestore/unauthenticated' ||
    code === 'auth/user-token-expired' ||
    code === 'auth/invalid-user-token'
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /unauthenticated|user[-_\s]?token[-_\s]?expired|invalid[-_\s]?user[-_\s]?token/i.test(msg);
}

export interface AuthSecurityMetadata {
  creationTime: string | null;
  lastSignInTime: string | null;
  providerIds: string[];
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  googleEmail: string | null;
  googleEmailMatchesAccount: boolean;
  canUnlinkGoogle: boolean;
  emailVerified: boolean;
}

export interface PendingGoogleLinkChallenge {
  email: string;
  portal: 'buyer' | 'admin';
}

export interface PlanDraftInput {
  name: string;
  priceMonthly: number | null;
  priceYearly: number | null;
  storeLimit: number;
  dailySessionCap: number;
  deviceLimit: number;
  features: PayPlanFeatures;
  customPerks: string[];
  visibleOnMarketing: boolean;
  highlight: boolean;
  archived: boolean;
  sortOrder: number;
}

export interface AddonDraftInput {
  name: string;
  kind: AddonKind;
  amount: number;
  price: number;
  active: boolean;
  sortOrder: number;
}

export interface CouponDraftInput {
  code: string;
  percentOff: number;
  expiresAtMs: number | null;
  maxUses: number;
  planId: string | null;
  active: boolean;
}

interface PayVerifyContextValue {
  user: { uid: string; email: string; displayName: string } | null;
  authReady: boolean;
  authMetadata: AuthSecurityMetadata;
  dataLoading: boolean;
  platformConfig: PayPlatformConfig;
  account: PayAccountDoc | null;
  currentStaff: StaffMemberDoc | null;
  portalContext: PortalContext | null;
  routePortal: FirebasePortalScope;
  setRoutePortalScope: (portal: FirebasePortalScope) => void;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  isAdminPortalUser: boolean;
  mustChangeStaffPassword: boolean;
  adminSignInMethod: AdminSignInMethod;
  superAdminEmailVerificationPending: boolean;
  superAdminVerificationEmail: string | null;
  staffBlockedReason: string | null;
  clearStaffBlockedReason: () => void;
  canAdmin: (area: StaffAreaKey, action: StaffActionKey) => boolean;
  planEvaluation: EvaluatedAccountPlan | null;
  effectivePlan: EffectiveAccountPlan | null;
  plans: PayPlanDoc[];
  plansLoading: boolean;
  plansError: string | null;
  retryLoadPlans: () => void;
  visibleMarketingPlans: PayPlanDoc[];
  addons: PayAddonDoc[];
  coupons: PayCouponDoc[];
  changelog: PayChangelogDoc[];
  hasUnreadChangelog: boolean;
  accessibleStores: PayStoreDoc[];
  ownedStores: PayStoreDoc[];
  storesLoaded: boolean;
  pausedStoreIds: Set<string>;
  selectedStore: PayStoreDoc | null;
  selectedStoreId: string | null;
  isAllStoresOverview: boolean;
  selectedStorePermissions: StorePermissions;
  selectedStoreIsPaused: boolean;
  setSelectedStoreId: (
    storeId: string,
    options?: {
      section?: MerchantSection;
      settingsTab?: StoreSettingsTab | null;
      replaceHistory?: boolean;
      skipStorageWrite?: boolean;
      skipUrlUpdate?: boolean;
      storesOverride?: ReadonlyArray<PayStoreDoc>;
    }
  ) => void;
  selectAllStoresOverview: (options?: {
    section?: MerchantSection;
    settingsTab?: StoreSettingsTab | null;
    replaceHistory?: boolean;
    skipUrlUpdate?: boolean;
    skipStorageClear?: boolean;
  }) => void;
  accountSessions: PaySessionDoc[];
  storeSessions: PaySessionDoc[];
  subscriptionReceipts: PaySessionDoc[];
  subscriptionSessions: PaySessionDoc[];
  smsList: PaySmsDoc[];
  storeSmsPartition: StoreScopedSmsPartition;
  devices: PayDeviceDoc[];
  pairingTokens: PairingTokenDoc[];
  accountActivities: PayActivityDoc[];
  loginHistory: PayActivityDoc[];
  userSessions: BrowserSessionDoc[];
  currentBrowserSessionId: string | null;
  deviceRejectedAlerts: PayActivityDoc[];
  newDeviceLoginAlert: boolean;
  dismissNewDeviceLoginAlert: () => void;
  // Super Admin & Permitted Staff datasets (payment sessions & SMS strictly scoped to the platform store)
  allAccounts: PayAccountDoc[];
  allStores: PayStoreDoc[];
  allSessions: PaySessionDoc[];
  platformStoreSessions: PaySessionDoc[];
  platformStoreSms: PaySmsDoc[];
  allDevices: PayDeviceDoc[];
  activityLog: PayActivityDoc[];
  adminNotifications: NotificationWithStatus[];
  unreadAdminNotificationsCount: number;
  markAdminNotificationRead: (notificationId: string) => void;
  markAllAdminNotificationsRead: () => void;
  dismissAdminNotification: (notificationId: string) => void;
  subscriptionPurchases: PaySubscriptionPurchaseDoc[];
  staffRoles: StaffRoleDoc[];
  staffMembers: StaffMemberDoc[];
  merchantSupportNotes: MerchantSupportNoteDoc[];
  // Android App Releases (publishedAppRelease available to everyone; appReleases list for Super Admin / permitted staff)
  appReleases: AppReleaseDoc[];
  publishedAppRelease: AppReleaseDoc | null;
  appReleasesLoaded: boolean;
  // Auth & Security
  pendingGoogleLink: PendingGoogleLinkChallenge | null;
  signInWithGoogle: (portal?: 'buyer' | 'admin') => Promise<void>;
  completePendingGoogleLink: (password: string) => Promise<void>;
  cancelPendingGoogleLink: () => void;
  signInWithEmail: (
    email: string,
    password: string,
    portal?: 'buyer' | 'admin'
  ) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signUpFunnelAccount: (input: {
    email: string;
    password: string;
    displayName: string;
    mode: 'paid' | 'trial';
    purchaseId?: string;
    claimToken?: string;
  }) => Promise<{ email: string; planName: string }>;
  reauthenticateUser: (password?: string) => Promise<void>;
  linkGoogleAccount: () => Promise<{ linkedEmail: string }>;
  unlinkGoogleAccount: () => Promise<void>;
  changeOrSetAccountPassword: (input: {
    currentPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ mode: 'set' | 'changed' }>;
  requestAccountEmailChange: (input: {
    newEmail: string;
    currentPassword?: string;
  }) => Promise<{ newEmail: string; previousEmail: string; hadGoogleLinked: boolean }>;
  refreshAuthUserStatus: () => Promise<{ emailSynced: boolean; currentEmail: string }>;
  resendSuperAdminVerificationEmail: () => Promise<void>;
  signOutUser: () => Promise<void>;
  revokeUserSession: (sessionId: string) => Promise<void>;
  revokeOtherUserSessions: () => Promise<number>;
  signOutAllSessions: () => Promise<{ localSignedOut: boolean; workerRevocationPending: boolean }>;
  markChangelogRead: () => Promise<void>;
  completeStaffFirstLoginPasswordChange: (
    newPassword: string,
    currentTempPassword?: string
  ) => Promise<void>;
  // Stores
  createStore: (
    input: string | { name: string; logoDataUrl?: string; websiteUrl?: string }
  ) => Promise<{ store: PayStoreDoc; rawStoreKey: string }>;
  saveStorePaymentMethods: (
    storeId: string,
    paymentAccounts: PaymentAccountsMap,
    numberEnabled: WalletEnabledMap
  ) => Promise<void>;
  saveStorePaymentCategories: (
    storeId: string,
    input: {
      paymentCategories?: Partial<StorePaymentCategories>;
      bankDetails?: Partial<StoreBankDetails>;
      banglaQr?: Partial<StoreBanglaQrConfig>;
    }
  ) => Promise<void>;
  saveStoreSettings: (
    storeId: string,
    input: {
      name: string;
      nameEn?: string;
      numbers?: WalletNumbersMap;
      numberEnabled?: WalletEnabledMap;
      uniquePaisa: boolean;
      sessionMinutes: number;
      cancelRedirectDelaySeconds?: number;
      successRedirectDelaySeconds?: number;
      paymentPageTheme?: PaymentPageTheme;
      logoUrl: string;
      logoDataUrl?: string;
      websiteUrl?: string;
      socialLinks?: StoreSocialLinks;
      accentColor: string;
      webhookUrl?: string;
      webhookSecret?: string;
    }
  ) => Promise<void>;
  saveStoreWebhook: (
    storeId: string,
    input: {
      webhookUrl?: string;
      webhookSecret?: string;
      connectedWebsiteName?: string;
      websiteUrl?: string;
      clearWebhookUrl?: boolean;
      clearWebsiteUrl?: boolean;
      clearConnectedWebsiteName?: boolean;
    }
  ) => Promise<void>;
  testStoreWebhookConnection: (
    storeId: string
  ) => Promise<{ ok: boolean; status?: number | string; error?: string | null; atMs: number }>;
  savePaymentPageSettings: (
    storeId: string,
    input: {
      name: string;
      nameEn: string;
      logoUrl: string;
      logoDataUrl: string;
      numberEnabled?: WalletEnabledMap;
      paymentAccounts?: PaymentAccountsMap;
    }
  ) => Promise<void>;
  rotateStoreKey: (storeId: string) => Promise<string>;
  getCachedStoreApiCredentialStatus: (storeId: string) => StoreApiCredentialStatus | null;
  getStoreApiCredentialStatus: (
    storeId: string,
    options?: { force?: boolean }
  ) => Promise<StoreApiCredentialStatus>;
  generateStoreApiCredential: (storeId: string) => Promise<StoreApiCredentialCreated>;
  revokeStoreApiCredential: (storeId: string) => Promise<void>;
  markStoreLiveManually: (storeId: string) => Promise<void>;
  addStoreMember: (storeId: string, email: string, role: StoreMemberRole) => Promise<void>;
  removeStoreMember: (storeId: string, memberUid: string) => Promise<void>;
  setStoreActiveStatus: (storeId: string, active: boolean) => Promise<void>;
  checkStoreDeleteEligibility: (storeId: string) => Promise<StoreDeleteEligibilityResult>;
  deleteStore: (storeId: string) => Promise<void>;
  // Sessions & SMS
  createManualSessionViaWorker: (input: {
    storeId: string;
    orderId: string;
    amountPaisa: number;
    method: WalletMethod;
    storeKey: string;
    successUrl?: string;
    failUrl?: string;
  }) => Promise<WorkerCreateSessionResponse>;
  createTestVerificationSession: (input: {
    storeId: string;
    method: WalletMethod;
    amountPaisa: number;
    testType: TestVerificationType;
  }) => Promise<PaySessionDoc>;
  sendSimulatedTestSms: (sessionId: string) => Promise<{
    session: PaySessionDoc;
    sampleSms: GeneratedSampleWalletSms;
    webhookFired: boolean;
  }>;
  testHistoryClearedBeforeMs: number;
  clearTestHistory: () => void;
  cancelWaitingSession: (sessionId: string) => Promise<void>;
  manualConfirmSession: (sessionId: string, note: string) => Promise<void>;
  matchUnmatchedSmsToSession: (sms: PaySmsDoc, sessionId: string) => Promise<void>;
  dismissUnmatchedSms: (smsId: string) => Promise<void>;
  // Hard Device Binding (account-scoped)
  issueSingleUsePairingToken: (
    deviceName: string
  ) => Promise<{ token: PairingTokenDoc; qrPayload: string }>;
  revokeDevice: (deviceId: string) => Promise<void>;
  // Renewal / Upgrade / Add-ons / Coupon Preview
  lookupCouponForPreview: (rawCode: string) => Promise<PayCouponDoc | null>;
  initiateSubscriptionCheckout: (input: {
    itemType: 'plan' | 'addon';
    planId?: string;
    billingCycle?: 'monthly' | 'yearly';
    addonId?: string;
    method?: WalletMethod | null;
    couponCode?: string;
  }) => Promise<{ sessionId: string; paymentPath: string }>;
  // Super Admin & Granular Staff actions (all log payActivity with actorName + actorRoleName)
  adminSaveWorkerBaseUrl: (workerBaseUrl: string, note?: string) => Promise<void>;
  adminSavePlatformSettings: (
    input: {
      workerBaseUrl?: string;
      trialPlanId?: string;
      subscriptionStoreId?: string | null;
      brandLogoUrl?: string;
      brandLogoDataUrl?: string;
      supportWhatsApp?: string;
      supportPhone?: string;
      landing?: LandingPageConfig;
      chatWidget?: ChatWidgetConfig | null;
      claimWaitSeconds?: number;
    },
    note: string
  ) => Promise<void>;
  adminSaveChatWidgetConfig: (input: {
    provider: ChatWidgetProvider;
    embedCode: string;
  }) => Promise<void>;
  adminUpdateAccount: (
    targetAccountId: string,
    updates: {
      planStatus?: PlanStatus;
      planId?: string | null;
      paidUntilMs?: number | null;
      dailySessionCap?: number;
      dailySessionCapOverride?: number | null;
      storeLimitOverride?: number | null;
    },
    detail: string,
    note: string
  ) => Promise<void>;
  adminDeleteMerchantAccount: (targetAccountId: string, note: string) => Promise<void>;
  adminSetStoreSuspended: (storeId: string, suspended: boolean) => Promise<void>;
  adminRepairStoreOwnership: (storeId: string, targetAccountId: string) => Promise<void>;
  adminSavePlan: (
    draft: PlanDraftInput,
    existingPlanId?: string,
    note?: string
  ) => Promise<PayPlanDoc>;
  adminReorderPlans: (
    firstPlanId: string,
    firstSortOrder: number,
    secondPlanId: string,
    secondSortOrder: number
  ) => Promise<void>;
  adminArchivePlan: (planId: string, archived: boolean, note?: string) => Promise<void>;
  adminDeletePlan: (planId: string, note?: string) => Promise<void>;
  adminSaveAddon: (
    draft: AddonDraftInput,
    existingAddonId?: string,
    note?: string
  ) => Promise<PayAddonDoc>;
  adminSaveCoupon: (
    draft: CouponDraftInput,
    existingCouponId?: string,
    note?: string
  ) => Promise<PayCouponDoc>;
  adminToggleCouponActive: (couponId: string, active: boolean) => Promise<void>;
  adminDeleteCoupon: (couponId: string) => Promise<void>;
  adminSaveChangelog: (
    draft: { title: string; body: string; date: string },
    existingEntryId?: string
  ) => Promise<PayChangelogDoc>;
  adminDeleteChangelog: (entryId: string) => Promise<void>;
  adminSaveAppRelease: (
    draft: AppReleaseDraftInput,
    existingReleaseId?: string
  ) => Promise<AppReleaseDoc>;
  adminTogglePublishAppRelease: (releaseId: string, publish: boolean) => Promise<void>;
  adminDeleteAppRelease: (releaseId: string) => Promise<void>;
  recordAppReleaseDownload: (releaseId: string) => Promise<void>;
  adminVerifyOrNotePaymentSession: (
    sessionId: string,
    updates: {
      status?: 'paid' | 'failed' | 'cancelled' | 'waiting';
      trxId?: string | null;
      manualNote: string;
    }
  ) => Promise<void>;
  adminDeletePaymentSession: (sessionId: string, note?: string) => Promise<void>;
  adminMatchPlatformSmsToSession: (sms: PaySmsDoc, sessionId: string) => Promise<void>;
  adminDismissPlatformSms: (smsId: string) => Promise<void>;
  saveMerchantSupportNote: (
    input: { merchantAccountId: string; merchantEmail: string; body: string },
    existingNoteId?: string
  ) => Promise<MerchantSupportNoteDoc>;
  deleteMerchantSupportNote: (noteId: string) => Promise<void>;
  logAdminReportExport: (reportLabelBn: string) => Promise<void>;
  // Super Admin ONLY: Staff & Custom Roles management (Parts A–E)
  adminSaveStaffRole: (
    input: { name: string; rules: StaffRuleMatrix; isStarter?: boolean },
    existingRoleId?: string
  ) => Promise<StaffRoleDoc>;
  adminDuplicateStaffRole: (roleId: string) => Promise<StaffRoleDoc>;
  adminDeleteStaffRole: (roleId: string) => Promise<void>;
  adminCreateStaffAccount: (input: {
    name: string;
    email: string;
    phone: string;
    tempPassword: string;
    roleId: string;
    hasCustomOverride: boolean;
    overrideRules: StaffRuleMatrix | null;
  }) => Promise<StaffMemberDoc>;
  adminUpdateStaffMember: (
    staffUid: string,
    input: {
      name?: string;
      phone?: string;
      roleId: string;
      hasCustomOverride: boolean;
      overrideRules: StaffRuleMatrix | null;
    }
  ) => Promise<void>;
  adminToggleStaffStatus: (staffUid: string, nextStatus: StaffMemberStatus) => Promise<void>;
  adminSendStaffPasswordReset: (staffUid: string) => Promise<void>;
  adminRotateStaffTempPassword: (
    staffUid: string,
    previousPassword: string,
    newTempPassword: string
  ) => Promise<void>;
  adminRemoveStaffMember: (staffUid: string) => Promise<void>;
}

const PayVerifyContext = createContext<PayVerifyContextValue | null>(null);

export const PayVerifyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const autoRole = useMemo(() => getAutomatedTestRole(), []);
  const isAutoTest = autoRole !== null;
  const loginLoggedUidRef = useRef<string | null>(null);
  const autoTestApiCredsRef = useRef<Map<string, StoreApiCredentialStatus>>(new Map());

  const [routePortal, setRoutePortalState] = useState<FirebasePortalScope>(() =>
    typeof window !== 'undefined' ? resolvePortalFromPath(window.location.pathname) : 'merchant'
  );
  const routePortalRef = useRef<FirebasePortalScope>(routePortal);
  routePortalRef.current = routePortal;

  const activeRuntime = useMemo(() => getPortalFirebaseRuntime(routePortal), [routePortal]);
  const activeAuth = activeRuntime.auth;
  const activeDb = activeRuntime.db;
  const activeStorage = activeRuntime.storage;

  const getDb = useCallback(() => getPortalFirebaseRuntime(routePortalRef.current).db, []);
  const getPortalAuth = useCallback(
    () => getPortalFirebaseRuntime(routePortalRef.current).auth,
    []
  );
  const getPortalStorage = useCallback(
    () => getPortalFirebaseRuntime(routePortalRef.current).storage,
    []
  );
  const reportFirestoreError = useCallback(
    (error: unknown, operationType: OperationType, path: string | null): never =>
      handleFirestoreError(
        error,
        operationType,
        path,
        getPortalFirebaseRuntime(routePortalRef.current).auth
      ),
    []
  );

  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(isAutoTest);
  const [authRefreshTick, setAuthRefreshTick] = useState(0);
  const [pendingGoogleLink, setPendingGoogleLink] = useState<PendingGoogleLinkChallenge | null>(
    null
  );
  const pendingGoogleCredentialRef = useRef<AuthCredential | null>(null);
  const [dataLoading, setDataLoading] = useState(!isAutoTest);
  const [portalContext, setPortalContext] = useState<PortalContext | null>(() => {
    if (!isAutoTest) return null;
    if (autoRole === 'staff') return 'admin';
    if (
      autoRole === 'superadmin' &&
      typeof window !== 'undefined' &&
      window.location.pathname.startsWith('/admin')
    ) {
      return 'admin';
    }
    return 'merchant';
  });
  const [sessionExpiredNotices, setSessionExpiredNotices] = useState<
    Record<PortalContext, string | null>
  >({ merchant: null, admin: null });
  const setPortalSessionExpiredNotice = useCallback(
    (portal: PortalContext, msg: string | null) => {
      setSessionExpiredNotices((prev) =>
        prev[portal] === msg ? prev : { ...prev, [portal]: msg }
      );
    },
    []
  );
  const clearSessionExpiredMessage = useCallback(() => {
    setPortalSessionExpiredNotice(routePortalRef.current, null);
  }, [setPortalSessionExpiredNotice]);

  const [platformConfig, setPlatformConfig] = useState<PayPlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [plans, setPlans] = useState<PayPlanDoc[]>(() => (isAutoTest ? buildSeededPlans() : []));
  const [plansLoading, setPlansLoading] = useState<boolean>(() => !isAutoTest);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [plansReloadTick, setPlansReloadTick] = useState<number>(0);
  const hasLoadedPlansRef = useRef<boolean>(isAutoTest);
  const [addons, setAddons] = useState<PayAddonDoc[]>([]);
  const [coupons, setCoupons] = useState<PayCouponDoc[]>([]);
  const [changelog, setChangelog] = useState<PayChangelogDoc[]>([]);

  const retryLoadPlans = useCallback(() => {
    setPlansError(null);
    setPlansLoading(true);
    setPlansReloadTick((t) => t + 1);
  }, []);

  const [staffRoles, setStaffRoles] = useState<StaffRoleDoc[]>(() =>
    isAutoTest ? buildStarterStaffRoles() : []
  );
  const [staffMembers, setStaffMembers] = useState<StaffMemberDoc[]>(() => {
    if (!isAutoTest || autoRole !== 'staff') return [];
    const starters = buildStarterStaffRoles();
    const supportRole = starters[1] || starters[0];
    return [
      {
        id: 'staff_test_uid',
        name: 'রাফি আহমেদ',
        email: 'staff@example.com',
        phone: '01711000000',
        roleId: supportRole.id,
        roleName: supportRole.name,
        hasCustomOverride: false,
        overrideRules: null,
        effectiveRules: supportRole.rules,
        status: 'active',
        mustChangePassword: false,
        lastLoginAtMs: Date.now(),
        createdAtMs: Date.now() - 86_400_000,
        updatedAtMs: Date.now(),
      },
    ];
  });
  const [currentStaff, setCurrentStaff] = useState<StaffMemberDoc | null>(() => {
    if (!isAutoTest || autoRole !== 'staff') return null;
    const starters = buildStarterStaffRoles();
    const supportRole = starters[1] || starters[0];
    return {
      id: 'staff_test_uid',
      name: 'রাফি আহমেদ',
      email: 'staff@example.com',
      phone: '01711000000',
      roleId: supportRole.id,
      roleName: supportRole.name,
      hasCustomOverride: false,
      overrideRules: null,
      effectiveRules: supportRole.rules,
      status: 'active',
      mustChangePassword: false,
      lastLoginAtMs: Date.now(),
      createdAtMs: Date.now() - 86_400_000,
      updatedAtMs: Date.now(),
    };
  });
  const [staffBlockedReason, setStaffBlockedReason] = useState<string | null>(null);
  const [adminSignInMethod, setAdminSignInMethod] = useState<AdminSignInMethod>('unknown');
  const [superAdminVerificationState, setSuperAdminVerificationState] = useState<{
    required: boolean;
    email: string | null;
  }>({ required: false, email: null });
  const superAdminVerificationSentUidRef = useRef<string | null>(null);
  const [merchantSupportNotes, setMerchantSupportNotes] = useState<MerchantSupportNoteDoc[]>([]);

  const [account, setAccount] = useState<PayAccountDoc | null>(() => {
    if (!isAutoTest) return null;
    if (autoRole === 'staff') return null;
    const now = Date.now();
    if (autoRole === 'merchant') {
      return {
        id: 'merchant_test_uid',
        email: 'shop@example.com',
        displayName: 'টেস্ট মার্চেন্ট',
        isSuperAdmin: false,
        planStatus: 'active',
        planTier: 'basic',
        planId: SEEDED_PLAN_IDS.starter,
        trialEndsAtMs: now + TRIAL_DURATION_MS,
        paidUntilMs: now + 20 * 24 * 60 * 60 * 1000,
        dailySessionCap: 100,
        dailySessionCapOverride: null,
        storeLimitOverride: null,
        ownedAddons: [],
        lastChangelogReadAtMs: null,
        tokensRevokedAtMs: null,
        createdAtMs: now - 3 * 24 * 60 * 60 * 1000,
      };
    }
    if (autoRole === 'grace') {
      return {
        id: 'grace_test_uid',
        email: 'grace@example.com',
        displayName: 'গ্রেস মার্চেন্ট',
        isSuperAdmin: false,
        planStatus: 'active',
        planTier: 'basic',
        planId: SEEDED_PLAN_IDS.starter,
        trialEndsAtMs: now - 10 * 24 * 60 * 60 * 1000,
        paidUntilMs: now - 24 * 60 * 60 * 1000, // 1 day past -> 2 days grace left
        dailySessionCap: 100,
        dailySessionCapOverride: null,
        storeLimitOverride: null,
        ownedAddons: [],
        lastChangelogReadAtMs: null,
        tokensRevokedAtMs: null,
        createdAtMs: now - 40 * 24 * 60 * 60 * 1000,
      };
    }
    return {
      id: 'super_test_uid',
      email: SUPER_ADMIN_EMAIL,
      displayName: 'Sadik (মালিক)',
      isSuperAdmin: true,
      planStatus: 'active',
      planTier: 'pro',
      planId: SEEDED_PLAN_IDS.vip,
      trialEndsAtMs: now + TRIAL_DURATION_MS,
      paidUntilMs: null,
      dailySessionCap: 2000,
      dailySessionCapOverride: null,
      storeLimitOverride: null,
      ownedAddons: [],
      lastChangelogReadAtMs: null,
      tokensRevokedAtMs: null,
      createdAtMs: now,
    };
  });

  const [ownedStores, setOwnedStores] = useState<PayStoreDoc[]>(() => {
    if (!isAutoTest || !account) return [];
    const searchParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const prompt64Fixture = searchParams?.get('smsFixture') === 'prompt64';
    const prompt65Fixture = searchParams?.get('lifecycleFixture') === 'prompt65';
    const baseStore: PayStoreDoc = {
      id: 'store_autotest_1',
      accountId: account.id,
      name: 'স্বপ্ন শপ',
      nameEn: 'Shopno Shop',
      type: 'customer',
      status: 'active',
      suspended: false,
      numbers: {
        bkash: '01711223344',
        nagad: '01811223344',
        rocket: '01911223344',
        upay: '',
      },
      numberEnabled: {
        bkash: true,
        nagad: true,
        rocket: true,
        upay: false,
      },
      paymentAccounts: {
        bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
        nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
        rocket: [{ number: '01911223344', type: 'agent', actionType: 'cash_out', active: true }],
        upay: [],
      },
      uniquePaisa: false,
      sessionMinutes: 15,
      storeKeyHash: 'a'.repeat(64),
      webhookUrl: 'https://shop.example.com/api/payverify-webhook',
      webhookSecretSet: false,
      lastWebhook: null,
      logoUrl: '',
      accentColor: DEFAULT_STORE_ACCENT,
      memberRoles: {},
      memberEmails: {},
      memberUids: [],
      createdAtMs: Date.now() - 86_400_000,
    };
    if (prompt65Fixture) {
      return [
        {
          ...baseStore,
          id: 'store_p65_active',
          name: 'সবুজ মার্ট',
          nameEn: 'Sobuj Mart',
          status: 'active',
          suspended: false,
        },
        {
          ...baseStore,
          id: 'store_p65_empty',
          name: 'নতুন বুটিক',
          nameEn: 'Notun Boutique',
          status: 'active',
          suspended: false,
          webhookUrl: '',
        },
        {
          ...baseStore,
          id: 'store_p65_inactive',
          name: 'বন্ধ দোকান',
          nameEn: 'Bondho Dokan',
          status: 'inactive',
          suspended: false,
          webhookUrl: '',
        },
        {
          ...baseStore,
          id: 'store_p65_suspended',
          name: 'স্থগিত শপ',
          nameEn: 'Suspended Shop',
          status: 'suspended',
          suspended: true,
          webhookUrl: '',
        },
      ];
    }
    if (!prompt64Fixture) return [baseStore];
    return [
      baseStore,
      {
        ...baseStore,
        id: 'store_autotest_2',
        name: 'দ্বিতীয় স্টোর',
        nameEn: 'Second Store',
        numbers: {
          bkash: '01799887766',
          nagad: '01811223344',
          rocket: '',
          upay: '',
        },
        numberEnabled: {
          bkash: true,
          nagad: true,
          rocket: false,
          upay: false,
        },
        paymentAccounts: {
          bkash: [{ number: '01799887766', type: 'personal', actionType: 'send_money', active: true }],
          nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
          rocket: [],
          upay: [],
        },
      },
    ];
  });
  const [sharedStores, setSharedStores] = useState<PayStoreDoc[]>([]);
  const [ownedStoresLoaded, setOwnedStoresLoaded] = useState<boolean>(isAutoTest);
  const [sharedStoresLoaded, setSharedStoresLoaded] = useState<boolean>(isAutoTest);
  const [storeSelectionResolvedForUid, setStoreSelectionResolvedForUid] = useState<string | null>(
    null
  );
  const [testHistoryClearedBeforeMs, setTestHistoryClearedBeforeMs] = useState<number>(0);
  const [selectedStoreId, setSelectedStoreIdState] = useState<string | null>(null);
  const [isAllStoresOverview, setIsAllStoresOverview] = useState<boolean>(false);
  const accessibleStoresRef = useRef<PayStoreDoc[]>([]);
  const [currentBrowserSessionId, setCurrentBrowserSessionId] = useState<string | null>(() =>
    isAutoTest ? 'sess_autotest_current' : null
  );
  const [userSessions, setUserSessions] = useState<BrowserSessionDoc[]>(() => {
    if (!isAutoTest) return [];
    const testUid =
      autoRole === 'staff'
        ? 'staff_test_uid'
        : account?.id || 'super_test_uid';
    const testPortal: BrowserSessionPortal =
      autoRole === 'staff' ||
      (autoRole === 'superadmin' &&
        typeof window !== 'undefined' &&
        window.location.pathname.startsWith('/admin'))
        ? 'admin'
        : 'merchant';
    const now = Date.now();
    return [
      {
        id: 'sess_autotest_current',
        accountId: testUid,
        portal: testPortal,
        deviceLabel: 'Chrome · Windows',
        browser: 'Chrome',
        os: 'Windows',
        deviceFingerprint: 'autotest_fp_1',
        status: 'active',
        createdAtMs: now - 300_000,
        lastActiveAtMs: now - 15_000,
        revokedAtMs: null,
      },
      {
        id: 'sess_autotest_other_browser',
        accountId: testUid,
        portal: testPortal,
        deviceLabel: 'Chrome · Android',
        browser: 'Chrome',
        os: 'Android',
        deviceFingerprint: 'autotest_fp_2',
        status: 'active',
        createdAtMs: now - 3_600_000,
        lastActiveAtMs: now - 120_000,
        revokedAtMs: null,
      },
    ];
  });

  const [ownedSessions, setOwnedSessions] = useState<PaySessionDoc[]>(() => {
    if (!isAutoTest || !account) return [];
    const prompt65Fixture =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('lifecycleFixture') === 'prompt65';
    if (!prompt65Fixture) return [];
    const now = Date.now();
    return [
      {
        id: 'sess_p65_paid_1',
        accountId: account.id,
        storeId: 'store_p65_active',
        orderId: 'ORD-P65-1',
        method: 'bkash',
        number: '01711223344',
        amountPaisa: 120000,
        payablePaisa: 120000,
        status: 'paid',
        trxId: 'P65TRX0001',
        sender: '01755001122',
        createdAtMs: now - 7_200_000,
        expiresAtMs: now - 6_300_000,
        paidAtMs: now - 7_000_000,
        source: 'manual',
      },
      {
        id: 'sess_p65_paid_2',
        accountId: account.id,
        storeId: 'store_p65_active',
        orderId: 'ORD-P65-2',
        method: 'bkash',
        number: '01711223344',
        amountPaisa: 85000,
        payablePaisa: 85000,
        status: 'paid',
        trxId: 'P65TRX0002',
        sender: '01755003344',
        createdAtMs: now - 3_600_000,
        expiresAtMs: now - 2_700_000,
        paidAtMs: now - 3_500_000,
        source: 'manual',
      },
    ];
  });
  const [sharedSessions, setSharedSessions] = useState<PaySessionDoc[]>([]);
  const [subscriptionSessions, setSubscriptionSessions] = useState<PaySessionDoc[]>([]);
  const [smsList, setSmsList] = useState<PaySmsDoc[]>(() => {
    if (!isAutoTest || !account) return [];
    const prompt64Fixture =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('smsFixture') === 'prompt64';
    if (!prompt64Fixture) return [];
    const now = Date.now();
    return [
      {
        id: 'sms_p64_4989',
        accountId: account.id,
        storeId: null,
        receiverNumber: '01711223344',
        method: 'bkash',
        amountPaisa: 498900,
        sender: '01755667788',
        trxId: 'DKT25YZVH0',
        smsTimeMs: now - 3600_000,
        receivedAtMs: now - 3600_000,
        raw: 'You have received Tk 4,989.00 from 01755667788. Fee Tk 0.00. Balance Tk 19,200.00. TrxID DKT25YZVH0 at 29/11/2026 15:51',
        matchResult: 'unmatched',
        matched: false,
        dismissed: false,
        sessionId: null,
        simulated: false,
      },
      {
        id: 'sms_p64_shared',
        accountId: account.id,
        storeId: null,
        receiverNumber: '01811223344',
        method: 'nagad',
        amountPaisa: 125000,
        sender: '01933445566',
        trxId: 'NGD88SHARED1',
        smsTimeMs: now - 1800_000,
        receivedAtMs: now - 1800_000,
        raw: 'Money Received. Amount: Tk 1,250.00 Sender: 01933445566 TxnID: NGD88SHARED1 Balance: Tk 8,400.00',
        matchResult: 'unmatched',
        matched: false,
        dismissed: false,
        sessionId: null,
        simulated: false,
      },
    ];
  });
  const [devices, setDevices] = useState<PayDeviceDoc[]>([]);
  const [pairingTokens, setPairingTokens] = useState<PairingTokenDoc[]>([]);
  const [accountActivities, setAccountActivities] = useState<PayActivityDoc[]>([]);
  const [newDeviceLoginAlert, setNewDeviceLoginAlert] = useState(false);

  // Super Admin collections
  const [allAccounts, setAllAccounts] = useState<PayAccountDoc[]>(() =>
    account ? [account] : []
  );
  const [allStores, setAllStores] = useState<PayStoreDoc[]>(() =>
    isAutoTest ? [buildPlatformSubscriptionStoreSeed(), ...ownedStores] : []
  );
  const [platformDirectSessions, setPlatformDirectSessions] = useState<PaySessionDoc[]>([]);
  const [platformSubscriptionTypeSessions, setPlatformSubscriptionTypeSessions] = useState<
    PaySessionDoc[]
  >([]);
  const [platformPurchaseLinkedSessions, setPlatformPurchaseLinkedSessions] = useState<
    PaySessionDoc[]
  >([]);
  const [platformStoreSmsByStore, setPlatformStoreSmsByStore] = useState<PaySmsDoc[]>([]);
  const [platformStoreSmsByAccount, setPlatformStoreSmsByAccount] = useState<PaySmsDoc[]>([]);
  const [allDevices, setAllDevices] = useState<PayDeviceDoc[]>([]);
  const [activityLog, setActivityLog] = useState<PayActivityDoc[]>([]);
  const [subscriptionPurchases, setSubscriptionPurchases] = useState<PaySubscriptionPurchaseDoc[]>([]);
  const [appReleases, setAppReleases] = useState<AppReleaseDoc[]>([]);
  const [publishedReleasesSnapshot, setPublishedReleasesSnapshot] = useState<AppReleaseDoc[]>([]);
  const [appReleasesLoaded, setAppReleasesLoaded] = useState(isAutoTest);

  const platformStoreSessions = useMemo(() => {
    const map = new Map<string, PaySessionDoc>();
    for (const s of platformPurchaseLinkedSessions) map.set(s.id, s);
    for (const s of platformSubscriptionTypeSessions) map.set(s.id, s);
    for (const s of platformDirectSessions) map.set(s.id, s);
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [platformDirectSessions, platformSubscriptionTypeSessions, platformPurchaseLinkedSessions]);

  // Strict per-owner guarantee: admin portal `allSessions` is strictly scoped to platform store sessions only.
  const allSessions = platformStoreSessions;

  const platformStoreSms = useMemo(() => {
    const map = new Map<string, PaySmsDoc>();
    for (const m of platformStoreSmsByAccount) map.set(m.id, m);
    for (const m of platformStoreSmsByStore) map.set(m.id, m);
    return Array.from(map.values()).sort((a, b) => b.receivedAtMs - a.receivedAtMs);
  }, [platformStoreSmsByStore, platformStoreSmsByAccount]);

  const clearPlatformPaymentSlices = useCallback(() => {
    setPlatformDirectSessions([]);
    setPlatformSubscriptionTypeSessions([]);
    setPlatformPurchaseLinkedSessions([]);
    setPlatformStoreSmsByStore([]);
    setPlatformStoreSmsByAccount([]);
  }, []);

  const funnelSignupInProgressRef = useRef(false);
  const adminPortalCheckingRef = useRef(false);
  const buyerPortalCheckingRef = useRef(false);
  const apiCredentialCacheRef = useRef<Map<string, StoreApiCredentialStatus>>(new Map());
  const apiCredentialInflightRef = useRef<Map<string, Promise<StoreApiCredentialStatus>>>(
    new Map()
  );
  const scrubbedActivityIdsRef = useRef<Set<string>>(new Set());
  const reattributedSmsIdsRef = useRef<Set<string>>(new Set());
  const pendingCreateStoreIdsRef = useRef<Set<string>>(new Set());
  const planSaveInflightRef = useRef<Map<string, Promise<PayPlanDoc>>>(new Map());

  const clearStaffBlockedReason = useCallback(() => setStaffBlockedReason(null), []);

  const refreshSuperAdminTokenIfNeeded = useCallback(async (u: User): Promise<void> => {
    const emailLower = normalizeAuthEmail(u.email);
    if (!isSuperAdminEmail(emailLower)) return;
    try {
      await reload(u);
    } catch {
      // Non-fatal on transient offline/network error
    }
    try {
      await u.getIdToken(true);
    } catch {
      // Non-fatal on transient offline/network error
    }
  }, []);

  const clearSuperAdminVerificationHold = useCallback((resetSentGuard = false) => {
    setSuperAdminVerificationState({ required: false, email: null });
    if (resetSentGuard) {
      superAdminVerificationSentUidRef.current = null;
    }
  }, []);

  const enterSuperAdminVerificationHold = useCallback(
    async (u: User) => {
      const emailDisplay = normalizeAuthEmail(u.email) || u.email || null;
      // Preserve strict pre-verification lock: zero admin portal context or datasets ever render
      clearStoredPortalContext('admin');
      clearPortalLastActiveAt('admin', u.uid);
      clearTabBrowserSessionId('admin');
      setPortalContext(null);
      setAccount(null);
      setCurrentStaff(null);
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      setCoupons([]);
      setStaffBlockedReason(null);
      setDataLoading(false);

      // Automatically send Firebase verification email once on reaching this screen
      if (superAdminVerificationSentUidRef.current !== u.uid) {
        superAdminVerificationSentUidRef.current = u.uid;
        try {
          await sendEmailVerification(u);
        } catch {
          // Even if Firebase rate-limits an immediate duplicate send, keep recovery screen with resend CTA
        }
      }

      setSuperAdminVerificationState({ required: true, email: emailDisplay });
      setFbUser(u);
      setAuthReady(true);
    },
    [clearPlatformPaymentSlices]
  );

  const setRoutePortalScope = useCallback(
    (nextPortal: FirebasePortalScope) => {
      if (nextPortal === routePortalRef.current) return;
      routePortalRef.current = nextPortal;
      setRoutePortalState(nextPortal);
      if (isAutoTest) return;
      loginLoggedUidRef.current = null;
      reattributedSmsIdsRef.current.clear();
      setSuperAdminVerificationState({ required: false, email: null });
      setAuthReady(false);
      setDataLoading(true);
      setFbUser(null);
      setPortalContext(null);
      setAccount(null);
      setCurrentStaff(null);
      setUserSessions([]);
      setCurrentBrowserSessionId(null);
      setOwnedStores([]);
      setSharedStores([]);
      setOwnedStoresLoaded(false);
      setSharedStoresLoaded(false);
      setStoreSelectionResolvedForUid(null);
      setSelectedStoreIdState(null);
      setIsAllStoresOverview(false);
      setOwnedSessions([]);
      setSharedSessions([]);
      setSubscriptionSessions([]);
      setSmsList([]);
      setDevices([]);
      setPairingTokens([]);
      setAccountActivities([]);
      setNewDeviceLoginAlert(false);
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      setAddons([]);
      setCoupons([]);
      setChangelog([]);
    },
    [isAutoTest, clearPlatformPaymentSlices]
  );

  useEffect(() => {
    clearLegacySharedPortalStorage();
  }, []);

  const activeAccountUidForStore = isAutoTest ? account?.id ?? null : fbUser?.uid ?? null;
  const activeAccountUidRef = useRef<string | null>(activeAccountUidForStore);
  activeAccountUidRef.current = activeAccountUidForStore;
  useEffect(() => {
    if (!activeAccountUidForStore) {
      setSelectedStoreIdState(null);
      setIsAllStoresOverview(false);
      setStoreSelectionResolvedForUid(null);
    }
  }, [activeAccountUidForStore]);

  const setSelectedStoreId = useCallback(
    (
      storeId: string,
      options?: {
        section?: MerchantSection;
        settingsTab?: StoreSettingsTab | null;
        replaceHistory?: boolean;
        skipStorageWrite?: boolean;
        skipUrlUpdate?: boolean;
        storesOverride?: ReadonlyArray<PayStoreDoc>;
      }
    ) => {
      const trimmedId = (storeId || '').trim();
      if (!trimmedId) return;
      setSelectedStoreIdState(trimmedId);
      setIsAllStoresOverview(false);
      if (!options?.skipStorageWrite) {
        writePersistedSelectedStoreId(trimmedId, activeAccountUidRef.current);
      }
      if (!options?.skipUrlUpdate && typeof window !== 'undefined') {
        const storesForSlug = options?.storesOverride ?? accessibleStoresRef.current;
        const parsedCurrent = parseMerchantRouteUrl(
          window.location.pathname,
          window.location.search
        );
        const targetSection: MerchantSection = options?.section ?? parsedCurrent.section;
        const targetSettingsTab =
          options?.settingsTab !== undefined
            ? options.settingsTab
            : targetSection === 'store_settings'
              ? parsedCurrent.settingsTab
              : null;
        const slug = getStoreSlug(trimmedId, storesForSlug);
        const nextUrl = buildPrettyMerchantUrl({
          mode: 'store',
          storeSlug: slug,
          section: targetSection,
          settingsTab: targetSettingsTab,
          currentSearch: window.location.search,
        });
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          if (options?.replaceHistory) {
            window.history.replaceState({}, '', nextUrl);
          } else {
            window.history.pushState({}, '', nextUrl);
          }
        }
      }
    },
    []
  );

  const selectAllStoresOverview = useCallback(
    (options?: {
      section?: MerchantSection;
      settingsTab?: StoreSettingsTab | null;
      replaceHistory?: boolean;
      skipUrlUpdate?: boolean;
      skipStorageClear?: boolean;
    }) => {
      setSelectedStoreIdState(null);
      setIsAllStoresOverview(true);
      if (!options?.skipStorageClear) {
        writePersistedSelectedStoreId(
          ALL_STORES_SWITCHER_VALUE,
          activeAccountUidRef.current
        );
      }
      if (!options?.skipUrlUpdate && typeof window !== 'undefined') {
        const parsedCurrent = parseMerchantRouteUrl(
          window.location.pathname,
          window.location.search
        );
        const targetSection: MerchantSection = options?.section ?? parsedCurrent.section;
        const targetSettingsTab =
          options?.settingsTab !== undefined
            ? options.settingsTab
            : targetSection === 'store_settings'
              ? parsedCurrent.settingsTab
              : null;
        const nextUrl = buildPrettyMerchantUrl({
          mode: 'all_stores',
          section: targetSection,
          settingsTab: targetSettingsTab,
          currentSearch: window.location.search,
        });
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          if (options?.replaceHistory) {
            window.history.replaceState({}, '', nextUrl);
          } else {
            window.history.pushState({}, '', nextUrl);
          }
        }
      }
    },
    []
  );

  // Public platform config listener (works even before portal sign-in so Steps 1-5 get live brand, support, landing & workerBaseUrl)
  useEffect(() => {
    if (isAutoTest) return;
    if (fbUser && portalContext) return; // Authenticated portal listener below takes over
    const unsub = onSnapshot(
      doc(activeDb, 'payPlatform', 'config'),
      (snap) => {
        if (snap.exists()) {
          const mapped = mapPlatformConfig(snap.data());
          setPlatformConfig(mapped);
          if (mapped.workerBaseUrl) {
            cacheWorkerConfigLocally(mapped.workerBaseUrl, '');
          }
        }
      },
      () => {
        // Fallback cleanly to default landing config if doc not yet created
      }
    );
    return unsub;
  }, [isAutoTest, fbUser, portalContext, activeDb]);

  // Single unified source-of-truth listener for payPlans (NEVER tore down during auth/portal handoff)
  useEffect(() => {
    const forcedErr =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __FORCE_PLANS_READ_ERROR__?: boolean }).__FORCE_PLANS_READ_ERROR__);

    if (forcedErr) {
      setPlans([]);
      hasLoadedPlansRef.current = false;
      setPlansError('প্যাকেজ তালিকা লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setPlansLoading(false);
      return;
    }

    if (isAutoTest) {
      setPlans((prev) => (prev.length > 0 ? prev : buildSeededPlans()));
      hasLoadedPlansRef.current = true;
      setPlansError(null);
      setPlansLoading(false);
      return;
    }

    let cancelled = false;
    if (!hasLoadedPlansRef.current) {
      setPlansLoading(true);
    }
    setPlansError(null);

    const canReadArchivedPlans = Boolean(fbUser);
    const primaryQuery = canReadArchivedPlans
      ? collection(activeDb, 'payPlans')
      : query(collection(activeDb, 'payPlans'), where('archived', '==', false));

    const applySnapshotDocs = (docs: Array<{ id: string; data: () => Record<string, unknown> }>) => {
      if (cancelled) return;
      const mapped = docs
        .map((d) => mapPlan(d.id, d.data()))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs);
      setPlans(mapped);
      hasLoadedPlansRef.current = true;
      setPlansError(null);
      setPlansLoading(false);
    };

    const handleReadFailure = () => {
      if (cancelled) return;
      if (!hasLoadedPlansRef.current) {
        setPlansError('প্যাকেজ তালিকা লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      }
      setPlansLoading(false);
    };

    // Uncached server read on mount / retry so an empty cache is never served as truth
    void getDocsFromServer(primaryQuery)
      .then((snap) => {
        applySnapshotDocs(snap.docs);
      })
      .catch(() => {
        // Fallback to visibleOnMarketing == true if unauthenticated archived==false query failed
        const fallbackQuery = query(
          collection(activeDb, 'payPlans'),
          where('visibleOnMarketing', '==', true)
        );
        void getDocsFromServer(fallbackQuery)
          .then((snap) => {
            applySnapshotDocs(snap.docs);
          })
          .catch(() => {
            // Let onSnapshot below report or recover
          });
      });

    let fallbackUnsub: (() => void) | null = null;
    const unsub = onSnapshot(
      primaryQuery,
      (snap) => {
        applySnapshotDocs(snap.docs);
      },
      () => {
        if (cancelled) return;
        const fallbackQuery = query(
          collection(activeDb, 'payPlans'),
          where('visibleOnMarketing', '==', true)
        );
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          (fallbackSnap) => {
            applySnapshotDocs(fallbackSnap.docs);
          },
          () => {
            handleReadFailure();
          }
        );
      }
    );

    return () => {
      cancelled = true;
      unsub();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, [isAutoTest, fbUser?.uid, plansReloadTick, activeDb]);

  const [adminNotificationState, setAdminNotificationState] = useState<NotificationReadStateMap>({});

  const activeNotificationStorageKey = useMemo(() => {
    const uid = fbUser?.uid || account?.id || currentStaff?.id || 'guest';
    return `pv_admin_notif_state_${uid}`;
  }, [fbUser?.uid, account?.id, currentStaff?.id]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(activeNotificationStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object') {
          setAdminNotificationState(parsed as NotificationReadStateMap);
          return;
        }
      }
    } catch {
      // Ignore storage error
    }
    setAdminNotificationState({});
  }, [activeNotificationStorageKey]);

  const persistAdminNotificationState = useCallback(
    (updater: (prev: NotificationReadStateMap) => NotificationReadStateMap) => {
      setAdminNotificationState((prev) => {
        const next = updater(prev);
        if (next !== prev) {
          try {
            window.localStorage.setItem(activeNotificationStorageKey, JSON.stringify(next));
          } catch {
            // Ignore storage error
          }
        }
        return next;
      });
    },
    [activeNotificationStorageKey]
  );

  // Public published Android App release listener (works for logged-out visitors on /app & /download and logged-in merchants)
  useEffect(() => {
    if (isAutoTest) return;
    let settled = false;
    const qPublished = query(collection(activeDb, 'appReleases'), where('published', '==', true));

    // Immediate one-shot fetch so /download shows "শীঘ্রই আসছে" or live APK immediately without waiting for WebChannel stream handshake
    void getDocs(qPublished)
      .then((snap) => {
        settled = true;
        setPublishedReleasesSnapshot(
          snap.docs
            .map((d) => mapAppRelease(d.id, d.data()))
            .sort((a, b) => b.versionCode - a.versionCode || b.createdAtMs - a.createdAtMs)
        );
        setAppReleasesLoaded(true);
      })
      .catch(() => {
        settled = true;
        setAppReleasesLoaded(true);
      });

    // Short safety fallback so an empty/slow network never stalls /download for 10+ seconds
    const timer = window.setTimeout(() => {
      if (!settled) {
        setAppReleasesLoaded(true);
      }
    }, 2200);

    const unsub = onSnapshot(
      qPublished,
      (snap) => {
        settled = true;
        setPublishedReleasesSnapshot(
          snap.docs
            .map((d) => mapAppRelease(d.id, d.data()))
            .sort((a, b) => b.versionCode - a.versionCode || b.createdAtMs - a.createdAtMs)
        );
        setAppReleasesLoaded(true);
      },
      () => {
        settled = true;
        setAppReleasesLoaded(true);
      }
    );
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, [isAutoTest, activeDb]);

  useEffect(() => {
    if (isAutoTest) return;
    let cancelled = false;

    const resetPortalSessionSlices = () => {
      loginLoggedUidRef.current = null;
      reattributedSmsIdsRef.current.clear();
      pendingCreateStoreIdsRef.current.clear();
      setDataLoading(false);
      setAccount(null);
      setCurrentStaff(null);
      setUserSessions([]);
      setCurrentBrowserSessionId(null);
      setOwnedStores([]);
      setSharedStores([]);
      setOwnedStoresLoaded(false);
      setSharedStoresLoaded(false);
      setStoreSelectionResolvedForUid(null);
      setSelectedStoreIdState(null);
      setIsAllStoresOverview(false);
      setOwnedSessions([]);
      setSharedSessions([]);
      setSubscriptionSessions([]);
      setSmsList([]);
      setDevices([]);
      setPairingTokens([]);
      setAccountActivities([]);
      setNewDeviceLoginAlert(false);
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      setAddons([]);
      setCoupons([]);
      setChangelog([]);
    };

    const verifyAdminAllowlistPreRender = async (
      u: User,
      signInMethod: AdminSignInMethod
    ): Promise<AdminAllowlistDecision> => {
      await refreshSuperAdminTokenIfNeeded(u);
      const emailLower = normalizeAuthEmail(u.email);
      let staffDoc: StaffMemberDoc | null = null;
      if (!isSuperAdminEmail(emailLower)) {
        try {
          const staffSnap = await getDoc(doc(adminFirebaseRuntime.db, 'staff', u.uid));
          if (staffSnap.exists()) {
            staffDoc = mapStaffMember(staffSnap.id, staffSnap.data());
          }
        } catch {
          staffDoc = null;
        }
      }
      return evaluateAdminAllowlist({
        email: emailLower,
        emailVerified: u.emailVerified === true,
        staffDoc,
        signInMethod,
        providerData: u.providerData,
      });
    };

    const unsub = onAuthStateChanged(activeAuth, (u) => {
      if (cancelled) return;
      // During Step 4 account creation or portal-entry verification, hold auth transition
      // so the buyer never skips Step 5 and a non-admin never enters /admin.
      if (
        u &&
        (funnelSignupInProgressRef.current ||
          adminPortalCheckingRef.current ||
          buyerPortalCheckingRef.current)
      ) {
        return;
      }
      if (u) {
        // Check 3-day sliding inactivity BEFORE rendering any portal/dashboard
        const activityCheck = evaluatePortalSessionActivity({
          portal: routePortal,
          uid: u.uid,
          forceWrite: false,
        });
        if (activityCheck.expired) {
          clearStoredPortalContext(routePortal);
          clearPortalLastActiveAt(routePortal, u.uid);
          clearTabBrowserSessionId(routePortal);
          if (routePortal === 'admin') {
            clearAdminSignInMethod(u.uid);
            setAdminSignInMethod('unknown');
            clearSuperAdminVerificationHold(true);
          }
          setPortalContext(null);
          setFbUser(null);
          setPortalSessionExpiredNotice(routePortal, SESSION_EXPIRED_3D_MESSAGE_BN);
          resetPortalSessionSlices();
          void signOut(activeAuth)
            .catch(() => {})
            .finally(() => {
              if (!cancelled) {
                setAuthReady(true);
              }
            });
          return;
        }

        const storedPortal = readStoredPortalContext(u.uid, routePortal);

        // CRITICAL SECURITY GATE: On /admin, verify exact allowlist BEFORE authReady=true
        // or setting fbUser/portalContext so ZERO admin UI or data ever renders for non-allowlisted users.
        if (routePortal === 'admin') {
          const storedMethod = readAdminSignInMethod(u.uid);
          void verifyAdminAllowlistPreRender(u, storedMethod).then((decision) => {
            if (cancelled) return;
            if (!decision.allowed) {
              if (decision.needsEmailVerification) {
                void enterSuperAdminVerificationHold(u);
                return;
              }
              clearSuperAdminVerificationHold(true);
              clearStoredPortalContext('admin');
              clearPortalLastActiveAt('admin', u.uid);
              clearTabBrowserSessionId('admin');
              clearAdminSignInMethod(u.uid);
              setAdminSignInMethod('unknown');
              setPortalContext(null);
              setFbUser(null);
              setStaffBlockedReason(ADMIN_ACCESS_DENIED_BN);
              resetPortalSessionSlices();
              void signOut(activeAuth)
                .catch(() => {})
                .finally(() => {
                  if (!cancelled) {
                    setAuthReady(true);
                  }
                });
              return;
            }

            clearSuperAdminVerificationHold(true);
            if (storedPortal === 'admin') {
              writePortalLastActiveAt('admin', u.uid, Date.now());
              setPortalSessionExpiredNotice('admin', null);
              setAdminSignInMethod(storedMethod);
              setDataLoading(true);
              setPortalContext('admin');
              setFbUser(u);
              setAuthReady(true);
              return;
            }

            setAdminSignInMethod(storedMethod);
            setPortalContext(null);
            setFbUser(u);
            setAuthReady(true);
          });
          return;
        }

        if (storedPortal === routePortal) {
          // Valid session within 3-day window (or first restore after deploy): restart 3-day window
          writePortalLastActiveAt(routePortal, u.uid, Date.now());
          setPortalSessionExpiredNotice(routePortal, null);
          setDataLoading(true);
        }
        setPortalContext(storedPortal);
        setFbUser(u);
        setAuthReady(true);
        return;
      }

      clearStoredPortalContext(routePortal);
      clearPortalLastActiveAt(routePortal);
      clearTabBrowserSessionId(routePortal);
      if (routePortal === 'admin') {
        clearAdminSignInMethod();
        setAdminSignInMethod('unknown');
        clearSuperAdminVerificationHold(true);
      }
      setPortalContext(null);
      setFbUser(null);
      setAuthReady(true);
      resetPortalSessionSlices();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [
    isAutoTest,
    activeAuth,
    routePortal,
    clearPlatformPaymentSlices,
    setPortalSessionExpiredNotice,
    refreshSuperAdminTokenIfNeeded,
    enterSuperAdminVerificationHold,
    clearSuperAdminVerificationHold,
  ]);

  // While signed in, refresh lastActive on real activity (pointer/keyboard, route change, tab visibility)
  // throttled to at most once every 5 minutes, and keep same-portal multi-tab sign-in/sign-out in sync.
  useEffect(() => {
    if (isAutoTest || !authReady || typeof window === 'undefined') return;
    if (!fbUser) return;

    const uid = fbUser.uid;
    if (!portalContext) {
      if (superAdminVerificationState.required) {
        return;
      }
      // If another tab of the same portal just completed login, pick up its portal context cleanly
      const onLoggedOutStorage = (e: StorageEvent) => {
        if (e.storageArea !== window.localStorage) return;
        if (e.key === getPortalContextStorageKey(routePortal)) {
          const synced = readStoredPortalContext(uid, routePortal);
          if (synced === routePortal) {
            writePortalLastActiveAt(routePortal, uid, Date.now());
            setPortalSessionExpiredNotice(routePortal, null);
            setPortalContext(synced);
          }
        }
      };
      window.addEventListener('storage', onLoggedOutStorage);
      return () => window.removeEventListener('storage', onLoggedOutStorage);
    }

    const activePortal = portalContext;
    const handleActivitySignal = () => {
      const check = evaluatePortalSessionActivity({
        portal: activePortal,
        uid,
        forceWrite: false,
      });
      if (check.expired) {
        clearStoredPortalContext(activePortal);
        clearPortalLastActiveAt(activePortal, uid);
        clearTabBrowserSessionId(activePortal);
        setPortalContext(null);
        setFbUser(null);
        setPortalSessionExpiredNotice(activePortal, SESSION_EXPIRED_3D_MESSAGE_BN);
        void signOut(getPortalFirebaseRuntime(activePortal).auth).catch(() => {});
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleActivitySignal();
      }
    };

    const onStorageSync = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return;
      const contextKey = getPortalContextStorageKey(activePortal);
      if (e.key === null || e.key === contextKey) {
        const nextCtx = readStoredPortalContext(uid, activePortal);
        if (nextCtx !== activePortal) {
          clearTabBrowserSessionId(activePortal);
          setPortalContext(null);
          setCurrentBrowserSessionId(null);
          void signOut(getPortalFirebaseRuntime(activePortal).auth).catch(() => {});
        }
      }
    };

    const origPushState = window.history.pushState.bind(window.history);
    const patchedPushState: History['pushState'] = (data, unused, url) => {
      origPushState(data, unused, url);
      handleActivitySignal();
    };
    window.history.pushState = patchedPushState;

    window.addEventListener('pointerdown', handleActivitySignal, { passive: true });
    window.addEventListener('keydown', handleActivitySignal, { passive: true });
    window.addEventListener('popstate', handleActivitySignal);
    window.addEventListener('focus', handleActivitySignal);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('storage', onStorageSync);

    return () => {
      if (window.history.pushState === patchedPushState) {
        window.history.pushState = origPushState;
      }
      window.removeEventListener('pointerdown', handleActivitySignal);
      window.removeEventListener('keydown', handleActivitySignal);
      window.removeEventListener('popstate', handleActivitySignal);
      window.removeEventListener('focus', handleActivitySignal);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorageSync);
    };
  }, [
    isAutoTest,
    authReady,
    fbUser,
    portalContext,
    routePortal,
    superAdminVerificationState.required,
    setPortalSessionExpiredNotice,
  ]);

  // Bootstrap account or staff profile, run idempotent migrations, record login event, and attach listeners
  useEffect(() => {
    if (isAutoTest || !authReady || !fbUser) return;
    if (!portalContext) {
      // Auth exists without an active portal login context (e.g. fresh/cross-portal gate):
      // do NOT subscribe to admin or merchant portal data until the user signs into that portal.
      setDataLoading(false);
      setCurrentStaff(null);
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      setCoupons([]);
      return;
    }
    const isAdminSession = portalContext === 'admin';
    let cancelled = false;
    let unsubs: Array<() => void> = [];
    setDataLoading(true);

    if (!isAdminSession) {
      // Strictly clear any admin-only state when entering Merchant Portal
      setOwnedStoresLoaded(false);
      setSharedStoresLoaded(false);
      setStoreSelectionResolvedForUid(null);
      setCurrentStaff(null);
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      setCoupons([]);
    } else {
      // Strictly clear merchant store/SMS/device arrays when entering Admin Portal
      setOwnedStores([]);
      setSharedStores([]);
      setOwnedStoresLoaded(false);
      setSharedStoresLoaded(false);
      setStoreSelectionResolvedForUid(null);
      setSelectedStoreIdState(null);
      setIsAllStoresOverview(false);
      setOwnedSessions([]);
      setSharedSessions([]);
      setSubscriptionSessions([]);
      setSmsList([]);
      setDevices([]);
      setPairingTokens([]);
      setAccountActivities([]);
    }

    const bootstrapAndSubscribe = async () => {
      const uid = fbUser.uid;
      const emailLower = (fbUser.email || '').trim().toLowerCase();
      const displayName = (fbUser.displayName || emailLower.split('@')[0] || 'মার্চেন্ট').slice(0, 80);
      const isBootstrappedSuperAdmin = isSuperAdminEmailVerified({
        email: emailLower,
        emailVerified: fbUser.emailVerified === true,
        signInMethod: isAdminSession ? readAdminSignInMethod(uid) : 'unknown',
        providerData: fbUser.providerData,
      });

      const attachUserSessionMonitor = async (
        targetUid: string,
        activePortal: PortalContext
      ): Promise<boolean> => {
        const devInfo = parseBrowserDeviceDetails();
        const fp = (await sha256Hex(devInfo.fingerprintSeed)).slice(0, 32);
        let sessionId = readTabBrowserSessionId(activePortal, targetUid);

        if (sessionId) {
          try {
            const existingSnap = await getDoc(doc(activeDb, 'payUserSessions', sessionId));
            if (cancelled) return false;
            if (existingSnap.exists()) {
              const mapped = mapBrowserSession(existingSnap.id, existingSnap.data());
              if (mapped.accountId !== targetUid || mapped.portal !== activePortal) {
                sessionId = null;
              } else if (mapped.status === 'revoked') {
                clearStoredPortalContext(activePortal);
                clearPortalLastActiveAt(activePortal, targetUid);
                clearTabBrowserSessionId(activePortal);
                setPortalContext(null);
                setCurrentBrowserSessionId(null);
                await signOut(activeAuth).catch(() => {});
                return false;
              } else {
                await updateDoc(doc(activeDb, 'payUserSessions', sessionId), {
                  lastActiveAt: serverTimestamp(),
                  deviceLabel: devInfo.deviceLabel.slice(0, 120),
                  browser: devInfo.browser.slice(0, 48),
                  os: devInfo.os.slice(0, 48),
                }).catch(() => {});
              }
            } else {
              sessionId = null;
            }
          } catch {
            // Keep existing sessionId or fall back cleanly
          }
        }

        if (!sessionId) {
          const freshSessionId = generateDocId('websess');
          try {
            await setDoc(doc(activeDb, 'payUserSessions', freshSessionId), {
              accountId: targetUid,
              portal: activePortal,
              deviceLabel: devInfo.deviceLabel.slice(0, 120),
              browser: devInfo.browser.slice(0, 48),
              os: devInfo.os.slice(0, 48),
              deviceFingerprint: fp,
              status: 'active',
              revokedAt: null,
              createdAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal if offline/rules reject; tab stays locally tracked
          }
          sessionId = freshSessionId;
          writeTabBrowserSessionId(activePortal, targetUid, freshSessionId);
        }

        if (cancelled) return false;
        setCurrentBrowserSessionId(sessionId);
        const activeTabSessionId = sessionId;

        const uUserSessions = onSnapshot(
          query(collection(activeDb, 'payUserSessions'), where('accountId', '==', targetUid)),
          (snap) => {
            if (cancelled) return;
            const mapped = snap.docs
              .map((d) => mapBrowserSession(d.id, d.data()))
              .sort((a, b) => b.lastActiveAtMs - a.lastActiveAtMs || b.createdAtMs - a.createdAtMs);
            setUserSessions(mapped);
            const selfSession = mapped.find((s) => s.id === activeTabSessionId);
            if (selfSession && selfSession.status === 'revoked') {
              clearStoredPortalContext(activePortal);
              clearPortalLastActiveAt(activePortal, targetUid);
              clearTabBrowserSessionId(activePortal);
              setPortalContext(null);
              setCurrentBrowserSessionId(null);
              void signOut(activeAuth).catch(() => {});
            }
          },
          () => {}
        );

        const uSelfAccountActivity = onSnapshot(
          query(collection(activeDb, 'payActivity'), where('accountId', '==', targetUid)),
          (snap) => {
            if (cancelled) return;
            setAccountActivities(
              snap.docs
                .map((d) => mapActivity(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        unsubs.push(uUserSessions, uSelfAccountActivity);
        return true;
      };

      // 0. Admin Portal strict allowlist gate: if NOT verified Super Admin, user MUST be an active Staff doc.
      // NEVER fall through to payAccounts/trial creation for any non-allowlisted user on /admin.
      if (isAdminSession && !isBootstrappedSuperAdmin) {
        const rejectUnauthorizedAdminSession = async () => {
          setCurrentStaff(null);
          setAccount(null);
          setAllAccounts([]);
          setAllStores([]);
          clearPlatformPaymentSlices();
          setAllDevices([]);
          setActivityLog([]);
          setSubscriptionPurchases([]);
          setStaffRoles([]);
          setStaffMembers([]);
          setMerchantSupportNotes([]);
          setAppReleases([]);
          setCoupons([]);
          setStaffBlockedReason(ADMIN_ACCESS_DENIED_BN);
          setPortalContext(null);
          setFbUser(null);
          setAdminSignInMethod('unknown');
          setDataLoading(false);
          clearStoredPortalContext('admin');
          clearPortalLastActiveAt('admin', uid);
          clearTabBrowserSessionId('admin');
          clearAdminSignInMethod(uid);
          await signOut(activeAuth).catch(() => {});
        };

        let staffDoc: StaffMemberDoc | null = null;
        const staffRef = doc(activeDb, 'staff', uid);
        try {
          const staffSnap = await getDoc(staffRef);
          if (cancelled) return;
          if (staffSnap.exists()) {
            staffDoc = mapStaffMember(staffSnap.id, staffSnap.data());
          }
        } catch {
          staffDoc = null;
        }

        const allowDecision = evaluateAdminAllowlist({
          email: emailLower,
          emailVerified: fbUser.emailVerified === true,
          staffDoc,
          signInMethod: readAdminSignInMethod(uid),
          providerData: fbUser.providerData,
        });

        if (!allowDecision.allowed || allowDecision.role !== 'staff') {
          await rejectUnauthorizedAdminSession();
          return;
        }

        const activeStaffDoc = allowDecision.staff;
        const sessionAllowed = await attachUserSessionMonitor(uid, 'admin');
        if (!sessionAllowed || cancelled) {
          setDataLoading(false);
          return;
        }

        setStaffBlockedReason(null);
        setAccount(null);
        setCurrentStaff(activeStaffDoc);
        setDataLoading(false);

        // Update lastLoginAt and write staff login audit log once per session
        if (loginLoggedUidRef.current !== uid) {
          loginLoggedUidRef.current = uid;
          try {
            await updateDoc(staffRef, {
              lastLoginAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal
          }
          try {
            const dev = getBrowserDeviceInfo();
            const fp = (await sha256Hex(dev.fingerprintSeed)).slice(0, 32);
            const loginActId = generateDocId('login');
            await setDoc(doc(activeDb, 'payActivity', loginActId), {
              actorAccountId: uid,
              actorEmail: emailLower,
              actorName: activeStaffDoc.name,
              actorRoleId: activeStaffDoc.roleId,
              actorRoleName: activeStaffDoc.roleName,
              accountId: uid,
              type: 'login',
              action: 'staff_login',
              targetType: 'staff',
              targetId: uid,
              detail: `স্টাফ লগইন: ${activeStaffDoc.name} (${activeStaffDoc.roleName})`,
              note: dev.label,
              deviceInfo: dev.label,
              deviceFingerprint: fp,
              createdAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal login audit
          }
        }

        const uPlatform = onSnapshot(
          doc(activeDb, 'payPlatform', 'config'),
          (snap) => {
            if (snap.exists()) {
              const cfg = mapPlatformConfig(snap.data());
              setPlatformConfig(cfg);
            }
          },
          () => {}
        );

        const uStaffSelf = onSnapshot(
          staffRef,
          (snap) => {
            if (cancelled) return;
            if (!snap.exists()) {
              void rejectUnauthorizedAdminSession();
              return;
            }
            const updatedStaff = mapStaffMember(snap.id, snap.data());
            const liveCheck = evaluateAdminAllowlist({
              email: emailLower,
              emailVerified: fbUser.emailVerified === true,
              staffDoc: updatedStaff,
              signInMethod: readAdminSignInMethod(uid),
              providerData: fbUser.providerData,
            });
            if (!liveCheck.allowed || liveCheck.role !== 'staff') {
              void rejectUnauthorizedAdminSession();
              return;
            }
            setCurrentStaff(updatedStaff);
          },
          () => {
            if (!cancelled) {
              void rejectUnauthorizedAdminSession();
            }
          }
        );

        unsubs.push(uPlatform, uStaffSelf);
        return;
      }

      setCurrentStaff(null);

      // 0b. Track per-tab / per-browser session in payUserSessions
      const sessionAllowed = await attachUserSessionMonitor(
        uid,
        isAdminSession ? 'admin' : 'merchant'
      );
      if (!sessionAllowed || cancelled) {
        setDataLoading(false);
        return;
      }

      // 1. Ensure payAccounts/{uid} exists
      const accountRef = doc(activeDb, 'payAccounts', uid);
      let isSuperAdminFlag = isBootstrappedSuperAdmin;
      try {
        const accSnap = await getDoc(accountRef);
        if (cancelled) return;
        if (!accSnap.exists()) {
          let resolvedTrialPlanId: string | null = null;
          let resolvedDailySessionCap = 200;
          if (!isBootstrappedSuperAdmin) {
            try {
              const cfgSnap = await getDoc(doc(activeDb, 'payPlatform', 'config'));
              if (cfgSnap.exists()) {
                const cfg = mapPlatformConfig(cfgSnap.data());
                resolvedTrialPlanId = cfg.trialPlanId ? cfg.trialPlanId : null;
              } else {
                resolvedTrialPlanId = DEFAULT_PLATFORM_CONFIG.trialPlanId || null;
              }
              if (resolvedTrialPlanId) {
                const tPlanSnap = await getDoc(doc(activeDb, 'payPlans', resolvedTrialPlanId));
                if (tPlanSnap.exists()) {
                  const mappedTPlan = mapPlan(tPlanSnap.id, tPlanSnap.data());
                  if (!mappedTPlan.archived && mappedTPlan.dailySessionCap > 0) {
                    resolvedDailySessionCap = mappedTPlan.dailySessionCap;
                  }
                }
              }
            } catch {
              resolvedTrialPlanId = null;
            }
          }
          const trialEnd = Timestamp.fromMillis(Date.now() + TRIAL_DURATION_MS);
          await setDoc(accountRef, {
            email: emailLower,
            displayName,
            isSuperAdmin: isBootstrappedSuperAdmin,
            planStatus: isBootstrappedSuperAdmin ? 'active' : 'trial',
            planTier: isBootstrappedSuperAdmin ? 'pro' : 'basic',
            planId: isBootstrappedSuperAdmin ? SEEDED_PLAN_IDS.vip : resolvedTrialPlanId,
            trialEndsAt: trialEnd,
            paidUntil: null,
            dailySessionCap: isBootstrappedSuperAdmin ? 2000 : resolvedDailySessionCap,
            dailySessionCapOverride: null,
            storeLimitOverride: null,
            ownedAddons: [],
            lastChangelogReadAt: null,
            tokensRevokedAt: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          isSuperAdminFlag = Boolean(accSnap.data().isSuperAdmin) || isBootstrappedSuperAdmin;
          // 1b. Sync verified email transfer (after user clicked verification link in new inbox)
          const existingAccountDoc = mapAccount(accSnap.id, accSnap.data());
          if (
            shouldAutoSyncVerifiedEmail({
              authEmail: fbUser.email,
              authEmailVerified: fbUser.emailVerified,
              accountEmail: existingAccountDoc.email,
            })
          ) {
            const oldEmail = normalizeAuthEmail(existingAccountDoc.email);
            const verifiedNewEmail = normalizeAuthEmail(fbUser.email);
            try {
              await fbUser.getIdToken(true).catch(() => {});
              await updateDoc(accountRef, {
                email: verifiedNewEmail,
                pendingEmailChange: null,
                updatedAt: serverTimestamp(),
              });
              if (oldEmail && oldEmail !== verifiedNewEmail) {
                const oldDirHash = await hashEmailForDirectory(oldEmail);
                await deleteDoc(doc(activeDb, 'payDirectory', oldDirHash)).catch(() => {});
              }
              const providerSummary = resolveAuthProvidersSummary({
                accountEmail: verifiedNewEmail,
                providerData: fbUser.providerData,
              });
              // Keep Google link aligned with new email: auto-unlink stale old Gmail when password is set
              if (
                providerSummary.hasGoogleProvider &&
                !providerSummary.googleEmailMatchesAccount &&
                providerSummary.hasPasswordProvider
              ) {
                await unlink(fbUser, 'google.com').catch(() => {});
                await reload(fbUser).catch(() => {});
                if (!cancelled) setAuthRefreshTick((t) => t + 1);
              }
              await setDoc(doc(activeDb, 'payActivity', generateDocId('sec')), {
                actorAccountId: uid,
                actorEmail: verifiedNewEmail,
                actorName: displayName,
                actorRoleId: isSuperAdminFlag ? 'super_admin' : null,
                actorRoleName: isSuperAdminFlag ? 'সুপার অ্যাডমিন' : null,
                accountId: uid,
                type: 'account_security',
                action: 'email_changed',
                targetType: 'account',
                targetId: uid,
                detail: sanitizeActivityText(
                  `ইমেইল পরিবর্তন সম্পন্ন: ${oldEmail} → ${verifiedNewEmail} (সকল স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ রয়েছে)`
                ),
                note: sanitizeActivityNote('ভেরিফাইড ইমেইল পরিবর্তন সম্পন্ন', {
                  action: 'email_changed',
                  targetType: 'account',
                }),
                ip: null,
                deviceInfo: null,
                deviceFingerprint: null,
                createdAt: serverTimestamp(),
              }).catch(() => {});
            } catch {
              // Non-fatal; user can also trigger manual refresh from Settings
            }
          }
        }

        // 1c. Duplicate merchant doc prevention & audited consolidation (same verified email only)
        if (!isSuperAdminFlag && emailLower && fbUser.emailVerified && !cancelled) {
          try {
            const currentAccSnap = await getDoc(accountRef);
            if (currentAccSnap.exists()) {
              const primaryAccount = mapAccount(currentAccSnap.id, currentAccSnap.data());
              const duplicateMap = new Map<string, PayAccountDoc>();

              // Lookup via payDirectory exact get first
              try {
                const dirHash = await hashEmailForDirectory(emailLower);
                const dirSnap = await getDoc(doc(activeDb, 'payDirectory', dirHash));
                if (dirSnap.exists()) {
                  const dirUid = String(dirSnap.data().accountId || '').trim();
                  if (dirUid && dirUid !== uid) {
                    const dupSnap = await getDoc(doc(activeDb, 'payAccounts', dirUid));
                    if (dupSnap.exists()) {
                      duplicateMap.set(dupSnap.id, mapAccount(dupSnap.id, dupSnap.data()));
                    }
                  }
                }
              } catch {
                // Continue to query check
              }

              // Also query payAccounts by exact normalized email
              try {
                const sameEmailSnap = await getDocs(
                  query(collection(activeDb, 'payAccounts'), where('email', '==', emailLower))
                );
                for (const d of sameEmailSnap.docs) {
                  if (d.id !== uid) {
                    duplicateMap.set(d.id, mapAccount(d.id, d.data()));
                  }
                }
              } catch {
                // Non-fatal
              }

              const mergePlan = planDuplicateMerchantMerge({
                primaryAccount,
                duplicateAccounts: Array.from(duplicateMap.values()),
              });

              if (mergePlan && !cancelled) {
                let runningMergedFrom = Array.isArray(primaryAccount.mergedFromUids)
                  ? [...primaryAccount.mergedFromUids]
                  : [];
                let migratedStoresCount = 0;

                for (const dupUid of mergePlan.duplicateUids) {
                  const dupDoc = duplicateMap.get(dupUid);
                  if (!dupDoc) continue;

                  // 1) Migrate all merchant stores from duplicate UID to canonical UID
                  try {
                    const dupStoresSnap = await getDocs(
                      query(collection(activeDb, 'payStores'), where('accountId', '==', dupUid))
                    );
                    for (const sDoc of dupStoresSnap.docs) {
                      if (sDoc.id === PLATFORM_SUBSCRIPTION_STORE_ID) continue;
                      await updateDoc(doc(activeDb, 'payStores', sDoc.id), {
                        accountId: uid,
                        updatedAt: serverTimestamp(),
                      });
                      migratedStoresCount += 1;
                    }
                  } catch {
                    // Best effort
                  }

                  // 2) Best-effort migrate sessions, devices, and SMS from duplicate UID
                  try {
                    const dupSessionsSnap = await getDocs(
                      query(
                        collection(activeDb, 'paySessions'),
                        where('accountId', '==', dupUid),
                        where('orderId', '!=', '')
                      )
                    );
                    for (const sessDoc of dupSessionsSnap.docs) {
                      await updateDoc(doc(activeDb, 'paySessions', sessDoc.id), {
                        accountId: uid,
                      }).catch(() => {});
                    }
                  } catch {
                    // Non-fatal
                  }

                  // 3) Consolidate plan/overrides/addons into canonical payAccounts/{uid}
                  const stepMergedFrom = Array.from(
                    new Set([...runningMergedFrom, dupUid])
                  ).slice(0, 10);
                  const singleStepPlan = planDuplicateMerchantMerge({
                    primaryAccount,
                    duplicateAccounts: [dupDoc],
                  });
                  if (singleStepPlan) {
                    const p = singleStepPlan.mergedAccountPatch;
                    await updateDoc(accountRef, {
                      displayName: p.displayName,
                      planId: p.planId,
                      planStatus: p.planStatus,
                      planTier: p.planTier,
                      paidUntil: p.paidUntilMs ? Timestamp.fromMillis(p.paidUntilMs) : null,
                      trialEndsAt: Timestamp.fromMillis(p.trialEndsAtMs),
                      dailySessionCap: p.dailySessionCap,
                      dailySessionCapOverride: p.dailySessionCapOverride,
                      storeLimitOverride: p.storeLimitOverride,
                      ownedAddons: p.ownedAddons,
                      mergedFromUids: stepMergedFrom,
                      updatedAt: serverTimestamp(),
                    }).catch(() => {});
                    runningMergedFrom = stepMergedFrom;
                  }

                  // 4) Remove duplicate payAccounts/{dupUid}
                  await deleteDoc(doc(activeDb, 'payAccounts', dupUid)).catch(() => {});
                }

                // 5) Write audited account_merge entry
                await setDoc(doc(activeDb, 'payActivity', generateDocId('merge')), {
                  actorAccountId: uid,
                  actorEmail: emailLower,
                  actorName: mergePlan.mergedAccountPatch.displayName,
                  actorRoleId: null,
                  actorRoleName: null,
                  accountId: uid,
                  type: 'account_merge',
                  action: 'merge_duplicate_account',
                  targetType: 'account',
                  targetId: uid,
                  detail: sanitizeActivityText(
                    `${mergePlan.auditDetail} স্থানান্তরিত স্টোর: ${migratedStoresCount}টি।`
                  ),
                  note: sanitizeActivityNote(mergePlan.auditNote, {
                    action: 'merge_duplicate_account',
                    targetType: 'account',
                  }),
                  ip: null,
                  deviceInfo: null,
                  deviceFingerprint: null,
                  createdAt: serverTimestamp(),
                }).catch(() => {});
              }
            }
          } catch {
            // Non-fatal; never block portal boot
          }
        }
      } catch (err) {
        if (cancelled) return;
        handleFirestoreError(err, OperationType.WRITE, `payAccounts/${uid}`, activeAuth);
      }

      // 2. Background zero-PII payDirectory upsert (non-blocking so real-time listeners attach immediately)
      if (emailLower) {
        void (async () => {
          try {
            const dirHash = await hashEmailForDirectory(emailLower);
            await setDoc(doc(activeDb, 'payDirectory', dirHash), {
              accountId: uid,
              displayName,
            });
          } catch {
            // Non-fatal
          }
        })();
      }

      // 3. Background sign-in event audit in payActivity (non-blocking so portal hydration & API credential prefetch start immediately)
      if (loginLoggedUidRef.current !== uid) {
        loginLoggedUidRef.current = uid;
        void (async () => {
          try {
            const dev = getBrowserDeviceInfo();
            const fp = (await sha256Hex(dev.fingerprintSeed)).slice(0, 32);
            const priorSnap = await getDocs(
              query(collection(activeDb, 'payActivity'), where('accountId', '==', uid))
            );
            const priorActs = priorSnap.docs.map((d) => mapActivity(d.id, d.data()));
            if (!cancelled && detectNewLoginDevice(fp, priorActs)) {
              setNewDeviceLoginAlert(true);
            }
            const loginActId = generateDocId('login');
            await setDoc(doc(activeDb, 'payActivity', loginActId), {
              actorAccountId: uid,
              actorEmail: emailLower,
              actorName: displayName,
              actorRoleId: isSuperAdminFlag ? 'super_admin' : null,
              actorRoleName: isSuperAdminFlag ? 'সুপার অ্যাডমিন' : null,
              accountId: uid,
              type: 'login',
              action: 'login',
              targetType: 'account',
              targetId: uid,
              detail: sanitizeActivityText(
                `সাইন ইন (${isAdminSession ? 'অ্যাডমিন পোর্টাল' : 'মার্চেন্ট পোর্টাল'}): ${dev.label}`
              ),
              note: sanitizeActivityNote(dev.label, { action: 'login', targetType: 'account' }),
              ip: null,
              deviceInfo: dev.label,
              deviceFingerprint: fp,
              createdAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal login audit
          }
        })();
      }

      // 4. Super Admin idempotent A1 + A2 + Starter Roles migrations (Admin Portal ONLY)
      if (isSuperAdminFlag && isAdminSession) {
        try {
          // 4a. A1 legacy paySettings/main migration
          const [legacySnap, migratedStoreSnap, platformSnap] = await Promise.all([
            getDoc(doc(activeDb, 'paySettings', 'main')),
            getDoc(doc(activeDb, 'payStores', LEGACY_MIGRATED_STORE_ID)),
            getDoc(doc(activeDb, 'payPlatform', 'config')),
          ]);
          if (cancelled) return;

          const legacySettings = legacySnap.exists() ? mapLegacySettings(legacySnap.data()) : null;
          const existingPlatform = platformSnap.exists()
            ? mapPlatformConfig(platformSnap.data())
            : DEFAULT_PLATFORM_CONFIG;

          const migrationPlan = planLegacySettingsMigration({
            superAdminUid: uid,
            legacySettings,
            migratedStoreExists: migratedStoreSnap.exists(),
            platformConfigAlreadyMigrated: existingPlatform.migratedFromSettingsMain,
            existingWorkerBaseUrl: existingPlatform.workerBaseUrl,
          });

          if (migrationPlan.createStore) {
            const s = migrationPlan.createStore;
            await setDoc(doc(activeDb, 'payStores', s.id), {
              accountId: s.accountId,
              name: s.name,
              type: s.type,
              numbers: s.numbers,
              numberEnabled: s.numberEnabled,
              uniquePaisa: s.uniquePaisa,
              sessionMinutes: s.sessionMinutes,
              storeKeyHash: s.storeKeyHash,
              storeKeyLegacy: s.storeKeyLegacy,
              webhookUrl: s.webhookUrl,
              webhookSecretSet: s.webhookSecretSet,
              lastWebhook: s.lastWebhook,
              logoUrl: s.logoUrl,
              accentColor: s.accentColor,
              memberRoles: {},
              memberEmails: {},
              memberUids: [],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (migrationPlan.upsertPlatformConfig) {
            await setDoc(
              doc(activeDb, 'payPlatform', 'config'),
              {
                ...migrationPlan.upsertPlatformConfig,
                trialPlanId: existingPlatform.trialPlanId || SEEDED_PLAN_IDS.standard,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }

          if (legacySettings || migratedStoreSnap.exists() || migrationPlan.createStore) {
            const [sessAllSnap, devAllSnap, smsAllSnap] = await Promise.all([
              getDocs(collection(activeDb, 'paySessions')),
              getDocs(collection(activeDb, 'payDevices')),
              getDocs(collection(activeDb, 'paySms')),
            ]);

            const sessionPatches = planCollectionBackfill({
              docs: sessAllSnap.docs.map((d) => ({
                id: d.id,
                accountId: d.data().accountId as string | undefined,
                storeId: d.data().storeId as string | undefined,
              })),
              superAdminUid: uid,
              migratedStoreId: LEGACY_MIGRATED_STORE_ID,
              includeStoreId: true,
            });
            const devicePatches = planCollectionBackfill({
              docs: devAllSnap.docs.map((d) => ({
                id: d.id,
                accountId: d.data().accountId as string | undefined,
                storeId: d.data().storeId as string | undefined,
              })),
              superAdminUid: uid,
              migratedStoreId: LEGACY_MIGRATED_STORE_ID,
              includeStoreId: true,
            });
            const smsPatches = planCollectionBackfill({
              docs: smsAllSnap.docs.map((d) => ({
                id: d.id,
                accountId: d.data().accountId as string | undefined,
              })),
              superAdminUid: uid,
              migratedStoreId: LEGACY_MIGRATED_STORE_ID,
              includeStoreId: false,
            });

            if (sessionPatches.length + devicePatches.length + smsPatches.length > 0) {
              const batch = writeBatch(activeDb);
              for (const p of sessionPatches.slice(0, 150)) {
                batch.update(doc(activeDb, 'paySessions', p.id), p.patch);
              }
              for (const p of devicePatches.slice(0, 150)) {
                batch.update(doc(activeDb, 'payDevices', p.id), p.patch);
              }
              for (const p of smsPatches.slice(0, 150)) {
                batch.update(doc(activeDb, 'paySms', p.id), p.patch);
              }
              await batch.commit();
            }
          }

          // 4b. A2 Idempotent Plan Seeding (3 plans ONCE if payPlans empty) + Account planId Migration
          const [plansSnap, accountsSnap, rolesSnap] = await Promise.all([
            getDocs(collection(activeDb, 'payPlans')),
            getDocs(collection(activeDb, 'payAccounts')),
            getDocs(collection(activeDb, 'roles')),
          ]);
          if (cancelled) return;

          // Seed the two built-in starter roles ("মডারেটর" and "সাপোর্ট স্টাফ") if /roles is empty
          if (rolesSnap.empty) {
            const starterRoles = buildStarterStaffRoles();
            const roleBatch = writeBatch(activeDb);
            for (const sr of starterRoles) {
              roleBatch.set(doc(activeDb, 'roles', sr.id), {
                name: sr.name,
                rules: sr.rules,
                isStarter: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            await roleBatch.commit();
          }

          const existingPlans = plansSnap.docs.map((d) => mapPlan(d.id, d.data()));
          const existingAccounts = accountsSnap.docs.map((d) => mapAccount(d.id, d.data()));
          const a2Plan = planA2PlanSystemMigration({
            existingPlans,
            accounts: existingAccounts,
            existingTrialPlanId: platformSnap.exists()
              ? (platformSnap.data().trialPlanId as string | undefined)
              : null,
          });

          if (
            a2Plan.seedPlans.length > 0 ||
            a2Plan.accountPlanPatches.length > 0 ||
            a2Plan.defaultTrialPlanIdToSet
          ) {
            const batch = writeBatch(activeDb);
            for (const p of a2Plan.seedPlans) {
              batch.set(doc(activeDb, 'payPlans', p.id), {
                name: p.name,
                priceMonthly: p.priceMonthly ?? 0,
                priceYearly: p.priceYearly ?? 0,
                storeLimit: p.storeLimit,
                dailySessionCap: p.dailySessionCap,
                deviceLimit: p.deviceLimit,
                features: p.features,
                customPerks: p.customPerks,
                visibleOnMarketing: p.visibleOnMarketing,
                highlight: p.highlight,
                archived: p.archived,
                sortOrder: p.sortOrder,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            for (const patch of a2Plan.accountPlanPatches.slice(0, 200)) {
              batch.update(doc(activeDb, 'payAccounts', patch.accountId), {
                planId: patch.planId,
                updatedAt: serverTimestamp(),
              });
            }
            if (a2Plan.defaultTrialPlanIdToSet || a2Plan.seedPlans.length > 0) {
              batch.set(
                doc(activeDb, 'payPlatform', 'config'),
                {
                  workerBaseUrl: existingPlatform.workerBaseUrl || '',
                  migratedFromSettingsMain: existingPlatform.migratedFromSettingsMain,
                  migratedStoreId: existingPlatform.migratedStoreId,
                  trialPlanId: a2Plan.defaultTrialPlanIdToSet || existingPlatform.trialPlanId,
                  subscriptionStoreId: PLATFORM_SUBSCRIPTION_STORE_ID,
                  plansSeeded: true,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
            }
            await batch.commit();
          }
        } catch {
          // Non-fatal on fresh project
        }
      }

      // 4c. Prompt 49: Idempotent Platform-Owned Subscription Store ('store_platform_subscription')
      if (isSuperAdminFlag) {
        try {
          const [platformStoreSnap, legacyMerchantSubSnap, platformCfgSnap] = await Promise.all([
            getDoc(doc(activeDb, 'payStores', PLATFORM_SUBSCRIPTION_STORE_ID)),
            getDoc(doc(activeDb, 'payStores', LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID)),
            getDoc(doc(activeDb, 'payPlatform', 'config')),
          ]);
          if (!cancelled) {
            const legacyRaw = legacyMerchantSubSnap.exists() ? legacyMerchantSubSnap.data() : null;
            const seed = buildPlatformSubscriptionStoreSeed(legacyRaw);

            if (!platformStoreSnap.exists()) {
              const { keyHash: freshStoreKeyHash } = await generateStoreKey();
              const platformStorePayload: Record<string, unknown> = {
                accountId: PLATFORM_STORE_ACCOUNT_ID,
                name: seed.name,
                nameEn: seed.nameEn || '',
                type: 'platform',
                numbers: seed.numbers,
                numberEnabled: seed.numberEnabled,
                paymentAccounts: seed.paymentAccounts,
                uniquePaisa: seed.uniquePaisa,
                sessionMinutes: seed.sessionMinutes,
                storeKeyHash:
                  (legacyRaw &&
                    typeof legacyRaw.storeKeyHash === 'string' &&
                    legacyRaw.storeKeyHash) ||
                  freshStoreKeyHash,
                storeKeyLegacy: false,
                webhookUrl: seed.webhookUrl,
                webhookSecretSet: seed.webhookSecretSet,
                lastWebhook: seed.lastWebhook,
                logoUrl: seed.logoUrl,
                logoDataUrl: seed.logoDataUrl || '',
                accentColor: seed.accentColor,
                memberRoles: {},
                memberEmails: {},
                memberUids: [],
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              if (
                legacyRaw &&
                typeof legacyRaw.webhookSecretHash === 'string' &&
                legacyRaw.webhookSecretHash
              ) {
                platformStorePayload.webhookSecretHash = legacyRaw.webhookSecretHash;
              }
              if (
                legacyRaw &&
                legacyRaw.apiCredential &&
                typeof legacyRaw.apiCredential === 'object'
              ) {
                platformStorePayload.apiCredential = legacyRaw.apiCredential;
              }
              await setDoc(
                doc(activeDb, 'payStores', PLATFORM_SUBSCRIPTION_STORE_ID),
                platformStorePayload
              );
            } else {
              const existingData = platformStoreSnap.data();
              if (
                existingData.accountId !== PLATFORM_STORE_ACCOUNT_ID ||
                existingData.type !== 'platform'
              ) {
                await updateDoc(doc(activeDb, 'payStores', PLATFORM_SUBSCRIPTION_STORE_ID), {
                  accountId: PLATFORM_STORE_ACCOUNT_ID,
                  type: 'platform',
                  memberRoles: {},
                  memberEmails: {},
                  memberUids: [],
                  updatedAt: serverTimestamp(),
                });
              }
            }

            if (
              legacyMerchantSubSnap.exists() &&
              legacyRaw &&
              (legacyRaw.type !== 'customer' ||
                legacyRaw.accountId === PLATFORM_STORE_ACCOUNT_ID ||
                !legacyRaw.accountId)
            ) {
              const legacyPatch: Record<string, unknown> = {
                type: 'customer',
                updatedAt: serverTimestamp(),
              };
              if (legacyRaw.accountId === PLATFORM_STORE_ACCOUNT_ID || !legacyRaw.accountId) {
                legacyPatch.accountId = uid;
              }
              await updateDoc(
                doc(activeDb, 'payStores', LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID),
                legacyPatch
              );
            }

            const rawSubId = platformCfgSnap.exists()
              ? (platformCfgSnap.data().subscriptionStoreId as string | undefined)
              : null;
            if (rawSubId !== PLATFORM_SUBSCRIPTION_STORE_ID) {
              const existingCfg = platformCfgSnap.exists()
                ? mapPlatformConfig(platformCfgSnap.data())
                : DEFAULT_PLATFORM_CONFIG;
              await setDoc(
                doc(activeDb, 'payPlatform', 'config'),
                {
                  workerBaseUrl: existingCfg.workerBaseUrl || '',
                  migratedFromSettingsMain: existingCfg.migratedFromSettingsMain,
                  migratedStoreId: existingCfg.migratedStoreId,
                  trialPlanId: existingCfg.trialPlanId || SEEDED_PLAN_IDS.standard,
                  subscriptionStoreId: PLATFORM_SUBSCRIPTION_STORE_ID,
                  plansSeeded: true,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
            }
          }
        } catch {
          // Non-fatal if rules not yet deployed or offline
        }
      }

      if (cancelled) return;

      // 5. Attach real-time tenant-scoped listeners
      const uPlatform = onSnapshot(
        doc(activeDb, 'payPlatform', 'config'),
        (snap) => {
          if (snap.exists()) {
            const cfg = mapPlatformConfig(snap.data());
            setPlatformConfig(cfg);
            cacheWorkerConfigLocally(cfg.workerBaseUrl, '');
          }
        },
        () => {}
      );

      const uAccount = onSnapshot(
        accountRef,
        (snap) => {
          if (snap.exists()) {
            const mapped = mapAccount(snap.id, snap.data());
            // Preserve dual-role separation: if a designated verified Super Admin also owns a
            // merchant payAccounts doc (whose stored isSuperAdmin may be false), project Super Admin
            // role ONLY inside Admin Portal without mutating or downgrading the merchant record.
            setAccount(
              isAdminSession && isBootstrappedSuperAdmin
                ? { ...mapped, isSuperAdmin: true }
                : mapped
            );
          }
          setDataLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `payAccounts/${uid}`, activeAuth)
      );

      const addonsQuery =
        isSuperAdminFlag && isAdminSession
          ? collection(activeDb, 'payAddons')
          : query(collection(activeDb, 'payAddons'), where('active', '==', true));
      const uAddons = onSnapshot(
        addonsQuery,
        (snap) => {
          setAddons(
            snap.docs
              .map((d) => mapAddon(d.id, d.data()))
              .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs)
          );
        },
        () => {}
      );

      const uChangelog = onSnapshot(
        query(collection(activeDb, 'payChangelog'), where('createdAt', '!=', null)),
        (snap) => {
          setChangelog(
            snap.docs
              .map((d) => mapChangelog(d.id, d.data()))
              .sort((a, b) => b.createdAtMs - a.createdAtMs)
          );
        },
        () => {}
      );

      unsubs.push(uPlatform, uAccount, uAddons, uChangelog);

      if (!isAdminSession) {
        type OwnedBucketKey = 'accountId' | 'ownerUid' | 'ownerId' | 'merchantId' | 'ownerEmail';
        const ownedBuckets: Record<OwnedBucketKey, PayStoreDoc[]> = {
          accountId: [],
          ownerUid: [],
          ownerId: [],
          merchantId: [],
          ownerEmail: [],
        };
        const selfRepairedStoreIds = new Set<string>();
        const hasTrustedEmail = Boolean(
          emailLower &&
            (fbUser.emailVerified ||
              hasVerifiedGoogleProviderForEmail(emailLower, fbUser.providerData))
        );
        const expectedBuckets: OwnedBucketKey[] = [
          'accountId',
          'ownerUid',
          'ownerId',
          'merchantId',
          ...(hasTrustedEmail && emailLower ? (['ownerEmail'] as const) : []),
        ];
        const settledBuckets = new Set<OwnedBucketKey>();

        const haveAllBucketsSettled = () =>
          expectedBuckets.every((key) => settledBuckets.has(key));

        const publishMergedOwnedStores = () => {
          const byId = new Map<string, PayStoreDoc>();
          for (const bucket of [
            ownedBuckets.accountId,
            ownedBuckets.ownerUid,
            ownedBuckets.ownerId,
            ownedBuckets.merchantId,
            ownedBuckets.ownerEmail,
          ]) {
            for (const s of bucket) {
              const existing = byId.get(s.id);
              byId.set(s.id, existing ? pickNewerStoreDoc(existing, s) : s);
            }
          }
          const merged = applyStoreSettingsFreshOverlays(
            filterMerchantVisibleStores(
              Array.from(byId.values()).sort((a, b) => a.createdAtMs - b.createdAtMs)
            ),
            { ownerScope: uid }
          );
          setOwnedStores(merged);
          if (haveAllBucketsSettled()) {
            setOwnedStoresLoaded(true);
          }

          // Automatically self-repair missing or mismatched ownerUid / ownerEmail / accountId on own stores
          // (authorized strictly by Firestore rule Branch 6b for the caller's own UID & verified/Google lowercase email).
          for (const s of merged) {
            if (selfRepairedStoreIds.has(s.id)) continue;
            const needsAccountIdRepair = (s.rawAccountId || s.accountId || '').trim() !== uid;
            const needsOwnerUidRepair = (s.ownerUid || '').trim() !== uid;
            const needsLegacyNormalization = Boolean(
              ((s.legacyOwnerId || '').trim() === uid || (s.legacyMerchantId || '').trim() === uid) &&
                (needsAccountIdRepair || needsOwnerUidRepair)
            );
            const needsOwnerEmailRepair = Boolean(
              hasTrustedEmail &&
                emailLower &&
                (s.rawOwnerEmail ?? s.ownerEmail ?? '').trim() !== emailLower
            );
            if (
              needsAccountIdRepair ||
              needsOwnerUidRepair ||
              needsLegacyNormalization ||
              needsOwnerEmailRepair
            ) {
              selfRepairedStoreIds.add(s.id);
              void updateDoc(doc(activeDb, 'payStores', s.id), {
                accountId: uid,
                ownerUid: uid,
                ...(hasTrustedEmail && emailLower ? { ownerEmail: emailLower } : {}),
                updatedAt: serverTimestamp(),
              }).catch(() => {
                // Non-fatal; Super Admin audit/repair tool and Worker fallback remain available
              });
            }
          }
        };

        const markBucketSettled = (key: OwnedBucketKey) => {
          settledBuckets.add(key);
        };

        // Safety fallback so a stalled secondary listener can never keep the portal stuck loading indefinitely.
        const settleTimer =
          typeof window !== 'undefined'
            ? window.setTimeout(() => {
                if (!haveAllBucketsSettled()) {
                  for (const key of expectedBuckets) {
                    settledBuckets.add(key);
                  }
                  publishMergedOwnedStores();
                }
              }, 3000)
            : null;
        if (settleTimer !== null && typeof window !== 'undefined') {
          unsubs.push(() => window.clearTimeout(settleTimer));
        }

        const mapConfirmedStoreDocs = (
          docs: Array<{ id: string; metadata: { hasPendingWrites: boolean }; data: () => Record<string, unknown> }>
        ) =>
          docs
            .filter((d) => !(pendingCreateStoreIdsRef.current.has(d.id) && d.metadata.hasPendingWrites))
            .map((d) => mapStore(d.id, d.data()));

        const uOwnedStores = onSnapshot(
          query(collection(activeDb, 'payStores'), where('accountId', '==', uid)),
          (snap) => {
            ownedBuckets.accountId = mapConfirmedStoreDocs(snap.docs);
            markBucketSettled('accountId');
            publishMergedOwnedStores();
          },
          (err) => {
            markBucketSettled('accountId');
            publishMergedOwnedStores();
            handleFirestoreError(err, OperationType.LIST, 'payStores', activeAuth);
          }
        );

        const uOwnedByOwnerUid = onSnapshot(
          query(collection(activeDb, 'payStores'), where('ownerUid', '==', uid)),
          (snap) => {
            ownedBuckets.ownerUid = mapConfirmedStoreDocs(snap.docs);
            markBucketSettled('ownerUid');
            publishMergedOwnedStores();
          },
          () => {
            // Secondary ownership discovery listener; ignore if older rules reject
            markBucketSettled('ownerUid');
            publishMergedOwnedStores();
          }
        );
        unsubs.push(uOwnedByOwnerUid);

        const uOwnedByOwnerId = onSnapshot(
          query(collection(activeDb, 'payStores'), where('ownerId', '==', uid)),
          (snap) => {
            ownedBuckets.ownerId = mapConfirmedStoreDocs(snap.docs);
            markBucketSettled('ownerId');
            publishMergedOwnedStores();
          },
          () => {
            // Legacy ownerId discovery listener; ignore if older rules reject
            markBucketSettled('ownerId');
            publishMergedOwnedStores();
          }
        );
        unsubs.push(uOwnedByOwnerId);

        const uOwnedByMerchantId = onSnapshot(
          query(collection(activeDb, 'payStores'), where('merchantId', '==', uid)),
          (snap) => {
            ownedBuckets.merchantId = mapConfirmedStoreDocs(snap.docs);
            markBucketSettled('merchantId');
            publishMergedOwnedStores();
          },
          () => {
            // Legacy merchantId discovery listener; ignore if older rules reject
            markBucketSettled('merchantId');
            publishMergedOwnedStores();
          }
        );
        unsubs.push(uOwnedByMerchantId);

        if (hasTrustedEmail && emailLower) {
          const uOwnedByOwnerEmail = onSnapshot(
            query(collection(activeDb, 'payStores'), where('ownerEmail', '==', emailLower)),
            (snap) => {
              ownedBuckets.ownerEmail = mapConfirmedStoreDocs(snap.docs);
              markBucketSettled('ownerEmail');
              publishMergedOwnedStores();
            },
            () => {
              // Secondary verified/Google-email ownership discovery listener; ignore if older rules reject
              markBucketSettled('ownerEmail');
              publishMergedOwnedStores();
            }
          );
          unsubs.push(uOwnedByOwnerEmail);
        }

        const uSharedStores = onSnapshot(
          query(collection(activeDb, 'payStores'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            setSharedStores(
              applyStoreSettingsFreshOverlays(
                filterMerchantVisibleStores(
                  snap.docs
                    .map((d) => mapStore(d.id, d.data()))
                    .sort((a, b) => a.createdAtMs - b.createdAtMs)
                ),
                { ownerScope: uid }
              )
            );
            setSharedStoresLoaded(true);
          },
          (err) => {
            setSharedStoresLoaded(true);
            handleFirestoreError(err, OperationType.LIST, 'payStores(shared)', activeAuth);
          }
        );

        const uOwnedSessions = onSnapshot(
          query(collection(activeDb, 'paySessions'), where('accountId', '==', uid)),
          (snap) => {
            setOwnedSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'paySessions', activeAuth)
        );

        const uSharedSessions = onSnapshot(
          query(collection(activeDb, 'paySessions'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            setSharedSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'paySessions(shared)', activeAuth)
        );

        const uReceipts = onSnapshot(
          query(collection(activeDb, 'paySessions'), where('subscriptionRefAccountId', '==', uid)),
          (snap) => {
            setSubscriptionSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => (b.paidAtMs ?? b.createdAtMs) - (a.paidAtMs ?? a.createdAtMs))
            );
          },
          () => {}
        );

        const uSms = onSnapshot(
          query(collection(activeDb, 'paySms'), where('accountId', '==', uid)),
          (snap) => {
            setSmsList(
              snap.docs
                .map((d) => mapSms(d.id, d.data()))
                .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'paySms', activeAuth)
        );

        const uDevices = onSnapshot(
          query(collection(activeDb, 'payDevices'), where('accountId', '==', uid)),
          (snap) => {
            setDevices(
              snap.docs
                .map((d) => mapDevice(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payDevices', activeAuth)
        );

        const uTokens = onSnapshot(
          query(collection(activeDb, 'pairingTokens'), where('accountId', '==', uid)),
          (snap) => {
            setPairingTokens(
              snap.docs
                .map((d) => mapPairingToken(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        unsubs.push(
          uOwnedStores,
          uSharedStores,
          uOwnedSessions,
          uSharedSessions,
          uReceipts,
          uSms,
          uDevices,
          uTokens
        );
      }

      // 6. Super Admin platform-wide monitors (ONLY attached when entered via /admin)
      if (isSuperAdminFlag && isAdminSession) {
        const uAllAccounts = onSnapshot(
          collection(activeDb, 'payAccounts'),
          (snap) => {
            setAllAccounts(
              snap.docs
                .map((d) => mapAccount(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payAccounts(admin)', activeAuth)
        );

        const uAllStores = onSnapshot(
          collection(activeDb, 'payStores'),
          (snap) => {
            const mapped = applyStoreSettingsFreshOverlays(
              snap.docs
                .map((d) => mapStore(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs),
              { ownerScope: uid }
            );
            if (!mapped.some((s) => s.id === PLATFORM_SUBSCRIPTION_STORE_ID)) {
              const legacyCandidate =
                mapped.find((s) => s.id === LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID) || null;
              mapped.unshift(buildPlatformSubscriptionStoreSeed(legacyCandidate));
            }
            setAllStores(mapped);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payStores(admin)', activeAuth)
        );

        // Strictly query-scoped to the platform store only — NEVER pulls other merchants' paySessions
        const uPlatformDirectSessions = onSnapshot(
          query(collection(activeDb, 'paySessions'), where('storeId', '==', PLATFORM_SUBSCRIPTION_STORE_ID)),
          (snap) => {
            setPlatformDirectSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'paySessions(platform)', activeAuth)
        );

        const uPlatformSubTypeSessions = onSnapshot(
          query(collection(activeDb, 'paySessions'), where('subscriptionItemType', 'in', ['plan', 'addon'])),
          (snap) => {
            setPlatformSubscriptionTypeSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        // Strictly query-scoped to platform-store SMS only — NEVER pulls other merchants' paySms
        const uPlatformSmsByStore = onSnapshot(
          query(collection(activeDb, 'paySms'), where('storeId', '==', PLATFORM_SUBSCRIPTION_STORE_ID)),
          (snap) => {
            setPlatformStoreSmsByStore(
              snap.docs
                .map((d) => mapSms(d.id, d.data()))
                .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
            );
          },
          () => {}
        );

        const uPlatformSmsByAccount = onSnapshot(
          query(collection(activeDb, 'paySms'), where('accountId', '==', PLATFORM_STORE_ACCOUNT_ID)),
          (snap) => {
            setPlatformStoreSmsByAccount(
              snap.docs
                .map((d) => mapSms(d.id, d.data()))
                .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
            );
          },
          () => {}
        );

        const uAllDevices = onSnapshot(
          collection(activeDb, 'payDevices'),
          (snap) => {
            setAllDevices(
              snap.docs
                .map((d) => mapDevice(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payDevices(admin)', activeAuth)
        );

        const uActivity = onSnapshot(
          collection(activeDb, 'payActivity'),
          (snap) => {
            const mapped = snap.docs
              .map((d) => mapActivity(d.id, d.data()))
              .sort((a, b) => b.createdAtMs - a.createdAtMs);
            setActivityLog(mapped);

            // Prompt 63 Defect 1: Idempotently scrub any pre-existing payActivity docs containing
            // raw secrets (pvk_/pvs_/whsec_) or bare internal document IDs in detail/note.
            const dirtyDocs: Array<{ id: string; detail: string; note: string }> = [];
            for (const d of snap.docs) {
              if (scrubbedActivityIdsRef.current.has(d.id)) continue;
              const raw = d.data();
              if (activityNeedsScrubbing(raw)) {
                scrubbedActivityIdsRef.current.add(d.id);
                const cleanDetail = sanitizeActivityText(String(raw.detail || '')).slice(0, 400);
                const cleanNote = sanitizeActivityNote(String(raw.note || ''), {
                  action: typeof raw.action === 'string' ? raw.action : undefined,
                  targetType: typeof raw.targetType === 'string' ? raw.targetType : undefined,
                  detail: cleanDetail,
                });
                dirtyDocs.push({ id: d.id, detail: cleanDetail, note: cleanNote });
              }
            }
            if (dirtyDocs.length > 0) {
              void (async () => {
                try {
                  const batch = writeBatch(activeDb);
                  for (const item of dirtyDocs.slice(0, 40)) {
                    batch.update(doc(activeDb, 'payActivity', item.id), {
                      detail: item.detail,
                      note: item.note,
                    });
                  }
                  await batch.commit();
                } catch {
                  // Rules or offline may block scrub; UI masking remains enforced via mapActivity
                }
              })();
            }
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payActivity', activeAuth)
        );

        const uCoupons = onSnapshot(
          collection(activeDb, 'payCoupons'),
          (snap) => {
            setCoupons(
              snap.docs
                .map((d) => mapCoupon(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        const uPurchases = onSnapshot(
          collection(activeDb, 'paySubscriptionPurchases'),
          (snap) => {
            setSubscriptionPurchases(
              snap.docs
                .map((d) => mapSubscriptionPurchase(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        const uAppReleases = onSnapshot(
          collection(activeDb, 'appReleases'),
          (snap) => {
            setAppReleases(
              snap.docs
                .map((d) => mapAppRelease(d.id, d.data()))
                .sort((a, b) => b.versionCode - a.versionCode || b.createdAtMs - a.createdAtMs)
            );
            setAppReleasesLoaded(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'appReleases(admin)', activeAuth)
        );

        const uStaffRoles = onSnapshot(
          collection(activeDb, 'roles'),
          (snap) => {
            setStaffRoles(
              snap.docs
                .map((d) => mapStaffRole(d.id, d.data()))
                .sort((a, b) => a.createdAtMs - b.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'roles(admin)', activeAuth)
        );

        const uStaffMembers = onSnapshot(
          collection(activeDb, 'staff'),
          (snap) => {
            setStaffMembers(
              snap.docs
                .map((d) => mapStaffMember(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'staff(admin)', activeAuth)
        );

        const uMerchantNotes = onSnapshot(
          collection(activeDb, 'merchantSupportNotes'),
          (snap) => {
            setMerchantSupportNotes(
              snap.docs
                .map((d) => mapMerchantSupportNote(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        );

        unsubs.push(
          uAllAccounts,
          uAllStores,
          uPlatformDirectSessions,
          uPlatformSubTypeSessions,
          uPlatformSmsByStore,
          uPlatformSmsByAccount,
          uAllDevices,
          uActivity,
          uCoupons,
          uPurchases,
          uAppReleases,
          uStaffRoles,
          uStaffMembers,
          uMerchantNotes
        );
      }
    };

    void bootstrapAndSubscribe();

    return () => {
      cancelled = true;
      for (const u of unsubs) u();
    };
  }, [isAutoTest, authReady, fbUser, portalContext, activeDb, activeAuth, clearPlatformPaymentSlices]);

  // Query-scoped listener for historical platform subscription sessions referenced by paySubscriptionPurchases
  // (e.g. pre-Prompt-49 subscription funnel sessions). Uses documentId() `in` chunks so NO non-subscription
  // merchant session can ever be fetched from Firestore.
  useEffect(() => {
    if (isAutoTest || !authReady || !fbUser || portalContext !== 'admin') {
      setPlatformPurchaseLinkedSessions([]);
      return;
    }
    const uniqueSessionIds = Array.from(
      new Set(
        subscriptionPurchases
          .map((p) => (p.sessionId || '').trim())
          .filter((id) => id.length > 0)
      )
    );
    if (uniqueSessionIds.length === 0) {
      setPlatformPurchaseLinkedSessions([]);
      return;
    }

    const CHUNK_SIZE = 30;
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueSessionIds.length; i += CHUNK_SIZE) {
      chunks.push(uniqueSessionIds.slice(i, i + CHUNK_SIZE));
    }

    const chunkResults = new Map<number, PaySessionDoc[]>();
    const recompute = () => {
      const merged = new Map<string, PaySessionDoc>();
      for (const docs of chunkResults.values()) {
        for (const s of docs) merged.set(s.id, s);
      }
      setPlatformPurchaseLinkedSessions(
        Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
    };

    const unsubs = chunks.map((chunk, idx) =>
      onSnapshot(
        query(collection(activeDb, 'paySessions'), where(documentId(), 'in', chunk)),
        (snap) => {
          chunkResults.set(
            idx,
            snap.docs.map((d) => mapSession(d.id, d.data()))
          );
          recompute();
        },
        () => {}
      )
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [isAutoTest, authReady, fbUser, portalContext, subscriptionPurchases, activeDb]);

  // Dynamic permission-scoped listeners for active Staff Member (Admin Portal ONLY)
  useEffect(() => {
    if (
      isAutoTest ||
      !authReady ||
      !fbUser ||
      portalContext !== 'admin' ||
      !currentStaff ||
      currentStaff.status !== 'active'
    ) {
      return;
    }
    if (account?.isSuperAdmin) return;
    const providerIds = fbUser.providerData.map((p) => p.providerId).filter(Boolean);
    if (
      shouldRequireStaffPasswordChange({
        isSuperAdmin: false,
        staff: currentStaff,
        signInMethod: adminSignInMethod,
        providerIds,
      })
    ) {
      // Do NOT load any admin collection data until staff completes mandatory first-login password change
      setAllAccounts([]);
      setAllStores([]);
      clearPlatformPaymentSlices();
      setAllDevices([]);
      setActivityLog([]);
      setSubscriptionPurchases([]);
      setStaffRoles([]);
      setStaffMembers([]);
      setMerchantSupportNotes([]);
      setAppReleases([]);
      return;
    }

    const rules = currentStaff.effectiveRules;
    const unsubs: Array<() => void> = [];

    if (rules.merchants.view || rules.reports.view || rules.notifications.view) {
      unsubs.push(
        onSnapshot(
          collection(activeDb, 'payAccounts'),
          (snap) => {
            setAllAccounts(
              snap.docs
                .map((d) => mapAccount(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        )
      );
    } else {
      setAllAccounts([]);
    }

    if (
      rules.merchants.view ||
      rules.reports.view ||
      rules.stores.view ||
      rules.platform_store.view ||
      rules.payments.view
    ) {
      unsubs.push(
        onSnapshot(
          collection(activeDb, 'payStores'),
          (snap) => {
            const mapped = applyStoreSettingsFreshOverlays(
              snap.docs
                .map((d) => mapStore(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs),
              { ownerScope: activeAccountUidRef.current }
            );
            if (!mapped.some((s) => s.id === PLATFORM_SUBSCRIPTION_STORE_ID)) {
              const legacyCandidate =
                mapped.find((s) => s.id === LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID) || null;
              mapped.unshift(buildPlatformSubscriptionStoreSeed(legacyCandidate));
            }
            setAllStores(mapped);
          },
          () => {}
        )
      );
    } else {
      setAllStores([]);
    }

    if (rules.notifications.view || rules.reports.view) {
      unsubs.push(
        onSnapshot(
          collection(activeDb, 'payDevices'),
          (snap) => {
            setAllDevices(
              snap.docs
                .map((d) => mapDevice(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        )
      );
    } else {
      setAllDevices([]);
    }

    if (rules.payments.view || rules.platform_store.view || rules.reports.view) {
      // Strictly query-scoped to platform store sessions & SMS only (never merchant sessions)
      unsubs.push(
        onSnapshot(
          query(collection(activeDb, 'paySessions'), where('storeId', '==', PLATFORM_SUBSCRIPTION_STORE_ID)),
          (snap) => {
            setPlatformDirectSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        ),
        onSnapshot(
          query(collection(activeDb, 'paySessions'), where('subscriptionItemType', 'in', ['plan', 'addon'])),
          (snap) => {
            setPlatformSubscriptionTypeSessions(
              snap.docs
                .map((d) => mapSession(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        ),
        onSnapshot(
          query(collection(activeDb, 'paySms'), where('storeId', '==', PLATFORM_SUBSCRIPTION_STORE_ID)),
          (snap) => {
            setPlatformStoreSmsByStore(
              snap.docs
                .map((d) => mapSms(d.id, d.data()))
                .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
            );
          },
          () => {}
        ),
        onSnapshot(
          query(collection(activeDb, 'paySms'), where('accountId', '==', PLATFORM_STORE_ACCOUNT_ID)),
          (snap) => {
            setPlatformStoreSmsByAccount(
              snap.docs
                .map((d) => mapSms(d.id, d.data()))
                .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
            );
          },
          () => {}
        ),
        onSnapshot(
          collection(activeDb, 'paySubscriptionPurchases'),
          (snap) => {
            setSubscriptionPurchases(
              snap.docs
                .map((d) => mapSubscriptionPurchase(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        )
      );
    } else {
      clearPlatformPaymentSlices();
      setSubscriptionPurchases([]);
    }

    // Only Super Admin may list /roles and /staff (strict Firestore rules isolation)
    setStaffRoles([]);
    setStaffMembers([]);

    if (rules.app_updates.view) {
      unsubs.push(
        onSnapshot(
          collection(activeDb, 'appReleases'),
          (snap) => {
            setAppReleases(
              snap.docs
                .map((d) => mapAppRelease(d.id, d.data()))
                .sort((a, b) => b.versionCode - a.versionCode || b.createdAtMs - a.createdAtMs)
            );
            setAppReleasesLoaded(true);
          },
          () => {}
        )
      );
    } else {
      setAppReleases([]);
    }

    if (rules.merchant_notes.view) {
      unsubs.push(
        onSnapshot(
          collection(activeDb, 'merchantSupportNotes'),
          (snap) => {
            setMerchantSupportNotes(
              snap.docs
                .map((d) => mapMerchantSupportNote(d.id, d.data()))
                .sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          () => {}
        )
      );
    } else {
      setMerchantSupportNotes([]);
    }

    unsubs.push(
      onSnapshot(
        collection(activeDb, 'payActivity'),
        (snap) => {
          setActivityLog(
            snap.docs
              .map((d) => mapActivity(d.id, d.data()))
              .sort((a, b) => b.createdAtMs - a.createdAtMs)
          );
        },
        () => {}
      )
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [
    isAutoTest,
    authReady,
    fbUser,
    portalContext,
    currentStaff,
    account?.isSuperAdmin,
    adminSignInMethod,
    activeDb,
    clearPlatformPaymentSlices,
  ]);

  // If an account is on an archived plan (hidden from active plans list), fetch it directly so limits stay live
  useEffect(() => {
    if (isAutoTest || !fbUser || !account?.planId || account.isSuperAdmin) return;
    if (plans.some((p) => p.id === account.planId)) return;
    let cancelled = false;
    void getDoc(doc(activeDb, 'payPlans', account.planId))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const fetched = mapPlan(snap.id, snap.data());
        setPlans((prev) => (prev.some((p) => p.id === fetched.id) ? prev : [...prev, fetched]));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAutoTest, fbUser, account, plans, activeDb]);

  const isVerifiedSuperAdmin = useMemo(
    () =>
      isVerifiedSuperAdminSession({
        isAutoTest,
        accountIsSuperAdmin: account?.isSuperAdmin,
        email: fbUser?.email || account?.email,
        emailVerified: Boolean(fbUser?.emailVerified),
        signInMethod: adminSignInMethod,
        providerData: fbUser?.providerData,
      }),
    [
      isAutoTest,
      account?.isSuperAdmin,
      account?.email,
      fbUser?.email,
      fbUser?.emailVerified,
      fbUser?.providerData,
      adminSignInMethod,
    ]
  );

  const canAdmin = useCallback(
    (area: StaffAreaKey, action: StaffActionKey): boolean =>
      checkAdminPermission(isVerifiedSuperAdmin, currentStaff, area, action),
    [isVerifiedSuperAdmin, currentStaff]
  );

  const isAdminPortalUser = useMemo(
    () => Boolean(isVerifiedSuperAdmin || (currentStaff && currentStaff.status === 'active')),
    [isVerifiedSuperAdmin, currentStaff]
  );

  const mustChangeStaffPassword = useMemo(
    () =>
      shouldRequireStaffPasswordChange({
        isSuperAdmin: isVerifiedSuperAdmin,
        staff: currentStaff,
        signInMethod: adminSignInMethod,
        providerIds: fbUser?.providerData?.map((p) => p.providerId).filter(Boolean),
      }),
    [isVerifiedSuperAdmin, currentStaff, adminSignInMethod, fbUser]
  );

  // Derived data
  const publishedAppRelease = useMemo(() => {
    const platformFallback = buildReleaseFromPlatformConfig(platformConfig);
    if (account?.isSuperAdmin || canAdmin('app_updates', 'view') || isAutoTest) {
      return (
        pickLatestPublishedRelease(appReleases) ??
        pickLatestPublishedRelease(publishedReleasesSnapshot) ??
        platformFallback
      );
    }
    return pickLatestPublishedRelease(publishedReleasesSnapshot) ?? platformFallback;
  }, [
    account?.isSuperAdmin,
    canAdmin,
    isAutoTest,
    appReleases,
    publishedReleasesSnapshot,
    platformConfig,
  ]);

  const visibleMarketingPlans = useMemo(
    () => selectMarketingVisiblePlans(plans),
    [plans]
  );

  const effectivePlan = useMemo(
    () =>
      account ? resolveEffectiveAccountPlan(account, plans, platformConfig, Date.now()) : null,
    [account, plans, platformConfig]
  );

  const pausedStoreIds = useMemo(
    () =>
      account && effectivePlan
        ? computePausedStoreIds(ownedStores, effectivePlan.storeLimit, account.isSuperAdmin)
        : new Set<string>(),
    [account, effectivePlan, ownedStores]
  );

  const accessibleStores = useMemo(() => {
    const map = new Map<string, PayStoreDoc>();
    for (const s of filterMerchantVisibleStores(ownedStores)) map.set(s.id, s);
    for (const s of filterMerchantVisibleStores(sharedStores)) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [ownedStores, sharedStores]);

  accessibleStoresRef.current = accessibleStores;

  const storesSnapshotsLoaded = isAutoTest || (ownedStoresLoaded && sharedStoresLoaded);
  const isMerchantStoreSelectionContext = Boolean(
    activeAccountUidForStore && (isAutoTest || portalContext === 'merchant')
  );

  // One-time initial store selection ONLY AFTER all store discovery buckets finish loading.
  // Exact restore order: (a) URL slug -> (b) per-account localStorage -> (c) all-stores overview (2+) or single store.
  // Persists explicit URL deep-link choices (`store_route` / `all_stores_overview`) so future closes/reopens return there;
  // clears ONLY when saved store id no longer exists.
  useEffect(() => {
    if (!isMerchantStoreSelectionContext || !storesSnapshotsLoaded || !activeAccountUidForStore) {
      return;
    }
    if (storeSelectionResolvedForUid === activeAccountUidForStore) {
      return;
    }

    const parsedUrl =
      typeof window !== 'undefined'
        ? parseMerchantRouteUrl(window.location.pathname, window.location.search)
        : {
            kind: 'default' as const,
            storeSlug: null,
            section: 'overview' as const,
            settingsTab: null,
            isLegacyQuery: false,
          };
    const savedStoreId = readPersistedSelectedStoreId(activeAccountUidForStore);
    const resolved = resolveInitialStoreSelection({
      stores: accessibleStores,
      parsedUrl,
      savedStoreId,
    });

    if (resolved.shouldClearSavedStorage) {
      clearPersistedSelectedStoreId(activeAccountUidForStore);
    }

    if (parsedUrl.kind === 'store_route' && resolved.selectedStoreId) {
      writePersistedSelectedStoreId(resolved.selectedStoreId, activeAccountUidForStore);
    } else if (parsedUrl.kind === 'all_stores_overview' && resolved.mode === 'all_stores') {
      writePersistedSelectedStoreId(ALL_STORES_SWITCHER_VALUE, activeAccountUidForStore);
    }

    setSelectedStoreIdState(resolved.selectedStoreId);
    setIsAllStoresOverview(resolved.mode === 'all_stores');
    setStoreSelectionResolvedForUid(activeAccountUidForStore);
  }, [
    isMerchantStoreSelectionContext,
    storesSnapshotsLoaded,
    activeAccountUidForStore,
    storeSelectionResolvedForUid,
    accessibleStores,
  ]);

  const storesLoaded = Boolean(
    storesSnapshotsLoaded &&
      (!isMerchantStoreSelectionContext ||
        storeSelectionResolvedForUid === activeAccountUidForStore)
  );

  // Post-initialization guard: ONLY reacts if a previously selected store is deleted/removed
  // or if all-stores overview shrinks to a single remaining store on a non-/stores/... URL.
  useEffect(() => {
    if (!storesLoaded || !isMerchantStoreSelectionContext) return;

    const isExplicitAllStoresUrl =
      typeof window !== 'undefined' &&
      parseMerchantRouteUrl(window.location.pathname, window.location.search).kind ===
        'all_stores_overview';

    if (selectedStoreId && !accessibleStores.some((s) => s.id === selectedStoreId)) {
      if (readPersistedSelectedStoreId(activeAccountUidForStore) === selectedStoreId) {
        clearPersistedSelectedStoreId(activeAccountUidForStore);
      }
      if (accessibleStores.length >= 2 || isExplicitAllStoresUrl) {
        selectAllStoresOverview({ replaceHistory: true });
      } else if (accessibleStores.length === 1) {
        setSelectedStoreId(accessibleStores[0].id, {
          replaceHistory: true,
          skipStorageWrite: true,
          storesOverride: accessibleStores,
        });
      } else {
        setSelectedStoreIdState(null);
        setIsAllStoresOverview(false);
      }
      return;
    }

    if (isAllStoresOverview && accessibleStores.length === 1 && !isExplicitAllStoresUrl) {
      setSelectedStoreId(accessibleStores[0].id, {
        replaceHistory: true,
        skipStorageWrite: true,
        storesOverride: accessibleStores,
      });
      return;
    }

    if (!selectedStoreId && !isAllStoresOverview && accessibleStores.length === 1) {
      if (isExplicitAllStoresUrl) {
        setIsAllStoresOverview(true);
      } else {
        setSelectedStoreIdState(accessibleStores[0].id);
      }
    }
  }, [
    storesLoaded,
    isMerchantStoreSelectionContext,
    activeAccountUidForStore,
    accessibleStores,
    selectedStoreId,
    isAllStoresOverview,
    selectAllStoresOverview,
    setSelectedStoreId,
  ]);

  const selectedStore = useMemo(
    () =>
      selectedStoreId
        ? accessibleStores.find((s) => s.id === selectedStoreId) || null
        : null,
    [accessibleStores, selectedStoreId]
  );

  const selectedStoreIsPaused = useMemo(
    () => Boolean(selectedStore && pausedStoreIds.has(selectedStore.id)),
    [selectedStore, pausedStoreIds]
  );

  useEffect(() => {
    if (selectedStore) {
      cacheWorkerConfigLocally(platformConfig.workerBaseUrl, selectedStore.name);
    }
  }, [platformConfig.workerBaseUrl, selectedStore]);

  // Server-authoritative store refresh on reload/switch so stale snapshots never stick
  useEffect(() => {
    if (isAutoTest || !storesLoaded || !fbUser?.uid || !selectedStoreId) return;
    let cancelled = false;
    const targetStoreId = selectedStoreId;
    const ownerUid = fbUser.uid;
    void (async () => {
      try {
        const snap = await getDocFromServer(doc(getDb(), 'payStores', targetStoreId));
        if (cancelled || !snap.exists()) return;
        const fresh = applyStoreSettingsFreshOverlay(mapStore(snap.id, snap.data()), {
          ownerScope: ownerUid,
        });
        const mergeInto = (prev: PayStoreDoc[]) =>
          prev.map((s) => (s.id === fresh.id ? pickNewerStoreDoc(s, fresh) : s));
        setOwnedStores(mergeInto);
        setSharedStores(mergeInto);
        setAllStores(mergeInto);
      } catch {
        // Offline or permission-restricted; listeners and freshness overlay remain active.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAutoTest, storesLoaded, fbUser?.uid, selectedStoreId, getDb]);



  const accountSessions = useMemo(() => {
    const map = new Map<string, PaySessionDoc>();
    for (const s of ownedSessions) map.set(s.id, s);
    for (const s of sharedSessions) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [ownedSessions, sharedSessions]);

  const storeSessions = useMemo(() => {
    if (isAllStoresOverview) {
      const accessibleIds = new Set(accessibleStores.map((st) => st.id));
      return accountSessions.filter((s) => accessibleIds.has(s.storeId));
    }
    if (!selectedStore) return [];
    return accountSessions.filter((s) => s.storeId === selectedStore.id);
  }, [isAllStoresOverview, accessibleStores, accountSessions, selectedStore]);

  const subscriptionReceipts = useMemo(
    () =>
      subscriptionSessions
        .filter((s) => s.status === 'paid')
        .sort((a, b) => (b.paidAtMs ?? b.createdAtMs) - (a.paidAtMs ?? a.createdAtMs)),
    [subscriptionSessions]
  );

  const storeSmsPartition = useMemo(
    () =>
      isAllStoresOverview
        ? partitionSmsForAllStores(smsList, accessibleStores, accountSessions)
        : partitionSmsForStore(
            smsList,
            selectedStore?.id ?? null,
            accountSessions,
            accessibleStores
          ),
    [isAllStoresOverview, smsList, selectedStore, accountSessions, accessibleStores]
  );

  // Prompt 64: Idempotently re-attribute existing unattributed SMS by receiving-number rule
  // when the merchant account loads. Never deletes any SMS; ambiguous/unmatched SMS stay untouched.
  useEffect(() => {
    const ownerUid = isAutoTest ? account?.id : fbUser?.uid;
    if (!ownerUid || ownedStores.length === 0 || smsList.length === 0) return;

    const planned = planSmsStoreReattribution({
      smsList,
      accountSessions,
      ownedStores,
      accountId: ownerUid,
    }).filter((patch) => !reattributedSmsIdsRef.current.has(patch.smsId));

    if (planned.length === 0) return;

    for (const patch of planned) {
      reattributedSmsIdsRef.current.add(patch.smsId);
    }

    if (isAutoTest) {
      const byId = new Map(planned.map((p) => [p.smsId, p.storeId]));
      setSmsList((prev) =>
        prev.map((m) => (byId.has(m.id) ? { ...m, storeId: byId.get(m.id) ?? m.storeId } : m))
      );
      return;
    }

    void (async () => {
      try {
        const batch = writeBatch(activeDb);
        for (const patch of planned.slice(0, 40)) {
          batch.update(doc(activeDb, 'paySms', patch.smsId), { storeId: patch.storeId });
        }
        await batch.commit();
      } catch {
        // If offline or rules temporarily block backfill, in-memory attribution via storeSmsPartition still applies
      }
    })();
  }, [isAutoTest, account?.id, fbUser?.uid, ownedStores, smsList, accountSessions, activeDb]);

  const activeUser = useMemo(() => {
    if (isAutoTest) {
      if (currentStaff) {
        return {
          uid: currentStaff.id,
          email: currentStaff.email,
          displayName: currentStaff.name,
        };
      }
      if (account) {
        return { uid: account.id, email: account.email, displayName: account.displayName };
      }
    }
    if (!fbUser) return null;
    return {
      uid: fbUser.uid,
      email: fbUser.email || '',
      displayName: currentStaff?.name || fbUser.displayName || fbUser.email || '',
    };
  }, [isAutoTest, currentStaff, account, fbUser]);

  const authMetadata = useMemo<AuthSecurityMetadata>(() => {
    void authRefreshTick;
    if (isAutoTest) {
      return {
        creationTime: account ? new Date(account.createdAtMs).toUTCString() : null,
        lastSignInTime: new Date().toUTCString(),
        providerIds: ['password'],
        hasPasswordProvider: true,
        hasGoogleProvider: false,
        googleEmail: null,
        googleEmailMatchesAccount: true,
        canUnlinkGoogle: false,
        emailVerified: true,
      };
    }
    if (!fbUser) {
      return {
        creationTime: null,
        lastSignInTime: null,
        providerIds: [],
        hasPasswordProvider: false,
        hasGoogleProvider: false,
        googleEmail: null,
        googleEmailMatchesAccount: true,
        canUnlinkGoogle: false,
        emailVerified: false,
      };
    }
    const summary = resolveAuthProvidersSummary({
      accountEmail: fbUser.email || account?.email || '',
      providerData: fbUser.providerData,
    });
    return {
      creationTime: fbUser.metadata.creationTime || null,
      lastSignInTime: fbUser.metadata.lastSignInTime || null,
      providerIds: summary.providerIds,
      hasPasswordProvider: summary.hasPasswordProvider,
      hasGoogleProvider: summary.hasGoogleProvider,
      googleEmail: summary.googleEmail,
      googleEmailMatchesAccount: summary.googleEmailMatchesAccount,
      canUnlinkGoogle: summary.canUnlinkGoogle,
      emailVerified: Boolean(fbUser.emailVerified),
    };
  }, [isAutoTest, account, fbUser, authRefreshTick]);

  const planEvaluation = useMemo(
    () => (account ? evaluateAccountPlan(account, Date.now()) : null),
    [account]
  );

  const selectedStorePermissions = useMemo(
    () => getStorePermissions(selectedStore, account),
    [selectedStore, account]
  );

  const loginHistory = useMemo(
    () => accountActivities.filter((a) => a.type === 'login'),
    [accountActivities]
  );

  const deviceRejectedAlerts = useMemo(
    () => accountActivities.filter((a) => a.type === 'device_rejected'),
    [accountActivities]
  );

  const hasUnreadChangelog = useMemo(() => {
    if (!account || changelog.length === 0) return false;
    const newestMs = changelog[0].createdAtMs;
    if (!account.lastChangelogReadAtMs) return true;
    return newestMs > account.lastChangelogReadAtMs;
  }, [account, changelog]);

  // ─── Auth & Security Mutations (strictly isolated per portal runtime) ───
  const verifyAdminPortalAuthorization = useCallback(
    async (
      signedInUser: User,
      options?: { isNewUser?: boolean; signInMethod?: AdminSignInMethod }
    ): Promise<'allowed' | 'verification_required'> => {
      const adminDb = adminFirebaseRuntime.db;
      const adminAuth = adminFirebaseRuntime.auth;
      await refreshSuperAdminTokenIfNeeded(signedInUser);
      const emailLower = normalizeAuthEmail(signedInUser.email);
      let staffDoc: StaffMemberDoc | null = null;

      if (!isSuperAdminEmail(emailLower)) {
        try {
          const staffSnap = await getDoc(doc(adminDb, 'staff', signedInUser.uid));
          if (staffSnap.exists()) {
            staffDoc = mapStaffMember(staffSnap.id, staffSnap.data());
          }
        } catch {
          staffDoc = null;
        }
      }

      const decision = evaluateAdminAllowlist({
        email: emailLower,
        emailVerified: signedInUser.emailVerified === true,
        staffDoc,
        signInMethod: options?.signInMethod ?? 'unknown',
        providerData: signedInUser.providerData,
      });

      if (!decision.allowed) {
        if (decision.needsEmailVerification) {
          return 'verification_required';
        }
        clearSuperAdminVerificationHold(true);
        clearStoredPortalContext('admin');
        clearPortalLastActiveAt('admin', signedInUser.uid);
        clearTabBrowserSessionId('admin');
        clearAdminSignInMethod(signedInUser.uid);
        setAdminSignInMethod('unknown');
        if (routePortalRef.current === 'admin') {
          setPortalContext(null);
          setFbUser(null);
          setAccount(null);
          setCurrentStaff(null);
        }
        // If Firebase Auth just created a brand-new user on this rejected /admin popup,
        // remove that orphan Auth user so literally zero account is created.
        // Never delete an existing merchant/staff Firebase Auth account.
        if (options?.isNewUser === true) {
          await signedInUser.delete().catch(() => {});
        }
        await signOut(adminAuth).catch(() => {});
        throw new Error(ADMIN_ACCESS_DENIED_BN);
      }

      clearSuperAdminVerificationHold(true);
      return 'allowed';
    },
    [refreshSuperAdminTokenIfNeeded, clearSuperAdminVerificationHold]
  );

  const resendSuperAdminVerificationEmail = useCallback(async () => {
    if (isAutoTest) return;
    const current = adminFirebaseRuntime.auth.currentUser;
    if (!current) {
      throw new Error('যাচাই লিংক পাঠাতে অনুগ্রহ করে আবার সাইন ইন করুন।');
    }
    await refreshSuperAdminTokenIfNeeded(current);
    if (
      isSuperAdminEmailVerified({
        email: current.email,
        emailVerified: current.emailVerified === true,
        providerData: current.providerData,
      })
    ) {
      clearSuperAdminVerificationHold(true);
      writeStoredPortalContext(current.uid, 'admin');
      writePortalLastActiveAt('admin', current.uid, Date.now());
      setPortalSessionExpiredNotice('admin', null);
      if (routePortalRef.current === 'admin') {
        setDataLoading(true);
        setPortalContext('admin');
        setFbUser(current);
        setAuthReady(true);
        setAuthRefreshTick((t) => t + 1);
      }
      return;
    }
    try {
      await sendEmailVerification(current);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/too-many-requests') {
        throw new Error('অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।');
      }
      throw new Error('যাচাই লিংক পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
    }
  }, [
    isAutoTest,
    refreshSuperAdminTokenIfNeeded,
    clearSuperAdminVerificationHold,
    setPortalSessionExpiredNotice,
  ]);

  const verifyMerchantPortalAuthorization = useCallback(async (signedInUser: User): Promise<void> => {
    const merchantDb = merchantFirebaseRuntime.db;
    const merchantAuth = merchantFirebaseRuntime.auth;
    const emailLower = (signedInUser.email || '').trim().toLowerCase();
    if (isSuperAdminEmail(emailLower)) return;
    try {
      const [accSnap, staffSnap] = await Promise.all([
        getDoc(doc(merchantDb, 'payAccounts', signedInUser.uid)),
        getDoc(doc(merchantDb, 'staff', signedInUser.uid)),
      ]);
      if (!accSnap.exists() && staffSnap.exists()) {
        clearStoredPortalContext('merchant');
        clearPortalLastActiveAt('merchant', signedInUser.uid);
        clearTabBrowserSessionId('merchant');
        if (routePortalRef.current === 'merchant') {
          setPortalContext(null);
        }
        await signOut(merchantAuth).catch(() => {});
        throw new Error(STAFF_USE_ADMIN_PORTAL_ERROR_BN);
      }
    } catch (err) {
      if (err instanceof Error && err.message === STAFF_USE_ADMIN_PORTAL_ERROR_BN) {
        throw err;
      }
    }
  }, []);

  const cancelPendingGoogleLink = useCallback(() => {
    pendingGoogleCredentialRef.current = null;
    setPendingGoogleLink(null);
  }, []);

  const signInWithGoogle = useCallback(
    async (portal: 'buyer' | 'admin' = 'buyer') => {
      if (isAutoTest) return;
      pendingGoogleCredentialRef.current = null;
      setPendingGoogleLink(null);

      if (portal === 'admin') {
        setStaffBlockedReason(null);
        adminPortalCheckingRef.current = true;
        try {
          const cred = await signInWithPopup(
            adminFirebaseRuntime.auth,
            createGoogleAuthProvider()
          );
          const isNewUser = Boolean(getAdditionalUserInfo(cred)?.isNewUser);
          const authStatus = await verifyAdminPortalAuthorization(cred.user, {
            isNewUser,
            signInMethod: 'google',
          });
          if (authStatus === 'verification_required') {
            adminPortalCheckingRef.current = false;
            await enterSuperAdminVerificationHold(cred.user);
            return;
          }
          writeStoredPortalContext(cred.user.uid, 'admin');
          writePortalLastActiveAt('admin', cred.user.uid, Date.now());
          writeAdminSignInMethod(cred.user.uid, 'google');
          setAdminSignInMethod('google');
          setPortalSessionExpiredNotice('admin', null);
          adminPortalCheckingRef.current = false;
          if (routePortalRef.current === 'admin') {
            setDataLoading(true);
            setPortalContext('admin');
            setFbUser(cred.user);
            setAuthReady(true);
            setAuthRefreshTick((t) => t + 1);
          }
        } catch (err) {
          adminPortalCheckingRef.current = false;
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/account-exists-with-different-credential') {
            const pendingCred = GoogleAuthProvider.credentialFromError(err as never);
            const pendingEmail = normalizeAuthEmail(
              (err as { customData?: { email?: string } })?.customData?.email
            );
            if (pendingCred && pendingEmail) {
              pendingGoogleCredentialRef.current = pendingCred;
              setPendingGoogleLink({ email: pendingEmail, portal: 'admin' });
              return;
            }
          }
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('INTERNAL ASSERTION FAILED') || msg.includes('popup') || msg.includes('cancelled')) {
            throw new Error('ব্রাউজার পপআপ ব্লক করা হয়েছে বা আইফ্রেম পরিবেশে পপআপ সম্ভব নয়। অনুগ্রহ করে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।');
          }
          throw err;
        }
        return;
      }
      buyerPortalCheckingRef.current = true;
      try {
        const cred = await signInWithPopup(
          merchantFirebaseRuntime.auth,
          createGoogleAuthProvider()
        );
        await verifyMerchantPortalAuthorization(cred.user);
        writeStoredPortalContext(cred.user.uid, 'merchant');
        writePortalLastActiveAt('merchant', cred.user.uid, Date.now());
        setPortalSessionExpiredNotice('merchant', null);
        buyerPortalCheckingRef.current = false;
        if (routePortalRef.current === 'merchant') {
          setPortalContext('merchant');
          setFbUser(cred.user);
          setAuthReady(true);
          setAuthRefreshTick((t) => t + 1);
        }
      } catch (err) {
        buyerPortalCheckingRef.current = false;
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/account-exists-with-different-credential') {
          const pendingCred = GoogleAuthProvider.credentialFromError(err as never);
          const pendingEmail = normalizeAuthEmail(
            (err as { customData?: { email?: string } })?.customData?.email
          );
          if (pendingCred && pendingEmail) {
            pendingGoogleCredentialRef.current = pendingCred;
            setPendingGoogleLink({ email: pendingEmail, portal: 'buyer' });
            return;
          }
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('INTERNAL ASSERTION FAILED') || msg.includes('popup') || msg.includes('cancelled')) {
          throw new Error('ব্রাউজার পপআপ ব্লক করা হয়েছে বা আইফ্রেম পরিবেশে পপআপ সম্ভব নয়। অনুগ্রহ করে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।');
        }
        throw err;
      }
    },
    [
      isAutoTest,
      verifyAdminPortalAuthorization,
      verifyMerchantPortalAuthorization,
      setPortalSessionExpiredNotice,
      enterSuperAdminVerificationHold,
    ]
  );

  const completePendingGoogleLink = useCallback(
    async (password: string) => {
      if (isAutoTest) return;
      const challenge = pendingGoogleLink;
      const pendingCred = pendingGoogleCredentialRef.current;
      if (!challenge || !pendingCred) {
        throw new Error('Google লিংকিং সেশন শেষ হয়ে গেছে। আবার Google দিয়ে চেষ্টা করুন।');
      }
      const cleanedPassword = password;
      if (!cleanedPassword) {
        throw new Error('অ্যাকাউন্ট লিংক করতে আপনার বর্তমান পাসওয়ার্ড দিন।');
      }

      const isAdmin = challenge.portal === 'admin';
      const runtime = isAdmin ? adminFirebaseRuntime : merchantFirebaseRuntime;
      if (isAdmin) {
        setStaffBlockedReason(null);
        adminPortalCheckingRef.current = true;
      } else {
        buyerPortalCheckingRef.current = true;
      }

      try {
        const emailCred = await signInWithEmailAndPassword(
          runtime.auth,
          challenge.email,
          cleanedPassword
        );
        try {
          await linkWithCredential(emailCred.user, pendingCred);
        } catch (linkErr) {
          const linkCode =
            linkErr && typeof linkErr === 'object' && 'code' in linkErr
              ? String((linkErr as { code?: unknown }).code || '')
              : '';
          if (linkCode !== 'auth/provider-already-linked') {
            throw linkErr;
          }
        }
        await reload(emailCred.user).catch(() => {});

        if (isAdmin) {
          const authStatus = await verifyAdminPortalAuthorization(emailCred.user, {
            isNewUser: false,
            signInMethod: 'google',
          });
          if (authStatus === 'verification_required') {
            adminPortalCheckingRef.current = false;
            await enterSuperAdminVerificationHold(emailCred.user);
            pendingGoogleCredentialRef.current = null;
            setPendingGoogleLink(null);
            return;
          }
          writeStoredPortalContext(emailCred.user.uid, 'admin');
          writePortalLastActiveAt('admin', emailCred.user.uid, Date.now());
          writeAdminSignInMethod(emailCred.user.uid, 'google');
          setAdminSignInMethod('google');
          setPortalSessionExpiredNotice('admin', null);
          adminPortalCheckingRef.current = false;
          if (routePortalRef.current === 'admin') {
            setDataLoading(true);
            setPortalContext('admin');
            setFbUser(emailCred.user);
            setAuthReady(true);
            setAuthRefreshTick((t) => t + 1);
          }
        } else {
          await verifyMerchantPortalAuthorization(emailCred.user);
          writeStoredPortalContext(emailCred.user.uid, 'merchant');
          writePortalLastActiveAt('merchant', emailCred.user.uid, Date.now());
          setPortalSessionExpiredNotice('merchant', null);
          buyerPortalCheckingRef.current = false;
          if (routePortalRef.current === 'merchant') {
            setPortalContext('merchant');
            setFbUser(emailCred.user);
            setAuthReady(true);
            setAuthRefreshTick((t) => t + 1);
          }
        }

        // Write account_security audit record
        await setDoc(doc(runtime.db, 'payActivity', generateDocId('sec')), {
          actorAccountId: emailCred.user.uid,
          actorEmail: challenge.email,
          actorName: emailCred.user.displayName || challenge.email,
          actorRoleId: null,
          actorRoleName: null,
          accountId: emailCred.user.uid,
          type: 'account_security',
          action: 'google_linked_on_login',
          targetType: 'account',
          targetId: emailCred.user.uid,
          detail: sanitizeActivityText(
            `পাসওয়ার্ড নিশ্চিতকরণের মাধ্যমে Google (${challenge.email}) একই অ্যাকাউন্টে যুক্ত হয়েছে।`
          ),
          note: sanitizeActivityNote('লগইনে Google অ্যাকাউন্ট লিংক সম্পন্ন', {
            action: 'google_linked_on_login',
            targetType: 'account',
          }),
          ip: null,
          deviceInfo: null,
          deviceFingerprint: null,
          createdAt: serverTimestamp(),
        }).catch(() => {});

        pendingGoogleCredentialRef.current = null;
        setPendingGoogleLink(null);
      } catch (err) {
        if (isAdmin) {
          adminPortalCheckingRef.current = false;
        } else {
          buyerPortalCheckingRef.current = false;
        }
        throw new Error(mapFirebaseAuthLinkingErrorBn(err));
      }
    },
    [
      isAutoTest,
      pendingGoogleLink,
      verifyAdminPortalAuthorization,
      verifyMerchantPortalAuthorization,
      setPortalSessionExpiredNotice,
      enterSuperAdminVerificationHold,
    ]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string, portal: 'buyer' | 'admin' = 'buyer') => {
      if (isAutoTest) return;
      const cleanEmail = email.trim().toLowerCase();
      if (portal === 'admin') {
        setStaffBlockedReason(null);
        adminPortalCheckingRef.current = true;
        try {
          const cred = await signInWithEmailAndPassword(
            adminFirebaseRuntime.auth,
            cleanEmail,
            password
          );
          const authStatus = await verifyAdminPortalAuthorization(cred.user, {
            isNewUser: false,
            signInMethod: 'password',
          });
          if (authStatus === 'verification_required') {
            adminPortalCheckingRef.current = false;
            await enterSuperAdminVerificationHold(cred.user);
            return;
          }
          writeStoredPortalContext(cred.user.uid, 'admin');
          writePortalLastActiveAt('admin', cred.user.uid, Date.now());
          writeAdminSignInMethod(cred.user.uid, 'password');
          setAdminSignInMethod('password');
          setPortalSessionExpiredNotice('admin', null);
          adminPortalCheckingRef.current = false;
          if (routePortalRef.current === 'admin') {
            setDataLoading(true);
            setPortalContext('admin');
            setFbUser(cred.user);
            setAuthReady(true);
            setAuthRefreshTick((t) => t + 1);
          }
        } catch (err) {
          adminPortalCheckingRef.current = false;
          throw err;
        }
        return;
      }
      buyerPortalCheckingRef.current = true;
      try {
        const cred = await signInWithEmailAndPassword(
          merchantFirebaseRuntime.auth,
          cleanEmail,
          password
        );
        await verifyMerchantPortalAuthorization(cred.user);
        writeStoredPortalContext(cred.user.uid, 'merchant');
        writePortalLastActiveAt('merchant', cred.user.uid, Date.now());
        setPortalSessionExpiredNotice('merchant', null);
        buyerPortalCheckingRef.current = false;
        if (routePortalRef.current === 'merchant') {
          setPortalContext('merchant');
          setFbUser(cred.user);
          setAuthReady(true);
          setAuthRefreshTick((t) => t + 1);
        }
      } catch (err) {
        buyerPortalCheckingRef.current = false;
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
          try {
            const methods = await fetchSignInMethodsForEmail(
              merchantFirebaseRuntime.auth,
              cleanEmail
            );
            if (methods.includes('google.com') && !methods.includes('password')) {
              throw new Error(
                'এই ইমেইলটি Google দিয়ে যুক্ত আছে এবং এখনো পাসওয়ার্ড সেট করা হয়নি। Google দিয়ে লগইন করে সেটিংস থেকে পাসওয়ার্ড সেট করুন।'
              );
            }
          } catch (lookupErr) {
            if (
              lookupErr instanceof Error &&
              lookupErr.message.includes('Google দিয়ে যুক্ত আছে')
            ) {
              throw lookupErr;
            }
          }
        }
        throw err;
      }
    },
    [
      isAutoTest,
      verifyAdminPortalAuthorization,
      verifyMerchantPortalAuthorization,
      setPortalSessionExpiredNotice,
      enterSuperAdminVerificationHold,
    ]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      if (isAutoTest) return;
      const cred = await createUserWithEmailAndPassword(
        merchantFirebaseRuntime.auth,
        email.trim(),
        password
      );
      const cleanName = displayName.trim().slice(0, 80);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      }
    },
    [isAutoTest]
  );

  /**
   * Step 4 Funnel Account Creation:
   * - Paid path: creates Firebase Auth user on merchant runtime, redeems single-use server-issued claimToken via Worker
   *   (Worker atomically activates paid plan & burns token), then signs out merchant runtime so buyer completes Step 5 (/login).
   * - Trial path: creates Firebase Auth user & trial payAccounts/{uid} on merchant runtime, then signs out merchant runtime.
   */
  const signUpFunnelAccount = useCallback(
    async (input: {
      email: string;
      password: string;
      displayName: string;
      mode: 'paid' | 'trial';
      purchaseId?: string;
      claimToken?: string;
    }): Promise<{ email: string; planName: string }> => {
      const cleanEmail = input.email.trim().toLowerCase();
      const cleanName = (input.displayName || cleanEmail.split('@')[0] || 'মার্চেন্ট')
        .trim()
        .slice(0, 80);

      if (input.mode === 'trial') {
        const trialId = (platformConfig.trialPlanId || '').trim();
        const trialPlan = trialId ? plans.find((p) => p.id === trialId && !p.archived) : null;
        if (!trialPlan) {
          throw new Error('বর্তমানে ফ্রি ট্রায়াল চালু নেই। অনুগ্রহ করে একটি প্যাকেজ বেছে নিন।');
        }
        if (isAutoTest) {
          return { email: cleanEmail, planName: trialPlan.name };
        }

        funnelSignupInProgressRef.current = true;
        try {
          const cred = await createUserWithEmailAndPassword(
            merchantFirebaseRuntime.auth,
            cleanEmail,
            input.password
          );
          try {
            if (cleanName) {
              await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
            }
            const trialEnd = Timestamp.fromMillis(Date.now() + TRIAL_DURATION_MS);
            await setDoc(doc(merchantFirebaseRuntime.db, 'payAccounts', cred.user.uid), {
              email: cleanEmail,
              displayName: cleanName,
              isSuperAdmin: false,
              planStatus: 'trial',
              planTier: 'basic',
              planId: trialPlan.id,
              trialEndsAt: trialEnd,
              paidUntil: null,
              dailySessionCap: trialPlan.dailySessionCap || 200,
              dailySessionCapOverride: null,
              storeLimitOverride: null,
              ownedAddons: [],
              lastChangelogReadAt: null,
              tokensRevokedAt: null,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            const dirHash = await hashEmailForDirectory(cleanEmail);
            await setDoc(doc(merchantFirebaseRuntime.db, 'payDirectory', dirHash), {
              accountId: cred.user.uid,
              displayName: cleanName,
            }).catch(() => {});
          } catch (setupErr) {
            await cred.user.delete().catch(() => {});
            throw setupErr;
          } finally {
            await signOut(merchantFirebaseRuntime.auth).catch(() => {});
          }
          return { email: cleanEmail, planName: trialPlan.name };
        } finally {
          funnelSignupInProgressRef.current = false;
        }
      }

      // Paid path: strictly requires Worker + purchaseId + single-use server-issued claimToken
      const workerBase = normalizeWorkerBaseUrl(platformConfig.workerBaseUrl);
      if (!workerBase) {
        throw new Error('পেমেন্ট সার্ভার (Worker URL) কনফিগার করা হয়নি।');
      }
      if (!input.purchaseId || !input.claimToken) {
        throw new Error('এই লিংকটি আর ব্যবহার করা যাবে না');
      }
      if (isAutoTest) {
        return { email: cleanEmail, planName: 'প্যাকেজ' };
      }

      funnelSignupInProgressRef.current = true;
      try {
        const cred = await createUserWithEmailAndPassword(
          merchantFirebaseRuntime.auth,
          cleanEmail,
          input.password
        );
        try {
          if (cleanName) {
            await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
          }
          const idToken = await cred.user.getIdToken();
          const claimed = await redeemSubscriptionClaimToken(workerBase, idToken, {
            purchaseId: input.purchaseId,
            claimToken: input.claimToken,
            displayName: cleanName,
          });
          const dirHash = await hashEmailForDirectory(cleanEmail);
          await setDoc(doc(merchantFirebaseRuntime.db, 'payDirectory', dirHash), {
            accountId: cred.user.uid,
            displayName: cleanName,
          }).catch(() => {});
          return { email: cleanEmail, planName: claimed.planName };
        } catch (claimErr) {
          // If server-side claim fails (token expired/already used), delete freshly created auth user
          await cred.user.delete().catch(() => {});
          throw claimErr;
        } finally {
          // NEVER auto-login after Step 4; buyer proceeds cleanly to Step 5 (/login)
          await signOut(merchantFirebaseRuntime.auth).catch(() => {});
        }
      } finally {
        funnelSignupInProgressRef.current = false;
      }
    },
    [isAutoTest, platformConfig.trialPlanId, platformConfig.workerBaseUrl, plans]
  );

  const reauthenticateUser = useCallback(
    async (password?: string) => {
      if (isAutoTest) {
        if (!password || password.trim().length < 4) {
          throw new Error('নিরাপত্তার জন্য আপনার পাসওয়ার্ড লিখুন।');
        }
        return;
      }
      if (!fbUser) throw new Error('সাইন ইন করুন।');
      const hasPassword = fbUser.providerData.some((p) => p.providerId === 'password');
      if (hasPassword) {
        if (!password || !password.trim()) {
          throw new Error('পুনরায় নিশ্চিত করতে আপনার পাসওয়ার্ড দিন।');
        }
        if (!fbUser.email) throw new Error('অ্যাকাউন্ট ইমেইল পাওয়া যায়নি।');
        const cred = EmailAuthProvider.credential(fbUser.email, password);
        await reauthenticateWithCredential(fbUser, cred);
      } else {
        await reauthenticateWithPopup(fbUser, createGoogleAuthProvider(fbUser.email));
      }
    },
    [isAutoTest, fbUser]
  );

  const writeAccountSecurityActivity = useCallback(
    async (action: string, detail: string, note: string) => {
      if (isAutoTest || !fbUser) return;
      const targetDb = getDb();
      const emailLower = normalizeAuthEmail(fbUser.email || account?.email);
      await setDoc(doc(targetDb, 'payActivity', generateDocId('sec')), {
        actorAccountId: fbUser.uid,
        actorEmail: emailLower,
        actorName: account?.displayName || fbUser.displayName || emailLower,
        actorRoleId: account?.isSuperAdmin ? 'super_admin' : null,
        actorRoleName: account?.isSuperAdmin ? 'সুপার অ্যাডমিন' : null,
        accountId: fbUser.uid,
        type: 'account_security',
        action,
        targetType: 'account',
        targetId: fbUser.uid,
        detail: sanitizeActivityText(detail),
        note: sanitizeActivityNote(note, { action, targetType: 'account' }),
        ip: null,
        deviceInfo: null,
        deviceFingerprint: null,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    },
    [account, fbUser, getDb, isAutoTest]
  );

  const linkGoogleAccount = useCallback(async (): Promise<{ linkedEmail: string }> => {
    if (isAutoTest) {
      return { linkedEmail: account?.email || 'merchant@example.com' };
    }
    if (!fbUser || !fbUser.email) {
      throw new Error('Google যুক্ত করতে সাইন ইন থাকতে হবে।');
    }
    const currentEmail = normalizeAuthEmail(fbUser.email);
    const currentSummary = resolveAuthProvidersSummary({
      accountEmail: currentEmail,
      providerData: fbUser.providerData,
    });

    // If an old Gmail was still linked after an email transfer, remove stale link first (only if password is set)
    if (
      currentSummary.hasGoogleProvider &&
      !currentSummary.googleEmailMatchesAccount &&
      currentSummary.hasPasswordProvider
    ) {
      await unlink(fbUser, 'google.com');
      await reload(fbUser).catch(() => {});
    }

    try {
      const result = await linkWithPopup(fbUser, createGoogleAuthProvider(currentEmail));
      await reload(result.user).catch(() => {});
      const googleProviderInfo = result.user.providerData.find(
        (p) => p.providerId === 'google.com'
      );
      const linkedEmail = normalizeAuthEmail(googleProviderInfo?.email);
      const check = validateGoogleLinkSameEmail(currentEmail, linkedEmail);
      if (!check.ok) {
        // Strictly reject mismatched Gmail and immediately undo the provider link
        await unlink(result.user, 'google.com').catch(() => {});
        await reload(result.user).catch(() => {});
        setAuthRefreshTick((t) => t + 1);
        throw new Error(check.error || 'ভিন্ন ইমেইল অনুমোদিত নয়।');
      }
      setAuthRefreshTick((t) => t + 1);
      await writeAccountSecurityActivity(
        'google_linked',
        `একই ইমেইলের Google অ্যাকাউন্ট (${linkedEmail}) যুক্ত করা হয়েছে।`,
        'Google অ্যাকাউন্ট যুক্ত হয়েছে'
      );
      return { linkedEmail };
    } catch (err) {
      setAuthRefreshTick((t) => t + 1);
      throw new Error(mapFirebaseAuthLinkingErrorBn(err));
    }
  }, [account?.email, fbUser, isAutoTest, writeAccountSecurityActivity]);

  const unlinkGoogleAccount = useCallback(async (): Promise<void> => {
    if (isAutoTest) return;
    if (!fbUser) {
      throw new Error('অ্যাকাউন্ট সাইন ইন অবস্থায় নেই।');
    }
    const summary = resolveAuthProvidersSummary({
      accountEmail: fbUser.email,
      providerData: fbUser.providerData,
    });
    const guard = validateUnlinkGoogle(summary.hasPasswordProvider);
    if (!guard.ok) {
      throw new Error(guard.error || 'Google বিচ্ছিন্ন করা যাবে না।');
    }
    try {
      await unlink(fbUser, 'google.com');
      await reload(fbUser).catch(() => {});
      setAuthRefreshTick((t) => t + 1);
      await writeAccountSecurityActivity(
        'google_unlinked',
        `Google লগইন (${summary.googleEmail || normalizeAuthEmail(fbUser.email)}) বিচ্ছিন্ন করা হয়েছে।`,
        'Google অ্যাকাউন্ট বিচ্ছিন্ন হয়েছে'
      );
    } catch (err) {
      throw new Error(mapFirebaseAuthLinkingErrorBn(err));
    }
  }, [fbUser, isAutoTest, writeAccountSecurityActivity]);

  const changeOrSetAccountPassword = useCallback(
    async (input: {
      currentPassword?: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<{ mode: 'set' | 'changed' }> => {
      if (isAutoTest) {
        return { mode: authMetadata.hasPasswordProvider ? 'changed' : 'set' };
      }
      if (!fbUser || !fbUser.email) {
        throw new Error('পাসওয়ার্ড আপডেট করতে সাইন ইন থাকতে হবে।');
      }
      const summary = resolveAuthProvidersSummary({
        accountEmail: fbUser.email,
        providerData: fbUser.providerData,
      });
      const validation = validatePasswordUpdateInput({
        hasPasswordProvider: summary.hasPasswordProvider,
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        confirmPassword: input.confirmPassword,
      });
      if (!validation.ok) {
        throw new Error(validation.error || 'পাসওয়ার্ড তথ্য সঠিক নয়।');
      }

      try {
        if (summary.hasPasswordProvider) {
          const cred = EmailAuthProvider.credential(
            fbUser.email,
            String(input.currentPassword || '')
          );
          await reauthenticateWithCredential(fbUser, cred);
          await updatePassword(fbUser, input.newPassword);
          if (currentStaff && !isVerifiedSuperAdmin) {
            await updateDoc(doc(getDb(), 'staff', currentStaff.id), {
              mustChangePassword: false,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          await writeAccountSecurityActivity(
            'password_changed',
            currentStaff && !isVerifiedSuperAdmin
              ? `স্টাফ অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন করা হয়েছে: ${currentStaff.name}`
              : 'মার্চেন্ট অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন করা হয়েছে।',
            'পাসওয়ার্ড পরিবর্তন সম্পন্ন'
          );
          return { mode: 'changed' };
        }

        // Google-only account: re-authenticate via Google, then link Email/Password provider on the SAME UID
        await reauthenticateWithPopup(fbUser, createGoogleAuthProvider(fbUser.email));
        const newPasswordCred = EmailAuthProvider.credential(fbUser.email, input.newPassword);
        await linkWithCredential(fbUser, newPasswordCred);
        await reload(fbUser).catch(() => {});
        if (currentStaff && !isVerifiedSuperAdmin) {
          await updateDoc(doc(getDb(), 'staff', currentStaff.id), {
            mustChangePassword: false,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        setAuthRefreshTick((t) => t + 1);
        await writeAccountSecurityActivity(
          'password_set',
          currentStaff && !isVerifiedSuperAdmin
            ? `স্টাফ Google অ্যাকাউন্টে পাসওয়ার্ড যুক্ত করা হয়েছে: ${currentStaff.name}`
            : 'Google অ্যাকাউন্টে ইমেইল/পাসওয়ার্ড লগইন যুক্ত করা হয়েছে।',
          'নতুন পাসওয়ার্ড সেট সম্পন্ন'
        );
        return { mode: 'set' };
      } catch (err) {
        throw new Error(mapFirebaseAuthLinkingErrorBn(err));
      }
    },
    [
      authMetadata.hasPasswordProvider,
      currentStaff,
      fbUser,
      getDb,
      isAutoTest,
      isVerifiedSuperAdmin,
      writeAccountSecurityActivity,
    ]
  );

  const requestAccountEmailChange = useCallback(
    async (input: {
      newEmail: string;
      currentPassword?: string;
    }): Promise<{ newEmail: string; previousEmail: string; hadGoogleLinked: boolean }> => {
      const normalizedNext = normalizeAuthEmail(input.newEmail);
      const currentEmail = normalizeAuthEmail(fbUser?.email || account?.email);

      if (isAutoTest) {
        return {
          newEmail: normalizedNext,
          previousEmail: currentEmail,
          hadGoogleLinked: false,
        };
      }
      if (!fbUser || !currentEmail) {
        throw new Error('ইমেইল পরিবর্তন করতে সাইন ইন থাকতে হবে।');
      }

      const targetDb = getDb();
      const summary = resolveAuthProvidersSummary({
        accountEmail: currentEmail,
        providerData: fbUser.providerData,
      });

      // Check whether the new email already belongs to another account
      let existingOwnerUid: string | null = null;
      if (normalizedNext && normalizedNext !== currentEmail) {
        try {
          const nextDirHash = await hashEmailForDirectory(normalizedNext);
          const nextDirSnap = await getDoc(doc(targetDb, 'payDirectory', nextDirHash));
          if (nextDirSnap.exists()) {
            const ownerUid = String(nextDirSnap.data().accountId || '').trim();
            if (ownerUid) existingOwnerUid = ownerUid;
          }
        } catch {
          // Continue to query check
        }
        if (!existingOwnerUid) {
          try {
            const existingAccountsSnap = await getDocs(
              query(collection(targetDb, 'payAccounts'), where('email', '==', normalizedNext))
            );
            const otherDoc = existingAccountsSnap.docs.find((d) => d.id !== fbUser.uid);
            if (otherDoc) {
              existingOwnerUid = otherDoc.id;
            }
          } catch {
            // Non-fatal; Firebase Auth will also enforce uniqueness
          }
        }
      }

      const validation = validateEmailChangeInput({
        currentEmail,
        newEmail: normalizedNext,
        hasPasswordProvider: summary.hasPasswordProvider,
        currentPassword: input.currentPassword,
        existingOwnerUid,
        currentUid: fbUser.uid,
      });
      if (!validation.ok) {
        throw new Error(validation.error || 'ইমেইল পরিবর্তনের তথ্য সঠিক নয়।');
      }

      try {
        if (summary.hasPasswordProvider) {
          const cred = EmailAuthProvider.credential(
            currentEmail,
            String(input.currentPassword || '')
          );
          await reauthenticateWithCredential(fbUser, cred);
        } else {
          await reauthenticateWithPopup(fbUser, createGoogleAuthProvider(currentEmail));
        }

        // Sends verification link to NEW email; Firebase only updates fbUser.email after user clicks it
        // and sends a security notification to the old email.
        await verifyBeforeUpdateEmail(fbUser, normalizedNext);

        const nowMs = Date.now();
        await updateDoc(doc(targetDb, 'payAccounts', fbUser.uid), {
          pendingEmailChange: {
            newEmail: normalizedNext,
            previousEmail: currentEmail,
            requestedAtMs: nowMs,
          },
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        await writeAccountSecurityActivity(
          'email_change_requested',
          `নতুন ইমেইল (${normalizedNext})-এ ভেরিফিকেশন লিংক পাঠানো হয়েছে এবং পুরনো ইমেইল (${currentEmail})-এ নিরাপত্তা নোটিশ দেওয়া হয়েছে। যাচাই সম্পন্ন না হওয়া পর্যন্ত পুরনো ইমেইলই সক্রিয় থাকবে।`,
          'ইমেইল পরিবর্তনের ভেরিফিকেশন লিংক পাঠানো হয়েছে'
        );

        return {
          newEmail: normalizedNext,
          previousEmail: currentEmail,
          hadGoogleLinked: summary.hasGoogleProvider,
        };
      } catch (err) {
        throw new Error(mapFirebaseAuthLinkingErrorBn(err));
      }
    },
    [account?.email, fbUser, getDb, isAutoTest, writeAccountSecurityActivity]
  );

  const refreshAuthUserStatus = useCallback(async (): Promise<{
    emailSynced: boolean;
    currentEmail: string;
  }> => {
    if (isAutoTest) {
      return { emailSynced: false, currentEmail: account?.email || '' };
    }
    if (!fbUser) {
      throw new Error('অ্যাকাউন্ট সাইন ইন অবস্থায় নেই।');
    }
    const targetDb = getDb();
    await reload(fbUser);
    await fbUser.getIdToken(true).catch(() => {});

    const verifiedEmail = normalizeAuthEmail(fbUser.email);
    const oldAccountEmail = normalizeAuthEmail(account?.email);
    let emailSynced = false;

    if (
      shouldAutoSyncVerifiedEmail({
        authEmail: fbUser.email,
        authEmailVerified: fbUser.emailVerified,
        accountEmail: oldAccountEmail,
      })
    ) {
      await updateDoc(doc(targetDb, 'payAccounts', fbUser.uid), {
        email: verifiedEmail,
        pendingEmailChange: null,
        updatedAt: serverTimestamp(),
      });
      const newDirHash = await hashEmailForDirectory(verifiedEmail);
      await setDoc(doc(targetDb, 'payDirectory', newDirHash), {
        accountId: fbUser.uid,
        displayName: account?.displayName || fbUser.displayName || verifiedEmail,
      }).catch(() => {});
      if (oldAccountEmail && oldAccountEmail !== verifiedEmail) {
        const oldDirHash = await hashEmailForDirectory(oldAccountEmail);
        await deleteDoc(doc(targetDb, 'payDirectory', oldDirHash)).catch(() => {});
      }

      // Keep Google link aligned with the new email
      const postSummary = resolveAuthProvidersSummary({
        accountEmail: verifiedEmail,
        providerData: fbUser.providerData,
      });
      if (
        postSummary.hasGoogleProvider &&
        !postSummary.googleEmailMatchesAccount &&
        postSummary.hasPasswordProvider
      ) {
        await unlink(fbUser, 'google.com').catch(() => {});
        await reload(fbUser).catch(() => {});
      }

      await writeAccountSecurityActivity(
        'email_changed',
        `ইমেইল পরিবর্তন সম্পন্ন: ${oldAccountEmail} → ${verifiedEmail} (সকল স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ রয়েছে)।`,
        'ভেরিফাইড ইমেইল পরিবর্তন সম্পন্ন'
      );
      emailSynced = true;
    }

    setAuthRefreshTick((t) => t + 1);
    return { emailSynced, currentEmail: verifiedEmail };
  }, [account?.displayName, account?.email, fbUser, getDb, isAutoTest, writeAccountSecurityActivity]);

  const signOutUser = useCallback(async () => {
    const targetPortal = routePortalRef.current;
    const targetDb = getDb();
    const targetAuth = getPortalAuth();
    const uidToClear = targetAuth.currentUser?.uid || account?.id || currentStaff?.id || null;
    const sessionIdToRevoke = currentBrowserSessionId;
    clearStoredPortalContext(targetPortal);
    clearPortalLastActiveAt(targetPortal, uidToClear);
    clearTabBrowserSessionId(targetPortal);
    if (targetPortal === 'admin') {
      clearAdminSignInMethod(uidToClear);
      setAdminSignInMethod('unknown');
      clearSuperAdminVerificationHold(true);
    }
    setPortalSessionExpiredNotice(targetPortal, null);
    setPortalContext(null);
    setCurrentBrowserSessionId(null);
    if (isAutoTest) {
      if (sessionIdToRevoke) {
        const now = Date.now();
        setUserSessions((prev) =>
          prev.map((s) =>
            s.id === sessionIdToRevoke
              ? { ...s, status: 'revoked', revokedAtMs: now, lastActiveAtMs: now }
              : s
          )
        );
      }
      return;
    }
    if (sessionIdToRevoke && targetAuth.currentUser) {
      try {
        await updateDoc(doc(targetDb, 'payUserSessions', sessionIdToRevoke), {
          status: 'revoked',
          revokedAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }
    }
    clearAllStoreSettingsFreshOverlays();
    await signOut(targetAuth);
  }, [
    account?.id,
    currentBrowserSessionId,
    currentStaff?.id,
    getDb,
    getPortalAuth,
    isAutoTest,
    setPortalSessionExpiredNotice,
    clearSuperAdminVerificationHold,
  ]);

  const revokeUserSession = useCallback(
    async (sessionId: string) => {
      const now = Date.now();
      const isSelf = sessionId === currentBrowserSessionId;
      if (isAutoTest) {
        setUserSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, status: 'revoked', revokedAtMs: now, lastActiveAtMs: now }
              : s
          )
        );
        if (isSelf) {
          const targetPortal = routePortalRef.current;
          clearStoredPortalContext(targetPortal);
          clearTabBrowserSessionId(targetPortal);
          setPortalContext(null);
          setCurrentBrowserSessionId(null);
        }
        return;
      }
      const targetDb = getDb();
      try {
        await updateDoc(doc(targetDb, 'payUserSessions', sessionId), {
          status: 'revoked',
          revokedAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        let alreadyRevokedOrMissing = false;
        if (code === 'permission-denied' || code === 'not-found') {
          try {
            const snap = await getDoc(doc(targetDb, 'payUserSessions', sessionId));
            alreadyRevokedOrMissing = !snap.exists() || snap.data()?.status === 'revoked';
          } catch {
            alreadyRevokedOrMissing = code === 'not-found';
          }
        }
        if (!alreadyRevokedOrMissing) {
          reportFirestoreError(err, OperationType.UPDATE, `payUserSessions/${sessionId}`);
        }
      }
      if (isSelf) {
        const targetPortal = routePortalRef.current;
        const targetAuth = getPortalAuth();
        const uidToClear = targetAuth.currentUser?.uid || account?.id || currentStaff?.id || null;
        clearStoredPortalContext(targetPortal);
        clearPortalLastActiveAt(targetPortal, uidToClear);
        clearTabBrowserSessionId(targetPortal);
        setPortalContext(null);
        setCurrentBrowserSessionId(null);
        await signOut(targetAuth).catch(() => {});
      }
    },
    [
      account?.id,
      currentBrowserSessionId,
      currentStaff?.id,
      getDb,
      getPortalAuth,
      isAutoTest,
      reportFirestoreError,
    ]
  );

  const revokeOtherUserSessions = useCallback(async (): Promise<number> => {
    const others = userSessions.filter(
      (s) => s.status === 'active' && s.id !== currentBrowserSessionId
    );
    if (others.length === 0) return 0;
    const now = Date.now();
    if (isAutoTest) {
      const otherIds = new Set(others.map((o) => o.id));
      setUserSessions((prev) =>
        prev.map((s) =>
          otherIds.has(s.id)
            ? { ...s, status: 'revoked', revokedAtMs: now, lastActiveAtMs: now }
            : s
        )
      );
      return others.length;
    }
    const targetDb = getDb();
    const targets = others.slice(0, 100);
    const batch = writeBatch(targetDb);
    for (const target of targets) {
      batch.update(doc(targetDb, 'payUserSessions', target.id), {
        status: 'revoked',
        revokedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      return targets.length;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'permission-denied' || code === 'not-found') {
        let revokedCount = 0;
        for (const target of targets) {
          try {
            await updateDoc(doc(targetDb, 'payUserSessions', target.id), {
              status: 'revoked',
              revokedAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
            revokedCount += 1;
          } catch (singleErr) {
            const singleCode =
              typeof singleErr === 'object' && singleErr !== null && 'code' in singleErr
                ? String((singleErr as { code?: unknown }).code || '')
                : '';
            if (singleCode === 'permission-denied' || singleCode === 'not-found') {
              try {
                const snap = await getDoc(doc(targetDb, 'payUserSessions', target.id));
                if (!snap.exists() || snap.data()?.status === 'revoked') {
                  continue;
                }
              } catch {
                // Fall through to report if genuinely unreadable
              }
            }
            reportFirestoreError(singleErr, OperationType.UPDATE, `payUserSessions/${target.id}`);
          }
        }
        return revokedCount;
      }
      reportFirestoreError(err, OperationType.UPDATE, 'payUserSessions(revoke_others)');
      return 0;
    }
  }, [userSessions, currentBrowserSessionId, getDb, isAutoTest, reportFirestoreError]);

  const signOutAllSessions = useCallback(async () => {
    const targetPortal = routePortalRef.current;
    const targetDb = getDb();
    const targetAuth = getPortalAuth();
    const uid = account?.id || currentStaff?.id || targetAuth.currentUser?.uid || null;
    if (!uid) return { localSignedOut: false, workerRevocationPending: true };
    const now = Date.now();
    if (isAutoTest) {
      clearStoredPortalContext(targetPortal);
      clearTabBrowserSessionId(targetPortal);
      setPortalContext(null);
      setCurrentBrowserSessionId(null);
      setUserSessions((prev) =>
        prev.map((s) =>
          s.status === 'active'
            ? { ...s, status: 'revoked', revokedAtMs: now, lastActiveAtMs: now }
            : s
        )
      );
      setAccount((prev) => (prev ? { ...prev, tokensRevokedAtMs: now } : prev));
      return { localSignedOut: true, workerRevocationPending: false };
    }
    const activeToRevoke = userSessions.filter((s) => s.status === 'active');
    if (activeToRevoke.length > 0) {
      try {
        const batch = writeBatch(targetDb);
        for (const s of activeToRevoke.slice(0, 100)) {
          batch.update(doc(targetDb, 'payUserSessions', s.id), {
            status: 'revoked',
            revokedAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch {
        // Proceed even if partial batch fails
      }
    }
    if (account) {
      try {
        await updateDoc(doc(targetDb, 'payAccounts', account.id), {
          tokensRevokedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Proceed to local signOut even if timestamp write fails
      }
    }
    clearStoredPortalContext(targetPortal);
    clearPortalLastActiveAt(targetPortal, uid);
    clearTabBrowserSessionId(targetPortal);
    setPortalSessionExpiredNotice(targetPortal, null);
    setPortalContext(null);
    setCurrentBrowserSessionId(null);
    await signOut(targetAuth);
    return { localSignedOut: true, workerRevocationPending: false };
  }, [
    account,
    currentStaff?.id,
    getDb,
    getPortalAuth,
    isAutoTest,
    setPortalSessionExpiredNotice,
    userSessions,
  ]);

  const markChangelogRead = useCallback(async () => {
    if (!account) return;
    const now = Date.now();
    if (isAutoTest) {
      setAccount((prev) => (prev ? { ...prev, lastChangelogReadAtMs: now } : prev));
      return;
    }
    try {
      await updateDoc(doc(getDb(), 'payAccounts', account.id), {
        lastChangelogReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal
    }
  }, [account, isAutoTest]);

  // ─── Store Mutations ──────────────────────────────────────────────────
  const logStoreMutationDiagnostic = useCallback(
    (params: {
      stage: string;
      operation: string;
      storeId: string;
      target?: PayStoreDoc | null;
      error?: unknown;
      workerStatus?: number;
      workerCode?: string;
    }) => {
      const currentFbUser = fbUser;
      const authEmailLower = normalizeAuthEmail(currentFbUser?.email || activeUser?.email || '');
      const hasTrustedEmail = Boolean(
        authEmailLower &&
          (currentFbUser?.emailVerified ||
            hasVerifiedGoogleProviderForEmail(authEmailLower, currentFbUser?.providerData))
      );
      const target = params.target ?? null;
      const firestoreCode =
        params.error &&
        typeof params.error === 'object' &&
        'code' in params.error &&
        typeof (params.error as { code?: unknown }).code === 'string'
          ? String((params.error as { code: string }).code)
          : null;
      const firestoreMessage =
        params.error instanceof Error
          ? params.error.message.slice(0, 180)
          : params.error
            ? String(params.error).slice(0, 180)
            : null;
      console.error('[PayVerify store mutation diagnostic]', {
        stage: params.stage,
        operation: params.operation,
        storeId: params.storeId,
        portal: routePortalRef.current,
        authUid: currentFbUser?.uid || activeUser?.uid || null,
        accountId: account?.id || null,
        emailVerified: currentFbUser?.emailVerified ?? null,
        hasTrustedEmail,
        providerIds: (currentFbUser?.providerData || [])
          .map((p) => p?.providerId)
          .filter(Boolean),
        storeOwnerSummary: target
          ? {
              rawAccountId: target.rawAccountId || null,
              accountId: target.accountId || null,
              ownerUid: target.ownerUid || null,
              legacyOwnerId: target.legacyOwnerId || null,
              legacyMerchantId: target.legacyMerchantId || null,
              storeType: target.rawType || target.type || null,
              hasOwnerEmailMatch: Boolean(
                target.ownerEmail &&
                  authEmailLower &&
                  target.ownerEmail.trim().toLowerCase() === authEmailLower
              ),
              isSuspended: Boolean(target.suspended || target.status === 'suspended'),
            }
          : null,
        firestoreCode,
        firestoreMessage,
        workerStatus: params.workerStatus ?? null,
        workerCode: params.workerCode ?? null,
      });
    },
    [fbUser, activeUser?.uid, activeUser?.email, account?.id]
  );

  const attemptStoreOwnerSelfRepair = useCallback(
    async (storeId: string, target?: PayStoreDoc | null): Promise<boolean> => {
      if (!fbUser || !storeId) return false;
      try {
        await fbUser.getIdToken(true);
      } catch {
        // Continue — token refresh may fail offline
      }
      if (
        storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
        target?.type === 'platform' ||
        target?.rawType === 'platform'
      ) {
        return false;
      }
      const uid = fbUser.uid;
      if (target?.memberRoles && target.memberRoles[uid] === 'co-owner') {
        return false;
      }
      const authEmailLower = normalizeAuthEmail(fbUser.email || activeUser?.email || '');
      const hasTrustedEmail = Boolean(
        authEmailLower &&
          (fbUser.emailVerified ||
            hasVerifiedGoogleProviderForEmail(authEmailLower, fbUser.providerData))
      );
      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          accountId: uid,
          ownerUid: uid,
          ...(hasTrustedEmail ? { ownerEmail: authEmailLower } : {}),
          updatedAt: serverTimestamp(),
        });
        const applyRepair = (s: PayStoreDoc): PayStoreDoc =>
          s.id === storeId
            ? {
                ...s,
                accountId: uid,
                rawAccountId: uid,
                ownerUid: uid,
                ...(hasTrustedEmail
                  ? { ownerEmail: authEmailLower, rawOwnerEmail: authEmailLower }
                  : {}),
              }
            : s;
        setOwnedStores((prev) => prev.map(applyRepair));
        setSharedStores((prev) => prev.map(applyRepair));
        setAllStores((prev) => prev.map(applyRepair));
        return true;
      } catch {
        return false;
      }
    },
    [fbUser, activeUser?.email, getDb]
  );

  const createStore = useCallback(
    async (
      input: string | { name: string; logoDataUrl?: string; websiteUrl?: string }
    ): Promise<{ store: PayStoreDoc; rawStoreKey: string }> => {
      if (!activeUser || !account || !effectivePlan) throw new Error('সাইন ইন করুন।');
      const rawName = typeof input === 'string' ? input : input.name;
      const name = rawName.trim().slice(0, 80);
      if (!name) throw new Error('স্টোরের নাম লিখুন।');

      const logoDataUrl = typeof input === 'string' ? '' : (input.logoDataUrl || '').trim();
      if (logoDataUrl && !isValidLogoDataUrl(logoDataUrl)) {
        throw new Error('আপলোড করা লোগো ফাইলটি সঠিক নয় বা আকার অনেক বড়।');
      }
      const websiteCheck = validateStoreWebsiteUrl(
        typeof input === 'string' ? '' : input.websiteUrl
      );
      if (!websiteCheck.valid) {
        throw new Error(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট ঠিকানা লিখুন।');
      }
      const websiteUrl = websiteCheck.normalized;

      const check = canCreateStoreUnderPlan(account, effectivePlan, ownedStores.length, Date.now());
      if (!check.allowed) {
        throw new Error(check.reasonBn || 'নতুন স্টোর তৈরি করা যাবে না।');
      }

      const id = generateDocId('store');
      const { rawKey, keyHash } = await generateStoreKey();
      const storeType: StoreType = 'customer';
      const nowMs = Date.now();

      // Always align accountId / ownerUid / ownerEmail with the authenticated Firebase token UID & email
      // so Firestore create rules (request.auth.uid / request.auth.token.email) match cleanly.
      const canonicalUid = (fbUser?.uid || account.id || activeUser.uid).trim();
      const tokenEmailLower = normalizeAuthEmail(fbUser?.email);
      const ownerEmailLower = tokenEmailLower || normalizeAuthEmail(activeUser.email);
      const emptyAccounts = buildEmptyPaymentAccounts();
      const emptyEnabled = buildEmptyEnabledMap();
      const newStore: PayStoreDoc = {
        id,
        accountId: canonicalUid,
        ownerUid: canonicalUid,
        ownerEmail: ownerEmailLower,
        rawAccountId: canonicalUid,
        rawType: storeType,
        name,
        type: storeType,
        numbers: { bkash: '', nagad: '', rocket: '', upay: '' },
        numberEnabled: emptyEnabled,
        paymentAccounts: emptyAccounts,
        uniquePaisa: false,
        sessionMinutes: 15,
        cancelRedirectDelaySeconds: DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
        successRedirectDelaySeconds: DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
        paymentPageTheme: DEFAULT_PAYMENT_PAGE_THEME,
        storeKeyHash: keyHash,
        storeKeyLegacy: false,
        storeKeyCreatedAtMs: nowMs,
        webhookUrl: '',
        webhookSecretSet: false,
        webhookSecretTail: null,
        webhookSecretCreatedAtMs: null,
        webhookUpdatedAtMs: null,
        lastWebhook: null,
        connectedWebsiteName: '',
        lastWebhookSuccessAtMs: null,
        webhookFailureCount: 0,
        logoUrl: '',
        logoDataUrl,
        websiteUrl,
        accentColor: DEFAULT_STORE_ACCENT,
        memberRoles: {},
        memberEmails: {},
        memberUids: [],
        status: 'active',
        suspended: false,
        createdAtMs: nowMs,
      };

      if (isAutoTest) {
        const nextStores = [...accessibleStoresRef.current, newStore];
        setOwnedStores((prev) => [...prev, newStore]);
        setAllStores((prev) => [newStore, ...prev]);
        setSelectedStoreId(id, { storesOverride: nextStores });
        return { store: newStore, rawStoreKey: rawKey };
      }

      const firestoreCreatePayload = {
        accountId: canonicalUid,
        ownerUid: canonicalUid,
        ownerEmail: tokenEmailLower,
        name,
        type: storeType,
        status: 'active',
        suspended: false,
        numbers: newStore.numbers,
        numberEnabled: newStore.numberEnabled,
        paymentAccounts: emptyAccounts,
        uniquePaisa: false,
        sessionMinutes: 15,
        cancelRedirectDelaySeconds: DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
        successRedirectDelaySeconds: DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
        paymentPageTheme: DEFAULT_PAYMENT_PAGE_THEME,
        storeKeyHash: keyHash,
        storeKeyLegacy: false,
        storeKeyCreatedAt: serverTimestamp(),
        webhookUrl: '',
        webhookSecretSet: false,
        lastWebhook: null,
        connectedWebsiteName: '',
        lastWebhookSuccessAt: null,
        webhookFailureCount: 0,
        logoUrl: '',
        logoDataUrl,
        websiteUrl,
        accentColor: DEFAULT_STORE_ACCENT,
        memberRoles: {},
        memberEmails: {},
        memberUids: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const commitCreatedStoreLocally = () => {
        pendingCreateStoreIdsRef.current.delete(id);
        const nextStores = accessibleStoresRef.current.some((s) => s.id === id)
          ? accessibleStoresRef.current
          : [...accessibleStoresRef.current, newStore];
        setOwnedStores((prev) => (prev.some((s) => s.id === id) ? prev : [...prev, newStore]));
        setSelectedStoreId(id, { storesOverride: nextStores });
      };

      pendingCreateStoreIdsRef.current.add(id);
      try {
        await setDoc(doc(getDb(), 'payStores', id), firestoreCreatePayload);
        commitCreatedStoreLocally();
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'create_store_initial',
          operation: 'create',
          storeId: id,
          target: null,
          error: err,
        });

        let finalErr: unknown = err;
        if ((isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) && fbUser) {
          await fbUser.getIdToken(true).catch(() => null);
          try {
            await setDoc(doc(getDb(), 'payStores', id), firestoreCreatePayload);
            commitCreatedStoreLocally();
            return { store: newStore, rawStoreKey: rawKey };
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'create_store_after_token_refresh',
              operation: 'create',
              storeId: id,
              target: null,
              error: retryErr,
            });
          }

          const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
          if (isFirestorePermissionError(finalErr) && workerBase) {
            const workerRes = await createStoreViaWorker(
              workerBase,
              (force) => fbUser.getIdToken(Boolean(force)),
              {
                id,
                name,
                storeKeyHash: keyHash,
                logoDataUrl,
                websiteUrl,
                accentColor: DEFAULT_STORE_ACCENT,
              }
            );
            if (workerRes.supported && workerRes.ok) {
              commitCreatedStoreLocally();
              return { store: newStore, rawStoreKey: rawKey };
            }
            if (workerRes.supported && !workerRes.ok) {
              logStoreMutationDiagnostic({
                stage: 'worker_fallback',
                operation: 'create',
                storeId: id,
                target: null,
                error: finalErr,
                workerStatus: workerRes.status,
                workerCode: workerRes.code,
              });
              if (workerRes.error && /[\u0980-\u09FF]/.test(workerRes.error)) {
                throw new Error(workerRes.error);
              }
            }
          }
        }
        reportFirestoreError(finalErr, OperationType.CREATE, `payStores/${id}`);
      } finally {
        pendingCreateStoreIdsRef.current.delete(id);
      }

      return { store: newStore, rawStoreKey: rawKey };
    },
    [
      activeUser,
      account,
      fbUser,
      effectivePlan,
      ownedStores.length,
      platformConfig.workerBaseUrl,
      isAutoTest,
      setSelectedStoreId,
      getDb,
      logStoreMutationDiagnostic,
      reportFirestoreError,
    ]
  );

  const saveStorePaymentMethods = useCallback(
    async (
      storeId: string,
      rawPaymentAccounts: PaymentAccountsMap,
      rawNumberEnabled: WalletEnabledMap
    ) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account?.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের পেমেন্ট মাধ্যম পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const cleanedAccounts: NormalizedPaymentAccountsMap = normalizePaymentAccounts(rawPaymentAccounts);
      const nextEnabled = enforceEnabledRequiresSavedNumber(rawNumberEnabled, cleanedAccounts);
      const syncedNumbers = syncLegacyNumbersFromAccounts(cleanedAccounts);

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              paymentAccounts: cleanedAccounts,
              numbers: syncedNumbers,
              numberEnabled: nextEnabled,
            }
          : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      const buildUpdatePatch = () => ({
        paymentAccounts: cleanedAccounts,
        numbers: syncedNumbers,
        numberEnabled: nextEnabled,
        ...(storeId === PLATFORM_SUBSCRIPTION_STORE_ID && isPlatformSubStoreAdmin
          ? {
              uniquePaisa: Boolean(target.uniquePaisa),
              sessionMinutes: Math.min(120, Math.max(5, Math.trunc(Number(target.sessionMinutes) || 15))),
              webhookUrl: target.webhookUrl || '',
              webhookSecretSet: Boolean(target.webhookSecretSet),
            }
          : {}),
        updatedAt: serverTimestamp(),
      });

      try {
        // Strictly owner-editable payment method fields only — never mix admin-only fields (accountId/type/status/suspended)
        await updateDoc(doc(getDb(), 'payStores', storeId), buildUpdatePatch());
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'payment-methods',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), buildUpdatePatch());
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'payment-methods',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'payment-methods',
            (force) => fbUser.getIdToken(Boolean(force)),
            {
              paymentAccounts: cleanedAccounts,
              numberEnabled: nextEnabled,
            }
          );
          if (workerRes.supported && workerRes.ok) {
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'payment-methods',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            throw new Error(workerRes.error || 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।');
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  const saveStorePaymentCategories = useCallback(
    async (
      storeId: string,
      input: {
        paymentCategories?: Partial<StorePaymentCategories>;
        bankDetails?: Partial<StoreBankDetails>;
        banglaQr?: Partial<StoreBanglaQrConfig>;
      }
    ) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account?.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের পেমেন্ট সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const patch: Record<string, unknown> = {};
      let nextCategories = normalizeStorePaymentCategories(target.paymentCategories);
      let nextBankDetails = normalizeStoreBankDetails(target.bankDetails);
      let nextBanglaQr = normalizeStoreBanglaQr(target.banglaQr);

      if (input.paymentCategories !== undefined) {
        nextCategories = normalizeStorePaymentCategories({
          ...nextCategories,
          ...input.paymentCategories,
        });
        patch.paymentCategories = nextCategories;
      }

      if (input.bankDetails !== undefined) {
        const bankCheck = validateStoreBankDetails(input.bankDetails);
        if (!bankCheck.valid) {
          throw new Error(bankCheck.errorBn || 'ব্যাংকের তথ্য সঠিকভাবে লিখুন।');
        }
        nextBankDetails = bankCheck.normalized;
        patch.bankDetails = nextBankDetails;
      }

      if (input.banglaQr !== undefined) {
        const qrCheck = validateStoreBanglaQr(input.banglaQr);
        if (!qrCheck.valid) {
          throw new Error(qrCheck.errorBn || 'বাংলা QR তথ্য সঠিক নয়।');
        }
        nextBanglaQr = qrCheck.normalized;
        patch.banglaQr = nextBanglaQr;
      }

      if (Object.keys(patch).length === 0) return;

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              paymentCategories: nextCategories,
              bankDetails: nextBankDetails,
              banglaQr: nextBanglaQr,
            }
          : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'payment-categories',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              ...patch,
              updatedAt: serverTimestamp(),
            });
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'payment-categories',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'settings',
            (force) => fbUser.getIdToken(Boolean(force)),
            {
              ...(input.paymentCategories !== undefined
                ? { paymentCategories: nextCategories }
                : {}),
              ...(input.bankDetails !== undefined ? { bankDetails: nextBankDetails } : {}),
              ...(input.banglaQr !== undefined ? { banglaQr: nextBanglaQr } : {}),
            }
          );
          if (workerRes.supported && workerRes.ok) {
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'payment-categories',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            if (workerRes.error && /[\u0980-\u09FF]/.test(workerRes.error)) {
              throw new Error(workerRes.error);
            }
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  const syncPublicStoreThemeMirror = useCallback(
    async (
      storeId: string,
      theme: PaymentPageTheme,
      nextName: string,
      nextNameEn: string,
      prevName: string,
      prevNameEn: string
    ) => {
      try {
        const activeDb = getDb();
        const writes = new Set<string>([storeId]);
        const nName = normalizeStoreThemeLookupName(nextName);
        const nNameEn = normalizeStoreThemeLookupName(nextNameEn);
        if (nName) writes.add(`n_${await sha256Hex(nName)}`);
        if (nNameEn) writes.add(`n_${await sha256Hex(nNameEn)}`);

        const oldKeys = new Set<string>();
        const oName = normalizeStoreThemeLookupName(prevName);
        const oNameEn = normalizeStoreThemeLookupName(prevNameEn);
        if (oName) oldKeys.add(`n_${await sha256Hex(oName)}`);
        if (oNameEn) oldKeys.add(`n_${await sha256Hex(oNameEn)}`);

        const mirrorBatch = writeBatch(activeDb);
        for (const key of writes) {
          mirrorBatch.set(doc(activeDb, 'payStoreThemes', key), {
            storeId,
            theme,
            updatedAt: serverTimestamp(),
          });
        }
        for (const oldKey of oldKeys) {
          if (!writes.has(oldKey)) {
            mirrorBatch.delete(doc(activeDb, 'payStoreThemes', oldKey));
          }
        }
        await mirrorBatch.commit();
      } catch {
        // Best-effort public lookup mirror; canonical payStores save already succeeded.
      }
    },
    [getDb]
  );

  const saveStoreSettings = useCallback(
    async (
      storeId: string,
      input: {
        name: string;
        nameEn?: string;
        numbers?: WalletNumbersMap;
        numberEnabled?: WalletEnabledMap;
        uniquePaisa: boolean;
        sessionMinutes: number;
        cancelRedirectDelaySeconds?: number;
        successRedirectDelaySeconds?: number;
        paymentPageTheme?: PaymentPageTheme;
        logoUrl: string;
        logoDataUrl?: string;
        websiteUrl?: string;
        socialLinks?: StoreSocialLinks;
        accentColor: string;
        webhookUrl?: string;
        webhookSecret?: string;
      }
    ) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account?.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      if (!isPrivilegedAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে — পরিবর্তন করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const name = input.name.trim().slice(0, 80);
      if (!name) throw new Error('স্টোরের নাম লিখুন।');
      const nameEn =
        input.nameEn !== undefined ? input.nameEn.trim().slice(0, 80) : target.nameEn || '';

      // Single source of truth: keep canonical paymentAccounts untouched unless updating store general/branding/webhook
      const canonicalAccounts = normalizePaymentAccounts(target.paymentAccounts, target.numbers);
      const syncedNumbers = syncLegacyNumbersFromAccounts(canonicalAccounts);
      const syncedEnabled = enforceEnabledRequiresSavedNumber(
        input.numberEnabled ?? target.numberEnabled,
        canonicalAccounts
      );

      const sessionMinutes = Math.min(120, Math.max(5, Math.trunc(Number(input.sessionMinutes) || 15)));
      let cancelRedirectDelaySeconds = normalizeRedirectDelaySeconds(
        target.cancelRedirectDelaySeconds,
        DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
      );
      if (input.cancelRedirectDelaySeconds !== undefined) {
        const cancelCheck = validateRedirectDelaySecondsInput(
          input.cancelRedirectDelaySeconds,
          DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
        );
        if (!cancelCheck.valid) {
          throw new Error(cancelCheck.errorBn || '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।');
        }
        cancelRedirectDelaySeconds = cancelCheck.value;
      }
      let successRedirectDelaySeconds = normalizeRedirectDelaySeconds(
        target.successRedirectDelaySeconds,
        DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
      );
      if (input.successRedirectDelaySeconds !== undefined) {
        const successCheck = validateRedirectDelaySecondsInput(
          input.successRedirectDelaySeconds,
          DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
        );
        if (!successCheck.valid) {
          throw new Error(successCheck.errorBn || '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।');
        }
        successRedirectDelaySeconds = successCheck.value;
      }
      const paymentPageTheme: PaymentPageTheme =
        input.paymentPageTheme !== undefined
          ? normalizePaymentPageTheme(input.paymentPageTheme)
          : normalizePaymentPageTheme(target.paymentPageTheme);
      const logoCheck = validateStoreLogoUrl(input.logoUrl);
      if (!logoCheck.valid) {
        throw new Error(logoCheck.errorBn || 'লোগো URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
      }
      const logoUrl = logoCheck.normalized;
      const logoDataUrl =
        input.logoDataUrl !== undefined ? input.logoDataUrl.trim() : target.logoDataUrl || '';
      if (logoDataUrl && !isValidLogoDataUrl(logoDataUrl)) {
        throw new Error('আপলোড করা লোগো ফাইলটি সঠিক নয় বা আকার অনেক বড়।');
      }
      let websiteUrl = target.websiteUrl || '';
      if (input.websiteUrl !== undefined) {
        const websiteCheck = validateStoreWebsiteUrl(input.websiteUrl);
        if (!websiteCheck.valid) {
          throw new Error(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট ঠিকানা লিখুন।');
        }
        websiteUrl = websiteCheck.normalized;
      }
      let socialLinks = normalizeStoreSocialLinks(target.socialLinks);
      if (input.socialLinks !== undefined) {
        const socialCheck = validateStoreSocialLinks(input.socialLinks);
        if (!socialCheck.valid) {
          throw new Error(socialCheck.errorBn || 'সঠিক সোশ্যাল লিংক লিখুন।');
        }
        socialLinks = socialCheck.normalized;
      }
      const accentColor = isValidHexColor(input.accentColor)
        ? input.accentColor.trim()
        : DEFAULT_STORE_ACCENT;
      const webhookUrl =
        input.webhookUrl !== undefined
          ? input.webhookUrl.trim().slice(0, 512)
          : target.webhookUrl;
      if (webhookUrl && !isSafeHttpUrl(webhookUrl)) {
        throw new Error('Webhook URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
      }

      const newSecretTrimmed = (input.webhookSecret || '').trim();
      const nowMs = Date.now();
      const patch: Record<string, unknown> = {
        name,
        nameEn,
        paymentAccounts: canonicalAccounts,
        numbers: syncedNumbers,
        numberEnabled: syncedEnabled,
        uniquePaisa: Boolean(input.uniquePaisa),
        sessionMinutes,
        cancelRedirectDelaySeconds,
        successRedirectDelaySeconds,
        paymentPageTheme,
        logoUrl,
        logoDataUrl,
        websiteUrl,
        socialLinks,
        accentColor,
        webhookUrl,
      };
      if (input.webhookUrl !== undefined && webhookUrl !== target.webhookUrl) {
        patch.webhookUpdatedAt = serverTimestamp();
      }
      if (newSecretTrimmed) {
        patch.webhookSecretHash = await sha256Hex(newSecretTrimmed);
        patch.webhookSecretSet = true;
        patch.webhookSecretTail = newSecretTrimmed.slice(-4);
        patch.webhookSecretCreatedAt = serverTimestamp();
        patch.webhookUpdatedAt = serverTimestamp();
      }

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              name,
              nameEn,
              paymentAccounts: canonicalAccounts,
              numbers: syncedNumbers,
              numberEnabled: syncedEnabled,
              uniquePaisa: Boolean(input.uniquePaisa),
              sessionMinutes,
              cancelRedirectDelaySeconds,
              successRedirectDelaySeconds,
              paymentPageTheme,
              logoUrl,
              logoDataUrl,
              websiteUrl,
              socialLinks,
              accentColor,
              webhookUrl,
              webhookSecretSet: newSecretTrimmed ? true : s.webhookSecretSet,
              webhookSecretTail: newSecretTrimmed
                ? newSecretTrimmed.slice(-4)
                : s.webhookSecretTail ?? null,
              webhookSecretCreatedAtMs: newSecretTrimmed
                ? nowMs
                : s.webhookSecretCreatedAtMs ?? null,
              webhookUpdatedAtMs:
                newSecretTrimmed ||
                (input.webhookUrl !== undefined && webhookUrl !== s.webhookUrl)
                  ? nowMs
                  : s.webhookUpdatedAtMs ?? null,
            }
          : s;

      const commitFreshLocal = () => {
        const entry = recordStoreSettingsFreshOverlay(
          storeId,
          {
            paymentPageTheme,
            cancelRedirectDelaySeconds,
            successRedirectDelaySeconds,
            sessionMinutes,
            uniquePaisa: Boolean(input.uniquePaisa),
          },
          {
            baselineUpdatedAtMs: target.updatedAtMs ?? null,
            ownerScope: activeUser.uid,
          }
        );
        const applyFresh = (s: PayStoreDoc): PayStoreDoc =>
          s.id === storeId ? { ...applyLocal(s), updatedAtMs: entry.savedAtMs } : s;
        setOwnedStores((prev) => prev.map(applyFresh));
        setSharedStores((prev) => prev.map(applyFresh));
        setAllStores((prev) => prev.map(applyFresh));
      };

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      const secretWorkerFields = buildWorkerWebhookSecretFields({
        webhookSecret: newSecretTrimmed,
        webhookSecretHash: patch.webhookSecretHash,
        webhookSecretTail: patch.webhookSecretTail,
      });
      const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
      const workerPayload: Record<string, unknown> = {
        name,
        nameEn,
        paymentAccounts: canonicalAccounts,
        numberEnabled: syncedEnabled,
        uniquePaisa: Boolean(input.uniquePaisa),
        sessionMinutes,
        cancelRedirectDelaySeconds,
        successRedirectDelaySeconds,
        paymentPageTheme,
        logoUrl,
        logoDataUrl,
        websiteUrl,
        socialLinks,
        accentColor,
        webhookUrl,
        ...secretWorkerFields,
      };

      // When saving a new Webhook Secret, send plain webhookSecret + hash + tail directly to the Worker
      // over the authenticated Worker endpoint; never write plain webhookSecret from the browser to Firestore.
      if (newSecretTrimmed) {
        if (!workerBase || !fbUser) {
          throw new Error('Webhook Secret সংরক্ষণ করতে অনুগ্রহ করে পুনরায় সাইন ইন করুন।');
        }
        const workerRes = await saveStoreViaWorker(
          workerBase,
          storeId,
          'settings',
          (force) => fbUser.getIdToken(Boolean(force)),
          workerPayload
        );
        if (workerRes.supported && workerRes.ok) {
          void syncPublicStoreThemeMirror(
            storeId,
            paymentPageTheme,
            name,
            nameEn,
            target.name,
            target.nameEn || ''
          );
          commitFreshLocal();
          return;
        }
        throw new Error(
          workerRes.supported && !workerRes.ok && workerRes.error
            ? workerRes.error
            : 'Webhook Secret সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'
        );
      }

      try {
        // Strictly owner-editable settings fields only — never mix admin-only fields
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        void syncPublicStoreThemeMirror(
          storeId,
          paymentPageTheme,
          name,
          nameEn,
          target.name,
          target.nameEn || ''
        );
        commitFreshLocal();
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'settings',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              ...patch,
              updatedAt: serverTimestamp(),
            });
            void syncPublicStoreThemeMirror(
              storeId,
              paymentPageTheme,
              name,
              nameEn,
              target.name,
              target.nameEn || ''
            );
            commitFreshLocal();
            return;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'settings',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'settings',
            (force) => fbUser.getIdToken(Boolean(force)),
            workerPayload
          );
          if (workerRes.supported && workerRes.ok) {
            void syncPublicStoreThemeMirror(
              storeId,
              paymentPageTheme,
              name,
              nameEn,
              target.name,
              target.nameEn || ''
            );
            commitFreshLocal();
            return;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'settings',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            throw new Error(workerRes.error || 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।');
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      syncPublicStoreThemeMirror,
      reportFirestoreError,
    ]
  );

  const savePaymentPageSettings = useCallback(
    async (
      storeId: string,
      input: {
        name: string;
        nameEn: string;
        logoUrl: string;
        logoDataUrl: string;
        numberEnabled?: WalletEnabledMap;
        paymentAccounts?: PaymentAccountsMap;
      }
    ) => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      if (!isPrivilegedAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে — পরিবর্তন করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = getStorePermissions(target || null, account);
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের পেমেন্ট পেজ সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const name = input.name.trim().slice(0, 80);
      if (!name) throw new Error('স্টোরের বাংলা নাম লিখুন।');
      const nameEn = input.nameEn.trim().slice(0, 80);

      const logoUrl = input.logoUrl.trim().slice(0, 512);
      if (logoUrl && !isSafeHttpUrl(logoUrl)) {
        throw new Error('লোগো URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
      }
      const logoDataUrl = input.logoDataUrl.trim();
      if (logoDataUrl && !isValidLogoDataUrl(logoDataUrl)) {
        throw new Error('আপলোড করা লোগো ফাইলটি সঠিক নয় বা আকার অনেক বড়।');
      }

      const cleanedAccounts = buildEmptyPaymentAccounts();
      if (input.paymentAccounts) {
        for (const method of CHECKOUT_METHODS) {
          const rawList = Array.isArray(input.paymentAccounts[method])
            ? input.paymentAccounts[method]!
            : [];
          const seen = new Set<string>();
          for (const item of rawList) {
            const trimmed = (item.number || '').trim();
            if (!trimmed) continue;
            const norm = normalizeBdPhone(trimmed);
            if (!norm) {
              throw new Error(
                `${method.toUpperCase()} নম্বর "${trimmed}" সঠিক ১১ ডিজিটের বাংলাদেশি নম্বর হতে হবে (01XXXXXXXXX)।`
              );
            }
            if (seen.has(norm)) continue;
            seen.add(norm);
            const entryType = item.type === 'agent' ? 'agent' : 'personal';
            const actionType = normalizePaymentActionType(item.actionType, entryType);
            const customInstruction = sanitizeCustomInstruction(item.customInstruction);
            cleanedAccounts[method].push({
              number: norm,
              type: entryType,
              actionType,
              ...(customInstruction ? { customInstruction } : {}),
              active: Boolean(item.active),
            });
            if (cleanedAccounts[method].length >= 10) break;
          }
        }
      } else {
        const existingNorm = normalizePaymentAccounts(target.paymentAccounts, target.numbers);
        for (const method of CHECKOUT_METHODS) {
          cleanedAccounts[method] = existingNorm[method];
        }
      }

      const nextEnabled = enforceEnabledRequiresSavedNumber(
        input.numberEnabled ?? target.numberEnabled,
        cleanedAccounts
      );
      const syncedNumbers = syncLegacyNumbersFromAccounts(cleanedAccounts);

      const enabledNames = CHECKOUT_METHODS.filter(
        (m) => nextEnabled[m] && cleanedAccounts[m].some((e) => e.active)
      );
      const summaryDetail = `নাম: ${name}${nameEn ? ` (${nameEn})` : ''}; সক্রিয় মাধ্যম: ${
        enabledNames.length > 0 ? enabledNames.join(', ') : 'কোনোটিই নয়'
      }`.slice(0, 400);

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              name,
              nameEn,
              logoUrl,
              logoDataUrl,
              numberEnabled: nextEnabled,
              numbers: syncedNumbers,
              paymentAccounts: cleanedAccounts,
            }
          : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        setActivityLog((prev) => [
          {
            id: `act_brand_${Date.now()}`,
            actorAccountId: activeUser.uid,
            actorEmail: activeUser.email,
            accountId: activeUser.uid,
            type: 'branding_change',
            action: 'update_payment_page_branding',
            targetType: 'store',
            targetId: storeId,
            detail: summaryDetail,
            note: 'পেমেন্ট পেজ সেটিংস আপডেট করা হয়েছে',
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      const updateFields = {
        name,
        nameEn,
        logoUrl,
        logoDataUrl,
        numberEnabled: nextEnabled,
        numbers: syncedNumbers,
        paymentAccounts: cleanedAccounts,
      };

      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          ...updateFields,
          updatedAt: serverTimestamp(),
        });
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'payment-page',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        let savedOnRetry = false;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              ...updateFields,
              updatedAt: serverTimestamp(),
            });
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            savedOnRetry = true;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'payment-page',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        if (!savedOnRetry) {
          const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
          if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
            const workerRes = await saveStoreViaWorker(
              workerBase,
              storeId,
              'settings',
              (force) => fbUser.getIdToken(Boolean(force)),
              {
                name,
                nameEn,
                logoUrl,
                logoDataUrl,
                numberEnabled: nextEnabled,
                paymentAccounts: cleanedAccounts,
              }
            );
            if (workerRes.supported && workerRes.ok) {
              setOwnedStores((prev) => prev.map(applyLocal));
              setSharedStores((prev) => prev.map(applyLocal));
              setAllStores((prev) => prev.map(applyLocal));
            } else if (workerRes.supported && !workerRes.ok) {
              logStoreMutationDiagnostic({
                stage: 'worker_fallback',
                operation: 'payment-page',
                storeId,
                target,
                error: finalErr,
                workerStatus: workerRes.status,
                workerCode: workerRes.code,
              });
              throw new Error(workerRes.error || 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।');
            } else {
              reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
            }
          } else {
            reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
          }
        }
      }

      // Log owner-side branding change in payActivity (non-blocking if rules reject)
      try {
        const entryId = `brand_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        await setDoc(doc(getDb(), 'payActivity', entryId), {
          actorAccountId: activeUser.uid,
          actorEmail: activeUser.email,
          accountId: activeUser.uid,
          type: 'branding_change',
          action: 'update_payment_page_branding',
          targetType: 'store',
          targetId: storeId,
          detail: summaryDetail,
          note: 'পেমেন্ট পেজ সেটিংস আপডেট করা হয়েছে',
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit write
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  const saveStoreWebhook = useCallback(
    async (
      storeId: string,
      input: {
        webhookUrl?: string;
        webhookSecret?: string;
        connectedWebsiteName?: string;
        websiteUrl?: string;
        clearWebhookUrl?: boolean;
        clearWebsiteUrl?: boolean;
        clearConnectedWebsiteName?: boolean;
      }
    ) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account?.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      if (!isPrivilegedAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে — পরিবর্তন করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের Webhook পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      // Safeguard: empty submit keeps existing saved webhookUrl unless explicitly cleared
      const nextUrl = resolveWebhookUrlPreservingSaved(
        input.webhookUrl,
        target.webhookUrl,
        Boolean(input.clearWebhookUrl)
      );
      if (nextUrl && !isSafeHttpUrl(nextUrl)) {
        throw new Error('Webhook URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
      }

      const newSecretTrimmed = (input.webhookSecret || '').trim();

      const hasWebsiteNameUpdate = Boolean(
        input.clearConnectedWebsiteName ||
          (typeof input.connectedWebsiteName === 'string' &&
            input.connectedWebsiteName.trim().length > 0)
      );
      const nextConnectedWebsiteName = input.clearConnectedWebsiteName
        ? ''
        : typeof input.connectedWebsiteName === 'string' &&
            input.connectedWebsiteName.trim().length > 0
          ? input.connectedWebsiteName.trim().slice(0, 80)
          : target.connectedWebsiteName || '';

      let hasWebsiteUrlUpdate = false;
      let nextWebsiteUrl = target.websiteUrl || '';
      if (input.clearWebsiteUrl) {
        hasWebsiteUrlUpdate = true;
        nextWebsiteUrl = '';
      } else if (typeof input.websiteUrl === 'string' && input.websiteUrl.trim().length > 0) {
        const websiteCheck = validateStoreWebsiteUrl(input.websiteUrl);
        if (!websiteCheck.valid) {
          throw new Error(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট URL লিখুন (https:// দিয়ে শুরু হতে হবে)।');
        }
        hasWebsiteUrlUpdate = true;
        nextWebsiteUrl = websiteCheck.normalized;
      }

      const webhookUrlUpdated = Boolean(
        input.clearWebhookUrl ||
          (typeof input.webhookUrl === 'string' && input.webhookUrl.trim().length > 0)
      );

      if (
        !webhookUrlUpdated &&
        !newSecretTrimmed &&
        !hasWebsiteNameUpdate &&
        !hasWebsiteUrlUpdate
      ) {
        throw new Error('সংরক্ষণ করতে অন্তত একটি তথ্য দিন।');
      }

      const nowMs = Date.now();
      const patch: Record<string, unknown> = {
        webhookUrl: nextUrl,
        webhookUpdatedAt: serverTimestamp(),
      };
      if (hasWebsiteNameUpdate) {
        patch.connectedWebsiteName = nextConnectedWebsiteName;
      }
      if (hasWebsiteUrlUpdate) {
        patch.websiteUrl = nextWebsiteUrl;
      }
      if (newSecretTrimmed) {
        patch.webhookSecretHash = await sha256Hex(newSecretTrimmed);
        patch.webhookSecretSet = true;
        patch.webhookSecretTail = newSecretTrimmed.slice(-4);
        patch.webhookSecretCreatedAt = serverTimestamp();
      }

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              webhookUrl: nextUrl,
              ...(hasWebsiteNameUpdate ? { connectedWebsiteName: nextConnectedWebsiteName } : {}),
              ...(hasWebsiteUrlUpdate ? { websiteUrl: nextWebsiteUrl } : {}),
              webhookSecretSet: newSecretTrimmed ? true : s.webhookSecretSet,
              webhookSecretTail: newSecretTrimmed
                ? newSecretTrimmed.slice(-4)
                : s.webhookSecretTail ?? null,
              webhookSecretCreatedAtMs: newSecretTrimmed
                ? nowMs
                : s.webhookSecretCreatedAtMs ?? null,
              webhookUpdatedAtMs: nowMs,
            }
          : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      const secretWorkerFields = buildWorkerWebhookSecretFields({
        webhookSecret: newSecretTrimmed,
        webhookSecretHash: patch.webhookSecretHash,
        webhookSecretTail: patch.webhookSecretTail,
      });
      const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
      const workerPayload: Record<string, unknown> = {
        webhookUrl: nextUrl,
        ...(hasWebsiteNameUpdate ? { connectedWebsiteName: nextConnectedWebsiteName } : {}),
        ...(hasWebsiteUrlUpdate ? { websiteUrl: nextWebsiteUrl } : {}),
        ...secretWorkerFields,
      };

      // When saving a new Webhook Secret, send plain webhookSecret + hash + tail directly to the Worker
      // over the authenticated Worker endpoint so the signer receives the active secret; never write plain
      // webhookSecret from the browser to Firestore.
      if (newSecretTrimmed) {
        if (!workerBase || !fbUser) {
          throw new Error('Webhook Secret সংরক্ষণ করতে অনুগ্রহ করে পুনরায় সাইন ইন করুন।');
        }
        const workerRes = await saveStoreViaWorker(
          workerBase,
          storeId,
          'webhook',
          (force) => fbUser.getIdToken(Boolean(force)),
          workerPayload
        );
        if (workerRes.supported && workerRes.ok) {
          setOwnedStores((prev) => prev.map(applyLocal));
          setSharedStores((prev) => prev.map(applyLocal));
          setAllStores((prev) => prev.map(applyLocal));
          return;
        }
        throw new Error(
          workerRes.supported && !workerRes.ok && workerRes.error
            ? workerRes.error
            : 'Webhook Secret সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'
        );
      }

      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'webhook',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              ...patch,
              updatedAt: serverTimestamp(),
            });
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'webhook',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'webhook',
            (force) => fbUser.getIdToken(Boolean(force)),
            workerPayload
          );
          if (workerRes.supported && workerRes.ok) {
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'webhook',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            throw new Error(workerRes.error || 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।');
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  const testStoreWebhookConnection = useCallback(
    async (
      storeId: string
    ): Promise<{ ok: boolean; status?: number | string; error?: string | null; atMs: number }> => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isPlatformSubStoreAdmin = Boolean(
        (account?.isSuperAdmin || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      if (!isPlatformSubStoreAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে — পরীক্ষা করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPlatformSubStoreAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPlatformSubStoreAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের Webhook সংযোগ পরীক্ষা করার অনুমতি আপনার নেই।');
      }
      if (!isPlatformSubStoreAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const targetUrl = (target.webhookUrl || '').trim();
      if (!targetUrl || !isSafeHttpUrl(targetUrl)) {
        throw new Error('প্রথমে একটি সঠিক Webhook URL সংরক্ষণ করুন।');
      }

      let ok = false;
      let status: number | string = 'ERR';
      let errorMsg: string | null = null;
      let atMs = Date.now();
      let handledByWorker = false;

      const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
      if (!isAutoTest && workerBase && fbUser) {
        const workerRes = await testStoreWebhookViaWorker(
          workerBase,
          storeId,
          (force) => fbUser.getIdToken(Boolean(force)),
          { webhookUrl: targetUrl, storeName: target.name }
        );
        if (workerRes.supported) {
          handledByWorker = true;
          ok = workerRes.ok;
          status = workerRes.status ?? (ok ? 200 : 'ERR');
          errorMsg = workerRes.error ?? null;
          atMs = workerRes.atMs;
        }
      }

      if (!handledByWorker) {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 8000);
          const res = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/plain, */*',
              'X-PayVerify-Event': 'payverify.webhook_test',
            },
            body: JSON.stringify({
              event: 'payverify.webhook_test',
              test: true,
              storeId: target.id,
              storeName: target.name,
              orderId: 'TEST_PING',
              status: 'paid',
              timestamp: new Date(atMs).toISOString(),
            }),
            signal: controller.signal,
          });
          window.clearTimeout(timer);
          ok = res.ok;
          status = res.status;
          errorMsg = res.ok ? null : `HTTP ${res.status}`;
        } catch (err) {
          ok = false;
          status = 'ERR';
          const rawMsg = err instanceof Error && err.message ? err.message : '';
          errorMsg =
            workerBase
              ? 'Worker সার্ভার টেস্ট পিং সাপোর্ট করছে না অথবা CORS/নেটওয়ার্কে সংযোগ ব্যর্থ হয়েছে।'
              : rawMsg || 'Webhook সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।';
        }
      }

      const cleanUrl = (formatWebhookDestinationHostPath(targetUrl) || '').slice(0, 256);
      const safeStatus = typeof status === 'string' ? status.slice(0, 24) : status;
      const safeError =
        typeof errorMsg === 'string' && errorMsg.trim()
          ? errorMsg.trim().slice(0, 280)
          : `HTTP ${String(safeStatus)}`;
      const nextLastWebhook: LastWebhookInfo = {
        ok,
        status: safeStatus,
        orderId: 'TEST_PING',
        at: atMs,
        isTestPing: true,
        ...(cleanUrl ? { url: cleanUrl } : {}),
        ...(ok
          ? { error: null, lastSuccessAt: atMs }
          : { error: safeError }),
      };

      const nextFailureCount = ok
        ? 0
        : Math.max(0, Math.trunc(Number(target.webhookFailureCount ?? 0))) + 1;

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              lastWebhook: nextLastWebhook,
              webhookFailureCount: nextFailureCount,
              lastWebhookSuccessAtMs: ok ? atMs : s.lastWebhookSuccessAtMs ?? null,
            }
          : s;

      if (isAutoTest || handledByWorker) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return { ok, status, error: errorMsg, atMs };
      }

      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          lastWebhook: nextLastWebhook,
          webhookFailureCount: nextFailureCount,
          ...(ok ? { lastWebhookSuccessAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        });
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }

      return { ok, status, error: errorMsg, atMs };
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
    ]
  );

  const rotateStoreKey = useCallback(
    async (storeId: string): Promise<string> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      if (!isPrivilegedAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('পজ করা স্টোরের কী পরিবর্তন করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = getStorePermissions(target || null, account);
      if (!target || (!isPrivilegedAdmin && !perms.canRotateStoreKey)) {
        throw new Error('শুধুমাত্র স্টোরের মূল মালিক স্টোর কী পরিবর্তন (রোটেট) করতে পারেন।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const { rawKey, keyHash } = await generateStoreKey();
      const nowMs = Date.now();

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? { ...s, storeKeyHash: keyHash, storeKeyLegacy: false, storeKeyCreatedAtMs: nowMs }
          : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return rawKey;
      }

      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          storeKeyHash: keyHash,
          storeKeyLegacy: false,
          storeKeyCreatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'rotate-key',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              storeKeyHash: keyHash,
              storeKeyLegacy: false,
              storeKeyCreatedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            setOwnedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return rawKey;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'rotate-key',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'rotate-key',
            (force) => fbUser.getIdToken(Boolean(force)),
            { storeKeyHash: keyHash }
          );
          if (workerRes.supported && workerRes.ok) {
            setOwnedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return rawKey;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'rotate-key',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            throw new Error(workerRes.error || 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।');
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
      return rawKey;
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  // Stable refs so realtime Firestore snapshots NEVER recreate getStoreApiCredentialStatus
  // and cancel/restart in-flight GET /store/:id/api-credential fetches (Prompt 62 Defect 3).
  const activeUserRef = useRef(activeUser);
  const accountRefLatest = useRef(account);
  const allStoresRef = useRef(allStores);
  const fbUserRef = useRef(fbUser);
  const workerBaseUrlRef = useRef(platformConfig.workerBaseUrl);
  activeUserRef.current = activeUser;
  accountRefLatest.current = account;
  allStoresRef.current = allStores;
  fbUserRef.current = fbUser;
  workerBaseUrlRef.current = platformConfig.workerBaseUrl;

  const getCachedStoreApiCredentialStatus = useCallback(
    (storeId: string): StoreApiCredentialStatus | null => {
      if (!storeId) return null;
      if (isAutoTest) {
        return (
          autoTestApiCredsRef.current.get(storeId) || {
            exists: false,
            apiKey: null,
            secretTail: null,
            createdAtMs: null,
          }
        );
      }
      return apiCredentialCacheRef.current.get(storeId) ?? null;
    },
    [isAutoTest]
  );

  const getStoreApiCredentialStatus = useCallback(
    async (
      storeId: string,
      options?: { force?: boolean }
    ): Promise<StoreApiCredentialStatus> => {
      const currUser = activeUserRef.current;
      const currAccount = accountRefLatest.current;
      if (!currUser || !currAccount) throw new Error('সাইন ইন করুন।');

      const target =
        accessibleStoresRef.current.find((s) => s.id === storeId) ||
        (currAccount.isSuperAdmin
          ? allStoresRef.current.find((s) => s.id === storeId)
          : undefined);
      if (target) {
        const perms = getStorePermissions(target, currAccount);
        if (!currAccount.isSuperAdmin && !perms.role) {
          throw new Error('এই স্টোরের API credential দেখার অনুমতি আপনার নেই।');
        }
      }

      if (isAutoTest) {
        const status =
          autoTestApiCredsRef.current.get(storeId) || {
            exists: false,
            apiKey: null,
            secretTail: null,
            createdAtMs: null,
          };
        apiCredentialCacheRef.current.set(storeId, status);
        return status;
      }

      const forceRefresh = Boolean(options?.force);
      if (!forceRefresh) {
        const cached = apiCredentialCacheRef.current.get(storeId);
        if (cached) return cached;
        const inflight = apiCredentialInflightRef.current.get(storeId);
        if (inflight) return inflight;
      }

      const workerBase = normalizeWorkerBaseUrl(
        workerBaseUrlRef.current || resolvePublicWorkerBaseUrl()
      );
      if (!workerBase) {
        throw new Error(
          'প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি। সুপার অ্যাডমিন সেটিংস থেকে Worker URL সেট করুন।'
        );
      }
      const currentFbUser = fbUserRef.current;
      if (!currentFbUser) {
        throw new Error('Firebase সেশন পাওয়া যায়নি। অনুগ্রহ করে আবার সাইন ইন করুন।');
      }

      const reqPromise = fetchStoreApiCredentialStatus(workerBase, storeId, (force) =>
        currentFbUser.getIdToken(Boolean(force))
      )
        .then((status) => {
          apiCredentialCacheRef.current.set(storeId, status);
          return status;
        })
        .finally(() => {
          if (apiCredentialInflightRef.current.get(storeId) === reqPromise) {
            apiCredentialInflightRef.current.delete(storeId);
          }
        });

      apiCredentialInflightRef.current.set(storeId, reqPromise);
      return reqPromise;
    },
    [isAutoTest]
  );

  // Eager parallel prefetch of the selected store's API credential status as soon as
  // the merchant store & Worker URL are known (so opening Store Settings -> সংযোগ resolves immediately).
  useEffect(() => {
    if (isAutoTest) return;
    if (!selectedStore?.id || !fbUser || !account) return;
    if (portalContext === 'admin') return;
    const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
    if (!workerBase) return;
    if (apiCredentialCacheRef.current.has(selectedStore.id)) return;
    if (apiCredentialInflightRef.current.has(selectedStore.id)) return;
    void getStoreApiCredentialStatus(selectedStore.id).catch(() => {
      // Non-fatal background prefetch; StoreApiCredentialCard handles & surfaces errors cleanly
    });
  }, [
    isAutoTest,
    selectedStore?.id,
    fbUser,
    account,
    portalContext,
    platformConfig.workerBaseUrl,
    getStoreApiCredentialStatus,
  ]);

  // Clear credential cache on sign-out / account switch so tenant isolation is strict
  useEffect(() => {
    apiCredentialCacheRef.current.clear();
    apiCredentialInflightRef.current.clear();
  }, [activeUser?.uid]);

  const generateStoreApiCredential = useCallback(
    async (storeId: string): Promise<StoreApiCredentialCreated> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      if (!account.isSuperAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('পজ করা স্টোরের API credential তৈরি করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (account.isSuperAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = getStorePermissions(target || null, account);
      if (!target || (!account.isSuperAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPlatformOwnedStore(target) && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      if (isAutoTest) {
        const randomKeyBytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(randomKeyBytes);
        const keyToken = Array.from(randomKeyBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const apiKey = `pvk_${keyToken}`;

        const randomSecretBytes = new Uint8Array(24);
        globalThis.crypto.getRandomValues(randomSecretBytes);
        const secretToken = Array.from(randomSecretBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const secret = `pvs_${secretToken}`;

        const nextStatus: StoreApiCredentialStatus = {
          exists: true,
          apiKey,
          secretTail: secret.slice(-6),
          createdAtMs: Date.now(),
        };
        autoTestApiCredsRef.current.set(storeId, nextStatus);
        apiCredentialCacheRef.current.set(storeId, nextStatus);
        return { ok: true, apiKey, secret };
      }

      const workerBase = normalizeWorkerBaseUrl(
        platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()
      );
      if (!workerBase) {
        throw new Error(
          'প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি। সুপার অ্যাডমিন সেটিংস থেকে Worker URL সেট করুন।'
        );
      }
      if (!fbUser) {
        throw new Error('Firebase সেশন পাওয়া যায়নি। অনুগ্রহ করে আবার সাইন ইন করুন।');
      }

      const created = await createStoreApiCredentialViaWorker(workerBase, storeId, (force) =>
        fbUser.getIdToken(Boolean(force))
      );
      apiCredentialCacheRef.current.delete(storeId);
      return created;
    },
    [
      activeUser,
      account,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      platformConfig.workerBaseUrl,
      fbUser,
    ]
  );

  const revokeStoreApiCredential = useCallback(
    async (storeId: string): Promise<void> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      if (!account.isSuperAdmin && pausedStoreIds.has(storeId)) {
        throw new Error('পজ করা স্টোরের পরিবর্তন করা যাবে না।');
      }
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (account.isSuperAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = getStorePermissions(target || null, account);
      if (!target || (!account.isSuperAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরের সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      if (!isPlatformOwnedStore(target) && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      if (isAutoTest) {
        autoTestApiCredsRef.current.delete(storeId);
        apiCredentialCacheRef.current.set(storeId, {
          exists: false,
          apiKey: null,
          secretTail: null,
          createdAtMs: null,
        });
        return;
      }

      const workerBase = normalizeWorkerBaseUrl(
        platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()
      );
      if (!workerBase) {
        throw new Error(
          'প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি। সুপার অ্যাডমিন সেটিংস থেকে Worker URL সেট করুন।'
        );
      }
      if (!fbUser) {
        throw new Error('Firebase সেশন পাওয়া যায়নি। অনুগ্রহ করে আবার সাইন ইন করুন।');
      }

      await revokeStoreApiCredentialViaWorker(workerBase, storeId, (force) =>
        fbUser.getIdToken(Boolean(force))
      );
      apiCredentialCacheRef.current.set(storeId, {
        exists: false,
        apiKey: null,
        secretTail: null,
        createdAtMs: null,
      });
    },
    [
      activeUser,
      account,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      platformConfig.workerBaseUrl,
      fbUser,
    ]
  );

  const markStoreLiveManually = useCallback(
    async (storeId: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const isSuperAdminAccount = Boolean(account?.isSuperAdmin);
      const isPlatformSubStoreAdmin = Boolean(
        (isSuperAdminAccount || canAdmin('platform_store', 'edit')) &&
          (storeId === PLATFORM_SUBSCRIPTION_STORE_ID ||
            platformConfig.subscriptionStoreId === storeId)
      );
      const isPrivilegedAdmin = isSuperAdminAccount || isPlatformSubStoreAdmin;
      const target =
        accessibleStores.find((s) => s.id === storeId) ||
        (isPrivilegedAdmin ? allStores.find((s) => s.id === storeId) : undefined);
      const perms = account ? getStorePermissions(target || null, account) : { canEditSettings: false };
      if (!target || (!isPrivilegedAdmin && !perms.canEditSettings)) {
        throw new Error('এই স্টোরটি লাইভ হিসেবে চিহ্নিত করার অনুমতি আপনার নেই।');
      }
      if (!isPrivilegedAdmin && isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }
      if (target.liveConfirmedManually === true) {
        return;
      }
      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId ? { ...s, liveConfirmedManually: true } : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }
      try {
        await updateDoc(doc(getDb(), 'payStores', storeId), {
          liveConfirmedManually: true,
          updatedAt: serverTimestamp(),
        });
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
      } catch (err) {
        logStoreMutationDiagnostic({
          stage: 'firestore_initial',
          operation: 'live-confirm',
          storeId,
          target,
          error: err,
        });

        let finalErr: unknown = err;
        if (isFirestorePermissionError(err) || isFirestoreUnauthenticatedError(err)) {
          await attemptStoreOwnerSelfRepair(storeId, target);
          try {
            await updateDoc(doc(getDb(), 'payStores', storeId), {
              liveConfirmedManually: true,
              updatedAt: serverTimestamp(),
            });
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          } catch (retryErr) {
            finalErr = retryErr;
            logStoreMutationDiagnostic({
              stage: 'firestore_after_repair',
              operation: 'live-confirm',
              storeId,
              target,
              error: retryErr,
            });
          }
        }

        const workerBase = (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl()).trim();
        if (isFirestorePermissionError(finalErr) && workerBase && fbUser) {
          const workerRes = await saveStoreViaWorker(
            workerBase,
            storeId,
            'live-confirm',
            (force) => fbUser.getIdToken(Boolean(force)),
            {}
          );
          if (workerRes.supported && workerRes.ok) {
            setOwnedStores((prev) => prev.map(applyLocal));
            setSharedStores((prev) => prev.map(applyLocal));
            setAllStores((prev) => prev.map(applyLocal));
            return;
          }
          if (workerRes.supported && !workerRes.ok) {
            logStoreMutationDiagnostic({
              stage: 'worker_fallback',
              operation: 'live-confirm',
              storeId,
              target,
              error: finalErr,
              workerStatus: workerRes.status,
              workerCode: workerRes.code,
            });
            throw new Error(
              workerRes.error || 'স্টোরটি লাইভ হিসেবে সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'
            );
          }
        }
        reportFirestoreError(finalErr, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      canAdmin,
      platformConfig.subscriptionStoreId,
      platformConfig.workerBaseUrl,
      accessibleStores,
      allStores,
      isAutoTest,
      getDb,
      logStoreMutationDiagnostic,
      attemptStoreOwnerSelfRepair,
      reportFirestoreError,
    ]
  );

  const addStoreMember = useCallback(
    async (storeId: string, rawEmail: string, role: StoreMemberRole) => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const target =
        accessibleStores.find((s) => s.id === storeId) || allStores.find((s) => s.id === storeId);
      const perms = getStorePermissions(target || null, account);
      if (!target || !perms.canManageMembers) {
        throw new Error('মেম্বার যোগ করার অনুমতি শুধুমাত্র মূল মালিক বা সুপার অ্যাডমিনের।');
      }

      if (effectivePlan && !account.isSuperAdmin) {
        const memberLimit = effectivePlan.features.members;
        const currentCount = Object.keys(target.memberRoles).length;
        if (currentCount >= memberLimit) {
          throw new Error(
            `আপনার “${effectivePlan.plan.name}” প্ল্যানে প্রতি স্টোরে সর্বোচ্চ ${memberLimit.toLocaleString('bn-BD')} জন মেম্বার যুক্ত করা যায়।`
          );
        }
      }

      const emailLower = rawEmail.trim().toLowerCase();
      if (!emailLower || !emailLower.includes('@')) {
        throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
      }

      if (isAutoTest) {
        const memberUid = `member_${emailLower.replace(/[^a-z0-9]/g, '_').slice(0, 20)}`;
        const nextRoles = { ...target.memberRoles, [memberUid]: role };
        const nextEmails = { ...target.memberEmails, [memberUid]: emailLower };
        const nextUids = Array.from(new Set([...target.memberUids, memberUid])).slice(0, 25);
        const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
          s.id === storeId
            ? { ...s, memberRoles: nextRoles, memberEmails: nextEmails, memberUids: nextUids }
            : s;
        setOwnedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      const dirHash = await hashEmailForDirectory(emailLower);
      const dirSnap = await getDoc(doc(getDb(), 'payDirectory', dirHash));
      if (!dirSnap.exists()) {
        throw new Error('এই ইমেইলে কোনো PayVerify BD অ্যাকাউন্ট পাওয়া যায়নি। প্রথমে তাদের সাইন আপ করতে বলুন।');
      }
      const memberUid = String(dirSnap.data().accountId || '');
      if (!memberUid || memberUid === target.accountId) {
        throw new Error('মূল মালিককে আলাদা মেম্বার হিসেবে যোগ করার প্রয়োজন নেই।');
      }

      const nextRoles = { ...target.memberRoles, [memberUid]: role };
      const nextEmails = { ...target.memberEmails, [memberUid]: emailLower };
      const nextUids = Array.from(new Set([...target.memberUids, memberUid])).slice(0, 25);

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payStores', storeId), {
          memberRoles: nextRoles,
          memberEmails: nextEmails,
          memberUids: nextUids,
          updatedAt: serverTimestamp(),
        });
        if (target.accountId === account.id) {
          const ownStoreSessions = ownedSessions.filter((s) => s.storeId === storeId).slice(0, 200);
          for (const sess of ownStoreSessions) {
            batch.update(doc(getDb(), 'paySessions', sess.id), { memberUids: nextUids });
          }
        }
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [activeUser, account, effectivePlan, accessibleStores, allStores, ownedSessions, isAutoTest]
  );

  const removeStoreMember = useCallback(
    async (storeId: string, memberUid: string) => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const target =
        accessibleStores.find((s) => s.id === storeId) || allStores.find((s) => s.id === storeId);
      const perms = getStorePermissions(target || null, account);
      if (!target || !perms.canManageMembers) {
        throw new Error('মেম্বার বাদ দেওয়ার অনুমতি আপনার নেই।');
      }

      const nextRoles = { ...target.memberRoles };
      delete nextRoles[memberUid];
      const nextEmails = { ...target.memberEmails };
      delete nextEmails[memberUid];
      const nextUids = target.memberUids.filter((id) => id !== memberUid);

      if (isAutoTest) {
        const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
          s.id === storeId
            ? { ...s, memberRoles: nextRoles, memberEmails: nextEmails, memberUids: nextUids }
            : s;
        setOwnedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payStores', storeId), {
          memberRoles: nextRoles,
          memberEmails: nextEmails,
          memberUids: nextUids,
          updatedAt: serverTimestamp(),
        });
        if (target.accountId === account.id) {
          const ownStoreSessions = ownedSessions.filter((s) => s.storeId === storeId).slice(0, 200);
          for (const sess of ownStoreSessions) {
            batch.update(doc(getDb(), 'paySessions', sess.id), { memberUids: nextUids });
          }
        }
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [activeUser, account, accessibleStores, allStores, ownedSessions, isAutoTest]
  );

  const setStoreActiveStatus = useCallback(
    async (storeId: string, active: boolean) => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const target = ownedStores.find((s) => s.id === storeId);
      const canonicalUid = (fbUser?.uid || account.id).trim();
      const isPrimaryOwner = Boolean(
        target &&
          (target.accountId === canonicalUid ||
            target.accountId === account.id ||
            target.ownerUid === canonicalUid ||
            getStorePermissions(target, account).canDeleteStore)
      );
      if (!target || !isPrimaryOwner) {
        throw new Error('শুধুমাত্র স্টোরের মূল মালিক স্টোর সক্রিয় বা নিষ্ক্রিয় করতে পারবেন।');
      }
      if (isPlatformOwnedStore(target)) {
        throw new Error('প্ল্যাটফর্ম স্টোরে এই অ্যাকশন করা যাবে না।');
      }
      if (isStoreSuspended(target)) {
        throw new Error(STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
      }

      const nextStatus = active ? 'active' : 'inactive';
      const nowMs = Date.now();
      const actId = generateDocId('act');
      const auditEntry = buildMerchantStoreLifecycleAuditEntry({
        actId,
        actorAccountId: canonicalUid,
        actorEmail: account.email,
        actorName: account.displayName || null,
        store: target,
        action: active ? 'activate_store' : 'inactivate_store',
        nowMs,
      });

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId ? { ...s, status: nextStatus, suspended: false } : s;

      if (isAutoTest) {
        setOwnedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        setAccountActivities((prev) => [auditEntry, ...prev]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payStores', storeId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          actorAccountId: canonicalUid,
          actorEmail: account.email || '',
          actorName: account.displayName || null,
          accountId: canonicalUid,
          type: 'store_lifecycle',
          action: auditEntry.action,
          targetType: 'store',
          targetId: storeId,
          detail: auditEntry.detail,
          note: auditEntry.note,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setOwnedStores((prev) => prev.map(applyLocal));
        setAllStores((prev) => prev.map(applyLocal));
        setAccountActivities((prev) => [auditEntry, ...prev.filter((a) => a.id !== auditEntry.id)]);
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [activeUser, account, fbUser, ownedStores, isAutoTest, getDb, reportFirestoreError]
  );

  const checkStoreDeleteEligibility = useCallback(
    async (storeId: string): Promise<StoreDeleteEligibilityResult> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const target =
        ownedStores.find((s) => s.id === storeId) ||
        accessibleStores.find((s) => s.id === storeId);
      if (!target) {
        throw new Error('স্টোরটি খুঁজে পাওয়া যায়নি।');
      }
      const isPrimaryOwner =
        target.accountId === account.id || getStorePermissions(target, account).canDeleteStore;
      let workerApiCredentialExists = Boolean(target.apiCredential && target.apiCredential.key);
      if (!workerApiCredentialExists) {
        const cached = getCachedStoreApiCredentialStatus(storeId);
        if (cached) {
          workerApiCredentialExists = Boolean(cached.exists);
        } else if (!isAutoTest && fbUser && (platformConfig.workerBaseUrl || resolvePublicWorkerBaseUrl())) {
          try {
            const liveStatus = await getStoreApiCredentialStatus(storeId);
            workerApiCredentialExists = Boolean(liveStatus.exists);
          } catch {
            // If Worker is temporarily unreachable, fall back to store doc apiCredential field
          }
        }
      }

      return evaluateStoreDeleteEligibility({
        store: target,
        isPrimaryOwner,
        sessions: accountSessions,
        smsList,
        devices,
        workerApiCredentialExists,
      });
    },
    [
      activeUser,
      account,
      ownedStores,
      accessibleStores,
      accountSessions,
      smsList,
      devices,
      getCachedStoreApiCredentialStatus,
      getStoreApiCredentialStatus,
      isAutoTest,
      fbUser,
      platformConfig.workerBaseUrl,
    ]
  );

  const deleteStore = useCallback(
    async (storeId: string) => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const target =
        ownedStores.find((s) => s.id === storeId) ||
        accessibleStoresRef.current.find((s) => s.id === storeId);
      const isPrimaryOwner = Boolean(
        target && (target.accountId === account.id || getStorePermissions(target, account).canDeleteStore)
      );
      if (!target || !isPrimaryOwner) {
        throw new Error('স্টোর মুছে ফেলার অনুমতি শুধুমাত্র মূল মালিকের।');
      }
      if (isPlatformOwnedStore(target)) {
        throw new Error('প্ল্যাটফর্ম স্টোর মুছে ফেলা যাবে না।');
      }

      const eligibility = await checkStoreDeleteEligibility(storeId);
      if (!eligibility.allowed) {
        throw new Error(eligibility.reasonBn || 'এই স্টোরটি মুছে ফেলা যাবে না।');
      }

      const nowMs = Date.now();
      const canonicalUid = (fbUser?.uid || account.id).trim();
      const actId = generateDocId('act');
      const auditEntry = buildMerchantStoreLifecycleAuditEntry({
        actId,
        actorAccountId: canonicalUid,
        actorEmail: account.email,
        actorName: account.displayName || null,
        store: target,
        action: 'delete_store',
        nowMs,
      });

      const remainingOwned = ownedStores.filter((s) => s.id !== storeId);
      const remainingAccessible = accessibleStoresRef.current.filter((s) => s.id !== storeId);

      const handlePostDeleteSelection = () => {
        if (readPersistedSelectedStoreId(activeAccountUidRef.current) === storeId) {
          clearPersistedSelectedStoreId(activeAccountUidRef.current);
        }
        if (selectedStoreId === storeId) {
          if (remainingAccessible.length >= 2) {
            selectAllStoresOverview({ replaceHistory: true });
          } else if (remainingAccessible.length === 1) {
            setSelectedStoreId(remainingAccessible[0].id, {
              replaceHistory: true,
              skipStorageWrite: true,
              storesOverride: remainingAccessible,
            });
          } else {
            setSelectedStoreIdState(null);
            setIsAllStoresOverview(false);
          }
        }
      };

      const clearStoreLocalState = () => {
        clearStoreSettingsFreshOverlay(storeId);
        setOwnedStores(remainingOwned);
        setSharedStores((prev) => prev.filter((s) => s.id !== storeId));
        setAllStores((prev) => prev.filter((s) => s.id !== storeId));
        setOwnedSessions((prev) => prev.filter((s) => s.storeId !== storeId));
        setSharedSessions((prev) => prev.filter((s) => s.storeId !== storeId));
        setSmsList((prev) => prev.filter((m) => m.storeId !== storeId));
        setDevices((prev) => prev.filter((d) => d.storeId !== storeId));
        setAccountActivities((prev) => [auditEntry, ...prev.filter((a) => a.id !== auditEntry.id)]);
        handlePostDeleteSelection();
      };

      if (isAutoTest) {
        clearStoreLocalState();
        return;
      }

      try {
        const db = getDb();
        const sessionIdsToDelete = Array.from(
          new Set(
            [...accountSessions, ...sharedSessions]
              .filter((s) => s.storeId === storeId)
              .map((s) => s.id)
          )
        );
        const smsIdsToDelete = Array.from(
          new Set(smsList.filter((m) => m.storeId === storeId).map((m) => m.id))
        );
        const deviceIdsToDelete = Array.from(
          new Set(devices.filter((d) => d.storeId === storeId).map((d) => d.id))
        );

        const childRefs = [
          ...sessionIdsToDelete.map((id) => doc(db, 'paySessions', id)),
          ...smsIdsToDelete.map((id) => doc(db, 'paySms', id)),
          ...deviceIdsToDelete.map((id) => doc(db, 'payDevices', id)),
        ];

        // Delete all child docs in <=400-op batches BEFORE deleting payStores/{storeId}
        // so security rules referencing exists(payStores/{storeId}) pass during child deletes
        // and the final batch creates payActivity + deletes payStores/{storeId} atomically.
        const CHUNK_SIZE = 400;
        for (let i = 0; i < childRefs.length; i += CHUNK_SIZE) {
          const chunk = childRefs.slice(i, i + CHUNK_SIZE);
          const childBatch = writeBatch(db);
          for (const ref of chunk) {
            childBatch.delete(ref);
          }
          await childBatch.commit();
        }

        const finalBatch = writeBatch(db);
        finalBatch.delete(doc(db, 'payStores', storeId));
        finalBatch.set(doc(db, 'payActivity', actId), {
          actorAccountId: canonicalUid,
          actorEmail: account.email || '',
          actorName: account.displayName || null,
          accountId: canonicalUid,
          type: 'store_lifecycle',
          action: auditEntry.action,
          targetType: 'store',
          targetId: storeId,
          detail: auditEntry.detail,
          note: auditEntry.note,
          createdAt: serverTimestamp(),
        });
        await finalBatch.commit();
        clearStoreLocalState();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `payStores/${storeId}`);
      }
    },
    [
      activeUser,
      account,
      fbUser,
      ownedStores,
      accountSessions,
      sharedSessions,
      smsList,
      devices,
      checkStoreDeleteEligibility,
      selectedStoreId,
      selectAllStoresOverview,
      setSelectedStoreId,
      isAutoTest,
      getDb,
      reportFirestoreError,
    ]
  );

  // ─── Session & SMS Mutations ──────────────────────────────────────────
  const createManualSessionViaWorker = useCallback(
    async (input: {
      storeId: string;
      orderId: string;
      amountPaisa: number;
      method: WalletMethod;
      storeKey: string;
      successUrl?: string;
      failUrl?: string;
    }) => {
      if (!account || !effectivePlan) throw new Error('সাইন ইন করুন।');
      const targetStore =
        accessibleStores.find((s) => s.id === input.storeId) ||
        allStores.find((s) => s.id === input.storeId) ||
        null;
      assertStoreCanCreateSession(targetStore);
      if (pausedStoreIds.has(input.storeId)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে — নতুন সেশন তৈরি করা যাবে না।');
      }
      const plan = evaluateAccountPlan(account, Date.now());
      if (!plan.canCreateSessions) {
        throw new Error('আপনার অ্যাকাউন্টের মেয়াদ শেষ বা স্থগিত থাকায় নতুন সেশন তৈরি করা যাবে না।');
      }
      const todayCount = countSessionsToday(ownedSessions, Date.now());
      const cap = effectivePlan.dailySessionCap;
      if (!account.isSuperAdmin && cap > 0 && todayCount >= cap) {
        throw new Error(
          `আজকের দৈনিক সেশন সীমা (${cap.toLocaleString('bn-BD')}) পূর্ণ হয়েছে।`
        );
      }

      return createWorkerSession(platformConfig.workerBaseUrl, input.storeKey, {
        orderId: input.orderId,
        amountPaisa: input.amountPaisa,
        method: input.method,
        storeId: input.storeId,
        successUrl: input.successUrl,
        failUrl: input.failUrl,
      });
    },
    [
      account,
      effectivePlan,
      accessibleStores,
      allStores,
      pausedStoreIds,
      ownedSessions,
      platformConfig.workerBaseUrl,
    ]
  );

  const cancelWaitingSession = useCallback(
    async (sessionId: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      if (isAutoTest) {
        setOwnedSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, status: 'cancelled' } : s))
        );
        return;
      }
      try {
        await updateDoc(doc(getDb(), 'paySessions', sessionId), { status: 'cancelled' });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `paySessions/${sessionId}`);
      }
    },
    [activeUser, isAutoTest]
  );

  const manualConfirmSession = useCallback(
    async (sessionId: string, note: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const trimmedNote = note.trim().slice(0, 200);
      if (!trimmedNote) {
        throw new Error('ম্যানুয়াল কনফার্মের জন্য নোট লেখা বাধ্যতামূলক।');
      }
      if (isAutoTest) {
        const now = Date.now();
        setOwnedSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, status: 'paid', paidAtMs: now, manual: true, manualNote: trimmedNote }
              : s
          )
        );
        return;
      }
      try {
        await updateDoc(doc(getDb(), 'paySessions', sessionId), {
          status: 'paid',
          paidAt: serverTimestamp(),
          manual: true,
          manualNote: trimmedNote,
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `paySessions/${sessionId}`);
      }
    },
    [activeUser, isAutoTest]
  );

  const matchUnmatchedSmsToSession = useCallback(
    async (sms: PaySmsDoc, sessionId: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      if (!sessionId) throw new Error('একটি অপেক্ষমাণ সেশন নির্বাচন করুন।');
      const targetSession = accountSessions.find((s) => s.id === sessionId) || null;
      const targetStore =
        accessibleStores.find((s) => s.id === (targetSession?.storeId || sms.storeId)) ||
        allStores.find((s) => s.id === (targetSession?.storeId || sms.storeId)) ||
        null;
      assertStoreCanMatchSms(targetStore);
      const trxId = sms.trxId.trim().toUpperCase();
      if (trxId.length < 4) throw new Error('এই SMS-এ বৈধ TrxID নেই।');

      const resolvedStoreIdForSms =
        !sms.storeId && targetSession?.storeId ? targetSession.storeId : null;

      if (isAutoTest) {
        const now = Date.now();
        setOwnedSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  status: 'paid',
                  source: 'manual',
                  manual: true,
                  trxId,
                  sender: sms.sender,
                  paidAtMs: now,
                }
              : s
          )
        );
        setSmsList((prev) =>
          prev.map((m) =>
            m.id === sms.id
              ? {
                  ...m,
                  matchResult: 'matched',
                  matched: true,
                  sessionId,
                  ...(resolvedStoreIdForSms ? { storeId: resolvedStoreIdForSms } : {}),
                }
              : m
          )
        );
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'paySessions', sessionId), {
          status: 'paid',
          source: 'manual',
          manual: true,
          trxId,
          sender: sms.sender,
          paidAt: serverTimestamp(),
        });
        batch.update(doc(getDb(), 'paySms', sms.id), {
          matchResult: 'matched',
          matched: true,
          sessionId,
          ...(resolvedStoreIdForSms ? { storeId: resolvedStoreIdForSms } : {}),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `paySms/${sms.id}`);
      }
    },
    [activeUser, accountSessions, accessibleStores, allStores, isAutoTest]
  );

  const dismissUnmatchedSms = useCallback(
    async (smsId: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      if (isAutoTest) {
        setSmsList((prev) => prev.map((m) => (m.id === smsId ? { ...m, dismissed: true } : m)));
        return;
      }
      try {
        await updateDoc(doc(getDb(), 'paySms', smsId), { dismissed: true });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `paySms/${smsId}`);
      }
    },
    [activeUser, isAutoTest]
  );

  useEffect(() => {
    if (!account) {
      setTestHistoryClearedBeforeMs(0);
      return;
    }
    try {
      const saved = window.localStorage.getItem(`payverify_test_history_cleared_${account.id}`);
      const parsed = saved ? Number(saved) : 0;
      setTestHistoryClearedBeforeMs(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
    } catch {
      setTestHistoryClearedBeforeMs(0);
    }
  }, [account]);

  const clearTestHistory = useCallback(() => {
    const now = Date.now();
    setTestHistoryClearedBeforeMs(now);
    if (account) {
      try {
        window.localStorage.setItem(`payverify_test_history_cleared_${account.id}`, String(now));
      } catch {
        // Ignore
      }
    }
  }, [account]);

  const createTestVerificationSession = useCallback(
    async (input: {
      storeId: string;
      method: WalletMethod;
      amountPaisa: number;
      testType: TestVerificationType;
    }): Promise<PaySessionDoc> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const targetStore =
        accessibleStores.find((s) => s.id === input.storeId) ||
        allStores.find((s) => s.id === input.storeId);
      if (!targetStore) {
        throw new Error('স্টোরটি খুঁজে পাওয়া যায়নি।');
      }
      assertStoreCanCreateSession(targetStore);
      const perms = getStorePermissions(targetStore, account);
      if (!perms.canCreateSession && !perms.canEditSettings) {
        throw new Error('এই স্টোরে টেস্ট যাচাই চালানোর অনুমতি নেই।');
      }
      if (pausedStoreIds.has(targetStore.id)) {
        throw new Error('এই স্টোরটি প্ল্যান লিমিটের বাইরে থাকায় পজ করা আছে।');
      }

      const enabledOptions = getStoreEnabledMethodOptions(targetStore);
      const chosenOption = enabledOptions.find((o) => o.method === input.method);
      if (!chosenOption) {
        throw new Error('নির্বাচিত মাধ্যমটি এই স্টোরে চালু নেই বা বৈধ নম্বর সেট করা হয়নি।');
      }

      const amountPaisa = Math.trunc(input.amountPaisa);
      if (!Number.isInteger(amountPaisa) || amountPaisa < 100 || amountPaisa > 100_000_000) {
        throw new Error('সঠিক টাকার পরিমাণ দিন (সর্বনিম্ন ৳১)।');
      }

      // Notice: Test sessions NEVER check or deduct dailySessionCap quota,
      // expire fast (15 minutes), and NEVER fire the store's production webhook.
      const nowMs = Date.now();
      const expiresAtMs = nowMs + TEST_SESSION_TTL_MS;
      const suffix = Math.random().toString(36).toUpperCase().slice(2, 6);
      const orderId = `TEST-${suffix}-${String(nowMs).slice(-4)}`;

      let sessionId = generateDocId('test');
      let resolvedNumber = chosenOption.number;
      let resolvedPayable = amountPaisa;
      let resolvedExpiresAt = expiresAtMs;
      let persistedByWorker = false;

      if (!isAutoTest && fbUser && platformConfig.workerBaseUrl) {
        const idToken = await fbUser.getIdToken();
        const workerRes = await createTestWorkerSession(
          platformConfig.workerBaseUrl,
          idToken,
          {
            storeId: targetStore.id,
            method: input.method,
            amountPaisa,
            testType: input.testType,
          }
        );
        if (workerRes.supported && workerRes.session) {
          sessionId = workerRes.session.sessionId || sessionId;
          resolvedNumber = workerRes.session.number || resolvedNumber;
          resolvedPayable = workerRes.session.payablePaisa || amountPaisa;
          const workerExp = Number(workerRes.session.expiresAt);
          if (Number.isFinite(workerExp) && workerExp > nowMs) {
            resolvedExpiresAt = workerExp;
          }
          persistedByWorker = true;
        }
      }

      const newSession: PaySessionDoc = {
        id: sessionId,
        accountId: targetStore.accountId,
        storeId: targetStore.id,
        orderId,
        method: input.method,
        number: resolvedNumber,
        amountPaisa,
        payablePaisa: resolvedPayable,
        status: 'waiting',
        trxId: null,
        sender: null,
        createdAtMs: nowMs,
        expiresAtMs: resolvedExpiresAt,
        paidAtMs: null,
        source: 'kenax',
        manual: false,
        memberUids: targetStore.memberUids,
        isTest: true,
        testType: input.testType,
        testResult: 'pending',
        failureReason: null,
        expectedAmountPaisa: resolvedPayable,
        receivedAmountPaisa: null,
        simulated: false,
        webhookFired: false,
      };

      if (isAutoTest) {
        setOwnedSessions((prev) => [newSession, ...prev]);
        return newSession;
      }

      if (!persistedByWorker) {
        try {
          await setDoc(doc(getDb(), 'paySessions', sessionId), {
            accountId: targetStore.accountId,
            storeId: targetStore.id,
            orderId,
            method: input.method,
            number: resolvedNumber,
            amountPaisa,
            payablePaisa: resolvedPayable,
            status: 'waiting',
            trxId: null,
            sender: null,
            createdAt: Timestamp.fromMillis(nowMs),
            expiresAt: Timestamp.fromMillis(resolvedExpiresAt),
            paidAt: null,
            source: 'kenax',
            manual: false,
            memberUids: targetStore.memberUids,
            isTest: true,
            testType: input.testType,
            testResult: 'pending',
            failureReason: null,
            expectedAmountPaisa: resolvedPayable,
            receivedAmountPaisa: null,
            simulated: false,
            webhookFired: false,
          });
        } catch (err) {
          reportFirestoreError(err, OperationType.CREATE, `paySessions/${sessionId}`);
        }
      }

      return newSession;
    },
    [
      activeUser,
      account,
      accessibleStores,
      allStores,
      pausedStoreIds,
      isAutoTest,
      fbUser,
      platformConfig.workerBaseUrl,
    ]
  );

  const sendSimulatedTestSms = useCallback(
    async (
      sessionId: string
    ): Promise<{
      session: PaySessionDoc;
      sampleSms: GeneratedSampleWalletSms;
      webhookFired: boolean;
    }> => {
      if (!activeUser || !account) throw new Error('সাইন ইন করুন।');
      const targetSession = accountSessions.find((s) => s.id === sessionId);
      if (!targetSession) {
        throw new Error('টেস্ট সেশনটি খুঁজে পাওয়া যায়নি।');
      }
      // Hard client + server guard: simulated SMS can ONLY verify isTest === true sessions
      if (targetSession.isTest !== true) {
        throw new Error('নিরাপত্তা নীতি: সিমুলেটেড SMS কখনো আসল সেশন যাচাই করতে পারবে না।');
      }

      const targetStore =
        accessibleStores.find((s) => s.id === targetSession.storeId) ||
        allStores.find((s) => s.id === targetSession.storeId) ||
        null;
      assertStoreCanMatchSms(targetStore);
      const usedTrxIds = new Set<string>();
      for (const s of smsList) {
        if (s.trxId) usedTrxIds.add(s.trxId.trim().toUpperCase());
      }
      for (const sess of accountSessions) {
        if (sess.trxId) usedTrxIds.add(sess.trxId.trim().toUpperCase());
      }

      const nowMs = Date.now();
      const sampleSms = generateSampleWalletSms({
        method: targetSession.method || 'bkash',
        amountPaisa: targetSession.payablePaisa,
        receiverNumber: targetSession.number,
        existingTrxIds: usedTrxIds,
        timestampMs: nowMs,
      });

      // Evaluate via shared server-equivalent safety rules
      const evaluation = evaluateSmsAgainstSession({
        session: targetSession,
        sms: {
          method: sampleSms.method,
          amountPaisa: sampleSms.amountPaisa,
          sender: sampleSms.customerPhone,
          trxId: sampleSms.trxId,
          simulated: true,
        },
        usedTrxIds,
        nowMs,
        webhookUrl: targetStore?.webhookUrl || '',
        storeSuspended: isStoreSuspended(targetStore),
        storeInactive: isStoreInactive(targetStore),
      });

      if (!evaluation.ok && evaluation.rejectedForbidden) {
        throw new Error(evaluation.failureReasonBn);
      }

      // Try Worker POST /sms/ingest first if workerBaseUrl is configured
      let handledByWorker = false;
      if (!isAutoTest && fbUser && platformConfig.workerBaseUrl) {
        const idToken = await fbUser.getIdToken();
        const workerRes = await submitSmsIngestWithSimulation(
          platformConfig.workerBaseUrl,
          { firebaseIdToken: idToken },
          {
            storeId: targetSession.storeId,
            sessionId: targetSession.id,
            method: sampleSms.method,
            amountPaisa: sampleSms.amountPaisa,
            sender: sampleSms.customerPhone,
            receiverNumber: targetSession.number || undefined,
            trxId: sampleSms.trxId,
            raw: sampleSms.raw,
            smsTimeMs: sampleSms.smsTimeMs,
            simulated: true,
          }
        );
        if (workerRes.supported) {
          handledByWorker = true;
          const updatedFromWorker: PaySessionDoc = {
            ...targetSession,
            status: workerRes.ok ? 'paid' : 'failed',
            trxId: workerRes.trxId ?? sampleSms.trxId,
            sender: sampleSms.customerPhone,
            paidAtMs: workerRes.ok ? nowMs : null,
            testResult: workerRes.testResult || (workerRes.ok ? 'verified_simulated' : 'failed'),
            failureReason: workerRes.failureReason || null,
            simulated: true,
            webhookFired: false, // Test sessions never fire production webhook
          };
          return {
            session: updatedFromWorker,
            sampleSms,
            webhookFired: false,
          };
        }
      }

      const smsDocId = generateDocId('simsms');
      const nextSession: PaySessionDoc = evaluation.ok
        ? {
            ...targetSession,
            status: 'paid',
            trxId: evaluation.trxId,
            sender: sampleSms.customerPhone,
            paidAtMs: evaluation.paidAtMs,
            testResult: 'verified_simulated',
            failureReason: null,
            expectedAmountPaisa: targetSession.payablePaisa,
            receivedAmountPaisa: sampleSms.amountPaisa,
            simulated: true,
            webhookFired: false,
          }
        : {
            ...targetSession,
            status: evaluation.failureCode === 'expired' ? 'expired' : 'failed',
            trxId: sampleSms.trxId,
            sender: sampleSms.customerPhone,
            testResult: 'failed',
            failureReason: evaluation.failureCode,
            expectedAmountPaisa: evaluation.expectedAmountPaisa,
            receivedAmountPaisa: evaluation.receivedAmountPaisa,
            simulated: true,
            webhookFired: false,
          };

      const nextSmsDoc: PaySmsDoc = {
        id: smsDocId,
        accountId: targetSession.accountId,
        storeId: targetSession.storeId,
        receiverNumber: targetSession.number || null,
        method: sampleSms.method,
        amountPaisa: sampleSms.amountPaisa,
        sender: sampleSms.customerPhone,
        trxId: sampleSms.trxId,
        smsTimeMs: sampleSms.smsTimeMs,
        receivedAtMs: nowMs,
        raw: sampleSms.raw,
        matchResult: evaluation.ok ? 'matched' : 'unmatched',
        matched: evaluation.ok,
        dismissed: false,
        sessionId: targetSession.id,
        simulated: true,
      };

      if (isAutoTest) {
        setOwnedSessions((prev) =>
          prev.map((s) => (s.id === targetSession.id ? nextSession : s))
        );
        setSmsList((prev) => [nextSmsDoc, ...prev]);
        return { session: nextSession, sampleSms, webhookFired: false };
      }

      if (!handledByWorker) {
        try {
          const batch = writeBatch(getDb());
          batch.update(doc(getDb(), 'paySessions', targetSession.id), {
            status: nextSession.status,
            trxId: nextSession.trxId,
            sender: nextSession.sender,
            paidAt: nextSession.paidAtMs ? Timestamp.fromMillis(nextSession.paidAtMs) : null,
            testResult: nextSession.testResult,
            simulated: true,
            failureReason: nextSession.failureReason ?? null,
            expectedAmountPaisa: nextSession.expectedAmountPaisa ?? targetSession.payablePaisa,
            receivedAmountPaisa: nextSession.receivedAmountPaisa ?? sampleSms.amountPaisa,
            webhookFired: false,
          });
          batch.set(doc(getDb(), 'paySms', smsDocId), {
            accountId: targetSession.accountId,
            storeId: targetSession.storeId,
            ...(targetSession.number ? { receiverNumber: targetSession.number } : {}),
            method: sampleSms.method,
            amountPaisa: sampleSms.amountPaisa,
            sender: sampleSms.customerPhone,
            trxId: sampleSms.trxId,
            smsTime: sampleSms.smsTimeMs,
            receivedAt: Timestamp.fromMillis(nowMs),
            raw: sampleSms.raw,
            matchResult: nextSmsDoc.matchResult,
            matched: nextSmsDoc.matched,
            dismissed: false,
            sessionId: targetSession.id,
            simulated: true,
          });
          await batch.commit();
        } catch (err) {
          reportFirestoreError(err, OperationType.WRITE, `paySessions/${targetSession.id}`);
        }
      }

      return { session: nextSession, sampleSms, webhookFired: false };
    },
    [
      activeUser,
      account,
      accountSessions,
      accessibleStores,
      smsList,
      isAutoTest,
      fbUser,
      platformConfig.workerBaseUrl,
    ]
  );

  // ─── Hard Device Binding (Single-use 10-min pairingTokens + deviceLimit) ─
  const issueSingleUsePairingToken = useCallback(
    async (deviceName: string): Promise<{ token: PairingTokenDoc; qrPayload: string }> => {
      if (!activeUser || !account || !effectivePlan) throw new Error('সাইন ইন করুন।');
      const activeCount = devices.filter((d) => d.active).length;
      const limitCheck = canPairAnotherDevice(account, effectivePlan, activeCount, Date.now());
      if (!limitCheck.allowed) {
        throw new Error(limitCheck.reasonBn || 'নতুন ফোন যুক্ত করা যাবে না।');
      }

      const cleanName = deviceName.trim().slice(0, 64) || 'দোকানের ফোন';
      const nowMs = Date.now();
      const expiresAtMs = computePairingTokenExpiry(nowMs);
      const code = generatePairingTokenCode();
      const id = generateDocId('pair');
      const token: PairingTokenDoc = {
        id,
        code,
        accountId: account.id,
        deviceName: cleanName,
        expiresAtMs,
        usedAtMs: null,
        createdAtMs: nowMs,
      };
      const qrPayload = buildPairingQrPayload(platformConfig.workerBaseUrl, code);

      if (isAutoTest) {
        setPairingTokens((prev) => [token, ...prev]);
        return { token, qrPayload };
      }

      try {
        await setDoc(doc(getDb(), 'pairingTokens', id), {
          code,
          accountId: account.id,
          deviceName: cleanName,
          expiresAt: Timestamp.fromMillis(expiresAtMs),
          usedAt: null,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.CREATE, `pairingTokens/${id}`);
      }

      return { token, qrPayload };
    },
    [activeUser, account, effectivePlan, devices, platformConfig.workerBaseUrl, isAutoTest]
  );

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      if (!activeUser) throw new Error('সাইন ইন করুন।');
      const rotatedHash = await generateRotatedRevokedHash();

      if (isAutoTest) {
        const applyLocal = (d: PayDeviceDoc) =>
          d.id === deviceId ? { ...d, active: false, keyHash: rotatedHash } : d;
        setDevices((prev) => prev.map(applyLocal));
        setAllDevices((prev) => prev.map(applyLocal));
        return;
      }

      try {
        await updateDoc(doc(getDb(), 'payDevices', deviceId), {
          active: false,
          keyHash: rotatedHash,
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payDevices/${deviceId}`);
      }
    },
    [activeUser, isAutoTest]
  );

  // ─── Coupon Preview & Server-Side Subscription / Add-on Checkout ──────
  const lookupCouponForPreview = useCallback(
    async (rawCode: string): Promise<PayCouponDoc | null> => {
      const code = rawCode.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return null;
      if (isAutoTest) {
        return coupons.find((c) => c.code === code) || null;
      }
      try {
        const snap = await getDoc(doc(getDb(), 'payCoupons', code));
        if (!snap.exists()) return null;
        return mapCoupon(snap.id, snap.data());
      } catch {
        return null;
      }
    },
    [isAutoTest, coupons]
  );

  const initiateSubscriptionCheckout = useCallback(
    async (input: {
      itemType: 'plan' | 'addon';
      planId?: string;
      billingCycle?: 'monthly' | 'yearly';
      addonId?: string;
      method?: WalletMethod | null;
      couponCode?: string;
    }): Promise<{ sessionId: string; paymentPath: string }> => {
      if (!account) throw new Error('সাইন ইন করুন।');
      if (input.itemType === 'plan') {
        const plan = plans.find((p) => p.id === input.planId);
        if (!plan || plan.archived) {
          throw new Error('এই প্ল্যানটি আর্কাইভ করা হয়েছে বা উপলব্ধ নয়।');
        }
        const price =
          input.billingCycle === 'yearly' ? plan.priceYearly || 0 : plan.priceMonthly || 0;
        if (price <= 0) {
          throw new Error('এই প্ল্যানের দাম এখনো সেট করা হয়নি — মালিকের সাথে যোগাযোগ করুন।');
        }
      } else {
        const addon = addons.find((a) => a.id === input.addonId && a.active);
        if (!addon || addon.price <= 0) {
          throw new Error('এই অ্যাড-অন প্যাকটির দাম এখনো সেট করা হয়নি।');
        }
      }

      const workerBase = normalizeWorkerBaseUrl(platformConfig.workerBaseUrl);
      if (!workerBase) {
        throw new Error(
          'প্ল্যাটফর্মের Cloudflare Worker URL এখনো সেট করা হয়নি। চূড়ান্ত মূল্য ও কুপন যাচাই Worker-এর মাধ্যমে সম্পন্ন হয়।'
        );
      }
      // Strictly isolate Admin platform subscription checkout to PLATFORM_SUBSCRIPTION_STORE_ID
      const platformSubStoreId = PLATFORM_SUBSCRIPTION_STORE_ID;

      // Send checkout request to Worker so final price & coupon discount are strictly server-authoritative
      const idToken = !isAutoTest && fbUser ? await fbUser.getIdToken() : '';
      const res = await fetch(`${workerBase}/subscription/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          accountId: account.id,
          subscriptionStoreId: platformSubStoreId,
          itemType: input.itemType,
          planId: input.planId || null,
          billingCycle: input.billingCycle || 'monthly',
          addonId: input.addonId || null,
          ...(input.method ? { method: input.method } : {}),
          couponCode: input.couponCode ? input.couponCode.trim().toUpperCase() : null,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        sessionId?: string;
        error?: string;
      };
      if (!res.ok || !data.sessionId) {
        throw new Error(
          data.error ||
            `সাবস্ক্রিপশন চেকআউট শুরু করা যায়নি (HTTP ${res.status})। Worker-এ /subscription/checkout এন্ডপয়েন্ট সক্রিয় আছে কিনা যাচাই করুন।`
        );
      }

      const paymentPath = `/pay/${encodeURIComponent(data.sessionId)}`;
      return { sessionId: data.sessionId, paymentPath };
    },
    [account, plans, addons, platformConfig.workerBaseUrl, isAutoTest, fbUser]
  );

  // ─── Super Admin & Staff Mutations (Every action writes payActivity) ────
  const getAdminActorMeta = useCallback(() => {
    if (account?.isSuperAdmin) {
      return {
        actorAccountId: account.id,
        actorEmail: account.email,
        actorName: account.displayName || 'সুপার অ্যাডমিন',
        actorRoleId: 'super_admin',
        actorRoleName: 'সুপার অ্যাডমিন',
      };
    }
    if (currentStaff) {
      return {
        actorAccountId: currentStaff.id,
        actorEmail: currentStaff.email,
        actorName: currentStaff.name,
        actorRoleId: currentStaff.roleId,
        actorRoleName: currentStaff.roleName,
      };
    }
    return {
      actorAccountId: fbUser?.uid || account?.id || 'unknown',
      actorEmail: fbUser?.email || account?.email || '',
      actorName: account?.displayName || fbUser?.displayName || 'অ্যাডমিন',
      actorRoleId: 'unknown',
      actorRoleName: 'অ্যাডমিন',
    };
  }, [account, currentStaff, fbUser]);

  const adminSavePlatformSettings = useCallback(
    async (
      input: {
        workerBaseUrl?: string;
        trialPlanId?: string;
        subscriptionStoreId?: string | null;
        brandLogoUrl?: string;
        brandLogoDataUrl?: string;
        supportWhatsApp?: string;
        supportPhone?: string;
        landing?: LandingPageConfig;
        chatWidget?: ChatWidgetConfig | null;
        claimWaitSeconds?: number;
      },
      note: string
    ) => {
      const touchesSystemCore =
        input.workerBaseUrl !== undefined ||
        input.trialPlanId !== undefined ||
        input.subscriptionStoreId !== undefined ||
        input.claimWaitSeconds !== undefined;
      if (touchesSystemCore) {
        if (!account?.isSuperAdmin) {
          throw new Error('শুধুমাত্র সুপার অ্যাডমিন এটি পরিবর্তন করতে পারেন।');
        }
      } else if (!canAdmin('landing', 'edit')) {
        throw new Error('ল্যান্ডিং পেজ ও ব্র্যান্ড সেটিংস সম্পাদনা করার অনুমতি আপনার নেই।');
      }

      const actor = getAdminActorMeta();
      const nextWorker =
        input.workerBaseUrl !== undefined
          ? normalizeWorkerBaseUrl(input.workerBaseUrl).slice(0, 256)
          : platformConfig.workerBaseUrl;
      const nextTrialPlan =
        input.trialPlanId !== undefined ? input.trialPlanId : platformConfig.trialPlanId;
      const nextSubStore = PLATFORM_SUBSCRIPTION_STORE_ID;
      let nextClaimWaitSeconds = normalizeClaimWaitSeconds(platformConfig.claimWaitSeconds);
      if (input.claimWaitSeconds !== undefined) {
        const rawWait = Number(input.claimWaitSeconds);
        if (
          !Number.isInteger(rawWait) ||
          rawWait < MIN_CLAIM_WAIT_SECONDS ||
          rawWait > MAX_CLAIM_WAIT_SECONDS
        ) {
          throw new Error('অপেক্ষার সময় ন্যূনতম ১০ সেকেন্ড এবং সর্বোচ্চ ৩০০ সেকেন্ড হতে হবে।');
        }
        nextClaimWaitSeconds = rawWait;
      }

      const rawBrandUrl =
        input.brandLogoUrl !== undefined
          ? input.brandLogoUrl.trim().slice(0, 512)
          : platformConfig.brandLogoUrl;
      if (rawBrandUrl && !isSafeHttpUrl(rawBrandUrl)) {
        throw new Error('লোগো URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
      }
      const nextBrandDataUrl =
        input.brandLogoDataUrl !== undefined
          ? input.brandLogoDataUrl && isValidLogoDataUrl(input.brandLogoDataUrl)
            ? input.brandLogoDataUrl
            : ''
          : platformConfig.brandLogoDataUrl;
      const nextWhatsApp =
        input.supportWhatsApp !== undefined
          ? input.supportWhatsApp.trim().slice(0, 32)
          : platformConfig.supportWhatsApp;
      const nextPhone =
        input.supportPhone !== undefined
          ? input.supportPhone.trim().slice(0, 32)
          : platformConfig.supportPhone;
      const nextLanding =
        input.landing !== undefined
          ? normalizeLandingConfig(input.landing)
          : platformConfig.landing;
      const nextChatWidget: ChatWidgetConfig | null =
        input.chatWidget !== undefined
          ? input.chatWidget
            ? {
                provider: input.chatWidget.provider,
                embedCode: String(input.chatWidget.embedCode || '').slice(0, 12_000),
                updatedAtMs:
                  typeof input.chatWidget.updatedAtMs === 'number' &&
                  Number.isFinite(input.chatWidget.updatedAtMs)
                    ? Math.trunc(input.chatWidget.updatedAtMs)
                    : Date.now(),
              }
            : null
          : platformConfig.chatWidget;

      if (touchesSystemCore) {
        cacheWorkerConfigLocally(nextWorker, selectedStore?.name || '');
      }
      const actId = generateDocId('act');
      const cleanNote = note.trim().slice(0, 300) || 'প্ল্যাটফর্ম সেটিংস আপডেট';
      const detail = touchesSystemCore
        ? `Platform config updated (trialPlan=${nextTrialPlan || 'none'}, subStore=${nextSubStore || 'none'})`
        : cleanNote;

      if (isAutoTest) {
        setPlatformConfig((prev) => ({
          ...prev,
          workerBaseUrl: nextWorker,
          trialPlanId: nextTrialPlan,
          subscriptionStoreId: nextSubStore,
          brandLogoUrl: rawBrandUrl,
          brandLogoDataUrl: nextBrandDataUrl,
          supportWhatsApp: nextWhatsApp,
          supportPhone: nextPhone,
          landing: nextLanding,
          chatWidget: nextChatWidget,
          claimWaitSeconds: nextClaimWaitSeconds,
          updatedAtMs: Date.now(),
        }));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'update_platform_config',
            targetType: 'platform',
            targetId: 'config',
            detail: detail.slice(0, 400),
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        const configPayload: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (touchesSystemCore || account?.isSuperAdmin) {
          configPayload.workerBaseUrl = nextWorker;
          configPayload.migratedFromSettingsMain = platformConfig.migratedFromSettingsMain;
          configPayload.migratedStoreId = platformConfig.migratedStoreId;
          configPayload.trialPlanId = nextTrialPlan;
          configPayload.subscriptionStoreId = nextSubStore;
          configPayload.plansSeeded = true;
          configPayload.claimWaitSeconds = nextClaimWaitSeconds;
        }
        if (input.brandLogoUrl !== undefined || touchesSystemCore) {
          configPayload.brandLogoUrl = rawBrandUrl;
        }
        if (input.brandLogoDataUrl !== undefined || touchesSystemCore) {
          configPayload.brandLogoDataUrl = nextBrandDataUrl;
        }
        if (input.supportWhatsApp !== undefined || touchesSystemCore) {
          configPayload.supportWhatsApp = nextWhatsApp;
        }
        if (input.supportPhone !== undefined || touchesSystemCore) {
          configPayload.supportPhone = nextPhone;
        }
        if (input.landing !== undefined || touchesSystemCore) {
          configPayload.landing = nextLanding;
        }
        if (input.chatWidget !== undefined) {
          configPayload.chatWidget = nextChatWidget;
        }
        batch.set(doc(getDb(), 'payPlatform', 'config'), configPayload, { merge: true });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'update_platform_config',
          targetType: 'platform',
          targetId: 'config',
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setPlatformConfig((prev) => ({
          ...prev,
          workerBaseUrl: nextWorker,
          trialPlanId: nextTrialPlan,
          subscriptionStoreId: nextSubStore,
          brandLogoUrl: rawBrandUrl,
          brandLogoDataUrl: nextBrandDataUrl,
          supportWhatsApp: nextWhatsApp,
          supportPhone: nextPhone,
          landing: nextLanding,
          chatWidget: nextChatWidget,
          claimWaitSeconds: nextClaimWaitSeconds,
          updatedAtMs: Date.now(),
        }));
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, 'payPlatform/config');
      }
    },
    [account, canAdmin, getAdminActorMeta, platformConfig, selectedStore, isAutoTest]
  );

  const adminSaveChatWidgetConfig = useCallback(
    async (input: { provider: ChatWidgetProvider; embedCode: string }) => {
      if (!canAdmin('landing', 'edit')) {
        throw new Error('চ্যাট উইজেট পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      const provider: ChatWidgetProvider =
        input.provider === 'xadik' || input.provider === 'custom' ? input.provider : 'none';
      const trimmedCode = provider === 'none' ? '' : String(input.embedCode || '').trim();
      if (provider === 'custom' && !trimmedCode) {
        throw new Error('অন্য সার্ভিস নির্বাচন করলে এম্বেড কোড খালি রাখা যাবে না।');
      }
      if (trimmedCode.length > 12_000) {
        throw new Error('এম্বেড কোড সর্বোচ্চ ১২,০০০ অক্ষরের মধ্যে হতে হবে।');
      }
      const nextWidget: ChatWidgetConfig = {
        provider,
        embedCode: trimmedCode,
        updatedAtMs: Date.now(),
      };
      const note =
        provider === 'none'
          ? 'পাবলিক সাইটের চ্যাট উইজেট বন্ধ করা হয়েছে'
          : provider === 'xadik' && !trimmedCode
            ? 'পাবলিক সাইটের চ্যাট উইজেট: PayVerify সহায়ক (বিল্ট-ইন) চালু করা হয়েছে'
            : `পাবলিক সাইটের চ্যাট উইজেট আপডেট (${provider === 'xadik' ? 'PayVerify সহায়ক' : 'কাস্টম সার্ভিস'})`;
      await adminSavePlatformSettings({ chatWidget: nextWidget }, note);
    },
    [canAdmin, adminSavePlatformSettings]
  );

  const adminSaveWorkerBaseUrl = useCallback(
    async (rawUrl: string, note = 'প্ল্যাটফর্ম Worker URL আপডেট') => {
      await adminSavePlatformSettings({ workerBaseUrl: rawUrl }, note);
    },
    [adminSavePlatformSettings]
  );

  const adminUpdateAccount = useCallback(
    async (
      targetAccountId: string,
      updates: {
        planStatus?: PlanStatus;
        planId?: string | null;
        paidUntilMs?: number | null;
        dailySessionCap?: number;
        dailySessionCapOverride?: number | null;
        storeLimitOverride?: number | null;
      },
      detail: string,
      note: string
    ) => {
      if (!canAdmin('merchants', 'edit')) {
        throw new Error('মার্চেন্ট অ্যাকাউন্ট সম্পাদনার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const targetAcc = allAccounts.find((a) => a.id === targetAccountId);
      if (targetAcc?.isSuperAdmin) {
        throw new Error('সুপার অ্যাডমিনের অ্যাকাউন্ট পরিবর্তন করা যাবে না।');
      }
      const cleanNote = sanitizeActivityNote(note, {
        action: 'update_account',
        targetType: 'account',
        detail,
      });
      if (!note.trim()) throw new Error('অ্যাক্টিভিটি নোট লেখা বাধ্যতামূলক।');

      const normalizedDailyCapOverride =
        updates.dailySessionCapOverride !== undefined
          ? normalizeLimitOverride(updates.dailySessionCapOverride)
          : undefined;
      const normalizedStoreLimitOverride =
        updates.storeLimitOverride !== undefined
          ? normalizeLimitOverride(updates.storeLimitOverride)
          : undefined;

      const patch: Record<string, unknown> = {};
      if (updates.planStatus) patch.planStatus = updates.planStatus;
      if (updates.planId !== undefined) patch.planId = updates.planId;
      if (updates.paidUntilMs !== undefined) {
        patch.paidUntil =
          updates.paidUntilMs === null ? null : Timestamp.fromMillis(updates.paidUntilMs);
      }
      if (updates.dailySessionCap !== undefined) {
        patch.dailySessionCap = Math.min(1_000_000, Math.max(0, Math.trunc(updates.dailySessionCap)));
      }
      if (normalizedDailyCapOverride !== undefined) {
        patch.dailySessionCapOverride =
          normalizedDailyCapOverride === null
            ? null
            : Math.min(1_000_000, normalizedDailyCapOverride);
      }
      if (normalizedStoreLimitOverride !== undefined) {
        patch.storeLimitOverride =
          normalizedStoreLimitOverride === null
            ? null
            : Math.min(10_000, normalizedStoreLimitOverride);
      }

      const actId = generateDocId('act');
      const cleanDetail = sanitizeActivityText(detail).slice(0, 400);

      if (isAutoTest) {
        const applyAcc = (a: PayAccountDoc): PayAccountDoc =>
          a.id === targetAccountId
            ? {
                ...a,
                planStatus: updates.planStatus ?? a.planStatus,
                planId: updates.planId !== undefined ? updates.planId : a.planId,
                paidUntilMs:
                  updates.paidUntilMs !== undefined ? updates.paidUntilMs : a.paidUntilMs,
                dailySessionCap: updates.dailySessionCap ?? a.dailySessionCap,
                dailySessionCapOverride:
                  normalizedDailyCapOverride !== undefined
                    ? normalizedDailyCapOverride
                    : a.dailySessionCapOverride,
                storeLimitOverride:
                  normalizedStoreLimitOverride !== undefined
                    ? normalizedStoreLimitOverride
                    : a.storeLimitOverride,
              }
            : a;
        setAllAccounts((prev) => prev.map(applyAcc));
        setAccount((prev) => (prev ? applyAcc(prev) : prev));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: targetAccountId,
            type: 'admin_action',
            action: 'update_account',
            targetType: 'account',
            targetId: targetAccountId,
            detail: cleanDetail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payAccounts', targetAccountId), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: targetAccountId,
          type: 'admin_action',
          action: 'update_account',
          targetType: 'account',
          targetId: targetAccountId,
          detail: cleanDetail,
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payAccounts/${targetAccountId}`);
      }
    },
    [canAdmin, getAdminActorMeta, allAccounts, isAutoTest]
  );

  const adminDeleteMerchantAccount = useCallback(
    async (targetAccountId: string, note: string) => {
      if (!canAdmin('merchants', 'delete')) {
        throw new Error('মার্চেন্ট অ্যাকাউন্ট মোছার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const targetAcc = allAccounts.find((a) => a.id === targetAccountId);
      if (!targetAcc) throw new Error('অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');
      if (targetAcc.isSuperAdmin) {
        throw new Error('সুপার অ্যাডমিনের অ্যাকাউন্ট মোছা যাবে না।');
      }
      const cleanNote = note.trim().slice(0, 300) || `মার্চেন্ট মুছে ফেলা হয়েছে: ${targetAcc.email}`;
      const actId = generateDocId('act');
      const detail = `মার্চেন্ট অ্যাকাউন্ট মুছে ফেলা হয়েছে: ${targetAcc.email}`;

      if (isAutoTest) {
        setAllAccounts((prev) => prev.filter((a) => a.id !== targetAccountId));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: targetAccountId,
            type: 'admin_action',
            action: 'delete_account',
            targetType: 'account',
            targetId: targetAccountId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'payAccounts', targetAccountId));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: targetAccountId,
          type: 'admin_action',
          action: 'delete_account',
          targetType: 'account',
          targetId: targetAccountId,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `payAccounts/${targetAccountId}`);
      }
    },
    [canAdmin, getAdminActorMeta, allAccounts, isAutoTest]
  );

  const adminSetStoreSuspended = useCallback(
    async (storeId: string, suspended: boolean) => {
      if (!canAdmin('stores', 'edit') && !canAdmin('merchants', 'edit')) {
        throw new Error('স্টোরের স্ট্যাটাস পরিবর্তনের অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const store =
        allStores.find((s) => s.id === storeId) ||
        ownedStores.find((s) => s.id === storeId) ||
        sharedStores.find((s) => s.id === storeId);
      if (!store) throw new Error('স্টোরটি খুঁজে পাওয়া যায়নি।');
      if (isPlatformOwnedStore(store)) {
        throw new Error('প্ল্যাটফর্ম স্টোর স্থগিত বা পরিবর্তন করা যাবে না।');
      }

      const actId = generateDocId('act');
      const nowMs = Date.now();
      const auditEntry = buildStoreSuspensionAuditEntry({
        actId,
        actor,
        store,
        suspended,
        nowMs,
      });

      const nextStatus = suspended ? 'suspended' : 'active';
      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId ? { ...s, suspended, status: nextStatus } : s;

      if (isAutoTest) {
        setAllStores((prev) => prev.map(applyLocal));
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setActivityLog((prev) => [auditEntry, ...prev]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payStores', storeId), {
          suspended,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: store.accountId,
          type: 'admin_action',
          action: auditEntry.action,
          targetType: 'store',
          targetId: storeId,
          detail: auditEntry.detail,
          note: auditEntry.note,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setAllStores((prev) => prev.map(applyLocal));
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setActivityLog((prev) => [auditEntry, ...prev.filter((a) => a.id !== auditEntry.id)]);
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [canAdmin, getAdminActorMeta, allStores, ownedStores, sharedStores, isAutoTest]
  );

  const adminRepairStoreOwnership = useCallback(
    async (storeId: string, targetAccountId: string) => {
      if (!account?.isSuperAdmin) {
        throw new Error('স্টোরের মালিকানা মেরামত করার অনুমতি শুধুমাত্র সুপার অ্যাডমিনের।');
      }
      const actor = getAdminActorMeta();
      if (!actor) throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি।');
      if (storeId === PLATFORM_SUBSCRIPTION_STORE_ID) {
        throw new Error('প্ল্যাটফর্ম স্টোরের মালিকানা পরিবর্তন করা যাবে না।');
      }
      const store = allStores.find((s) => s.id === storeId);
      if (!store) throw new Error('স্টোরটি খুঁজে পাওয়া যায়নি।');
      const targetAccount = allAccounts.find((a) => a.id === targetAccountId);
      if (!targetAccount) throw new Error('লক্ষ্য মার্চেন্ট অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');

      const repairPatch = buildStoreOwnershipRepairPatch(store, targetAccount);
      const actId = generateDocId('act');
      const nowMs = Date.now();
      const detail = sanitizeActivityText(
        `স্টোর "${store.name}" (${store.id}) এর মালিকানা মেরামত: ${store.rawAccountId || store.accountId || 'ফাঁকা'} → ${repairPatch.accountId} (${repairPatch.ownerEmail})`
      );
      const note = 'মালিকানা অডিট ও ব্যাকফিল';
      const auditEntry: PayActivityDoc = {
        id: actId,
        ...actor,
        accountId: repairPatch.accountId,
        type: 'admin_action',
        action: 'repair_store_ownership',
        targetType: 'store',
        targetId: storeId,
        detail,
        note,
        createdAtMs: nowMs,
      };

      const applyLocal = (s: PayStoreDoc): PayStoreDoc =>
        s.id === storeId
          ? {
              ...s,
              accountId: repairPatch.accountId,
              ownerUid: repairPatch.ownerUid,
              ownerEmail: repairPatch.ownerEmail,
              rawAccountId: repairPatch.accountId,
              rawType: repairPatch.type,
              type: repairPatch.type,
            }
          : s;

      if (isAutoTest) {
        setAllStores((prev) => prev.map(applyLocal));
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setActivityLog((prev) => [auditEntry, ...prev]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payStores', storeId), {
          ...repairPatch,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: repairPatch.accountId,
          type: 'admin_action',
          action: 'repair_store_ownership',
          targetType: 'store',
          targetId: storeId,
          detail,
          note,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setAllStores((prev) => prev.map(applyLocal));
        setOwnedStores((prev) => prev.map(applyLocal));
        setSharedStores((prev) => prev.map(applyLocal));
        setActivityLog((prev) => [auditEntry, ...prev.filter((a) => a.id !== auditEntry.id)]);
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payStores/${storeId}`);
      }
    },
    [account?.isSuperAdmin, getAdminActorMeta, allStores, allAccounts, isAutoTest]
  );

  // ─── Super Admin & Staff Plan / Add-on / Coupon / Changelog CRUD ──────
  const adminSavePlan = useCallback(
    async (draft: PlanDraftInput, existingPlanId?: string, note?: string): Promise<PayPlanDoc> => {
      const isEdit = Boolean(existingPlanId);
      if (!canAdmin('plans', isEdit ? 'edit' : 'create')) {
        throw new Error(
          isEdit
            ? 'প্ল্যান সম্পাদনা করার অনুমতি আপনার নেই।'
            : 'নতুন প্ল্যান তৈরি করার অনুমতি আপনার নেই।'
        );
      }

      // Prompt 63 Defect 2: Deduplicate concurrent saves for the same planId so a rapid
      // double-click or double-trigger never writes two identical payActivity rows.
      const dedupeKey = existingPlanId ? `edit:${existingPlanId}` : null;
      if (dedupeKey) {
        const existingInflight = planSaveInflightRef.current.get(dedupeKey);
        if (existingInflight) {
          return existingInflight;
        }
      }

      const runSave = async (): Promise<PayPlanDoc> => {
        const actor = getAdminActorMeta();
        const name = draft.name.trim().slice(0, 80);
        if (!name) throw new Error('প্ল্যানের নাম লিখুন।');

        const id = existingPlanId || generateDocId('plan');
        const customPerks = draft.customPerks
          .map((l) => l.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 20);
        const cleanPlan: PayPlanDoc = {
          id,
          name,
          priceMonthly: draft.priceMonthly ? Math.max(0, Math.trunc(draft.priceMonthly)) : 0,
          priceYearly: draft.priceYearly ? Math.max(0, Math.trunc(draft.priceYearly)) : 0,
          storeLimit: Math.max(0, Math.trunc(draft.storeLimit)),
          dailySessionCap: Math.max(0, Math.trunc(draft.dailySessionCap)),
          deviceLimit: Math.max(0, Math.trunc(draft.deviceLimit)),
          features: {
            rotation: Boolean(draft.features.rotation),
            branding: Boolean(draft.features.branding),
            embedded: Boolean(draft.features.embedded),
            apiAccess: Boolean(draft.features.apiAccess),
            woocommerce: Boolean(draft.features.woocommerce),
            analytics: Boolean(draft.features.analytics),
            csvExport: Boolean(draft.features.csvExport),
            manualMatch: Boolean(draft.features.manualMatch),
            members: Math.min(100, Math.max(0, Math.trunc(draft.features.members))),
          },
          customPerks,
          visibleOnMarketing: Boolean(draft.visibleOnMarketing),
          highlight: Boolean(draft.highlight),
          archived: Boolean(draft.archived),
          sortOrder: Math.max(0, Math.trunc(draft.sortOrder)),
          createdAtMs:
            (existingPlanId ? plans.find((p) => p.id === existingPlanId)?.createdAtMs : null) ??
            Date.now(),
        };

        const actId = generateDocId('act');
        const cleanNote = sanitizeActivityNote(
          note || (isEdit ? `প্ল্যান আপডেট: ${name}` : `নতুন প্ল্যান তৈরি: ${name}`),
          { action: isEdit ? 'update_plan' : 'create_plan', targetType: 'plan' }
        );
        const detail = sanitizeActivityText(
          `${name} (স্টোর: ${cleanPlan.storeLimit}, ডিভাইস: ${cleanPlan.deviceLimit}, দৈনিক সেশন: ${cleanPlan.dailySessionCap})`
        ).slice(0, 400);

        const applyLocalPlanSave = () => {
          setPlans((prev) => {
            const updated = isEdit
              ? prev.map((p) => {
                  if (p.id === id) return cleanPlan;
                  return cleanPlan.highlight ? { ...p, highlight: false } : p;
                })
              : [
                  ...(cleanPlan.highlight ? prev.map((p) => ({ ...p, highlight: false })) : prev),
                  cleanPlan,
                ];
            return updated.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs);
          });
        };

        if (isAutoTest) {
          applyLocalPlanSave();
          setActivityLog((prev) => [
            {
              id: actId,
              ...actor,
              type: 'plan_change',
              action: isEdit ? 'update_plan' : 'create_plan',
              targetType: 'plan',
              targetId: id,
              detail,
              note: cleanNote,
              createdAtMs: Date.now(),
            },
            ...prev.filter((a) => a.id !== actId),
          ]);
          return cleanPlan;
        }

        try {
          const batch = writeBatch(getDb());
          if (cleanPlan.highlight) {
            for (const other of plans) {
              if (other.id !== id && other.highlight) {
                batch.update(doc(getDb(), 'payPlans', other.id), {
                  highlight: false,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
          const payload = {
            name: cleanPlan.name,
            priceMonthly: cleanPlan.priceMonthly ?? 0,
            priceYearly: cleanPlan.priceYearly ?? 0,
            storeLimit: cleanPlan.storeLimit,
            dailySessionCap: cleanPlan.dailySessionCap,
            deviceLimit: cleanPlan.deviceLimit,
            features: cleanPlan.features,
            customPerks: cleanPlan.customPerks,
            visibleOnMarketing: cleanPlan.visibleOnMarketing,
            highlight: cleanPlan.highlight,
            archived: cleanPlan.archived,
            sortOrder: cleanPlan.sortOrder,
            updatedAt: serverTimestamp(),
          };
          if (isEdit) {
            batch.update(doc(getDb(), 'payPlans', id), payload);
          } else {
            batch.set(doc(getDb(), 'payPlans', id), {
              ...payload,
              createdAt: serverTimestamp(),
            });
          }
          batch.set(doc(getDb(), 'payActivity', actId), {
            ...actor,
            type: 'plan_change',
            action: isEdit ? 'update_plan' : 'create_plan',
            targetType: 'plan',
            targetId: id,
            detail,
            note: cleanNote,
            createdAt: serverTimestamp(),
          });
          await batch.commit();
          applyLocalPlanSave();
        } catch (err) {
          reportFirestoreError(err, OperationType.WRITE, `payPlans/${id}`);
        }
        return cleanPlan;
      };

      const promise = runSave();
      if (dedupeKey) {
        planSaveInflightRef.current.set(dedupeKey, promise);
        promise.finally(() => {
          if (planSaveInflightRef.current.get(dedupeKey) === promise) {
            planSaveInflightRef.current.delete(dedupeKey);
          }
        });
      }
      return promise;
    },
    [canAdmin, getAdminActorMeta, plans, isAutoTest]
  );

  // Single atomic batch for plan reorder -> writes exactly ONE payActivity row
  const adminReorderPlans = useCallback(
    async (
      firstPlanId: string,
      firstSortOrder: number,
      secondPlanId: string,
      secondSortOrder: number
    ): Promise<void> => {
      if (!canAdmin('plans', 'edit')) {
        throw new Error('প্ল্যানের ক্রম পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const first = plans.find((p) => p.id === firstPlanId);
      const second = plans.find((p) => p.id === secondPlanId);
      if (!first || !second) return;

      const cleanFirstOrder = Math.max(0, Math.trunc(firstSortOrder));
      const cleanSecondOrder = Math.max(0, Math.trunc(secondSortOrder));
      const actId = generateDocId('act');
      const detail = `${first.name} ↔ ${second.name}`;
      const cleanNote = 'প্ল্যানের ক্রম পরিবর্তন';

      const applyLocal = () => {
        setPlans((prev) =>
          prev
            .map((p) => {
              if (p.id === firstPlanId) return { ...p, sortOrder: cleanFirstOrder };
              if (p.id === secondPlanId) return { ...p, sortOrder: cleanSecondOrder };
              return p;
            })
            .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs)
        );
      };

      if (isAutoTest) {
        applyLocal();
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'plan_change',
            action: 'reorder_plan',
            targetType: 'plan',
            targetId: firstPlanId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev.filter((a) => a.id !== actId),
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payPlans', firstPlanId), {
          sortOrder: cleanFirstOrder,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(getDb(), 'payPlans', secondPlanId), {
          sortOrder: cleanSecondOrder,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'plan_change',
          action: 'reorder_plan',
          targetType: 'plan',
          targetId: firstPlanId,
          detail,
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        applyLocal();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `payPlans/${firstPlanId}`);
      }
    },
    [canAdmin, getAdminActorMeta, plans, isAutoTest]
  );

  const adminArchivePlan = useCallback(
    async (planId: string, archived: boolean, note?: string) => {
      if (!canAdmin('plans', 'edit') && !canAdmin('plans', 'delete')) {
        throw new Error('প্ল্যান আর্কাইভ বা পরিবর্তন করার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = plans.find((p) => p.id === planId);
      if (!target) throw new Error('প্ল্যানটি পাওয়া যায়নি।');
      const actId = generateDocId('act');
      const cleanNote = (
        note || (archived ? `${target.name} আর্কাইভ করা হয়েছে` : `${target.name} পুনঃসক্রিয় করা হয়েছে`)
      )
        .trim()
        .slice(0, 300);
      const detail = `${target.name}: archived → ${archived}`;

      const applyLocalArchive = () => {
        setPlans((prev) =>
          prev.map((p) =>
            p.id === planId
              ? { ...p, archived, visibleOnMarketing: archived ? false : p.visibleOnMarketing }
              : p
          )
        );
      };

      if (isAutoTest) {
        applyLocalArchive();
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'plan_change',
            action: archived ? 'archive_plan' : 'unarchive_plan',
            targetType: 'plan',
            targetId: planId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payPlans', planId), {
          archived,
          visibleOnMarketing: archived ? false : target.visibleOnMarketing,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'plan_change',
          action: archived ? 'archive_plan' : 'unarchive_plan',
          targetType: 'plan',
          targetId: planId,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        applyLocalArchive();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payPlans/${planId}`);
      }
    },
    [canAdmin, getAdminActorMeta, plans, isAutoTest]
  );

  const adminDeletePlan = useCallback(
    async (planId: string, note?: string) => {
      if (!canAdmin('plans', 'delete')) {
        throw new Error('প্ল্যান আর্কাইভ বা সরানোর অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = plans.find((p) => p.id === planId);
      if (!target) throw new Error('প্ল্যানটি পাওয়া যায়নি।');
      if (platformConfig.trialPlanId === planId) {
        throw new Error('বর্তমানে এটি ডিফল্ট ট্রায়াল প্ল্যান হিসেবে সেট আছে — আগে অন্য ট্রায়াল প্ল্যান নির্বাচন করুন।');
      }
      const actId = generateDocId('act');
      const cleanNote = (note || `প্ল্যান আর্কাইভ ও তালিকা থেকে সরানো হয়েছে: ${target.name}`)
        .trim()
        .slice(0, 300);
      const detail = `প্ল্যান আর্কাইভ ও তালিকা থেকে সরানো হয়েছে: ${target.name}`;

      const applyLocalArchive = () =>
        setPlans((prev) =>
          prev.map((p) =>
            p.id === planId
              ? { ...p, archived: true, visibleOnMarketing: false, highlight: false }
              : p
          )
        );

      if (isAutoTest) {
        applyLocalArchive();
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'plan_change',
            action: 'archive_plan',
            targetType: 'plan',
            targetId: planId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payPlans', planId), {
          archived: true,
          visibleOnMarketing: false,
          highlight: false,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'plan_change',
          action: 'archive_plan',
          targetType: 'plan',
          targetId: planId,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        applyLocalArchive();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payPlans/${planId}`);
      }
    },
    [canAdmin, getAdminActorMeta, plans, platformConfig.trialPlanId, isAutoTest]
  );

  const adminSaveAddon = useCallback(
    async (draft: AddonDraftInput, existingAddonId?: string, note?: string): Promise<PayAddonDoc> => {
      if (!account?.isSuperAdmin) throw new Error('শুধুমাত্র সুপার অ্যাডমিনের অনুমতি রয়েছে।');
      const actor = getAdminActorMeta();
      const name = draft.name.trim().slice(0, 80);
      if (!name) throw new Error('অ্যাড-অন প্যাকের নাম লিখুন।');

      const id = existingAddonId || generateDocId('addon');
      const isEdit = Boolean(existingAddonId);
      const cleanAddon: PayAddonDoc = {
        id,
        name,
        kind: draft.kind,
        amount: Math.max(1, Math.trunc(draft.amount)),
        price: Math.max(0, Math.trunc(draft.price)),
        active: Boolean(draft.active),
        sortOrder: Math.max(0, Math.trunc(draft.sortOrder)),
        createdAtMs:
          (existingAddonId ? addons.find((a) => a.id === existingAddonId)?.createdAtMs : null) ??
          Date.now(),
      };
      const actId = generateDocId('act');
      const cleanNote = (note || `অ্যাড-অন সংরক্ষণ: ${name}`).trim().slice(0, 300);
      const detail = `${name} (${cleanAddon.kind} ${cleanAddon.amount}, ৳${cleanAddon.price})`;

      if (isAutoTest) {
        setAddons((prev) =>
          (isEdit ? prev.map((a) => (a.id === id ? cleanAddon : a)) : [...prev, cleanAddon]).sort(
            (a, b) => a.sortOrder - b.sortOrder
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: isEdit ? 'update_addon' : 'create_addon',
            targetType: 'addon',
            targetId: id,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return cleanAddon;
      }

      try {
        const batch = writeBatch(getDb());
        const payload = {
          name: cleanAddon.name,
          kind: cleanAddon.kind,
          amount: cleanAddon.amount,
          price: cleanAddon.price,
          active: cleanAddon.active,
          sortOrder: cleanAddon.sortOrder,
          updatedAt: serverTimestamp(),
        };
        if (isEdit) {
          batch.update(doc(getDb(), 'payAddons', id), payload);
        } else {
          batch.set(doc(getDb(), 'payAddons', id), { ...payload, createdAt: serverTimestamp() });
        }
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: isEdit ? 'update_addon' : 'create_addon',
          targetType: 'addon',
          targetId: id,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `payAddons/${id}`);
      }
      return cleanAddon;
    },
    [account, getAdminActorMeta, addons, isAutoTest]
  );

  const adminSaveCoupon = useCallback(
    async (
      draft: CouponDraftInput,
      existingCouponId?: string,
      note?: string
    ): Promise<PayCouponDoc> => {
      if (!account?.isSuperAdmin) throw new Error('শুধুমাত্র সুপার অ্যাডমিনের অনুমতি রয়েছে।');
      const actor = getAdminActorMeta();
      const code = draft.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
        throw new Error('কুপন কোড ৩–৩২ অক্ষরের ইংরেজি অক্ষর, সংখ্যা, _ বা - হতে হবে।');
      }

      const id = existingCouponId || code;
      const isEdit = Boolean(existingCouponId);
      const existing = coupons.find((c) => c.id === id);
      const cleanCoupon: PayCouponDoc = {
        id,
        code: existing ? existing.code : code,
        percentOff: Math.min(100, Math.max(1, Math.trunc(draft.percentOff))),
        expiresAtMs: draft.expiresAtMs,
        maxUses: Math.max(0, Math.trunc(draft.maxUses)),
        planId: draft.planId || null,
        usedCount: existing?.usedCount ?? 0,
        active: Boolean(draft.active),
        createdAtMs: existing?.createdAtMs ?? Date.now(),
      };
      const actId = generateDocId('act');
      const cleanNote = (note || `কুপন সংরক্ষণ: ${cleanCoupon.code}`).trim().slice(0, 300);
      const detail = `${cleanCoupon.code} (${cleanCoupon.percentOff}% ছাড়)`;

      if (isAutoTest) {
        setCoupons((prev) =>
          isEdit ? prev.map((c) => (c.id === id ? cleanCoupon : c)) : [cleanCoupon, ...prev]
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: isEdit ? 'update_coupon' : 'create_coupon',
            targetType: 'coupon',
            targetId: id,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return cleanCoupon;
      }

      try {
        const batch = writeBatch(getDb());
        const payload = {
          percentOff: cleanCoupon.percentOff,
          expiresAt:
            cleanCoupon.expiresAtMs !== null
              ? Timestamp.fromMillis(cleanCoupon.expiresAtMs)
              : null,
          maxUses: cleanCoupon.maxUses,
          planId: cleanCoupon.planId,
          usedCount: cleanCoupon.usedCount,
          active: cleanCoupon.active,
          updatedAt: serverTimestamp(),
        };
        if (isEdit) {
          batch.update(doc(getDb(), 'payCoupons', id), payload);
        } else {
          batch.set(doc(getDb(), 'payCoupons', id), {
            code: cleanCoupon.code,
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: isEdit ? 'update_coupon' : 'create_coupon',
          targetType: 'coupon',
          targetId: id,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `payCoupons/${id}`);
      }
      return cleanCoupon;
    },
    [account, getAdminActorMeta, coupons, isAutoTest]
  );

  const adminToggleCouponActive = useCallback(
    async (couponId: string, active: boolean) => {
      if (!account?.isSuperAdmin) throw new Error('শুধুমাত্র সুপার অ্যাডমিনের অনুমতি রয়েছে।');
      const target = coupons.find((c) => c.id === couponId);
      if (!target) throw new Error('কুপনটি খুঁজে পাওয়া যায়নি।');
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `${target.code}: ${active ? 'চালু করা হয়েছে' : 'বন্ধ করা হয়েছে'}`;
      const cleanNote = detail;

      if (isAutoTest) {
        setCoupons((prev) => prev.map((c) => (c.id === couponId ? { ...c, active } : c)));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: active ? 'enable_coupon' : 'disable_coupon',
            targetType: 'coupon',
            targetId: couponId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'payCoupons', couponId), {
          active,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: active ? 'enable_coupon' : 'disable_coupon',
          targetType: 'coupon',
          targetId: couponId,
          detail: detail.slice(0, 400),
          note: cleanNote.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `payCoupons/${couponId}`);
      }
    },
    [account, coupons, getAdminActorMeta, isAutoTest]
  );

  const adminDeleteCoupon = useCallback(
    async (couponId: string) => {
      if (!account?.isSuperAdmin) throw new Error('শুধুমাত্র সুপার অ্যাডমিনের অনুমতি রয়েছে।');
      const target = coupons.find((c) => c.id === couponId);
      if (!target) throw new Error('কুপনটি খুঁজে পাওয়া যায়নি।');
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `কুপন মুছে ফেলা হয়েছে: ${target.code}`;

      if (isAutoTest) {
        setCoupons((prev) => prev.filter((c) => c.id !== couponId));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'delete_coupon',
            targetType: 'coupon',
            targetId: couponId,
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'payCoupons', couponId));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'delete_coupon',
          targetType: 'coupon',
          targetId: couponId,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `payCoupons/${couponId}`);
      }
    },
    [account, coupons, getAdminActorMeta, isAutoTest]
  );

  const adminSaveChangelog = useCallback(
    async (
      draft: { title: string; body: string; date: string },
      existingEntryId?: string
    ): Promise<PayChangelogDoc> => {
      const isEdit = Boolean(existingEntryId);
      if (!canAdmin('changelog', isEdit ? 'edit' : 'create')) {
        throw new Error(
          isEdit
            ? 'নতুন কি এসেছে তালিকা সম্পাদনা করার অনুমতি আপনার নেই।'
            : 'নতুন কি এসেছে এন্ট্রি যোগ করার অনুমতি আপনার নেই।'
        );
      }
      const title = draft.title.trim().slice(0, 120);
      const body = draft.body.trim().slice(0, 600);
      const date = draft.date.trim().slice(0, 40);
      if (!title || !body || !date) {
        throw new Error('শিরোনাম, বিবরণ এবং তারিখ পূরণ করুন।');
      }
      const id = existingEntryId || generateDocId('chg');
      const entry: PayChangelogDoc = {
        id,
        title,
        body,
        date,
        createdAtMs:
          (existingEntryId ? changelog.find((c) => c.id === existingEntryId)?.createdAtMs : null) ??
          Date.now(),
      };

      if (isAutoTest) {
        setChangelog((prev) =>
          (isEdit ? prev.map((c) => (c.id === id ? entry : c)) : [entry, ...prev]).sort(
            (a, b) => b.createdAtMs - a.createdAtMs
          )
        );
        return entry;
      }

      try {
        if (isEdit) {
          await updateDoc(doc(getDb(), 'payChangelog', id), {
            title,
            body,
            date,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(getDb(), 'payChangelog', id), {
            title,
            body,
            date,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `payChangelog/${id}`);
      }
      return entry;
    },
    [canAdmin, changelog, isAutoTest]
  );

  const adminDeleteChangelog = useCallback(
    async (entryId: string) => {
      if (!canAdmin('changelog', 'delete')) {
        throw new Error('নতুন কি এসেছে এন্ট্রি মুছে ফেলার অনুমতি আপনার নেই।');
      }
      if (isAutoTest) {
        setChangelog((prev) => prev.filter((c) => c.id !== entryId));
        return;
      }
      try {
        await deleteDoc(doc(getDb(), 'payChangelog', entryId));
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `payChangelog/${entryId}`);
      }
    },
    [canAdmin, isAutoTest]
  );

  const adminSaveAppRelease = useCallback(
    async (draft: AppReleaseDraftInput, existingReleaseId?: string): Promise<AppReleaseDoc> => {
      const isEdit = Boolean(existingReleaseId);
      if (!canAdmin('app_updates', isEdit ? 'edit' : 'create')) {
        throw new Error(
          isEdit
            ? 'APK ভার্সন সম্পাদনা করার অনুমতি আপনার নেই।'
            : 'নতুন APK ভার্সন আপলোড করার অনুমতি আপনার নেই।'
        );
      }
      if (draft.publishNow && !canAdmin('app_updates', 'edit')) {
        throw new Error('APK ভার্সন পাবলিশ করার অনুমতি আপনার নেই (সম্পাদনা সুইচ প্রয়োজন)।');
      }
      const actor = getAdminActorMeta();
      const nameCheck = validateVersionName(draft.versionName);
      if (!nameCheck.valid) {
        throw new Error(nameCheck.errorBn || 'ভার্সন নাম সংখ্যায় হতে হবে (যেমন: 1.0 বা 1.1)।');
      }
      const versionName = nameCheck.normalized;

      const versionCode = Math.trunc(Number(draft.versionCode));
      const livePublishedCode =
        publishedAppRelease?.versionCode ?? platformConfig.latestAppVersionCode ?? 0;
      const codeCheck = validateVersionCode(versionCode, appReleases, existingReleaseId, {
        livePublishedCode,
        publishing: Boolean(draft.publishNow),
      });
      if (!codeCheck.valid) {
        throw new Error(codeCheck.errorBn || 'সঠিক ভার্সন কোড দিন।');
      }

      const rawApkUrl = (draft.apkUrl || '').trim().slice(0, 2000);
      if (isBlobUrl(rawApkUrl)) {
        throw new Error(PERMANENT_HTTPS_URL_ERROR_BN);
      }
      let apkUrl = rawApkUrl;
      if (draft.publishNow) {
        const urlCheck = validatePermanentApkUrl(rawApkUrl);
        if (!urlCheck.valid) {
          throw new Error(urlCheck.errorBn || PERMANENT_HTTPS_URL_ERROR_BN);
        }
        apkUrl = urlCheck.normalized;
      } else if (!apkUrl) {
        throw new Error('স্থায়ী https ডাউনলোড লিংক দিন অথবা APK ফাইল আপলোড করুন।');
      } else {
        const urlCheck = validatePermanentApkUrl(rawApkUrl);
        if (!urlCheck.valid) {
          throw new Error(urlCheck.errorBn || PERMANENT_HTTPS_URL_ERROR_BN);
        }
        apkUrl = urlCheck.normalized;
      }

      const storagePath =
        typeof draft.storagePath === 'string' && draft.storagePath.trim()
          ? draft.storagePath.trim().slice(0, 400)
          : null;
      const fileSize = Math.max(0, Math.trunc(Number(draft.fileSize || 0)));
      const releaseNotes = (draft.releaseNotes || '').trim().slice(0, 4000);
      const mandatory = Boolean(draft.mandatory);
      const published = Boolean(draft.publishNow);

      const id = existingReleaseId || generateDocId('apk');
      const existing = existingReleaseId
        ? appReleases.find((r) => r.id === existingReleaseId)
        : undefined;
      const nowMs = Date.now();
      const publishedAtMs = published ? existing?.publishedAtMs ?? nowMs : null;

      const savedRelease: AppReleaseDoc = {
        id,
        versionName,
        versionCode,
        apkUrl,
        storagePath,
        fileSize,
        releaseNotes,
        mandatory,
        published,
        publishedAtMs,
        downloadCount: existing?.downloadCount ?? 0,
        createdAtMs: existing?.createdAtMs ?? nowMs,
        updatedAtMs: nowMs,
      };

      // Compute the resulting shared `payPlatform/config` app-update fields
      const remainingValidPublished = !published
        ? pickLatestPublishedRelease(appReleases.filter((r) => r.id !== id))
        : null;
      const shouldUpdateSharedConfig = published || Boolean(existing?.published);
      const nextLiveForSharedConfig = published ? savedRelease : remainingValidPublished;
      const sharedConfigPatch = buildSharedAppUpdateConfigPatch(nextLiveForSharedConfig);

      const actId = generateDocId('act');
      const actAction = published
        ? 'publish_app_release'
        : isEdit
          ? 'update_app_release'
          : 'create_app_release';
      const detail = `Android App v${versionName} (কোড ${versionCode}) — ${
        published ? 'পাবলিশড' : 'খসড়া'
      }`;

      if (isAutoTest) {
        setAppReleases((prev) => {
          const withoutCurrent = prev.filter((r) => r.id !== id);
          const demoted = published
            ? withoutCurrent.map((r) =>
                r.published ? { ...r, published: false, updatedAtMs: nowMs } : r
              )
            : withoutCurrent;
          return [savedRelease, ...demoted].sort(
            (a, b) => b.versionCode - a.versionCode || b.createdAtMs - a.createdAtMs
          );
        });
        if (shouldUpdateSharedConfig) {
          setPlatformConfig((prev) => ({
            ...prev,
            latestAppVersion: sharedConfigPatch.latestAppVersion,
            latestAppVersionCode: sharedConfigPatch.latestAppVersionCode,
            appApkUrl: sharedConfigPatch.appApkUrl,
            appVersionNotes: sharedConfigPatch.appVersionNotes,
            appUpdateMandatory: sharedConfigPatch.appUpdateMandatory,
            appUpdatePublishedAtMs: nextLiveForSharedConfig
              ? nextLiveForSharedConfig.publishedAtMs ?? nowMs
              : null,
            appReleaseId: sharedConfigPatch.appReleaseId,
            updatedAtMs: nowMs,
          }));
        }
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: actAction,
            targetType: 'app_release',
            targetId: id,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return savedRelease;
      }

      try {
        const batch = writeBatch(getDb());
        if (published) {
          for (const other of appReleases) {
            if (other.id !== id && other.published) {
              batch.update(doc(getDb(), 'appReleases', other.id), {
                published: false,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        const payload = {
          versionName: savedRelease.versionName,
          versionCode: savedRelease.versionCode,
          apkUrl: savedRelease.apkUrl,
          storagePath: savedRelease.storagePath,
          fileSize: savedRelease.fileSize,
          releaseNotes: savedRelease.releaseNotes,
          mandatory: savedRelease.mandatory,
          published: savedRelease.published,
          publishedAt: savedRelease.published
            ? existing?.publishedAtMs
              ? Timestamp.fromMillis(existing.publishedAtMs)
              : serverTimestamp()
            : null,
          downloadCount: savedRelease.downloadCount,
          updatedAt: serverTimestamp(),
        };

        if (isEdit) {
          batch.update(doc(getDb(), 'appReleases', id), payload);
        } else {
          batch.set(doc(getDb(), 'appReleases', id), {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }

        // Write ONE shared app-update config into `payPlatform/config` so Worker `/app/version`
        // and `/api/public/app-version` immediately reflect the published release.
        if (shouldUpdateSharedConfig) {
          batch.set(
            doc(getDb(), 'payPlatform', 'config'),
            {
              ...sharedConfigPatch,
              appUpdatePublishedAt: nextLiveForSharedConfig
                ? nextLiveForSharedConfig.publishedAtMs
                  ? Timestamp.fromMillis(nextLiveForSharedConfig.publishedAtMs)
                  : serverTimestamp()
                : null,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }

        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: actAction,
          targetType: 'app_release',
          targetId: id,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });

        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `appReleases/${id}`);
      }

      return savedRelease;
    },
    [
      canAdmin,
      getAdminActorMeta,
      appReleases,
      publishedAppRelease,
      platformConfig.latestAppVersionCode,
      isAutoTest,
      reportFirestoreError,
    ]
  );

  const adminTogglePublishAppRelease = useCallback(
    async (releaseId: string, publish: boolean) => {
      if (!canAdmin('app_updates', 'edit')) {
        throw new Error('APK ভার্সন পাবলিশ বা আনপাবলিশ করার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = appReleases.find((r) => r.id === releaseId);
      if (!target) {
        throw new Error('ভার্সন খুঁজে পাওয়া যায়নি।');
      }

      let normalizedName = target.versionName;
      let normalizedUrl = target.apkUrl;
      if (publish) {
        const nameCheck = validateVersionName(target.versionName);
        if (!nameCheck.valid) {
          throw new Error(nameCheck.errorBn || 'ভার্সন নাম সংখ্যায় হতে হবে (যেমন: 1.0 বা 1.1)।');
        }
        normalizedName = nameCheck.normalized;

        const urlCheck = validatePermanentApkUrl(target.apkUrl);
        if (!urlCheck.valid) {
          throw new Error(urlCheck.errorBn || PERMANENT_HTTPS_URL_ERROR_BN);
        }
        normalizedUrl = urlCheck.normalized;

        const otherLive = pickLatestPublishedRelease(appReleases.filter((r) => r.id !== releaseId));
        if (otherLive && target.versionCode <= otherLive.versionCode) {
          throw new Error(
            `লাইভ ভার্সনের কোড (${otherLive.versionCode.toLocaleString('bn-BD')}) থেকে বড় ভার্সন কোড দিন (যেমন: ${(otherLive.versionCode + 1).toLocaleString('bn-BD')})।`
          );
        }
      }

      const nowMs = Date.now();
      const nextLiveRelease = publish
        ? {
            ...target,
            versionName: normalizedName,
            apkUrl: normalizedUrl,
            published: true,
            publishedAtMs: nowMs,
          }
        : pickLatestPublishedRelease(appReleases.filter((r) => r.id !== releaseId));
      const sharedConfigPatch = buildSharedAppUpdateConfigPatch(nextLiveRelease);

      const actId = generateDocId('act');
      const detail = `Android App v${normalizedName} (কোড ${target.versionCode}) — ${
        publish ? 'পাবলিশ করা হয়েছে' : 'আনপাবলিশ করা হয়েছে'
      }`;

      if (isAutoTest) {
        setAppReleases((prev) =>
          prev.map((r) => {
            if (r.id === releaseId) {
              return {
                ...r,
                versionName: normalizedName,
                apkUrl: normalizedUrl,
                published: publish,
                publishedAtMs: publish ? nowMs : null,
                updatedAtMs: nowMs,
              };
            }
            if (publish && r.published) {
              return { ...r, published: false, updatedAtMs: nowMs };
            }
            return r;
          })
        );
        setPlatformConfig((prev) => ({
          ...prev,
          latestAppVersion: sharedConfigPatch.latestAppVersion,
          latestAppVersionCode: sharedConfigPatch.latestAppVersionCode,
          appApkUrl: sharedConfigPatch.appApkUrl,
          appVersionNotes: sharedConfigPatch.appVersionNotes,
          appUpdateMandatory: sharedConfigPatch.appUpdateMandatory,
          appUpdatePublishedAtMs: nextLiveRelease ? nowMs : null,
          appReleaseId: sharedConfigPatch.appReleaseId,
          updatedAtMs: nowMs,
        }));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: publish ? 'publish_app_release' : 'unpublish_app_release',
            targetType: 'app_release',
            targetId: releaseId,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        if (publish) {
          for (const other of appReleases) {
            if (other.id !== releaseId && other.published) {
              batch.update(doc(getDb(), 'appReleases', other.id), {
                published: false,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
        batch.update(doc(getDb(), 'appReleases', releaseId), {
          versionName: normalizedName,
          apkUrl: normalizedUrl,
          published: publish,
          publishedAt: publish ? serverTimestamp() : null,
          updatedAt: serverTimestamp(),
        });
        batch.set(
          doc(getDb(), 'payPlatform', 'config'),
          {
            ...sharedConfigPatch,
            appUpdatePublishedAt: nextLiveRelease ? serverTimestamp() : null,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: publish ? 'publish_app_release' : 'unpublish_app_release',
          targetType: 'app_release',
          targetId: releaseId,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `appReleases/${releaseId}`);
      }
    },
    [canAdmin, getAdminActorMeta, appReleases, isAutoTest, reportFirestoreError]
  );

  const adminDeleteAppRelease = useCallback(
    async (releaseId: string) => {
      if (!canAdmin('app_updates', 'delete')) {
        throw new Error('APK ভার্সন ডিলিট করার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = appReleases.find((r) => r.id === releaseId);
      const actId = generateDocId('act');
      const detail = target
        ? `Android App v${target.versionName} (কোড ${target.versionCode}) ডিলিট করা হয়েছে`
        : `Android App ভার্সন ডিলিট (${releaseId})`;

      const wasLive = Boolean(target?.published || platformConfig.appReleaseId === releaseId);
      const nextLiveRelease = wasLive
        ? pickLatestPublishedRelease(appReleases.filter((r) => r.id !== releaseId))
        : null;
      const sharedConfigPatch = wasLive ? buildSharedAppUpdateConfigPatch(nextLiveRelease) : null;

      if (isAutoTest) {
        setAppReleases((prev) => prev.filter((r) => r.id !== releaseId));
        if (wasLive && sharedConfigPatch) {
          setPlatformConfig((prev) => ({
            ...prev,
            latestAppVersion: sharedConfigPatch.latestAppVersion,
            latestAppVersionCode: sharedConfigPatch.latestAppVersionCode,
            appApkUrl: sharedConfigPatch.appApkUrl,
            appVersionNotes: sharedConfigPatch.appVersionNotes,
            appUpdateMandatory: sharedConfigPatch.appUpdateMandatory,
            appUpdatePublishedAtMs: nextLiveRelease?.publishedAtMs ?? null,
            appReleaseId: sharedConfigPatch.appReleaseId,
            updatedAtMs: Date.now(),
          }));
        }
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'delete_app_release',
            targetType: 'app_release',
            targetId: releaseId,
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }
      if (target?.storagePath) {
        try {
          await deleteObject(storageRef(getPortalStorage(), target.storagePath));
        } catch {
          // Ignore if Storage object was already deleted
        }
      }
      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'appReleases', releaseId));
        if (wasLive && sharedConfigPatch) {
          batch.set(
            doc(getDb(), 'payPlatform', 'config'),
            {
              ...sharedConfigPatch,
              appUpdatePublishedAt: nextLiveRelease
                ? nextLiveRelease.publishedAtMs
                  ? Timestamp.fromMillis(nextLiveRelease.publishedAtMs)
                  : serverTimestamp()
                : null,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'delete_app_release',
          targetType: 'app_release',
          targetId: releaseId,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `appReleases/${releaseId}`);
      }
    },
    [
      canAdmin,
      getAdminActorMeta,
      appReleases,
      platformConfig.appReleaseId,
      isAutoTest,
      reportFirestoreError,
    ]
  );

  const recordAppReleaseDownload = useCallback(
    async (releaseId: string) => {
      const target =
        appReleases.find((r) => r.id === releaseId) ||
        publishedReleasesSnapshot.find((r) => r.id === releaseId) ||
        (publishedAppRelease?.id === releaseId ? publishedAppRelease : null);

      const nextCount = (target?.downloadCount ?? 0) + 1;

      if (isAutoTest) {
        setAppReleases((prev) =>
          prev.map((r) => (r.id === releaseId ? { ...r, downloadCount: r.downloadCount + 1 } : r))
        );
        setPublishedReleasesSnapshot((prev) =>
          prev.map((r) => (r.id === releaseId ? { ...r, downloadCount: r.downloadCount + 1 } : r))
        );
        return;
      }

      try {
        await updateDoc(doc(getDb(), 'appReleases', releaseId), {
          downloadCount: nextCount,
        });
      } catch {
        // Non-fatal counter increment on public download
      }
    },
    [appReleases, publishedReleasesSnapshot, publishedAppRelease, isAutoTest]
  );

  // ─── Admin / Staff Payment Verification & Note Mutations (Area: payments) ──
  const adminVerifyOrNotePaymentSession = useCallback(
    async (
      sessionId: string,
      updates: {
        status?: 'paid' | 'failed' | 'cancelled' | 'waiting';
        trxId?: string | null;
        manualNote: string;
      }
    ) => {
      if (!canAdmin('payments', 'edit')) {
        throw new Error('পেমেন্ট ও লেনদেন যাচাই বা নোট সম্পাদনার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = allSessions.find((s) => s.id === sessionId);
      if (!target) throw new Error('পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।');
      const cleanNote = updates.manualNote.trim().slice(0, 300);
      if (!cleanNote) throw new Error('যাচাই বা মন্তব্যের জন্য নোট লিখুন।');

      const nextStatus = updates.status || target.status;
      const nextTrxId =
        updates.trxId !== undefined
          ? updates.trxId
            ? updates.trxId.trim().slice(0, 64)
            : null
          : target.trxId;
      const nowMs = Date.now();
      const actId = generateDocId('act');
      const detail = `পেমেন্ট সেশন (${target.orderId}): ${target.status} → ${nextStatus}`;

      if (isAutoTest) {
        const applyUpdate = (prev: PaySessionDoc[]) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  status: nextStatus,
                  trxId: nextTrxId,
                  manual: true,
                  manualNote: cleanNote,
                  paidAtMs: nextStatus === 'paid' ? s.paidAtMs ?? nowMs : s.paidAtMs,
                }
              : s
          );
        setPlatformDirectSessions(applyUpdate);
        setPlatformSubscriptionTypeSessions(applyUpdate);
        setPlatformPurchaseLinkedSessions(applyUpdate);
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: target.accountId,
            type: 'admin_action',
            action: 'verify_payment_session',
            targetType: 'session',
            targetId: sessionId,
            detail,
            note: cleanNote,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        const patch: Record<string, unknown> = {
          status: nextStatus,
          trxId: nextTrxId,
          manual: true,
          manualNote: cleanNote.slice(0, 200),
        };
        if (nextStatus === 'paid' && !target.paidAtMs) {
          patch.paidAt = serverTimestamp();
        }
        batch.update(doc(getDb(), 'paySessions', sessionId), patch);
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: target.accountId,
          type: 'admin_action',
          action: 'verify_payment_session',
          targetType: 'session',
          targetId: sessionId,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `paySessions/${sessionId}`);
      }
    },
    [canAdmin, getAdminActorMeta, allSessions, isAutoTest]
  );

  const adminDeletePaymentSession = useCallback(
    async (sessionId: string, note?: string) => {
      if (!canAdmin('payments', 'delete')) {
        throw new Error('পেমেন্ট রেকর্ড মুছে ফেলার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = allSessions.find((s) => s.id === sessionId);
      const actId = generateDocId('act');
      const cleanNote = (note || `পেমেন্ট সেশন মুছে ফেলা হয়েছে (${target?.orderId || sessionId})`)
        .trim()
        .slice(0, 300);
      const detail = `পেমেন্ট সেশন মোছা হয়েছে: ${target?.orderId || sessionId}`;

      if (isAutoTest) {
        const filterOut = (prev: PaySessionDoc[]) => prev.filter((s) => s.id !== sessionId);
        setPlatformDirectSessions(filterOut);
        setPlatformSubscriptionTypeSessions(filterOut);
        setPlatformPurchaseLinkedSessions(filterOut);
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: target?.accountId,
            type: 'admin_action',
            action: 'delete_payment_session',
            targetType: 'session',
            targetId: sessionId,
            detail,
            note: cleanNote,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'paySessions', sessionId));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: target?.accountId || PLATFORM_STORE_ACCOUNT_ID,
          type: 'admin_action',
          action: 'delete_payment_session',
          targetType: 'session',
          targetId: sessionId,
          detail: detail.slice(0, 400),
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `paySessions/${sessionId}`);
      }
    },
    [canAdmin, getAdminActorMeta, allSessions, isAutoTest]
  );

  const adminMatchPlatformSmsToSession = useCallback(
    async (sms: PaySmsDoc, sessionId: string) => {
      if (!canAdmin('payments', 'edit')) {
        throw new Error('প্ল্যাটফর্ম স্টোরের SMS মেলানোর অনুমতি আপনার নেই।');
      }
      const target = platformStoreSessions.find((s) => s.id === sessionId);
      if (!target) throw new Error('নির্বাচিত প্ল্যাটফর্ম সেশনটি খুঁজে পাওয়া যায়নি।');
      const trxId = sms.trxId.trim().toUpperCase();
      if (trxId.length < 4) throw new Error('এই SMS-এ বৈধ TrxID নেই।');

      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const nowMs = Date.now();
      const detail = `প্ল্যাটফর্ম SMS (${trxId}) → সেশন ${target.orderId}`;
      const note = `ম্যানুয়াল SMS ম্যাচ: ${trxId}`;

      if (isAutoTest) {
        const updateSession = (prev: PaySessionDoc[]) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  status: 'paid' as const,
                  manual: true,
                  trxId,
                  sender: sms.sender,
                  paidAtMs: nowMs,
                }
              : s
          );
        const updateSms = (prev: PaySmsDoc[]) =>
          prev.map((m) =>
            m.id === sms.id ? { ...m, matchResult: 'matched' as const, matched: true, sessionId } : m
          );
        setPlatformDirectSessions(updateSession);
        setPlatformSubscriptionTypeSessions(updateSession);
        setPlatformPurchaseLinkedSessions(updateSession);
        setPlatformStoreSmsByStore(updateSms);
        setPlatformStoreSmsByAccount(updateSms);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'paySessions', sessionId), {
          status: 'paid',
          manual: true,
          manualNote: note,
          trxId,
          sender: sms.sender,
          paidAt: serverTimestamp(),
        });
        batch.update(doc(getDb(), 'paySms', sms.id), {
          matchResult: 'matched',
          matched: true,
          sessionId,
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: target.accountId || PLATFORM_STORE_ACCOUNT_ID,
          type: 'admin_action',
          action: 'match_platform_sms',
          targetType: 'session',
          targetId: sessionId,
          detail: detail.slice(0, 400),
          note,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `paySms/${sms.id}`);
      }
    },
    [canAdmin, getAdminActorMeta, platformStoreSessions, isAutoTest]
  );

  const adminDismissPlatformSms = useCallback(
    async (smsId: string) => {
      if (!canAdmin('payments', 'edit')) {
        throw new Error('প্ল্যাটফর্ম স্টোরের SMS বাদ দেওয়ার অনুমতি আপনার নেই।');
      }
      if (isAutoTest) {
        const markDismissed = (prev: PaySmsDoc[]) =>
          prev.map((m) => (m.id === smsId ? { ...m, dismissed: true } : m));
        setPlatformStoreSmsByStore(markDismissed);
        setPlatformStoreSmsByAccount(markDismissed);
        return;
      }
      try {
        await updateDoc(doc(getDb(), 'paySms', smsId), { dismissed: true });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `paySms/${smsId}`);
      }
    },
    [canAdmin, isAutoTest]
  );

  // ─── Admin / Staff Merchant Support Notes CRUD (Area: merchant_notes) ─────
  const saveMerchantSupportNote = useCallback(
    async (
      input: { merchantAccountId: string; merchantEmail: string; body: string },
      existingNoteId?: string
    ): Promise<MerchantSupportNoteDoc> => {
      const isEdit = Boolean(existingNoteId);
      if (!canAdmin('merchant_notes', isEdit ? 'edit' : 'create')) {
        throw new Error(
          isEdit
            ? 'মার্চেন্ট নোট সম্পাদনার অনুমতি আপনার নেই।'
            : 'মার্চেন্ট নোট যোগ করার অনুমতি আপনার নেই।'
        );
      }
      const actor = getAdminActorMeta();
      const body = input.body.trim().slice(0, 2000);
      if (!body) throw new Error('নোট বা মন্তব্য লিখুন।');
      const merchantAccountId = input.merchantAccountId.trim().slice(0, 128);
      if (!merchantAccountId) throw new Error('মার্চেন্ট নির্বাচন করুন।');
      const merchantEmail = input.merchantEmail.trim().slice(0, 160);

      const id = existingNoteId || generateDocId('note');
      const existing = existingNoteId
        ? merchantSupportNotes.find((n) => n.id === existingNoteId)
        : undefined;
      const nowMs = Date.now();

      const savedNote: MerchantSupportNoteDoc = {
        id,
        merchantAccountId,
        merchantEmail,
        body,
        authorUid: existing?.authorUid || actor.actorAccountId,
        authorName: existing?.authorName || actor.actorName,
        authorEmail: existing?.authorEmail || actor.actorEmail,
        authorRoleName: existing?.authorRoleName || actor.actorRoleName,
        createdAtMs: existing?.createdAtMs ?? nowMs,
        updatedAtMs: nowMs,
      };

      const actId = generateDocId('act');
      const detail = `মার্চেন্ট নোট (${merchantEmail || merchantAccountId}): ${body.slice(0, 100)}`;

      if (isAutoTest) {
        setMerchantSupportNotes((prev) =>
          isEdit ? prev.map((n) => (n.id === id ? savedNote : n)) : [savedNote, ...prev]
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: merchantAccountId,
            type: 'admin_action',
            action: isEdit ? 'update_merchant_note' : 'create_merchant_note',
            targetType: 'merchant_note',
            targetId: id,
            detail,
            note: body.slice(0, 300),
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return savedNote;
      }

      try {
        const batch = writeBatch(getDb());
        if (isEdit) {
          batch.update(doc(getDb(), 'merchantSupportNotes', id), {
            body: savedNote.body,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(getDb(), 'merchantSupportNotes', id), {
            merchantAccountId: savedNote.merchantAccountId,
            merchantEmail: savedNote.merchantEmail,
            body: savedNote.body,
            authorUid: savedNote.authorUid,
            authorName: savedNote.authorName,
            authorEmail: savedNote.authorEmail,
            authorRoleName: savedNote.authorRoleName,
            updatedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        }
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          accountId: merchantAccountId,
          type: 'admin_action',
          action: isEdit ? 'update_merchant_note' : 'create_merchant_note',
          targetType: 'merchant_note',
          targetId: id,
          detail: detail.slice(0, 400),
          note: body.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `merchantSupportNotes/${id}`);
      }

      return savedNote;
    },
    [canAdmin, getAdminActorMeta, merchantSupportNotes, isAutoTest]
  );

  const deleteMerchantSupportNote = useCallback(
    async (noteId: string) => {
      if (!canAdmin('merchant_notes', 'delete')) {
        throw new Error('মার্চেন্ট নোট মোছার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const target = merchantSupportNotes.find((n) => n.id === noteId);
      const actId = generateDocId('act');
      const detail = `মার্চেন্ট নোট মুছে ফেলা হয়েছে (${target?.merchantEmail || noteId})`;

      if (isAutoTest) {
        setMerchantSupportNotes((prev) => prev.filter((n) => n.id !== noteId));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            accountId: target?.merchantAccountId,
            type: 'admin_action',
            action: 'delete_merchant_note',
            targetType: 'merchant_note',
            targetId: noteId,
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'merchantSupportNotes', noteId));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          ...(target?.merchantAccountId ? { accountId: target.merchantAccountId } : {}),
          type: 'admin_action',
          action: 'delete_merchant_note',
          targetType: 'merchant_note',
          targetId: noteId,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `merchantSupportNotes/${noteId}`);
      }
    },
    [canAdmin, getAdminActorMeta, merchantSupportNotes, isAutoTest]
  );

  const logAdminReportExport = useCallback(
    async (reportLabelBn: string) => {
      if (!canAdmin('reports', 'export')) {
        throw new Error('রিপোর্ট এক্সপোর্ট করার অনুমতি আপনার নেই।');
      }
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `রিপোর্ট এক্সপোর্ট: ${reportLabelBn}`.slice(0, 400);

      if (isAutoTest) {
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'export_report',
            targetType: 'platform',
            targetId: 'reports',
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        await setDoc(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'export_report',
          targetType: 'platform',
          targetId: 'reports',
          detail,
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal export audit
      }
    },
    [canAdmin, getAdminActorMeta, isAutoTest]
  );

  // ─── Part D.4: Staff First-Login Forced Password Change ─────────────────
  const completeStaffFirstLoginPasswordChange = useCallback(
    async (newPassword: string, currentTempPassword?: string) => {
      if (!currentStaff) {
        throw new Error('স্টাফ অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।');
      }
      const cleanNew = newPassword.trim();
      if (cleanNew.length < 6) {
        throw new Error('নতুন পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      }
      if (currentTempPassword && cleanNew === currentTempPassword.trim()) {
        throw new Error('নতুন পাসওয়ার্ডটি অস্থায়ী পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।');
      }

      const nowMs = Date.now();
      const actId = generateDocId('act');
      const detail = `প্রথম লগইনে পাসওয়ার্ড পরিবর্তন সম্পন্ন: ${currentStaff.name}`;

      if (isAutoTest) {
        setCurrentStaff((prev) =>
          prev ? { ...prev, mustChangePassword: false, updatedAtMs: nowMs } : prev
        );
        setStaffMembers((prev) =>
          prev.map((s) =>
            s.id === currentStaff.id
              ? { ...s, mustChangePassword: false, updatedAtMs: nowMs }
              : s
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            actorAccountId: currentStaff.id,
            actorEmail: currentStaff.email,
            actorName: currentStaff.name,
            actorRoleId: currentStaff.roleId,
            actorRoleName: currentStaff.roleName,
            type: 'admin_action',
            action: 'staff_password_changed',
            targetType: 'staff',
            targetId: currentStaff.id,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      if (!fbUser) throw new Error('সাইন ইন সেশন পাওয়া যায়নি। আবার লগইন করুন।');

      try {
        if (currentTempPassword && fbUser.email) {
          const cred = EmailAuthProvider.credential(fbUser.email, currentTempPassword);
          await reauthenticateWithCredential(fbUser, cred);
        }
        await updatePassword(fbUser, cleanNew);
      } catch (err) {
        throw new Error(mapFirebaseAuthLinkingErrorBn(err));
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'staff', currentStaff.id), {
          mustChangePassword: false,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          actorAccountId: currentStaff.id,
          actorEmail: currentStaff.email,
          actorName: currentStaff.name,
          actorRoleId: currentStaff.roleId,
          actorRoleName: currentStaff.roleName,
          type: 'admin_action',
          action: 'staff_password_changed',
          targetType: 'staff',
          targetId: currentStaff.id,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setCurrentStaff((prev) =>
          prev ? { ...prev, mustChangePassword: false, updatedAtMs: nowMs } : prev
        );
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `staff/${currentStaff.id}`);
      }
    },
    [currentStaff, fbUser, getDb, isAutoTest]
  );

  // ─── Part B, C, D, E: Super Admin ONLY Staff & Custom Roles Management ──
  const adminSaveStaffRole = useCallback(
    async (
      input: { name: string; rules: StaffRuleMatrix; isStarter?: boolean },
      existingRoleId?: string
    ): Promise<StaffRoleDoc> => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন রোল তৈরি বা পরিবর্তন করতে পারবেন।');
      }
      const cleanName = input.name.trim().slice(0, 80);
      if (!cleanName) throw new Error('রোলের নাম লিখুন (যেমন: হিসাবরক্ষক, সাপোর্ট লিড)।');

      const duplicateByName = staffRoles.find(
        (r) =>
          r.id !== existingRoleId &&
          r.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicateByName) {
        throw new Error(`"${cleanName}" নামে ইতিমধ্যে একটি রোল রয়েছে।`);
      }

      const cleanRules = normalizeStaffRuleMatrix(input.rules);
      const id = existingRoleId || generateDocId('role');
      const isEdit = Boolean(existingRoleId);
      const existing = existingRoleId ? staffRoles.find((r) => r.id === existingRoleId) : undefined;
      const nowMs = Date.now();

      const savedRole: StaffRoleDoc = {
        id,
        name: cleanName,
        rules: cleanRules,
        isStarter: existing?.isStarter ?? Boolean(input.isStarter),
        createdAtMs: existing?.createdAtMs ?? nowMs,
        updatedAtMs: nowMs,
      };

      const affectedStaff = isEdit ? staffMembers.filter((s) => s.roleId === id) : [];
      const actId = generateDocId('act');
      const detail = isEdit
        ? `রোল আপডেট: ${cleanName} (${affectedStaff.length} জন স্টাফের নিয়ম সিঙ্ক হয়েছে)`
        : `নতুন রোল তৈরি: ${cleanName}`;
      const actor = getAdminActorMeta();

      if (isAutoTest) {
        setStaffRoles((prev) =>
          isEdit ? prev.map((r) => (r.id === id ? savedRole : r)) : [...prev, savedRole]
        );
        if (isEdit && affectedStaff.length > 0) {
          setStaffMembers((prev) =>
            prev.map((s) => {
              if (s.roleId !== id) return s;
              const nextEffective = resolveStaffEffectiveRules(
                cleanRules,
                s.hasCustomOverride,
                s.overrideRules
              );
              return {
                ...s,
                roleName: cleanName,
                effectiveRules: nextEffective,
                updatedAtMs: nowMs,
              };
            })
          );
        }
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: isEdit ? 'update_staff_role' : 'create_staff_role',
            targetType: 'role',
            targetId: id,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return savedRole;
      }

      try {
        const batch = writeBatch(getDb());
        const rolePayload = {
          name: savedRole.name,
          rules: savedRole.rules,
          isStarter: Boolean(savedRole.isStarter),
          updatedAt: serverTimestamp(),
        };
        if (isEdit) {
          batch.update(doc(getDb(), 'roles', id), rolePayload);
        } else {
          batch.set(doc(getDb(), 'roles', id), {
            ...rolePayload,
            createdAt: serverTimestamp(),
          });
        }

        // Part B.3: Changing a role's rules applies immediately to every staff member on that role
        if (isEdit) {
          for (const member of affectedStaff) {
            const nextEffective = resolveStaffEffectiveRules(
              cleanRules,
              member.hasCustomOverride,
              member.overrideRules
            );
            batch.update(doc(getDb(), 'staff', member.id), {
              roleName: cleanName,
              effectiveRules: nextEffective,
              updatedAt: serverTimestamp(),
            });
          }
        }

        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: isEdit ? 'update_staff_role' : 'create_staff_role',
          targetType: 'role',
          targetId: id,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.WRITE, `roles/${id}`);
      }

      return savedRole;
    },
    [isVerifiedSuperAdmin, staffRoles, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminDuplicateStaffRole = useCallback(
    async (roleId: string): Promise<StaffRoleDoc> => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন রোল ডুপ্লিকেট করতে পারবেন।');
      }
      const source = staffRoles.find((r) => r.id === roleId);
      if (!source) throw new Error('রোলটি খুঁজে পাওয়া যায়নি।');
      let copyName = `${source.name} (কপি)`;
      let counter = 2;
      while (
        staffRoles.some((r) => r.name.trim().toLowerCase() === copyName.toLowerCase())
      ) {
        copyName = `${source.name} (কপি ${counter})`;
        counter += 1;
      }
      return adminSaveStaffRole({
        name: copyName.slice(0, 80),
        rules: source.rules,
        isStarter: false,
      });
    },
    [isVerifiedSuperAdmin, staffRoles, adminSaveStaffRole]
  );

  const adminDeleteStaffRole = useCallback(
    async (roleId: string) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন রোল মুছে ফেলতে পারবেন।');
      }
      const target = staffRoles.find((r) => r.id === roleId);
      if (!target) throw new Error('রোলটি খুঁজে পাওয়া যায়নি।');

      // Part B.1: Deletion is allowed ONLY when no staff is assigned to it
      const assignedStaff = staffMembers.filter((s) => s.roleId === roleId);
      if (assignedStaff.length > 0) {
        throw new Error(
          `এই রোলে ${assignedStaff.length.toLocaleString('bn-BD')} জন স্টাফ নিযুক্ত আছেন। রোলটি মুছে ফেলার আগে তাদের অন্য রোলে স্থানান্তর করুন।`
        );
      }

      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `রোল মুছে ফেলা হয়েছে: ${target.name}`;

      if (isAutoTest) {
        setStaffRoles((prev) => prev.filter((r) => r.id !== roleId));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'delete_staff_role',
            targetType: 'role',
            targetId: roleId,
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'roles', roleId));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'delete_staff_role',
          targetType: 'role',
          targetId: roleId,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `roles/${roleId}`);
      }
    },
    [isVerifiedSuperAdmin, staffRoles, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminCreateStaffAccount = useCallback(
    async (input: {
      name: string;
      email: string;
      phone: string;
      tempPassword: string;
      roleId: string;
      hasCustomOverride: boolean;
      overrideRules: StaffRuleMatrix | null;
    }): Promise<StaffMemberDoc> => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন নতুন স্টাফ অ্যাকাউন্ট তৈরি করতে পারবেন।');
      }

      const cleanName = input.name.trim().slice(0, 80);
      if (!cleanName) throw new Error('স্টাফের নাম লিখুন।');
      const cleanEmail = input.email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length > 160) {
        throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
      }
      if (isSuperAdminEmail(cleanEmail)) {
        throw new Error('সুপার অ্যাডমিনের ইমেইল দিয়ে স্টাফ অ্যাকাউন্ট তৈরি করা যাবে না।');
      }
      if (staffMembers.some((s) => s.email.toLowerCase() === cleanEmail)) {
        throw new Error('এই ইমেইল দিয়ে ইতিমধ্যে একজন স্টাফ অ্যাকাউন্ট রয়েছে।');
      }
      const cleanPhone = input.phone.trim().slice(0, 32);
      if (!cleanPhone) throw new Error('স্টাফের ফোন নম্বর লিখুন।');
      const tempPassword = input.tempPassword;
      if (!tempPassword || tempPassword.length < 6) {
        throw new Error('অস্থায়ী পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      }

      const role = staffRoles.find((r) => r.id === input.roleId);
      if (!role) throw new Error('একটি বৈধ রোল নির্বাচন করুন।');

      const hasCustomOverride = Boolean(input.hasCustomOverride && input.overrideRules);
      const overrideRules =
        hasCustomOverride && input.overrideRules
          ? normalizeStaffRuleMatrix(input.overrideRules)
          : null;
      const effectiveRules = resolveStaffEffectiveRules(
        role.rules,
        hasCustomOverride,
        overrideRules
      );

      const nowMs = Date.now();
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `নতুন স্টাফ যোগ করা হয়েছে: ${cleanName} (${cleanEmail}) — রোল: ${role.name}${
        hasCustomOverride ? ' [কাস্টম নিয়ম]' : ''
      }`;

      if (isAutoTest) {
        const fakeUid = generateDocId('staff_uid');
        const createdStaff: StaffMemberDoc = {
          id: fakeUid,
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          roleId: role.id,
          roleName: role.name,
          hasCustomOverride,
          overrideRules,
          effectiveRules,
          status: 'active',
          mustChangePassword: true,
          lastLoginAtMs: null,
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        };
        setStaffMembers((prev) => [createdStaff, ...prev]);
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'create_staff_account',
            targetType: 'staff',
            targetId: fakeUid,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return createdStaff;
      }

      // Part D.3: Create Firebase Auth account on an isolated secondary Firebase App
      // so the Super Admin's active session is NEVER logged out or disturbed.
      const secondaryAppName = `StaffProvisioner_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const secondaryApp = initializeApp(firebaseProjectConfig, secondaryAppName);
      const secondaryAuth = getAuth(secondaryApp);
      let newStaffUid = '';

      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          cleanEmail,
          tempPassword
        );
        newStaffUid = cred.user.uid;
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        await signOut(secondaryAuth).catch(() => {});
      } catch (authErr) {
        const code = (authErr as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') {
          throw new Error('এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে। অন্য ইমেইল ব্যবহার করুন।');
        }
        if (code === 'auth/invalid-email') {
          throw new Error('ইমেইল ঠিকানাটি সঠিক নয়।');
        }
        if (code === 'auth/weak-password') {
          throw new Error('অস্থায়ী পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
        }
        throw new Error(
          authErr instanceof Error ? authErr.message : 'স্টাফ অ্যাকাউন্ট তৈরি করা যায়নি।'
        );
      } finally {
        await deleteApp(secondaryApp).catch(() => {});
      }

      const createdStaff: StaffMemberDoc = {
        id: newStaffUid,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        roleId: role.id,
        roleName: role.name,
        hasCustomOverride,
        overrideRules,
        effectiveRules,
        status: 'active',
        mustChangePassword: true,
        lastLoginAtMs: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      // Note: Plain-text temporary password is NEVER stored in Firestore (Part G)
      try {
        const batch = writeBatch(getDb());
        batch.set(doc(getDb(), 'staff', newStaffUid), {
          name: createdStaff.name,
          email: createdStaff.email,
          phone: createdStaff.phone,
          roleId: createdStaff.roleId,
          roleName: createdStaff.roleName,
          hasCustomOverride: createdStaff.hasCustomOverride,
          overrideRules: createdStaff.overrideRules,
          effectiveRules: createdStaff.effectiveRules,
          status: 'active',
          mustChangePassword: true,
          lastLoginAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'create_staff_account',
          targetType: 'staff',
          targetId: newStaffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.CREATE, `staff/${newStaffUid}`);
      }

      return createdStaff;
    },
    [isVerifiedSuperAdmin, staffMembers, staffRoles, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminUpdateStaffMember = useCallback(
    async (
      staffUid: string,
      input: {
        name?: string;
        phone?: string;
        roleId: string;
        hasCustomOverride: boolean;
        overrideRules: StaffRuleMatrix | null;
      }
    ) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্টাফের রোল বা নিয়ম পরিবর্তন করতে পারবেন।');
      }
      const target = staffMembers.find((s) => s.id === staffUid);
      if (!target) throw new Error('স্টাফ অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');
      const role = staffRoles.find((r) => r.id === input.roleId);
      if (!role) throw new Error('একটি বৈধ রোল নির্বাচন করুন।');

      const cleanName = input.name !== undefined ? input.name.trim().slice(0, 80) : target.name;
      if (!cleanName) throw new Error('স্টাফের নাম লিখুন।');
      const cleanPhone =
        input.phone !== undefined ? input.phone.trim().slice(0, 32) : target.phone;

      const hasCustomOverride = Boolean(input.hasCustomOverride && input.overrideRules);
      const overrideRules =
        hasCustomOverride && input.overrideRules
          ? normalizeStaffRuleMatrix(input.overrideRules)
          : null;
      const effectiveRules = resolveStaffEffectiveRules(
        role.rules,
        hasCustomOverride,
        overrideRules
      );

      const nowMs = Date.now();
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `স্টাফ আপডেট: ${cleanName} (${target.email}) — রোল: ${role.name}${
        hasCustomOverride ? ' [কাস্টম নিয়ম]' : ''
      }`;

      if (isAutoTest) {
        setStaffMembers((prev) =>
          prev.map((s) =>
            s.id === staffUid
              ? {
                  ...s,
                  name: cleanName,
                  phone: cleanPhone,
                  roleId: role.id,
                  roleName: role.name,
                  hasCustomOverride,
                  overrideRules,
                  effectiveRules,
                  updatedAtMs: nowMs,
                }
              : s
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'update_staff_member',
            targetType: 'staff',
            targetId: staffUid,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'staff', staffUid), {
          name: cleanName,
          phone: cleanPhone,
          roleId: role.id,
          roleName: role.name,
          hasCustomOverride,
          overrideRules,
          effectiveRules,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'update_staff_member',
          targetType: 'staff',
          targetId: staffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `staff/${staffUid}`);
      }
    },
    [isVerifiedSuperAdmin, staffMembers, staffRoles, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminToggleStaffStatus = useCallback(
    async (staffUid: string, nextStatus: StaffMemberStatus) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্টাফ অ্যাকাউন্ট সক্রিয় বা বন্ধ করতে পারবেন।');
      }
      const target = staffMembers.find((s) => s.id === staffUid);
      if (!target) throw new Error('স্টাফ অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');

      const nowMs = Date.now();
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `স্টাফ অ্যাকাউন্ট ${nextStatus === 'active' ? 'সক্রিয়' : 'বন্ধ'} করা হয়েছে: ${target.name} (${target.email})`;

      if (isAutoTest) {
        setStaffMembers((prev) =>
          prev.map((s) =>
            s.id === staffUid ? { ...s, status: nextStatus, updatedAtMs: nowMs } : s
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: nextStatus === 'active' ? 'activate_staff' : 'disable_staff',
            targetType: 'staff',
            targetId: staffUid,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'staff', staffUid), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: nextStatus === 'active' ? 'activate_staff' : 'disable_staff',
          targetType: 'staff',
          targetId: staffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `staff/${staffUid}`);
      }
    },
    [isVerifiedSuperAdmin, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminSendStaffPasswordReset = useCallback(
    async (staffUid: string) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্টাফের পাসওয়ার্ড রিসেট করতে পারবেন।');
      }
      const target = staffMembers.find((s) => s.id === staffUid);
      if (!target) throw new Error('স্টাফ অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');

      const nowMs = Date.now();
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `স্টাফ পাসওয়ার্ড রিসেট ও বাধ্যতামূলক পরিবর্তন চালু করা হয়েছে: ${target.name} (${target.email})`;

      if (isAutoTest) {
        setStaffMembers((prev) =>
          prev.map((s) =>
            s.id === staffUid ? { ...s, mustChangePassword: true, updatedAtMs: nowMs } : s
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'reset_staff_password_email',
            targetType: 'staff',
            targetId: staffUid,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      await sendPasswordResetEmail(adminFirebaseRuntime.auth, target.email);
      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'staff', staffUid), {
          mustChangePassword: true,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'reset_staff_password_email',
          targetType: 'staff',
          targetId: staffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `staff/${staffUid}`);
      }
    },
    [isVerifiedSuperAdmin, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminRotateStaffTempPassword = useCallback(
    async (staffUid: string, previousPassword: string, newTempPassword: string) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্টাফের অস্থায়ী পাসওয়ার্ড সেট করতে পারবেন।');
      }
      const target = staffMembers.find((s) => s.id === staffUid);
      if (!target) throw new Error('স্টাফ অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');
      const cleanPrev = previousPassword.trim();
      const cleanNext = newTempPassword.trim();
      if (!cleanPrev) {
        throw new Error('স্টাফের পূর্বের অস্থায়ী পাসওয়ার্ড লিখুন।');
      }
      if (cleanNext.length < 6) {
        throw new Error('নতুন অস্থায়ী পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      }
      if (cleanPrev === cleanNext) {
        throw new Error('নতুন অস্থায়ী পাসওয়ার্ড পূর্বের পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।');
      }

      const nowMs = Date.now();
      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `স্টাফের নতুন অস্থায়ী পাসওয়ার্ড সেট করা হয়েছে (পরবর্তী লগইনে পরিবর্তন বাধ্যতামূলক): ${target.name} (${target.email})`;

      if (isAutoTest) {
        setStaffMembers((prev) =>
          prev.map((s) =>
            s.id === staffUid ? { ...s, mustChangePassword: true, updatedAtMs: nowMs } : s
          )
        );
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'reset_staff_temp_password',
            targetType: 'staff',
            targetId: staffUid,
            detail,
            note: detail,
            createdAtMs: nowMs,
          },
          ...prev,
        ]);
        return;
      }

      const secondaryAppName = `StaffPassReset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const secondaryApp = initializeApp(firebaseProjectConfig, secondaryAppName);
      const secondaryAuth = getAuth(secondaryApp);
      try {
        const cred = await signInWithEmailAndPassword(secondaryAuth, target.email, cleanPrev);
        await updatePassword(cred.user, cleanNext);
        await signOut(secondaryAuth).catch(() => {});
      } catch (err) {
        throw new Error(mapFirebaseAuthLinkingErrorBn(err));
      } finally {
        await deleteApp(secondaryApp).catch(() => {});
      }

      try {
        const batch = writeBatch(getDb());
        batch.update(doc(getDb(), 'staff', staffUid), {
          mustChangePassword: true,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'reset_staff_temp_password',
          targetType: 'staff',
          targetId: staffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `staff/${staffUid}`);
      }
    },
    [isVerifiedSuperAdmin, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const adminRemoveStaffMember = useCallback(
    async (staffUid: string) => {
      if (!isVerifiedSuperAdmin) {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্টাফ অ্যাকাউন্ট মুছে ফেলতে পারবেন।');
      }
      const target = staffMembers.find((s) => s.id === staffUid);
      if (!target) throw new Error('স্টাফ অ্যাকাউন্টটি খুঁজে পাওয়া যায়নি।');

      const actor = getAdminActorMeta();
      const actId = generateDocId('act');
      const detail = `স্টাফ অ্যাকাউন্ট মুছে ফেলা হয়েছে: ${target.name} (${target.email}) — পূর্বের অ্যাক্টিভিটি লগ অক্ষুণ্ণ রয়েছে`;

      if (isAutoTest) {
        setStaffMembers((prev) => prev.filter((s) => s.id !== staffUid));
        setActivityLog((prev) => [
          {
            id: actId,
            ...actor,
            type: 'admin_action',
            action: 'remove_staff_member',
            targetType: 'staff',
            targetId: staffUid,
            detail,
            note: detail,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        return;
      }

      try {
        const batch = writeBatch(getDb());
        batch.delete(doc(getDb(), 'staff', staffUid));
        batch.set(doc(getDb(), 'payActivity', actId), {
          ...actor,
          type: 'admin_action',
          action: 'remove_staff_member',
          targetType: 'staff',
          targetId: staffUid,
          detail: detail.slice(0, 400),
          note: detail.slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, `staff/${staffUid}`);
      }
    },
    [isVerifiedSuperAdmin, staffMembers, getAdminActorMeta, getDb, isAutoTest]
  );

  const dismissNewDeviceLoginAlert = useCallback(() => setNewDeviceLoginAlert(false), []);

  const rawAdminNotifications = useMemo<AdminNotification[]>(() => {
    if (!isAdminPortalUser) return [];
    if (!canAdmin('notifications', 'view') && !canAdmin('reports', 'view')) return [];
    return buildAdminNotifications(allAccounts, allDevices, Date.now(), activityLog);
  }, [isAdminPortalUser, canAdmin, allAccounts, allDevices, activityLog]);

  const adminNotifications = useMemo(
    () => applyNotificationReadState(rawAdminNotifications, adminNotificationState),
    [rawAdminNotifications, adminNotificationState]
  );

  const unreadAdminNotificationsCount = useMemo(
    () => countUnreadNotifications(rawAdminNotifications, adminNotificationState),
    [rawAdminNotifications, adminNotificationState]
  );

  const markAdminNotificationRead = useCallback(
    (notificationId: string) => {
      persistAdminNotificationState((prev) => markNotificationReadState(prev, notificationId));
    },
    [persistAdminNotificationState]
  );

  const markAllAdminNotificationsRead = useCallback(() => {
    persistAdminNotificationState((prev) =>
      markAllNotificationsReadState(prev, rawAdminNotifications)
    );
  }, [persistAdminNotificationState, rawAdminNotifications]);

  const dismissAdminNotification = useCallback(
    (notificationId: string) => {
      persistAdminNotificationState((prev) => dismissNotificationState(prev, notificationId));
    },
    [persistAdminNotificationState]
  );

  const value = useMemo<PayVerifyContextValue>(
    () => ({
      user: activeUser,
      authReady,
      authMetadata,
      dataLoading,
      platformConfig,
      account,
      currentStaff,
      portalContext,
      routePortal,
      setRoutePortalScope,
      sessionExpiredMessage: sessionExpiredNotices[routePortal],
      clearSessionExpiredMessage,
      isAdminPortalUser,
      mustChangeStaffPassword,
      adminSignInMethod,
      superAdminEmailVerificationPending: superAdminVerificationState.required,
      superAdminVerificationEmail: superAdminVerificationState.email,
      staffBlockedReason,
      clearStaffBlockedReason,
      canAdmin,
      planEvaluation,
      effectivePlan,
      plans,
      plansLoading,
      plansError,
      retryLoadPlans,
      visibleMarketingPlans,
      addons,
      coupons,
      changelog,
      hasUnreadChangelog,
      accessibleStores,
      ownedStores,
      storesLoaded,
      pausedStoreIds,
      selectedStore,
      selectedStoreId: selectedStore?.id ?? null,
      isAllStoresOverview,
      selectedStorePermissions,
      selectedStoreIsPaused,
      setSelectedStoreId,
      selectAllStoresOverview,
      accountSessions,
      storeSessions,
      subscriptionReceipts,
      subscriptionSessions,
      smsList,
      storeSmsPartition,
      devices,
      pairingTokens,
      accountActivities,
      loginHistory,
      userSessions,
      currentBrowserSessionId,
      deviceRejectedAlerts,
      newDeviceLoginAlert,
      dismissNewDeviceLoginAlert,
      allAccounts,
      allStores,
      allSessions,
      platformStoreSessions,
      platformStoreSms,
      allDevices,
      activityLog,
      adminNotifications,
      unreadAdminNotificationsCount,
      markAdminNotificationRead,
      markAllAdminNotificationsRead,
      dismissAdminNotification,
      subscriptionPurchases,
      staffRoles,
      staffMembers,
      merchantSupportNotes,
      appReleases,
      publishedAppRelease,
      appReleasesLoaded,
      pendingGoogleLink,
      signInWithGoogle,
      completePendingGoogleLink,
      cancelPendingGoogleLink,
      signInWithEmail,
      signUpWithEmail,
      signUpFunnelAccount,
      reauthenticateUser,
      linkGoogleAccount,
      unlinkGoogleAccount,
      changeOrSetAccountPassword,
      requestAccountEmailChange,
      refreshAuthUserStatus,
      resendSuperAdminVerificationEmail,
      signOutUser,
      revokeUserSession,
      revokeOtherUserSessions,
      signOutAllSessions,
      markChangelogRead,
      completeStaffFirstLoginPasswordChange,
      createStore,
      saveStorePaymentMethods,
      saveStorePaymentCategories,
      saveStoreSettings,
      saveStoreWebhook,
      testStoreWebhookConnection,
      savePaymentPageSettings,
      rotateStoreKey,
      getCachedStoreApiCredentialStatus,
      getStoreApiCredentialStatus,
      generateStoreApiCredential,
      revokeStoreApiCredential,
      markStoreLiveManually,
      addStoreMember,
      removeStoreMember,
      setStoreActiveStatus,
      checkStoreDeleteEligibility,
      deleteStore,
      createManualSessionViaWorker,
      createTestVerificationSession,
      sendSimulatedTestSms,
      testHistoryClearedBeforeMs,
      clearTestHistory,
      cancelWaitingSession,
      manualConfirmSession,
      matchUnmatchedSmsToSession,
      dismissUnmatchedSms,
      issueSingleUsePairingToken,
      revokeDevice,
      lookupCouponForPreview,
      initiateSubscriptionCheckout,
      adminSaveWorkerBaseUrl,
      adminSavePlatformSettings,
      adminSaveChatWidgetConfig,
      adminUpdateAccount,
      adminDeleteMerchantAccount,
      adminSetStoreSuspended,
      adminRepairStoreOwnership,
      adminSavePlan,
      adminReorderPlans,
      adminArchivePlan,
      adminDeletePlan,
      adminSaveAddon,
      adminSaveCoupon,
      adminToggleCouponActive,
      adminDeleteCoupon,
      adminSaveChangelog,
      adminDeleteChangelog,
      adminSaveAppRelease,
      adminTogglePublishAppRelease,
      adminDeleteAppRelease,
      recordAppReleaseDownload,
      adminVerifyOrNotePaymentSession,
      adminDeletePaymentSession,
      adminMatchPlatformSmsToSession,
      adminDismissPlatformSms,
      saveMerchantSupportNote,
      deleteMerchantSupportNote,
      logAdminReportExport,
      adminSaveStaffRole,
      adminDuplicateStaffRole,
      adminDeleteStaffRole,
      adminCreateStaffAccount,
      adminUpdateStaffMember,
      adminToggleStaffStatus,
      adminSendStaffPasswordReset,
      adminRotateStaffTempPassword,
      adminRemoveStaffMember,
    }),
    [
      activeUser,
      authReady,
      authMetadata,
      dataLoading,
      platformConfig,
      account,
      currentStaff,
      portalContext,
      routePortal,
      setRoutePortalScope,
      sessionExpiredNotices,
      clearSessionExpiredMessage,
      isAdminPortalUser,
      mustChangeStaffPassword,
      adminSignInMethod,
      superAdminVerificationState.required,
      superAdminVerificationState.email,
      staffBlockedReason,
      clearStaffBlockedReason,
      canAdmin,
      planEvaluation,
      effectivePlan,
      plans,
      plansLoading,
      plansError,
      retryLoadPlans,
      visibleMarketingPlans,
      addons,
      coupons,
      changelog,
      hasUnreadChangelog,
      accessibleStores,
      ownedStores,
      storesLoaded,
      pausedStoreIds,
      selectedStore,
      isAllStoresOverview,
      selectedStorePermissions,
      selectedStoreIsPaused,
      setSelectedStoreId,
      selectAllStoresOverview,
      accountSessions,
      storeSessions,
      subscriptionReceipts,
      subscriptionSessions,
      smsList,
      storeSmsPartition,
      devices,
      pairingTokens,
      accountActivities,
      loginHistory,
      userSessions,
      currentBrowserSessionId,
      deviceRejectedAlerts,
      newDeviceLoginAlert,
      dismissNewDeviceLoginAlert,
      allAccounts,
      allStores,
      allSessions,
      platformStoreSessions,
      platformStoreSms,
      allDevices,
      activityLog,
      adminNotifications,
      unreadAdminNotificationsCount,
      markAdminNotificationRead,
      markAllAdminNotificationsRead,
      dismissAdminNotification,
      subscriptionPurchases,
      staffRoles,
      staffMembers,
      merchantSupportNotes,
      appReleases,
      publishedAppRelease,
      appReleasesLoaded,
      pendingGoogleLink,
      signInWithGoogle,
      completePendingGoogleLink,
      cancelPendingGoogleLink,
      signInWithEmail,
      signUpWithEmail,
      signUpFunnelAccount,
      reauthenticateUser,
      linkGoogleAccount,
      unlinkGoogleAccount,
      changeOrSetAccountPassword,
      requestAccountEmailChange,
      refreshAuthUserStatus,
      resendSuperAdminVerificationEmail,
      signOutUser,
      revokeUserSession,
      revokeOtherUserSessions,
      signOutAllSessions,
      markChangelogRead,
      completeStaffFirstLoginPasswordChange,
      createStore,
      saveStorePaymentMethods,
      saveStorePaymentCategories,
      saveStoreSettings,
      saveStoreWebhook,
      testStoreWebhookConnection,
      savePaymentPageSettings,
      rotateStoreKey,
      getCachedStoreApiCredentialStatus,
      getStoreApiCredentialStatus,
      generateStoreApiCredential,
      revokeStoreApiCredential,
      markStoreLiveManually,
      addStoreMember,
      removeStoreMember,
      setStoreActiveStatus,
      checkStoreDeleteEligibility,
      deleteStore,
      createManualSessionViaWorker,
      createTestVerificationSession,
      sendSimulatedTestSms,
      testHistoryClearedBeforeMs,
      clearTestHistory,
      cancelWaitingSession,
      manualConfirmSession,
      matchUnmatchedSmsToSession,
      dismissUnmatchedSms,
      issueSingleUsePairingToken,
      revokeDevice,
      lookupCouponForPreview,
      initiateSubscriptionCheckout,
      adminSaveWorkerBaseUrl,
      adminSavePlatformSettings,
      adminSaveChatWidgetConfig,
      adminUpdateAccount,
      adminDeleteMerchantAccount,
      adminSetStoreSuspended,
      adminRepairStoreOwnership,
      adminSavePlan,
      adminReorderPlans,
      adminArchivePlan,
      adminDeletePlan,
      adminSaveAddon,
      adminSaveCoupon,
      adminToggleCouponActive,
      adminDeleteCoupon,
      adminSaveChangelog,
      adminDeleteChangelog,
      adminSaveAppRelease,
      adminTogglePublishAppRelease,
      adminDeleteAppRelease,
      recordAppReleaseDownload,
      adminVerifyOrNotePaymentSession,
      adminDeletePaymentSession,
      adminMatchPlatformSmsToSession,
      adminDismissPlatformSms,
      saveMerchantSupportNote,
      deleteMerchantSupportNote,
      logAdminReportExport,
      adminSaveStaffRole,
      adminDuplicateStaffRole,
      adminDeleteStaffRole,
      adminCreateStaffAccount,
      adminUpdateStaffMember,
      adminToggleStaffStatus,
      adminSendStaffPasswordReset,
      adminRotateStaffTempPassword,
      adminRemoveStaffMember,
    ]
  );

  return <PayVerifyContext.Provider value={value}>{children}</PayVerifyContext.Provider>;
};

export function usePayVerify(): PayVerifyContextValue {
  const ctx = useContext(PayVerifyContext);
  if (!ctx) throw new Error('usePayVerify must be used inside PayVerifyProvider');
  return ctx;
}
