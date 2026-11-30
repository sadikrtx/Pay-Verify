import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countActivePendingSessions,
  countStoreSessionsByEffectiveStatus,
  describeAccountSubscriptionTruth,
  explainUnmatchedSmsReasonBn,
  getEffectiveSessionStatus,
  isActivePendingSession,
  isRealUnmatchedSms,
  isSimulatedOrTestSms,
  maskSmsWalletBalance,
  partitionSmsForStore,
} from './merchantTruth';
import { computeDashboardMetrics } from './money';
import type { PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';

function makeSession(overrides: Partial<PaySessionDoc>): PaySessionDoc {
  return {
    id: 'sess_1',
    accountId: 'acc_1',
    storeId: 'store_sub',
    orderId: 'ORD-1',
    method: 'bkash',
    number: '01887713212',
    amountPaisa: 1000,
    payablePaisa: 1000,
    status: 'waiting',
    source: 'kenax',
    manual: false,
    manualNote: '',
    trxId: null,
    sender: null,
    createdAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_900_000,
    paidAtMs: null,
    successUrl: undefined,
    failUrl: undefined,
    memberUids: [],
    ...overrides,
  };
}

function makeSms(overrides: Partial<PaySmsDoc>): PaySmsDoc {
  return {
    id: 'sms_1',
    accountId: 'acc_1',
    storeId: null,
    method: 'bkash',
    amountPaisa: 1000,
    sender: '01712345678',
    trxId: 'DKS53RC5CB',
    smsTimeMs: 1_700_000_100_000,
    receivedAtMs: 1_700_000_100_000,
    raw: 'You have received Tk 10.00 from 01712345678. Fee Tk 0.00. Balance Tk 7,554.91. TrxID DKS53RC5CB at 29/11/2026 14:20',
    matchResult: 'matched',
    matched: true,
    dismissed: false,
    sessionId: 'sess_paid_sub',
    simulated: false,
    ...overrides,
  };
}

test('Prompt 52.1 & 52.2: expired waiting sessions become expired everywhere and all 4 counts agree', () => {
  const nowMs = 1_700_170_000_000; // ~47 hours after createdAt
  const sessions: PaySessionDoc[] = [
    makeSession({ id: 'exp_1', status: 'waiting', expiresAtMs: nowMs - 46 * 3600_000 }),
    makeSession({ id: 'exp_2', status: 'waiting', expiresAtMs: nowMs - 30 * 3600_000 }),
    makeSession({ id: 'exp_3', status: 'waiting', expiresAtMs: nowMs - 10 * 3600_000 }),
    makeSession({ id: 'exp_4', status: 'waiting', expiresAtMs: nowMs - 1_000 }),
    makeSession({ id: 'paid_1', status: 'paid', trxId: 'DKS53RC5CB', paidAtMs: nowMs - 5 * 3600_000 }),
  ];

  // Every past-deadline waiting session resolves to 'expired'
  for (const s of sessions.slice(0, 4)) {
    assert.equal(getEffectiveSessionStatus(s, nowMs), 'expired');
    assert.equal(isActivePendingSession(s, nowMs), false);
  }

  // ONE counting source across Overview, Live Session, Sidebar badge, My Stores:
  const overviewMetrics = computeDashboardMetrics(sessions, [], nowMs);
  const liveSessionCounts = countStoreSessionsByEffectiveStatus(sessions, nowMs);
  const sidebarBadgePending = countActivePendingSessions(sessions, nowMs);
  const myStoresPending = countActivePendingSessions(sessions, nowMs);

  assert.equal(overviewMetrics.waitingCount, 0);
  assert.equal(liveSessionCounts.waiting, 0);
  assert.equal(liveSessionCounts.expired, 4);
  assert.equal(liveSessionCounts.paid, 1);
  assert.equal(sidebarBadgePending, 0);
  assert.equal(myStoresPending, 0);

  // Adding 1 genuinely active unexpired waiting session increments ALL four identically to 1
  const activeSession = makeSession({
    id: 'active_1',
    status: 'waiting',
    expiresAtMs: nowMs + 10 * 60_000,
  });
  const withActive = [...sessions, activeSession];
  assert.equal(computeDashboardMetrics(withActive, [], nowMs).waitingCount, 1);
  assert.equal(countStoreSessionsByEffectiveStatus(withActive, nowMs).waiting, 1);
  assert.equal(countActivePendingSessions(withActive, nowMs), 1);
});

test('Prompt 52.4: SMS sections are strictly store-scoped (no cross-store leak of DKS53RC5CB)', () => {
  const storeXadik: Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts'> = {
    id: 'store_xadik',
    numbers: { bkash: '01711111111', nagad: '', rocket: '', upay: '' },
  };
  const storeSub: Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts'> = {
    id: 'store_sub',
    numbers: { bkash: '01887713212', nagad: '', rocket: '', upay: '' },
  };

  const accountSessions: PaySessionDoc[] = [
    makeSession({
      id: 'sess_paid_sub',
      storeId: 'store_sub',
      status: 'paid',
      trxId: 'DKS53RC5CB',
    }),
  ];

  const smsList: PaySmsDoc[] = [
    // Matched SMS belonging to PayVerify Subscription (no explicit storeId, linked via sessionId/trxId)
    makeSms({
      id: 'sms_sub_10',
      storeId: null,
      sessionId: 'sess_paid_sub',
      trxId: 'DKS53RC5CB',
      matchResult: 'matched',
      matched: true,
    }),
    // Unmatched simulated SMS without simulated=true flag
    makeSms({
      id: 'sms_sim_1',
      storeId: null,
      sessionId: null,
      sender: '01700000000',
      trxId: 'SIMMAFCJP2PB',
      matchResult: 'unmatched',
      matched: false,
      simulated: false,
    }),
    // Explicit unmatched real SMS belonging to store_xadik
    makeSms({
      id: 'sms_xadik_unmatched',
      storeId: 'store_xadik',
      sessionId: null,
      sender: '01955555555',
      trxId: 'REAL998877',
      amountPaisa: 50000,
      matchResult: 'unmatched',
      matched: false,
    }),
  ];

  // Under XADIK AI: DKS53RC5CB MUST NOT appear!
  const xadikPart = partitionSmsForStore(
    smsList,
    'store_xadik',
    accountSessions,
    [storeXadik, storeSub]
  );
  assert.equal(xadikPart.storeSms.some((m) => m.trxId === 'DKS53RC5CB'), false);
  assert.equal(xadikPart.storeSms.length, 1);
  assert.equal(xadikPart.storeSms[0].trxId, 'REAL998877');
  assert.equal(xadikPart.storeUnmatchedRealSms.length, 1);
  assert.equal(xadikPart.unattributedSimulatedSms.length, 1);

  // Under PayVerify Subscription: DKS53RC5CB DOES appear, and XADIK AI's SMS does NOT
  const subPart = partitionSmsForStore(
    smsList,
    'store_sub',
    accountSessions,
    [storeXadik, storeSub]
  );
  assert.equal(subPart.storeSms.some((m) => m.trxId === 'DKS53RC5CB'), true);
  assert.equal(subPart.storeSms.some((m) => m.trxId === 'REAL998877'), false);
  assert.equal(subPart.storeUnmatchedRealSms.length, 0);
});

