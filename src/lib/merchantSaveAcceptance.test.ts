import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  enforceEnabledRequiresSavedNumber,
  normalizePaymentAccounts,
  syncLegacyNumbersFromAccounts,
} from './checkoutFlow';
import { mapStore } from './storeMappers';
import { getStorePermissions } from './platformLogic';
import { formatFirestoreErrorMessageBn, DEFAULT_PERMISSION_DENIED_BN } from './firestoreErrorFormat';
import { createStoreViaWorker, saveStoreViaWorker } from './workerClient';
import type { PayAccountDoc, PayStoreDoc, PaymentAccountsMap, WalletEnabledMap } from '../types/payment';
// Import pure server-side Worker authorization & payload validation helpers directly
import {
  verifyWorkerStoreOwner,
  validateWorkerPaymentMethodsPayload,
  validateWorkerStoreCreatePayload,
  validateWorkerStoreSettingsPayload,
  validateWorkerStoreWebhookPayload,
  validateWorkerStoreKeyRotationPayload,
} from '../../worker/payment-worker.js';

interface MockFirestoreDb {
  stores: Map<string, Record<string, unknown>>;
  accounts: Map<string, Record<string, unknown>>;
}

function createInitialStoreDoc(overrides: {
  id: string;
  accountId: string;
  ownerUid?: string | null;
  ownerEmail?: string | null;
  name: string;
  bkashNumber: string;
}): Record<string, unknown> {
  return {
    accountId: overrides.accountId,
    ...(overrides.ownerUid !== undefined ? { ownerUid: overrides.ownerUid } : {}),
    ...(overrides.ownerEmail !== undefined ? { ownerEmail: overrides.ownerEmail } : {}),
    name: overrides.name,
    type: 'customer',
    paymentAccounts: {
      bkash: [{ number: overrides.bkashNumber, type: 'personal', actionType: 'send_money', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
    numbers: { bkash: overrides.bkashNumber, nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    uniquePaisa: false,
    sessionMinutes: 15,
    storeKeyHash: 'a'.repeat(64),
    webhookUrl: '',
    webhookSecretSet: false,
    logoUrl: '',
    accentColor: '#0F766E',
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    createdAt: 1_700_000_000_000,
  };
}

function makeAccountDoc(overrides: Partial<PayAccountDoc> & { id: string; email: string }): PayAccountDoc {
  return {
    displayName: 'Merchant',
    isSuperAdmin: false,
    planStatus: 'trial',
    planTier: 'basic',
    planId: 'plan_free',
    trialEndsAtMs: Date.now() - 86_400_000, // Even expired trial must still allow saving payment numbers
    paidUntilMs: null,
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

/**
 * Simulates the real Cloudflare Worker save endpoint end-to-end against an in-memory
 * Firestore document store, executing the exact production `verifyWorkerStoreOwner` +
 * `validateWorkerPaymentMethodsPayload` logic and persisting only the validated patch.
 */
function createWorkerSaveFetchStub(
  db: MockFirestoreDb,
  tokenToClaims: Map<string, { uid: string; email: string; emailVerified: boolean }>
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = String(input);
    const match = urlStr.match(/\/store\/([^/]+)\/(payment-methods|settings|webhook|rotate-key)$/);
    assert.ok(match, `Unexpected URL called: ${urlStr}`);
    const [, storeId, action] = match;

    const headers = new Headers(init?.headers);
    const auth = headers.get('Authorization') || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    const claims = tokenToClaims.get(token);
    if (!claims) {
      return new Response(
        JSON.stringify({ ok: false, code: 'invalid_token', error: 'সেশন মেয়াদোত্তীর্ণ হয়েছে।' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    const validated: {
      ok: boolean;
      error?: string;
      httpStatus?: number;
      patch?: Record<string, unknown>;
    } =
      action === 'payment-methods'
        ? validateWorkerPaymentMethodsPayload(body)
        : action === 'settings'
          ? validateWorkerStoreSettingsPayload(body)
          : action === 'webhook'
            ? validateWorkerStoreWebhookPayload(body)
            : validateWorkerStoreKeyRotationPayload(body);

    if (!validated.ok) {
      return new Response(
        JSON.stringify({ ok: false, code: 'validation_error', error: validated.error }),
        { status: validated.httpStatus || 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const storeDoc = db.stores.get(storeId) || null;
    const callerAccountDoc = db.accounts.get(claims.uid) || null;
    const ownerAccountDoc =
      storeDoc && typeof storeDoc.accountId === 'string' && storeDoc.accountId !== claims.uid
        ? db.accounts.get(storeDoc.accountId) || null
        : null;

    const ownership = (
      verifyWorkerStoreOwner as (args: {
        store: Record<string, unknown> | null;
        authClaims: { uid: string; email: string; emailVerified: boolean };
        callerAccountDoc: Record<string, unknown> | null;
        ownerAccountDoc: Record<string, unknown> | null;
        requirePrimaryOwner: boolean;
      }) => { ok: boolean; role?: string; code?: string; error?: string; httpStatus?: number }
    )({
      store: storeDoc,
      authClaims: claims,
      callerAccountDoc,
      ownerAccountDoc,
      requirePrimaryOwner: action === 'rotate-key',
    });

    if (!ownership.ok) {
      return new Response(
        JSON.stringify({ ok: false, code: ownership.code, error: ownership.error }),
        { status: ownership.httpStatus || 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Persist validated patch into simulated Firestore document
    db.stores.set(storeId, {
      ...storeDoc,
      ...validated.patch,
      updatedAt: Date.now(),
    });

    return new Response(
      JSON.stringify({ ok: true, storeId, action, role: ownership.role, updatedAtMs: Date.now() }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;
}

function reloadStore(db: MockFirestoreDb, storeId: string): PayStoreDoc {
  const raw = db.stores.get(storeId);
  assert.ok(raw, `Store ${storeId} must exist`);
  return mapStore(storeId, raw);
}

test('Acceptance Step 6: Merchant A and Merchant B add Nagad + 2nd bKash, persist after reload, edit 1, delete 1, and cross-tenant write is denied', async () => {
  const db: MockFirestoreDb = {
    stores: new Map(),
    accounts: new Map(),
  };

  // Merchant A (also Super Admin, store initially has legacy missing ownerUid/ownerEmail metadata)
  const merchantA = makeAccountDoc({
    id: 'uid_merchant_a',
    email: 'sadikrtx3060@gmail.com',
    isSuperAdmin: true,
    planStatus: 'active',
  });
  // Merchant B (different Gmail, trial expired — saving payment numbers must still succeed)
  const merchantB = makeAccountDoc({
    id: 'uid_merchant_b',
    email: 'merchant.b@gmail.com',
    isSuperAdmin: false,
    planStatus: 'trial',
  });

  db.accounts.set(merchantA.id, { email: merchantA.email, isSuperAdmin: true });
  db.accounts.set(merchantB.id, { email: merchantB.email, isSuperAdmin: false });

  const storeAId = 'store_merchant_a_sendx';
  const storeBId = 'store_merchant_b_shop';

  db.stores.set(
    storeAId,
    createInitialStoreDoc({
      id: storeAId,
      accountId: merchantA.id,
      ownerUid: null, // Simulate legacy store missing ownerUid
      ownerEmail: 'SadikRTX3060@gmail.com', // Mixed case email
      name: 'SendX BD',
      bkashNumber: '01711000001',
    })
  );
  db.stores.set(
    storeBId,
    createInitialStoreDoc({
      id: storeBId,
      accountId: merchantB.id,
      ownerUid: merchantB.id,
      ownerEmail: merchantB.email,
      name: 'Shop B',
      bkashNumber: '01811000001',
    })
  );

  const tokenToClaims = new Map([
    ['token_a', { uid: merchantA.id, email: merchantA.email, emailVerified: true }],
    ['token_b', { uid: merchantB.id, email: merchantB.email, emailVerified: true }],
  ]);
  const stubFetch = createWorkerSaveFetchStub(db, tokenToClaims);
  const workerBase = 'https://pay-verify.sadikulislam45974.workers.dev';

  // --- 1. Merchant A adds a Nagad number and a second bKash number, saves, and reloads ---
  const storeABefore = reloadStore(db, storeAId);
  assert.equal(getStorePermissions(storeABefore, merchantA).canEditSettings, true);

  const accountsAAdd: PaymentAccountsMap = normalizePaymentAccounts({
    bkash: [
      { number: '01711000001', type: 'personal', actionType: 'send_money', active: true },
      { number: '01722000002', type: 'agent', actionType: 'cash_out', active: true },
    ],
    nagad: [
      { number: '01911000003', type: 'personal', actionType: 'send_money', active: true },
    ],
    rocket: [],
    upay: [],
  });
  const enabledAAdd: WalletEnabledMap = enforceEnabledRequiresSavedNumber(
    { bkash: true, nagad: true, rocket: false, upay: false },
    accountsAAdd
  );

  const resAAdd = await saveStoreViaWorker(
    workerBase,
    storeAId,
    'payment-methods',
    'token_a',
    { paymentAccounts: accountsAAdd, numberEnabled: enabledAAdd },
    stubFetch
  );
  assert.equal(resAAdd.supported, true);
  assert.equal(resAAdd.ok, true);

  // Reload Merchant A's store from DB and verify both new numbers persisted
  const storeAReloaded = reloadStore(db, storeAId);
  assert.equal(storeAReloaded.paymentAccounts?.bkash.length, 2);
  assert.equal(storeAReloaded.paymentAccounts?.bkash[1].number, '01722000002');
  assert.equal(storeAReloaded.paymentAccounts?.nagad.length, 1);
  assert.equal(storeAReloaded.paymentAccounts?.nagad[0].number, '01911000003');
  assert.equal(storeAReloaded.numberEnabled.nagad, true);

  // --- 2. Merchant B adds a Nagad number and a second bKash number, saves, and reloads ---
  const storeBBefore = reloadStore(db, storeBId);
  assert.equal(getStorePermissions(storeBBefore, merchantB).canEditSettings, true);

  const accountsBAdd: PaymentAccountsMap = normalizePaymentAccounts({
    bkash: [
      { number: '01811000001', type: 'personal', actionType: 'send_money', active: true },
      { number: '01822000002', type: 'personal', actionType: 'send_money', active: true },
    ],
    nagad: [
      { number: '01611000003', type: 'agent', actionType: 'cash_out', active: true },
    ],
    rocket: [],
    upay: [],
  });
  const enabledBAdd: WalletEnabledMap = enforceEnabledRequiresSavedNumber(
    { bkash: true, nagad: true, rocket: false, upay: false },
    accountsBAdd
  );

  const resBAdd = await saveStoreViaWorker(
    workerBase,
    storeBId,
    'payment-methods',
    'token_b',
    { paymentAccounts: accountsBAdd, numberEnabled: enabledBAdd },
    stubFetch
  );
  assert.equal(resBAdd.supported, true);
  assert.equal(resBAdd.ok, true);

  const storeBReloaded = reloadStore(db, storeBId);
  assert.equal(storeBReloaded.paymentAccounts?.bkash.length, 2);
  assert.equal(storeBReloaded.paymentAccounts?.bkash[1].number, '01822000002');
  assert.equal(storeBReloaded.paymentAccounts?.nagad.length, 1);
  assert.equal(storeBReloaded.paymentAccounts?.nagad[0].number, '01611000003');
  assert.equal(storeBReloaded.numbers.nagad, '01611000003');

  // --- 3. Edit one saved number and delete one saved number in BOTH Merchant A and Merchant B ---
  // Merchant A: edit Nagad number (01911000003 -> 01999000009) and delete 2nd bKash (01722000002)
  const accountsAEditDelete = normalizePaymentAccounts({
    bkash: [
      { number: '01711000001', type: 'personal', actionType: 'send_money', active: true },
    ],
    nagad: [
      { number: '01999000009', type: 'agent', actionType: 'cash_out', active: true },
    ],
    rocket: [],
    upay: [],
  });
  const resAEdit = await saveStoreViaWorker(
    workerBase,
    storeAId,
    'payment-methods',
    'token_a',
    {
      paymentAccounts: accountsAEditDelete,
      numberEnabled: enforceEnabledRequiresSavedNumber(enabledAAdd, accountsAEditDelete),
    },
    stubFetch
  );
  assert.equal(resAEdit.ok, true);

  const storeAAfterEdit = reloadStore(db, storeAId);
  assert.equal(storeAAfterEdit.paymentAccounts?.bkash.length, 1);
  assert.equal(storeAAfterEdit.paymentAccounts?.nagad.length, 1);
  assert.equal(storeAAfterEdit.paymentAccounts?.nagad[0].number, '01999000009');
  assert.equal(storeAAfterEdit.paymentAccounts?.nagad[0].type, 'agent');

  // Merchant B: edit 1st bKash (01811000001 -> 01855000005) and delete Nagad number
  const accountsBEditDelete = normalizePaymentAccounts({
    bkash: [
      { number: '01855000005', type: 'personal', actionType: 'send_money', active: true },
      { number: '01822000002', type: 'personal', actionType: 'send_money', active: true },
    ],
    nagad: [],
    rocket: [],
    upay: [],
  });
  const resBEdit = await saveStoreViaWorker(
    workerBase,
    storeBId,
    'payment-methods',
    'token_b',
    {
      paymentAccounts: accountsBEditDelete,
      numberEnabled: enforceEnabledRequiresSavedNumber(enabledBAdd, accountsBEditDelete),
    },
    stubFetch
  );
  assert.equal(resBEdit.ok, true);

  const storeBAfterEdit = reloadStore(db, storeBId);
  assert.equal(storeBAfterEdit.paymentAccounts?.bkash[0].number, '01855000005');
  assert.equal(storeBAfterEdit.paymentAccounts?.nagad.length, 0);
  assert.equal(storeBAfterEdit.numberEnabled.nagad, false);

  // --- 4. Merchant B attempts to modify Merchant A's store -> STRICTLY REFUSED ---
  assert.equal(getStorePermissions(storeAAfterEdit, merchantB).canEditSettings, false);
  const crossTenantRes = await saveStoreViaWorker(
    workerBase,
    storeAId,
    'payment-methods',
    'token_b',
    {
      paymentAccounts: accountsBEditDelete,
      numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    },
    stubFetch
  );
  assert.equal(crossTenantRes.supported, true);
  assert.equal(crossTenantRes.ok, false);
  assert.equal(crossTenantRes.status, 403);
  assert.ok(crossTenantRes.error && /অনুমতি/.test(crossTenantRes.error));

  // Verify Merchant A's store was NOT altered by Merchant B's refused attempt
  const storeAUnchanged = reloadStore(db, storeAId);
  assert.equal(storeAUnchanged.paymentAccounts?.bkash[0].number, '01711000001');
  assert.equal(storeAUnchanged.paymentAccounts?.nagad[0].number, '01999000009');
});

test('Server-side Worker authorization handles Super Admin updates on any store, verified ownerEmail match, and rejects protected fields', async () => {
  const db: MockFirestoreDb = {
    stores: new Map(),
    accounts: new Map(),
  };

  db.accounts.set('uid_super', { email: 'sadikrtx3060@gmail.com', isSuperAdmin: true });
  db.accounts.set('uid_new_login', { email: 'legacy.owner@gmail.com', isSuperAdmin: false });

  // Store with older sign-in UID in accountId, but matching verified ownerEmail
  db.stores.set(
    'store_legacy_email_owner',
    createInitialStoreDoc({
      id: 'store_legacy_email_owner',
      accountId: 'uid_old_deleted',
      ownerUid: 'uid_old_deleted',
      ownerEmail: 'Legacy.Owner@Gmail.com',
      name: 'Legacy Shop',
      bkashNumber: '01700000001',
    })
  );

  const tokenToClaims = new Map([
    ['token_super', { uid: 'uid_super', email: 'sadikrtx3060@gmail.com', emailVerified: true }],
    ['token_legacy_owner', { uid: 'uid_new_login', email: 'legacy.owner@gmail.com', emailVerified: true }],
  ]);
  const stubFetch = createWorkerSaveFetchStub(db, tokenToClaims);
  const workerBase = 'https://pay-verify.sadikulislam45974.workers.dev';

  // Owner with newer UID but matching verified ownerEmail can save payment methods
  const ownerRes = await saveStoreViaWorker(
    workerBase,
    'store_legacy_email_owner',
    'payment-methods',
    'token_legacy_owner',
    {
      paymentAccounts: {
        bkash: [{ number: '01700000001', type: 'personal', actionType: 'send_money', active: true }],
        nagad: [{ number: '01900000002', type: 'personal', actionType: 'send_money', active: true }],
        rocket: [],
        upay: [],
      },
      numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    },
    stubFetch
  );
  assert.equal(ownerRes.ok, true);

  // Super Admin can update any merchant store's settings/branding
  const superRes = await saveStoreViaWorker(
    workerBase,
    'store_legacy_email_owner',
    'settings',
    'token_super',
    { name: 'Legacy Shop Updated', websiteUrl: 'https://legacyshop.com' },
    stubFetch
  );
  assert.equal(superRes.ok, true);
  assert.equal(reloadStore(db, 'store_legacy_email_owner').name, 'Legacy Shop Updated');

  // Protected fields (accountId, ownerUid, planStatus, suspended, status) are strictly rejected
  for (const forbidden of [
    { accountId: 'uid_attacker' },
    { ownerUid: 'uid_attacker' },
    { ownerEmail: 'attacker@gmail.com' },
    { suspended: false },
    { status: 'active' },
    { planStatus: 'active' },
  ]) {
    const res = await saveStoreViaWorker(
      workerBase,
      'store_legacy_email_owner',
      'settings',
      'token_legacy_owner',
      { name: 'Legit Name', ...forbidden },
      stubFetch
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.ok(res.error && /সুরক্ষিত/.test(res.error));
  }

  // Friendly Bangla error formatting never leaks raw English/JSON permission errors
  const formatted = formatFirestoreErrorMessageBn(
    new Error('{"error":"Missing or insufficient permissions.","authInfo":{"userId":"abc"}}')
  );
  assert.equal(formatted, DEFAULT_PERMISSION_DENIED_BN);
  assert.ok(formatted.includes('সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন'));
  assert.ok(!formatted.includes('Missing or insufficient permissions'));
  assert.ok(!formatted.includes('{'));
});

test('Worker ownership accepts Google signInProvider and legacy ownerId/merchantId while denying non-owners, and createStoreViaWorker validates payloads', async () => {
  const googleClaims = {
    uid: 'uid_google_new',
    email: 'owner.google@gmail.com',
    emailVerified: false,
    signInProvider: 'google.com',
  };

  // Legacy ownerId store + legacy ownerEmail match with Google signInProvider
  const legacyOwnerIdRes = verifyWorkerStoreOwner({
    store: {
      accountId: '',
      ownerId: 'uid_google_new',
      name: 'SendX BD',
    },
    authClaims: { uid: 'uid_google_new', email: 'owner.google@gmail.com', emailVerified: false },
  });
  assert.equal(legacyOwnerIdRes.ok, true);
  assert.equal(legacyOwnerIdRes.role, 'primary-owner');

  const googleEmailMatchRes = verifyWorkerStoreOwner({
    store: {
      accountId: 'uid_old_session',
      ownerEmail: 'Owner.Google@gmail.com',
      name: 'XADIK AI',
    },
    authClaims: googleClaims,
  });
  assert.equal(googleEmailMatchRes.ok, true);
  assert.equal(googleEmailMatchRes.role, 'primary-owner');

  // Non-owner remains strictly denied even with Google sign-in
  const strangerRes = verifyWorkerStoreOwner({
    store: {
      accountId: 'uid_other_merchant',
      ownerUid: 'uid_other_merchant',
      ownerEmail: 'other@gmail.com',
      name: 'Other Store',
    },
    authClaims: googleClaims,
  });
  assert.equal(strangerRes.ok, false);
  assert.equal(strangerRes.httpStatus, 403);

  // Store creation Worker validation & client helper
  const createPayload = {
    id: 'store_new_test_1',
    name: 'New Test Store',
    storeKeyHash: 'b'.repeat(64),
    websiteUrl: 'https://shop.example.com',
    accentColor: '#0F766E',
  };
  const validatedCreate = validateWorkerStoreCreatePayload(createPayload, googleClaims);
  assert.equal(validatedCreate.ok, true);
  assert.equal(validatedCreate.docFields?.accountId, 'uid_google_new');
  assert.equal(validatedCreate.docFields?.ownerUid, 'uid_google_new');
  assert.equal(validatedCreate.docFields?.type, 'customer');

  const createRes = await createStoreViaWorker(
    'https://pay-verify.sadikulislam45974.workers.dev',
    'token_google',
    createPayload,
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.ok(String(input).endsWith('/store/create'));
      const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      assert.equal(parsed.id, 'store_new_test_1');
      return new Response(JSON.stringify({ ok: true, storeId: 'store_new_test_1', updatedAtMs: Date.now() }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch
  );
  assert.equal(createRes.supported, true);
  assert.equal(createRes.ok, true);
});

test('Merchant stores persist paymentCategories (card/bank/banglaQr) and bank/QR config across reloads while isolating tenants', async () => {
  const db: MockFirestoreDb = {
    stores: new Map(),
    accounts: new Map(),
  };

  db.accounts.set('uid_owner', { email: 'owner@gmail.com', isSuperAdmin: false });
  db.accounts.set('uid_other', { email: 'other@gmail.com', isSuperAdmin: false });

  db.stores.set(
    'store_sendx_bd',
    createInitialStoreDoc({
      id: 'store_sendx_bd',
      accountId: 'uid_owner',
      ownerUid: 'uid_owner',
      ownerEmail: 'owner@gmail.com',
      name: 'SendX BD',
      bkashNumber: '01711000001',
    })
  );

  const tokenToClaims = new Map([
    ['token_owner', { uid: 'uid_owner', email: 'owner@gmail.com', emailVerified: true }],
    ['token_other', { uid: 'uid_other', email: 'other@gmail.com', emailVerified: true }],
  ]);
  const stubFetch = createWorkerSaveFetchStub(db, tokenToClaims);
  const workerBase = 'https://pay-verify.sadikulislam45974.workers.dev';

  // Toggle Card & Bank ON + save Bank details
  const saveRes = await saveStoreViaWorker(
    workerBase,
    'store_sendx_bd',
    'settings',
    'token_owner',
    {
      paymentCategories: { mobileBanking: true, card: true, bank: true, banglaQr: false },
      bankDetails: {
        bankName: 'Dutch-Bangla Bank',
        accountName: 'SendX BD',
        accountNumber: '1011100012345',
        branch: 'Banani',
        routingNumber: '090260434',
      },
    },
    stubFetch
  );
  assert.equal(saveRes.ok, true);

  const reloaded = reloadStore(db, 'store_sendx_bd');
  assert.deepEqual(reloaded.paymentCategories, {
    mobileBanking: true,
    card: true,
    bank: true,
    banglaQr: false,
  });
  assert.equal(reloaded.bankDetails?.bankName, 'Dutch-Bangla Bank');
  assert.equal(reloaded.bankDetails?.accountNumber, '1011100012345');

  // Stranger cannot toggle categories on owner's store
  const denied = await saveStoreViaWorker(
    workerBase,
    'store_sendx_bd',
    'settings',
    'token_other',
    {
      paymentCategories: { mobileBanking: false, card: false, bank: false, banglaQr: false },
    },
    stubFetch
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
});

test('Merchant UI removes নিজের/কাস্টমার/মূল মালিক/ধরন বদলান badges and ignores legacy store.type in permissions', () => {
  const merchantFiles = [
    'src/components/MyStoresView.tsx',
    'src/components/StoreSettingsView.tsx',
    'src/components/MerchantPortalShell.tsx',
    'src/components/OverviewView.tsx',
    'src/components/StoreSwitcher.tsx',
  ];
  for (const rel of merchantFiles) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(!src.includes('নিজের'), `${rel} must not contain নিজের badge`);
    assert.ok(!src.includes("'কাস্টমার'"), `${rel} must not contain কাস্টমার type badge`);
    assert.ok(!src.includes('মূল মালিক'), `${rel} must not contain মূল মালিক badge`);
    assert.ok(!src.includes('ধরন বদলান'), `${rel} must not contain ধরন বদলান control`);
    assert.ok(!src.includes('ভূমিকা:'), `${rel} must not show ভূমিকা owner badge`);
  }

  // Legacy type ('own' vs 'customer') never changes merchant ownership permissions
  const owner = makeAccountDoc({ id: 'uid_owner', email: 'owner@example.com', isSuperAdmin: false });
  const ownTypeStore = mapStore('st_legacy_own', {
    accountId: 'uid_owner',
    name: 'Legacy Own',
    type: 'own',
  });
  const customerTypeStore = mapStore('st_legacy_customer', {
    accountId: 'uid_owner',
    name: 'Legacy Customer',
    type: 'customer',
  });
  assert.equal(getStorePermissions(ownTypeStore, owner).canEditSettings, true);
  assert.equal(getStorePermissions(ownTypeStore, owner).canDeleteStore, true);
  assert.equal(getStorePermissions(customerTypeStore, owner).canEditSettings, true);
  assert.equal(getStorePermissions(customerTypeStore, owner).canDeleteStore, true);
});



