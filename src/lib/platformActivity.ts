import {
  LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID,
  PLATFORM_STORE_ACCOUNT_ID,
  PLATFORM_SUBSCRIPTION_STORE_ID,
  type PayAccountDoc,
  type PaySessionDoc,
  type PaySmsDoc,
  type PaySubscriptionPurchaseDoc,
} from '../types/payment';
import { formatBdt } from './money';
import { countSessionsToday } from './platformLogic';

export type PlatformVerificationState = 'matched' | 'unmatched' | 'waiting';

export interface PlatformSessionVerification {
  state: PlatformVerificationState;
  statusLabelBn: 'মিলেছে' | 'মেলেনি' | 'অপেক্ষমাণ';
  reasonBn: string;
  matchedSms: PaySmsDoc | null;
}

export interface PlatformSessionActivityRow {
  session: PaySessionDoc;
  purchase: PaySubscriptionPurchaseDoc | null;
  payerName: string | null;
  payerPhone: string | null;
  payerEmail?: string | null;
  planSummary: string | null;
  verification: PlatformSessionVerification;
}

export interface PlatformActivitySummary {
  todaySessionsCount: number;
  smsMatchedCount: number;
  smsUnmatchedCount: number;
  waitingActiveCount: number;
  totalSessionsCount: number;
  unmatchedSmsCount: number;
}

export interface PlatformSmsLogRow {
  sms: PaySmsDoc;
  matchedSession: PaySessionDoc | null;
  matchBadgeLabelBn: string;
  isMatched: boolean;
}

/**
 * Strict defense-in-depth check: only sessions belonging to the platform store
 * (`store_platform_subscription`), in-app subscription upgrades (`subscriptionItemType`),
 * or explicitly linked to a `paySubscriptionPurchases` record are ever permitted
 * inside admin payment activity views. Ordinary merchant sessions are always rejected.
 */
export function isStrictlyPlatformActivitySession(
  session: Pick<PaySessionDoc, 'id' | 'storeId' | 'accountId' | 'subscriptionItemType'>,
  subscriptionPurchaseSessionIds: ReadonlySet<string>
): boolean {
  if (session.storeId === PLATFORM_SUBSCRIPTION_STORE_ID) return true;
  if (session.accountId === PLATFORM_STORE_ACCOUNT_ID) return true;
  if (session.subscriptionItemType === 'plan' || session.subscriptionItemType === 'addon') {
    return true;
  }
  if (subscriptionPurchaseSessionIds.has(session.id)) return true;
  return false;
}

/**
 * Strict defense-in-depth check for platform-store SMS records:
 * accepts ONLY SMS stamped for `store_platform_subscription` or `accountId === 'platform'`,
 * or explicitly linked to one of the platform store's session IDs.
 * Never admits ordinary merchant SMS.
 */
export function isStrictlyPlatformActivitySms(
  sms: Pick<PaySmsDoc, 'accountId' | 'storeId' | 'sessionId'>,
  platformSessionIds: ReadonlySet<string>
): boolean {
  if (sms.storeId === PLATFORM_SUBSCRIPTION_STORE_ID) return true;
  if (sms.accountId === PLATFORM_STORE_ACCOUNT_ID) return true;
  if (sms.sessionId && platformSessionIds.has(sms.sessionId)) return true;
  return false;
}

/**
 * Maps recorded Worker/session failure reason codes into crisp, honest Bangla.
 * Never fabricates a reason when none is stored.
 */
