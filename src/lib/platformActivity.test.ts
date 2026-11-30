import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlatformActivitySummary,
  buildPlatformSessionActivityRows,
  buildPlatformSmsLogRows,
  getPlatformUnmatchedSms,
  isStrictlyPlatformActivitySession,
  isStrictlyPlatformActivitySms,
  resolvePlatformSessionVerification,
} from './platformActivity';
import {
  LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PaySessionDoc,
  type PaySmsDoc,
  type PaySubscriptionPurchaseDoc,
} from '../types/payment';

const NOW = new Date('2026-11-30T10:00:00Z').getTime();

function makeSession(overrides: Partial<PaySessionDoc> = {}): PaySessionDoc {
  return {
    id: 'sess_1',
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
    orderId: 'SUB-1001',
    method: 'bkash',
    number: '01887713212',
    amountPaisa: 49900,
    payablePaisa: 49900,
    status: 'waiting',
    trxId: null,
    sender: null,
    createdAtMs: NOW - 60 * 60 * 1000,
    expiresAtMs: NOW - 45 * 60 * 1000,
    paidAtMs: null,
    source: 'kenax',
    ...overrides,
  };
}

function makePurchase(
  overrides: Partial<PaySubscriptionPurchaseDoc> = {}
): PaySubscriptionPurchaseDoc {
  return {
    id: 'pur_1',
    sessionId: 'sess_1',
    reference: 'REF-1',
    buyerName: 'রাহিম উদ্দিন',
    buyerPhone: '01712345678',
    planId: 'plan_standard',
    planName: 'স্ট্যান্ডার্ড',
    billingCycle: 'monthly',
    amountPaisa: 49900,
    method: 'bkash',
    status: 'pending',
    trxId: null,
    claimedAccountId: null,
    claimedEmail: null,
    createdAtMs: NOW - 60 * 60 * 1000,
    paidAtMs: null,
    expiresAtMs: null,
    claimedAtMs: null,
    ...overrides,
  };
}

function makeSms(overrides: Partial<PaySmsDoc> = {}): PaySmsDoc {
  return {
    id: 'sms_1',
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
    method: 'bkash',
    amountPaisa: 49900,
    sender: '01712345678',
    trxId: 'DKS53RC5CB',
    smsTimeMs: NOW - 30 * 60 * 1000,
    receivedAtMs: NOW - 30 * 60 * 1000,
    raw: 'You have received Tk 499.00 from 01712345678. TrxID DKS53RC5CB',
    matchResult: 'matched',
    matched: true,
    sessionId: 'sess_paid',
    ...overrides,
  };
}

test('strict scoping blocks merchant sessions and admits only platform store & subscription sessions', () => {
  const purchaseSessionIds = new Set(['sess_legacy_sub']);

  const platformOwned = makeSession({
    id: 'sess_platform',
    storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
    accountId: PLATFORM_STORE_ACCOUNT_ID,
  });
  const historicalFunnelSub = makeSession({
    id: 'sess_legacy_sub',
    storeId: LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
    accountId: 'merchant_owner_uid',
  });
  const merchantOrderOnOldStore = makeSession({
    id: 'sess_merchant_regular_old_store',
    storeId: LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
    accountId: 'merchant_owner_uid',
  });
  const otherMerchantOrder = makeSession({
    id: 'sess_xadik_ai',
    storeId: 'store_xadik_ai_123',
    accountId: 'other_merchant_uid',
  });

  assert.equal(isStrictlyPlatformActivitySession(platformOwned, purchaseSessionIds), true);
  assert.equal(isStrictlyPlatformActivitySession(historicalFunnelSub, purchaseSessionIds), true);
  assert.equal(
    isStrictlyPlatformActivitySession(merchantOrderOnOldStore, purchaseSessionIds),
    false
  );
  assert.equal(isStrictlyPlatformActivitySession(otherMerchantOrder, purchaseSessionIds), false);
});

test('strict SMS scoping admits only platform store SMS and blocks merchant SMS', () => {
  const platformSessionIds = new Set(['sess_paid']);

  const platformByStore = makeSms({
    id: 'sms_p1',
    accountId: 'any_uid',
    storeId: PLATFORM_SUBSCRIPTION_STORE_ID,
    sessionId: null,
  });
  const platformByAccount = makeSms({
    id: 'sms_p2',
    accountId: PLATFORM_STORE_ACCOUNT_ID,
    storeId: null,
    sessionId: null,
  });
  const otherMerchantSms = makeSms({
    id: 'sms_merchant',
    accountId: 'merchant_uid_999',
    storeId: 'store_xadik_ai',
    sessionId: 'sess_other_merchant',
  });

  assert.equal(isStrictlyPlatformActivitySms(platformByStore, platformSessionIds), true);
  assert.equal(isStrictlyPlatformActivitySms(platformByAccount, platformSessionIds), true);
  assert.equal(isStrictlyPlatformActivitySms(otherMerchantSms, platformSessionIds), false);
});

