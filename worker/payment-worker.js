/**
 * PayVerify BD — Reference Cloudflare Worker Contract (Multi-Tenant + Test Verification A7)
 *
 * Public customer page calls: GET  {workerBaseUrl}/session/{sessionId}/status
 * Store / Website calls:      POST {workerBaseUrl}/session/create  (Header: x-store-key OR Authorization Bearer for dashboard test)
 * Android SMS Forwarder:      POST {workerBaseUrl}/sms/ingest      (Header: x-device-key)
 * Owner Dashboard Simulation: POST {workerBaseUrl}/sms/ingest      (Header: Authorization: Bearer <Firebase ID Token>, simulated: true)
 *
 * HARD TEST VERIFICATION SAFETY RULES (enforced on server, never just UI):
 * 1. Test sessions carry isTest = true, testType = 'real' | 'simulation', and expire fast (15 minutes).
 * 2. Test sessions NEVER count toward dailySessionCap quota, NEVER count in sales/revenue,
 *    and NEVER fire the store's production webhook (webhookFired = false, webhookUrl skipped).
 * 3. `simulated: true` in POST /sms/ingest is accepted ONLY when authenticated via
 *    (a) Firebase ID Token belonging to the store account owner, or (b) paired `x-device-key`.
 * 4. A simulated SMS (`simulated: true`) can ONLY ever verify a session where `isTest === true`.
 *    Attempting to verify a real (non-test) session via simulation returns HTTP 403 and NEVER marks it paid.
 * 5. Simulated TrxIDs carry the `SIM` prefix, are flagged `simulated: true`, and never match real sessions.
 */

const TEST_SESSION_TTL_MS = 15 * 60 * 1000;