export function formatPlatformFailureReasonBn(
  rawReason: string | null | undefined,
  expectedAmountPaisa?: number | null,
  receivedAmountPaisa?: number | null
): string | null {
  const code = (rawReason || '').trim().toLowerCase();
  if (!code) return null;

  if (code === 'no_sms_yet' || code.includes('no_sms') || code.includes('not_found')) {
    return 'SMS আসেনি';
  }

  if (code === 'amount_mismatch' || code.includes('mismatch') || code.includes('amount')) {
    if (
      typeof expectedAmountPaisa === 'number' &&
      expectedAmountPaisa > 0 &&
      typeof receivedAmountPaisa === 'number' &&
      receivedAmountPaisa > 0
    ) {
      return `পরিমাণ মেলেনি (প্রত্যাশিত ${formatBdt(expectedAmountPaisa)}, এসেছে ${formatBdt(receivedAmountPaisa)})`;
    }
    return 'পরিমাণ মেলেনি';
  }

  if (code === 'trxid_used' || code.includes('duplicate') || code.includes('used')) {
    return 'TrxID আগেই ব্যবহৃত';
  }

  if (code === 'sms_too_old' || code === 'late' || code.includes('too_old')) {
    return 'SMS অনেক পুরনো';
  }

  if (code === 'expired' || code.includes('expir')) {
    return 'মেয়াদ শেষ — SMS আসেনি';
  }

  return rawReason?.trim() || null;
}

/**
 * Honestly resolves a platform store session's SMS verification status and Bangla reason.
 * Guarantee: `reasonBn` is NEVER blank; if no match/failure reason was recorded by the
 * Worker or Firestore, it honestly displays `"কারণ পাওয়া যায়নি"`.
 */
export function resolvePlatformSessionVerification(
  session: PaySessionDoc,
  linkedSms: PaySmsDoc | null,
  nowMs: number
): PlatformSessionVerification {
  // 1. Paid sessions
  if (session.status === 'paid') {
    if (session.manual && (!linkedSms || !linkedSms.matched)) {
      return {
        state: 'matched',
        statusLabelBn: 'মিলেছে',
        reasonBn: session.manualNote
          ? `ম্যানুয়াল যাচাই · ${session.manualNote}`
          : 'ম্যানুয়াল যাচাই করা হয়েছে',
        matchedSms: linkedSms,
      };
    }
    return {
      state: 'matched',
      statusLabelBn: 'মিলেছে',
      reasonBn: 'SMS মিলেছে',
      matchedSms: linkedSms,
    };
  }

  // 2. Explicit failureReason persisted on session document (e.g. Prompt 38 codes)
  const recordedFailureBn = formatPlatformFailureReasonBn(
    session.failureReason,
    session.expectedAmountPaisa ?? session.payablePaisa,
    session.receivedAmountPaisa
  );
  if (recordedFailureBn) {
    return {
      state: 'unmatched',
      statusLabelBn: 'মেলেনি',
      reasonBn: recordedFailureBn,
      matchedSms: linkedSms,
    };
  }

  // 3. Linked SMS carries concrete mismatch evidence
  if (linkedSms && !linkedSms.matched) {
    if (linkedSms.matchResult === 'duplicate_trxid') {
      return {
        state: 'unmatched',
        statusLabelBn: 'মেলেনি',
        reasonBn: 'TrxID আগেই ব্যবহৃত',
        matchedSms: linkedSms,
      };
    }
    if (linkedSms.matchResult === 'late') {
      return {
        state: 'unmatched',
        statusLabelBn: 'মেলেনি',
        reasonBn: 'SMS অনেক পুরনো',
        matchedSms: linkedSms,
      };
    }
    if (linkedSms.amountPaisa > 0 && linkedSms.amountPaisa !== session.payablePaisa) {
      return {
        state: 'unmatched',
        statusLabelBn: 'মেলেনি',
        reasonBn: `পরিমাণ মেলেনি (প্রত্যাশিত ${formatBdt(session.payablePaisa)}, এসেছে ${formatBdt(linkedSms.amountPaisa)})`,
        matchedSms: linkedSms,
      };
    }
  }

  // 4. Cancelled session
  if (session.status === 'cancelled') {
    return {
      state: 'unmatched',
      statusLabelBn: 'মেলেনি',
      reasonBn: session.manualNote ? `বাতিল · ${session.manualNote}` : 'সেশন বাতিল করা হয়েছে',
      matchedSms: linkedSms,
    };
  }

  // 5. Failed session without recorded failureReason
  if (session.status === 'failed') {
    return {
      state: 'unmatched',
      statusLabelBn: 'মেলেনি',
      reasonBn: 'কারণ পাওয়া যায়নি',
      matchedSms: linkedSms,
    };
  }

  // 6. Expired session or waiting session past its expiry window without recorded reason
  const isPastExpiry = session.expiresAtMs > 0 && nowMs >= session.expiresAtMs;
  if (session.status === 'expired' || (session.status === 'waiting' && isPastExpiry)) {
    return {
      state: 'unmatched',
      statusLabelBn: 'মেলেনি',
      reasonBn: 'মেয়াদ শেষ · কারণ পাওয়া যায়নি',
      matchedSms: linkedSms,
    };
  }

  // 7. Truly active waiting session within its validity window
  return {
    state: 'waiting',
    statusLabelBn: 'অপেক্ষমাণ',
    reasonBn: 'SMS-এর অপেক্ষায়',
    matchedSms: linkedSms,
  };
}

