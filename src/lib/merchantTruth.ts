import type {
  PayAccountDoc,
  PaySessionDoc,
  PaySmsDoc,
  PayStoreDoc,
  SessionStatus,
} from '../types/payment';
import type { EvaluatedAccountPlan } from './platformLogic';
import type { EffectiveAccountPlan } from './planEngine';

/**
 * Single source of truth for effective session status on the web client.
 * A session stored as `waiting` whose `expiresAtMs` has passed is effectively `expired`
 * everywhere (Live Session, filters, Overview, Sidebar badge, My Stores, SMS attach modal).
 */
export function getEffectiveSessionStatus(
  session: Pick<PaySessionDoc, 'status' | 'expiresAtMs'>,
  nowMs: number
): SessionStatus {
  if (session.status === 'waiting' && session.expiresAtMs > 0 && nowMs >= session.expiresAtMs) {
    return 'expired';
  }
  return session.status;
}

/**
 * Canonical pending rule used across Overview, Live Session, Sidebar badge,
 * My Stores cards, and SMS manual-match pickers:
 * pending = non-test session still within its active time window and unpaid.
 * Expired sessions NEVER count as pending.
 */
export function isActivePendingSession(
  session: Pick<PaySessionDoc, 'status' | 'expiresAtMs' | 'isTest'>,
  nowMs: number
): boolean {
  return !session.isTest && getEffectiveSessionStatus(session, nowMs) === 'waiting';
}

/**
 * Counts active pending (unpaid, unexpired, non-test) sessions for a store.
 * Single counting source for Overview, Live Session, Sidebar badge, and My Stores.
 */
export function countActivePendingSessions(
  sessions: ReadonlyArray<Pick<PaySessionDoc, 'status' | 'expiresAtMs' | 'isTest'>>,
  nowMs: number
): number {
  let count = 0;
  for (const s of sessions) {
    if (isActivePendingSession(s, nowMs)) count += 1;
  }
  return count;
}

/**
 * Counts sessions by effective status (non-test only) for filter tabs & summaries.
 */
export interface StoreSessionStatusCounts {
  all: number;
  waiting: number;
  paid: number;
  expired: number;
  cancelled: number;
  failed: number;
}

export function countStoreSessionsByEffectiveStatus(
  sessions: ReadonlyArray<Pick<PaySessionDoc, 'status' | 'expiresAtMs' | 'isTest'>>,
  nowMs: number
): StoreSessionStatusCounts {
  const counts: StoreSessionStatusCounts = {
    all: 0,
    waiting: 0,
    paid: 0,
    expired: 0,
    cancelled: 0,
    failed: 0,
  };
  for (const s of sessions) {
    if (s.isTest) continue;
    counts.all += 1;
    const eff = getEffectiveSessionStatus(s, nowMs);
    counts[eff] += 1;
  }
  return counts;
}

/**
 * Detects simulated / test SMS even when older Firestore documents omitted `simulated: true`
 * (for example synthetic sender `01700000000` or `SIM...` TrxIDs).
 */
export function isSimulatedOrTestSms(
  sms: Pick<PaySmsDoc, 'simulated' | 'sender' | 'trxId' | 'raw'>
): boolean {
  if (sms.simulated) return true;
  const sender = (sms.sender || '').trim();
  if (sender === '01700000000') return true;
  const trxId = (sms.trxId || '').trim();
  if (/^SIM[A-Z0-9_-]{4,}$/i.test(trxId)) return true;
  if (/\[SIM(?:ULATED|TEST)?\]|\bsimulated\b/i.test(sms.raw || '')) return true;
  return false;
}

/**
 * Returns true if an SMS should appear in a store's REAL unmatched SMS inbox / badge count.
 * Simulated/test SMS and dismissed/matched SMS are strictly excluded.
 */
export function isRealUnmatchedSms(
  sms: Pick<PaySmsDoc, 'matchResult' | 'matched' | 'dismissed' | 'simulated' | 'sender' | 'trxId' | 'raw'>
): boolean {
  if (sms.dismissed) return false;
  if (isSimulatedOrTestSms(sms)) return false;
  if (sms.matched || sms.matchResult === 'matched') return false;
  return sms.matchResult === 'unmatched' || !sms.matched;
}

