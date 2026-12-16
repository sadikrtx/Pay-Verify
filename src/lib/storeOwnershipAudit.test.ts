import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditStoreOwnership,
  buildStoreOwnershipRepairPatch,
} from './storeOwnershipAudit';
import { mapStore } from './storeMappers';
import { getStorePermissions } from './platformLogic';
import {
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PayAccountDoc,
  type PayStoreDoc,
} from '../types/payment';

function makeAccount(overrides: Partial<PayAccountDoc>): PayAccountDoc {
  return {
    id: 'va9k1argUiUN98qcOgrdInvR8cX2',
    email: 'sadikrtx3060@gmail.com',
    displayName: 'Sadik',
    isSuperAdmin: true,
    planStatus: 'active',
    planTier: 'pro',
    planId: 'plan_pro',
    trialEndsAtMs: Date.now() + 86400_000,
    paidUntilMs: Date.now() + 30 * 86400_000,
    dailySessionCap: 0,
    dailySessionCapOverride: null,
    storeLimitOverride: null,
    ownedAddons: [],
    lastChangelogReadAtMs: null,
    tokensRevokedAtMs: null,
    createdAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

function makeStore(overrides: Partial<PayStoreDoc>): PayStoreDoc {
  return {
    id: 'store_768f145df283eddef695',
    accountId: 'va9k1argUiUN98qcOgrdInvR8cX2',
    ownerUid: 'va9k1argUiUN98qcOgrdInvR8cX2',
    ownerEmail: 'sadikrtx3060@gmail.com',
    rawAccountId: 'va9k1argUiUN98qcOgrdInvR8cX2',
    rawType: 'customer',
    name: 'SendX BD',
    type: 'customer',
    numbers: { bkash: '01711111111', nagad: '', rocket: '', upay: '' },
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

test('auditStoreOwnership detects healthy stores, missing owner metadata backfill, and critical owner mismatches', () => {
  const ownerAcc = makeAccount({});
  const otherAcc = makeAccount({
    id: 'merchant_uid_2',
    email: 'other@example.com',
    isSuperAdmin: false,
  });

  const healthyStore = makeStore({});
  const backfillStore = makeStore({
    id: 'store_backfill',
    name: 'Legacy Store',
    ownerUid: null,
    ownerEmail: null,
  });
  const mismatchedStore = makeStore({
    id: 'store_mismatch',
    name: 'SendX BD Old UID',
    accountId: 'stale_uid_old',
    rawAccountId: 'stale_uid_old',
    ownerUid: 'stale_uid_old',
    ownerEmail: 'sadikrtx3060@gmail.com',
  });
  const platformStore = makeStore({
    id: PLATFORM_SUBSCRIPTION_STORE_ID,
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    rawAccountId: PLATFORM_STORE_ACCOUNT_ID,
    type: 'platform',
    rawType: 'platform',
    name: 'PayVerify Subscription',
  });

  const summary = auditStoreOwnership(
    [platformStore, healthyStore, backfillStore, mismatchedStore],
    [ownerAcc, otherAcc]
  );

  assert.equal(summary.totalMerchantStores, 3);
  assert.equal(summary.healthyCount, 1);
  assert.equal(summary.criticalCount, 1);
  assert.equal(summary.backfillCount, 1);
  assert.equal(summary.items[0].store.id, 'store_mismatch');
  assert.equal(summary.items[0].severity, 'critical');
  assert.equal(summary.items[0].suggestedAccountId, ownerAcc.id);
  assert.equal(summary.items[1].store.id, 'store_backfill');
  assert.equal(summary.items[1].severity, 'backfill');
  assert.equal(summary.items[1].suggestedAccountId, ownerAcc.id);
});

test('buildStoreOwnershipRepairPatch outputs strictly admin-only ownership fields and normalizes platform type to customer', () => {
  const ownerAcc = makeAccount({});
  const patch = buildStoreOwnershipRepairPatch(
    { type: 'platform', rawType: 'platform' },
    ownerAcc
  );
  assert.deepEqual(patch, {
    accountId: 'va9k1argUiUN98qcOgrdInvR8cX2',
    ownerUid: 'va9k1argUiUN98qcOgrdInvR8cX2',
    ownerEmail: 'sadikrtx3060@gmail.com',
    type: 'customer',
  });
  assert.deepEqual(Object.keys(patch).sort(), ['accountId', 'ownerEmail', 'ownerUid', 'type']);
});

test('auditStoreOwnership flags non-lowercase rawOwnerEmail casing for backfill normalization', () => {
  const ownerAcc = makeAccount({
    id: 'merchant_uid_case',
    email: 'Merchant.Owner@Gmail.com',
    isSuperAdmin: false,
  });
  const storeUpperEmail = makeStore({
    id: 'store_upper_email',
    accountId: 'merchant_uid_case',
    rawAccountId: 'merchant_uid_case',
    ownerUid: 'merchant_uid_case',
    ownerEmail: 'merchant.owner@gmail.com',
    rawOwnerEmail: 'Merchant.Owner@Gmail.com',
  });

  const summary = auditStoreOwnership([storeUpperEmail], [ownerAcc]);
  assert.equal(summary.totalMerchantStores, 1);
  assert.equal(summary.backfillCount, 1);
  assert.equal(summary.items[0].codes.includes('missing_owner_metadata'), true);
  assert.equal(summary.items[0].suggestedOwnerEmail, 'merchant.owner@gmail.com');
});

test('mapStore, getStorePermissions, and auditStoreOwnership resolve legacy ownerId and merchantId fields safely', () => {
  const merchantAcc = makeAccount({
    id: 'uid_merchant_legacy',
    email: 'legacy.shop@gmail.com',
    isSuperAdmin: false,
  });
  const otherAcc = makeAccount({
    id: 'uid_stranger',
    email: 'stranger@gmail.com',
    isSuperAdmin: false,
  });

  const mappedOwnerId = mapStore('store_legacy_owner_id', {
    ownerId: 'uid_merchant_legacy',
    name: 'SendX BD',
    type: 'customer',
  });
  const mappedMerchantId = mapStore('store_legacy_merchant_id', {
    merchantId: 'uid_merchant_legacy',
    name: 'XADIK AI',
    type: 'customer',
  });

  assert.equal(mappedOwnerId.legacyOwnerId, 'uid_merchant_legacy');
  assert.equal(mappedOwnerId.accountId, 'uid_merchant_legacy');
  assert.equal(getStorePermissions(mappedOwnerId, merchantAcc).canEditSettings, true);
  assert.equal(getStorePermissions(mappedOwnerId, otherAcc).canEditSettings, false);

  assert.equal(mappedMerchantId.legacyMerchantId, 'uid_merchant_legacy');
  assert.equal(mappedMerchantId.accountId, 'uid_merchant_legacy');
  assert.equal(getStorePermissions(mappedMerchantId, merchantAcc).canEditSettings, true);
  assert.equal(getStorePermissions(mappedMerchantId, otherAcc).canEditSettings, false);

  const audit = auditStoreOwnership([mappedOwnerId, mappedMerchantId], [merchantAcc]);
  assert.equal(audit.criticalCount, 2);
  assert.equal(audit.items[0].suggestedAccountId, 'uid_merchant_legacy');
  assert.equal(audit.items[1].suggestedAccountId, 'uid_merchant_legacy');
});