export function buildPlatformSessionActivityRows(input: {
  sessions: ReadonlyArray<PaySessionDoc>;
  purchases: ReadonlyArray<PaySubscriptionPurchaseDoc>;
  smsList: ReadonlyArray<PaySmsDoc>;
  accounts?: ReadonlyArray<Pick<PayAccountDoc, 'id' | 'displayName' | 'email'>>;
  nowMs?: number;
}): PlatformSessionActivityRow[] {
  const nowMs = input.nowMs ?? Date.now();

  const purchaseBySessionId = new Map<string, PaySubscriptionPurchaseDoc>();
  const purchaseSessionIds = new Set<string>();
  for (const p of input.purchases) {
    if (p.sessionId) {
      purchaseBySessionId.set(p.sessionId, p);
      purchaseSessionIds.add(p.sessionId);
    }
  }

  const accountById = new Map<string, Pick<PayAccountDoc, 'id' | 'displayName' | 'email'>>();
  if (input.accounts) {
    for (const acc of input.accounts) {
      accountById.set(acc.id, acc);
    }
  }

  const smsBySessionId = new Map<string, PaySmsDoc>();
  const smsByTrxId = new Map<string, PaySmsDoc>();
  for (const sms of input.smsList) {
    if (sms.sessionId && !smsBySessionId.has(sms.sessionId)) {
      smsBySessionId.set(sms.sessionId, sms);
    }
    const cleanTrx = sms.trxId.trim().toUpperCase();
    if (cleanTrx && !smsByTrxId.has(cleanTrx)) {
      smsByTrxId.set(cleanTrx, sms);
    }
  }

  return input.sessions
    .filter((s) => isStrictlyPlatformActivitySession(s, purchaseSessionIds))
    .slice()
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .map((session) => {
      const purchase = purchaseBySessionId.get(session.id) ?? null;
      const refAccount = session.subscriptionRefAccountId
        ? accountById.get(session.subscriptionRefAccountId) ?? null
        : null;

      const linkedSms =
        smsBySessionId.get(session.id) ??
        (session.trxId ? smsByTrxId.get(session.trxId.trim().toUpperCase()) ?? null : null);

      const payerName =
        purchase?.buyerName?.trim() ||
        refAccount?.displayName?.trim() ||
        refAccount?.email?.trim() ||
        null;

      const payerPhone =
        purchase?.buyerPhone?.trim() ||
        session.sender?.trim() ||
        linkedSms?.sender?.trim() ||
        null;

      const payerEmail =
        purchase?.buyerEmail?.trim() ||
        session.buyerEmail?.trim() ||
        purchase?.claimedEmail?.trim() ||
        refAccount?.email?.trim() ||
        null;

      const planSummary = purchase
        ? `${purchase.planName} (${purchase.billingCycle === 'yearly' ? 'বাৎসরিক' : 'মাসিক'})`
        : session.subscriptionItemName || null;

      const verification = resolvePlatformSessionVerification(session, linkedSms, nowMs);

      return {
        session,
        purchase,
        payerName,
        payerPhone,
        payerEmail,
        planSummary,
        verification,
      };
    });
}