/**
 * Masks wallet account balance figures inside raw SMS text for display ONLY.
 * Never mutates stored Firestore data. Preserves received amount, sender phone, and TrxID.
 */
export function maskSmsWalletBalance(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(
      /((?:(?:new|current|available|a\/c|ac|account)\s+)?(?:balance|bal\.?)(?:\s+is)?\s*[:\-]?\s*(?:(?:tk\.?|bdt|৳)\s*)?)(?:[0-9০-৯][0-9০-৯,]*(?:\.[0-9০-৯]{1,2})?)/gi,
      '$1•••••'
    )
    .replace(
      /(ব্যালেন্স\s*[:\-]?\s*(?:(?:টাকা|৳|tk\.?|bdt)\s*)?)(?:[0-9০-৯][0-9০-৯,]*(?:\.[0-9০-৯]{1,2})?)/gi,
      '$1•••••'
    );
}

/**
 * Resolves which store an SMS belongs to without ever guessing across stores:
 * 1) Explicit `sms.storeId` stamped on the SMS document.
 * 2) Matched/linked session's `storeId` via `sms.sessionId`.
 * 3) Matched/linked session's `storeId` via non-empty `sms.trxId`.
 * 4) Unique receiving wallet number explicitly present in `sms.raw` (only if unique across stores).
 * Otherwise returns `null` (unattributed — Worker did not attach `storeId`).
 */
export function resolveSmsStoreId(
  sms: Pick<PaySmsDoc, 'storeId' | 'sessionId' | 'trxId' | 'raw'>,
  sessionsById: ReadonlyMap<string, Pick<PaySessionDoc, 'storeId'>>,
  sessionsByTrxId: ReadonlyMap<string, Pick<PaySessionDoc, 'storeId'>>,
  uniqueNumberToStoreId?: ReadonlyMap<string, string>
): string | null {
  const explicit = (sms.storeId || '').trim();
  if (explicit) return explicit;

  if (sms.sessionId) {
    const linked = sessionsById.get(sms.sessionId);
    if (linked?.storeId) return linked.storeId;
  }

  const normalizedTrx = (sms.trxId || '').trim().toUpperCase();
  if (normalizedTrx) {
    const byTrx = sessionsByTrxId.get(normalizedTrx);
    if (byTrx?.storeId) return byTrx.storeId;
  }

  if (uniqueNumberToStoreId && uniqueNumberToStoreId.size > 0 && sms.raw) {
    const matchedStoreIds = new Set<string>();
    for (const [phone, storeId] of uniqueNumberToStoreId.entries()) {
      if (phone && sms.raw.includes(phone)) {
        matchedStoreIds.add(storeId);
      }
    }
    if (matchedStoreIds.size === 1) {
      return Array.from(matchedStoreIds)[0];
    }
  }

  return null;
}

/**
 * Builds a map of receiving wallet numbers that belong uniquely to ONE store.
 * Numbers shared by multiple stores are excluded so attribution is never ambiguous.
 */
export function buildUniqueStoreNumberMap(
  stores: ReadonlyArray<Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts'>>
): Map<string, string> {
  const numberStores = new Map<string, Set<string>>();
  const addNum = (raw: string | undefined, storeId: string) => {
    const cleaned = (raw || '').replace(/[^\d]/g, '');
    if (cleaned.length < 11) return;
    const normalized = cleaned.startsWith('8801') && cleaned.length === 13 ? cleaned.slice(2) : cleaned;
    if (!/^01[3-9]\d{8}$/.test(normalized)) return;
    let set = numberStores.get(normalized);
    if (!set) {
      set = new Set<string>();
      numberStores.set(normalized, set);
    }
    set.add(storeId);
  };

  for (const store of stores) {
    addNum(store.numbers?.bkash, store.id);
    addNum(store.numbers?.nagad, store.id);
    addNum(store.numbers?.rocket, store.id);
    addNum(store.numbers?.upay, store.id);
    if (store.paymentAccounts) {
      for (const method of ['bkash', 'nagad', 'rocket', 'upay'] as const) {
        const list = store.paymentAccounts[method] || [];
        for (const acc of list) {
          addNum(acc.number, store.id);
        }
      }
    }
  }

  const unique = new Map<string, string>();
  for (const [phone, storeIds] of numberStores.entries()) {
    if (storeIds.size === 1) {
      unique.set(phone, Array.from(storeIds)[0]);
    }
  }
  return unique;
}