test('Prompt 52.5: simulated/test SMS detection and honest 1-line Bangla mismatch reasons', () => {
  const sim1 = makeSms({
    sender: '01700000000',
    trxId: 'SIMMAFCJP2PB',
    simulated: false,
    matched: false,
    matchResult: 'unmatched',
  });
  const sim2 = makeSms({
    sender: '01911223344',
    trxId: 'SIM3VPPX9UX3',
    simulated: false,
    matched: false,
    matchResult: 'unmatched',
  });
  const realUnmatched = makeSms({
    sender: '01712345678',
    trxId: 'BKS99881122',
    amountPaisa: 25000,
    simulated: false,
    matched: false,
    matchResult: 'unmatched',
  });

  assert.equal(isSimulatedOrTestSms(sim1), true);
  assert.equal(isSimulatedOrTestSms(sim2), true);
  assert.equal(isRealUnmatchedSms(sim1), false);
  assert.equal(isRealUnmatchedSms(sim2), false);
  assert.equal(isSimulatedOrTestSms(realUnmatched), false);
  assert.equal(isRealUnmatchedSms(realUnmatched), true);

  const nowMs = 1_700_100_000_000;
  assert.equal(
    explainUnmatchedSmsReasonBn(realUnmatched, [], nowMs),
    'এই পরিমাণের কোনো সেশন ছিল না'
  );
  assert.equal(
    explainUnmatchedSmsReasonBn(
      realUnmatched,
      [makeSession({ payablePaisa: 25000, status: 'waiting', expiresAtMs: nowMs - 5000 })],
      nowMs
    ),
    'সমপরিমাণ সেশনের মেয়াদ শেষ হয়ে গেছে'
  );
  assert.equal(
    explainUnmatchedSmsReasonBn(
      { ...realUnmatched, matchResult: 'duplicate_trxid' },
      [],
      nowMs
    ),
    'এই TrxID আগে ব্যবহার হয়েছে'
  );
  assert.equal(
    explainUnmatchedSmsReasonBn(
      { ...realUnmatched, matchResult: 'late' },
      [],
      nowMs
    ),
    'সেশনের মেয়াদ শেষ হওয়ার পর SMS এসেছে'
  );
});