export function decodeJwtPayloadUnsafe(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = atob(pad);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizePhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('880')) return `0${digits.slice(3)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

/**
 * Extracts and normalizes the receiving SIM/wallet phone number from an Android SMS payload
 * or Firestore paySms document (`receiverNumber` plus common forwarder aliases).
 */
export function extractWorkerReceivingNumber(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const candidate =
    payload.receiverNumber ??
    payload.receivingNumber ??
    payload.simNumber ??
    payload.toNumber ??
    payload.recipientNumber ??
    payload.receiver ??
    payload.walletNumber ??
    payload.simPhone ??
    payload.deviceNumber ??
    payload.to ??
    null;
  const normalized = normalizePhoneDigits(candidate);
  return /^01[3-9]\d{8}$/.test(normalized) ? normalized : null;
}

/**
 * Resolves which store on the SAME merchant account an incoming SMS belongs to at log time:
 *  1. Matched session's storeId (when matched to a same-account session).
 *  2. Explicit sms.storeId if it belongs to the same account.
 *  3. Receiving wallet number (`receiverNumber` / SIM number, or raw SMS text excluding sender):
 *     - If EXACTLY ONE store on the account has that number enabled for `sms.method`, attach its storeId.
 *     - If 0 stores or >=2 stores on the account have that number enabled, keep `storeId: null`.
 * Never attributes across accounts and never deletes or drops unattributed SMS.
 * @param {{ accountId?: string | null, sms?: Record<string, any> | null, accountStores?: Array<Record<string, any>>, matchedSession?: Record<string, any> | null }} params
 */
export function resolveWorkerSmsStoreIdByReceivingNumber({
  accountId = null,
  sms,
  accountStores = [],
  matchedSession = null,
}) {
  const safeSms = sms && typeof sms === 'object' ? sms : {};
  const effectiveAccountId = String(accountId || safeSms.accountId || '').trim();
  const method = String(safeSms.method || '').trim().toLowerCase();
  const receiverNumber = extractWorkerReceivingNumber(safeSms);

  const sameAccountStores = (Array.isArray(accountStores) ? accountStores : []).filter((st) => {
    if (!st || !st.id) return false;
    if (effectiveAccountId && st.accountId && String(st.accountId) !== effectiveAccountId) {
      return false;
    }
    return true;
  });
  const ownedStoreIds = new Set(sameAccountStores.map((st) => String(st.id)));

  if (matchedSession && matchedSession.storeId) {
    const sessStoreId = String(matchedSession.storeId).trim();
    if (!effectiveAccountId || !matchedSession.accountId || String(matchedSession.accountId) === effectiveAccountId) {
      return {
        storeId: sessStoreId,
        receiverNumber,
        attributionReason: 'session_match',
        matchedStoreIds: [sessStoreId],
      };
    }
  }

  const explicitStoreId = String(safeSms.storeId || '').trim();
  if (explicitStoreId && (ownedStoreIds.size === 0 || ownedStoreIds.has(explicitStoreId))) {
    return {
      storeId: explicitStoreId,
      receiverNumber,
      attributionReason: 'explicit_store',
      matchedStoreIds: [explicitStoreId],
    };
  }

  const storeHasEnabledNumber = (store, targetPhone) => {
    if (!targetPhone) return false;
    const methodsToCheck = WORKER_WALLET_METHODS.includes(method) ? [method] : WORKER_WALLET_METHODS;
    for (const m of methodsToCheck) {
      if (store.numberEnabled && store.numberEnabled[m] !== true) continue;
      const list = store.paymentAccounts && Array.isArray(store.paymentAccounts[m])
        ? store.paymentAccounts[m]
        : null;
      if (list && list.length > 0) {
        const hit = list.some(
          (entry) =>
            entry &&
            entry.active !== false &&
            normalizePhoneDigits(entry.number) === targetPhone
        );
        if (hit) return true;
      } else if (store.numbers && store.numbers[m]) {
        if (normalizePhoneDigits(store.numbers[m]) === targetPhone) return true;
      }
    }
    return false;
  };

  if (receiverNumber) {
    const matches = sameAccountStores
      .filter((st) => storeHasEnabledNumber(st, receiverNumber))
      .map((st) => String(st.id));
    if (matches.length === 1) {
      return {
        storeId: matches[0],
        receiverNumber,
        attributionReason: 'unique_receiving_number',
        matchedStoreIds: matches,
      };
    }
    return {
      storeId: null,
      receiverNumber,
      attributionReason:
        matches.length > 1 ? 'ambiguous_shared_number' : 'unmatched_receiving_number',
      matchedStoreIds: matches,
    };
  }

  // Fallback: inspect raw text only when explicit receiverNumber is absent, excluding sender phone.
  const rawText = String(safeSms.raw || '');
  if (rawText) {
    const normalizedSender = normalizePhoneDigits(safeSms.sender);
    const matchedIds = new Set();
    for (const st of sameAccountStores) {
      const methodsToCheck = WORKER_WALLET_METHODS.includes(method) ? [method] : WORKER_WALLET_METHODS;
      for (const m of methodsToCheck) {
        if (st.numberEnabled && st.numberEnabled[m] !== true) continue;
        const candidates = [];
        const list = st.paymentAccounts && Array.isArray(st.paymentAccounts[m])
          ? st.paymentAccounts[m]
          : null;
        if (list && list.length > 0) {
          for (const entry of list) {
            if (entry && entry.active !== false) candidates.push(normalizePhoneDigits(entry.number));
          }
        } else if (st.numbers && st.numbers[m]) {
          candidates.push(normalizePhoneDigits(st.numbers[m]));
        }
        for (const phone of candidates) {
          if (phone && /^01[3-9]\d{8}$/.test(phone) && phone !== normalizedSender && rawText.includes(phone)) {
            matchedIds.add(String(st.id));
          }
        }
      }
    }
    const listIds = Array.from(matchedIds);
    if (listIds.length === 1) {
      return {
        storeId: listIds[0],
        receiverNumber: null,
        attributionReason: 'unique_raw_number',
        matchedStoreIds: listIds,
      };
    }
  }

  return {
    storeId: null,
    receiverNumber: null,
    attributionReason: 'missing_receiving_number',
    matchedStoreIds: [],
  };
}

/**
 * Builds the canonical `paySms` Firestore document at ingest/log time, attaching `storeId`
 * automatically via receiving-number attribution and persisting `receiverNumber`.
 * @param {{ accountId?: string | null, sms: Record<string, any>, accountStores?: Array<Record<string, any>>, matchedSession?: Record<string, any> | null, matchResult?: string, nowMs?: number }} params
 */
export function buildWorkerSmsLogDocument({
  accountId,
  sms,
  accountStores = [],
  matchedSession = null,
  matchResult = 'unmatched',
  nowMs = Date.now(),
}) {
  const attribution = resolveWorkerSmsStoreIdByReceivingNumber({
    accountId,
    sms,
    accountStores,
    matchedSession,
  });
  const isMatched = matchResult === 'matched' && Boolean(matchedSession && matchedSession.id);
  return {
    accountId: String(accountId || sms.accountId || ''),
    storeId: attribution.storeId,
    receiverNumber: attribution.receiverNumber,
    method: String(sms.method || 'bkash').trim().toLowerCase(),
    amountPaisa: Math.trunc(Number(sms.amountPaisa || 0)),
    sender: String(sms.sender || '').trim(),
    trxId: String(sms.trxId || '').trim().toUpperCase(),
    smsTime: sms.smsTimeMs ?? sms.smsTime ?? nowMs,
    receivedAt: nowMs,
    raw: String(sms.raw || '').slice(0, 1000),
    matchResult,
    matched: isMatched,
    dismissed: false,
    sessionId: isMatched ? String(matchedSession.id) : null,
    simulated: Boolean(sms.simulated),
    attributionReason: attribution.attributionReason,
  };
}

/**
 * Formats a webhook target URL strictly as `host + path` (never stores query params or secrets).
 */
export function formatWorkerWebhookDestination(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (!parsed.host) return null;
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/';
    return `${parsed.host}${path}`;
  } catch {
    const cleaned = trimmed.replace(/^https?:\/\//i, '').replace(/^[^/@]+@/, '').split(/[?#]/)[0];
    return cleaned ? cleaned.trim() : null;
  }
}

/**
 * Masks any API keys/secrets before writing to `payActivity` (Prompt 63 security rule).
 */
export function sanitizeWorkerActivityText(raw) {
  return String(raw || '').replace(
    /\b(pvk_|pvs_|whsec_|pv_live_|pv_sec_|pv_test_|sk_live_|sk_test_|pk_live_|pk_test_)([A-Za-z0-9_-]{8,})\b/g,
    (full, prefix, body) => {
      if (body.includes('••••')) return full;
      const tail = body.length >= 4 ? body.slice(-4) : body;
      return `${prefix}••••${tail}`;
    }
  );
}

/**
 * Pure matching & hard safety rule guard shared across Worker handlers.
 * Enforces strict multi-tenant isolation:
 *  - A session belongs to 1 store -> 1 merchant (accountId) -> that merchant's paired active device ONLY.
 *  - Merchant B's device / SMS / numbers can NEVER verify Merchant A's session.
 *  - Revoked or inactive devices are strictly rejected.
 */
export const WORKER_STORE_CLOSED_HOSTED_MSG_BN = 'এই স্টোরটি সাময়িকভাবে বন্ধ আছে';

// Backward-compatible alias
export const WORKER_STORE_SUSPENDED_HOSTED_MSG_BN = WORKER_STORE_CLOSED_HOSTED_MSG_BN;

export const WORKER_STORE_INACTIVE_ERROR_BN =
  'এই স্টোরটি সাময়িকভাবে বন্ধ আছে। নতুন পেমেন্ট সেশন তৈরি করা যাবে না।';

export const WORKER_STORE_SUSPENDED_ERROR_BN = WORKER_STORE_INACTIVE_ERROR_BN;

/** @param {Record<string, any> | null | undefined} store */
export function getWorkerStoreStatus(store) {
  if (!store || typeof store !== 'object') return 'active';
  if (
    store.id === 'store_platform_subscription' ||
    store.type === 'platform' ||
    store.accountId === 'platform'
  ) {
    return 'active';
  }
  if (store.suspended === true || store.status === 'suspended') return 'suspended';
  if (store.status === 'inactive') return 'inactive';
  return 'active';
}

/** @param {Record<string, any> | null | undefined} store */
export function isWorkerStoreSuspended(store) {
  return getWorkerStoreStatus(store) === 'suspended';
}

/** @param {Record<string, any> | null | undefined} store */
export function isWorkerStoreOff(store) {
  const st = getWorkerStoreStatus(store);
  return st === 'inactive' || st === 'suspended';
}

/** @param {{ store?: Record<string, any> | null }} params */
export function evaluateWorkerCredentialUse({ store }) {
  if (!store) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'store_not_found',
      error: 'স্টোরটি খুঁজে পাওয়া যায়নি।',
    };
  }
  const status = getWorkerStoreStatus(store);
  if (status === 'inactive' || status === 'suspended') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'store_inactive',
      storeStatus: status,
      error: WORKER_STORE_INACTIVE_ERROR_BN,
      hostedMessageBn: WORKER_STORE_CLOSED_HOSTED_MSG_BN,
    };
  }
  return {
    ok: true,
    httpStatus: 200,
    storeStatus: 'active',
  };
}

/** @param {{ store?: Record<string, any> | null, amountPaisa?: number }} params */
export function evaluateWorkerSessionCreation({ store, amountPaisa }) {
  if (!store) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'store_not_found',
      error: 'স্টোরটি খুঁজে পাওয়া যায়নি।',
    };
  }
  const status = getWorkerStoreStatus(store);
  if (status === 'inactive' || status === 'suspended') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'store_inactive',
      storeStatus: status,
      error: WORKER_STORE_INACTIVE_ERROR_BN,
      hostedMessageBn: WORKER_STORE_CLOSED_HOSTED_MSG_BN,
    };
  }
  const cleanAmount = Math.trunc(Number(amountPaisa || 0));
  if (!Number.isInteger(cleanAmount) || cleanAmount < 100 || cleanAmount > 100_000_000) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'invalid_amount',
      error: 'সঠিক টাকার পরিমাণ দিন (সর্বনিম্ন ৳১)।',
    };
  }
  return {
    ok: true,
    httpStatus: 200,
    amountPaisa: cleanAmount,
  };
}

/**
 * @param {{
 *   session: Record<string, any>,
 *   sms: Record<string, any>,
 *   store?: Record<string, any> | null,
 *   storeSuspended?: boolean,
 *   storeInactive?: boolean,
 *   device?: Record<string, any> | null,
 *   usedTrxIds?: Set<string> | null,
 *   storeWebhookUrl?: string,
 *   nowMs?: number
 * }} params
 */
export function evaluateWorkerSmsMatch({
  session,
  sms,
  store = null,
  storeSuspended = false,
  storeInactive = false,
  device = null,
  usedTrxIds,
  storeWebhookUrl,
  nowMs = Date.now(),
}) {
  const isSimulated = Boolean(sms.simulated);
  const trxId = String(sms.trxId || '').trim().toUpperCase();

  // HARD STORE LIFECYCLE RULE: While a store is inactive or suspended, SMS matching for that store pauses.
  const storeStatus = getWorkerStoreStatus(store);
  if (storeSuspended === true || storeInactive === true || storeStatus !== 'active') {
    const isSusp = storeSuspended === true || storeStatus === 'suspended';
    return {
      ok: false,
      httpStatus: 423,
      failureCode: 'store_inactive',
      storeStatus: isSusp ? 'suspended' : 'inactive',
      failureReason: isSusp
        ? 'এই স্টোরটি সাময়িকভাবে স্থগিত থাকায় SMS মিলানো বন্ধ আছে।'
        : 'এই স্টোরটি নিষ্ক্রিয় থাকায় SMS মিলানো বন্ধ আছে।',
      webhookFired: false,
    };
  }

  // HARD TENANT ISOLATION RULE 1: Revoked or inactive device can NEVER verify any session
  if (device && device.active === false) {
    return {
      ok: false,
      httpStatus: 403,
      failureCode: 'device_revoked',
      failureReason: 'সংযুক্ত ডিভাইসটি বাতিল বা নিষ্ক্রিয় করা হয়েছে।',
      webhookFired: false,
    };
  }

  // HARD TENANT ISOLATION RULE 2: Device owner must strictly match session merchant accountId
  if (
    device &&
    device.accountId &&
    session.accountId &&
    String(device.accountId) !== String(session.accountId)
  ) {
    return {
      ok: false,
      httpStatus: 403,
      failureCode: 'tenant_mismatch',
      failureReason: 'অন্য মার্চেন্টের অ্যাপ দিয়ে এই স্টোরের পেমেন্ট যাচাই করা নিষিদ্ধ।',
      webhookFired: false,
    };
  }

  // HARD TENANT ISOLATION RULE 3: SMS accountId (when present) must strictly match session accountId
  if (
    sms.accountId &&
    session.accountId &&
    String(sms.accountId) !== String(session.accountId)
  ) {
    return {
      ok: false,
      httpStatus: 403,
      failureCode: 'tenant_mismatch',
      failureReason: 'অন্য মার্চেন্টের অ্যাকাউন্টের SMS দিয়ে এই পেমেন্ট যাচাই করা নিষিদ্ধ।',
      webhookFired: false,
    };
  }

  // HARD TENANT ISOLATION RULE 4: If SMS carries a storeId, it must match the session storeId
  if (sms.storeId && session.storeId && String(sms.storeId) !== String(session.storeId)) {
    return {
      ok: false,
      httpStatus: 403,
      failureCode: 'store_mismatch',
      failureReason: 'ভিন্ন স্টোরের SMS দিয়ে এই সেশন যাচাই করা যাবে না।',
      webhookFired: false,
    };
  }

  // HARD TENANT ISOLATION RULE 5: If SMS includes receiverNumber, it must match the session's store receiving number
  if (sms.receiverNumber && session.number) {
    const smsRecv = normalizePhoneDigits(sms.receiverNumber);
    const sessNum = normalizePhoneDigits(session.number);
    if (smsRecv && sessNum && smsRecv !== sessNum) {
      return {
        ok: false,
        httpStatus: 403,
        failureCode: 'receiver_number_mismatch',
        failureReason: 'ভিন্ন রিসিভিং নম্বরে আসা SMS দিয়ে এই সেশন যাচাই করা যাবে না।',
        webhookFired: false,
      };
    }
  }

  // HARD RULE: Simulation can NEVER verify a real (non-test) session
  if (isSimulated && session.isTest !== true) {
    return {
      ok: false,
      httpStatus: 403,
      failureCode: 'simulation_on_real_session_forbidden',
      failureReason: 'সিমুলেটেড SMS দিয়ে আসল সেশন যাচাই করা নিষিদ্ধ।',
      webhookFired: false,
    };
  }

  // HARD RULE: Simulated TrxIDs must never collide with real TrxIDs
  if (isSimulated && !/^SIM[A-Z0-9_-]{4,60}$/.test(trxId)) {
    return {
      ok: false,
      httpStatus: 400,
      failureCode: 'invalid_simulated_trxid',
      failureReason: 'সিমুলেটেড TrxID অবশ্যই SIM উপসর্গযুক্ত হতে হবে।',
      webhookFired: false,
    };
  }

  if (usedTrxIds && usedTrxIds.has(trxId)) {
    return {
      ok: false,
      httpStatus: 409,
      failureCode: 'trxid_used',
      failureReason: 'trxid_used',
      webhookFired: false,
    };
  }

  const sessStatus = String(session.status || 'waiting').trim().toLowerCase();
  if (sessStatus === 'cancelled') {
    return {
      ok: false,
      httpStatus: 409,
      failureCode: 'cancelled',
      failureReason: 'cancelled',
      webhookFired: false,
    };
  }

  if (sessStatus === 'paid') {
    return {
      ok: false,
      httpStatus: 409,
      failureCode: 'already_paid',
      failureReason: 'already_paid',
      webhookFired: false,
    };
  }

  const sessExpiresMs = parseWorkerTimestampMs(session.expiresAtMs ?? session.expiresAt) ?? 0;
  if (sessStatus === 'expired' || (sessExpiresMs > 0 && nowMs > sessExpiresMs)) {
    return {
      ok: false,
      httpStatus: 410,
      failureCode: 'expired',
      failureReason: 'expired',
      webhookFired: false,
    };
  }

  // Method check: if session was created method-agnostic (session.method is null/empty),
  // accept any enabled method on the store and record sms.method on the verified session.
  if (session.method && sms.method !== session.method) {
    return {
      ok: false,
      httpStatus: 422,
      failureCode: 'no_sms_yet',
      failureReason: 'no_sms_yet',
      webhookFired: false,
    };
  }

  if (Math.trunc(Number(sms.amountPaisa)) !== Math.trunc(Number(session.payablePaisa))) {
    return {
      ok: false,
      httpStatus: 422,
      failureCode: 'amount_mismatch',
      failureReason: 'amount_mismatch',
      expectedAmountPaisa: session.payablePaisa,
      receivedAmountPaisa: Math.trunc(Number(sms.amountPaisa)),
      webhookFired: false,
    };
  }

  // HARD RULE: Test sessions NEVER fire production webhooks
  const shouldFireWebhook = session.isTest === true ? false : Boolean(storeWebhookUrl);
  const testResult =
    session.isTest === true ? (isSimulated ? 'verified_simulated' : 'verified') : undefined;

  return {
    ok: true,
    httpStatus: 200,
    status: 'paid',
    method: sms.method,
    testResult,
    simulated: isSimulated,
    trxId,
    paidAtMs: nowMs,
    webhookFired: shouldFireWebhook,
  };
}

const WORKER_WALLET_METHODS = ['bkash', 'nagad', 'rocket', 'upay'];

/**
 * Pure store checkout payload builder shared by Worker GET /session/{id}/status.
 * Strictly enforces store.numberEnabled[method] === true AND at least one active saved number
 * in canonical store.paymentAccounts (with legacy fallback only when array missing).
 */
export function buildWorkerStoreCheckoutPayload(store) {
  const numberEnabled = (store && store.numberEnabled) || {};
  const paymentAccounts = (store && store.paymentAccounts) || {};
  const legacyNumbers = (store && store.numbers) || {};

  const enabledMethods = [];
  const methodNumbers = {};

  for (const method of WORKER_WALLET_METHODS) {
    if (numberEnabled[method] !== true) continue;
    const rawList = Array.isArray(paymentAccounts[method]) ? paymentAccounts[method] : null;
    let chosen = null;

    if (rawList) {
      const activeEntries = rawList.filter(
        (entry) => entry && entry.active !== false && String(entry.number || '').trim().length > 0
      );
      if (activeEntries.length > 0) {
        const first = activeEntries[0];
        const type = first.type === 'agent' ? 'agent' : 'personal';
        chosen = {
          number: String(first.number).trim(),
          type,
          actionType:
            first.actionType || (type === 'agent' ? 'cash_out' : 'send_money'),
          ...(first.customInstruction ? { customInstruction: String(first.customInstruction) } : {}),
          accountCount: activeEntries.length,
        };
      }
    } else if (String(legacyNumbers[method] || '').trim()) {
      chosen = {
        number: String(legacyNumbers[method]).trim(),
        type: 'personal',
        actionType: 'send_money',
        accountCount: 1,
      };
    }

    if (chosen) {
      enabledMethods.push(method);
      methodNumbers[method] = chosen;
    }
  }

  const rawCats =
    store && store.paymentCategories && typeof store.paymentCategories === 'object'
      ? store.paymentCategories
      : {};
  const paymentCategories = {
    mobileBanking:
      typeof rawCats.mobileBanking === 'boolean' ? rawCats.mobileBanking : true,
    card: typeof rawCats.card === 'boolean' ? rawCats.card : false,
    bank: typeof rawCats.bank === 'boolean' ? rawCats.bank : false,
    banglaQr: typeof rawCats.banglaQr === 'boolean' ? rawCats.banglaQr : false,
  };

  const rawBank =
    store && store.bankDetails && typeof store.bankDetails === 'object'
      ? store.bankDetails
      : {};
  const bankDetails = {
    bankName: typeof rawBank.bankName === 'string' ? rawBank.bankName.trim().slice(0, 120) : '',
    accountName:
      typeof rawBank.accountName === 'string' ? rawBank.accountName.trim().slice(0, 120) : '',
    accountNumber:
      typeof rawBank.accountNumber === 'string' ? rawBank.accountNumber.trim().slice(0, 64) : '',
    branch: typeof rawBank.branch === 'string' ? rawBank.branch.trim().slice(0, 120) : '',
    routingNumber:
      typeof rawBank.routingNumber === 'string' ? rawBank.routingNumber.trim().slice(0, 40) : '',
  };

  const rawQr =
    store && store.banglaQr && typeof store.banglaQr === 'object'
      ? store.banglaQr
      : {};
  const cleanQrDataUrl =
    typeof rawQr.qrImageDataUrl === 'string' ? rawQr.qrImageDataUrl.trim() : '';
  const banglaQr = {
    merchantId:
      typeof rawQr.merchantId === 'string' ? rawQr.merchantId.trim().slice(0, 80) : '',
    qrImageDataUrl:
      cleanQrDataUrl &&
      cleanQrDataUrl.length <= 65000 &&
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(cleanQrDataUrl)
        ? cleanQrDataUrl
        : '',
  };

  return {
    enabledMethods,
    methodNumbers,
    paymentCategories,
    bankDetails,
    banglaQr,
  };
}

export function parseWorkerTimestampMs(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.trunc(val);
  }
  if (typeof val === 'string' && val.trim()) {
    const asNum = Number(val.trim());
    if (Number.isFinite(asNum) && asNum > 0) return Math.trunc(asNum);
    const parsed = Date.parse(val.trim());
    if (Number.isFinite(parsed) && parsed > 0) return Math.trunc(parsed);
  }
  return null;
}

export function sanitizeWorkerRedirectUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildWorkerStoreOrderPrefix(store) {
  const source =
    (store && typeof store.nameEn === 'string' && store.nameEn.trim()) ||
    (store && typeof store.name === 'string' && store.name.trim()) ||
    '';
  const letters = source.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 2);
  if (letters.length === 1) return `${letters}V`;
  return 'PV';
}

/** @param {Record<string, any> | null | undefined} session @param {number} [nowMs] */
export function evaluateWorkerSessionCancel(session, nowMs = Date.now()) {
  if (!session || typeof session !== 'object') {
    return {
      ok: false,
      httpStatus: 404,
      code: 'not_found',
      error: 'পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।',
    };
  }
  const failUrl = sanitizeWorkerRedirectUrl(
    session.failUrl ?? session.fail_url ?? session.cancelUrl ?? session.cancel_url
  );
  const currentStatus = String(session.status || 'waiting').trim().toLowerCase();
  if (currentStatus === 'cancelled') {
    return {
      ok: true,
      httpStatus: 200,
      changed: false,
      status: 'cancelled',
      cancelledAt: parseWorkerTimestampMs(session.cancelledAt),
      failUrl,
    };
  }
  if (currentStatus === 'paid' || (session.trxId && parseWorkerTimestampMs(session.paidAt))) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'already_paid',
      status: 'paid',
      error: 'এই পেমেন্টটি ইতিমধ্যে সম্পন্ন হয়েছে।',
      failUrl,
    };
  }
  const expiresAtMs = parseWorkerTimestampMs(session.expiresAt ?? session.expiresAtMs) ?? 0;
  if (currentStatus === 'expired' || (currentStatus === 'waiting' && expiresAtMs > 0 && nowMs > expiresAtMs)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'expired',
      status: 'expired',
      error: 'এই পেমেন্ট সেশনের মেয়াদ শেষ হয়ে গেছে।',
      failUrl,
    };
  }
  if (currentStatus !== 'waiting') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'invalid_state',
      status: currentStatus,
      error: 'শুধুমাত্র অপেক্ষমাণ সেশন বাতিল করা যায়।',
      failUrl,
    };
  }
  return {
    ok: true,
    httpStatus: 200,
    changed: true,
    status: 'cancelled',
    cancelledAt: nowMs,
    failUrl,
  };
}

/** @param {{ sessionId: string, session: Record<string, any> | null | undefined, store?: Record<string, any> | null, nowMs?: number }} params */
export function buildWorkerSessionStatusResponse({
  sessionId,
  session,
  store = null,
  nowMs = Date.now(),
}) {
  const rawStatus = String(session?.status || 'waiting').trim().toLowerCase();
  const expiresAtMs = parseWorkerTimestampMs(session?.expiresAt) ?? 0;
  let effectiveStatus = rawStatus;
  if (
    rawStatus !== 'cancelled' &&
    rawStatus !== 'paid' &&
    rawStatus !== 'failed' &&
    rawStatus !== 'expired' &&
    expiresAtMs > 0 &&
    nowMs > expiresAtMs
  ) {
    effectiveStatus = 'expired';
  }

  const checkout = buildWorkerStoreCheckoutPayload(store || {});
  const methods = checkout.enabledMethods
    .map((m) => {
      const entry = checkout.methodNumbers[m];
      if (!entry || !entry.number) return null;
      return {
        method: m,
        number: entry.number,
        type: entry.type,
        actionType: entry.actionType,
        ...(entry.customInstruction ? { customInstruction: entry.customInstruction } : {}),
      };
    })
    .filter(Boolean);

  const rawMethod =
    typeof session?.method === 'string' ? session.method.trim().toLowerCase() : '';
  const method = WORKER_WALLET_METHODS.includes(rawMethod) ? rawMethod : null;
  const methodEntry = method ? checkout.methodNumbers[method] : null;
  const number = String(session?.number || methodEntry?.number || '').trim();
  const numberType = methodEntry?.type === 'agent' ? 'agent' : 'personal';
  const actionType = methodEntry?.actionType || (numberType === 'agent' ? 'cash_out' : 'send_money');

  const storeStatus = getWorkerStoreStatus(store);
  const storeSuspended = storeStatus === 'suspended';
  const storeInactive = storeStatus === 'inactive' || storeStatus === 'suspended';

  const successUrl = sanitizeWorkerRedirectUrl(
    session?.successUrl ?? session?.success_url ?? session?.returnUrl ?? session?.return_url
  );
  const failUrl = sanitizeWorkerRedirectUrl(
    session?.failUrl ?? session?.fail_url ?? session?.cancelUrl ?? session?.cancel_url
  );

  return {
    sessionId,
    status: effectiveStatus,
    method,
    number,
    methods,
    methodLocked: Boolean(session?.methodLocked),
    numberType,
    actionType,
    ...(methodEntry?.customInstruction
      ? { customInstruction: methodEntry.customInstruction }
      : {}),
    payablePaisa: Math.trunc(Number(session?.payablePaisa ?? session?.amountPaisa ?? 0)),
    amountPaisa: Math.trunc(Number(session?.amountPaisa ?? session?.payablePaisa ?? 0)),
    uniquePaisa: Boolean(store?.uniquePaisa),
    createdAt: parseWorkerTimestampMs(session?.createdAt),
    expiresAt: expiresAtMs,
    paidAt: parseWorkerTimestampMs(session?.paidAt),
    cancelledAt: parseWorkerTimestampMs(session?.cancelledAt),
    trxId: session?.trxId ? String(session.trxId) : null,
    claimedTrxId: session?.claimedTrxId ? String(session.claimedTrxId) : null,
    claimedAt: parseWorkerTimestampMs(session?.claimedAt),
    claimWaitSeconds:
      typeof session?.claimWaitSeconds === 'number'
        ? session.claimWaitSeconds
        : typeof store?.claimWaitSeconds === 'number'
          ? store.claimWaitSeconds
          : 30,
    sender: session?.sender ? String(session.sender) : null,
    buyerEmail: session?.buyerEmail ? String(session.buyerEmail) : null,
    orderId: typeof session?.orderId === 'string' ? session.orderId : '',
    displayOrderId:
      typeof session?.displayOrderId === 'string' && session.displayOrderId.trim()
        ? session.displayOrderId.trim()
        : null,
    successUrl,
    failUrl,
    cancelRedirectDelaySeconds: (() => {
      const raw = Number(store?.cancelRedirectDelaySeconds);
      if (!Number.isFinite(raw)) return 5;
      const whole = Math.trunc(raw);
      return whole >= 0 && whole <= 60 ? whole : 5;
    })(),
    successRedirectDelaySeconds: (() => {
      const raw = Number(store?.successRedirectDelaySeconds);
      if (!Number.isFinite(raw)) return 8;
      const whole = Math.trunc(raw);
      return whole >= 0 && whole <= 60 ? whole : 8;
    })(),
    storeName: typeof store?.name === 'string' ? store.name.trim() : undefined,
    storeNameEn: typeof store?.nameEn === 'string' ? store.nameEn.trim() : undefined,
    logoUrl: typeof store?.logoUrl === 'string' ? store.logoUrl.trim() : undefined,
    logoDataUrl: typeof store?.logoDataUrl === 'string' ? store.logoDataUrl.trim() : undefined,
    websiteUrl: typeof store?.websiteUrl === 'string' ? store.websiteUrl.trim() : undefined,
    accentColor: typeof store?.accentColor === 'string' ? store.accentColor.trim() : undefined,
    storeStatus,
    storeSuspended,
    storeInactive,
    enabledMethods: checkout.enabledMethods,
    methodNumbers: checkout.methodNumbers,
    paymentCategories: checkout.paymentCategories,
    bankDetails: checkout.bankDetails,
    banglaQr: checkout.banglaQr,
    failureReason: typeof session?.failureReason === 'string' ? session.failureReason : null,
    expectedAmountPaisa:
      typeof session?.expectedAmountPaisa === 'number'
        ? Math.trunc(session.expectedAmountPaisa)
        : null,
    receivedAmountPaisa:
      typeof session?.receivedAmountPaisa === 'number'
        ? Math.trunc(session.receivedAmountPaisa)
        : null,
    isTest: Boolean(session?.isTest),
    ...(session?.testType ? { testType: session.testType } : {}),
    ...(session?.testResult ? { testResult: session.testResult } : {}),
    simulated: Boolean(session?.simulated),
    ...(typeof session?.webhookFired === 'boolean'
      ? { webhookFired: session.webhookFired }
      : {}),
  };
}

/**
 * Part B — Strictly public knowledge payload for PayVerify Support widget.
 * Exposes ONLY visible non-archived payPlans + sanitized public platform config.
 * NEVER includes store keys, device keys, webhook secrets, subscriptionStoreId,
 * merchant accounts, sessions, or SMS records.
 */
export function buildWorkerPublicKnowledgePayload(plans, platformConfig) {
  const safePlans = Array.isArray(plans) ? plans : [];
  const cfg = platformConfig && typeof platformConfig === 'object' ? platformConfig : {};
  const trialPlanId = String(cfg.trialPlanId || '').trim();
  const landing = cfg.landing && typeof cfg.landing === 'object' ? cfg.landing : {};

  const visiblePlans = safePlans
    .filter((p) => p && Boolean(p.visibleOnMarketing) && !p.archived)
    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
    .map((p) => ({
      id: String(p.id || ''),
      name: String(p.name || '').trim(),
      priceMonthly: typeof p.priceMonthly === 'number' && p.priceMonthly > 0 ? p.priceMonthly : null,
      priceYearly: typeof p.priceYearly === 'number' && p.priceYearly > 0 ? p.priceYearly : null,
      storeLimit: Math.max(0, Math.trunc(Number(p.storeLimit || 0))),
      dailySessionCap: Math.max(0, Math.trunc(Number(p.dailySessionCap || 0))),
      deviceLimit: Math.max(0, Math.trunc(Number(p.deviceLimit || 0))),
      features: {
        rotation: Boolean(p.features?.rotation),
        branding: Boolean(p.features?.branding),
        embedded: Boolean(p.features?.embedded),
        apiAccess: Boolean(p.features?.apiAccess),
        woocommerce: Boolean(p.features?.woocommerce),
        analytics: Boolean(p.features?.analytics),
        csvExport: Boolean(p.features?.csvExport),
        manualMatch: Boolean(p.features?.manualMatch),
        members: Math.max(0, Math.trunc(Number(p.features?.members || 0))),
      },
      customPerks: Array.isArray(p.customPerks)
        ? p.customPerks.map((item) => String(item || '').trim()).filter(Boolean)
        : [],
      highlight: Boolean(p.highlight),
      isTrialPlan: Boolean(trialPlanId && p.id === trialPlanId),
    }));

  return {
    service: 'PayVerify BD',
    plans: visiblePlans,
    landing: {
      heroHeadline: String(landing?.hero?.headline || '').trim(),
      heroSupportingLine: String(landing?.hero?.supportingLine || '').trim(),
      howItWorksSteps: Array.isArray(landing?.howItWorksSteps)
        ? landing.howItWorksSteps.map((s) => String(s || '').trim()).filter(Boolean)
        : [],
      benefits: Array.isArray(landing?.benefits)
        ? landing.benefits.map((b) => String(b?.text || '').trim()).filter(Boolean)
        : [],
      faqs: Array.isArray(landing?.faqs)
        ? landing.faqs
            .map((f) => ({
              question: String(f?.question || '').trim(),
              answer: String(f?.answer || '').trim(),
            }))
            .filter((f) => f.question && f.answer)
        : [],
    },
    support: {
      whatsapp: String(cfg.supportWhatsApp || '').trim(),
      phone: String(cfg.supportPhone || '').trim(),
    },
  };
}

const WORKER_SUPER_ADMIN_EMAILS = ['ayshamukta00@gmail.com', 'sadikrtx3060@gmail.com'];
const WORKER_PROTECTED_STORE_FIELDS = new Set([
  'accountId',
  'ownerUid',
  'ownerEmail',
  'type',
  'status',
  'suspended',
  'planId',
  'planStatus',
  'planTier',
  'createdAt',
  'isSuperAdmin',
]);
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-payverify-bf7f992f-98e1-4e60-bc58-5f0f1fdb16d6';

let cachedFirebaseJwks = null;
let cachedFirebaseJwksExpiresAt = 0;

function base64UrlToUint8Array(b64url) {
  const b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob(pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) against Google Secure Token JWKS.
 */
export async function verifyFirebaseIdToken(idToken, projectId, fetchImpl = fetch) {
  const cleanToken = String(idToken || '').trim();
  const parts = cleanToken.split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'অবৈধ অথেনটিকেশন টোকেন।' };
  }

  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));
  } catch {
    return { ok: false, error: 'টোকেন পার্স করা যায়নি।' };
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, error: 'টোকেন হেডার সঠিক নয়।' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedProject = String(projectId || 'pay-verify-bd').trim();
  const expectedIss = `https://securetoken.google.com/${expectedProject}`;
  if (
    !payload ||
    typeof payload.sub !== 'string' ||
    !payload.sub.trim() ||
    payload.aud !== expectedProject ||
    payload.iss !== expectedIss ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec - 60 ||
    (typeof payload.iat === 'number' && payload.iat > nowSec + 300)
  ) {
    return { ok: false, error: 'সেশনের মেয়াদ শেষ হয়েছে বা টোকেন সঠিক নয়। পুনরায় সাইন ইন করুন।' };
  }

  if (!cachedFirebaseJwks || Date.now() > cachedFirebaseJwksExpiresAt) {
    const jwksRes = await fetchImpl(FIREBASE_JWKS_URL);
    if (!jwksRes.ok) {
      return { ok: false, error: 'টোকেন যাচাই সার্ভারের সাথে সংযোগ করা যায়নি।' };
    }
    const jwksBody = await jwksRes.json();
    cachedFirebaseJwks = Array.isArray(jwksBody?.keys) ? jwksBody.keys : [];
    cachedFirebaseJwksExpiresAt = Date.now() + 10 * 60 * 1000;
  }

  const jwk = cachedFirebaseJwks.find((k) => k && k.kid === header.kid);
  if (!jwk) {
    return { ok: false, error: 'টোকেন স্বাক্ষর কী খুঁজে পাওয়া যায়নি। পুনরায় সাইন ইন করুন।' };
  }

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = base64UrlToUint8Array(parts[2]);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
    if (!valid) {
      return { ok: false, error: 'টোকেন স্বাক্ষর যাচাই ব্যর্থ হয়েছে।' };
    }
  } catch {
    return { ok: false, error: 'টোকেন যাচাই করা যায়নি।' };
  }

  const signInProvider =
    payload?.firebase && typeof payload.firebase.sign_in_provider === 'string'
      ? String(payload.firebase.sign_in_provider).trim()
      : '';

  return {
    ok: true,
    claims: {
      uid: String(payload.sub).trim(),
      email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
      emailVerified: payload.email_verified === true,
      signInProvider,
    },
  };
}