export interface StoreScopedSmsPartition {
  /** All SMS strictly attributed to the selected store (real + simulated). */
  storeSms: PaySmsDoc[];
  /** Real (non-simulated) unmatched SMS strictly attributed to the selected store. */
  storeUnmatchedRealSms: PaySmsDoc[];
  /** Simulated/test unmatched SMS strictly attributed to the selected store (kept out of real counts). */
  storeUnmatchedSimulatedSms: PaySmsDoc[];
  /** Real SMS in the account that have NO storeId and NO linked session (Worker omitted storeId). */
  unattributedRealSms: PaySmsDoc[];
  /** Simulated/test SMS in the account that have NO storeId and NO linked session. */
  unattributedSimulatedSms: PaySmsDoc[];
}

/**
 * Strictly partitions account SMS for a selected store.
 * Another store's SMS (explicit storeId or linked to another store's session) NEVER leaks in.
 */
export function partitionSmsForStore(
  smsList: ReadonlyArray<PaySmsDoc>,
  selectedStoreId: string | null,
  accountSessions: ReadonlyArray<Pick<PaySessionDoc, 'id' | 'storeId' | 'trxId'>>,
  accessibleStores: ReadonlyArray<Pick<PayStoreDoc, 'id' | 'numbers' | 'paymentAccounts'>> = []
): StoreScopedSmsPartition {
  if (!selectedStoreId) {
    return {
      storeSms: [],
      storeUnmatchedRealSms: [],
      storeUnmatchedSimulatedSms: [],
      unattributedRealSms: [],
      unattributedSimulatedSms: [],
    };
  }

  const sessionsById = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  const sessionsByTrxId = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
  for (const s of accountSessions) {
    sessionsById.set(s.id, s);
    const trx = (s.trxId || '').trim().toUpperCase();
    if (trx && !sessionsByTrxId.has(trx)) {
      sessionsByTrxId.set(trx, s);
    }
  }

  const uniqueNumberMap = buildUniqueStoreNumberMap(accessibleStores);

  const storeSms: PaySmsDoc[] = [];
  const storeUnmatchedRealSms: PaySmsDoc[] = [];
  const storeUnmatchedSimulatedSms: PaySmsDoc[] = [];
  const unattributedRealSms: PaySmsDoc[] = [];
  const unattributedSimulatedSms: PaySmsDoc[] = [];

  for (const sms of smsList) {
    const resolvedStoreId = resolveSmsStoreId(sms, sessionsById, sessionsByTrxId, uniqueNumberMap);
    const simulated = isSimulatedOrTestSms(sms);

    if (resolvedStoreId === selectedStoreId) {
      storeSms.push(sms);
      if (!sms.dismissed && !sms.matched && sms.matchResult !== 'matched') {
        if (simulated) {
          storeUnmatchedSimulatedSms.push(sms);
        } else {
          storeUnmatchedRealSms.push(sms);
        }
      }
    } else if (resolvedStoreId === null) {
      if (simulated) {
        unattributedSimulatedSms.push(sms);
      } else {
        unattributedRealSms.push(sms);
      }
    }
    // If resolvedStoreId belongs to a DIFFERENT store, it is strictly excluded.
  }

  return {
    storeSms,
    storeUnmatchedRealSms,
    storeUnmatchedSimulatedSms,
    unattributedRealSms,
    unattributedSimulatedSms,
  };
}

/**
 * Produces one short, honest Bangla line explaining WHY a real SMS did not match.
 */
