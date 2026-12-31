import type {
  NumberAccountType,
  PaymentActionType,
  SessionStatus,
  TestVerificationResult,
  TestVerificationType,
  WalletMethod,
  WorkerCreateSessionResponse,
  WorkerSessionMethodOption,
  WorkerSessionStatusResponse,
} from '../types/payment';
import {
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  isValidLogoDataUrl,
  normalizeClaimWaitSeconds,
  normalizePaymentActionType,
  normalizeRedirectDelaySeconds,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  sanitizeCustomInstruction,
  validateStoreWebsiteUrl,
} from './checkoutFlow';
import { isSafeHttpUrl } from './crypto';
import { parseTimestampMs } from './money';
import { sanitizeRedirectUrl } from './platformLogic';

const WORKER_URL_CACHE_KEY = 'payverify_bd_worker_base_url';
const STORE_NAME_CACHE_KEY = 'payverify_bd_store_name';
export const DEFAULT_PUBLIC_WORKER_BASE_URL = 'https://pay-verify.sadikulislam45974.workers.dev';

export function normalizeWorkerBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!isSafeHttpUrl(trimmed)) {
    throw new Error('Worker URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।');
  }
  return trimmed;
}

export function cacheWorkerConfigLocally(workerBaseUrl: string, storeName: string): void {
  try {
    if (workerBaseUrl) {
      window.localStorage.setItem(WORKER_URL_CACHE_KEY, workerBaseUrl);
    }
    if (storeName) {
      window.localStorage.setItem(STORE_NAME_CACHE_KEY, storeName);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function resolvePublicWorkerBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('worker');
    if (fromQuery && isSafeHttpUrl(fromQuery)) {
      return fromQuery.trim().replace(/\/+$/, '');
    }
    try {
      const cached = window.localStorage.getItem(WORKER_URL_CACHE_KEY);
      if (cached && isSafeHttpUrl(cached)) {
        return cached.trim().replace(/\/+$/, '');
      }
    } catch {
      // Ignore
    }
  }
  const fromEnv = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_WORKER_BASE_URL;
  if (fromEnv && isSafeHttpUrl(fromEnv)) {
    return fromEnv.trim().replace(/\/+$/, '');
  }
  return DEFAULT_PUBLIC_WORKER_BASE_URL;
}

export function resolvePublicStoreName(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('store');
    if (fromQuery && fromQuery.trim()) {
      return fromQuery.trim().slice(0, 80);
    }
    try {
      const cached = window.localStorage.getItem(STORE_NAME_CACHE_KEY);
      if (cached && cached.trim()) {
        return cached.trim().slice(0, 80);
      }
    } catch {
      // Ignore
    }
  }
  return 'PayVerify BD';
}

export function resolvePublicRedirectFallbacks(): {
  successUrl: string | null;
  failUrl: string | null;
} {
  if (typeof window === 'undefined') {
    return { successUrl: null, failUrl: null };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    successUrl: sanitizeRedirectUrl(params.get('successUrl')),
    failUrl: sanitizeRedirectUrl(params.get('failUrl')),
  };
}

export function buildDeviceQrPayload(workerBaseUrl: string, deviceKey: string): string {
  return JSON.stringify({
    workerBaseUrl: workerBaseUrl.trim().replace(/\/+$/, ''),
    deviceKey,
  });
}

export type AuthTokenProvider = string | ((forceRefresh?: boolean) => Promise<string>);

/**
 * Part C.3 — Authenticated fetch with single 401 token refresh + retry.
 * One expired Firebase ID token refreshes ONCE and retries seamlessly without
 * ever bouncing the logged-in user back to /login.
 */
export async function fetchWithAuthRetry(
  url: string,
  buildInit: (token: string) => RequestInit,
  tokenOrProvider: AuthTokenProvider,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const resolveToken =
    typeof tokenOrProvider === 'function'
      ? tokenOrProvider
      : async () => tokenOrProvider;

  const initialToken = await resolveToken(false);
  const firstRes = await fetchImpl(url, buildInit(initialToken));
  if (firstRes.status !== 401 || typeof tokenOrProvider !== 'function') {
    return firstRes;
  }

  let refreshedToken: string;
  try {
    refreshedToken = await resolveToken(true);
  } catch {
    return firstRes;
  }
  if (!refreshedToken) {
    return firstRes;
  }

  return fetchImpl(url, buildInit(refreshedToken));
}

/**
 * Public Worker Contract: GET {workerBaseUrl}/session/{sessionId}/status
 * Used ONLY by the customer payment page (never calls Firestore).
 */