test('honest verification status resolves matched, recorded Prompt-38 failures, and never-blank fallback', () => {
  const paidSession = makeSession({
    id: 'sess_paid',
    status: 'paid',
    trxId: 'DKS53RC5CB',
    paidAtMs: NOW - 20 * 60 * 1000,
  });
  const paidVer = resolvePlatformSessionVerification(paidSession, makeSms(), NOW);
  assert.equal(paidVer.state, 'matched');
  assert.equal(paidVer.statusLabelBn, 'মিলেছে');
  assert.equal(paidVer.reasonBn, 'SMS মিলেছে');

  const noSms = resolvePlatformSessionVerification(
    makeSession({ status: 'failed', failureReason: 'no_sms_yet' }),
    null,
    NOW
  );
  assert.equal(noSms.state, 'unmatched');
  assert.equal(noSms.reasonBn, 'SMS আসেনি');

  const amountMismatch = resolvePlatformSessionVerification(
    makeSession({
      status: 'failed',
      failureReason: 'amount_mismatch',
      expectedAmountPaisa: 49900,
      receivedAmountPaisa: 45000,
    }),
    null,
    NOW
  );
  assert.equal(amountMismatch.state, 'unmatched');
  assert.match(amountMismatch.reasonBn, /পরিমাণ মেলেনি/);

  const trxUsed = resolvePlatformSessionVerification(
    makeSession({ status: 'failed', failureReason: 'trxid_used' }),
    null,
    NOW
  );
  assert.equal(trxUsed.reasonBn, 'TrxID আগেই ব্যবহৃত');

  const tooOld = resolvePlatformSessionVerification(
    makeSession({ status: 'failed', failureReason: 'sms_too_old' }),
    null,
    NOW
  );
  assert.equal(tooOld.reasonBn, 'SMS অনেক পুরনো');

  const pastExpiryWaiting = resolvePlatformSessionVerification(
    makeSession({
      status: 'waiting',
      failureReason: null,
      expiresAtMs: NOW - 10_000,
    }),
    null,
    NOW
  );
  assert.equal(pastExpiryWaiting.state, 'unmatched');
  assert.equal(pastExpiryWaiting.statusLabelBn, 'মেলেনি');
  assert.match(pastExpiryWaiting.reasonBn, /কারণ পাওয়া যায়নি/);

  const activeWaiting = resolvePlatformSessionVerification(
    makeSession({
      status: 'waiting',
      failureReason: null,
      expiresAtMs: NOW + 10 * 60 * 1000,
    }),
    null,
    NOW
  );
  assert.equal(activeWaiting.state, 'waiting');
  assert.equal(activeWaiting.statusLabelBn, 'অপেক্ষমাণ');
  assert.ok(activeWaiting.reasonBn.length > 0);
});

test('joins payer identity, computes summary counts, and tags SMS log rows accurately', () => {
  const paidSession = makeSession({
    id: 'sess_paid',
    orderId: 'SUB-PAID',
    status: 'paid',
    trxId: 'DKS53RC5CB',
    createdAtMs: NOW - 15 * 60 * 1000,
    paidAtMs: NOW - 10 * 60 * 1000,
  });
  const pendingExpired = makeSession({
    id: 'sess_expired_1',
    orderId: 'SUB-WAIT-1',
    status: 'waiting',
    createdAtMs: NOW - 40 * 60 * 1000,
    expiresAtMs: NOW - 25 * 60 * 1000,
  });
  const merchantNoise = makeSession({
    id: 'sess_noise',
    storeId: 'store_merchant_xyz',
    accountId: 'merchant_xyz',
  });

  const purchases = [
    makePurchase({
      id: 'pur_paid',
      sessionId: 'sess_paid',
      buyerName: 'করিম মিয়া',
      buyerPhone: '01811112222',
      status: 'paid',
      trxId: 'DKS53RC5CB',
    }),
  ];

  const matchedSms = makeSms({
    id: 'sms_matched',
    sessionId: 'sess_paid',
    trxId: 'DKS53RC5CB',
    matchResult: 'matched',
    matched: true,
  });
  const unmatchedPlatformSms = makeSms({
    id: 'sms_unmatched',
    sessionId: null,
    trxId: 'UNM998877',
    matchResult: 'unmatched',
    matched: false,
  });
  const merchantSms = makeSms({
    id: 'sms_merchant_noise',
    accountId: 'merchant_xyz',
    storeId: 'store_merchant_xyz',
    sessionId: 'sess_noise',
    trxId: 'MERCH1234',
  });

  const rows = buildPlatformSessionActivityRows({
    sessions: [paidSession, pendingExpired, merchantNoise],
    purchases,
    smsList: [matchedSms, unmatchedPlatformSms, merchantSms],
    nowMs: NOW,
  });

  assert.equal(rows.length, 2);
  const paidRow = rows.find((r) => r.session.id === 'sess_paid')!;
  assert.equal(paidRow.payerName, 'করিম মিয়া');
  assert.equal(paidRow.payerPhone, '01811112222');
  assert.equal(paidRow.verification.state, 'matched');

  const platformSessionIds = new Set(rows.map((r) => r.session.id));
  const unmatched = getPlatformUnmatchedSms(
    [matchedSms, unmatchedPlatformSms, merchantSms],
    platformSessionIds
  );
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0].trxId, 'UNM998877');

  const smsLog = buildPlatformSmsLogRows(
    [matchedSms, unmatchedPlatformSms, merchantSms],
    rows.map((r) => r.session)
  );
  assert.equal(smsLog.length, 2);
  assert.equal(smsLog.find((r) => r.sms.id === 'sms_matched')?.matchBadgeLabelBn, 'সেশন: SUB-PAID');
  assert.equal(smsLog.find((r) => r.sms.id === 'sms_unmatched')?.matchBadgeLabelBn, 'মেলেনি');

  const summary = buildPlatformActivitySummary({
    rows,
    unmatchedSms: unmatched,
    nowMs: NOW,
  });
  assert.equal(summary.todaySessionsCount, 2);
  assert.equal(summary.smsMatchedCount, 1);
  assert.equal(summary.smsUnmatchedCount, 1);
});