export function getPlatformUnmatchedSms(
  smsList: ReadonlyArray<PaySmsDoc>,
  platformSessionIds: ReadonlySet<string>
): PaySmsDoc[] {
  return smsList
    .filter(
      (sms) =>
        isStrictlyPlatformActivitySms(sms, platformSessionIds) &&
        !sms.dismissed &&
        (sms.matchResult === 'unmatched' || !sms.matched)
    )
    .slice()
    .sort((a, b) => b.receivedAtMs - a.receivedAtMs);
}

export function buildPlatformSmsLogRows(
  smsList: ReadonlyArray<PaySmsDoc>,
  platformSessions: ReadonlyArray<PaySessionDoc>
): PlatformSmsLogRow[] {
  const sessionById = new Map<string, PaySessionDoc>();
  const sessionByTrxId = new Map<string, PaySessionDoc>();
  const sessionIds = new Set<string>();

  for (const s of platformSessions) {
    sessionById.set(s.id, s);
    sessionIds.add(s.id);
    if (s.trxId) {
      sessionByTrxId.set(s.trxId.trim().toUpperCase(), s);
    }
  }

  return smsList
    .filter((sms) => isStrictlyPlatformActivitySms(sms, sessionIds))
    .slice()
    .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
    .map((sms) => {
      let matchedSession: PaySessionDoc | null = null;
      if (sms.sessionId) {
        matchedSession = sessionById.get(sms.sessionId) ?? null;
      }
      if (!matchedSession && sms.matched && sms.trxId) {
        matchedSession = sessionByTrxId.get(sms.trxId.trim().toUpperCase()) ?? null;
      }

      const isMatched = Boolean(sms.matched || sms.matchResult === 'matched' || matchedSession);
      const matchBadgeLabelBn = matchedSession
        ? `সেশন: ${matchedSession.displayOrderId?.trim() || matchedSession.orderId || matchedSession.id.slice(0, 12)}`
        : isMatched && sms.sessionId
          ? `সেশন: ${sms.sessionId.slice(0, 12)}`
          : isMatched
            ? 'মিলেছে'
            : 'মেলেনি';

      return {
        sms,
        matchedSession,
        matchBadgeLabelBn,
        isMatched,
      };
    });
}

export function buildPlatformActivitySummary(input: {
  rows: ReadonlyArray<PlatformSessionActivityRow>;
  unmatchedSms: ReadonlyArray<PaySmsDoc>;
  nowMs?: number;
}): PlatformActivitySummary {
  const nowMs = input.nowMs ?? Date.now();
  const sessions = input.rows.map((r) => r.session);
  const todaySessionsCount = countSessionsToday(sessions, nowMs);

  let smsMatchedCount = 0;
  let smsUnmatchedCount = 0;
  let waitingActiveCount = 0;

  for (const row of input.rows) {
    if (row.verification.state === 'matched') {
      smsMatchedCount += 1;
    } else if (row.verification.state === 'unmatched') {
      smsUnmatchedCount += 1;
    } else {
      waitingActiveCount += 1;
    }
  }

  return {
    todaySessionsCount,
    smsMatchedCount,
    smsUnmatchedCount,
    waitingActiveCount,
    totalSessionsCount: input.rows.length,
    unmatchedSmsCount: input.unmatchedSms.length,
  };
}

/**
 * Helper to identify if a session originated on the legacy pre-Prompt-49 subscription store
 * (kept purely for informational diagnostics; never used to pull non-subscription merchant sessions).
 */
export function isLegacySubscriptionStoreSession(session: Pick<PaySessionDoc, 'storeId'>): boolean {
  return session.storeId === LEGACY_MERCHANT_SUBSCRIPTION_STORE_ID;
}