export async function fetchSessionStatus(
  workerBaseUrl: string,
  sessionId: string,
  fetchImpl: typeof fetch = fetch
): Promise<WorkerSessionStatusResponse> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('Worker URL কনফিগার করা হয়নি।');
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
    throw new Error('সেশন আইডি সঠিক নয়।');
  }

  const res = await fetchImpl(`${base}/session/${encodeURIComponent(sessionId)}/status`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (res.status === 404) {
    throw new Error('পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি।');
  }
  if (!res.ok) {
    throw new Error(`সার্ভার থেকে তথ্য আনা যায়নি (${res.status})।`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  const expiresMs = parseTimestampMs(data.expiresAt) ?? 0;

  const rawEnabled = Array.isArray(data.enabledMethods)
    ? data.enabledMethods
        .map((m) => String(m).toLowerCase())
        .filter(
          (m): m is WalletMethod =>
            m === 'bkash' || m === 'nagad' || m === 'rocket' || m === 'upay'
        )
    : undefined;

  let methodNumbers:
    | Partial<
        Record<
          WalletMethod,
          {
            number: string;
            type: NumberAccountType;
            actionType?: PaymentActionType;
            customInstruction?: string;
          }
        >
      >
    | undefined;
  if (data.methodNumbers && typeof data.methodNumbers === 'object') {
    const src = data.methodNumbers as Record<string, unknown>;
    const parsed: Partial<
      Record<
        WalletMethod,
        {
          number: string;
          type: NumberAccountType;
          actionType?: PaymentActionType;
          customInstruction?: string;
        }
      >
    > = {};
    for (const key of ['bkash', 'nagad', 'rocket', 'upay'] as WalletMethod[]) {
      const entry = src[key];
      if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const num = String(obj.number || '').trim();
        if (num) {
          const entryType: NumberAccountType = obj.type === 'agent' ? 'agent' : 'personal';
          const customInstruction = sanitizeCustomInstruction(obj.customInstruction);
          parsed[key] = {
            number: num,
            type: entryType,
            actionType: normalizePaymentActionType(obj.actionType, entryType),
            ...(customInstruction ? { customInstruction } : {}),
          };
        }
      } else if (typeof entry === 'string' && entry.trim()) {
        parsed[key] = {
          number: entry.trim(),
          type: 'personal',
          actionType: 'send_money',
        };
      }
    }
    if (Object.keys(parsed).length > 0) {
      methodNumbers = parsed;
    }
  }

  let methods: WorkerSessionMethodOption[] | undefined;
  if (Array.isArray(data.methods)) {
    const seen = new Set<WalletMethod>();
    const parsedMethods: WorkerSessionMethodOption[] = [];
    for (const item of data.methods) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const m = String(obj.method || '').trim().toLowerCase();
      if (m !== 'bkash' && m !== 'nagad' && m !== 'rocket' && m !== 'upay') continue;
      const walletMethod = m as WalletMethod;
      if (seen.has(walletMethod)) continue;
      const num = String(obj.number || '').trim();
      if (!num) continue;
      seen.add(walletMethod);
      const entryType: NumberAccountType | undefined =
        obj.type === 'agent' ? 'agent' : obj.type === 'personal' ? 'personal' : undefined;
      const customInstruction = sanitizeCustomInstruction(obj.customInstruction);
      parsedMethods.push({
        method: walletMethod,
        number: num,
        ...(entryType ? { type: entryType } : {}),
        ...(obj.actionType
          ? { actionType: normalizePaymentActionType(obj.actionType, entryType ?? 'personal') }
          : {}),
        ...(customInstruction ? { customInstruction } : {}),
      });
    }
    if (parsedMethods.length > 0) {
      methods = parsedMethods;
    }
  }

  const methodLocked = typeof data.methodLocked === 'boolean' ? data.methodLocked : undefined;

  const rawLogoDataUrl = typeof data.logoDataUrl === 'string' ? data.logoDataUrl : undefined;
  const topNumberType: NumberAccountType = data.numberType === 'agent' ? 'agent' : 'personal';
  const topCustomInstruction = sanitizeCustomInstruction(data.customInstruction);
  const rawMethodStr = typeof data.method === 'string' ? data.method.trim().toLowerCase() : '';
  const parsedMethod: WalletMethod | null = ['bkash', 'nagad', 'rocket', 'upay'].includes(rawMethodStr)
    ? (rawMethodStr as WalletMethod)
    : null;
  const rawBuyerEmail = typeof data.buyerEmail === 'string' ? data.buyerEmail.trim().toLowerCase() : '';

  const rawWebsiteCandidate =
    typeof data.websiteUrl === 'string'
      ? data.websiteUrl
      : typeof data.storeWebsiteUrl === 'string'
        ? data.storeWebsiteUrl
        : '';
  const validatedWebsite = validateStoreWebsiteUrl(rawWebsiteCandidate);

  const claimedAtMs = parseTimestampMs(data.claimedAt);
  const rawClaimedTrxId =
    typeof data.claimedTrxId === 'string' && data.claimedTrxId.trim()
      ? data.claimedTrxId.trim()
      : null;

  return {
    status: String(data.status || 'waiting') as WorkerSessionStatusResponse['status'],
    method: parsedMethod,
    number: String(data.number || ''),
    ...(methods ? { methods } : {}),
    ...(typeof methodLocked === 'boolean' ? { methodLocked } : {}),
    numberType: topNumberType,
    actionType: normalizePaymentActionType(data.actionType, topNumberType),
    ...(topCustomInstruction ? { customInstruction: topCustomInstruction } : {}),
    payablePaisa: Math.trunc(Number(data.payablePaisa || 0)),
    expiresAt: expiresMs,
    trxId: data.trxId ? String(data.trxId) : null,
    claimedTrxId: rawClaimedTrxId,
    claimedAt: claimedAtMs,
    claimWaitSeconds: normalizeClaimWaitSeconds(data.claimWaitSeconds),
    buyerEmail: rawBuyerEmail || null,
    storeName: typeof data.storeName === 'string' ? data.storeName.trim() : undefined,
    storeNameEn: typeof data.storeNameEn === 'string' ? data.storeNameEn.trim() : undefined,
    logoUrl:
      typeof data.logoUrl === 'string' ? (sanitizeRedirectUrl(data.logoUrl) ?? undefined) : undefined,
    logoDataUrl: rawLogoDataUrl && isValidLogoDataUrl(rawLogoDataUrl) ? rawLogoDataUrl : undefined,
    websiteUrl: validatedWebsite.valid && validatedWebsite.normalized ? validatedWebsite.normalized : undefined,
    accentColor: typeof data.accentColor === 'string' ? data.accentColor : undefined,
    orderId: typeof data.orderId === 'string' ? data.orderId : undefined,
    displayOrderId:
      typeof data.displayOrderId === 'string' && data.displayOrderId.trim()
        ? data.displayOrderId.trim()
        : null,
    paidAt: parseTimestampMs(data.paidAt),
    sender:
      typeof data.sender === 'string' && data.sender.trim() ? data.sender.trim() : null,
    amountPaisa: typeof data.amountPaisa === 'number' ? Math.trunc(data.amountPaisa) : undefined,
    uniquePaisa: typeof data.uniquePaisa === 'boolean' ? data.uniquePaisa : undefined,
    successUrl:
      typeof data.successUrl === 'string' && data.successUrl.trim()
        ? sanitizeRedirectUrl(data.successUrl)
        : typeof data.returnUrl === 'string' && data.returnUrl.trim()
          ? sanitizeRedirectUrl(data.returnUrl)
          : null,
    failUrl: typeof data.failUrl === 'string' ? sanitizeRedirectUrl(data.failUrl) : null,
    cancelRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      data.cancelRedirectDelaySeconds,
      DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
    ),
    successRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      data.successRedirectDelaySeconds,
      DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
    ),
    ...(data.paymentPageTheme === 'system' ||
    data.paymentPageTheme === 'dark' ||
    data.paymentPageTheme === 'light'
      ? { paymentPageTheme: data.paymentPageTheme }
      : {}),
    ...(typeof data.storeId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(data.storeId.trim())
      ? { storeId: data.storeId.trim() }
      : {}),
    enabledMethods: rawEnabled,
    ...(data.paymentCategories && typeof data.paymentCategories === 'object'
      ? { paymentCategories: normalizeStorePaymentCategories(data.paymentCategories) }
      : {}),
    ...(data.bankDetails && typeof data.bankDetails === 'object'
      ? { bankDetails: normalizeStoreBankDetails(data.bankDetails) }
      : {}),
    ...(data.banglaQr && typeof data.banglaQr === 'object'
      ? { banglaQr: normalizeStoreBanglaQr(data.banglaQr) }
      : {}),
    methodNumbers,
    failureReason: typeof data.failureReason === 'string' ? data.failureReason : null,
    isTest: Boolean(data.isTest),
    testType:
      data.testType === 'simulation' || data.testType === 'real'
        ? (data.testType as TestVerificationType)
        : undefined,
    testResult:
      data.testResult === 'pending' ||
      data.testResult === 'verified' ||
      data.testResult === 'verified_simulated' ||
      data.testResult === 'failed'
        ? (data.testResult as TestVerificationResult)
        : undefined,
    simulated: Boolean(data.simulated),
    expectedAmountPaisa:
      typeof data.expectedAmountPaisa === 'number' ? Math.trunc(data.expectedAmountPaisa) : null,
    receivedAmountPaisa:
      typeof data.receivedAmountPaisa === 'number' ? Math.trunc(data.receivedAmountPaisa) : null,
    webhookFired: typeof data.webhookFired === 'boolean' ? data.webhookFired : undefined,
    devicePaired: typeof data.devicePaired === 'boolean' ? data.devicePaired : undefined,
    storeSuspended:
      typeof data.storeSuspended === 'boolean'
        ? data.storeSuspended
        : data.status === 'store_suspended' || data.storeStatus === 'suspended'
          ? true
          : undefined,
    storeInactive:
      typeof data.storeInactive === 'boolean'
        ? data.storeInactive
        : data.status === 'store_inactive' ||
            data.code === 'store_inactive' ||
            data.storeStatus === 'inactive' ||
            data.storeStatus === 'suspended'
          ? true
          : undefined,
    storeStatus:
      data.storeStatus === 'active' ||
      data.storeStatus === 'inactive' ||
      data.storeStatus === 'suspended'
        ? data.storeStatus
        : undefined,
  };
}