/**
 * Pure server-side store ownership & role verifier.
 * Recognizes the real store owner by uid (accountId / ownerUid), verified ownerEmail,
 * verified same-email owner account, Super Admin, or co-owner (when key rotation is not requested).
 * Strictly refuses any non-owner merchant with HTTP 403.
 */
export function verifyWorkerStoreOwner({
  store,
  authClaims,
  callerAccountDoc = null,
  ownerAccountDoc = null,
  requirePrimaryOwner = false,
}) {
  if (!store || typeof store !== 'object') {
    return {
      ok: false,
      httpStatus: 404,
      code: 'store_not_found',
      error: 'স্টোরটি খুঁজে পাওয়া যায়নি।',
    };
  }
  if (!authClaims || !authClaims.uid) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'unauthenticated',
      error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।',
    };
  }

  const uid = String(authClaims.uid).trim();
  const emailLower =
    typeof authClaims.email === 'string' ? authClaims.email.trim().toLowerCase() : '';
  const signInProvider =
    typeof authClaims.signInProvider === 'string' ? authClaims.signInProvider.trim() : '';
  const emailVerified = authClaims.emailVerified === true || signInProvider === 'google.com';

  const isSuperAdmin = Boolean(
    (emailVerified && emailLower && WORKER_SUPER_ADMIN_EMAILS.includes(emailLower)) ||
      (callerAccountDoc && callerAccountDoc.isSuperAdmin === true)
  );

  if (isSuperAdmin) {
    return { ok: true, role: 'super-admin', isSuperAdmin: true };
  }

  if (store.suspended === true || store.status === 'suspended') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'store_suspended',
      error: 'এই স্টোরটি স্থগিত আছে — পরিবর্তন করা যাবে না।',
    };
  }

  const storeAccountId = typeof store.accountId === 'string' ? store.accountId.trim() : '';
  const storeOwnerUid = typeof store.ownerUid === 'string' ? store.ownerUid.trim() : '';
  const storeLegacyOwnerId = typeof store.ownerId === 'string' ? store.ownerId.trim() : '';
  const storeLegacyMerchantId =
    typeof store.merchantId === 'string' ? store.merchantId.trim() : '';
  const storeOwnerEmail =
    typeof store.ownerEmail === 'string' ? store.ownerEmail.trim().toLowerCase() : '';
  const ownerAccountEmail =
    ownerAccountDoc && typeof ownerAccountDoc.email === 'string'
      ? ownerAccountDoc.email.trim().toLowerCase()
      : '';

  const isPrimaryOwner =
    (Boolean(storeAccountId) && storeAccountId === uid) ||
    (Boolean(storeOwnerUid) && storeOwnerUid === uid) ||
    (Boolean(storeLegacyOwnerId) && storeLegacyOwnerId === uid) ||
    (Boolean(storeLegacyMerchantId) && storeLegacyMerchantId === uid) ||
    (emailVerified && Boolean(emailLower) && Boolean(storeOwnerEmail) && storeOwnerEmail === emailLower) ||
    (emailVerified && Boolean(emailLower) && Boolean(ownerAccountEmail) && ownerAccountEmail === emailLower);

  if (isPrimaryOwner) {
    return { ok: true, role: 'primary-owner', isSuperAdmin: false };
  }

  const memberRole =
    store.memberRoles && typeof store.memberRoles === 'object' ? store.memberRoles[uid] : null;
  if (!requirePrimaryOwner && memberRole === 'co-owner') {
    return { ok: true, role: 'co-owner', isSuperAdmin: false };
  }

  return {
    ok: false,
    httpStatus: 403,
    code: 'forbidden',
    error: 'এই স্টোরটি পরিবর্তন করার অনুমতি আপনার নেই।',
  };
}

function hasProtectedField(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.keys(obj).some((k) => WORKER_PROTECTED_STORE_FIELDS.has(k));
}

function sanitizeWorkerPaymentAccounts(rawPaymentAccounts) {
  const result = { bkash: [], nagad: [], rocket: [], upay: [] };
  if (!rawPaymentAccounts || typeof rawPaymentAccounts !== 'object') {
    return { ok: false, error: 'পেমেন্ট নম্বরের তথ্য সঠিক নয়।' };
  }
  const allowedActions = new Set(['send_money', 'cash_in', 'cash_out', 'payment']);
  const allowedTypes = new Set(['personal', 'agent', 'merchant']);

  for (const method of WORKER_WALLET_METHODS) {
    const rawList = Array.isArray(rawPaymentAccounts[method]) ? rawPaymentAccounts[method] : [];
    if (rawList.length > 25) {
      return { ok: false, error: 'প্রতি মাধ্যমে সর্বোচ্চ ২৫টি নম্বর সংরক্ষণ করা যায়।' };
    }
    const seen = new Set();
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const normalized = normalizePhoneDigits(item.number);
      if (!/^01[3-9]\d{8}$/.test(normalized)) {
        return {
          ok: false,
          error: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।',
        };
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      const type = allowedTypes.has(String(item.type)) ? String(item.type) : 'personal';
      const rawAction = String(item.actionType || '');
      const actionType = allowedActions.has(rawAction)
        ? rawAction
        : type === 'agent'
          ? 'cash_out'
          : 'send_money';
      const customInstruction =
        typeof item.customInstruction === 'string'
          ? item.customInstruction.replace(/\r\n/g, '\n').trim().slice(0, 500)
          : '';
      result[method].push({
        number: normalized,
        type,
        actionType,
        ...(customInstruction ? { customInstruction } : {}),
        active: item.active !== undefined ? Boolean(item.active) : true,
      });
    }
  }
  return { ok: true, paymentAccounts: result };
}

function deriveLegacyNumbersFromWorkerAccounts(accounts) {
  const pick = (list) => {
    if (!Array.isArray(list) || list.length === 0) return '';
    const activeFirst = list.find((e) => e.active && e.number);
    return (activeFirst && activeFirst.number) || list[0].number || '';
  };
  return {
    bkash: pick(accounts.bkash),
    nagad: pick(accounts.nagad),
    rocket: pick(accounts.rocket),
    upay: pick(accounts.upay),
  };
}

/**
 * Validates and builds strictly owner-editable payment methods patch for POST /store/:id/payment-methods.
 */
export function validateWorkerPaymentMethodsPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, httpStatus: 400, error: 'অবৈধ অনুরোধ।' };
  }
  if (hasProtectedField(body)) {
    return { ok: false, httpStatus: 400, error: 'সুরক্ষিত স্টোর ফিল্ড এই অনুরোধে পরিবর্তন করা যাবে না।' };
  }
  const accCheck = sanitizeWorkerPaymentAccounts(body.paymentAccounts);
  if (!accCheck.ok) {
    return { ok: false, httpStatus: 400, error: accCheck.error };
  }
  const paymentAccounts = accCheck.paymentAccounts;
  const rawEnabled =
    body.numberEnabled && typeof body.numberEnabled === 'object' ? body.numberEnabled : {};
  const numberEnabled = {
    bkash: paymentAccounts.bkash.length > 0 ? Boolean(rawEnabled.bkash) : false,
    nagad: paymentAccounts.nagad.length > 0 ? Boolean(rawEnabled.nagad) : false,
    rocket: paymentAccounts.rocket.length > 0 ? Boolean(rawEnabled.rocket) : false,
    upay: paymentAccounts.upay.length > 0 ? Boolean(rawEnabled.upay) : false,
  };
  const numbers = deriveLegacyNumbersFromWorkerAccounts(paymentAccounts);
  return {
    ok: true,
    patch: {
      paymentAccounts,
      numbers,
      numberEnabled,
    },
  };
}

/**
 * Validates and builds strictly owner-editable settings/branding patch for POST /store/:id/settings.
 */
export function validateWorkerStoreSettingsPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, httpStatus: 400, error: 'অবৈধ অনুরোধ।' };
  }
  if (hasProtectedField(body)) {
    return { ok: false, httpStatus: 400, error: 'সুরক্ষিত স্টোর ফিল্ড এই অনুরোধে পরিবর্তন করা যাবে না।' };
  }
  const patch = {};
  if (typeof body.name === 'string') {
    const cleanName = body.name.trim().slice(0, 80);
    if (!cleanName) return { ok: false, httpStatus: 400, error: 'স্টোরের নাম লিখুন।' };
    patch.name = cleanName;
  }
  if (typeof body.nameEn === 'string') {
    patch.nameEn = body.nameEn.trim().slice(0, 80);
  }
  if (typeof body.uniquePaisa === 'boolean') {
    patch.uniquePaisa = body.uniquePaisa;
  }
  if (body.sessionMinutes !== undefined) {
    const mins = Math.trunc(Number(body.sessionMinutes));
    if (!Number.isInteger(mins) || mins < 5 || mins > 120) {
      return { ok: false, httpStatus: 400, error: 'সেশনের সময় ৫ থেকে ১২০ মিনিটের মধ্যে হতে হবে।' };
    }
    patch.sessionMinutes = mins;
  }
  if (body.cancelRedirectDelaySeconds !== undefined) {
    const rawCancel = Number(body.cancelRedirectDelaySeconds);
    if (
      typeof body.cancelRedirectDelaySeconds === 'boolean' ||
      body.cancelRedirectDelaySeconds === '' ||
      !Number.isFinite(rawCancel) ||
      !Number.isInteger(rawCancel) ||
      rawCancel < 0 ||
      rawCancel > 60
    ) {
      return {
        ok: false,
        httpStatus: 400,
        error: '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।',
      };
    }
    patch.cancelRedirectDelaySeconds = rawCancel;
  }
  if (body.successRedirectDelaySeconds !== undefined) {
    const rawSuccess = Number(body.successRedirectDelaySeconds);
    if (
      typeof body.successRedirectDelaySeconds === 'boolean' ||
      body.successRedirectDelaySeconds === '' ||
      !Number.isFinite(rawSuccess) ||
      !Number.isInteger(rawSuccess) ||
      rawSuccess < 0 ||
      rawSuccess > 60
    ) {
      return {
        ok: false,
        httpStatus: 400,
        error: '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।',
      };
    }
    patch.successRedirectDelaySeconds = rawSuccess;
  }
  if (typeof body.logoUrl === 'string') {
    const cleanLogo = body.logoUrl.trim().slice(0, 512);
    if (cleanLogo && !/^https?:\/\//i.test(cleanLogo)) {
      return { ok: false, httpStatus: 400, error: 'লোগো URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।' };
    }
    patch.logoUrl = cleanLogo;
  }
  if (typeof body.logoDataUrl === 'string') {
    const cleanData = body.logoDataUrl.trim();
    if (
      cleanData &&
      (cleanData.length > 65000 ||
        !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(cleanData))
    ) {
      return { ok: false, httpStatus: 400, error: 'আপলোড করা লোগো ফাইলটি সঠিক নয় বা আকার অনেক বড়।' };
    }
    patch.logoDataUrl = cleanData;
  }
  if (typeof body.websiteUrl === 'string') {
    const cleanWeb = body.websiteUrl.trim().slice(0, 512);
    if (cleanWeb && !/^https:\/\/.+/.test(cleanWeb)) {
      return { ok: false, httpStatus: 400, error: 'ওয়েবসাইট URL অবশ্যই https:// দিয়ে শুরু হতে হবে।' };
    }
    patch.websiteUrl = cleanWeb;
  }
  if (body.socialLinks !== undefined) {
    if (!body.socialLinks || typeof body.socialLinks !== 'object' || Array.isArray(body.socialLinks)) {
      return { ok: false, httpStatus: 400, error: 'সোশ্যাল লিংকের তথ্য সঠিক নয়।' };
    }
    const allowedSocialKeys = ['facebook', 'whatsapp', 'telegram', 'youtube', 'instagram'];
    const cleanSocial = {};
    for (const key of allowedSocialKeys) {
      const rawVal = body.socialLinks[key];
      const trimmed = typeof rawVal === 'string' ? rawVal.trim() : '';
      if (trimmed.length > 300) {
        return { ok: false, httpStatus: 400, error: 'সোশ্যাল লিংক সর্বোচ্চ ৩০০ অক্ষরের মধ্যে হতে হবে।' };
      }
      if (trimmed) {
        if (key === 'whatsapp' && /^\+?[0-9][0-9\-\s]{5,24}$/.test(trimmed)) {
          cleanSocial[key] = trimmed;
        } else if (/^https:\/\/.+/.test(trimmed)) {
          cleanSocial[key] = trimmed;
        } else {
          return {
            ok: false,
            httpStatus: 400,
            error:
              key === 'whatsapp'
                ? 'WhatsApp লিংক অবশ্যই https://wa.me/... অথবা সঠিক ফোন নম্বর হতে হবে।'
                : 'সোশ্যাল লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।',
          };
        }
      } else {
        cleanSocial[key] = '';
      }
    }
    patch.socialLinks = cleanSocial;
  }
  if (typeof body.accentColor === 'string') {
    const cleanAccent = body.accentColor.trim().slice(0, 16);
    if (cleanAccent) patch.accentColor = cleanAccent;
  }
  if (typeof body.webhookUrl === 'string') {
    const cleanWebhook = body.webhookUrl.trim().slice(0, 512);
    if (cleanWebhook && !/^https?:\/\//i.test(cleanWebhook)) {
      return { ok: false, httpStatus: 400, error: 'Webhook URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।' };
    }
    patch.webhookUrl = cleanWebhook;
  }
  if (body.paymentAccounts !== undefined) {
    const pm = validateWorkerPaymentMethodsPayload({
      paymentAccounts: body.paymentAccounts,
      numberEnabled: body.numberEnabled,
    });
    if (!pm.ok) return pm;
    Object.assign(patch, pm.patch);
  }
  if (body.paymentCategories !== undefined) {
    if (
      !body.paymentCategories ||
      typeof body.paymentCategories !== 'object' ||
      Array.isArray(body.paymentCategories)
    ) {
      return { ok: false, httpStatus: 400, error: 'পেমেন্ট ক্যাটাগরি তথ্য সঠিক নয়।' };
    }
    const rawCats = body.paymentCategories;
    patch.paymentCategories = {
      mobileBanking:
        typeof rawCats.mobileBanking === 'boolean' ? rawCats.mobileBanking : true,
      card: typeof rawCats.card === 'boolean' ? rawCats.card : false,
      bank: typeof rawCats.bank === 'boolean' ? rawCats.bank : false,
      banglaQr: typeof rawCats.banglaQr === 'boolean' ? rawCats.banglaQr : false,
    };
  }
  if (body.bankDetails !== undefined) {
    if (
      !body.bankDetails ||
      typeof body.bankDetails !== 'object' ||
      Array.isArray(body.bankDetails)
    ) {
      return { ok: false, httpStatus: 400, error: 'ব্যাংকের তথ্য সঠিক নয়।' };
    }
    const rawBank = body.bankDetails;
    const normalizedBank = {
      bankName: typeof rawBank.bankName === 'string' ? rawBank.bankName.trim().slice(0, 120) : '',
      accountName:
        typeof rawBank.accountName === 'string' ? rawBank.accountName.trim().slice(0, 120) : '',
      accountNumber:
        typeof rawBank.accountNumber === 'string' ? rawBank.accountNumber.trim().slice(0, 64) : '',
      branch: typeof rawBank.branch === 'string' ? rawBank.branch.trim().slice(0, 120) : '',
      routingNumber:
        typeof rawBank.routingNumber === 'string' ? rawBank.routingNumber.trim().slice(0, 40) : '',
    };
    const anyBankFilled = Boolean(
      normalizedBank.bankName ||
        normalizedBank.accountName ||
        normalizedBank.accountNumber ||
        normalizedBank.branch ||
        normalizedBank.routingNumber
    );
    if (
      anyBankFilled &&
      (!normalizedBank.bankName || !normalizedBank.accountName || !normalizedBank.accountNumber)
    ) {
      return {
        ok: false,
        httpStatus: 400,
        error: 'ব্যাংক ট্রান্সফার সেট করতে ব্যাংকের নাম, অ্যাকাউন্টের নাম এবং অ্যাকাউন্ট নম্বর দিন।',
      };
    }
    patch.bankDetails = normalizedBank;
  }
  if (body.banglaQr !== undefined) {
    if (!body.banglaQr || typeof body.banglaQr !== 'object' || Array.isArray(body.banglaQr)) {
      return { ok: false, httpStatus: 400, error: 'বাংলা QR তথ্য সঠিক নয়।' };
    }
    const rawQr = body.banglaQr;
    const merchantId =
      typeof rawQr.merchantId === 'string' ? rawQr.merchantId.trim().slice(0, 80) : '';
    const qrImageDataUrl =
      typeof rawQr.qrImageDataUrl === 'string' ? rawQr.qrImageDataUrl.trim() : '';
    if (
      qrImageDataUrl &&
      (qrImageDataUrl.length > 65000 ||
        !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(qrImageDataUrl))
    ) {
      return {
        ok: false,
        httpStatus: 400,
        error: 'আপলোড করা বাংলা QR ফাইলটি সঠিক নয় বা আকার অনেক বড়।',
      };
    }
    patch.banglaQr = { merchantId, qrImageDataUrl };
  }
  if (typeof body.webhookSecretHash === 'string' && body.webhookSecretHash) {
    if (!/^[a-f0-9]{64}$/.test(body.webhookSecretHash)) {
      return { ok: false, httpStatus: 400, error: 'Webhook সিক্রেট ফরম্যাট সঠিক নয়।' };
    }
    patch.webhookSecretHash = body.webhookSecretHash;
    patch.webhookSecretSet = true;
    if (typeof body.webhookSecretTail === 'string') {
      patch.webhookSecretTail = body.webhookSecretTail.trim().slice(-8);
    }
    if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) {
      const cleanSecret = body.webhookSecret.trim().slice(0, 256);
      patch.webhookSecret = cleanSecret;
      if (!patch.webhookSecretTail) {
        patch.webhookSecretTail = cleanSecret.slice(-4);
      }
    }
  } else if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) {
    const cleanSecret = body.webhookSecret.trim().slice(0, 256);
    if (cleanSecret.length < 16) {
      return { ok: false, httpStatus: 400, error: 'Webhook সিক্রেট কমপক্ষে ১৬ অক্ষরের হতে হবে।' };
    }
    patch.webhookSecret = cleanSecret;
    patch.webhookSecretSet = true;
    patch.webhookSecretTail =
      typeof body.webhookSecretTail === 'string' && body.webhookSecretTail.trim()
        ? body.webhookSecretTail.trim().slice(-8)
        : cleanSecret.slice(-4);
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, httpStatus: 400, error: 'সংরক্ষণ করার মতো কোনো তথ্য পাওয়া যায়নি।' };
  }
  return { ok: true, patch };
}

