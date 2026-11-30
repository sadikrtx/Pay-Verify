import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPlatformSubscriptionStoreSeed,
  DEFAULT_PLATFORM_CONFIG,
  filterMerchantVisibleStores,
  isPlatformOwnedStore,
  isPlatformSubscriptionSession,
  mapPlatformConfig,
  mapStore,
} from './storeMappers';
import { resolveStoreCheckoutOptions } from './checkoutFlow';
import {
  LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_DEFAULT_BKASH,
  PLATFORM_SUBSCRIPTION_STORE_DEFAULT_NAME,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PaySessionDoc,
  type PayStoreDoc,
} from '../types/payment';

test('Prompt 49: DEFAULT_PLATFORM_CONFIG and mapPlatformConfig permanently point to store_platform_subscription', () => {
  assert.equal(DEFAULT_PLATFORM_CONFIG.subscriptionStoreId, PLATFORM_SUBSCRIPTION_STORE_ID);
  assert.equal(
    mapPlatformConfig({ subscriptionStoreId: null }).subscriptionStoreId,
    PLATFORM_SUBSCRIPTION_STORE_ID
  );
  assert.equal(
    mapPlatformConfig({ subscriptionStoreId: LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID })
      .subscriptionStoreId,
    PLATFORM_SUBSCRIPTION_STORE_ID
  );
});

test('Prompt 49: buildPlatformSubscriptionStoreSeed produces platform-owned store with migrated live defaults', () => {
  const freshSeed = buildPlatformSubscriptionStoreSeed(null, 1_700_000_000_000);
  assert.equal(freshSeed.id, PLATFORM_SUBSCRIPTION_STORE_ID);
  assert.equal(freshSeed.accountId, PLATFORM_STORE_ACCOUNT_ID);
  assert.equal(freshSeed.type, 'platform');
  assert.equal(freshSeed.name, PLATFORM_SUBSCRIPTION_STORE_DEFAULT_NAME);
  assert.equal(freshSeed.numbers.bkash, PLATFORM_SUBSCRIPTION_STORE_DEFAULT_BKASH);
  assert.equal(freshSeed.numberEnabled.bkash, true);
  assert.equal(freshSeed.numberEnabled.nagad, false);
  assert.equal(freshSeed.numberEnabled.rocket, false);
  assert.equal(freshSeed.numberEnabled.upay, false);
  assert.equal(freshSeed.paymentAccounts?.bkash.length, 1);
  assert.equal(freshSeed.paymentAccounts?.bkash[0].number, '01887713212');
  assert.equal(freshSeed.paymentAccounts?.bkash[0].type, 'personal');
  assert.equal(freshSeed.paymentAccounts?.bkash[0].actionType, 'send_money');
  assert.equal(freshSeed.paymentAccounts?.bkash[0].active, true);
  assert.equal(freshSeed.sessionMinutes, 15);
  assert.equal(freshSeed.uniquePaisa, true);
  assert.deepEqual(freshSeed.memberUids, []);

  // Funnel checkout resolves to bKash 01887713212 Personal Send Money
  const checkoutOpts = resolveStoreCheckoutOptions(freshSeed);
  assert.equal(checkoutOpts.length, 1);
  assert.equal(checkoutOpts[0].method, 'bkash');
  assert.equal(checkoutOpts[0].number, '01887713212');
  assert.equal(checkoutOpts[0].type, 'personal');
  assert.equal(checkoutOpts[0].actionType, 'send_money');

  // Migrating from live legacy merchant store preserves webhook & settings while switching ownership to platform
  const migrated = buildPlatformSubscriptionStoreSeed({
    accountId: 'merchant_uid_sadik',
    name: 'PayVerify Subscription',
    type: 'own',
    numbers: { bkash: '01887713212', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01887713212', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
    uniquePaisa: true,
    sessionMinutes: 15,
    webhookUrl: 'https://xadik.example.com/webhook',
    webhookSecretSet: true,
  });
  assert.equal(migrated.id, PLATFORM_SUBSCRIPTION_STORE_ID);
  assert.equal(migrated.accountId, PLATFORM_STORE_ACCOUNT_ID);
  assert.equal(migrated.type, 'platform');
  assert.equal(migrated.webhookUrl, 'https://xadik.example.com/webhook');
  assert.equal(migrated.webhookSecretSet, true);
});

test('Prompt 49: platform store is never visible in merchant store list; old store_b87236c9bb6d092a6b9c is ordinary customer store', () => {
  const platformStore = mapStore(PLATFORM_SUBSCRIPTION_STORE_ID, {
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    name: 'PayVerify Subscription',
    type: 'platform',
  });
  const legacyStore = mapStore(LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID, {
    accountId: 'uid_sadik',
    name: 'PayVerify Subscription',
    type: 'own',
  });
  const otherMerchantStore = mapStore('store_xadik_ai', {
    accountId: 'uid_sadik',
    name: 'XADIK AI',
    type: 'customer',
  });

  assert.equal(isPlatformOwnedStore(platformStore), true);
  assert.equal(isPlatformOwnedStore(legacyStore), false);
  assert.equal(legacyStore.type, 'customer');

  const merchantVisible: PayStoreDoc[] = filterMerchantVisibleStores([
    platformStore,
    legacyStore,
    otherMerchantStore,
  ]);
  assert.deepEqual(
    merchantVisible.map((s) => s.id),
    [LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID, 'store_xadik_ai']
  );
});

test('Prompt 49: subscription session history keeps past legacy store sessions alongside new platform store sessions', () => {
  const sessions: Array<Pick<PaySessionDoc, 'id' | 'storeId' | 'subscriptionItemType'>> = [
    { id: 'sess_old_sub', storeId: LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID },
    { id: 'sess_new_sub', storeId: PLATFORM_SUBSCRIPTION_STORE_ID },
    { id: 'sess_purchase_linked', storeId: 'store_other' },
    { id: 'sess_unrelated_merchant', storeId: 'store_merchant_99' },
  ];
  const purchases = [{ sessionId: 'sess_purchase_linked' }];

  const matched = sessions.filter((s) => isPlatformSubscriptionSession(s, purchases));
  assert.deepEqual(
    matched.map((s) => s.id),
    ['sess_old_sub', 'sess_new_sub', 'sess_purchase_linked']
  );
});