export interface SubmitVerificationResult {
  supported: boolean;
  status?: SessionStatus;
  trxId?: string | null;
  claimedAt?: number | null;
  failureReason?: string | null;
  expectedAmountPaisa?: number | null;
  receivedAmountPaisa?: number | null;
  httpStatus?: number;
  networkError?: string | null;
}

function isDomainFailureReason(reason: string | null): boolean {
  if (!reason) return false;
  const lower = reason.toLowerCase();
  return (
    lower === 'amount_mismatch' ||
    lower === 'trxid_used' ||
    lower === 'duplicate_trxid' ||
    lower === 'trx_not_found' ||
    lower === 'no_sms_yet' ||
    lower === 'expired' ||
    lower.includes('mismatch') ||
    lower.includes('duplicate') ||
    lower.includes('used')
  );
}

function parseSessionVerificationResponse(
  res: Response,
  body: Record<string, unknown>,
  fallbackTrxId: string
): SubmitVerificationResult {
  const failureReason =
    typeof body.failureReason === 'string' && body.failureReason.trim()
      ? body.failureReason.trim()
      : typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim()
        : typeof body.error === 'string' && body.error.trim()
          ? body.error.trim()
          : null;

  const expectedAmountPaisa =
    typeof body.expectedAmountPaisa === 'number' ? Math.trunc(body.expectedAmountPaisa) : null;
  const receivedAmountPaisa =
    typeof body.receivedAmountPaisa === 'number' ? Math.trunc(body.receivedAmountPaisa) : null;
  const claimedAt = parseTimestampMs(body.claimedAt);

  if (!res.ok) {
    const isDomain = isDomainFailureReason(failureReason);
    const serverMessage =
      typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : failureReason;
    return {
      supported: true,
      status: 'failed',
      failureReason: failureReason ?? 'verification_failed',
      expectedAmountPaisa,
      receivedAmountPaisa,
      httpStatus: res.status,
      ...(isDomain
        ? {}
        : {
            networkError: serverMessage
              ? `সার্ভার ত্রুটি (${res.status}): ${serverMessage}`
              : `সার্ভার থেকে সাড়া পাওয়া যায়নি (${res.status})। আবার চেষ্টা করুন।`,
          }),
    };
  }

  let statusStr: SessionStatus;
  if (typeof body.status === 'string' && body.status.trim()) {
    statusStr = body.status.trim().toLowerCase() as SessionStatus;
  } else if (body.matched === true || body.verified === true) {
    statusStr = 'paid';
  } else if (body.ok === false) {
    statusStr = 'failed';
  } else {
    statusStr = 'waiting';
  }

  return {
    supported: true,
    status: statusStr,
    trxId: body.trxId ? String(body.trxId) : fallbackTrxId,
    claimedAt,
    failureReason,
    expectedAmountPaisa,
    receivedAmountPaisa,
    httpStatus: res.status,
  };
}

/**
 * Public Worker Contract (v5.8+): POST {workerBaseUrl}/session/{sessionId}/claim
 * Sends { trxId, method } (plus optional sender) to match the buyer's chosen payment method.
 * Falls back to legacy POST /session/{sessionId}/verify only if /claim returns 404/405/501.
 * Network and HTTP errors are surfaced in `networkError` so the checkout UI never spins forever.
 */
export async function submitSessionVerification(
  workerBaseUrl: string,
  sessionId: string,
  payload: {
    method: WalletMethod;
    trxId: string;
    sender: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<SubmitVerificationResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
    return {
      supported: true,
      networkError: 'পেমেন্ট সেশন বা সার্ভারের তথ্য সঠিক নয়।',
    };
  }

  const encodedSessionId = encodeURIComponent(sessionId);
  const claimBody: { trxId: string; method: WalletMethod; sender?: string } = {
    trxId: payload.trxId,
    method: payload.method,
    ...(payload.sender && payload.sender.trim() ? { sender: payload.sender.trim() } : {}),
  };

  try {
    let res = await fetchImpl(`${base}/session/${encodedSessionId}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(claimBody),
    });

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      res = await fetchImpl(`${base}/session/${encodedSessionId}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });
    }

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return parseSessionVerificationResponse(res, body, payload.trxId);
  } catch (err) {
    const rawMsg = err instanceof Error && err.message ? err.message.trim() : '';
    return {
      supported: true,
      networkError: rawMsg
        ? `সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে (${rawMsg})। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।`
        : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।',
    };
  }
}

export interface CancelSessionResult {
  supported: boolean;
  ok: boolean;
  status?: SessionStatus;
  failUrl?: string | null;
}

/**
 * Cancel notification to Worker when customer taps "বাতিল করে দোকানে ফিরুন".
 * Persists `status: 'cancelled'` server-side so subsequent status checks return 'cancelled'.
 */
