import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertStoreCanCreateSession,
  assertStoreCanMatchSms,
  buildStoreSuspensionAuditEntry,
  isStoreSuspended,
  resolveAdminStoreRowControl,
  STORE_SUSPENDED_SESSION_ERROR_BN,
  STORE_SUSPENDED_SMS_PAUSED_BN,
} from './storeSuspension';
import {
  resolvePublicPlansSectionState,
  selectMarketingVisiblePlans,
} from './funnelLogic';
import { evaluateSmsAgainstSession } from './testVerification';
import {
  evaluateWorkerSessionCreation,
  evaluateWorkerSmsMatch,
  isWorkerStoreSuspended,
  WORKER_STORE_SUSPENDED_ERROR_BN,
  WORKER_STORE_SUSPENDED_HOSTED_MSG_BN,
} from '../../worker/payment-worker.js';
import type { PayPlanDoc, PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import { PLATFORM_SUBSCRIPTION_STORE_ID } from '../types/payment';

function makeStore(overrides: Partial<PayStoreDoc> = {}): PayStoreDoc {
  return {
    id: 'store_merchant_1',
    accountId: 'acc_merchant_1',
    name: 'টেস্ট শপ',
    nameEn: 'Test Shop',
    type: 'customer',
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

function makePlan(overrides: Partial<PayPlanDoc> = {}): PayPlanDoc {
  return {
    id: 'plan_1',
    name: 'স্টার্টার',
    priceMonthly: 299,
    priceYearly: 2990,
    storeLimit: 1,
    dailySessionCap: 100,
    deviceLimit: 1,
    visibleOnMarketing: true,
    archived: false,
    highlight: false,
    sortOrder: 1,
    features: {
      rotation: false,
      branding: false,
      embedded: false,
      apiAccess: true,
      woocommerce: false,
      analytics: true,
      csvExport: false,
      manualMatch: true,
      members: 0,
    },
    customPerks: [],
    createdAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Prompt 60 — Super Admin All Stores: Suspend / Activate', () => {
  it('resolves exact chip and single button for active, suspended, and platform stores', () => {
    const activeMerchant = makeStore({ id: 'store_a', suspended: false });
    const suspendedMerchant = makeStore({ id: 'store_b', suspended: true });
    const platformStore = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
      suspended: true, // even if dirty field were set, platform store is never suspended
    });

    const activeCtrl = resolveAdminStoreRowControl(activeMerchant, true);
    assert.equal(activeCtrl.chipLabelBn, 'সক্রিয়');
    assert.equal(activeCtrl.chipVariant, 'active');
    assert.equal(activeCtrl.actionType, 'suspend');
    assert.equal(activeCtrl.actionLabelBn, 'স্থগিত করুন');
    assert.equal(activeCtrl.requiresConfirmDialog, true);

    const suspendedCtrl = resolveAdminStoreRowControl(suspendedMerchant, true);
    assert.equal(suspendedCtrl.chipLabelBn, 'স্থগিত');
    assert.equal(suspendedCtrl.chipVariant, 'suspended');
    assert.equal(suspendedCtrl.actionType, 'unsuspend');
    assert.equal(suspendedCtrl.actionLabelBn, 'স্থগিত তুলুন');
    assert.equal(suspendedCtrl.requiresConfirmDialog, false);

    const platformCtrl = resolveAdminStoreRowControl(platformStore, true);
    assert.equal(platformCtrl.isPlatform, true);
    assert.equal(platformCtrl.hasLifecycleControls, false);
    assert.equal(platformCtrl.actionType, null);
    assert.equal(platformCtrl.actionLabelBn, null);
    assert.equal(platformCtrl.requiresConfirmDialog, false);
    assert.equal(isStoreSuspended(platformStore), false);

    // Read-only admin sees status pill without action control
    const readOnlyCtrl = resolveAdminStoreRowControl(activeMerchant, false);
    assert.equal(readOnlyCtrl.chipLabelBn, 'সক্রিয়');
    assert.equal(readOnlyCtrl.actionType, null);
    assert.equal(readOnlyCtrl.actionLabelBn, null);
  });

  it('blocks new session creation and SMS matching on a suspended store, and restores when unsuspended', () => {
    const suspendedStore = makeStore({ suspended: true, status: 'suspended' });
    const activeStore = makeStore({ suspended: false, status: 'active' });

    assert.throws(
      () => assertStoreCanCreateSession(suspendedStore),
      (err: Error) => err.message === STORE_SUSPENDED_SESSION_ERROR_BN
    );
    assert.throws(
      () => assertStoreCanMatchSms(suspendedStore),
      (err: Error) => err.message === STORE_SUSPENDED_SMS_PAUSED_BN && err.message.includes('স্থগিত')
    );

    assert.doesNotThrow(() => assertStoreCanCreateSession(activeStore));
    assert.doesNotThrow(() => assertStoreCanMatchSms(activeStore));
  });

  it('writes complete audit entries for suspend & unsuspend and rejects platform store', () => {
    const merchantStore = makeStore({ id: 'store_77', name: 'রহিম স্টোর' });
    const actor = {
      actorAccountId: 'acc_admin',
      actorEmail: 'owner@payverify.bd',
      actorName: 'Owner',
    };

    const suspendAudit = buildStoreSuspensionAuditEntry({
      actId: 'act_1',
      actor,
      store: merchantStore,
      suspended: true,
      nowMs: 1_750_000_000_000,
    });
    assert.equal(suspendAudit.action, 'suspend_store');
    assert.equal(suspendAudit.targetType, 'store');
    assert.equal(suspendAudit.targetId, 'store_77');
    assert.equal(suspendAudit.detail, 'রহিম স্টোর: সক্রিয় → স্থগিত');

    const unsuspendAudit = buildStoreSuspensionAuditEntry({
      actId: 'act_2',
      actor,
      store: { ...merchantStore, suspended: true, status: 'suspended' },
      suspended: false,
      nowMs: 1_750_000_050_000,
    });
    assert.equal(unsuspendAudit.action, 'unsuspend_store');
    assert.equal(unsuspendAudit.targetType, 'store');
    assert.equal(unsuspendAudit.targetId, 'store_77');
    assert.equal(unsuspendAudit.detail, 'রহিম স্টোর: স্থগিত → সক্রিয়');

    const platformStore = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
    });
    assert.throws(() =>
      buildStoreSuspensionAuditEntry({
        actId: 'act_3',
        actor,
        store: platformStore,
        suspended: true,
      })
    );
  });

  it('enforces store suspension in Worker session creation and SMS matching, and allows match after unsuspending', () => {
    const suspendedStore = makeStore({ suspended: true, status: 'suspended' });
    const activeStore = makeStore({ suspended: false, status: 'active' });
    const platformStore = makeStore({
      id: PLATFORM_SUBSCRIPTION_STORE_ID,
      accountId: 'platform',
      type: 'platform',
      suspended: true,
    });

    assert.equal(isWorkerStoreSuspended(suspendedStore), true);
    assert.equal(isWorkerStoreSuspended(activeStore), false);
    assert.equal(isWorkerStoreSuspended(platformStore), false);

    const createBlocked = evaluateWorkerSessionCreation({
      store: suspendedStore,
      amountPaisa: 50000,
    });
    assert.equal(createBlocked.ok, false);
    assert.equal(createBlocked.httpStatus, 403);
    assert.equal(createBlocked.code, 'store_inactive');
    assert.equal(createBlocked.error, WORKER_STORE_SUSPENDED_ERROR_BN);
    assert.equal(createBlocked.hostedMessageBn, WORKER_STORE_SUSPENDED_HOSTED_MSG_BN);

    const createAllowed = evaluateWorkerSessionCreation({
      store: activeStore,
      amountPaisa: 50000,
    });
    assert.equal(createAllowed.ok, true);

    const nowMs = Date.now();
    const session = {
      id: 'sess_open_1',
      accountId: 'acc_merchant_1',
      storeId: 'store_merchant_1',
      status: 'waiting',
      method: 'bkash',
      number: '01711223344',
      payablePaisa: 50000,
      expiresAtMs: nowMs + 600_000,
      isTest: false,
    };
    const sms = {
      id: 'sms_1',
      accountId: 'acc_merchant_1',
      storeId: 'store_merchant_1',
      method: 'bkash',
      amountPaisa: 50000,
      trxId: 'TX99887766',
      receiverNumber: '01711223344',
      simulated: false,
    };

    const pausedMatch = evaluateWorkerSmsMatch({
      session,
      sms,
      store: suspendedStore as unknown as null,
      nowMs,
      usedTrxIds: new Set<string>(),
      storeWebhookUrl: '',
    });
    assert.equal(pausedMatch.ok, false);
    assert.equal(pausedMatch.httpStatus, 423);
    assert.equal(pausedMatch.failureCode, 'store_inactive');

    const resumedMatch = evaluateWorkerSmsMatch({
      session,
      sms,
      store: activeStore as unknown as null,
      nowMs,
      usedTrxIds: new Set<string>(),
      storeWebhookUrl: '',
    });
    assert.equal(resumedMatch.ok, true);
  });

  it('pauses local test verification SMS matching when storeSuspended is true', () => {
    const nowMs = Date.now();
    const session: PaySessionDoc = {
      id: 'sess_test_1',
      accountId: 'acc_1',
      storeId: 'store_1',
      orderId: 'TEST-1',
      method: 'bkash',
      number: '01711223344',
      amountPaisa: 10000,
      payablePaisa: 10000,
      status: 'waiting',
      trxId: null,
      sender: null,
      createdAtMs: nowMs - 5000,
      expiresAtMs: nowMs + 600_000,
      paidAtMs: null,
      source: 'manual',
      webhookFired: false,
      isTest: true,
      testType: 'simulation',
    };
    const sms: PaySmsDoc = {
      id: 'sms_sim_1',
      accountId: 'acc_1',
      storeId: 'store_1',
      method: 'bkash',
      amountPaisa: 10000,
      trxId: 'SIM998877',
      sender: '01700000000',
      smsTimeMs: nowMs,
      raw: 'test',
      receivedAtMs: nowMs,
      matchResult: 'unmatched',
      matched: false,
      sessionId: null,
      simulated: true,
    };

    const result = evaluateSmsAgainstSession({
      session,
      sms,
      usedTrxIds: new Set(),
      storeSuspended: true,
      nowMs,
    });
    assert.equal(result.ok, false);
    assert.equal(result.failureCode, 'store_suspended');
  });
});

