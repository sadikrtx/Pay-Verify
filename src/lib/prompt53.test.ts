import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStoreCardMetrics,
  filterActivePairingTokens,
  formatIsoDateBn,
  getMerchantPlanBadgeLabel,
  getMerchantStoreRoleLabel,
  resolveLatestSignInMs,
} from './merchantTruth';
import { computeSetupChecklist } from './platformLogic';
import type { PayDeviceDoc, PaySessionDoc, PayStoreDoc } from '../types/payment';

const NOW = 1_764_430_000_000;

function makeStore(overrides: Partial<PayStoreDoc> = {}): PayStoreDoc {
  return {
    id: 'store_1',
    accountId: 'acc_1',
    name: 'Test Store',
    type: 'own',
    storeKeyHash: 'a'.repeat(64),
    numbers: { bkash: '01887713212', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    uniquePaisa: false,
    sessionMinutes: 15,
    logoUrl: '',
    accentColor: '#0F766E',
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
    memberUids: [],
    memberRoles: {},
    memberEmails: {},
    createdAtMs: NOW - 10_000_000,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PaySessionDoc> = {}): PaySessionDoc {
  return {
    id: 'sess_1',
    accountId: 'acc_1',
    storeId: 'store_1',
    orderId: 'ORD-100',
    method: 'bkash',
    number: '01887713212',
    amountPaisa: 50000,
    payablePaisa: 50000,
    status: 'waiting',
    trxId: null,
    sender: null,
    createdAtMs: NOW - 60_000,
    expiresAtMs: NOW + 600_000,
    paidAtMs: null,
    source: 'kenax',
    ...overrides,
  };
}

test('Prompt 53 #2: Setup checklist reports real 5-step totalCount and plain-Bangla live step label', () => {
  const store = makeStore();
  const device: PayDeviceDoc = {
    id: 'dev_1',
    accountId: 'acc_1',
    name: 'Shop Phone',
    keyHash: 'b'.repeat(64),
    createdAtMs: NOW - 1_000_000,
    lastSeenAtMs: NOW - 10_000,
    active: true,
  };

  // 3 of 5 completed (store+numbers, app downloaded via paired device, device paired; no test/live yet)
  const partial = computeSetupChecklist(store, [device], []);
  assert.equal(partial.steps.length, 5);
  assert.equal(partial.totalCount, 5);
  assert.equal(partial.completedCount, 3);
  assert.equal(partial.allDone, false);

  const liveStep = partial.steps.find((s) => s.id === 'live');
  assert.ok(liveStep);
  assert.notEqual(liveStep.labelBn, 'লাইভ');
  assert.ok(liveStep.labelBn.includes('আসল পেমেন্ট'));
  assert.equal(liveStep.actionLabelBn, 'API গাইড দেখুন');
});

test('Prompt 53 #3: computeStoreCardMetrics distinguishes never-used store vs active store and respects single pending rule', () => {
  const emptyMetrics = computeStoreCardMetrics([], NOW);
  assert.equal(emptyMetrics.activePendingCount, 0);
  assert.equal(emptyMetrics.totalSessionsCount, 0);
  assert.equal(emptyMetrics.totalPaidCount, 0);
  assert.equal(emptyMetrics.totalPaidPaisa, 0);
  assert.equal(emptyMetrics.lastActivityMs, null);

  const sessions: PaySessionDoc[] = [
    // Active pending
    makeSession({ id: 's_active', status: 'waiting', expiresAtMs: NOW + 300_000, createdAtMs: NOW - 30_000 }),
    // Stale waiting (expired — must NOT count as pending)
    makeSession({ id: 's_stale', status: 'waiting', expiresAtMs: NOW - 5_000, createdAtMs: NOW - 900_000 }),
    // Paid session
    makeSession({
      id: 's_paid',
      status: 'paid',
      amountPaisa: 120000,
      payablePaisa: 120000,
      createdAtMs: NOW - 200_000,
      paidAtMs: NOW - 10_000,
    }),
    // Test session (must be excluded from real card metrics)
    makeSession({ id: 's_test', isTest: true, status: 'paid', amountPaisa: 99900, paidAtMs: NOW }),
  ];

  const activeMetrics = computeStoreCardMetrics(sessions, NOW);
  assert.equal(activeMetrics.activePendingCount, 1);
  assert.equal(activeMetrics.totalSessionsCount, 3);
  assert.equal(activeMetrics.totalPaidCount, 1);
  assert.equal(activeMetrics.totalPaidPaisa, 120000);
  assert.equal(activeMetrics.lastActivityMs, NOW - 10_000);
});

test('Prompt 53 #4: Merchant portal never displays "সুপার অ্যাডমিন" badges', () => {
  assert.equal(
    getMerchantPlanBadgeLabel({ code: 'active', labelBn: 'সুপার অ্যাডমিন' }),
    'সক্রিয়'
  );
  assert.equal(
    getMerchantPlanBadgeLabel({ code: 'trial_active', labelBn: 'ট্রায়াল (১০ দিন বাকি)' }),
    'ট্রায়াল (১০ দিন বাকি)'
  );
  assert.equal(getMerchantStoreRoleLabel('সুপার অ্যাডমিন'), 'মালিক');
  assert.equal(getMerchantStoreRoleLabel('ম্যানেজার'), 'ম্যানেজার');
});

test('Prompt 53 #4: resolveLatestSignInMs uses login history first so summary matches history table', () => {
  const history = [
    { createdAtMs: 1_764_430_000_000 }, // 11:47 PM
    { createdAtMs: 1_764_429_220_000 }, // 11:34 PM
  ];
  // Even if Firebase authMetadata has an older sign-in time, summary matches history[0]
  assert.equal(
    resolveLatestSignInMs(history, new Date(1_764_429_220_000).toISOString()),
    1_764_430_000_000
  );
  // Falls back to authMetadata only when loginHistory is empty
  assert.equal(
    resolveLatestSignInMs([], new Date(1_764_429_220_000).toISOString()),
    1_764_429_220_000
  );
  assert.equal(resolveLatestSignInMs([], null), null);
});

test('Prompt 53 #4: formatIsoDateBn renders clean Bangla calendar date instead of MM/DD/YYYY', () => {
  assert.equal(formatIsoDateBn('2026-11-29'), '২৯ নভে ২০২৬');
  assert.equal(formatIsoDateBn('2026-01-05'), '৫ জানু ২০২৬');
});

test('Prompt 53 #5: filterActivePairingTokens hides used and expired tokens automatically and keeps at most 1 active token', () => {
  const tokens = [
    { id: 't_used', usedAtMs: NOW - 10_000, expiresAtMs: NOW + 500_000, createdAtMs: NOW - 20_000 },
    { id: 't_expired', usedAtMs: null, expiresAtMs: NOW - 1_000, createdAtMs: NOW - 600_000 },
    { id: 't_active_old', usedAtMs: null, expiresAtMs: NOW + 120_000, createdAtMs: NOW - 50_000 },
    { id: 't_active_new', usedAtMs: null, expiresAtMs: NOW + 540_000, createdAtMs: NOW - 5_000 },
  ];

  const active = filterActivePairingTokens(tokens, NOW);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, 't_active_new');

  const noneActive = filterActivePairingTokens(tokens.slice(0, 2), NOW);
  assert.equal(noneActive.length, 0);
});