export async function cancelSessionPublic(
  workerBaseUrl: string,
  sessionId: string,
  fetchImpl: typeof fetch = fetch
): Promise<CancelSessionResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
    return { supported: false, ok: false };
  }
  try {
    const res = await fetchImpl(`${base}/session/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{}',
      keepalive: true,
    });
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false, ok: false };
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const rawStatus =
      typeof body.status === 'string'
        ? (body.status.trim().toLowerCase() as SessionStatus)
        : undefined;
    return {
      supported: true,
      ok: res.ok,
      ...(rawStatus ? { status: rawStatus } : {}),
      ...(typeof body.failUrl === 'string'
        ? { failUrl: sanitizeRedirectUrl(body.failUrl) }
        : body.failUrl === null
          ? { failUrl: null }
          : {}),
    };
  } catch {
    return { supported: false, ok: false };
  }
}

/**
 * Best-effort notification to Worker when the buyer chooses or switches a payment method
 * inside the hosted payment session (`POST {workerBaseUrl}/session/{sessionId}/select-method`).
 * If the deployed Worker does not yet implement `/select-method` (404/405/501), returns
 * `{ supported: false }` silently without interrupting checkout.
 */
export async function selectSessionMethod(
  workerBaseUrl: string,
  sessionId: string,
  method: WalletMethod,
  fetchImpl: typeof fetch = fetch
): Promise<{ supported: boolean; ok?: boolean }> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
    return { supported: false };
  }
  try {
    const res = await fetchImpl(`${base}/session/${encodeURIComponent(sessionId)}/select-method`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ method }),
    });
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false };
    }
    return { supported: true, ok: res.ok };
  } catch {
    return { supported: false };
  }
}

/**
 * Owner/Store Worker Contract: POST {workerBaseUrl}/session/create
 * Header: x-store-key
 * Body: { orderId, amountPaisa, method?, storeId?, successUrl?, failUrl? }
 */
export async function createWorkerSession(
  workerBaseUrl: string,
  storeKey: string,
  payload: {
    orderId: string;
    amountPaisa: number;
    method?: WalletMethod | null;
    storeId?: string;
    successUrl?: string;
    failUrl?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<WorkerCreateSessionResponse> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('Worker Base URL এখনো কনফিগার করা হয়নি।');
  }
  const key = storeKey.trim();
  if (!key) {
    throw new Error('Store Key প্রদান করুন।');
  }
  const orderId = payload.orderId.trim();
  if (!orderId) {
    throw new Error('অর্ডার আইডি দিন।');
  }
  if (!Number.isInteger(payload.amountPaisa) || payload.amountPaisa < 100) {
    throw new Error('সঠিক টাকার পরিমাণ দিন (সর্বনিম্ন ৳1)।');
  }

  const bodyPayload: Record<string, unknown> = {
    orderId,
    amountPaisa: payload.amountPaisa,
  };
  if (payload.method) {
    bodyPayload.method = payload.method;
  }
  if (payload.storeId) {
    bodyPayload.storeId = payload.storeId;
  }
  if (payload.successUrl && payload.successUrl.trim()) {
    const safe = sanitizeRedirectUrl(payload.successUrl);
    if (!safe) throw new Error('Success URL সঠিক http:// বা https:// লিঙ্ক হতে হবে।');
    bodyPayload.successUrl = safe;
  }
  if (payload.failUrl && payload.failUrl.trim()) {
    const safe = sanitizeRedirectUrl(payload.failUrl);
    if (!safe) throw new Error('Fail URL সঠিক http:// বা https:// লিঙ্ক হতে হবে।');
    bodyPayload.failUrl = safe;
  }

  const res = await fetchImpl(`${base}/session/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-store-key': key,
    },
    body: JSON.stringify(bodyPayload),
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errMsg = typeof body.error === 'string' ? body.error : `HTTP ${res.status}`;
    throw new Error(`সেশন তৈরি হয়নি: ${errMsg}`);
  }

  return {
    sessionId: String(body.sessionId || ''),
    displayOrderId:
      typeof body.displayOrderId === 'string' && body.displayOrderId.trim()
        ? body.displayOrderId.trim()
        : null,
    payablePaisa: Math.trunc(Number(body.payablePaisa || payload.amountPaisa)),
    number: String(body.number || ''),
    expiresAt: parseTimestampMs(body.expiresAt) ?? Date.now() + 15 * 60_000,
    ...(typeof body.successUrl === 'string'
      ? { successUrl: sanitizeRedirectUrl(body.successUrl) }
      : typeof bodyPayload.successUrl === 'string'
        ? { successUrl: sanitizeRedirectUrl(bodyPayload.successUrl) }
        : {}),
    ...(typeof body.failUrl === 'string'
      ? { failUrl: sanitizeRedirectUrl(body.failUrl) }
      : typeof bodyPayload.failUrl === 'string'
        ? { failUrl: sanitizeRedirectUrl(bodyPayload.failUrl) }
        : {}),
  };
}

export interface WorkerTestSessionCreateResult {
  supported: boolean;
  session?: WorkerCreateSessionResponse;
}

/**
 * Owner Dashboard Test Session Contract: POST {workerBaseUrl}/session/create
 * Carries: { storeId, method, amountPaisa, isTest: true, testType }
 * Authenticated with Authorization: Bearer <Firebase ID Token>.
 * If Worker is not yet deployed / returns 404 or 501, returns { supported: false }.
 */
export async function createTestWorkerSession(
  workerBaseUrl: string,
  firebaseIdTokenOrProvider: AuthTokenProvider,
  payload: {
    storeId: string;
    method: WalletMethod;
    amountPaisa: number;
    testType: TestVerificationType;
  },
  fetchImpl: typeof fetch = fetch
): Promise<WorkerTestSessionCreateResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !firebaseIdTokenOrProvider) {
    return { supported: false };
  }

  try {
    const res = await fetchWithAuthRetry(
      `${base}/session/create`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId: payload.storeId,
          method: payload.method,
          amountPaisa: Math.trunc(payload.amountPaisa),
          isTest: true,
          testType: payload.testType,
        }),
      }),
      firebaseIdTokenOrProvider,
      fetchImpl
    );

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !body.sessionId) {
      const msg = typeof body.error === 'string' ? body.error : `HTTP ${res.status}`;
      throw new Error(`টেস্ট সেশন তৈরি হয়নি: ${msg}`);
    }

    return {
      supported: true,
      session: {
        sessionId: String(body.sessionId),
        displayOrderId:
          typeof body.displayOrderId === 'string' && body.displayOrderId.trim()
            ? body.displayOrderId.trim()
            : null,
        payablePaisa: Math.trunc(Number(body.payablePaisa || payload.amountPaisa)),
        number: String(body.number || ''),
        expiresAt: parseTimestampMs(body.expiresAt) ?? Date.now() + 15 * 60_000,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('টেস্ট সেশন তৈরি হয়নি:')) {
      throw err;
    }
    return { supported: false };
  }
}

export interface WorkerSimulatedIngestResult {
  supported: boolean;
  ok?: boolean;
  sessionId?: string;
  testResult?: TestVerificationResult;
  failureReason?: string | null;
  trxId?: string | null;
  webhookFired?: boolean;
}

/**
 * Simulated SMS Ingest Contract: POST {workerBaseUrl}/sms/ingest
 * Accepts `simulated: true` ONLY from the account owner's authenticated dashboard
 * (`Authorization: Bearer <idToken>`) or paired device (`x-device-key`).
 */