/**
 * Validates and builds strictly owner-editable webhook patch for POST /store/:id/webhook.
 */
export function validateWorkerStoreWebhookPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, httpStatus: 400, error: 'অবৈধ অনুরোধ।' };
  }
  if (hasProtectedField(body)) {
    return { ok: false, httpStatus: 400, error: 'সুরক্ষিত স্টোর ফিল্ড এই অনুরোধে পরিবর্তন করা যাবে না।' };
  }
  const patch = {};
  if (typeof body.webhookUrl === 'string') {
    const cleanUrl = body.webhookUrl.trim().slice(0, 512);
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      return { ok: false, httpStatus: 400, error: 'Webhook URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।' };
    }
    patch.webhookUrl = cleanUrl;
  }
  if (typeof body.connectedWebsiteName === 'string') {
    patch.connectedWebsiteName = body.connectedWebsiteName.trim().slice(0, 80);
  }
  if (typeof body.websiteUrl === 'string') {
    const cleanWeb = body.websiteUrl.trim().slice(0, 512);
    if (cleanWeb && !/^https:\/\/.+/.test(cleanWeb)) {
      return { ok: false, httpStatus: 400, error: 'ওয়েবসাইট URL অবশ্যই https:// দিয়ে শুরু হতে হবে।' };
    }
    patch.websiteUrl = cleanWeb;
  }
  if (typeof body.webhookSecretHash === 'string' && body.webhookSecretHash) {
    if (!/^[a-f0-9]{64}$/.test(body.webhookSecretHash)) {
      return { ok: false, httpStatus: 400, error: 'Webhook সিক্রেট ফরম্যাট সঠিক নয়।' };
    }
    patch.webhookSecretHash = body.webhookSecretHash;
    patch.webhookSecretSet = true;
    patch.webhookSecretTail =
      typeof body.webhookSecretTail === 'string' ? body.webhookSecretTail.trim().slice(-8) : '';
    if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) {
      const cleanSecret = body.webhookSecret.trim().slice(0, 256);
      patch.webhookSecret = cleanSecret;
      if (!patch.webhookSecretTail) {
        patch.webhookSecretTail = cleanSecret.slice(-4);
      }
    }
  } else if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) {
    const cleanSecret = body.webhookSecret.trim().slice(0, 256);
    if (cleanSecret.length < 16) {
      return { ok: false, httpStatus: 400, error: 'Webhook সিক্রেট কমপক্ষে ১৬ অক্ষরের হতে হবে।' };
    }
    patch.webhookSecret = cleanSecret;
    patch.webhookSecretSet = true;
    patch.webhookSecretTail =
      typeof body.webhookSecretTail === 'string' && body.webhookSecretTail.trim()
        ? body.webhookSecretTail.trim().slice(-8)
        : cleanSecret.slice(-4);
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, httpStatus: 400, error: 'সংরক্ষণ করতে অন্তত একটি তথ্য দিন।' };
  }
  return { ok: true, patch };
}

/**
 * Validates and builds strictly owner-editable key rotation patch for POST /store/:id/rotate-key.
 */
export function validateWorkerStoreKeyRotationPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, httpStatus: 400, error: 'অবৈধ অনুরোধ।' };
  }
  if (hasProtectedField(body)) {
    return { ok: false, httpStatus: 400, error: 'সুরক্ষিত স্টোর ফিল্ড এই অনুরোধে পরিবর্তন করা যাবে না।' };
  }
  const hash = typeof body.storeKeyHash === 'string' ? body.storeKeyHash.trim() : '';
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    return { ok: false, httpStatus: 400, error: 'স্টোর কী হ্যাশ সঠিক নয়।' };
  }
  return {
    ok: true,
    patch: {
      storeKeyHash: hash,
      storeKeyLegacy: false,
    },
  };
}

/**
 * Validates and builds strictly owner-owned new store document for POST /store/create.
 */
export function validateWorkerStoreCreatePayload(body, authClaims) {
  if (!body || typeof body !== 'object') {
    return { ok: false, httpStatus: 400, error: 'অবৈধ অনুরোধ।' };
  }
  if (!authClaims || !authClaims.uid) {
    return { ok: false, httpStatus: 401, error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।' };
  }
  const storeId = typeof body.id === 'string' ? body.id.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(storeId)) {
    return { ok: false, httpStatus: 400, error: 'স্টোর আইডি সঠিক নয়।' };
  }
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) {
    return { ok: false, httpStatus: 400, error: 'স্টোরের নাম লিখুন।' };
  }
  const storeKeyHash = typeof body.storeKeyHash === 'string' ? body.storeKeyHash.trim() : '';
  if (!/^[a-f0-9]{64}$/.test(storeKeyHash)) {
    return { ok: false, httpStatus: 400, error: 'স্টোর কী হ্যাশ সঠিক নয়।' };
  }
  const logoDataUrl = typeof body.logoDataUrl === 'string' ? body.logoDataUrl.trim() : '';
  if (
    logoDataUrl &&
    (logoDataUrl.length > 65000 ||
      !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(logoDataUrl))
  ) {
    return { ok: false, httpStatus: 400, error: 'আপলোড করা লোগো ফাইলটি সঠিক নয় বা আকার অনেক বড়।' };
  }
  const websiteUrl = typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 512) : '';
  if (websiteUrl && !/^https:\/\/.+/.test(websiteUrl)) {
    return { ok: false, httpStatus: 400, error: 'ওয়েবসাইট URL অবশ্যই https:// দিয়ে শুরু হতে হবে।' };
  }
  const accentColor =
    typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor.trim())
      ? body.accentColor.trim()
      : '#0F766E';

  const uid = String(authClaims.uid).trim();
  const ownerEmail =
    typeof authClaims.email === 'string' ? authClaims.email.trim().toLowerCase() : '';

  return {
    ok: true,
    storeId,
    docFields: {
      accountId: uid,
      ownerUid: uid,
      ownerEmail,
      name,
      type: 'customer',
      status: 'active',
      suspended: false,
      numbers: { bkash: '', nagad: '', rocket: '', upay: '' },
      numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
      paymentAccounts: { bkash: [], nagad: [], rocket: [], upay: [] },
      uniquePaisa: false,
      sessionMinutes: 15,
      storeKeyHash,
      storeKeyLegacy: false,
      webhookUrl: '',
      webhookSecretSet: false,
      lastWebhook: null,
      connectedWebsiteName: '',
      lastWebhookSuccessAt: null,
      webhookFailureCount: 0,
      logoUrl: '',
      logoDataUrl,
      websiteUrl,
      accentColor,
      memberRoles: {},
      memberEmails: {},
      memberUids: [],
    },
  };
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('arrayValue' in fv) {
    const arr = fv.arrayValue?.values;
    return Array.isArray(arr) ? arr.map((item) => fromFirestoreValue(item)) : [];
  }
  if ('mapValue' in fv) {
    const out = {};
    const fields = fv.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function fromFirestoreDocument(docJson) {
  if (!docJson || typeof docJson !== 'object' || !docJson.fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function pemToArrayBuffer(pem) {
  const cleaned = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const raw = atob(cleaned);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleServiceAccountAccessToken(env, fetchImpl = fetch) {
  const clientEmail = env?.FIREBASE_CLIENT_EMAIL || env?.GCP_SERVICE_ACCOUNT_EMAIL || '';
  const privateKeyPem = env?.FIREBASE_PRIVATE_KEY || env?.GCP_PRIVATE_KEY || '';
  if (!clientEmail || !privateKeyPem) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  );
  const claimB64 = uint8ArrayToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const assertion = `${signingInput}.${uint8ArrayToBase64Url(new Uint8Array(sigBuf))}`;

  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Service account token error (HTTP ${tokenRes.status})`);
  }
  const tokenJson = await tokenRes.json();
  return typeof tokenJson.access_token === 'string' ? tokenJson.access_token : null;
}

async function firestoreServiceGetDoc(env, accessToken, collectionPath, docId, fetchImpl = fetch) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || 'pay-verify-bd').trim();
  const databaseId = String(env?.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
  const headers = { Accept: 'application/json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchImpl(endpoint, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore read failed (HTTP ${res.status})`);
  return fromFirestoreDocument(await res.json());
}

const WORKER_APP_VERSION_REGEX = /^\d+\.\d+(?:\.\d+){0,2}$/;

function isValidWorkerPermanentApkUrl(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || /^blob:/i.test(trimmed) || !/^https:\/\//i.test(trimmed) || trimmed.length > 2000) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    const hostLower = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      Boolean(hostLower) &&
      hostLower.includes('.') &&
      hostLower !== 'localhost' &&
      !hostLower.endsWith('.local') &&
      !/^127\./.test(hostLower) &&
      !/^10\./.test(hostLower) &&
      !/^192\.168\./.test(hostLower)
    );
  } catch {
    return false;
  }
}

/**
 * Pure builder for GET /app/version and GET /api/public/app-version.
 * Reads ONE shared config document (`payPlatform/config`) using the exact shared field names:
 * `latestAppVersion`, `latestAppVersionCode`, `appApkUrl`, `appVersionNotes`,
 * `appUpdateMandatory`, `appUpdatePublishedAt`.
 *
 * Refuses temporary `blob:` links, empty/non-https URLs, or non-numeric version names
 * so merchants never receive broken downloads.
 */
export function buildPublicAppVersionResponse(platformConfigDoc, options = {}) {
  const unconfigured = {
    configured: false,
    latestAppVersion: '',
    latestVersion: '',
    versionName: '',
    latestAppVersionCode: 0,
    versionCode: 0,
    apkUrl: '',
    appApkUrl: '',
    appVersionNotes: '',
    releaseNotes: '',
    mandatory: false,
    publishedAt: null,
    updateAvailable: false,
    message: 'আপডেট তথ্য এখনো সেট করা হয়নি।',
  };

  if (!platformConfigDoc || typeof platformConfigDoc !== 'object') {
    return unconfigured;
  }

  const rawVersion =
    typeof platformConfigDoc.latestAppVersion === 'string'
      ? platformConfigDoc.latestAppVersion.trim()
      : '';
  const cleanVersion = /^v\d/i.test(rawVersion) ? rawVersion.slice(1) : rawVersion;
  const rawApkUrl =
    typeof platformConfigDoc.appApkUrl === 'string' ? platformConfigDoc.appApkUrl.trim() : '';
  const rawCode = Number(platformConfigDoc.latestAppVersionCode ?? 0);
  const versionCode = Number.isFinite(rawCode) && rawCode >= 1 ? Math.trunc(rawCode) : 0;

  if (!WORKER_APP_VERSION_REGEX.test(cleanVersion) || !isValidWorkerPermanentApkUrl(rawApkUrl) || versionCode < 1) {
    return unconfigured;
  }

  const notes =
    typeof platformConfigDoc.appVersionNotes === 'string'
      ? platformConfigDoc.appVersionNotes.trim().slice(0, 4000)
      : '';
  const mandatory = Boolean(platformConfigDoc.appUpdateMandatory);
  const publishedAt = platformConfigDoc.appUpdatePublishedAt ?? null;

  const installedCodeRaw = Number(options.currentVersionCode ?? NaN);
  const installedCode =
    Number.isFinite(installedCodeRaw) && installedCodeRaw > 0 ? Math.trunc(installedCodeRaw) : null;
  const updateAvailable = installedCode === null ? true : versionCode > installedCode;
  const message = updateAvailable
    ? `নতুন ভার্সন v${cleanVersion} পাওয়া গেছে।`
    : 'আপনার অ্যাপ আপ টু ডেট আছে।';

  return {
    configured: true,
    latestAppVersion: cleanVersion,
    latestVersion: cleanVersion,
    versionName: cleanVersion,
    latestAppVersionCode: versionCode,
    versionCode,
    apkUrl: rawApkUrl,
    appApkUrl: rawApkUrl,
    appVersionNotes: notes,
    releaseNotes: notes,
    mandatory,
    publishedAt,
    updateAvailable,
    message,
  };
}

async function firestoreServicePatchDoc(
  env,
  accessToken,
  collectionPath,
  docId,
  patchFields,
  serverTimestampFields = ['updatedAt'],
  fetchImpl = fetch
) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || 'pay-verify-bd').trim();
  const databaseId = String(env?.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
  const docName = `projects/${projectId}/databases/${databaseId}/documents/${collectionPath}/${docId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit`;

  const fields = {};
  const fieldPaths = [];
  for (const [k, v] of Object.entries(patchFields)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
      fieldPaths.push(k);
    }
  }

  const fieldTransforms = serverTimestampFields.map((fieldPath) => ({
    fieldPath,
    setToServerValue: 'REQUEST_TIME',
  }));

  const res = await fetchImpl(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields,
          },
          updateMask: { fieldPaths },
          ...(fieldTransforms.length > 0 ? { updateTransforms: fieldTransforms } : {}),
          currentDocument: { exists: true },
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore commit failed (HTTP ${res.status})`);
  }
  return true;
}

async function firestoreServicePatchStoreDoc(
  env,
  accessToken,
  storeId,
  patchFields,
  serverTimestampFields = ['updatedAt'],
  fetchImpl = fetch
) {
  return firestoreServicePatchDoc(
    env,
    accessToken,
    'payStores',
    storeId,
    patchFields,
    serverTimestampFields,
    fetchImpl
  );
}

async function firestoreServiceCreateDoc(
  env,
  accessToken,
  collectionPath,
  docId,
  docFields,
  serverTimestampFields = ['createdAt', 'updatedAt'],
  fetchImpl = fetch
) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || 'pay-verify-bd').trim();
  const databaseId = String(env?.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
  const docName = `projects/${projectId}/databases/${databaseId}/documents/${collectionPath}/${docId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit`;

  const fields = {};
  for (const [k, v] of Object.entries(docFields)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }

  const updateTransforms = serverTimestampFields.map((fieldPath) => ({
    fieldPath,
    setToServerValue: 'REQUEST_TIME',
  }));

  const res = await fetchImpl(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields,
          },
          ...(updateTransforms.length > 0 ? { updateTransforms: updateTransforms } : {}),
          currentDocument: { exists: false },
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore create commit failed (HTTP ${res.status})`);
  }
  return true;
}

async function firestoreServiceCreateStoreDoc(
  env,
  accessToken,
  storeId,
  docFields,
  fetchImpl = fetch
) {
  return firestoreServiceCreateDoc(
    env,
    accessToken,
    'payStores',
    storeId,
    docFields,
    ['createdAt', 'updatedAt', 'storeKeyCreatedAt'],
    fetchImpl
  );
}

async function firestoreServiceRunQuery(env, accessToken, structuredQuery, fetchImpl = fetch) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || 'pay-verify-bd').trim();
  const databaseId = String(env?.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
  const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;
  const res = await fetchImpl(queryUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    throw new Error(`Firestore query failed (HTTP ${res.status})`);
  }
  const rows = await res.json().catch(() => []);
  if (!Array.isArray(rows)) return [];
  const results = [];
  for (const row of rows) {
    if (row && row.document && row.document.fields) {
      const fullName = String(row.document.name || '');
      const docId = fullName.split('/').pop() || '';
      const data = fromFirestoreDocument(row.document);
      if (docId && data) {
        results.push({ id: docId, data });
      }
    }
  }
  return results;
}

async function firestoreServiceQueryFieldEqual(
  env,
  accessToken,
  collectionId,
  fieldPath,
  value,
  limit = 50,
  fetchImpl = fetch
) {
  return firestoreServiceRunQuery(
    env,
    accessToken,
    {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: 'EQUAL',
          value: toFirestoreValue(value),
        },
      },
      limit,
    },
    fetchImpl
  );
}

async function firestoreServiceFindStoreByKeyHash(
  env,
  accessToken,
  storeKeyHash,
  fetchImpl = fetch
) {
  const rows = await firestoreServiceQueryFieldEqual(
    env,
    accessToken,
    'payStores',
    'storeKeyHash',
    storeKeyHash,
    1,
    fetchImpl
  );
  return rows[0] || null;
}

function generateRandomHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateRandomAlphaNum(len = 24) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function isSafePublicWebhookUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed || trimmed.length > 512) return { ok: false, error: 'Missing webhookUrl' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid webhookUrl' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Webhook URL must use https or http' };
  }
  const hostLower = parsed.hostname.toLowerCase();
  if (
    hostLower === 'localhost' ||
    hostLower.endsWith('.local') ||
    hostLower.endsWith('.internal') ||
    /^127\./.test(hostLower) ||
    /^10\./.test(hostLower) ||
    /^192\.168\./.test(hostLower) ||
    /^169\.254\./.test(hostLower) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostLower) ||
    hostLower === '0.0.0.0' ||
    hostLower === '::1' ||
    hostLower === '[::1]'
  ) {
    return { ok: false, error: 'Private or loopback webhook host is not allowed' };
  }
  return { ok: true, url: parsed.toString() };
}

async function signWebhookPayloadHmac(secret, timestampSec, bodyStr) {
  if (!secret || typeof secret !== 'string') return null;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signedInput = `${timestampSec}.${bodyStr}`;
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedInput));
  const sigHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return {
    hex: sigHex,
    header: `t=${timestampSec},v1=${sigHex}`,
  };
}

async function dispatchStoreWebhook({
  env,
  accessToken,
  storeDoc,
  storeId,
  sessionId,
  sessionDoc,
  trxId,
  method,
  sender,
  paidAtMs,
  fetchImpl = fetch,
}) {
  if (!storeDoc || sessionDoc?.isTest === true) return false;
  const urlCheck = isSafePublicWebhookUrl(storeDoc.webhookUrl);
  if (!urlCheck.ok || !urlCheck.url) return false;

  const nowMs = paidAtMs || Date.now();
  const tsSec = Math.floor(nowMs / 1000);
  const payloadObj = {
    event: 'payment.completed',
    sessionId,
    storeId,
    orderId: String(sessionDoc?.orderId || ''),
    displayOrderId: sessionDoc?.displayOrderId || null,
    status: 'paid',
    method: method || sessionDoc?.method || null,
    trxId: trxId || sessionDoc?.trxId || null,
    sender: sender || sessionDoc?.sender || null,
    amountPaisa: Math.trunc(Number(sessionDoc?.amountPaisa ?? sessionDoc?.payablePaisa ?? 0)),
    payablePaisa: Math.trunc(Number(sessionDoc?.payablePaisa ?? sessionDoc?.amountPaisa ?? 0)),
    paidAt: nowMs,
    timestamp: new Date(nowMs).toISOString(),
  };
  const bodyStr = JSON.stringify(payloadObj);
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    'X-PayVerify-Event': 'payment.completed',
    'User-Agent': 'PayVerify-Webhook/1.0',
  };
  if (typeof storeDoc.webhookSecret === 'string' && storeDoc.webhookSecret.trim()) {
    const sig = await signWebhookPayloadHmac(storeDoc.webhookSecret.trim(), tsSec, bodyStr).catch(
      () => null
    );
    if (sig) {
      headers['X-PayVerify-Signature'] = sig.header;
      headers['X-Webhook-Signature'] = sig.hex;
      headers['X-PayVerify-Timestamp'] = String(tsSec);
    }
  }

  let ok = false;
  let status = 'ERR';
  let error = null;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetchImpl(urlCheck.url, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    ok = res.ok;
    status = res.status;
    error = res.ok ? null : `HTTP ${res.status}`;
  } catch (err) {
    ok = false;
    status = 'ERR';
    error =
      err && typeof err === 'object' && 'message' in err && err.message
        ? String(err.message).slice(0, 200)
        : 'Webhook unreachable';
  }

  const dest = formatWorkerWebhookDestination(urlCheck.url);
  const prevFails = Number(storeDoc.webhookFailureCount || 0);
  await firestoreServicePatchStoreDoc(
    env,
    accessToken,
    storeId,
    {
      lastWebhook: {
        ok,
        status,
        orderId: String(sessionDoc?.orderId || sessionId),
        at: nowMs,
        ...(dest ? { url: dest } : {}),
        ...(error ? { error } : {}),
      },
      ...(ok
        ? { lastWebhookSuccessAt: nowMs, webhookFailureCount: 0 }
        : { webhookFailureCount: Math.max(1, Math.trunc(prevFails + 1)) }),
    },
    ['updatedAt'],
    fetchImpl
  ).catch(() => {});

  return ok;
}