export function explainUnmatchedSmsReasonBn(
  sms: Pick<PaySmsDoc, 'matchResult' | 'amountPaisa' | 'method' | 'receivedAtMs' | 'trxId'>,
  storeSessions: ReadonlyArray<
    Pick<PaySessionDoc, 'status' | 'expiresAtMs' | 'payablePaisa' | 'method' | 'isTest' | 'createdAtMs' | 'trxId'>
  >,
  nowMs: number
): string {
  if (sms.matchResult === 'duplicate_trxid') {
    return 'এই TrxID আগে ব্যবহার হয়েছে';
  }
  if (sms.matchResult === 'late') {
    return 'সেশনের মেয়াদ শেষ হওয়ার পর SMS এসেছে';
  }

  const realSessions = storeSessions.filter((s) => !s.isTest);
  const sameAmountSessions = realSessions.filter((s) => s.payablePaisa === sms.amountPaisa);

  if (sameAmountSessions.length > 0) {
    const sameMethodSameAmount = sameAmountSessions.filter((s) => s.method === sms.method);
    const candidates = sameMethodSameAmount.length > 0 ? sameMethodSameAmount : sameAmountSessions;

    const hasExpired = candidates.some((s) => getEffectiveSessionStatus(s, nowMs) === 'expired');
    if (hasExpired) {
      return 'সমপরিমাণ সেশনের মেয়াদ শেষ হয়ে গেছে';
    }
    const hasCancelled = candidates.some((s) => getEffectiveSessionStatus(s, nowMs) === 'cancelled');
    if (hasCancelled) {
      return 'সমপরিমাণ সেশনটি বাতিল করা হয়েছিল';
    }
    const hasPaid = candidates.some((s) => getEffectiveSessionStatus(s, nowMs) === 'paid');
    if (hasPaid) {
      return 'সমপরিমাণ সেশন আগেই পরিশোধিত হয়েছে';
    }
    if (sameMethodSameAmount.length === 0) {
      return 'টাকার পরিমাণ মিললেও পেমেন্ট মাধ্যম মেলেনি';
    }
  }

  const activeWaiting = realSessions.filter((s) => isActivePendingSession(s, nowMs));
  if (activeWaiting.length > 0) {
    return 'চলমান সেশনের সাথে টাকার পরিমাণ মেলেনি';
  }

  return 'এই পরিমাণের কোনো সেশন ছিল না';
}

export interface AccountSubscriptionTruthSummary {
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
  lineBn: string;
  showRetryPaymentCta: boolean;
  ctaLabelBn: string;
}

/**
 * Produces ONE honest Bangla line describing the account's actual subscription payment state.
 * Never fabricates a paid record when no confirmed subscription payment exists.
 */