export async function submitSmsIngestWithSimulation(
  workerBaseUrl: string,
  auth: {
    firebaseIdToken?: string;
    getFirebaseIdToken?: (forceRefresh?: boolean) => Promise<string>;
    deviceKey?: string;
  },
  payload: {
    storeId: string;
    sessionId: string;
    method: WalletMethod;
    amountPaisa: number;
    sender: string;
    receiverNumber?: string;
    trxId: string;
    raw: string;
    smsTimeMs: number;
    simulated: true;
  },
  fetchImpl: typeof fetch = fetch
): Promise<WorkerSimulatedIngestResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    return { supported: false };
  }

  const tokenProvider: AuthTokenProvider | null =
    auth.getFirebaseIdToken ?? auth.firebaseIdToken ?? null;
  if (!tokenProvider && !auth.deviceKey) {
    throw new Error('নিরাপত্তা নীতি: সিমুলেটেড SMS পাঠাতে অনুমোদিত পরিচয় প্রয়োজন।');
  }

  try {
    const res = tokenProvider
      ? await fetchWithAuthRetry(
          `${base}/sms/ingest`,
          (token) => ({
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
          }),
          tokenProvider,
          fetchImpl
        )
      : await fetchImpl(`${base}/sms/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-device-key': auth.deviceKey!,
          },
          body: JSON.stringify(payload),
        });

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = typeof body.error === 'string' ? body.error : `HTTP ${res.status}`;
      throw new Error(msg);
    }

    return {
      supported: true,
      ok: Boolean(body.ok ?? body.matched),
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : payload.sessionId,
      testResult:
        body.testResult === 'verified_simulated' ||
        body.testResult === 'verified' ||
        body.testResult === 'failed'
          ? (body.testResult as TestVerificationResult)
          : undefined,
      failureReason: typeof body.failureReason === 'string' ? body.failureReason : null,
      trxId: typeof body.trxId === 'string' ? body.trxId : payload.trxId,
      webhookFired: Boolean(body.webhookFired),
    };
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Failed to fetch')) {
      throw err;
    }
    return { supported: false };
  }
}

// ─── Public Selling Funnel (A5) Subscription Payment & Server-Issued Claim Token ───

export interface PublicSubscriptionCheckoutResponse {
  purchaseId: string;
  reference: string;
  sessionId: string;
  payablePaisa: number;
  expiresAtMs: number;
}

/**
 * Step 3 Public Funnel Checkout: POST {workerBaseUrl}/subscription/checkout
 * Creates a PENDING subscription purchase record and a method-agnostic PayVerify session
 * on the platform's SUBSCRIPTION STORE (subscriptionStoreId).
 * No payment method is pre-selected at creation time; the buyer picks a method inside the session.
 * NEVER marks anything paid locally.
 */
export async function createPublicSubscriptionCheckout(
  workerBaseUrl: string,
  payload: {
    subscriptionStoreId: string;
    planId: string;
    billingCycle: 'monthly' | 'yearly';
    buyerName: string;
    buyerPhone: string;
    buyerEmail: string;
    returnOrigin: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<PublicSubscriptionCheckoutResponse> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error(
      'পেমেন্ট সার্ভার (Worker URL) এখনো কনফিগার করা হয়নি। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
    );
  }
  if (!payload.subscriptionStoreId) {
    throw new Error(
      'সাবস্ক্রিপশন পেমেন্ট স্টোর এখনো নির্ধারণ করা হয়নি। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
    );
  }

  const res = await fetchImpl(`${base}/subscription/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      mode: 'public_funnel',
      itemType: 'plan',
      subscriptionStoreId: payload.subscriptionStoreId,
      planId: payload.planId,
      billingCycle: payload.billingCycle,
      buyerName: payload.buyerName,
      buyerPhone: payload.buyerPhone,
      buyerEmail: payload.buyerEmail,
      returnOrigin: payload.returnOrigin,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !body.sessionId) {
    const errMsg =
      typeof body.error === 'string' && body.error.trim()
        ? body.error
        : `সাবস্ক্রিপশন পেমেন্ট সেশন তৈরি করা যায়নি (HTTP ${res.status})।`;
    throw new Error(errMsg);
  }

  return {
    purchaseId: String(body.purchaseId || body.sessionId),
    reference: String(body.reference || body.orderId || body.sessionId),
    sessionId: String(body.sessionId),
    payablePaisa: Math.trunc(Number(body.payablePaisa || 0)),
    expiresAtMs: parseTimestampMs(body.expiresAt) ?? Date.now() + 15 * 60_000,
  };
}

export interface PublicSubscriptionStatusResponse {
  status: 'pending' | 'waiting' | 'paid' | 'failed' | 'expired' | 'cancelled';
  trxId: string | null;
  claimToken: string | null;
  planId: string | null;
  planName: string | null;
  buyerEmail?: string | null;
  failureReason: string | null;
  expectedAmountPaisa?: number | null;
  receivedAmountPaisa?: number | null;
}

function parseOptionalAmountPaisa(paisaVal: unknown, bdtVal?: unknown): number | null {
  if (typeof paisaVal === 'number' && Number.isFinite(paisaVal) && paisaVal > 0) {
    return Math.trunc(paisaVal);
  }
  if (typeof bdtVal === 'number' && Number.isFinite(bdtVal) && bdtVal > 0) {
    return Math.round(bdtVal * 100);
  }
  return null;
}

/**
 * Polls the Worker for server-verified subscription purchase status.
 * A single-use claimToken is ONLY ever returned by the Worker after the
 * owner's Android app forwards the matching SMS and the Worker verifies it.
 */
