import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEnabledStoreNumberIndex,
  matchStoreIdByReceivingNumber,
  normalizeReceivingPhone,
  partitionSmsForStore,
  planSmsStoreReattribution,
} from './merchantTruth';
import { computeDashboardMetrics } from './money';
import { mapSms } from './storeMappers';
import type { PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import {
  buildWorkerSmsLogDocument,
  extractWorkerReceivingNumber,
  resolveWorkerSmsStoreIdByReceivingNumber,
} from '../../worker/payment-worker.js';

function makeStore(overrides: Partial<PayStoreDoc> & { id: string }): PayStoreDoc {
  return {
    accountId: 'acc_merchant_1',
    name: 'Test Store',
    nameEn: 'Test Store',
    type: 'customer',
    numbers: { bkash: '', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
    paymentAccounts: { bkash: [], nagad: [], rocket: [], upay: [] },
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

function makeSms(overrides: Partial<PaySmsDoc>): PaySmsDoc {
  return {
    id: 'sms_1',
    accountId: 'acc_merchant_1',
    storeId: null,
    receiverNumber: null,
    method: 'bkash',
    amountPaisa: 498900,
    sender: '01755667788',
    trxId: 'DKT25YZVH0',
    smsTimeMs: 1_764_431_460_000,
    receivedAtMs: 1_764_431_460_000,
    raw: 'You have received Tk 4,989.00 from 01755667788. Fee Tk 0.00. Balance Tk 19,200.00. TrxID DKT25YZVH0 at 29/11/2026 15:51',
    matchResult: 'unmatched',
    matched: false,
    dismissed: false,
    sessionId: null,
    simulated: false,
    ...overrides,
  };
}

test('Prompt 64 #1 (Worker): fresh SMS to a receiving number enabled on exactly ONE store is attributed at log time', () => {
  const storeA = makeStore({
    id: 'store_a',
    numbers: { bkash: '01711223344', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });
  const storeB = makeStore({
    id: 'store_b',
    numbers: { bkash: '01799887766', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01799887766', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });

  // Incoming bKash SMS to +8801711223344 (enabled ONLY on store_a)
  const doc = buildWorkerSmsLogDocument({
    accountId: 'acc_merchant_1',
    accountStores: [storeA, storeB],
    sms: {
      method: 'bkash',
      amountPaisa: 498900,
      sender: '01755667788',
      receivingNumber: '+8801711223344',
      trxId: 'DKT25YZVH0',
      raw: 'You have received Tk 4,989.00 from 01755667788. TrxID DKT25YZVH0',
    },
    matchResult: 'unmatched',
    nowMs: 1_764_431_460_000,
  });

  assert.equal(doc.storeId, 'store_a');
  assert.equal(doc.receiverNumber, '01711223344');
  assert.equal(doc.attributionReason, 'unique_receiving_number');
  assert.equal(extractWorkerReceivingNumber({ simNumber: '8801711223344' }), '01711223344');
});

test('Prompt 64 #1 (Worker): disabled number on Store B does NOT cause ambiguity when Store A has it enabled', () => {
  const storeA = makeStore({
    id: 'store_a',
    numbers: { bkash: '01711223344', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
  });
  const storeBDisabled = makeStore({
    id: 'store_b',
    numbers: { bkash: '01711223344', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
  });

  const res = resolveWorkerSmsStoreIdByReceivingNumber({
    accountId: 'acc_merchant_1',
    accountStores: [storeA, storeBDisabled],
    sms: { method: 'bkash', receiverNumber: '01711223344' },
  });

  assert.equal(res.storeId, 'store_a');
  assert.equal(res.attributionReason, 'unique_receiving_number');
});

test('Prompt 64 #1 & #2: SMS to a number shared by two stores stays unattributed, visible in inbox, SMS log, and Overview count', () => {
  const storeA = makeStore({
    id: 'store_a',
    numbers: { bkash: '01711223344', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });
  const storeB = makeStore({
    id: 'store_b',
    numbers: { bkash: '01799887766', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01799887766', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });

  const workerResult = resolveWorkerSmsStoreIdByReceivingNumber({
    accountId: 'acc_merchant_1',
    accountStores: [storeA, storeB],
    sms: { method: 'nagad', receiverNumber: '01811223344' },
  });
  assert.equal(workerResult.storeId, null);
  assert.equal(workerResult.attributionReason, 'ambiguous_shared_number');

  const sharedSms = makeSms({
    id: 'sms_shared',
    storeId: null,
    receiverNumber: '01811223344',
    method: 'nagad',
    amountPaisa: 125000,
    trxId: 'NGD88SHARED1',
  });

  const partA = partitionSmsForStore([sharedSms], 'store_a', [], [storeA, storeB]);
  assert.equal(partA.storeUnmatchedRealSms.length, 0);
  assert.equal(partA.unattributedUnmatchedRealSms.length, 1);
  assert.equal(partA.unattributedRealSms.length, 1);
  assert.equal(partA.totalVisibleUnmatchedRealCount, 1);

  // Overview metrics combine store + unattributed so it NEVER says 0 while orphans exist
  const overviewMetrics = computeDashboardMetrics(
    [],
    [...partA.storeUnmatchedRealSms, ...partA.unattributedUnmatchedRealSms],
    Date.now()
  );
  assert.equal(overviewMetrics.unmatchedSmsCount, 1);

  // Empty state is ONLY allowed when totalVisibleUnmatchedRealCount === 0
  const afterDismissPart = partitionSmsForStore(
    [{ ...sharedSms, dismissed: true }],
    'store_a',
    [],
    [storeA, storeB]
  );
  assert.equal(afterDismissPart.totalVisibleUnmatchedRealCount, 0);
});

test('Prompt 64 #3: existing ৳4,989 SMS (TrxID DKT25YZVH0) is re-attributed by receiving-number rule and unattributed SMS are never deleted', () => {
  const storeA = makeStore({
    id: 'store_a',
    numbers: { bkash: '01711223344', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });
  const storeB = makeStore({
    id: 'store_b',
    numbers: { bkash: '01799887766', nagad: '01811223344', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: true, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01799887766', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [{ number: '01811223344', type: 'personal', actionType: 'send_money', active: true }],
      rocket: [],
      upay: [],
    },
  });

  // Mapped from Firestore doc where Worker stored simNumber/receiverNumber without storeId
  const sms4989 = mapSms('sms_4989', {
    accountId: 'acc_merchant_1',
    storeId: null,
    simNumber: '+8801711223344',
    method: 'bkash',
    amountPaisa: 498900,
    sender: '01755667788',
    trxId: 'DKT25YZVH0',
    smsTime: 1_764_431_460_000,
    receivedAt: 1_764_431_460_000,
    raw: 'You have received Tk 4,989.00 from 01755667788. Balance Tk 19,200.00. TrxID DKT25YZVH0',
    matchResult: 'unmatched',
    matched: false,
    dismissed: false,
  });
  assert.equal(sms4989.receiverNumber, '01711223344');

  const smsShared = makeSms({
    id: 'sms_shared',
    storeId: null,
    receiverNumber: '01811223344',
    method: 'nagad',
    trxId: 'NGD88SHARED1',
  });
  const smsUnknown = makeSms({
    id: 'sms_unknown',
    storeId: null,
    receiverNumber: '01600000000',
    method: 'bkash',
    trxId: 'UNKNOWN999',
  });

  const patches = planSmsStoreReattribution({
    smsList: [sms4989, smsShared, smsUnknown],
    accountSessions: [] as PaySessionDoc[],
    ownedStores: [storeA, storeB],
    accountId: 'acc_merchant_1',
  });

  // Only the unique-number ৳4,989 SMS gets attributed to store_a; shared & unknown stay intact (never deleted)
  assert.deepEqual(patches, [{ smsId: 'sms_4989', storeId: 'store_a' }]);

  // Idempotent on second run after patch applied
  const patchedList = [
    { ...sms4989, storeId: 'store_a' },
    smsShared,
    smsUnknown,
  ];
  const secondRun = planSmsStoreReattribution({
    smsList: patchedList,
    accountSessions: [],
    ownedStores: [storeA, storeB],
    accountId: 'acc_merchant_1',
  });
  assert.deepEqual(secondRun, []);

  // Partition for store_a shows ৳4,989 in store inbox + shared & unknown in unattributed group
  const partA = partitionSmsForStore(patchedList, 'store_a', [], [storeA, storeB]);
  assert.equal(partA.storeUnmatchedRealSms.length, 1);
  assert.equal(partA.storeUnmatchedRealSms[0].trxId, 'DKT25YZVH0');
  assert.equal(partA.unattributedUnmatchedRealSms.length, 2);
  assert.equal(partA.totalVisibleUnmatchedRealCount, 3);
});

test('Prompt 64 security: cross-account stores never attribute another merchant account SMS', () => {
  const otherMerchantStore = makeStore({
    id: 'store_other_merchant',
    accountId: 'acc_merchant_OTHER',
    numbers: { bkash: '01711223344', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    paymentAccounts: {
      bkash: [{ number: '01711223344', type: 'personal', actionType: 'send_money', active: true }],
      nagad: [],
      rocket: [],
      upay: [],
    },
  });

  const workerRes = resolveWorkerSmsStoreIdByReceivingNumber({
    accountId: 'acc_merchant_1',
    accountStores: [otherMerchantStore],
    sms: { accountId: 'acc_merchant_1', method: 'bkash', receiverNumber: '01711223344' },
  });
  assert.equal(workerRes.storeId, null);

  const webPatches = planSmsStoreReattribution({
    smsList: [makeSms({ id: 'sms_1', accountId: 'acc_merchant_1', receiverNumber: '01711223344' })],
    accountSessions: [],
    ownedStores: [otherMerchantStore],
    accountId: 'acc_merchant_1',
  });
  assert.deepEqual(webPatches, []);

  // Phone normalization edge cases
  assert.equal(normalizeReceivingPhone('+880 1711-223344'), '01711223344');
  assert.equal(normalizeReceivingPhone('1711223344'), '01711223344');
  assert.equal(normalizeReceivingPhone('not-a-phone'), null);

  const idx = buildEnabledStoreNumberIndex([otherMerchantStore]);
  assert.equal(matchStoreIdByReceivingNumber('01711223344', 'bkash', idx), 'store_other_merchant');
  assert.equal(matchStoreIdByReceivingNumber('01711223344', 'nagad', idx), null);
});