export function describeAccountSubscriptionTruth(input: {
  account: Pick<PayAccountDoc, 'planStatus' | 'paidUntilMs' | 'trialEndsAtMs' | 'isSuperAdmin'>;
  effectivePlan: Pick<EffectiveAccountPlan, 'isTrialPlanFallback'> | null;
  planEvaluation: Pick<EvaluatedAccountPlan, 'code' | 'isActive' | 'inGrace'> | null;
  subscriptionReceipts: ReadonlyArray<Pick<PaySessionDoc, 'id' | 'status' | 'paidAtMs'>>;
  subscriptionSessions: ReadonlyArray<
    Pick<PaySessionDoc, 'id' | 'status' | 'expiresAtMs' | 'createdAtMs' | 'payablePaisa'>
  >;
  nowMs: number;
}): AccountSubscriptionTruthSummary {
  const { account, effectivePlan, planEvaluation, subscriptionReceipts, subscriptionSessions, nowMs } =
    input;

  const hasPaidReceipt = subscriptionReceipts.length > 0;
  const hasActivePaidPeriod = Boolean(account.paidUntilMs && account.paidUntilMs > nowMs);

  // Check unpaid subscription attempts (newest first)
  const unpaidSessions = subscriptionSessions
    .filter((s) => s.status !== 'paid')
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
  const latestUnpaid = unpaidSessions[0] || null;
  const latestUnpaidEffective = latestUnpaid
    ? getEffectiveSessionStatus(latestUnpaid, nowMs)
    : null;

  if (hasActivePaidPeriod && hasPaidReceipt) {
    return {
      tone: 'emerald',
      lineBn: 'আপনার সাবস্ক্রিপশন পেমেন্ট নিশ্চিত হয়েছে এবং প্যাকেজ চালু আছে।',
      showRetryPaymentCta: false,
      ctaLabelBn: 'প্যাকেজ রিনিউ / আপগ্রেড',
    };
  }

  if (latestUnpaidEffective === 'waiting') {
    return {
      tone: 'amber',
      lineBn:
        'সাবস্ক্রিপশন পেমেন্ট এখনো নিশ্চিত হয়নি — একটি পেমেন্ট সেশন বর্তমানে অপেক্ষমাণ আছে।',
      showRetryPaymentCta: true,
      ctaLabelBn: 'আবার পেমেন্ট শুরু করুন',
    };
  }

  if (latestUnpaidEffective === 'expired') {
    return {
      tone: 'amber',
      lineBn:
        'সাবস্ক্রিপশন পেমেন্ট এখনো নিশ্চিত হয়নি — সর্বশেষ পেমেন্ট সেশনটির মেয়াদ শেষ হয়ে গেছে।',
      showRetryPaymentCta: true,
      ctaLabelBn: 'আবার পেমেন্ট শুরু করুন',
    };
  }

  if (latestUnpaidEffective === 'failed' || latestUnpaidEffective === 'cancelled') {
    return {
      tone: 'amber',
      lineBn:
        'সাবস্ক্রিপশন পেমেন্ট এখনো নিশ্চিত হয়নি — সর্বশেষ পেমেন্ট চেষ্টা সম্পূর্ণ হয়নি।',
      showRetryPaymentCta: true,
      ctaLabelBn: 'আবার পেমেন্ট শুরু করুন',
    };
  }

  if (planEvaluation && !planEvaluation.isActive) {
    return {
      tone: 'rose',
      lineBn:
        planEvaluation.code === 'suspended'
          ? 'আপনার অ্যাকাউন্ট বর্তমানে স্থগিত আছে।'
          : 'সাবস্ক্রিপশনের মেয়াদ শেষ — কোনো নিশ্চিত পেইড পেমেন্ট রেকর্ড নেই।',
      showRetryPaymentCta: planEvaluation.code !== 'suspended',
      ctaLabelBn: 'পেমেন্ট করে সচল করুন',
    };
  }

  if (planEvaluation?.inGrace) {
    return {
      tone: 'amber',
      lineBn: 'পেইড মেয়াদ শেষ হয়ে গ্রেস পিরিয়ড চলছে — সেবা চালু রাখতে পেমেন্ট সম্পন্ন করুন।',
      showRetryPaymentCta: true,
      ctaLabelBn: 'এখনই পেমেন্ট করুন',
    };
  }

  if (!hasPaidReceipt && !hasActivePaidPeriod) {
    if (account.isSuperAdmin && account.planStatus === 'active') {
      return {
        tone: 'slate',
        lineBn:
          'এখনো কোনো পেইড সাবস্ক্রিপশন পেমেন্ট নিশ্চিত হয়নি — বর্তমানে ট্রায়াল/অ্যাডমিন অ্যাক্সেস চালু আছে।',
        showRetryPaymentCta: true,
        ctaLabelBn: 'সাবস্ক্রিপশন পেমেন্ট শুরু করুন',
      };
    }
    if (
      effectivePlan?.isTrialPlanFallback ||
      planEvaluation?.code === 'trial_active' ||
      account.planStatus === 'trial'
    ) {
      return {
        tone: 'amber',
        lineBn:
          'আপনি বর্তমানে ফ্রি ট্রায়ালে আছেন — এখনো কোনো পেইড সাবস্ক্রিপশন পেমেন্ট নিশ্চিত হয়নি।',
        showRetryPaymentCta: true,
        ctaLabelBn: 'পেমেন্ট করে সাবস্ক্রিপশন চালু করুন',
      };
    }
  }

  if (hasActivePaidPeriod && !hasPaidReceipt) {
    return {
      tone: 'slate',
      lineBn: 'অ্যাডমিন কর্তৃক পেইড মেয়াদ চালু করা আছে — আলাদা পেমেন্ট রসিদ রেকর্ড নেই।',
      showRetryPaymentCta: false,
      ctaLabelBn: 'প্যাকেজ রিনিউ / আপগ্রেড',
    };
  }

  return {
    tone: 'slate',
    lineBn: 'এখনো কোনো নিশ্চিত সাবস্ক্রিপশন পেমেন্ট রেকর্ড হয়নি।',
    showRetryPaymentCta: true,
    ctaLabelBn: 'সাবস্ক্রিপশন পেমেন্ট শুরু করুন',
  };
}

export interface StoreCardMetrics {
  activePendingCount: number;
  totalSessionsCount: number;
  totalPaidCount: number;
  totalPaidPaisa: number;
  lastActivityMs: number | null;
}