export async function fetchPublicSubscriptionStatus(
  workerBaseUrl: string,
  purchaseId: string,
  sessionId: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublicSubscriptionStatusResponse> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('Worker URL কনফিগার করা হয়নি।');
  }
  const safePurchaseId = encodeURIComponent(purchaseId);
  const res = await fetchImpl(
    `${base}/subscription/purchase/${safePurchaseId}/status?sessionId=${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );
  if (!res.ok) {
    throw new Error(`পেমেন্ট স্ট্যাটাস যাচাই করা যায়নি (HTTP ${res.status})।`);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const rawStatus = String(body.status || 'pending').toLowerCase();
  const status = (
    ['pending', 'waiting', 'paid', 'failed', 'expired', 'cancelled'].includes(rawStatus)
      ? rawStatus
      : 'pending'
  ) as PublicSubscriptionStatusResponse['status'];

  const rawBuyerEmail =
    typeof body.buyerEmail === 'string' && body.buyerEmail.trim()
      ? body.buyerEmail.trim().toLowerCase()
      : null;

  return {
    status,
    trxId: typeof body.trxId === 'string' && body.trxId ? body.trxId : null,
    claimToken:
      status === 'paid' && typeof body.claimToken === 'string' && body.claimToken.length >= 12
        ? body.claimToken
        : null,
    planId: typeof body.planId === 'string' ? body.planId : null,
    planName: typeof body.planName === 'string' ? body.planName : null,
    buyerEmail: rawBuyerEmail,
    failureReason:
      typeof body.failureReason === 'string' && body.failureReason.trim()
        ? body.failureReason.trim()
        : null,
    expectedAmountPaisa: parseOptionalAmountPaisa(
      body.expectedAmountPaisa ?? body.expectedPaisa,
      body.expectedAmount
    ),
    receivedAmountPaisa: parseOptionalAmountPaisa(
      body.receivedAmountPaisa ?? body.receivedPaisa,
      body.receivedAmount
    ),
  };
}

export interface ValidateClaimTokenResponse {
  valid: boolean;
  planId?: string;
  planName?: string;
  buyerName?: string;
  buyerEmail?: string;
  billingCycle?: 'monthly' | 'yearly';
  reason?: string;
}

/**
 * Step 4 Pre-Check: GET {workerBaseUrl}/subscription/claim/validate
 * Confirms the single-use server-issued claimToken belongs to a paid, unclaimed,
 * unexpired purchase. Never trusts client URL params alone.
 */
export async function validateSubscriptionClaimToken(
  workerBaseUrl: string,
  purchaseId: string,
  claimToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<ValidateClaimTokenResponse> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    return { valid: false, reason: 'worker_not_configured' };
  }
  try {
    const res = await fetchImpl(
      `${base}/subscription/claim/validate?purchaseId=${encodeURIComponent(purchaseId)}&token=${encodeURIComponent(claimToken)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      }
    );
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !body.valid) {
      return {
        valid: false,
        reason: typeof body.reason === 'string' ? body.reason : 'invalid_or_used',
      };
    }
    const rawBuyerEmail =
      typeof body.buyerEmail === 'string' && body.buyerEmail.trim()
        ? body.buyerEmail.trim().toLowerCase()
        : undefined;
    return {
      valid: true,
      planId: typeof body.planId === 'string' ? body.planId : undefined,
      planName: typeof body.planName === 'string' ? body.planName : undefined,
      buyerName: typeof body.buyerName === 'string' ? body.buyerName : undefined,
      buyerEmail: rawBuyerEmail,
      billingCycle: body.billingCycle === 'yearly' ? 'yearly' : 'monthly',
    };
  } catch {
    return { valid: false, reason: 'network_error' };
  }
}

/**
 * Step 4 Account Activation: POST {workerBaseUrl}/subscription/claim
 * Authenticated with the newly created user's Firebase ID token.
 * The Worker atomically verifies the single-use claimToken, activates the
 * purchased plan on payAccounts/{uid}, attaches the purchase record, and burns
 * the token so it can never be reused.
 */
export async function redeemSubscriptionClaimToken(
  workerBaseUrl: string,
  firebaseIdTokenOrProvider: AuthTokenProvider,
  payload: {
    purchaseId: string;
    claimToken: string;
    displayName?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ planName: string }> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('পেমেন্ট সার্ভার (Worker URL) কনফিগার করা হয়নি।');
  }
  const res = await fetchWithAuthRetry(
    `${base}/subscription/claim`,
    (token) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }),
    firebaseIdTokenOrProvider,
    fetchImpl
  );
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !body.ok) {
    const msg =
      typeof body.error === 'string' && body.error.trim()
        ? body.error
        : 'এই লিংকটি আর ব্যবহার করা যাবে না।';
    throw new Error(msg);
  }
  return {
    planName: typeof body.planName === 'string' ? body.planName : 'প্যাকেজ',
  };
}

export type RecoverPurchaseResult =
  | {
      ok: true;
      purchaseId: string;
      claimToken: string;
      planName: string;
    }
  | {
      ok: false;
      error: 'not_found';
    };

function normalizeRecoveryPhone(rawPhone: string): string {
  const ascii = rawPhone.replace(/[০-৯]/g, (ch) => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)));
  let digits = ascii.replace(/[^0-9]/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) {
    digits = digits.slice(2);
  }
  return digits;
}

/**
 * Abandoned Paid Purchase Recovery: POST {workerBaseUrl}/subscription/recover
 * Matches ONLY a PAID, UNCLAIMED purchase within its 7-day claim window where
 * checkout phone + payment TrxID match. Rotates and returns a fresh single-use claimToken.
 * Always collapses any failure into { ok: false, error: 'not_found' } so callers never
 * leak which field failed or whether a purchase was already claimed.
 */
export async function recoverSubscriptionPurchase(
  workerBaseUrl: string,
  payload: {
    phone: string;
    trxId: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<RecoverPurchaseResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  const phone = normalizeRecoveryPhone(payload.phone || '');
  const trxId = String(payload.trxId || '').trim().toUpperCase();
  if (!base || !phone || !trxId) {
    return { ok: false, error: 'not_found' };
  }

  try {
    const res = await fetchImpl(`${base}/subscription/recover`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ phone, trxId }),
    });

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (
      !res.ok ||
      body.ok !== true ||
      typeof body.purchaseId !== 'string' ||
      !body.purchaseId.trim() ||
      typeof body.claimToken !== 'string' ||
      !body.claimToken.trim()
    ) {
      return { ok: false, error: 'not_found' };
    }

    return {
      ok: true,
      purchaseId: body.purchaseId.trim(),
      claimToken: body.claimToken.trim(),
      planName: typeof body.planName === 'string' ? body.planName.trim() : '',
    };
  } catch {
    return { ok: false, error: 'not_found' };
  }
}

// ─── Worker v5.1 Store API Credential Contract (Prompts 42 & 44) ─────────────

export interface StoreApiCredentialStatus {
  exists: boolean;
  apiKey: string | null;
  secretTail: string | null;
  createdAtMs: number | null;
}

export interface StoreApiCredentialCreated {
  ok: true;
  apiKey: string;
  secret: string;
}

/**
 * Formats the masked API secret for the SAVED/LOCKED state ONLY using the
 * Worker-provided secretTail. Must NEVER be used on the one-time creation view.
 */
export function formatMaskedApiSecretFromTail(secretTail: string | null): string {
  const tail = (secretTail || '').trim();
  if (!tail) {
    return '••••••••••••••••••••••••';
  }
  if (tail.includes('•') || tail.includes('*')) {
    return tail;
  }
  return `••••••••••••••••••••${tail}`;
}

function extractWorkerErrorMessage(body: Record<string, unknown>, status: number): string {
  const errCode = typeof body.error === 'string' ? body.error.trim() : '';
  const detail =
    typeof body.detail === 'string' && body.detail.trim()
      ? body.detail.trim()
      : typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : '';
  const combined =
    errCode && detail && detail !== errCode
      ? `${errCode}: ${detail}`
      : errCode || detail;
  return combined ? `${combined} (HTTP ${status})` : `HTTP ${status}`;
}

/**
 * Worker v5.1 Contract: GET {workerBaseUrl}/store/{storeId}/api-credential
 * Returns { exists, apiKey, secretTail, createdAt }.
 * Throws a Bangla error on any HTTP/network failure — NEVER silently falls back to exists=false.
 */