function resolveWorkerCorsOrigin(request, env) {
  const configured = typeof env?.ALLOWED_ORIGIN === 'string' ? env.ALLOWED_ORIGIN.trim() : '';
  const reqOrigin = request.headers.get('Origin') || '';
  if (configured && configured !== '*') {
    return reqOrigin && configured.split(',').map((s) => s.trim()).includes(reqOrigin)
      ? reqOrigin
      : configured.split(',')[0].trim();
  }
  if (
    reqOrigin &&
    (/^https:\/\/pay-verify-bd\.(web\.app|firebaseapp\.com)$/i.test(reqOrigin) ||
      /^https:\/\/[a-z0-9-]+\.asia-southeast1\.run\.app$/i.test(reqOrigin) ||
      /^http:\/\/localhost:\d+$/i.test(reqOrigin))
  ) {
    return reqOrigin;
  }
  return configured || '*';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsOrigin = resolveWorkerCorsOrigin(request, env);
    const corsHeaders = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-store-key, x-device-key',
      ...(corsOrigin !== '*' ? { Vary: 'Origin' } : {}),
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true, service: 'payverify-bd-multi-tenant-worker' });
    }

    // Part B — Public knowledge endpoint (strictly visible payPlans + public config; NEVER keys/secrets/sessions)
    if (request.method === 'GET' && url.pathname === '/public/knowledge') {
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json(
          {
            error:
              'Configure Firestore Service Account credentials in Worker env to serve live visible payPlans & public config.',
            contract: buildWorkerPublicKnowledgePayload([], {}),
          },
          501
        );
      }
      try {
        const [planRows, configDoc] = await Promise.all([
          firestoreServiceRunQuery(
            env,
            accessToken,
            { from: [{ collectionId: 'payPlans' }], limit: 50 },
            fetchImpl
          ),
          firestoreServiceGetDoc(env, accessToken, 'payPlatform', 'config', fetchImpl),
        ]);
        const plans = planRows.map((r) => ({ id: r.id, ...r.data }));
        return json(buildWorkerPublicKnowledgePayload(plans, configDoc || {}));
      } catch {
        return json({ error: 'পাবলিক তথ্য লোড করা যায়নি।' }, 500);
      }
    }

    // Public status endpoint used by /pay/:sessionId (polled every 3s)
    // Computes enabledMethods & methodNumbers via buildWorkerStoreCheckoutPayload(store)
    // so OFF methods are completely excluded from the customer storefront response.
    // Returns: { status, method, number, payablePaisa, expiresAt, trxId, storeName, enabledMethods, methodNumbers, successUrl, failUrl, ... }
    const statusMatch = url.pathname.match(/^\/session\/([a-zA-Z0-9_-]{1,128})\/status$/);
    if (request.method === 'GET' && statusMatch) {
      const sessionId = statusMatch[1];
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));

      if (!accessToken) {
        return json(
          {
            error:
              'Configure Firestore Service Account credentials in Worker env to serve live multi-tenant paySessions.',
            sessionId,
          },
          501
        );
      }

      try {
        const sessionDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          fetchImpl
        );
        if (!sessionDoc) {
          return json({ error: 'পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।' }, 404);
        }

        const storeId = typeof sessionDoc.storeId === 'string' ? sessionDoc.storeId.trim() : '';
        const storeDoc = storeId
          ? await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId, fetchImpl)
          : null;

        const payload = buildWorkerSessionStatusResponse({
          sessionId,
          session: sessionDoc,
          store: storeDoc,
          nowMs: Date.now(),
        });

        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, max-age=0',
            ...corsHeaders,
          },
        });
      } catch {
        return json(
          { error: 'সার্ভার থেকে পেমেন্ট সেশন আনা যায়নি।' },
          500
        );
      }
    }

    // Public cancel endpoint (POST /session/:id/cancel):
    // Transitions session from 'waiting' -> 'cancelled' (idempotent if already 'cancelled').
    const cancelMatch = url.pathname.match(/^\/session\/([a-zA-Z0-9_-]{1,128})\/cancel$/);
    if (request.method === 'POST' && cancelMatch) {
      const sessionId = cancelMatch[1];
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));

      if (!accessToken) {
        return json(
          {
            error:
              'Configure Firestore Service Account credentials in Worker env to cancel paySessions.',
            sessionId,
          },
          501
        );
      }

      try {
        const sessionDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          fetchImpl
        );
        const nowMs = Date.now();
        const evaluation = evaluateWorkerSessionCancel(sessionDoc, nowMs);

        if (!evaluation.ok) {
          return json(
            {
              ok: false,
              code: evaluation.code,
              sessionId,
              ...(evaluation.status ? { status: evaluation.status } : {}),
              error: evaluation.error,
              ...(evaluation.failUrl !== undefined ? { failUrl: evaluation.failUrl } : {}),
            },
            evaluation.httpStatus
          );
        }

        if (evaluation.changed) {
          await firestoreServicePatchDoc(
            env,
            accessToken,
            'paySessions',
            sessionId,
            {
              status: 'cancelled',
              cancelledAt: nowMs,
            },
            ['updatedAt'],
            fetchImpl
          );
        }

        return json({
          ok: true,
          sessionId,
          status: 'cancelled',
          changed: evaluation.changed,
          cancelledAt: evaluation.cancelledAt,
          failUrl: evaluation.failUrl,
        });
      } catch {
        return json(
          { ok: false, error: 'পেমেন্ট সেশন বাতিল করা যায়নি, আবার চেষ্টা করুন।' },
          500
        );
      }
    }

    // Session method selection endpoint (buyer picks or switches method inside the hosted session):
    const selectMethodMatch = url.pathname.match(
      /^\/session\/([a-zA-Z0-9_-]{1,128})\/select-method$/
    );
    if (request.method === 'POST' && selectMethodMatch) {
      const sessionId = selectMethodMatch[1];
      const body = await request.json().catch(() => ({}));
      const rawMethod = String(body.method || '').trim().toLowerCase();
      if (!WORKER_WALLET_METHODS.includes(rawMethod)) {
        return json({ error: 'Invalid payment method' }, 400);
      }
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json(
          {
            error:
              'Deploy full matching Worker with Firestore Service Account to persist selected method on paySessions.',
            contract: {
              sessionId,
              method: rawMethod,
            },
          },
          501
        );
      }

      try {
        const sessionDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          fetchImpl
        );
        if (!sessionDoc) {
          return json({ error: 'পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।' }, 404);
        }
        const currStatus = String(sessionDoc.status || 'waiting').toLowerCase();
        const currExpires = parseWorkerTimestampMs(sessionDoc.expiresAt) ?? 0;
        if (currStatus !== 'waiting' || (currExpires > 0 && Date.now() > currExpires)) {
          return json({ ok: false, error: 'এই সেশনের মাধ্যম আর পরিবর্তন করা যাবে না।' }, 409);
        }
        if (sessionDoc.methodLocked === true) {
          return json({ ok: false, error: 'এই সেশনের মাধ্যম নির্ধারিত করা আছে।' }, 409);
        }
        const storeId = typeof sessionDoc.storeId === 'string' ? sessionDoc.storeId.trim() : '';
        const storeDoc = storeId
          ? await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId, fetchImpl)
          : null;
        const checkout = buildWorkerStoreCheckoutPayload(storeDoc || {});
        const entry = checkout.methodNumbers[rawMethod];
        if (!entry || !entry.number) {
          return json({ error: 'নির্বাচিত মাধ্যমটি এই স্টোরে চালু নেই।' }, 400);
        }
        await firestoreServicePatchDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          { method: rawMethod, number: entry.number },
          ['updatedAt'],
          fetchImpl
        );
        return json({ ok: true, sessionId, method: rawMethod, number: entry.number });
      } catch {
        return json({ ok: false, error: 'পেমেন্ট মাধ্যম সংরক্ষণ করা যায়নি।' }, 500);
      }
    }

    // Customer TrxID Claim & Verify Endpoint (POST /session/:id/claim or POST /session/:id/verify)
    // Strictly rejects cancelled (409) and expired (410) sessions so they can never be reopened or verified.
    const claimVerifyMatch = url.pathname.match(
      /^\/session\/([a-zA-Z0-9_-]{1,128})\/(claim|verify)$/
    );
    if (request.method === 'POST' && claimVerifyMatch) {
      const sessionId = claimVerifyMatch[1];
      const body = await request.json().catch(() => ({}));
      const cleanTrxId = String(body.trxId || '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{4,64}$/.test(cleanTrxId)) {
        return json(
          { ok: false, code: 'invalid_trxid', error: 'সঠিক Transaction ID (TrxID) দিন।' },
          400
        );
      }
      const rawMethod = String(body.method || '').trim().toLowerCase();
      const chosenMethod = WORKER_WALLET_METHODS.includes(rawMethod) ? rawMethod : null;
      const cleanSender = typeof body.sender === 'string' ? body.sender.trim().slice(0, 32) : '';

      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json(
          {
            error:
              'Configure Firestore Service Account credentials in Worker env to verify paySessions.',
            sessionId,
          },
          501
        );
      }

      try {
        const sessionDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          fetchImpl
        );
        if (!sessionDoc) {
          return json({ ok: false, code: 'not_found', error: 'পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।' }, 404);
        }

        const nowMs = Date.now();
        const currStatus = String(sessionDoc.status || 'waiting').trim().toLowerCase();
        const expiresAtMs = parseWorkerTimestampMs(sessionDoc.expiresAt) ?? 0;

        if (currStatus === 'paid') {
          return json({
            ok: true,
            status: 'paid',
            sessionId,
            trxId: sessionDoc.trxId || cleanTrxId,
            method: sessionDoc.method || chosenMethod,
            paidAt: parseWorkerTimestampMs(sessionDoc.paidAt) ?? nowMs,
          });
        }
        if (currStatus === 'cancelled') {
          return json(
            {
              ok: false,
              status: 'cancelled',
              code: 'cancelled',
              error: 'এই পেমেন্ট সেশনটি বাতিল করা হয়েছে।',
            },
            409
          );
        }
        if (currStatus === 'expired' || (expiresAtMs > 0 && nowMs > expiresAtMs)) {
          return json(
            {
              ok: false,
              status: 'expired',
              code: 'expired',
              error: 'এই পেমেন্ট সেশনের সময় শেষ হয়ে গেছে।',
            },
            410
          );
        }

        const storeId = typeof sessionDoc.storeId === 'string' ? sessionDoc.storeId.trim() : '';
        const storeDoc = storeId
          ? await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId, fetchImpl)
          : null;

        // Enforce single-use TrxID across the entire platform
        const usedDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'usedTrxIds',
          cleanTrxId,
          fetchImpl
        ).catch(() => null);
        if (usedDoc && usedDoc.sessionId && String(usedDoc.sessionId) !== sessionId) {
          await firestoreServicePatchDoc(
            env,
            accessToken,
            'paySessions',
            sessionId,
            {
              claimedTrxId: cleanTrxId,
              claimedAt: sessionDoc.claimedAt || nowMs,
              failureReason: 'trxid_used',
            },
            ['updatedAt'],
            fetchImpl
          ).catch(() => {});
          return json(
            {
              ok: false,
              status: 'failed',
              failureReason: 'trxid_used',
              error: 'trxid_used',
              sessionId,
            },
            409
          );
        }

        const effectiveMethod =
          sessionDoc.methodLocked && sessionDoc.method
            ? sessionDoc.method
            : chosenMethod || sessionDoc.method || null;

        // Check if an unmatched SMS for this TrxID already arrived for the same merchant account
        const smsRows = await firestoreServiceQueryFieldEqual(
          env,
          accessToken,
          'paySms',
          'trxId',
          cleanTrxId,
          10,
          fetchImpl
        ).catch(() => []);
        const candidateSms = smsRows.find((row) => {
          const d = row.data;
          if (!d || d.dismissed === true || d.matched === true) return false;
          if (sessionDoc.accountId && d.accountId && String(d.accountId) !== String(sessionDoc.accountId)) {
            return false;
          }
          return true;
        });

        if (candidateSms) {
          const sms = candidateSms.data;
          const matchEval = evaluateWorkerSmsMatch({
            session: {
              ...sessionDoc,
              method: effectiveMethod,
              expiresAtMs,
            },
            sms: {
              ...sms,
              trxId: cleanTrxId,
            },
            store: storeDoc,
            usedTrxIds: usedDoc && usedDoc.sessionId !== sessionId ? new Set([cleanTrxId]) : new Set(),
            storeWebhookUrl: storeDoc?.webhookUrl || '',
            nowMs,
          });

          if (matchEval.ok) {
            await firestoreServiceCreateDoc(
              env,
              accessToken,
              'usedTrxIds',
              cleanTrxId,
              {
                trxId: cleanTrxId,
                sessionId,
                storeId,
                accountId: String(sessionDoc.accountId || ''),
                usedAt: nowMs,
              },
              [],
              fetchImpl
            ).catch(() => {});

            const paidSender = cleanSender || sms.sender || sessionDoc.sender || null;
            await firestoreServicePatchDoc(
              env,
              accessToken,
              'paySessions',
              sessionId,
              {
                status: 'paid',
                trxId: cleanTrxId,
                claimedTrxId: cleanTrxId,
                claimedAt: parseWorkerTimestampMs(sessionDoc.claimedAt) ?? nowMs,
                method: matchEval.method || effectiveMethod,
                ...(paidSender ? { sender: paidSender } : {}),
                paidAt: nowMs,
                failureReason: null,
                expectedAmountPaisa: null,
                receivedAmountPaisa: null,
                simulated: matchEval.simulated,
                webhookFired: matchEval.webhookFired,
                ...(matchEval.testResult ? { testResult: matchEval.testResult } : {}),
              },
              ['updatedAt'],
              fetchImpl
            );

            await firestoreServicePatchDoc(
              env,
              accessToken,
              'paySms',
              candidateSms.id,
              {
                matched: true,
                matchResult: 'matched',
                sessionId,
                ...(sms.storeId ? {} : { storeId }),
              },
              [],
              fetchImpl
            ).catch(() => {});

            let webhookFired = matchEval.webhookFired;
            if (webhookFired && storeDoc) {
              webhookFired = await dispatchStoreWebhook({
                env,
                accessToken,
                storeDoc,
                storeId,
                sessionId,
                sessionDoc,
                trxId: cleanTrxId,
                method: matchEval.method || effectiveMethod,
                sender: paidSender,
                paidAtMs: nowMs,
                fetchImpl,
              });
            }

            return json({
              ok: true,
              status: 'paid',
              sessionId,
              trxId: cleanTrxId,
              method: matchEval.method || effectiveMethod,
              paidAt: nowMs,
              webhookFired,
            });
          }

          if (matchEval.failureCode === 'amount_mismatch') {
            await firestoreServicePatchDoc(
              env,
              accessToken,
              'paySessions',
              sessionId,
              {
                claimedTrxId: cleanTrxId,
                claimedAt: nowMs,
                failureReason: 'amount_mismatch',
                expectedAmountPaisa: matchEval.expectedAmountPaisa,
                receivedAmountPaisa: matchEval.receivedAmountPaisa,
              },
              ['updatedAt'],
              fetchImpl
            ).catch(() => {});
            return json(
              {
                ok: false,
                status: 'failed',
                failureReason: 'amount_mismatch',
                expectedAmountPaisa: matchEval.expectedAmountPaisa,
                receivedAmountPaisa: matchEval.receivedAmountPaisa,
                sessionId,
              },
              422
            );
          }

          if (matchEval.failureCode === 'store_inactive') {
            return json(
              {
                ok: false,
                status: 'failed',
                failureReason: matchEval.failureReason,
                code: 'store_inactive',
                sessionId,
              },
              423
            );
          }
        }

        // Otherwise save the buyer's claim so SMS arriving within seconds auto-matches cleanly
        const claimedAtMs = parseWorkerTimestampMs(sessionDoc.claimedAt) ?? nowMs;
        await firestoreServicePatchDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          {
            claimedTrxId: cleanTrxId,
            claimedAt: claimedAtMs,
            ...(effectiveMethod && !sessionDoc.methodLocked ? { method: effectiveMethod } : {}),
            ...(cleanSender ? { sender: cleanSender } : {}),
            failureReason: null,
            expectedAmountPaisa: null,
            receivedAmountPaisa: null,
          },
          ['updatedAt'],
          fetchImpl
        );

        return json({
          ok: true,
          status: 'waiting',
          sessionId,
          claimedTrxId: cleanTrxId,
          claimedAt: claimedAtMs,
        });
      } catch {
        return json(
          { ok: false, error: 'পেমেন্ট যাচাই সম্পন্ন করা যায়নি, আবার চেষ্টা করুন।' },
          500
        );
      }
    }

    // Session creation endpoint:
    // - Production sessions require x-store-key and obey dailySessionCap. `method` is optional (method-agnostic creation supported).
    // - Test sessions (isTest: true, testType: 'real' | 'simulation') accept Authorization: Bearer <idToken> or x-store-key,
    //   use 15-minute expiry (TEST_SESSION_TTL_MS), and NEVER consume plan dailySessionCap quota.
    // - Persists sanitized `successUrl` and `failUrl` so GET /session/:id/status always returns them.
    if (request.method === 'POST' && url.pathname === '/session/create') {
      const storeKey = (request.headers.get('x-store-key') || '').trim();
      const authHeader = request.headers.get('Authorization') || '';
      const body = await request.json().catch(() => ({}));
      const isTest = Boolean(body.isTest);
      const cleanMethod = WORKER_WALLET_METHODS.includes(String(body.method || '').toLowerCase())
        ? String(body.method).toLowerCase()
        : null;

      // Server-side store lifecycle enforcement: inactive or suspended stores cannot create NEW sessions
      if (
        body.storeSuspended === true ||
        body.storeInactive === true ||
        isWorkerStoreOff(body.store)
      ) {
        return json(
          {
            error: WORKER_STORE_INACTIVE_ERROR_BN,
            code: 'store_inactive',
            storeStatus:
              body.storeSuspended === true || isWorkerStoreSuspended(body.store)
                ? 'suspended'
                : 'inactive',
            hostedMessageBn: WORKER_STORE_CLOSED_HOSTED_MSG_BN,
          },
          403
        );
      }

      const rawSuccessCandidate =
        typeof body.successUrl === 'string' && body.successUrl.trim()
          ? body.successUrl
          : typeof body.success_url === 'string' && body.success_url.trim()
            ? body.success_url
            : typeof body.returnUrl === 'string' && body.returnUrl.trim()
              ? body.returnUrl
              : typeof body.return_url === 'string' && body.return_url.trim()
                ? body.return_url
                : '';
      const rawFailCandidate =
        typeof body.failUrl === 'string' && body.failUrl.trim()
          ? body.failUrl
          : typeof body.fail_url === 'string' && body.fail_url.trim()
            ? body.fail_url
            : typeof body.cancelUrl === 'string' && body.cancelUrl.trim()
              ? body.cancelUrl
              : typeof body.cancel_url === 'string' && body.cancel_url.trim()
                ? body.cancel_url
                : '';

      const safeSuccessUrl = rawSuccessCandidate.trim()
        ? sanitizeWorkerRedirectUrl(rawSuccessCandidate)
        : null;
      if (rawSuccessCandidate.trim() && !safeSuccessUrl) {
        return json(
          {
            ok: false,
            code: 'invalid_redirect_url',
            error: 'Success URL অবশ্যই সঠিক http:// বা https:// লিঙ্ক হতে হবে।',
          },
          400
        );
      }

      const safeFailUrl = rawFailCandidate.trim()
        ? sanitizeWorkerRedirectUrl(rawFailCandidate)
        : null;
      if (rawFailCandidate.trim() && !safeFailUrl) {
        return json(
          {
            ok: false,
            code: 'invalid_redirect_url',
            error: 'Fail URL অবশ্যই সঠিক http:// বা https:// লিঙ্ক হতে হবে।',
          },
          400
        );
      }

      if (isTest && !storeKey && !authHeader.startsWith('Bearer ')) {
        return json({ error: 'Unauthorized test session creation' }, 401);
      }
      if (!isTest && !storeKey) {
        return json({ error: 'Missing x-store-key header' }, 401);
      }

      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));

      if (!accessToken) {
        if (isTest) {
          return json(
            {
              error:
                'Deploy full matching Worker with Firestore Service Account to persist test sessions server-side.',
              contract: {
                storeId: body.storeId,
                method: cleanMethod,
                amountPaisa: body.amountPaisa,
                successUrl: safeSuccessUrl,
                failUrl: safeFailUrl,
                isTest: true,
                testType: body.testType === 'simulation' ? 'simulation' : 'real',
                ttlMs: TEST_SESSION_TTL_MS,
                consumesQuota: false,
                webhookSuppressed: true,
              },
            },
            501
          );
        }
        return json(
          { error: 'Deploy full matching Worker to create tenant-scoped paySessions documents.' },
          501
        );
      }

      try {
        const requestedStoreId = typeof body.storeId === 'string' ? body.storeId.trim() : '';
        let resolvedStoreId = requestedStoreId;
        let storeDoc = null;

        if (storeKey) {
          const keyHash = await sha256Hex(storeKey);
          if (requestedStoreId) {
            const candidate = await firestoreServiceGetDoc(
              env,
              accessToken,
              'payStores',
              requestedStoreId,
              fetchImpl
            );
            if (!candidate || candidate.storeKeyHash !== keyHash) {
              return json({ ok: false, error: 'অবৈধ স্টোর কী (x-store-key)।' }, 401);
            }
            storeDoc = candidate;
          } else {
            const found = await firestoreServiceFindStoreByKeyHash(
              env,
              accessToken,
              keyHash,
              fetchImpl
            );
            if (!found) {
              return json({ ok: false, error: 'অবৈধ স্টোর কী (x-store-key)।' }, 401);
            }
            resolvedStoreId = found.id;
            storeDoc = found.data;
          }
        } else {
          // Authenticated dashboard test session (Bearer <Firebase ID Token>)
          const idToken = authHeader.slice(7).trim();
          const tokenResult = await verifyFirebaseIdToken(
            idToken,
            env?.FIREBASE_PROJECT_ID || 'pay-verify-bd',
            fetchImpl
          );
          if (!tokenResult.ok) {
            return json({ ok: false, code: 'invalid_token', error: tokenResult.error }, 401);
          }
          if (!requestedStoreId) {
            return json({ ok: false, error: 'স্টোর আইডি দিন।' }, 400);
          }
          storeDoc = await firestoreServiceGetDoc(
            env,
            accessToken,
            'payStores',
            requestedStoreId,
            fetchImpl
          );
          const callerAccountDoc = await firestoreServiceGetDoc(
            env,
            accessToken,
            'payAccounts',
            tokenResult.claims.uid,
            fetchImpl
          );
          const ownership = verifyWorkerStoreOwner({
            store: storeDoc,
            authClaims: tokenResult.claims,
            callerAccountDoc,
          });
          if (!ownership.ok) {
            return json(
              { ok: false, code: ownership.code, error: ownership.error },
              ownership.httpStatus || 403
            );
          }
        }

        const evalRes = evaluateWorkerSessionCreation({
          store: storeDoc,
          amountPaisa: body.amountPaisa,
        });
        if (!evalRes.ok) {
          return json(
            {
              ok: false,
              code: evalRes.code,
              error: evalRes.error,
              ...(evalRes.storeStatus ? { storeStatus: evalRes.storeStatus } : {}),
              ...(evalRes.hostedMessageBn ? { hostedMessageBn: evalRes.hostedMessageBn } : {}),
            },
            evalRes.httpStatus
          );
        }

        const cleanOrderId =
          typeof body.orderId === 'string' && body.orderId.trim()
            ? body.orderId.trim().slice(0, 128)
            : isTest
              ? `TEST-${Date.now().toString(36).toUpperCase()}`
              : '';
        if (!cleanOrderId) {
          return json({ ok: false, code: 'invalid_order_id', error: 'অর্ডার আইডি দিন।' }, 400);
        }

        const checkout = buildWorkerStoreCheckoutPayload(storeDoc);
        let chosenNumber = '';
        if (cleanMethod) {
          const entry = checkout.methodNumbers[cleanMethod];
          if (!entry || !entry.number) {
            return json(
              { ok: false, code: 'method_disabled', error: 'নির্বাচিত পেমেন্ট মাধ্যমটি চালু নেই।' },
              400
            );
          }
          chosenNumber = entry.number;
        }

        const nowMs = Date.now();
        const rawSessionMins = Number(storeDoc.sessionMinutes ?? 15);
        const sessionMinutes =
          Number.isFinite(rawSessionMins) && rawSessionMins >= 5 && rawSessionMins <= 120
            ? Math.trunc(rawSessionMins)
            : 15;
        const expiresAtMs = nowMs + (isTest ? TEST_SESSION_TTL_MS : sessionMinutes * 60_000);
        const payablePaisa = evalRes.amountPaisa;

        const currentSeq = Number(storeDoc.nextOrderSeq ?? storeDoc.orderSeq ?? 1001);
        const seqNum = Number.isFinite(currentSeq) && currentSeq >= 1001 ? Math.trunc(currentSeq) : 1001;
        const displayOrderId = `${buildWorkerStoreOrderPrefix(storeDoc)}-${seqNum}`;

        const rawIdBytes = new Uint8Array(10);
        crypto.getRandomValues(rawIdBytes);
        const randomHex = Array.from(rawIdBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const sessionId = `${isTest ? 'pst_' : 'ps_'}${randomHex}`;

        const rawBuyerEmail =
          typeof body.buyerEmail === 'string' && body.buyerEmail.trim()
            ? body.buyerEmail.trim().toLowerCase().slice(0, 160)
            : null;

        const sessionDocFields = {
          accountId: String(storeDoc.accountId || storeDoc.ownerUid || ''),
          ownerUid: String(storeDoc.ownerUid || storeDoc.accountId || ''),
          storeId: resolvedStoreId,
          orderId: cleanOrderId,
          displayOrderId,
          method: cleanMethod,
          methodLocked: Boolean(cleanMethod),
          number: chosenNumber,
          amountPaisa: evalRes.amountPaisa,
          payablePaisa,
          status: 'waiting',
          trxId: null,
          sender: null,
          buyerEmail: rawBuyerEmail,
          successUrl: safeSuccessUrl,
          failUrl: safeFailUrl,
          createdAt: nowMs,
          expiresAt: expiresAtMs,
          paidAt: null,
          cancelledAt: null,
          source: 'kenax',
          manual: false,
          memberUids: Array.isArray(storeDoc.memberUids) ? storeDoc.memberUids : [],
          isTest,
          ...(isTest
            ? {
                testType: body.testType === 'simulation' ? 'simulation' : 'real',
                testResult: 'pending',
              }
            : {}),
          simulated: false,
          webhookFired: false,
        };

        await firestoreServiceCreateDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          sessionDocFields,
          ['updatedAt'],
          fetchImpl
        );

        await firestoreServicePatchStoreDoc(
          env,
          accessToken,
          resolvedStoreId,
          { nextOrderSeq: seqNum + 1 },
          [],
          fetchImpl
        ).catch(() => {});

        const publicOrigin =
          typeof env?.PUBLIC_APP_URL === 'string' && env.PUBLIC_APP_URL.trim()
            ? env.PUBLIC_APP_URL.trim().replace(/\/+$/, '')
            : 'https://pay-verify-bd.web.app';

        return json({
          ok: true,
          sessionId,
          displayOrderId,
          orderId: cleanOrderId,
          payablePaisa,
          amountPaisa: evalRes.amountPaisa,
          method: cleanMethod,
          number: chosenNumber,
          expiresAt: expiresAtMs,
          status: 'waiting',
          successUrl: safeSuccessUrl,
          failUrl: safeFailUrl,
          paymentUrl: `${publicOrigin}/pay/${sessionId}`,
        });
      } catch {
        return json(
          { ok: false, error: 'পেমেন্ট সেশন তৈরি করা যায়নি, আবার চেষ্টা করুন।' },
          500
        );
      }
    }

    // SMS ingest endpoint (Android forwarder OR authenticated owner simulation)
    // Android forwarder sends `receiverNumber` (or `receivingNumber`/`simNumber`/`toNumber`)
    // so the Worker attributes `storeId` via resolveWorkerSmsStoreIdByReceivingNumber() at log time.
    if (request.method === 'POST' && url.pathname === '/sms/ingest') {
      const deviceKey = (request.headers.get('x-device-key') || '').trim();
      const authHeader = request.headers.get('Authorization') || '';
      const body = await request.json().catch(() => ({}));
      const isSimulated = Boolean(body.simulated);
      const receiverNumber = extractWorkerReceivingNumber(body);

      if (isSimulated && !deviceKey && !authHeader.startsWith('Bearer ')) {
        return json({ error: 'Simulated SMS requires owner auth or paired x-device-key' }, 401);
      }
      if (!isSimulated && !deviceKey) {
        return json({ error: 'Missing x-device-key header' }, 401);
      }

      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));

      if (!accessToken) {
        if (isSimulated) {
          return json(
            {
              error:
                'Deploy full matching Worker with Firestore Service Account to process simulated ingest server-side.',
              contract: {
                receiverNumber,
                simulated: true,
              },
            },
            501
          );
        }
        return json(
          {
            error: 'Deploy full matching Worker to ingest real device SMS into paySms.',
            contract: {
              receiverNumber,
              attributionRule: 'unique_enabled_receiving_number_or_null',
            },
          },
          501
        );
      }

      try {
        let deviceRecord = null;
        let effectiveAccountId = '';

        if (deviceKey) {
          const deviceKeyHash = await sha256Hex(deviceKey);
          const deviceRows = await firestoreServiceQueryFieldEqual(
            env,
            accessToken,
            'payDevices',
            'keyHash',
            deviceKeyHash,
            1,
            fetchImpl
          );
          if (!deviceRows[0]) {
            return json({ ok: false, code: 'invalid_device', error: 'অবৈধ ডিভাইস কী।' }, 401);
          }
          deviceRecord = { id: deviceRows[0].id, ...deviceRows[0].data };
          if (deviceRecord.active === false) {
            return json(
              { ok: false, code: 'device_revoked', error: 'সংযুক্ত ডিভাইসটি নিষ্ক্রিয় করা হয়েছে।' },
              403
            );
          }
          effectiveAccountId = String(deviceRecord.accountId || '').trim();
          await firestoreServicePatchDoc(
            env,
            accessToken,
            'payDevices',
            deviceRecord.id,
            { lastSeenAt: Date.now(), lastSeen: Date.now() },
            [],
            fetchImpl
          ).catch(() => {});
        } else {
          // Simulated Bearer flow
          const idToken = authHeader.slice(7).trim();
          const tokenResult = await verifyFirebaseIdToken(
            idToken,
            env?.FIREBASE_PROJECT_ID || 'pay-verify-bd',
            fetchImpl
          );
          if (!tokenResult.ok) {
            return json({ ok: false, code: 'invalid_token', error: tokenResult.error }, 401);
          }
          effectiveAccountId = tokenResult.claims.uid;
        }

        const rawMethod = String(body.method || 'bkash').trim().toLowerCase();
        const method = WORKER_WALLET_METHODS.includes(rawMethod) ? rawMethod : 'bkash';
        const trxId = String(body.trxId || '').trim().toUpperCase();
        const rawAmountPaisa =
          body.amountPaisa !== undefined
            ? Math.trunc(Number(body.amountPaisa))
            : Math.round(Number(body.amount || 0) * 100);
        if (!trxId || !/^[A-Z0-9_-]{4,64}$/.test(trxId) || !Number.isFinite(rawAmountPaisa) || rawAmountPaisa <= 0) {
          return json({ ok: false, error: 'SMS-এর TrxID বা টাকার পরিমাণ সঠিক নয়।' }, 400);
        }

        const nowMs = Date.now();
        const smsInput = {
          accountId: effectiveAccountId,
          storeId: typeof body.storeId === 'string' && body.storeId.trim() ? body.storeId.trim() : null,
          receiverNumber,
          method,
          amountPaisa: rawAmountPaisa,
          sender: String(body.sender || '').trim().slice(0, 32),
          trxId,
          smsTimeMs: parseWorkerTimestampMs(body.smsTimeMs ?? body.smsTime) ?? nowMs,
          raw: String(body.raw || '').slice(0, 1000),
          simulated: isSimulated,
        };

        const [accountStoreRows, usedDoc, waitingSessionRows] = await Promise.all([
          effectiveAccountId
            ? firestoreServiceQueryFieldEqual(
                env,
                accessToken,
                'payStores',
                'accountId',
                effectiveAccountId,
                50,
                fetchImpl
              ).catch(() => [])
            : Promise.resolve([]),
          firestoreServiceGetDoc(env, accessToken, 'usedTrxIds', trxId, fetchImpl).catch(() => null),
          effectiveAccountId
            ? firestoreServiceQueryFieldEqual(
                env,
                accessToken,
                'paySessions',
                'accountId',
                effectiveAccountId,
                100,
                fetchImpl
              ).catch(() => [])
            : Promise.resolve([]),
        ]);

        const accountStores = accountStoreRows.map((r) => ({ id: r.id, ...r.data }));
        let candidateSession = null;

        // If explicit sessionId supplied (e.g. simulated test), inspect it directly first
        const targetSessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
        if (targetSessionId) {
          const directSess = await firestoreServiceGetDoc(
            env,
            accessToken,
            'paySessions',
            targetSessionId,
            fetchImpl
          );
          if (directSess) {
            candidateSession = { id: targetSessionId, data: directSess };
          }
        } else {
          // Prefer waiting non-expired, non-cancelled session claimed with this TrxID OR matching amount/method
          const activeWaiting = waitingSessionRows
            .filter((r) => {
              const s = r.data;
              if (!s || String(s.status || '').toLowerCase() !== 'waiting') return false;
              const exp = parseWorkerTimestampMs(s.expiresAt) ?? 0;
              if (exp > 0 && nowMs > exp) return false;
              if (isSimulated && s.isTest !== true) return false;
              return true;
            })
            .sort((a, b) => (parseWorkerTimestampMs(b.data.createdAt) || 0) - (parseWorkerTimestampMs(a.data.createdAt) || 0));

          candidateSession =
            activeWaiting.find(
              (r) => String(r.data.claimedTrxId || '').toUpperCase() === trxId
            ) ||
            activeWaiting.find((r) => {
              const s = r.data;
              if (smsInput.storeId && s.storeId && String(s.storeId) !== String(smsInput.storeId)) {
                return false;
              }
              if (s.method && String(s.method).toLowerCase() !== method) return false;
              if (receiverNumber && s.number && normalizePhoneDigits(s.number) !== receiverNumber) {
                return false;
              }
              return Math.trunc(Number(s.payablePaisa ?? s.amountPaisa ?? 0)) === rawAmountPaisa;
            }) ||
            null;
        }

        let matchedSessionObj = null;
        let matchEval = null;
        let matchedStoreDoc = null;

        if (candidateSession) {
          const sess = candidateSession.data;
          const sessStoreId = typeof sess.storeId === 'string' ? sess.storeId.trim() : '';
          matchedStoreDoc =
            accountStores.find((st) => st.id === sessStoreId) ||
            (sessStoreId
              ? await firestoreServiceGetDoc(env, accessToken, 'payStores', sessStoreId, fetchImpl)
              : null);

          const sessExpiresMs = parseWorkerTimestampMs(sess.expiresAt) ?? 0;
          matchEval = evaluateWorkerSmsMatch({
            session: {
              ...sess,
              id: candidateSession.id,
              expiresAtMs: sessExpiresMs,
            },
            sms: smsInput,
            store: matchedStoreDoc,
            device: deviceRecord,
            usedTrxIds: usedDoc && usedDoc.sessionId !== candidateSession.id ? new Set([trxId]) : new Set(),
            storeWebhookUrl: matchedStoreDoc?.webhookUrl || '',
            nowMs,
          });

          if (matchEval.ok) {
            matchedSessionObj = { id: candidateSession.id, ...sess };
          }
        }

        const smsDocId = `sms_${nowMs.toString(36)}_${generateRandomHex(6)}`;
        const matchResultLabel =
          matchEval && matchEval.ok
            ? 'matched'
            : usedDoc
              ? 'duplicate_trxid'
              : matchEval && matchEval.failureCode === 'expired'
                ? 'late'
                : 'unmatched';

        const smsDoc = buildWorkerSmsLogDocument({
          accountId: effectiveAccountId || matchedSessionObj?.accountId || '',
          sms: smsInput,
          accountStores,
          matchedSession: matchedSessionObj,
          matchResult: matchResultLabel,
          nowMs,
        });

        await firestoreServiceCreateDoc(
          env,
          accessToken,
          'paySms',
          smsDocId,
          smsDoc,
          [],
          fetchImpl
        );

        if (matchEval && matchEval.ok && matchedSessionObj) {
          await firestoreServiceCreateDoc(
            env,
            accessToken,
            'usedTrxIds',
            trxId,
            {
              trxId,
              sessionId: matchedSessionObj.id,
              storeId: matchedSessionObj.storeId,
              accountId: String(matchedSessionObj.accountId || effectiveAccountId),
              usedAt: nowMs,
            },
            [],
            fetchImpl
          ).catch(() => {});

          await firestoreServicePatchDoc(
            env,
            accessToken,
            'paySessions',
            matchedSessionObj.id,
            {
              status: 'paid',
              trxId,
              method,
              ...(smsInput.sender ? { sender: smsInput.sender } : {}),
              paidAt: nowMs,
              failureReason: null,
              expectedAmountPaisa: null,
              receivedAmountPaisa: null,
              simulated: matchEval.simulated,
              webhookFired: matchEval.webhookFired,
              ...(matchEval.testResult ? { testResult: matchEval.testResult } : {}),
            },
            ['updatedAt'],
            fetchImpl
          );

          let webhookFired = matchEval.webhookFired;
          if (webhookFired && matchedStoreDoc) {
            webhookFired = await dispatchStoreWebhook({
              env,
              accessToken,
              storeDoc: matchedStoreDoc,
              storeId: matchedSessionObj.storeId,
              sessionId: matchedSessionObj.id,
              sessionDoc: matchedSessionObj,
              trxId,
              method,
              sender: smsInput.sender,
              paidAtMs: nowMs,
              fetchImpl,
            });
          }

          return json({
            ok: true,
            matched: true,
            smsId: smsDocId,
            sessionId: matchedSessionObj.id,
            trxId,
            webhookFired,
            ...(matchEval.testResult ? { testResult: matchEval.testResult } : {}),
          });
        }

        if (matchEval && !matchEval.ok && candidateSession) {
          if (matchEval.failureCode === 'simulation_on_real_session_forbidden' || matchEval.httpStatus === 403) {
            return json(
              {
                ok: false,
                matched: false,
                smsId: smsDocId,
                code: matchEval.failureCode,
                error: matchEval.failureReason,
                webhookFired: false,
              },
              matchEval.httpStatus || 403
            );
          }
          if (matchEval.failureCode === 'amount_mismatch') {
            await firestoreServicePatchDoc(
              env,
              accessToken,
              'paySessions',
              candidateSession.id,
              {
                failureReason: 'amount_mismatch',
                expectedAmountPaisa: matchEval.expectedAmountPaisa,
                receivedAmountPaisa: matchEval.receivedAmountPaisa,
              },
              ['updatedAt'],
              fetchImpl
            ).catch(() => {});
          }
        }

        return json({
          ok: true,
          matched: false,
          smsId: smsDocId,
          matchResult: matchResultLabel,
          storeId: smsDoc.storeId,
          receiverNumber: smsDoc.receiverNumber,
          webhookFired: false,
        });
      } catch {
        return json({ ok: false, error: 'SMS প্রক্রিয়া করা যায়নি।' }, 500);
      }
    }

    // Authenticated Merchant Store Creation Endpoint (Service Account backed):
    // - POST /store/create
    if (request.method === 'POST' && url.pathname === '/store/create') {
      const authHeader = request.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return json({ ok: false, code: 'unauthenticated', error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।' }, 401);
      }

      const idToken = authHeader.slice(7).trim();
      const tokenResult = await verifyFirebaseIdToken(
        idToken,
        env?.FIREBASE_PROJECT_ID || 'pay-verify-bd'
      );
      if (!tokenResult.ok) {
        return json({ ok: false, code: 'invalid_token', error: tokenResult.error }, 401);
      }

      const body = await request.json().catch(() => ({}));
      const validated = validateWorkerStoreCreatePayload(body, tokenResult.claims);
      if (!validated.ok) {
        return json(
          { ok: false, code: 'validation_error', error: validated.error },
          validated.httpStatus || 400
        );
      }

      const accessToken = await getGoogleServiceAccountAccessToken(env).catch(() => null);
      if (!accessToken) {
        return json(
          {
            ok: false,
            code: 'service_account_unconfigured',
            error: 'Worker সার্ভিস অ্যাকাউন্ট এখনো কনফিগার করা হয়নি।',
          },
          501
        );
      }

      try {
        await firestoreServiceCreateStoreDoc(
          env,
          accessToken,
          validated.storeId,
          validated.docFields
        );
        return json({
          ok: true,
          storeId: validated.storeId,
          updatedAtMs: Date.now(),
        });
      } catch {
        return json(
          {
            ok: false,
            code: 'create_failed',
            error: 'নতুন স্টোর তৈরি করা যায়নি, আবার চেষ্টা করুন।',
          },
          500
        );
      }
    }

    // Authenticated Merchant Store Save Endpoints (Service Account backed):
    // - POST /store/:storeId/payment-methods
    // - POST /store/:storeId/settings
    // - POST /store/:storeId/webhook
    // - POST /store/:storeId/rotate-key
    // - POST /store/:storeId/live-confirm
    // Verifies Firebase ID token cryptographically, checks real store ownership (uid, verified/Google email,
    // or Super Admin) on the server, rejects protected fields, and saves via Firestore Service Account.
    const merchantSaveMatch = url.pathname.match(
      /^\/store\/([a-zA-Z0-9_-]{1,128})\/(payment-methods|settings|webhook|rotate-key|live-confirm)$/
    );
    if (request.method === 'POST' && merchantSaveMatch) {
      const storeId = merchantSaveMatch[1];
      const action = merchantSaveMatch[2];
      const authHeader = request.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return json({ ok: false, code: 'unauthenticated', error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।' }, 401);
      }

      const idToken = authHeader.slice(7).trim();
      const tokenResult = await verifyFirebaseIdToken(
        idToken,
        env?.FIREBASE_PROJECT_ID || 'pay-verify-bd'
      );
      if (!tokenResult.ok) {
        return json({ ok: false, code: 'invalid_token', error: tokenResult.error }, 401);
      }

      const body = await request.json().catch(() => ({}));
      const validated =
        action === 'payment-methods'
          ? validateWorkerPaymentMethodsPayload(body)
          : action === 'settings'
            ? validateWorkerStoreSettingsPayload(body)
            : action === 'webhook'
              ? validateWorkerStoreWebhookPayload(body)
              : action === 'live-confirm'
                ? hasProtectedField(body)
                  ? { ok: false, httpStatus: 400, error: 'সুরক্ষিত স্টোর ফিল্ড এই অনুরোধে পরিবর্তন করা যাবে না।' }
                  : { ok: true, patch: { liveConfirmedManually: true } }
                : validateWorkerStoreKeyRotationPayload(body);

      if (!validated.ok) {
        return json(
          { ok: false, code: 'validation_error', error: validated.error },
          validated.httpStatus || 400
        );
      }

      const accessToken = await getGoogleServiceAccountAccessToken(env).catch(() => null);
      if (!accessToken) {
        return json(
          {
            ok: false,
            code: 'service_account_unconfigured',
            error: 'Worker সার্ভিস অ্যাকাউন্ট এখনো কনফিগার করা হয়নি।',
          },
          501
        );
      }

      try {
        const storeDoc = await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId);
        const callerAccountDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'payAccounts',
          tokenResult.claims.uid
        );
        const storeLookupOwnerId =
          storeDoc &&
          ((typeof storeDoc.accountId === 'string' && storeDoc.accountId.trim()) ||
            (typeof storeDoc.ownerUid === 'string' && storeDoc.ownerUid.trim()) ||
            (typeof storeDoc.ownerId === 'string' && storeDoc.ownerId.trim()) ||
            (typeof storeDoc.merchantId === 'string' && storeDoc.merchantId.trim()) ||
            '');
        const ownerAccountDoc =
          storeLookupOwnerId &&
          storeLookupOwnerId !== tokenResult.claims.uid &&
          storeLookupOwnerId !== 'platform'
            ? await firestoreServiceGetDoc(env, accessToken, 'payAccounts', storeLookupOwnerId)
            : null;

        const ownership = verifyWorkerStoreOwner({
          store: storeDoc,
          authClaims: tokenResult.claims,
          callerAccountDoc,
          ownerAccountDoc,
          requirePrimaryOwner: action === 'rotate-key',
        });

        if (!ownership.ok) {
          return json(
            { ok: false, code: ownership.code, error: ownership.error },
            ownership.httpStatus || 403
          );
        }

        const timestampFields = ['updatedAt'];
        if (action === 'webhook') {
          timestampFields.push('webhookUpdatedAt');
          if (validated.patch.webhookSecretHash) {
            timestampFields.push('webhookSecretCreatedAt');
          }
        } else if (action === 'rotate-key') {
          timestampFields.push('storeKeyCreatedAt');
        } else if (action === 'settings' && validated.patch.webhookSecretHash) {
          timestampFields.push('webhookSecretCreatedAt', 'webhookUpdatedAt');
        }

        await firestoreServicePatchStoreDoc(
          env,
          accessToken,
          storeId,
          validated.patch,
          timestampFields
        );

        return json({
          ok: true,
          storeId,
          action,
          role: ownership.role,
          updatedAtMs: Date.now(),
        });
      } catch {
        return json(
          {
            ok: false,
            code: 'save_failed',
            error: 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।',
          },
          500
        );
      }
    }

    // Store API Credential Management Endpoints (GET/POST /store/:id/api-credential, POST /store/:id/api-credential/revoke)
    const apiCredMatch = url.pathname.match(
      /^\/store\/([a-zA-Z0-9_-]{1,128})\/api-credential(?:\/(revoke))?$/
    );
    if (apiCredMatch) {
      const storeId = apiCredMatch[1];
      const isRevoke = apiCredMatch[2] === 'revoke';
      const authHeader = request.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return json({ ok: false, code: 'unauthenticated', error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।' }, 401);
      }
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const tokenResult = await verifyFirebaseIdToken(
        authHeader.slice(7).trim(),
        env?.FIREBASE_PROJECT_ID || 'pay-verify-bd',
        fetchImpl
      );
      if (!tokenResult.ok) {
        return json({ ok: false, code: 'invalid_token', error: tokenResult.error }, 401);
      }

      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json(
          { ok: false, code: 'service_account_unconfigured', error: 'Worker সার্ভিস অ্যাকাউন্ট এখনো কনফিগার করা হয়নি।' },
          501
        );
      }

      try {
        const storeDoc = await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId, fetchImpl);
        const callerAccountDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'payAccounts',
          tokenResult.claims.uid,
          fetchImpl
        );
        const storeLookupOwnerId =
          storeDoc &&
          ((typeof storeDoc.accountId === 'string' && storeDoc.accountId.trim()) ||
            (typeof storeDoc.ownerUid === 'string' && storeDoc.ownerUid.trim()) ||
            '');
        const ownerAccountDoc =
          storeLookupOwnerId && storeLookupOwnerId !== tokenResult.claims.uid && storeLookupOwnerId !== 'platform'
            ? await firestoreServiceGetDoc(env, accessToken, 'payAccounts', storeLookupOwnerId, fetchImpl)
            : null;
        const ownership = verifyWorkerStoreOwner({
          store: storeDoc,
          authClaims: tokenResult.claims,
          callerAccountDoc,
          ownerAccountDoc,
          requirePrimaryOwner: request.method === 'POST',
        });
        if (!ownership.ok) {
          return json({ ok: false, code: ownership.code, error: ownership.error }, ownership.httpStatus || 403);
        }

        if (request.method === 'GET' && !isRevoke) {
          const cred = storeDoc?.apiCredential;
          if (!cred || typeof cred !== 'object' || !cred.key) {
            return json({ exists: false, apiKey: null, secretTail: null, createdAt: null });
          }
          return json({
            exists: true,
            apiKey: String(cred.key),
            secretTail: typeof cred.secretTail === 'string' ? cred.secretTail : null,
            createdAt: parseWorkerTimestampMs(cred.createdAtMs ?? cred.createdAt),
          });
        }

        if (request.method === 'POST' && isRevoke) {
          await firestoreServicePatchStoreDoc(
            env,
            accessToken,
            storeId,
            { apiCredential: null },
            ['updatedAt'],
            fetchImpl
          );
          return json({ ok: true, storeId });
        }

        if (request.method === 'POST' && !isRevoke) {
          const nowMs = Date.now();
          const apiKey = `pv_live_${generateRandomAlphaNum(24)}`;
          const secret = `pv_sec_${generateRandomAlphaNum(36)}`;
          const secretTail = secret.slice(-4);
          const secretHash = await sha256Hex(secret);
          await firestoreServicePatchStoreDoc(
            env,
            accessToken,
            storeId,
            {
              apiCredential: {
                key: apiKey,
                secretMasked: `••••••••••••••••••••${secretTail}`,
                secretHash,
                secretTail,
                createdAtMs: nowMs,
              },
            },
            ['updatedAt'],
            fetchImpl
          );
          return json({ ok: true, apiKey, secret, secretTail, createdAtMs: nowMs });
        }
      } catch {
        return json({ ok: false, error: 'API credential প্রক্রিয়া করা যায়নি।' }, 500);
      }
    }

    // Store webhook connection test endpoint (POST /store/:storeId/webhook/test)
    // Authenticated via Authorization: Bearer <Firebase ID Token>.
    // Sends a real PayVerify test ping to public HTTPS/HTTP webhookUrl (SSRF-guarded)
    // signed with store.webhookSecret (when stored) and returns honest delivery result.
    const webhookTestMatch = url.pathname.match(
      /^\/store\/([a-zA-Z0-9_-]{1,128})\/webhook\/test$/
    );
    if (request.method === 'POST' && webhookTestMatch) {
      const storeId = webhookTestMatch[1];
      const authHeader = request.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return json({ error: 'Unauthorized webhook test' }, 401);
      }
      const body = await request.json().catch(() => ({}));
      const rawWebhookUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
      const urlCheck = isSafePublicWebhookUrl(rawWebhookUrl);
      if (!urlCheck.ok || !urlCheck.url) {
        return json({ error: urlCheck.error || 'Invalid webhookUrl' }, 400);
      }

      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      let storeDoc = null;
      if (accessToken) {
        storeDoc = await firestoreServiceGetDoc(env, accessToken, 'payStores', storeId, fetchImpl).catch(
          () => null
        );
      }

      const nowMs = Date.now();
      const tsSec = Math.floor(nowMs / 1000);
      const pingPayload = {
        event: 'payverify.webhook_test',
        test: true,
        storeId,
        storeName:
          typeof body.storeName === 'string' && body.storeName.trim()
            ? body.storeName.trim().slice(0, 80)
            : typeof storeDoc?.name === 'string'
              ? storeDoc.name.trim().slice(0, 80)
              : '',
        orderId: 'TEST_PING',
        status: 'paid',
        timestamp: new Date(nowMs).toISOString(),
      };
      const pingBodyStr = JSON.stringify(pingPayload);
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        'X-PayVerify-Event': 'payverify.webhook_test',
        'User-Agent': 'PayVerify-Webhook-Tester/1.0',
      };
      const signingSecret =
        typeof storeDoc?.webhookSecret === 'string' && storeDoc.webhookSecret.trim()
          ? storeDoc.webhookSecret.trim()
          : '';
      if (signingSecret) {
        const sig = await signWebhookPayloadHmac(signingSecret, tsSec, pingBodyStr).catch(() => null);
        if (sig) {
          headers['X-PayVerify-Signature'] = sig.header;
          headers['X-Webhook-Signature'] = sig.hex;
          headers['X-PayVerify-Timestamp'] = String(tsSec);
        }
      }

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const pingRes = await fetchImpl(urlCheck.url, {
          method: 'POST',
          headers,
          body: pingBodyStr,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        return json({
          supported: true,
          ok: pingRes.ok,
          status: pingRes.status,
          orderId: 'TEST_PING',
          at: nowMs,
          isTestPing: true,
          error: pingRes.ok ? null : `HTTP ${pingRes.status}`,
        });
      } catch (err) {
        const errMessage =
          err && typeof err === 'object' && 'message' in err && err.message
            ? String(err.message).slice(0, 200)
            : 'Webhook endpoint unreachable';
        return json({
          supported: true,
          ok: false,
          status: 'ERR',
          orderId: 'TEST_PING',
          at: nowMs,
          isTestPing: true,
          error: errMessage,
        });
      }
    }

    // Platform Subscription Checkout & Activation Endpoints (/subscription/*)
    if (request.method === 'POST' && url.pathname === '/subscription/checkout') {
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json({ error: 'Configure Firestore Service Account credentials in Worker env.' }, 501);
      }

      try {
        const body = await request.json().catch(() => ({}));
        const authHeader = request.headers.get('Authorization') || '';
        let callerUid = null;
        if (authHeader.startsWith('Bearer ')) {
          const tokenRes = await verifyFirebaseIdToken(
            authHeader.slice(7).trim(),
            env?.FIREBASE_PROJECT_ID || 'pay-verify-bd',
            fetchImpl
          );
          if (tokenRes.ok) callerUid = tokenRes.claims.uid;
        }

        const itemType = body.itemType === 'addon' ? 'addon' : 'plan';
        const billingCycle = body.billingCycle === 'yearly' ? 'yearly' : 'monthly';
        const subStoreId =
          typeof body.subscriptionStoreId === 'string' && body.subscriptionStoreId.trim()
            ? body.subscriptionStoreId.trim()
            : 'store_platform_subscription';

        const subStoreDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'payStores',
          subStoreId,
          fetchImpl
        );
        if (!subStoreDoc) {
          return json({ error: 'সাবস্ক্রিপশন স্টোর পাওয়া যায়নি।' }, 404);
        }

        let basePriceBdt = 0;
        let itemName = '';
        let planId = typeof body.planId === 'string' && body.planId.trim() ? body.planId.trim() : null;
        let addonId = typeof body.addonId === 'string' && body.addonId.trim() ? body.addonId.trim() : null;

        if (itemType === 'plan') {
          if (!planId) return json({ error: 'প্ল্যান নির্বাচন করুন।' }, 400);
          const planDoc = await firestoreServiceGetDoc(env, accessToken, 'payPlans', planId, fetchImpl);
          if (!planDoc || planDoc.archived) {
            return json({ error: 'এই প্ল্যানটি উপলব্ধ নয়।' }, 404);
          }
          basePriceBdt =
            billingCycle === 'yearly' ? Number(planDoc.priceYearly || 0) : Number(planDoc.priceMonthly || 0);
          itemName = String(planDoc.name || planId);
        } else {
          if (!addonId) return json({ error: 'অ্যাড-অন নির্বাচন করুন।' }, 400);
          const addonDoc = await firestoreServiceGetDoc(env, accessToken, 'payAddons', addonId, fetchImpl);
          if (!addonDoc || addonDoc.active === false) {
            return json({ error: 'এই অ্যাড-অনটি উপলব্ধ নয়।' }, 404);
          }
          basePriceBdt = Number(addonDoc.price || 0);
          itemName = String(addonDoc.name || addonId);
        }

        if (!Number.isFinite(basePriceBdt) || basePriceBdt <= 0) {
          return json({ error: 'এই প্যাকেজের মূল্য এখনো নির্ধারণ করা হয়নি।' }, 400);
        }

        const nowMs = Date.now();
        let discountPct = 0;
        const cleanCoupon =
          typeof body.couponCode === 'string' && body.couponCode.trim()
            ? body.couponCode.trim().toUpperCase().slice(0, 32)
            : null;
        if (cleanCoupon) {
          const couponDoc = await firestoreServiceGetDoc(
            env,
            accessToken,
            'payCoupons',
            cleanCoupon,
            fetchImpl
          ).catch(() => null);
          if (couponDoc && couponDoc.active !== false) {
            const pct = Number(couponDoc.percentOff || 0);
            if (pct > 0 && pct <= 95) discountPct = pct;
          }
        }

        const finalBdt = Math.max(1, Math.round(basePriceBdt * (1 - discountPct / 100)));
        const amountPaisa = finalBdt * 100;
        const payablePaisa = amountPaisa;

        const cleanMethod = WORKER_WALLET_METHODS.includes(String(body.method || '').toLowerCase())
          ? String(body.method).toLowerCase()
          : null;
        const checkout = buildWorkerStoreCheckoutPayload(subStoreDoc);
        const chosenNumber = cleanMethod ? checkout.methodNumbers[cleanMethod]?.number || '' : '';

        const purchaseId = `sub_${nowMs.toString(36)}_${generateRandomHex(5)}`;
        const sessionId = `pss_${generateRandomHex(10)}`;
        const reference = `PV-SUB-${purchaseId.slice(-6).toUpperCase()}`;
        const expiresAtMs = nowMs + 20 * 60_000;

        const returnOrigin = sanitizeWorkerRedirectUrl(body.returnOrigin) || 'https://pay-verify-bd.web.app';
        const buyerPhone = normalizePhoneDigits(body.buyerPhone || '');
        const buyerEmail =
          typeof body.buyerEmail === 'string' && body.buyerEmail.trim()
            ? body.buyerEmail.trim().toLowerCase().slice(0, 160)
            : null;
        const buyerName =
          typeof body.buyerName === 'string' && body.buyerName.trim()
            ? body.buyerName.trim().slice(0, 80)
            : '';

        await firestoreServiceCreateDoc(
          env,
          accessToken,
          'paySessions',
          sessionId,
          {
            accountId: String(subStoreDoc.accountId || 'platform'),
            ownerUid: String(subStoreDoc.ownerUid || subStoreDoc.accountId || 'platform'),
            storeId: subStoreId,
            orderId: reference,
            displayOrderId: reference,
            method: cleanMethod,
            methodLocked: Boolean(cleanMethod),
            number: chosenNumber,
            amountPaisa,
            payablePaisa,
            status: 'waiting',
            trxId: null,
            sender: null,
            buyerEmail,
            successUrl: returnOrigin,
            failUrl: returnOrigin,
            createdAt: nowMs,
            expiresAt: expiresAtMs,
            paidAt: null,
            cancelledAt: null,
            source: 'kenax',
            manual: false,
            subscriptionRefAccountId: callerUid || (typeof body.accountId === 'string' ? body.accountId : null),
            subscriptionItemName: itemName,
            subscriptionItemType: itemType,
            couponCode: cleanCoupon,
            isTest: false,
            simulated: false,
            webhookFired: false,
          },
          ['updatedAt'],
          fetchImpl
        );

        await firestoreServiceCreateDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          purchaseId,
          {
            purchaseId,
            sessionId,
            reference,
            accountId: callerUid || (typeof body.accountId === 'string' ? body.accountId : null),
            itemType,
            planId,
            planName: itemName,
            addonId,
            billingCycle,
            buyerName,
            buyerPhone,
            buyerEmail,
            amountPaisa,
            payablePaisa,
            couponCode: cleanCoupon,
            status: 'waiting',
            trxId: null,
            claimToken: null,
            claimTokenHash: null,
            claimTokenExpiresAt: null,
            claimed: false,
            claimedByUid: null,
            claimedAt: null,
            createdAt: nowMs,
            expiresAt: expiresAtMs,
          },
          ['updatedAt'],
          fetchImpl
        );

        return json({
          ok: true,
          purchaseId,
          reference,
          orderId: reference,
          sessionId,
          payablePaisa,
          expiresAt: expiresAtMs,
        });
      } catch {
        return json({ error: 'সাবস্ক্রিপশন চেকআউট তৈরি করা যায়নি।' }, 500);
      }
    }

    const subStatusMatch = url.pathname.match(/^\/subscription\/purchase\/([a-zA-Z0-9_-]{1,128})\/status$/);
    if (request.method === 'GET' && subStatusMatch) {
      const purchaseId = subStatusMatch[1];
      const sessionId = (url.searchParams.get('sessionId') || '').trim();
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json({ error: 'Configure Firestore Service Account credentials in Worker env.' }, 501);
      }

      try {
        const purchaseDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          purchaseId,
          fetchImpl
        );
        if (!purchaseDoc) return json({ error: 'Purchase not found' }, 404);

        const linkedSessionId = sessionId || String(purchaseDoc.sessionId || '');
        const sessionDoc = linkedSessionId
          ? await firestoreServiceGetDoc(env, accessToken, 'paySessions', linkedSessionId, fetchImpl)
          : null;
        const nowMs = Date.now();
        const sessStatus = sessionDoc ? String(sessionDoc.status || 'waiting').toLowerCase() : String(purchaseDoc.status || 'waiting');
        let effectiveStatus = sessStatus;
        const exp = parseWorkerTimestampMs(sessionDoc?.expiresAt ?? purchaseDoc.expiresAt) ?? 0;
        if (sessStatus === 'waiting' && exp > 0 && nowMs > exp) effectiveStatus = 'expired';

        let claimToken = null;
        if (effectiveStatus === 'paid' && !purchaseDoc.claimed) {
          if (typeof purchaseDoc.claimToken === 'string' && purchaseDoc.claimToken.length >= 12) {
            claimToken = purchaseDoc.claimToken;
          } else {
            claimToken = `pvc_${generateRandomAlphaNum(28)}`;
            const claimTokenHash = await sha256Hex(claimToken);
            await firestoreServicePatchDoc(
              env,
              accessToken,
              'paySubscriptionPurchases',
              purchaseId,
              {
                status: 'paid',
                trxId: sessionDoc?.trxId || purchaseDoc.trxId || null,
                paidAt: parseWorkerTimestampMs(sessionDoc?.paidAt) ?? nowMs,
                claimToken,
                claimTokenHash,
                claimTokenExpiresAt: nowMs + 7 * 24 * 60 * 60 * 1000,
              },
              ['updatedAt'],
              fetchImpl
            ).catch(() => {});
          }
        }

        return json({
          status: effectiveStatus,
          trxId: sessionDoc?.trxId || purchaseDoc.trxId || null,
          claimToken: effectiveStatus === 'paid' && !purchaseDoc.claimed ? claimToken : null,
          planId: purchaseDoc.planId || null,
          planName: purchaseDoc.planName || null,
          buyerEmail: purchaseDoc.buyerEmail || null,
          failureReason: sessionDoc?.failureReason || null,
          expectedAmountPaisa: sessionDoc?.expectedAmountPaisa ?? purchaseDoc.payablePaisa ?? null,
          receivedAmountPaisa: sessionDoc?.receivedAmountPaisa ?? null,
        });
      } catch {
        return json({ error: 'সাবস্ক্রিপশন স্ট্যাটাস যাচাই করা যায়নি।' }, 500);
      }
    }

    if (request.method === 'GET' && url.pathname === '/subscription/claim/validate') {
      const purchaseId = (url.searchParams.get('purchaseId') || '').trim();
      const token = (url.searchParams.get('token') || '').trim();
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json({ valid: false, reason: 'service_account_unconfigured' }, 501);
      }
      if (!purchaseId || !token) return json({ valid: false, reason: 'missing_params' }, 400);

      try {
        const purchaseDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          purchaseId,
          fetchImpl
        );
        const nowMs = Date.now();
        const tokenHash = await sha256Hex(token);
        const exp = parseWorkerTimestampMs(purchaseDoc?.claimTokenExpiresAt) ?? 0;
        if (
          !purchaseDoc ||
          purchaseDoc.status !== 'paid' ||
          purchaseDoc.claimed === true ||
          !purchaseDoc.claimTokenHash ||
          purchaseDoc.claimTokenHash !== tokenHash ||
          (exp > 0 && nowMs > exp)
        ) {
          return json({ valid: false, reason: 'invalid_or_used' }, 400);
        }
        return json({
          valid: true,
          planId: purchaseDoc.planId || undefined,
          planName: purchaseDoc.planName || undefined,
          buyerName: purchaseDoc.buyerName || undefined,
          buyerEmail: purchaseDoc.buyerEmail || undefined,
          billingCycle: purchaseDoc.billingCycle === 'yearly' ? 'yearly' : 'monthly',
        });
      } catch {
        return json({ valid: false, reason: 'server_error' }, 500);
      }
    }

    if (request.method === 'POST' && url.pathname === '/subscription/claim') {
      const authHeader = request.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return json({ ok: false, error: 'অনুগ্রহ করে পুনরায় সাইন ইন করুন।' }, 401);
      }
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const tokenResult = await verifyFirebaseIdToken(
        authHeader.slice(7).trim(),
        env?.FIREBASE_PROJECT_ID || 'pay-verify-bd',
        fetchImpl
      );
      if (!tokenResult.ok) {
        return json({ ok: false, error: tokenResult.error }, 401);
      }
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json({ ok: false, error: 'Configure Firestore Service Account credentials.' }, 501);
      }

      try {
        const body = await request.json().catch(() => ({}));
        const purchaseId = typeof body.purchaseId === 'string' ? body.purchaseId.trim() : '';
        const claimToken = typeof body.claimToken === 'string' ? body.claimToken.trim() : '';
        if (!purchaseId || !claimToken) {
          return json({ ok: false, error: 'এই লিংকটি সঠিক নয়।' }, 400);
        }

        const purchaseDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          purchaseId,
          fetchImpl
        );
        const nowMs = Date.now();
        const tokenHash = await sha256Hex(claimToken);
        const exp = parseWorkerTimestampMs(purchaseDoc?.claimTokenExpiresAt) ?? 0;
        if (
          !purchaseDoc ||
          purchaseDoc.status !== 'paid' ||
          purchaseDoc.claimed === true ||
          !purchaseDoc.claimTokenHash ||
          purchaseDoc.claimTokenHash !== tokenHash ||
          (exp > 0 && nowMs > exp)
        ) {
          return json({ ok: false, error: 'এই লিংকটি আর ব্যবহার করা যাবে না।' }, 400);
        }

        const planDoc = purchaseDoc.planId
          ? await firestoreServiceGetDoc(env, accessToken, 'payPlans', String(purchaseDoc.planId), fetchImpl)
          : null;
        const durationDays = purchaseDoc.billingCycle === 'yearly' ? 365 : 30;
        const paidUntilMs = nowMs + durationDays * 24 * 60 * 60 * 1000;
        const uid = tokenResult.claims.uid;

        await firestoreServicePatchDoc(
          env,
          accessToken,
          'payAccounts',
          uid,
          {
            planStatus: 'active',
            planId: purchaseDoc.planId || null,
            paidUntil: paidUntilMs,
            ...(planDoc?.dailySessionCap !== undefined
              ? { dailySessionCap: Math.max(0, Math.trunc(Number(planDoc.dailySessionCap))) }
              : {}),
            ...(typeof body.displayName === 'string' && body.displayName.trim()
              ? { displayName: body.displayName.trim().slice(0, 80) }
              : {}),
          },
          ['updatedAt'],
          fetchImpl
        );

        await firestoreServicePatchDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          purchaseId,
          {
            claimed: true,
            claimedByUid: uid,
            claimedAt: nowMs,
            claimToken: null,
            claimTokenHash: null,
            accountId: uid,
          },
          ['updatedAt'],
          fetchImpl
        );

        return json({
          ok: true,
          planName: purchaseDoc.planName || planDoc?.name || 'প্যাকেজ',
        });
      } catch {
        return json({ ok: false, error: 'প্যাকেজ সক্রিয় করা যায়নি।' }, 500);
      }
    }

    if (request.method === 'POST' && url.pathname === '/subscription/recover') {
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const accessToken =
        env?.__serviceAccountToken ||
        (await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null));
      if (!accessToken) {
        return json({ ok: false, error: 'service_account_unconfigured' }, 501);
      }
      try {
        const body = await request.json().catch(() => ({}));
        const phone = normalizePhoneDigits(body.phone || '');
        const trxId = String(body.trxId || '').trim().toUpperCase();
        if (!phone || !trxId) {
          return json({ ok: false, error: 'not_found' }, 404);
        }
        const rows = await firestoreServiceQueryFieldEqual(
          env,
          accessToken,
          'paySubscriptionPurchases',
          'buyerPhone',
          phone,
          20,
          fetchImpl
        );
        const nowMs = Date.now();
        const match = rows.find((r) => {
          const p = r.data;
          if (!p || p.status !== 'paid' || p.claimed === true) return false;
          if (String(p.trxId || '').trim().toUpperCase() !== trxId) return false;
          const created = parseWorkerTimestampMs(p.createdAt) ?? 0;
          return !created || nowMs <= created + 7 * 24 * 60 * 60 * 1000;
        });
        if (!match) {
          return json({ ok: false, error: 'not_found' }, 404);
        }
        const freshToken = `pvc_${generateRandomAlphaNum(28)}`;
        const freshHash = await sha256Hex(freshToken);
        await firestoreServicePatchDoc(
          env,
          accessToken,
          'paySubscriptionPurchases',
          match.id,
          {
            claimToken: freshToken,
            claimTokenHash: freshHash,
            claimTokenExpiresAt: nowMs + 7 * 24 * 60 * 60 * 1000,
          },
          ['updatedAt'],
          fetchImpl
        );
        return json({
          ok: true,
          purchaseId: match.id,
          claimToken: freshToken,
          planName: match.data.planName || '',
        });
      } catch {
        return json({ ok: false, error: 'not_found' }, 404);
      }
    }

    // Public Android App Update Check Endpoints:
    // - GET /app/version
    // - GET /api/public/app-version
    // Reads the single shared `payPlatform/config` document (`latestAppVersion`, `latestAppVersionCode`,
    // `appApkUrl`, `appVersionNotes`, `appUpdateMandatory`, `appUpdatePublishedAt`).
    if (
      request.method === 'GET' &&
      (url.pathname === '/app/version' || url.pathname === '/api/public/app-version')
    ) {
      const fetchImpl = typeof env?.__fetchImpl === 'function' ? env.__fetchImpl : fetch;
      const currentVersionCodeParam =
        url.searchParams.get('currentVersionCode') ||
        url.searchParams.get('versionCode') ||
        url.searchParams.get('code') ||
        '';
      try {
        const accessToken = await getGoogleServiceAccountAccessToken(env, fetchImpl).catch(() => null);
        const configDoc = await firestoreServiceGetDoc(
          env,
          accessToken,
          'payPlatform',
          'config',
          fetchImpl
        );
        const payload = buildPublicAppVersionResponse(configDoc, {
          currentVersionCode: currentVersionCodeParam ? Number(currentVersionCodeParam) : undefined,
        });
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, max-age=0',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
          },
        });
      } catch {
        const fallback = buildPublicAppVersionResponse(null);
        return new Response(JSON.stringify(fallback), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, max-age=0',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
          },
        });
      }
    }

    return json({ error: 'Not found' }, 404);
  },
};