describe('Prompt 61 — Public Landing Plans: One Source & Honest States', () => {
  it('filters visible non-archived plans and sorts deterministically by sortOrder then createdAtMs', () => {
    const pHidden = makePlan({ id: 'p_hidden', visibleOnMarketing: false, sortOrder: 0 });
    const pArchived = makePlan({ id: 'p_archived', visibleOnMarketing: true, archived: true, sortOrder: 1 });
    const pPro = makePlan({ id: 'p_pro', name: 'প্রো', sortOrder: 3, createdAtMs: 100 });
    const pStarter = makePlan({ id: 'p_starter', name: 'স্টার্টার', sortOrder: 1, createdAtMs: 200 });
    const pStandard = makePlan({ id: 'p_standard', name: 'স্ট্যান্ডার্ড', sortOrder: 2, createdAtMs: 150 });

    const selected = selectMarketingVisiblePlans([pHidden, pArchived, pPro, pStarter, pStandard]);
    assert.deepEqual(
      selected.map((p) => p.id),
      ['p_starter', 'p_standard', 'p_pro']
    );
  });

  it('never renders unpublished empty state during loading or read error — only on confirmed empty success', () => {
    const loadingState = resolvePublicPlansSectionState({
      plans: [],
      plansLoading: true,
      plansError: null,
    });
    assert.equal(loadingState.kind, 'loading');

    const errorState = resolvePublicPlansSectionState({
      plans: [],
      plansLoading: false,
      plansError: 'প্যাকেজ তালিকা লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
    });
    assert.equal(errorState.kind, 'error');
    if (errorState.kind === 'error') {
      assert.ok(errorState.errorMessageBn.includes('আবার চেষ্টা করুন'));
    }

    const emptyState = resolvePublicPlansSectionState({
      plans: [makePlan({ id: 'p_hidden', visibleOnMarketing: false })],
      plansLoading: false,
      plansError: null,
    });
    assert.equal(emptyState.kind, 'empty');

    const readyState = resolvePublicPlansSectionState({
      plans: [makePlan({ id: 'p_visible', visibleOnMarketing: true })],
      plansLoading: false,
      plansError: null,
    });
    assert.equal(readyState.kind, 'ready');
    assert.equal(readyState.visiblePlans.length, 1);

    // Existing visible plans remain shown instead of flashing empty during background refresh/transient error
    const stableReadyDuringRefresh = resolvePublicPlansSectionState({
      plans: [makePlan({ id: 'p_visible', visibleOnMarketing: true })],
      plansLoading: true,
      plansError: 'transient error',
    });
    assert.equal(stableReadyDuringRefresh.kind, 'ready');
    assert.equal(stableReadyDuringRefresh.visiblePlans.length, 1);
  });
});