export async function fetchStoreApiCredentialStatus(
  workerBaseUrl: string,
  storeId: string,
  tokenOrProvider: AuthTokenProvider,
  fetchImpl: typeof fetch = fetch
): Promise<StoreApiCredentialStatus> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি।');
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(storeId)) {
    throw new Error('স্টোর আইডি সঠিক নয়।');
  }

  let res: Response;
  try {
    res = await fetchWithAuthRetry(
      `${base}/store/${encodeURIComponent(storeId)}/api-credential`,
      (token) => ({
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }),
      tokenOrProvider,
      fetchImpl
    );
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(`সার্ভারের সাথে সংযোগ করা যায়নি — API credential স্ট্যাটাস আনা সম্ভব হয়নি${detail}।`);
  }

  const rawText = await res.text().catch(() => '');
  let body: Record<string, unknown> = {};
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      if (!res.ok) {
        throw new Error(`API credential স্ট্যাটাস লোড করা যায়নি (HTTP ${res.status})।`);
      }
      throw new Error('সার্ভার থেকে সঠিক JSON তথ্য পাওয়া যায়নি।');
    }
  }

  if (!res.ok) {
    throw new Error(
      `API credential স্ট্যাটাস লোড করা যায়নি: ${extractWorkerErrorMessage(body, res.status)}`
    );
  }

  const exists = body.exists === true;
  if (!exists) {
    return {
      exists: false,
      apiKey: null,
      secretTail: null,
      createdAtMs: null,
    };
  }

  const apiKey =
    typeof body.apiKey === 'string' && body.apiKey.trim()
      ? body.apiKey.trim()
      : typeof body.key === 'string' && body.key.trim()
        ? body.key.trim()
        : null;
  const secretTail =
    typeof body.secretTail === 'string' && body.secretTail.trim()
      ? body.secretTail.trim()
      : null;
  const createdAtMs = parseTimestampMs(body.createdAt ?? body.createdAtMs);

  return {
    exists: true,
    apiKey,
    secretTail,
    createdAtMs,
  };
}

/**
 * Worker v5.1 Contract: POST {workerBaseUrl}/store/{storeId}/api-credential
 * Generates or rotates the store API credential pair and returns { ok, apiKey, secret } ONCE.
 * Preserves apiKey and secret verbatim without truncation or masking.
 */
export async function createStoreApiCredentialViaWorker(
  workerBaseUrl: string,
  storeId: string,
  tokenOrProvider: AuthTokenProvider,
  fetchImpl: typeof fetch = fetch
): Promise<StoreApiCredentialCreated> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি।');
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(storeId)) {
    throw new Error('স্টোর আইডি সঠিক নয়।');
  }

  let res: Response;
  try {
    res = await fetchWithAuthRetry(
      `${base}/store/${encodeURIComponent(storeId)}/api-credential`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      }),
      tokenOrProvider,
      fetchImpl
    );
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(`সার্ভারের সাথে সংযোগ করা যায়নি — API credential তৈরি করা যায়নি${detail}।`);
  }

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw new Error(
      `API credential তৈরি করা যায়নি: ${extractWorkerErrorMessage(body, res.status)}`
    );
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey : '';
  const secret =
    typeof body.secret === 'string'
      ? body.secret
      : typeof body.apiSecret === 'string'
        ? body.apiSecret
        : '';

  if (!apiKey || !secret) {
    throw new Error('সার্ভার থেকে সম্পূর্ণ API Key বা Secret পাওয়া যায়নি।');
  }

  return {
    ok: true,
    apiKey,
    secret,
  };
}

/**
 * Worker v5.1 Contract: POST {workerBaseUrl}/store/{storeId}/api-credential/revoke
 * Revokes the store's active API credential pair on the Worker.
 */
export async function revokeStoreApiCredentialViaWorker(
  workerBaseUrl: string,
  storeId: string,
  tokenOrProvider: AuthTokenProvider,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) {
    throw new Error('প্ল্যাটফর্মের Worker URL এখনো কনফিগার করা হয়নি।');
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(storeId)) {
    throw new Error('স্টোর আইডি সঠিক নয়।');
  }

  let res: Response;
  try {
    res = await fetchWithAuthRetry(
      `${base}/store/${encodeURIComponent(storeId)}/api-credential/revoke`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      }),
      tokenOrProvider,
      fetchImpl
    );
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(`সার্ভারের সাথে সংযোগ করা যায়নি — API credential বাতিল করা যায়নি${detail}।`);
  }

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw new Error(
      `API credential বাতিল করা যায়নি: ${extractWorkerErrorMessage(body, res.status)}`
    );
  }
}

export interface WebhookTestPingWorkerResult {
  supported: boolean;
  ok: boolean;
  status?: number | string;
  atMs: number;
  error?: string | null;
}

/**
 * Tests the store's webhook endpoint via POST {workerBaseUrl}/store/{storeId}/webhook/test.
 * Returns { supported: false } when the deployed Worker does not yet expose the route (404/405/501)
 * so the caller can attempt a direct CORS-capable test or report an honest error.
 */
export async function testStoreWebhookViaWorker(
  workerBaseUrl: string,
  storeId: string,
  tokenOrProvider: AuthTokenProvider,
  payload: { webhookUrl: string; storeName?: string },
  fetchImpl: typeof fetch = fetch
): Promise<WebhookTestPingWorkerResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  const nowMs = Date.now();
  if (!base || !/^[a-zA-Z0-9_-]{1,128}$/.test(storeId)) {
    return { supported: false, ok: false, atMs: nowMs };
  }

  try {
    const res = await fetchWithAuthRetry(
      `${base}/store/${encodeURIComponent(storeId)}/webhook/test`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          webhookUrl: payload.webhookUrl,
          storeName: payload.storeName || '',
        }),
      }),
      tokenOrProvider,
      fetchImpl
    );

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false, ok: false, status: res.status, atMs: nowMs };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        supported: true,
        ok: false,
        status: res.status,
        atMs: nowMs,
        error: extractWorkerErrorMessage(body, res.status),
      };
    }

    const atMs = parseTimestampMs(body.at) ?? nowMs;
    const ok = body.ok === true;
    const status =
      typeof body.status === 'number' || typeof body.status === 'string'
        ? body.status
        : ok
          ? 200
          : 'ERR';
    const error =
      ok
        ? null
        : typeof body.error === 'string' && body.error.trim()
          ? body.error.trim()
          : `HTTP ${String(status)}`;

    return {
      supported: true,
      ok,
      status,
      atMs,
      error,
    };
  } catch (err) {
    return {
      supported: false,
      ok: false,
      atMs: nowMs,
      error: err instanceof Error ? err.message : 'Worker unreachable',
    };
  }
}

export type WorkerStoreSaveAction =
  | 'payment-methods'
  | 'settings'
  | 'webhook'
  | 'rotate-key'
  | 'live-confirm';

export interface WorkerStoreSaveResult {
  supported: boolean;
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  updatedAtMs?: number;
}