test('Prompt 52.7: maskSmsWalletBalance masks balance figures while preserving amount, sender, and TrxID', () => {
  const bkashRaw =
    'You have received Tk 10.00 from 01712345678. Fee Tk 0.00. Balance Tk 7,554.91. TrxID DKS53RC5CB at 29/11/2026 14:20';
  const maskedBkash = maskSmsWalletBalance(bkashRaw);
  assert.equal(maskedBkash.includes('7,554.91'), false);
  assert.equal(maskedBkash.includes('Balance Tk •••••'), true);
  assert.equal(maskedBkash.includes('Tk 10.00'), true);
  assert.equal(maskedBkash.includes('01712345678'), true);
  assert.equal(maskedBkash.includes('DKS53RC5CB'), true);

  const nagadRaw =
    'Money Received. Amount: Tk 500.00 Sender: 01811223344 TxnID: 72AB34CD Comm: Tk 0.00 Balance: Tk 12,340.50';
  const maskedNagad = maskSmsWalletBalance(nagadRaw);
  assert.equal(maskedNagad.includes('12,340.50'), false);
  assert.equal(maskedNagad.includes('Balance: Tk •••••'), true);
  assert.equal(maskedNagad.includes('Tk 500.00'), true);
  assert.equal(maskedNagad.includes('72AB34CD'), true);

  const bnRaw = 'আপনি ৫০০ টাকা পেয়েছেন। ব্যালেন্স টাকা ৭,৫৫৪.৯১।';
  const maskedBn = maskSmsWalletBalance(bnRaw);
  assert.equal(maskedBn.includes('৭,৫৫৪.৯১'), false);
  assert.equal(maskedBn.includes('ব্যালেন্স টাকা •••••'), true);
  assert.equal(maskedBn.includes('৫০০ টাকা'), true);
});

test('Prompt 52.3: Account page subscription truth reads honestly without inventing a paid record', () => {
  const nowMs = 1_700_100_000_000;

  // Owner dual-role account: active VIP plan, trialEndsAt set, paidUntil=null, 0 paid receipts, 0 unpaid subscription attempts
  const ownerTruth = describeAccountSubscriptionTruth({
    account: {
      isSuperAdmin: true,
      planStatus: 'active',
      paidUntilMs: null,
      trialEndsAtMs: nowMs + 5 * 86_400_000,
    },
    effectivePlan: { isTrialPlanFallback: false },
    planEvaluation: { code: 'active', isActive: true },
    subscriptionReceipts: [],
    subscriptionSessions: [],
    nowMs,
  });
  assert.equal(ownerTruth.showRetryPaymentCta, true);
  assert.equal(ownerTruth.lineBn.includes('নিশ্চিত হয়নি'), true);

  // Account with an expired subscription payment session
  const expiredAttemptTruth = describeAccountSubscriptionTruth({
    account: {
      isSuperAdmin: false,
      planStatus: 'trial',
      paidUntilMs: null,
      trialEndsAtMs: nowMs + 5 * 86_400_000,
    },
    effectivePlan: { isTrialPlanFallback: true },
    planEvaluation: { code: 'trial_active', isActive: true },
    subscriptionReceipts: [],
    subscriptionSessions: [
      makeSession({
        id: 'sub_exp_1',
        status: 'waiting',
        expiresAtMs: nowMs - 60_000,
        createdAtMs: nowMs - 960_000,
      }),
    ],
    nowMs,
  });
  assert.equal(expiredAttemptTruth.showRetryPaymentCta, true);
  assert.equal(expiredAttemptTruth.lineBn.includes('মেয়াদ শেষ'), true);
});
