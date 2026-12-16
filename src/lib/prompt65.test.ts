import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertStoreCanCreateSession,
  assertStoreCanMatchSms,
  buildMerchantStoreLifecycleAuditEntry,
  buildStoreSuspensionAuditEntry,
  evaluateStoreDeleteEligibility,
  getStoreLifecycleStatus,
  isStoreInactive,
  isStoreOff,
  isStoreSuspended,
  resolveAdminStoreRowControl,
  resolveMerchantStoreMenuControl,
  sanitizeLifecycleLogText,
  STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN,
  STORE_CLOSED_HOSTED_PAGE_MSG_BN,
} from './storeSuspension';
import { evaluateSmsAgainstSession } from './testVerification';
import {
  evaluateWorkerCredentialUse,
  evaluateWorkerSessionCreation,
  evaluateWorkerSmsMatch,
  getWorkerStoreStatus,
  isWorkerStoreOff,
  WORKER_STORE_CLOSED_HOSTED_MSG_BN,
} from '../../worker/payment-worker.js';
import {
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PayDeviceDoc,
  type PaySessionDoc,
  type PaySmsDoc,
  type PayStoreDoc,
} from '../types/payment';

function makeStore(overrides: Partial<PayStoreDoc> = {}): PayStoreDoc {
  return {
    id: 'store_merchant_1',
    accountId: 'acc_merchant_1',
    name: 'সবুজ মার্ট',
    nameEn: 'Sobuj Mart',
    type: 'customer',
    status: 'active',
    suspended: false,
    numbers: { bkash: '01711223344', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    uniquePaisa: false,
    sessionMinutes: 15,
    storeKeyHash: 'a'.repeat(64),
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
    logoUrl: '',
    accentColor: '#0F766E',
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    createdAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Prompt 65 — Store Lifecycle Role Split, Safe Delete & Worker Enforcement', () => {
  it('resolves exact three-state lifecycle statuses and keeps platform store always active', () => {
    const active = makeStore({ status: 'active', suspended: false });
    const inactive = makeStore({ status: 'inactive', suspended: false });
    const suspended = makeStore({ status: 'suspended', suspended: true });
    const legacySuspended = makeStore({ status: undefined, suspended: true });
    const platformDirty = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
      status: 'suspended',
      suspended: true,
    });

    assert.equal(getStoreLifecycleStatus(active), 'active');
    assert.equal(isStoreOff(active), false);

    assert.equal(getStoreLifecycleStatus(inactive), 'inactive');
    assert.equal(isStoreInactive(inactive), true);
    assert.equal(isStoreSuspended(inactive), false);
    assert.equal(isStoreOff(inactive), true);

    assert.equal(getStoreLifecycleStatus(suspended), 'suspended');
    assert.equal(isStoreSuspended(suspended), true);
    assert.equal(isStoreOff(suspended), true);

    assert.equal(getStoreLifecycleStatus(legacySuspended), 'suspended');

    assert.equal(getStoreLifecycleStatus(platformDirty), 'active');
    assert.equal(isStoreOff(platformDirty), false);
  });

  it('enforces exact merchant My Stores role split (inactive/active/delete, locked on admin-suspended, none on platform)', () => {
    const activeOwn = makeStore({ status: 'active', suspended: false });
    const inactiveOwn = makeStore({ status: 'inactive', suspended: false });
    const adminSuspendedOwn = makeStore({ status: 'suspended', suspended: true });
    const platformStore = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
    });

    const activeMenu = resolveMerchantStoreMenuControl(activeOwn, true);
    assert.equal(activeMenu.showMenu, true);
    assert.equal(activeMenu.canToggleInactive, true);
    assert.equal(activeMenu.toggleLabelBn, 'নিষ্ক্রিয় করুন');
    assert.equal(activeMenu.toggleTargetStatus, 'inactive');
    assert.equal(activeMenu.canDelete, true);
    assert.equal(activeMenu.isAdminSuspended, false);

    const inactiveMenu = resolveMerchantStoreMenuControl(inactiveOwn, true);
    assert.equal(inactiveMenu.showMenu, true);
    assert.equal(inactiveMenu.canToggleInactive, true);
    assert.equal(inactiveMenu.toggleLabelBn, 'সক্রিয় করুন');
    assert.equal(inactiveMenu.toggleTargetStatus, 'active');
    assert.equal(inactiveMenu.canDelete, true);

    const suspendedMenu = resolveMerchantStoreMenuControl(adminSuspendedOwn, true);
    assert.equal(suspendedMenu.showMenu, false);
    assert.equal(suspendedMenu.isAdminSuspended, true);
    assert.equal(suspendedMenu.lockedNoteBn, STORE_ADMIN_SUSPENDED_MERCHANT_NOTE_BN);
    assert.equal(suspendedMenu.canToggleInactive, false);
    assert.equal(suspendedMenu.canDelete, false);

    const platformMenu = resolveMerchantStoreMenuControl(platformStore, true);
    assert.equal(platformMenu.isPlatform, true);
    assert.equal(platformMenu.showMenu, false);
    assert.equal(platformMenu.canToggleInactive, false);
    assert.equal(platformMenu.canDelete, false);

    // Non-owner team member cannot inactivate or delete
    const memberMenu = resolveMerchantStoreMenuControl(activeOwn, false);
    assert.equal(memberMenu.showMenu, true);
    assert.equal(memberMenu.canToggleInactive, false);
    assert.equal(memberMenu.canDelete, false);
  });

  it('enforces exact Super Admin All Stores role split (ONLY suspend/unsuspend, NO delete, NO platform controls)', () => {
    const active = makeStore({ status: 'active' });
    const inactive = makeStore({ status: 'inactive' });
    const suspended = makeStore({ status: 'suspended', suspended: true });
    const platformStore = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
    });

    const activeAdmin = resolveAdminStoreRowControl(active, true);
    assert.equal(activeAdmin.actionType, 'suspend');
    assert.equal(activeAdmin.actionLabelBn, 'স্থগিত করুন');
    assert.equal(activeAdmin.requiresConfirmDialog, true);

    const inactiveAdmin = resolveAdminStoreRowControl(inactive, true);
    assert.equal(inactiveAdmin.status, 'inactive');
    assert.equal(inactiveAdmin.chipLabelBn, 'নিষ্ক্রিয়');
    assert.equal(inactiveAdmin.actionType, 'suspend');
    assert.equal(inactiveAdmin.actionLabelBn, 'স্থগিত করুন');

    const suspendedAdmin = resolveAdminStoreRowControl(suspended, true);
    assert.equal(suspendedAdmin.status, 'suspended');
    assert.equal(suspendedAdmin.chipLabelBn, 'স্থগিত');
    assert.equal(suspendedAdmin.actionType, 'unsuspend');
    assert.equal(suspendedAdmin.actionLabelBn, 'স্থগিত তুলুন');
    assert.equal(suspendedAdmin.requiresConfirmDialog, false);

    const platformAdmin = resolveAdminStoreRowControl(platformStore, true);
    assert.equal(platformAdmin.isPlatform, true);
    assert.equal(platformAdmin.hasLifecycleControls, false);
    assert.equal(platformAdmin.actionType, null);
    assert.equal(platformAdmin.actionLabelBn, null);
  });

  it('allows primary owners to delete non-platform stores even with existing data while returning clear warnings and blocking platform/suspended/non-owner stores', () => {
    const store = makeStore({ id: 'store_x' });

    // Empty store -> allowed without warning
    const emptyOk = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: true,
      sessions: [],
      smsList: [],
      devices: [],
    });
    assert.equal(emptyOk.allowed, true);
    assert.equal(emptyOk.hasExistingData, false);
    assert.equal(emptyOk.warningBn, null);
    assert.equal(emptyOk.reasonBn, null);

    // Store with paid transactions -> STILL allowed, with clear transaction warning
    const paidSessions = Array.from({ length: 12 }, (_, i) => ({
      storeId: 'store_x',
      status: 'paid' as const,
      id: `s_${i}`,
    }));
    const withPayments = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: true,
      sessions: paidSessions,
      smsList: [],
      devices: [],
    });
    assert.equal(withPayments.allowed, true);
    assert.equal(withPayments.hasExistingData, true);
    assert.equal(withPayments.counts.paidCount, 12);
    assert.ok(withPayments.warningBn?.includes('১২টি transaction'));
    assert.ok(withPayments.warningBn?.includes('সতর্কতা:'));

    // Store with unpaid sessions ever -> STILL allowed, with clear session warning
    const withSessions = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: true,
      sessions: [{ storeId: 'store_x', status: 'expired' }],
      smsList: [],
      devices: [],
    });
    assert.equal(withSessions.allowed, true);
    assert.equal(withSessions.hasExistingData, true);
    assert.equal(withSessions.counts.sessionCount, 1);
    assert.ok(withSessions.warningBn?.includes('১টি পেমেন্ট সেশন'));

    // Store with SMS records -> STILL allowed, with clear SMS warning
    const withSms = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: true,
      sessions: [],
      smsList: [{ storeId: 'store_x' }, { storeId: 'store_x' }],
      devices: [],
    });
    assert.equal(withSms.allowed, true);
    assert.equal(withSms.hasExistingData, true);
    assert.equal(withSms.counts.smsCount, 2);
    assert.ok(withSms.warningBn?.includes('২টি SMS লগ'));

    // Store with issued API credential -> STILL allowed, with API credential warning
    const withCred = evaluateStoreDeleteEligibility({
      store: {
        ...store,
        apiCredential: {
          key: 'pv_live_abc',
          secretMasked: 'pvs_••••1234',
          secretHash: 'b'.repeat(64),
          createdAtMs: 1_700_000_000_000,
        },
      },
      isPrimaryOwner: true,
      sessions: [],
      smsList: [],
      devices: [],
    });
    assert.equal(withCred.allowed, true);
    assert.equal(withCred.hasExistingData, true);
    assert.equal(withCred.counts.apiCredentialCount, 1);
    assert.ok(withCred.warningBn?.includes('সংযুক্ত API credential'));

    // Store with connected app -> STILL allowed, with device warning
    const withApp = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: true,
      sessions: [],
      smsList: [],
      devices: [{ storeId: 'store_x', active: true } as Pick<PayDeviceDoc, 'storeId' | 'active'>],
    });
    assert.equal(withApp.allowed, true);
    assert.equal(withApp.hasExistingData, true);
    assert.equal(withApp.counts.connectedAppCount, 1);
    assert.ok(withApp.warningBn?.includes('১টি পেয়ার্ড ডিভাইস'));

    // Inactive store with payments -> STILL allowed
    const inactiveWithPayments = evaluateStoreDeleteEligibility({
      store: { ...store, status: 'inactive' },
      isPrimaryOwner: true,
      sessions: [{ storeId: 'store_x', status: 'paid' }],
      smsList: [],
      devices: [],
    });
    assert.equal(inactiveWithPayments.allowed, true);
    assert.equal(inactiveWithPayments.hasExistingData, true);

    // Non-primary owner -> blocked
    const nonOwner = evaluateStoreDeleteEligibility({
      store,
      isPrimaryOwner: false,
      sessions: [],
      smsList: [],
      devices: [],
    });
    assert.equal(nonOwner.allowed, false);

    // Admin-suspended store -> blocked
    const adminSuspended = evaluateStoreDeleteEligibility({
      store: { ...store, status: 'suspended', suspended: true },
      isPrimaryOwner: true,
      sessions: [],
      smsList: [],
      devices: [],
    });
    assert.equal(adminSuspended.allowed, false);
    assert.equal(adminSuspended.offerInactivate, false);
    assert.ok(adminSuspended.reasonBn?.includes('Super Admin'));

    // Platform store -> blocked
    const platformRes = evaluateStoreDeleteEligibility({
      store: makeStore({
        id: PLATFORM_SUBSCRIPTION_STORE_ID,
        accountId: 'platform',
        type: 'platform',
      }),
      isPrimaryOwner: true,
      sessions: [],
      smsList: [],
      devices: [],
    });
    assert.equal(platformRes.allowed, false);
  });

  it('blocks new sessions, credential use, and SMS matching for BOTH inactive and suspended stores in app & Worker', () => {
    const inactiveStore = makeStore({ status: 'inactive', suspended: false });
    const suspendedStore = makeStore({ status: 'suspended', suspended: true });
    const activeStore = makeStore({ status: 'active', suspended: false });

    assert.throws(() => assertStoreCanCreateSession(inactiveStore));
    assert.throws(() => assertStoreCanMatchSms(inactiveStore));
    assert.throws(() => assertStoreCanCreateSession(suspendedStore));
    assert.throws(() => assertStoreCanMatchSms(suspendedStore));
    assert.doesNotThrow(() => assertStoreCanCreateSession(activeStore));

    assert.equal(getWorkerStoreStatus(inactiveStore), 'inactive');
    assert.equal(isWorkerStoreOff(inactiveStore), true);
    assert.equal(getWorkerStoreStatus(suspendedStore), 'suspended');
    assert.equal(isWorkerStoreOff(suspendedStore), true);
    assert.equal(getWorkerStoreStatus(activeStore), 'active');
    assert.equal(isWorkerStoreOff(activeStore), false);

    const inactiveCreate = evaluateWorkerSessionCreation({
      store: inactiveStore,
      amountPaisa: 25000,
    });
    assert.equal(inactiveCreate.ok, false);
    assert.equal(inactiveCreate.httpStatus, 403);
    assert.equal(inactiveCreate.code, 'store_inactive');
    assert.equal(inactiveCreate.hostedMessageBn, WORKER_STORE_CLOSED_HOSTED_MSG_BN);
    assert.equal(WORKER_STORE_CLOSED_HOSTED_MSG_BN, STORE_CLOSED_HOSTED_PAGE_MSG_BN);

    const inactiveCred = evaluateWorkerCredentialUse({ store: inactiveStore });
    assert.equal(inactiveCred.ok, false);
    assert.equal(inactiveCred.code, 'store_inactive');

    const suspendedCred = evaluateWorkerCredentialUse({ store: suspendedStore });
    assert.equal(suspendedCred.ok, false);
    assert.equal(suspendedCred.code, 'store_inactive');

    const activeCred = evaluateWorkerCredentialUse({ store: activeStore });
    assert.equal(activeCred.ok, true);

    const nowMs = Date.now();
    const session: PaySessionDoc = {
      id: 'sess_1',
      accountId: 'acc_merchant_1',
      storeId: 'store_merchant_1',
      orderId: 'ORD-1',
      method: 'bkash',
      number: '01711223344',
      amountPaisa: 25000,
      payablePaisa: 25000,
      status: 'waiting',
      trxId: null,
      sender: null,
      createdAtMs: nowMs - 2000,
      expiresAtMs: nowMs + 600_000,
      paidAtMs: null,
      source: 'manual',
      webhookFired: false,
      isTest: true,
      testType: 'simulation',
    };
    const sms: PaySmsDoc = {
      id: 'sms_1',
      accountId: 'acc_merchant_1',
      storeId: 'store_merchant_1',
      method: 'bkash',
      amountPaisa: 25000,
      trxId: 'SIM123456',
      sender: '01700000000',
      smsTimeMs: nowMs,
      raw: 'test',
      receivedAtMs: nowMs,
      matchResult: 'unmatched',
      matched: false,
      sessionId: null,
      simulated: true,
    };

    const workerPaused = evaluateWorkerSmsMatch({
      session,
      sms,
      store: inactiveStore as unknown as null,
      usedTrxIds: new Set<string>(),
      storeWebhookUrl: '',
      nowMs,
    });
    assert.equal(workerPaused.ok, false);
    assert.equal(workerPaused.failureCode, 'store_inactive');

    const localPaused = evaluateSmsAgainstSession({
      session,
      sms,
      usedTrxIds: new Set<string>(),
      storeInactive: true,
      nowMs,
    });
    assert.equal(localPaused.ok, false);
    assert.equal(localPaused.failureCode, 'store_inactive');
  });

  it('logs merchant & admin lifecycle actions and masks keys, secrets, and payment phone numbers', () => {
    const dirtyStore = makeStore({
      id: 'store_dirty',
      name: 'শপ pv_live_SecretKey123456 01712345678',
    });

    const inactEntry = buildMerchantStoreLifecycleAuditEntry({
      actId: 'act_m1',
      actorAccountId: 'acc_merchant_1',
      actorEmail: 'merchant@example.com',
      store: dirtyStore,
      action: 'inactivate_store',
      nowMs: 1_760_000_000_000,
    });
    assert.equal(inactEntry.type, 'store_lifecycle');
    assert.equal(inactEntry.action, 'inactivate_store');
    assert.ok(!inactEntry.detail.includes('pv_live_SecretKey123456'));
    assert.ok(!inactEntry.detail.includes('01712345678'));

    const delEntry = buildMerchantStoreLifecycleAuditEntry({
      actId: 'act_m2',
      actorAccountId: 'acc_merchant_1',
      store: makeStore({ id: 'store_clean', name: 'নতুন বুটিক' }),
      action: 'delete_store',
    });
    assert.equal(delEntry.action, 'delete_store');
    assert.ok(delEntry.detail.includes('নতুন বুটিক'));

    const adminSuspEntry = buildStoreSuspensionAuditEntry({
      actId: 'act_a1',
      actor: { actorAccountId: 'acc_admin', actorEmail: 'admin@payverify.bd' },
      store: dirtyStore,
      suspended: true,
    });
    assert.equal(adminSuspEntry.type, 'admin_action');
    assert.equal(adminSuspEntry.action, 'suspend_store');
    assert.ok(!adminSuspEntry.detail.includes('pv_live_SecretKey123456'));
    assert.ok(!adminSuspEntry.detail.includes('01712345678'));

    const masked = sanitizeLifecycleLogText('key whsec_9988776655443322 phone +8801811223344');
    assert.ok(!masked.includes('whsec_9988776655443322'));
    assert.ok(!masked.includes('01811223344'));
  });
});