/**
 * Computes honest per-store card metrics (real non-test sessions only)
 * using the exact same active-pending rule as Overview, Live Session, and Sidebar.
 */
export function computeStoreCardMetrics(
  sessions: ReadonlyArray<
    Pick<PaySessionDoc, 'status' | 'expiresAtMs' | 'isTest' | 'amountPaisa' | 'createdAtMs' | 'paidAtMs'>
  >,
  nowMs: number
): StoreCardMetrics {
  let activePendingCount = 0;
  let totalSessionsCount = 0;
  let totalPaidCount = 0;
  let totalPaidPaisa = 0;
  let lastActivityMs: number | null = null;

  for (const s of sessions) {
    if (s.isTest) continue;
    totalSessionsCount += 1;
    if (isActivePendingSession(s, nowMs)) {
      activePendingCount += 1;
    }
    if (s.status === 'paid') {
      totalPaidCount += 1;
      totalPaidPaisa += s.amountPaisa || 0;
    }
    const candidateMs = Math.max(s.createdAtMs || 0, s.paidAtMs || 0);
    if (candidateMs > 0 && (lastActivityMs === null || candidateMs > lastActivityMs)) {
      lastActivityMs = candidateMs;
    }
  }

  return {
    activePendingCount,
    totalSessionsCount,
    totalPaidCount,
    totalPaidPaisa,
    lastActivityMs,
  };
}

/**
 * Merchant-portal-safe plan status label — NEVER leaks "সুপার অ্যাডমিন" into merchant views.
 */
export function getMerchantPlanBadgeLabel(
  planEvaluation: Pick<EvaluatedAccountPlan, 'code' | 'labelBn'> | null | undefined
): string {
  if (!planEvaluation) return '';
  if (planEvaluation.labelBn === 'সুপার অ্যাডমিন') {
    return 'সক্রিয়';
  }
  return planEvaluation.labelBn;
}

/**
 * Merchant-portal-safe store role label — NEVER leaks "সুপার অ্যাডমিন" into merchant views.
 */
export function getMerchantStoreRoleLabel(roleLabelBn: string): string {
  if (roleLabelBn === 'সুপার অ্যাডমিন') return 'মালিক';
  return roleLabelBn;
}

/**
 * Single source of truth for Account page "সর্বশেষ সাইন ইন" so it ALWAYS matches
 * the top row of the login history list directly underneath it.
 */
export function resolveLatestSignInMs(
  loginHistory: ReadonlyArray<{ createdAtMs: number }>,
  authLastSignInTime?: string | null
): number | null {
  let latestHistoryMs: number | null = null;
  for (const entry of loginHistory) {
    if (
      typeof entry.createdAtMs === 'number' &&
      Number.isFinite(entry.createdAtMs) &&
      entry.createdAtMs > 0 &&
      (latestHistoryMs === null || entry.createdAtMs > latestHistoryMs)
    ) {
      latestHistoryMs = entry.createdAtMs;
    }
  }
  if (latestHistoryMs !== null) return latestHistoryMs;

  if (authLastSignInTime) {
    const parsed = Date.parse(authLastSignInTime);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

/**
 * Filters pairing tokens to ONLY active (unused, unexpired) tokens, keeping at most 1 newest active token.
 * Used and expired tokens are automatically hidden from the Phone Connection view.
 */
export function filterActivePairingTokens<
  T extends { usedAtMs: number | null; expiresAtMs: number; createdAtMs: number },
>(tokens: ReadonlyArray<T>, nowMs: number): T[] {
  return tokens
    .filter((t) => t.usedAtMs === null && t.expiresAtMs > nowMs)
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 1);
}

const BN_MONTH_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

/**
 * Formats an ISO calendar date string ("YYYY-MM-DD") into a clean Bangla date label
 * (e.g., "২৯ নভে ২০২৬") so English MM/DD/YYYY never leaks into Bangla date controls.
 */
export function formatIsoDateBn(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) return isoDate || 'তারিখ নির্বাচন করুন';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) {
    return isoDate;
  }
  const bnDay = day.toLocaleString('bn-BD');
  const bnYear = String(year).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
  return `${bnDay} ${BN_MONTH_SHORT[monthIdx]} ${bnYear}`;
}