/**
 * Sends a server-verified merchant store update to the Cloudflare Worker
 * (`POST /store/:storeId/{payment-methods|settings|webhook|rotate-key|live-confirm}`).
 *
 * The Worker cryptographically verifies the Firebase ID token, checks real store ownership
 * (uid, verified ownerEmail, co-owner, or Super Admin), rejects protected fields, and writes
 * via the Firestore Service Account.
 *
 * Returns `{ supported: false }` when the deployed Worker does not yet expose the route
 * or lacks a configured service account (404 / 405 / 501 / network unreachable), allowing
 * callers to distinguish an unconfigured Worker from an explicit 400/403 refusal.
 */
export async function saveStoreViaWorker(
  workerBaseUrl: string,
  storeId: string,
  action: WorkerStoreSaveAction,
  tokenOrProvider: AuthTokenProvider,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<WorkerStoreSaveResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !storeId) {
    return { supported: false, ok: false };
  }

  try {
    const res = await fetchWithAuthRetry(
      `${base}/store/${encodeURIComponent(storeId)}/${action}`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      }),
      tokenOrProvider,
      fetchImpl
    );

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false, ok: false, status: res.status };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || body.ok === false) {
      const code = typeof body.code === 'string' ? body.code : undefined;
      if (code === 'service_account_unconfigured') {
        return { supported: false, ok: false, status: res.status, code };
      }
      return {
        supported: true,
        ok: false,
        status: res.status,
        code,
        error: extractWorkerErrorMessage(body, res.status),
      };
    }

    return {
      supported: true,
      ok: true,
      status: res.status,
      updatedAtMs:
        typeof body.updatedAtMs === 'number' && Number.isFinite(body.updatedAtMs)
          ? body.updatedAtMs
          : Date.now(),
    };
  } catch (err) {
    return {
      supported: false,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker unreachable',
    };
  }
}

export async function createStoreViaWorker(
  workerBaseUrl: string,
  tokenOrProvider: AuthTokenProvider,
  payload: {
    id: string;
    name: string;
    storeKeyHash: string;
    logoDataUrl?: string;
    websiteUrl?: string;
    accentColor?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<WorkerStoreSaveResult> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base || !payload.id) {
    return { supported: false, ok: false };
  }

  try {
    const res = await fetchWithAuthRetry(
      `${base}/store/create`,
      (token) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      }),
      tokenOrProvider,
      fetchImpl
    );

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { supported: false, ok: false, status: res.status };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || body.ok === false) {
      const code = typeof body.code === 'string' ? body.code : undefined;
      if (code === 'service_account_unconfigured') {
        return { supported: false, ok: false, status: res.status, code };
      }
      return {
        supported: true,
        ok: false,
        status: res.status,
        code,
        error: extractWorkerErrorMessage(body, res.status),
      };
    }

    return {
      supported: true,
      ok: true,
      status: res.status,
      updatedAtMs:
        typeof body.updatedAtMs === 'number' && Number.isFinite(body.updatedAtMs)
          ? body.updatedAtMs
          : Date.now(),
    };
  } catch (err) {
    return {
      supported: false,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker unreachable',
    };
  }
}

export interface PublicAppVersionWorkerResponse {
  configured: boolean;
  latestAppVersion: string;
  latestVersion: string;
  versionName: string;
  latestAppVersionCode: number;
  versionCode: number;
  apkUrl: string;
  appApkUrl: string;
  appVersionNotes: string;
  releaseNotes: string;
  mandatory: boolean;
  publishedAt: string | number | null;
  updateAvailable: boolean;
  message: string;
}

/**
 * Queries the public Worker Android app update endpoint (`GET /app/version`).
 * Safely handles unconfigured or offline responses without ever throwing raw technical errors.
 */
export async function fetchPublicAppVersionViaWorker(
  workerBaseUrl: string,
  currentVersionCode?: number | null,
  fetchImpl: typeof fetch = fetch
): Promise<PublicAppVersionWorkerResponse | null> {
  const base = normalizeWorkerBaseUrl(workerBaseUrl);
  if (!base) return null;

  const qs =
    typeof currentVersionCode === 'number' &&
    Number.isFinite(currentVersionCode) &&
    currentVersionCode > 0
      ? `?currentVersionCode=${encodeURIComponent(String(Math.trunc(currentVersionCode)))}`
      : '';

  try {
    const res = await fetchImpl(`${base}/app/version${qs}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return null;

    const configured = body.configured === true;
    const versionName =
      typeof body.latestAppVersion === 'string'
        ? body.latestAppVersion.trim()
        : typeof body.versionName === 'string'
          ? body.versionName.trim()
          : '';
    const rawCode = Number(body.latestAppVersionCode ?? body.versionCode ?? 0);
    const versionCode = Number.isFinite(rawCode) && rawCode > 0 ? Math.trunc(rawCode) : 0;
    const apkUrl =
      typeof body.appApkUrl === 'string'
        ? body.appApkUrl.trim()
        : typeof body.apkUrl === 'string'
          ? body.apkUrl.trim()
          : '';
    const notes =
      typeof body.appVersionNotes === 'string'
        ? body.appVersionNotes.trim()
        : typeof body.releaseNotes === 'string'
          ? body.releaseNotes.trim()
          : '';

    return {
      configured,
      latestAppVersion: versionName,
      latestVersion: versionName,
      versionName,
      latestAppVersionCode: versionCode,
      versionCode,
      apkUrl,
      appApkUrl: apkUrl,
      appVersionNotes: notes,
      releaseNotes: notes,
      mandatory: Boolean(body.mandatory),
      publishedAt:
        typeof body.publishedAt === 'string' || typeof body.publishedAt === 'number'
          ? body.publishedAt
          : null,
      updateAvailable: Boolean(body.updateAvailable),
      message:
        typeof body.message === 'string' && body.message.trim()
          ? body.message.trim()
          : configured
            ? 'নতুন আপডেট পাওয়া গেছে।'
            : 'আপডেট তথ্য এখনো সেট করা হয়নি।',
    };
  } catch {
    return null;
  }
}

export interface WorkerHealthPingResult {
  configured: boolean;
  ok: boolean;
  status: number | null;
  checkedAtMs: number;
}

export async function pingWorkerHealth(
  workerBaseUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<WorkerHealthPingResult> {
  const checkedAtMs = Date.now();
  let base = '';
  try {
    base = normalizeWorkerBaseUrl(workerBaseUrl);
  } catch {
    return { configured: false, ok: false, status: null, checkedAtMs };
  }
  if (!base) {
    return { configured: false, ok: false, status: null, checkedAtMs };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 6000)
      : null;

  try {
    const res = await fetchImpl(`${base}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    return {
      configured: true,
      ok: res.ok,
      status: res.status,
      checkedAtMs: Date.now(),
    };
  } catch {
    return {
      configured: true,
      ok: false,
      status: null,
      checkedAtMs: Date.now(),
    };
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}






