import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  FlaskConical,
  Landmark,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  Share2,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sha256Hex } from '../lib/crypto';
import {
  cancelSessionPublic,
  fetchSessionStatus,
  resolvePublicRedirectFallbacks,
  resolvePublicWorkerBaseUrl,
  selectSessionMethod,
  submitSessionVerification,
} from '../lib/workerClient';
import { formatBanglaDateTime, formatCountdown, parseTimestampMs } from '../lib/money';
import {
  buildCompactThreeStepsBn,
  buildFatalRetryFeedbackBn,
  BUTTON_WAITING_LABEL_BN,
  CHECKOUT_METHOD_BRANDS,
  CLAIM_ACTIVE_POLL_INTERVAL_MS,
  CLAIM_BACKGROUND_POLL_INTERVAL_MS,
  computeClaimWaitProgress,
  computeSessionTimerProgress,
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_PAYMENT_PAGE_THEME,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  formatAccountTypeLabel,
  formatBanglaTaka,
  formatClaimFailureHeadlineBn,
  formatCopyableAmount,
  hasConfiguredBanglaQr,
  hasConfiguredBankDetails,
  mapFailureReasonBn,
  maskSenderPhone,
  NO_RETURN_URL_GUIDANCE_BN,
  normalizeClaimWaitSeconds,
  normalizePaymentActionType,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStoreThemeLookupName,
  parseCustomInstructionLines,
  PAYMENT_CATEGORY_TABS,
  PRE_CLAIM_POLL_INTERVAL_MS,
  resolveClaimPollOutcome,
  resolveDisplayOrderId,
  resolveEffectiveCheckoutTheme,
  resolveEnabledPaymentCategories,
  resolveHostedCheckoutEffectiveStep,
  resolveMerchantReturnTarget,
  resolvePrimaryOrderId,
  resolveSessionCheckoutOptions,
  sanitizeBuyerFacingErrorBn,
  toBanglaDigits,
  UNSAFE_RETURN_URL_MSG_BN,
  validateSenderPhone,
  validateTrxId,
  type CheckoutMethodOption,
  type HostedCheckoutStep,
  type MerchantReturnStatus,
  type MerchantReturnTarget,
} from '../lib/checkoutFlow';
import type {
  PaymentCategoryKey,
  PaymentPageTheme,
  StoreBanglaQrConfig,
  StoreBankDetails,
  StorePaymentCategories,
  WalletMethod,
  WorkerSessionStatusResponse,
} from '../types/payment';
import { STORE_CLOSED_HOSTED_PAGE_MSG_BN } from '../lib/storeSuspension';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  buildPaymentSlipData,
  canSharePaymentSlipFile,
  downloadOrSharePaymentSlip,
} from '../lib/paymentSlip';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { PaymentLogo } from './PaymentLogo';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';

export interface PreviewCheckoutConfig {
  storeName: string;
  storeNameEn?: string;
  logoUrl?: string;
  logoDataUrl?: string;
  websiteUrl?: string;
  orderId?: string;
  displayOrderId?: string;
  payablePaisa?: number;
  sessionMinutes?: number;
  storeSuspended?: boolean;
  storeInactive?: boolean;
  paymentPageTheme?: PaymentPageTheme;
  methods: CheckoutMethodOption[];
  paymentCategories?: StorePaymentCategories;
  bankDetails?: StoreBankDetails;
  banglaQr?: StoreBanglaQrConfig;
  initialStep?: 'choose' | 'method' | 'verifying' | 'paid' | 'failed' | 'expired';
  initialMethod?: WalletMethod;
  onClosePreview?: () => void;
}

interface HostedPaymentPageProps {
  sessionId: string;
  previewConfig?: PreviewCheckoutConfig;
  workerBaseUrlOverride?: string;
  embedded?: boolean;
  onTerminalStatus?: (
    status: 'paid' | 'failed' | 'expired' | 'cancelled',
    info?: { trxId?: string | null; failureReason?: string | null }
  ) => void;
}

type CheckoutStep = HostedCheckoutStep;

type BusyButtonAction =
  | null
  | 'retry_error'
  | 'return_shop'
  | 'cancel_return'
  | 'reverify'
  | 'edit_trx'
  | 'retry_network';

const CATEGORY_TAB_ICONS: Record<PaymentCategoryKey, React.FC<{ className?: string }>> = {
  mobile_banking: Smartphone,
  card: CreditCard,
  bank: Landmark,
  bangla_qr: QrCode,
};

export const HostedPaymentPage: React.FC<HostedPaymentPageProps> = ({
  sessionId,
  previewConfig,
  workerBaseUrlOverride,
  embedded: embeddedProp,
  onTerminalStatus,
}) => {
  const isPreview = Boolean(previewConfig);
  const embedded = useMemo(() => {
    if (typeof embeddedProp === 'boolean') return embeddedProp;
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('embed') === '1';
  }, [embeddedProp]);

  const workerBaseUrl = useMemo(() => {
    const trimmedOverride = workerBaseUrlOverride?.trim().replace(/\/+$/, '');
    return trimmedOverride || resolvePublicWorkerBaseUrl();
  }, [workerBaseUrlOverride]);
  const urlFallbacks = useMemo(() => resolvePublicRedirectFallbacks(), []);
  const notifiedTerminalRef = useRef<string | null>(null);

  // Real session state (populated ONLY from Worker response; never demo fallback)
  const [sessionData, setSessionData] = useState<WorkerSessionStatusResponse | null>(null);
  const [loading, setLoading] = useState(!isPreview);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState<string | null>(null);

  // Live OS color-scheme tracking (updates immediately without reload when merchant theme is 'system')
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [storeThemeOverride, setStoreThemeOverride] = useState<PaymentPageTheme | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = (matches: boolean) => setSystemPrefersDark(matches);
    apply(mq.matches);
    const onChange = (event: MediaQueryListEvent) => apply(event.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Fail-silent public zero-secret theme lookup (no Worker changes required).
  useEffect(() => {
    if (isPreview) return;
    if (sessionData?.paymentPageTheme) {
      setStoreThemeOverride(normalizePaymentPageTheme(sessionData.paymentPageTheme));
      return;
    }
    const candidateStoreId = sessionData?.storeId?.trim() || '';
    const candidateName = normalizeStoreThemeLookupName(sessionData?.storeName);
    const candidateNameEn = normalizeStoreThemeLookupName(sessionData?.storeNameEn);
    if (!candidateStoreId && !candidateName && !candidateNameEn) return;

    let cancelled = false;
    const lookupTheme = async () => {
      try {
        const keys: string[] = [];
        if (candidateStoreId && /^[a-zA-Z0-9_-]{1,128}$/.test(candidateStoreId)) {
          keys.push(candidateStoreId);
        }
        if (candidateName) {
          keys.push(`n_${await sha256Hex(candidateName)}`);
        }
        if (candidateNameEn && candidateNameEn !== candidateName) {
          keys.push(`n_${await sha256Hex(candidateNameEn)}`);
        }
        for (const key of keys) {
          if (cancelled) return;
          const snap = await getDoc(doc(db, 'payStoreThemes', key));
          if (!snap.exists()) continue;
          const rawTheme = (snap.data() as Record<string, unknown> | undefined)?.theme;
          if (rawTheme === 'system' || rawTheme === 'dark' || rawTheme === 'light') {
            if (!cancelled) setStoreThemeOverride(rawTheme);
            return;
          }
        }
      } catch {
        // Keep system default silently if lookup is unavailable.
      }
    };
    void lookupTheme();
    return () => {
      cancelled = true;
    };
  }, [isPreview, sessionData?.paymentPageTheme, sessionData?.storeId, sessionData?.storeName, sessionData?.storeNameEn]);

  const configuredCheckoutTheme: PaymentPageTheme = previewConfig
    ? normalizePaymentPageTheme(previewConfig.paymentPageTheme)
    : sessionData?.paymentPageTheme
      ? normalizePaymentPageTheme(sessionData.paymentPageTheme)
      : storeThemeOverride ?? DEFAULT_PAYMENT_PAGE_THEME;

  const effectiveTheme: 'dark' | 'light' = resolveEffectiveCheckoutTheme(
    configuredCheckoutTheme,
    systemPrefersDark
  );

  // Sync standalone /pay route html background so mobile overscroll matches resolved theme cleanly.
  useEffect(() => {
    if (isPreview || embedded || typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-pv-pay-route', '1');
    root.setAttribute('data-pv-pay-initial-theme', effectiveTheme);
  }, [isPreview, embedded, effectiveTheme]);

  useEffect(() => {
    if (isPreview || embedded || typeof document === 'undefined') return;
    return () => {
      const root = document.documentElement;
      root.removeAttribute('data-pv-pay-route');
      root.removeAttribute('data-pv-pay-initial-theme');
    };
  }, [isPreview, embedded]);

  const totalWindowMs = (previewConfig?.sessionMinutes ?? 15) * 60_000;

  // Preview-only expiry timestamp (stable for preview session)
  const [previewExpiresAt] = useState<number>(() => Date.now() + totalWindowMs);

  // Step & method selection
  const [step, setStep] = useState<CheckoutStep>(() => {
    if (previewConfig?.initialStep) return previewConfig.initialStep;
    return 'choose';
  });
  const [selectedMethod, setSelectedMethod] = useState<WalletMethod | null>(() => {
    if (previewConfig?.initialMethod) return previewConfig.initialMethod;
    if (previewConfig && previewConfig.methods.length === 1) {
      return previewConfig.methods[0].method;
    }
    if (
      previewConfig &&
      previewConfig.initialStep &&
      previewConfig.initialStep !== 'choose' &&
      previewConfig.methods.length > 0
    ) {
      return previewConfig.methods[0].method;
    }
    return null;
  });
  const [activeCategory, setActiveCategory] = useState<PaymentCategoryKey>('mobile_banking');

  // Customer inputs
  const [trxIdInput, setTrxIdInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [trxError, setTrxError] = useState<string | null>(null);
  const [senderError, setSenderError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const methodPanelRef = useRef<HTMLDivElement | null>(null);

  // Result state tracking
  const [submittedTrxId, setSubmittedTrxId] = useState<string | null>(
    previewConfig?.initialStep === 'paid' ? 'BKA89M4K2P' : null
  );
  const [failureReason, setFailureReason] = useState<string | null>(
    previewConfig?.initialStep === 'failed' ? 'trx_not_found' : null
  );
  const [claimExpectedPaisa, setClaimExpectedPaisa] = useState<number | null>(null);
  const [claimReceivedPaisa, setClaimReceivedPaisa] = useState<number | null>(null);
  const [claimWaitAnchorMs, setClaimWaitAnchorMs] = useState<number | null>(null);
  const [claimNetworkError, setClaimNetworkError] = useState<string | null>(null);
  const [claimErrorSource, setClaimErrorSource] = useState<'claim' | 'status'>('claim');
  const [submitting, setSubmitting] = useState(false);

  // Refs to keep async polling free of stale closures and race conditions
  const stepRef = useRef<CheckoutStep>(step);
  stepRef.current = step;
  const claimWaitAnchorRef = useRef<number | null>(claimWaitAnchorMs);
  claimWaitAnchorRef.current = claimWaitAnchorMs;
  const hasSessionDataRef = useRef(false);
  hasSessionDataRef.current = Boolean(sessionData);
  const claimSeqRef = useRef(0);
  const hasHydratedExistingClaimRef = useRef(false);

  // Live clock, button single-flight lock, retry feedback, & cancellable redirect countdown
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const [autoRedirectCancelled, setAutoRedirectCancelled] = useState(false);
  const [busyAction, setBusyAction] = useState<BusyButtonAction>(null);
  const [fatalRetryCount, setFatalRetryCount] = useState(0);
  const [fatalRetryFeedback, setFatalRetryFeedback] = useState<string | null>(null);
  const [returnActionNotice, setReturnActionNotice] = useState<string | null>(null);
  const [paidObservedAtMs, setPaidObservedAtMs] = useState<number | null>(
    previewConfig?.initialStep === 'paid' ? () => Date.now() : null
  );
  const [slipAction, setSlipAction] = useState<null | 'download' | 'share'>(null);
  const [slipError, setSlipError] = useState<string | null>(null);
  const canShareSlip = useMemo(() => canSharePaymentSlipFile(), []);
  const busyActionRef = useRef<BusyButtonAction>(null);
  const hasAutoRedirectedRef = useRef(false);
  const failedBeforeExpiryRef = useRef(false);
  const latestFatalErrorRef = useRef<string | null>(null);
  const navRecoveryTimerRef = useRef<number | null>(null);

  const setActionBusy = useCallback((action: BusyButtonAction) => {
    busyActionRef.current = action;
    setBusyAction(action);
  }, []);

  // Reset per-session transient button/redirect state when sessionId changes
  useEffect(() => {
    hasAutoRedirectedRef.current = false;
    failedBeforeExpiryRef.current = false;
    hasHydratedExistingClaimRef.current = false;
    notifiedTerminalRef.current = null;
    latestFatalErrorRef.current = null;
    setAutoRedirectCancelled(false);
    setRedirectCountdown(null);
    setFatalRetryCount(0);
    setFatalRetryFeedback(null);
    setReturnActionNotice(null);
    setPaidObservedAtMs(previewConfig?.initialStep === 'paid' ? Date.now() : null);
    setSlipAction(null);
    setSlipError(null);
    setActionBusy(null);
  }, [sessionId, previewConfig?.initialStep, setActionBusy]);

  // Tick every second for session timer & claim wait watchdog
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (navRecoveryTimerRef.current) window.clearTimeout(navRecoveryTimerRef.current);
    };
  }, []);

  const effectiveClaimWaitSeconds = normalizeClaimWaitSeconds(sessionData?.claimWaitSeconds);

  // Stop spinner immediately once claimWaitSeconds (default 30s) elapses from claim anchor
  useEffect(() => {
    if (isPreview) return;
    if (step !== 'verifying') return;
    const anchor = claimWaitAnchorMs ?? sessionData?.claimedAt ?? null;
    if (anchor && nowMs - anchor >= effectiveClaimWaitSeconds * 1000) {
      setStep('not_found');
    }
  }, [
    isPreview,
    step,
    claimWaitAnchorMs,
    sessionData?.claimedAt,
    effectiveClaimWaitSeconds,
    nowMs,
  ]);

  // Poll Worker for real sessions ONLY (never reads Firestore)
  const pollStatus = useCallback(async (): Promise<boolean> => {
    if (isPreview) return true;
    const seqAtStart = claimSeqRef.current;
    try {
      const res = await fetchSessionStatus(workerBaseUrl, sessionId);
      if (seqAtStart !== claimSeqRef.current) return false;

      // Hard Rule: NEVER fall back to another merchant's name/logo/numbers or demo data.
      if (!res.storeName || !res.storeName.trim()) {
        const missingMerchantMsg =
          'এই পেমেন্ট সেশনের মার্চেন্ট তথ্য পাওয়া যায়নি। নিরাপত্তার স্বার্থে পেমেন্ট প্রক্রিয়া বন্ধ রাখা হয়েছে।';
        setSessionData(null);
        setLoading(false);
        latestFatalErrorRef.current = missingMerchantMsg;
        setFatalError(missingMerchantMsg);
        return false;
      }
      setSessionData(res);
      latestFatalErrorRef.current = null;
      setFatalError(null);
      setFatalRetryFeedback(null);
      setFatalRetryCount(0);
      setReturnActionNotice(null);
      setPollWarning(null);
      setLoading(false);

      let currentStep = stepRef.current;
      let currentAnchor = claimWaitAnchorRef.current;

      // Resume an existing claim cleanly if the buyer reloaded the page mid-verification
      if (!hasHydratedExistingClaimRef.current) {
        hasHydratedExistingClaimRef.current = true;
        if (res.status === 'waiting' && res.claimedTrxId && (currentStep === 'choose' || currentStep === 'method')) {
          setSubmittedTrxId(res.claimedTrxId);
          setTrxIdInput((prev) => prev || res.claimedTrxId || '');
          if (res.method) {
            setSelectedMethod((prev) => prev ?? res.method);
          }
          if (res.claimedAt) {
            currentAnchor = res.claimedAt;
            setClaimWaitAnchorMs(res.claimedAt);
          }
          currentStep = 'verifying';
          setStep('verifying');
        }
      }

      const hasActiveClaim = currentStep === 'verifying' || currentStep === 'not_found';
      const outcome = resolveClaimPollOutcome({
        status: res.status,
        failureReason: res.failureReason,
        claimedAtMs: res.claimedAt,
        waitAnchorMs: currentAnchor,
        claimWaitSeconds: res.claimWaitSeconds,
        nowMs: Date.now(),
        expiresAtMs: parseTimestampMs(res.expiresAt),
        hasActiveClaim,
        isVerifying: currentStep === 'verifying',
      });

      if (outcome === 'paid') {
        const resolvedTrx = res.trxId || res.claimedTrxId;
        if (resolvedTrx) setSubmittedTrxId(resolvedTrx);
        if (res.method) {
          setSelectedMethod((prev) => prev ?? res.method);
        }
        setPaidObservedAtMs((prev) => res.paidAt ?? prev ?? Date.now());
        setClaimNetworkError(null);
        setStep('paid');
      } else if (outcome === 'expired') {
        if (currentStep === 'failed') failedBeforeExpiryRef.current = true;
        setClaimNetworkError(null);
        setStep('expired');
      } else if (outcome === 'cancelled') {
        setClaimNetworkError(null);
        setStep('cancelled');
      } else if (outcome === 'failed') {
        setFailureReason(res.failureReason || 'verification_failed');
        setClaimExpectedPaisa(res.expectedAmountPaisa ?? null);
        setClaimReceivedPaisa(res.receivedAmountPaisa ?? null);
        setClaimNetworkError(null);
        setStep('failed');
      } else if (outcome === 'not_found') {
        setStep('not_found');
      }
      return true;
    } catch (err) {
      if (seqAtStart !== claimSeqRef.current) return false;
      const rawMsg = err instanceof Error ? err.message : '';
      const safeMsg = sanitizeBuyerFacingErrorBn(rawMsg);
      if (!hasSessionDataRef.current) {
        latestFatalErrorRef.current = safeMsg;
        setFatalError(safeMsg);
      } else if (stepRef.current === 'verifying') {
        setClaimErrorSource('status');
        setClaimNetworkError(safeMsg);
        setStep('network_error');
      } else {
        setPollWarning(safeMsg);
      }
      setLoading(false);
      return false;
    }
  }, [isPreview, workerBaseUrl, sessionId]);

  useEffect(() => {
    if (isPreview) return;
    void pollStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreview, sessionId, workerBaseUrl]);

  // Background auto-detect polling:
  // - 5s from page load before TrxID submit ('choose' / 'method')
  // - 3s during active 'verifying'
  // - 10s background poll during 'not_found' / 'failed' until expiry
  useEffect(() => {
    if (isPreview) return;
    if (!sessionData) return;
    if (submitting) return;
    if (
      step === 'paid' ||
      step === 'expired' ||
      step === 'cancelled' ||
      step === 'network_error'
    ) {
      return;
    }
    const intervalMs =
      step === 'verifying'
        ? CLAIM_ACTIVE_POLL_INTERVAL_MS
        : step === 'not_found'
          ? CLAIM_BACKGROUND_POLL_INTERVAL_MS
          : PRE_CLAIM_POLL_INTERVAL_MS;
    const id = window.setInterval(() => {
      void pollStatus();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPreview, sessionData, step, submitting, pollStatus]);

  // Derived merchant & session view model (strictly from previewConfig OR sessionData)
  const storeName = previewConfig ? previewConfig.storeName : sessionData?.storeName || '';
  const storeNameEn = previewConfig ? previewConfig.storeNameEn || '' : sessionData?.storeNameEn || '';
  const logoUrl = previewConfig ? previewConfig.logoUrl || '' : sessionData?.logoUrl || '';
  const logoDataUrl = previewConfig ? previewConfig.logoDataUrl || '' : sessionData?.logoDataUrl || '';

  // Primary human Order ID (prefers Worker displayOrderId e.g. SE-1001, falls back to merchant orderId; NEVER sessionId)
  const displayOrderId = useMemo(
    () =>
      resolvePrimaryOrderId({
        displayOrderId: previewConfig ? previewConfig.displayOrderId : sessionData?.displayOrderId,
        orderId: previewConfig ? previewConfig.orderId : sessionData?.orderId,
        sessionId,
      }),
    [previewConfig, sessionData?.displayOrderId, sessionData?.orderId, sessionId]
  );

  // Merchant's original system orderId remains the return-URL system reference
  const systemOrderId = useMemo(
    () =>
      resolveDisplayOrderId(
        previewConfig ? previewConfig.orderId : sessionData?.orderId,
        sessionId
      ),
    [previewConfig, sessionData?.orderId, sessionId]
  );

  const payablePaisa = previewConfig
    ? previewConfig.payablePaisa ?? 125000
    : sessionData?.payablePaisa ?? 0;
  const expiresAtMs = previewConfig
    ? previewExpiresAt
    : sessionData
      ? parseTimestampMs(sessionData.expiresAt) ?? 0
      : 0;
  const isTestSession = isPreview || Boolean(sessionData?.isTest);

  // Enabled Mobile Banking methods from status response / preview
  const enabledOptions: CheckoutMethodOption[] = useMemo(() => {
    if (previewConfig) return previewConfig.methods;
    if (!sessionData) return [];
    return resolveSessionCheckoutOptions(sessionData);
  }, [previewConfig, sessionData]);

  const isMethodLocked = Boolean(!isPreview && sessionData?.methodLocked && enabledOptions.length > 0);

  const storeBankDetails = useMemo(
    () =>
      normalizeStoreBankDetails(
        previewConfig ? previewConfig.bankDetails : sessionData?.bankDetails
      ),
    [previewConfig, sessionData?.bankDetails]
  );
  const hasBankConfigured = useMemo(
    () => hasConfiguredBankDetails(storeBankDetails),
    [storeBankDetails]
  );

  const storeBanglaQr = useMemo(
    () =>
      normalizeStoreBanglaQr(
        previewConfig ? previewConfig.banglaQr : sessionData?.banglaQr
      ),
    [previewConfig, sessionData?.banglaQr]
  );
  const hasQrConfigured = useMemo(
    () => hasConfiguredBanglaQr(storeBanglaQr),
    [storeBanglaQr]
  );

  // Enabled AND actually configured store payment categories (unconfigured or disabled categories NEVER appear)
  const rawCategories = previewConfig ? previewConfig.paymentCategories : sessionData?.paymentCategories;
  const enabledCategories = useMemo<PaymentCategoryKey[]>(() => {
    if (isMethodLocked) return ['mobile_banking'];
    return resolveEnabledPaymentCategories(rawCategories, {
      hasMobileMethods: enabledOptions.length > 0,
      hasCardGateway: false,
      hasBankDetails: hasBankConfigured,
      hasBanglaQr: hasQrConfigured,
    });
  }, [isMethodLocked, rawCategories, enabledOptions.length, hasBankConfigured, hasQrConfigured]);

  // Keep activeCategory strictly within enabledCategories
  useEffect(() => {
    if (enabledCategories.length > 0 && !enabledCategories.includes(activeCategory)) {
      setActiveCategory(enabledCategories[0]);
    }
  }, [enabledCategories, activeCategory]);

  // Auto-select method when session is method-locked OR only 1 mobile banking method is enabled
  useEffect(() => {
    if (enabledOptions.length === 0) return;
    if (!isPreview && sessionData?.status && sessionData.status !== 'waiting') return;
    if (isMethodLocked || enabledOptions.length === 1) {
      const onlyMethod = enabledOptions[0].method;
      setSelectedMethod((prev) => (prev === onlyMethod ? prev : onlyMethod));
      setStep((prev) => (prev === 'choose' ? 'method' : prev));
    }
  }, [isPreview, sessionData?.status, isMethodLocked, enabledOptions]);

  const activeOption: CheckoutMethodOption | null = useMemo(() => {
    if (!selectedMethod) return null;
    return enabledOptions.find((o) => o.method === selectedMethod) ?? null;
  }, [selectedMethod, enabledOptions]);

  const remainingMs = expiresAtMs > 0 ? Math.max(0, expiresAtMs - nowMs) : 0;
  const isExpiredByClock =
    expiresAtMs > 0 && remainingMs <= 0 && step !== 'paid' && step !== 'cancelled';

  const effectiveStep: CheckoutStep = resolveHostedCheckoutEffectiveStep({
    step,
    isExpiredByClock,
  });

  // Sync step cleanly to 'expired' whenever the clock runs out (including from 'failed' or 'verifying')
  useEffect(() => {
    if (isPreview) return;
    if (effectiveStep === 'expired' && step !== 'expired') {
      if (step === 'failed') {
        failedBeforeExpiryRef.current = true;
      }
      setSubmitting(false);
      if (busyActionRef.current && busyActionRef.current !== 'return_shop') {
        setActionBusy(null);
      }
      setStep('expired');
    }
  }, [isPreview, effectiveStep, step, setActionBusy]);

  // Notify optional parent funnel listener once on terminal status
  useEffect(() => {
    if (isPreview || !onTerminalStatus) return;
    if (
      effectiveStep === 'paid' ||
      effectiveStep === 'failed' ||
      effectiveStep === 'expired' ||
      effectiveStep === 'cancelled'
    ) {
      if (notifiedTerminalRef.current !== effectiveStep) {
        notifiedTerminalRef.current = effectiveStep;
        onTerminalStatus(effectiveStep, {
          trxId: submittedTrxId,
          failureReason,
        });
      }
    }
  }, [isPreview, onTerminalStatus, effectiveStep, submittedTrxId, failureReason]);

  // Validate & resolve merchant return targets safely (never workers.dev, API, or JSON endpoints)
  const getReturnTarget = useCallback(
    (status: MerchantReturnStatus): MerchantReturnTarget =>
      resolveMerchantReturnTarget({
        status,
        successUrl: isPreview ? null : sessionData?.successUrl,
        failUrl: isPreview ? null : sessionData?.failUrl,
        fallbackSuccessUrl: isPreview ? null : urlFallbacks.successUrl,
        fallbackFailUrl: isPreview ? null : urlFallbacks.failUrl,
        workerBaseUrl,
        sessionId,
        orderId: systemOrderId || displayOrderId || undefined,
        trxId: status === 'paid' ? submittedTrxId || sessionData?.trxId : null,
        method: sessionData?.method ?? activeOption?.method ?? selectedMethod ?? undefined,
        reason: status === 'failed' ? failureReason : null,
      }),
    [
      isPreview,
      sessionData?.successUrl,
      sessionData?.failUrl,
      urlFallbacks.successUrl,
      urlFallbacks.failUrl,
      workerBaseUrl,
      sessionId,
      systemOrderId,
      displayOrderId,
      submittedTrxId,
      sessionData?.trxId,
      sessionData?.method,
      activeOption?.method,
      selectedMethod,
      failureReason,
    ]
  );

  const paidReturnTarget = useMemo(() => getReturnTarget('paid'), [getReturnTarget]);
  const failedReturnTarget = useMemo(() => getReturnTarget('failed'), [getReturnTarget]);
  const expiredReturnTarget = useMemo(() => getReturnTarget('expired'), [getReturnTarget]);
  const cancelledReturnTarget = useMemo(() => getReturnTarget('cancelled'), [getReturnTarget]);

  // Strict server-side return target resolver for automatic redirects:
  // ONLY uses stored sessionData.successUrl / sessionData.failUrl — NEVER arbitrary query parameters.
  const getServerAutoReturnTarget = useCallback(
    (status: MerchantReturnStatus): MerchantReturnTarget =>
      resolveMerchantReturnTarget({
        status,
        successUrl: isPreview ? null : sessionData?.successUrl,
        failUrl: isPreview ? null : sessionData?.failUrl,
        fallbackSuccessUrl: null,
        fallbackFailUrl: null,
        workerBaseUrl,
        sessionId,
        orderId: systemOrderId || displayOrderId || undefined,
        trxId: status === 'paid' ? submittedTrxId || sessionData?.trxId : null,
        method: sessionData?.method ?? activeOption?.method ?? selectedMethod ?? undefined,
        reason: status === 'failed' ? failureReason : null,
      }),
    [
      isPreview,
      sessionData?.successUrl,
      sessionData?.failUrl,
      workerBaseUrl,
      sessionId,
      systemOrderId,
      displayOrderId,
      submittedTrxId,
      sessionData?.trxId,
      sessionData?.method,
      activeOption?.method,
      selectedMethod,
      failureReason,
    ]
  );

  const autoPaidReturnTarget = useMemo(
    () => getServerAutoReturnTarget('paid'),
    [getServerAutoReturnTarget]
  );
  const autoFailedReturnTarget = useMemo(
    () => getServerAutoReturnTarget('failed'),
    [getServerAutoReturnTarget]
  );
  const autoExpiredReturnTarget = useMemo(
    () => getServerAutoReturnTarget('expired'),
    [getServerAutoReturnTarget]
  );
  const autoCancelledReturnTarget = useMemo(
    () => getServerAutoReturnTarget('cancelled'),
    [getServerAutoReturnTarget]
  );

  const cancelRedirectDelaySeconds = useMemo(
    () =>
      normalizeRedirectDelaySeconds(
        sessionData?.cancelRedirectDelaySeconds,
        DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
      ),
    [sessionData?.cancelRedirectDelaySeconds]
  );
  const successRedirectDelaySeconds = useMemo(
    () =>
      normalizeRedirectDelaySeconds(
        sessionData?.successRedirectDelaySeconds,
        DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
      ),
    [sessionData?.successRedirectDelaySeconds]
  );

  // Automatic redirect countdown ONLY for safe server-stored shop URLs on terminal states:
  // - paid -> successUrl after successRedirectDelaySeconds (default 8s)
  // - cancelled / expired / failed -> failUrl after cancelRedirectDelaySeconds (default 5s)
  // 0s triggers an immediate redirect once. Cancellable by interaction or manual return click.
  const autoRedirectTarget = useMemo(() => {
    if (isPreview || autoRedirectCancelled) return null;
    if (effectiveStep === 'paid') {
      return autoPaidReturnTarget.kind === 'safe' ? autoPaidReturnTarget.href : null;
    }
    if (effectiveStep === 'cancelled') {
      return autoCancelledReturnTarget.kind === 'safe' ? autoCancelledReturnTarget.href : null;
    }
    if (effectiveStep === 'expired') {
      return autoExpiredReturnTarget.kind === 'safe' ? autoExpiredReturnTarget.href : null;
    }
    if (effectiveStep === 'failed') {
      return autoFailedReturnTarget.kind === 'safe' ? autoFailedReturnTarget.href : null;
    }
    return null;
  }, [
    isPreview,
    autoRedirectCancelled,
    effectiveStep,
    autoPaidReturnTarget,
    autoCancelledReturnTarget,
    autoExpiredReturnTarget,
    autoFailedReturnTarget,
  ]);

  const autoRedirectDelaySeconds =
    effectiveStep === 'paid' ? successRedirectDelaySeconds : cancelRedirectDelaySeconds;

  useEffect(() => {
    if (!autoRedirectTarget) {
      setRedirectCountdown(null);
      return;
    }
    if (hasAutoRedirectedRef.current) return;

    if (autoRedirectDelaySeconds <= 0) {
      hasAutoRedirectedRef.current = true;
      setRedirectCountdown(0);
      window.location.assign(autoRedirectTarget);
      return;
    }

    setRedirectCountdown(autoRedirectDelaySeconds);
    const interval = window.setInterval(() => {
      setRedirectCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(interval);
          if (!hasAutoRedirectedRef.current) {
            hasAutoRedirectedRef.current = true;
            window.location.assign(autoRedirectTarget);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const cancelOnInteraction = () => {
      window.clearInterval(interval);
      setAutoRedirectCancelled(true);
      setRedirectCountdown(null);
    };

    window.addEventListener('pointerdown', cancelOnInteraction, { capture: true, once: true });
    window.addEventListener('keydown', cancelOnInteraction, { capture: true, once: true });

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pointerdown', cancelOnInteraction, { capture: true });
      window.removeEventListener('keydown', cancelOnInteraction, { capture: true });
    };
  }, [autoRedirectTarget, autoRedirectDelaySeconds]);

  const triggerCopyWithToast = async (fieldKey: string, value: string, toastMessageBn: string) => {
    if (!value) return;
    await copyTextToClipboard(value);
    setCopiedField(fieldKey);
    setCopyToast(toastMessageBn);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setCopiedField((curr) => (curr === fieldKey ? null : curr));
      setCopyToast(null);
    }, 2200);
  };

  const handleSafeReturn = useCallback(
    (status: MerchantReturnStatus) => {
      if (busyActionRef.current) return;
      setAutoRedirectCancelled(true);
      setRedirectCountdown(null);
      setReturnActionNotice(null);

      if (isPreview) {
        if (previewConfig?.onClosePreview) {
          previewConfig.onClosePreview();
        }
        return;
      }

      const target = getReturnTarget(status);
      if (target.kind === 'unsafe') {
        setReturnActionNotice(target.messageBn);
        return;
      }
      if (target.kind === 'none') {
        setReturnActionNotice(NO_RETURN_URL_GUIDANCE_BN);
        return;
      }

      setActionBusy('return_shop');
      hasAutoRedirectedRef.current = true;
      window.location.assign(target.href);

      if (navRecoveryTimerRef.current) window.clearTimeout(navRecoveryTimerRef.current);
      navRecoveryTimerRef.current = window.setTimeout(() => {
        hasAutoRedirectedRef.current = false;
        setActionBusy(null);
        setReturnActionNotice(UNSAFE_RETURN_URL_MSG_BN);
      }, 4500);
    },
    [getReturnTarget, isPreview, previewConfig, setActionBusy]
  );

  const handleRetryFatalLoad = useCallback(async () => {
    if (busyActionRef.current) return;
    setActionBusy('retry_error');
    setFatalRetryFeedback(null);
    setReturnActionNotice(null);
    const startedAt = Date.now();
    try {
      const ok = await pollStatus();
      const elapsed = Date.now() - startedAt;
      if (!ok && elapsed < 280) {
        await new Promise((resolve) => window.setTimeout(resolve, 280 - elapsed));
      }
      if (!ok) {
        const nextAttempt = fatalRetryCount + 1;
        setFatalRetryCount(nextAttempt);
        const latestErr =
          latestFatalErrorRef.current ||
          fatalError ||
          'এই পেমেন্ট লিঙ্কটির মার্চেন্ট তথ্য পাওয়া যায়নি।';
        setFatalRetryFeedback(buildFatalRetryFeedbackBn(latestErr, nextAttempt));
      }
    } finally {
      setActionBusy(null);
    }
  }, [fatalError, fatalRetryCount, pollStatus, setActionBusy]);

  const handleSelectMethod = (method: WalletMethod) => {
    if (
      sessionData?.status === 'cancelled' ||
      sessionData?.status === 'paid' ||
      stepRef.current === 'cancelled' ||
      stepRef.current === 'paid' ||
      isExpiredByClock
    ) {
      return;
    }
    setSelectedMethod(method);
    setTrxError(null);
    setSenderError(null);
    setCopiedField(null);
    setStep('method');

    if (!isPreview && workerBaseUrl) {
      void selectSessionMethod(workerBaseUrl, sessionId, method);
    }

    // Smoothly bring the method panel into view on mobile viewports
    window.requestAnimationFrame(() => {
      methodPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleCancelReturn = async () => {
    if (busyActionRef.current) return;
    if (isPreview) {
      if (previewConfig?.onClosePreview) {
        previewConfig.onClosePreview();
      } else {
        setStep('cancelled');
      }
      return;
    }
    setActionBusy('cancel_return');
    setReturnActionNotice(null);
    let cancelRes: Awaited<ReturnType<typeof cancelSessionPublic>> | null = null;
    try {
      if (workerBaseUrl) {
        cancelRes = await cancelSessionPublic(workerBaseUrl, sessionId);
      }
    } catch {
      // Proceed cleanly to cancelled screen
    }
    if (cancelRes?.status === 'paid') {
      await pollStatus();
      setActionBusy(null);
      return;
    }
    if (cancelRes?.status === 'expired') {
      setSessionData((prev) => (prev ? { ...prev, status: 'expired' } : prev));
      setActionBusy(null);
      setStep('expired');
      return;
    }
    setSessionData((prev) =>
      prev
        ? {
            ...prev,
            status: 'cancelled',
            ...(cancelRes && cancelRes.failUrl !== undefined
              ? { failUrl: cancelRes.failUrl }
              : {}),
          }
        : prev
    );
    setAutoRedirectCancelled(false);
    setActionBusy(null);
    setStep('cancelled');
  };

  const runClaimSubmission = async (
    method: WalletMethod,
    normalizedTrxId: string,
    normalizedSender: string
  ) => {
    if (
      sessionData?.status === 'cancelled' ||
      stepRef.current === 'cancelled' ||
      isExpiredByClock
    ) {
      setStep(sessionData?.status === 'cancelled' || stepRef.current === 'cancelled' ? 'cancelled' : 'expired');
      return;
    }
    claimSeqRef.current += 1;
    const startedAt = Date.now();
    setSubmittedTrxId(normalizedTrxId);
    setFailureReason(null);
    setClaimNetworkError(null);
    setClaimExpectedPaisa(null);
    setClaimReceivedPaisa(null);
    setClaimWaitAnchorMs(startedAt);

    if (isPreview) {
      setStep('verifying');
      return;
    }

    setSubmitting(true);
    setStep('verifying');
    try {
      const result = await submitSessionVerification(workerBaseUrl, sessionId, {
        method,
        trxId: normalizedTrxId,
        sender: normalizedSender,
      });

      if (result.networkError) {
        setClaimErrorSource('claim');
        setClaimNetworkError(sanitizeBuyerFacingErrorBn(result.networkError));
        setStep('network_error');
        return;
      }

      if (result.supported) {
        if (result.status === 'paid') {
          if (result.trxId) setSubmittedTrxId(result.trxId);
          setPaidObservedAtMs((prev) => prev ?? Date.now());
          setStep('paid');
          return;
        }
        if (result.status === 'cancelled') {
          setSessionData((prev) => (prev ? { ...prev, status: 'cancelled' } : prev));
          setStep('cancelled');
          return;
        }
        if (result.status === 'expired') {
          setStep('expired');
          return;
        }
        if (result.status === 'failed' || (result.failureReason && result.failureReason.trim())) {
          setFailureReason(result.failureReason || 'verification_failed');
          setClaimExpectedPaisa(result.expectedAmountPaisa ?? null);
          setClaimReceivedPaisa(result.receivedAmountPaisa ?? null);
          setStep('failed');
          return;
        }
      }

      await pollStatus();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOption || submitting || busyActionRef.current) return;
    if (sessionData?.status === 'cancelled' || stepRef.current === 'cancelled') {
      setStep('cancelled');
      return;
    }
    if (isExpiredByClock) {
      setStep('expired');
      return;
    }

    const trxCheck = validateTrxId(trxIdInput);
    const hasSenderTyped = senderInput.trim().length > 0;
    const senderCheck = hasSenderTyped
      ? validateSenderPhone(senderInput)
      : { valid: true, normalized: '', errorBn: null };

    setTrxError(trxCheck.errorBn);
    setSenderError(senderCheck.errorBn);
    if (!trxCheck.valid || !senderCheck.valid) return;

    await runClaimSubmission(activeOption.method, trxCheck.normalized, senderCheck.normalized);
  };

  const handleEditTrxId = () => {
    if (busyActionRef.current) return;
    if (sessionData?.status === 'cancelled' || stepRef.current === 'cancelled') {
      setStep('cancelled');
      return;
    }
    if (isExpiredByClock) {
      setStep('expired');
      return;
    }
    claimSeqRef.current += 1;
    setFailureReason(null);
    setClaimNetworkError(null);
    setReturnActionNotice(null);
    setTrxError(null);
    setSenderError(null);
    if (submittedTrxId && !trxIdInput.trim()) {
      setTrxIdInput(submittedTrxId);
    }
    if (!selectedMethod && enabledOptions[0]) {
      setSelectedMethod(enabledOptions[0].method);
    }
    setStep(selectedMethod || enabledOptions[0] ? 'method' : 'choose');
  };

  const handleResumePolling = async () => {
    if (busyActionRef.current) return;
    if (sessionData?.status === 'cancelled' || stepRef.current === 'cancelled') {
      setStep('cancelled');
      return;
    }
    if (isExpiredByClock) {
      setStep('expired');
      return;
    }
    setActionBusy('reverify');
    claimSeqRef.current += 1;
    setFailureReason(null);
    setClaimNetworkError(null);
    setReturnActionNotice(null);
    setClaimWaitAnchorMs(Date.now());
    setStep('verifying');
    try {
      await pollStatus();
    } finally {
      setActionBusy(null);
    }
  };

  const handleRetryAfterNetworkError = async () => {
    if (busyActionRef.current) return;
    if (sessionData?.status === 'cancelled' || stepRef.current === 'cancelled') {
      setStep('cancelled');
      return;
    }
    if (isExpiredByClock) {
      setStep('expired');
      return;
    }
    setActionBusy('retry_network');
    setReturnActionNotice(null);
    const startedAt = Date.now();
    try {
      if (claimErrorSource === 'claim' && activeOption && submittedTrxId) {
        const senderCheck = senderInput.trim()
          ? validateSenderPhone(senderInput)
          : { valid: true, normalized: '' };
        await runClaimSubmission(
          activeOption.method,
          submittedTrxId,
          senderCheck.valid ? senderCheck.normalized : ''
        );
      } else {
        claimSeqRef.current += 1;
        setFailureReason(null);
        setClaimNetworkError(null);
        setClaimWaitAnchorMs(Date.now());
        setStep('verifying');
        await pollStatus();
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed < 220) {
        await new Promise((resolve) => window.setTimeout(resolve, 220 - elapsed));
      }
    } finally {
      setActionBusy(null);
    }
  };

  // Helper to render safe return button, unsafe-URL Bangla notice, or "নতুন করে পেমেন্ট শুরু করুন" guidance
  const renderReturnExit = (opts: {
    status: MerchantReturnStatus;
    target: MerchantReturnTarget;
    label: string;
    variant: 'primary' | 'secondary';
    testId?: string;
    showTrailingArrow?: boolean;
    hideNoneGuidance?: boolean;
  }) => {
    const isReturning = busyAction === 'return_shop';
    const baseBtnClass =
      opts.variant === 'primary'
        ? 'w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] disabled:opacity-60 disabled:cursor-not-allowed transition-colors'
        : 'w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl border border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#132A27] text-[#102422] pv-dark:text-[#EEF6F5] text-sm font-bold hover:bg-[#F5F9F8] pv-dark:hover:bg-[#193531] disabled:opacity-60 disabled:cursor-not-allowed transition-colors';

    if (opts.target.kind === 'safe') {
      const safeHref = opts.target.href;
      return (
        <div className="space-y-2.5 w-full">
          <a
            href={safeHref}
            aria-disabled={busyAction !== null}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                return;
              }
              e.preventDefault();
              if (busyAction !== null) return;
              handleSafeReturn(opts.status);
            }}
            data-testid={opts.testId || 'checkout-return-shop-btn'}
            className={`${baseBtnClass}${busyAction !== null ? ' opacity-60 pointer-events-none' : ''}`}
          >
            {isReturning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{BUTTON_WAITING_LABEL_BN}</span>
              </>
            ) : (
              <>
                <span>{opts.label}</span>
                {opts.showTrailingArrow && <ArrowRight className="w-4 h-4 shrink-0" />}
              </>
            )}
          </a>
          {returnActionNotice && (
            <p
              role="status"
              data-testid="checkout-return-action-notice"
              className="rounded-xl bg-amber-50 pv-dark:bg-amber-950/40 border border-amber-200 pv-dark:border-amber-800/60 px-4 py-3 text-xs sm:text-sm text-amber-900 pv-dark:text-amber-200 leading-relaxed text-center"
            >
              {returnActionNotice}
            </p>
          )}
        </div>
      );
    }

    if (opts.target.kind === 'unsafe') {
      return (
        <div
          role="status"
          data-testid="checkout-unsafe-return-notice"
          className="w-full rounded-xl bg-amber-50 pv-dark:bg-amber-950/40 border border-amber-200 pv-dark:border-amber-800/60 px-4 py-3.5 text-center space-y-1"
        >
          <p className="text-xs sm:text-sm font-semibold text-amber-900 pv-dark:text-amber-200 leading-relaxed">
            {opts.target.messageBn}
          </p>
          {storeName && (
            <p className="text-xs text-amber-800/90 pv-dark:text-amber-300/90 font-medium">
              দোকান: {storeName}
            </p>
          )}
        </div>
      );
    }

    if (isPreview && previewConfig?.onClosePreview) {
      return (
        <button
          type="button"
          onClick={previewConfig.onClosePreview}
          data-testid={opts.testId || 'checkout-preview-return-btn'}
          className={baseBtnClass}
        >
          {opts.label}
        </button>
      );
    }

    if (opts.hideNoneGuidance) {
      return null;
    }

    return (
      <div
        role="status"
        data-testid="checkout-no-return-guidance"
        className="w-full rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-4 py-3.5 text-center space-y-1"
      >
        <p className="text-sm font-bold text-[#102422] pv-dark:text-[#EEF6F5]">
          নতুন করে পেমেন্ট শুরু করুন
        </p>
        <p className="text-xs sm:text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed">
          {storeName
            ? `অনুগ্রহ করে ${storeName}-এর ওয়েবসাইটে ফিরে আবার চেষ্টা করুন।`
            : 'অনুগ্রহ করে দোকানের ওয়েবসাইটে ফিরে আবার চেষ্টা করুন।'}
        </p>
      </div>
    );
  };

  // ─── Loading State ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <div
        data-checkout-theme={effectiveTheme}
        data-testid="hosted-checkout-loading"
        className="min-h-screen bg-[#F2F6F5] pv-dark:bg-[#071413] text-[#102422] pv-dark:text-[#EEF6F5] flex flex-col items-center justify-center p-4"
      >
        <div className="w-full max-w-[460px] bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#E2EAE8] pv-dark:border-[#1D3A36] shadow-sm p-10 text-center space-y-4">
          <div className="flex justify-center">
            <PayVerifyBrandMark mode="icon" size="lg" />
          </div>
          <div className="flex items-center justify-center gap-2 text-base font-bold">
            <Loader2 className="w-4 h-4 text-[#0F766E] pv-dark:text-[#2DD4BF] animate-spin" />
            <span>পেমেন্ট পেজ লোড হচ্ছে…</span>
          </div>
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68] pv-dark:text-[#B4CEC9]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>নিরাপদ পেমেন্ট • PayVerify</span>
        </footer>
      </div>
    );
  }

  // ─── Inactive or Suspended Store Notice ──────────────────────────────────
  // Paid or already-cancelled sessions ALWAYS survive refresh and show their terminal screen
  const isAlreadyPaidSession =
    !isPreview && (sessionData?.status === 'paid' || step === 'paid');
  const isAlreadyCancelledSession =
    !isPreview && (sessionData?.status === 'cancelled' || step === 'cancelled');
  const hasOpenActiveSession =
    !isPreview &&
    Boolean(sessionData) &&
    sessionData?.status === 'waiting' &&
    expiresAtMs > nowMs;
  const isHostedStoreClosed =
    !isAlreadyPaidSession &&
    !isAlreadyCancelledSession &&
    (Boolean(previewConfig?.storeSuspended || previewConfig?.storeInactive) ||
      (!hasOpenActiveSession &&
        (Boolean(
          sessionData?.storeSuspended ||
            sessionData?.storeInactive ||
            sessionData?.storeStatus === 'inactive' ||
            sessionData?.storeStatus === 'suspended'
        ) ||
          Boolean(
            fatalError &&
              (fatalError.includes('স্থগিত') ||
                fatalError.includes('বন্ধ') ||
                fatalError.includes('নিষ্ক্রিয়') ||
                fatalError.includes('store_inactive'))
          ))));

  if (isHostedStoreClosed) {
    return (
      <div
        data-checkout-theme={effectiveTheme}
        className="min-h-screen bg-[#F2F6F5] pv-dark:bg-[#071413] text-[#102422] pv-dark:text-[#EEF6F5] flex flex-col items-center justify-center p-4"
        data-testid="hosted-store-closed-state"
      >
        <div className="w-full max-w-[460px] bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#E2EAE8] pv-dark:border-[#1D3A36] shadow-sm p-7 sm:p-8 text-center space-y-4">
          {storeName && (
            <div className="flex items-center justify-center gap-2.5">
              <StoreBrandAvatar
                name={storeName}
                nameEn={storeNameEn}
                logoUrl={logoUrl}
                logoDataUrl={logoDataUrl}
                size="sm"
              />
              <p className="text-sm font-semibold text-[#4B6360] pv-dark:text-[#C0D8D4]">{storeName}</p>
            </div>
          )}
          <h1
            className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]"
            data-testid="hosted-store-closed-message"
          >
            {STORE_CLOSED_HOSTED_PAGE_MSG_BN}
          </h1>
          <div className="pt-2 flex flex-col gap-2.5">
            {previewConfig?.onClosePreview && (
              <button
                type="button"
                onClick={previewConfig.onClosePreview}
                data-testid="hosted-store-closed-close-preview-btn"
                className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-xl border border-[#D4E0DE] pv-dark:border-[#244540] bg-white pv-dark:bg-[#132A27] text-[#102422] pv-dark:text-[#EEF6F5] text-sm font-semibold hover:bg-slate-50 pv-dark:hover:bg-[#1A3632] transition-colors"
              >
                <X className="w-4 h-4" />
                প্রিভিউ বন্ধ করুন
              </button>
            )}
            {!isPreview &&
              renderReturnExit({
                status: 'failed',
                target: failedReturnTarget,
                label: 'দোকানে ফিরুন',
                variant: 'secondary',
                testId: 'hosted-store-closed-return-btn',
              })}
          </div>
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68] pv-dark:text-[#B4CEC9]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>নিরাপদ পেমেন্ট • PayVerify{storeName ? ` • ${storeName}` : ''}</span>
        </footer>
      </div>
    );
  }

  // ─── Neutral Error Page ──────────────────────────────────────────────────
  if (fatalError || (!isPreview && (!sessionData || !storeName))) {
    const isRetryingFatal = busyAction === 'retry_error';
    const displayFatalError = sanitizeBuyerFacingErrorBn(
      fatalError,
      'এই পেমেন্ট লিঙ্কটির মার্চেন্ট তথ্য পাওয়া যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইট থেকে নতুন করে পেমেন্ট শুরু করুন।'
    );

    return (
      <div
        data-checkout-theme={effectiveTheme}
        className="min-h-screen bg-[#F2F6F5] pv-dark:bg-[#071413] text-[#102422] pv-dark:text-[#EEF6F5] flex flex-col items-center justify-center p-4"
        data-testid="checkout-neutral-error"
      >
        <div className="w-full max-w-[460px] bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#E2EAE8] pv-dark:border-[#1D3A36] shadow-sm p-7 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 pv-dark:bg-[#132D2A] text-[#0F766E] pv-dark:text-[#2DD4BF] border border-teal-200/70 pv-dark:border-[#1F4A44] flex items-center justify-center">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]">পেমেন্ট সেশন খোলা যায়নি</h1>
            <p
              className="text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed"
              data-testid="checkout-fatal-error-message"
            >
              {displayFatalError}
            </p>
            {fatalRetryFeedback && (
              <p
                role="status"
                aria-live="polite"
                data-testid="checkout-fatal-retry-feedback"
                className="rounded-xl bg-amber-50 pv-dark:bg-amber-950/40 border border-amber-200 pv-dark:border-amber-800/60 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-amber-900 pv-dark:text-amber-200 leading-relaxed"
              >
                {fatalRetryFeedback}
              </p>
            )}
          </div>
          <div className="pt-1 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRetryFatalLoad()}
              data-testid="checkout-fatal-retry-btn"
              className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              {isRetryingFatal ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{BUTTON_WAITING_LABEL_BN}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>আবার চেষ্টা করুন</span>
                </>
              )}
            </button>
            {renderReturnExit({
              status: 'failed',
              target: failedReturnTarget,
              label: 'দোকানে ফিরুন',
              variant: 'secondary',
              testId: 'checkout-fatal-return-btn',
            })}
          </div>
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68] pv-dark:text-[#B4CEC9]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>নিরাপদ পেমেন্ট • PayVerify</span>
        </footer>
      </div>
    );
  }

  const formattedAmount = formatBanglaTaka(payablePaisa);
  const copyableAmount = formatCopyableAmount(payablePaisa);
  const formattedCountdown =
    expiresAtMs > 0 ? toBanglaDigits(formatCountdown(remainingMs)) : '--:--';
  const timerProgressPct = computeSessionTimerProgress(remainingMs, totalWindowMs);
  const isTimerUrgent = remainingMs > 0 && remainingMs <= 2 * 60_000;

  const activeBrand = activeOption ? CHECKOUT_METHOD_BRANDS[activeOption.method] : null;
  const activeActionType = activeOption
    ? normalizePaymentActionType(activeOption.actionType, activeOption.type)
    : 'send_money';
  const compactThreeSteps = activeOption
    ? buildCompactThreeStepsBn(activeOption.method, activeActionType, formattedAmount)
    : null;
  const customInstructionLines = activeOption
    ? parseCustomInstructionLines(activeOption.customInstruction)
    : [];

  const effectiveExpectedPaisa =
    claimExpectedPaisa ?? sessionData?.expectedAmountPaisa ?? payablePaisa;
  const effectiveReceivedPaisa = claimReceivedPaisa ?? sessionData?.receivedAmountPaisa ?? null;
  const failureInfo = mapFailureReasonBn(
    failureReason,
    effectiveExpectedPaisa,
    effectiveReceivedPaisa
  );
  const failureHeadlineBn = formatClaimFailureHeadlineBn(
    failureReason,
    effectiveExpectedPaisa,
    effectiveReceivedPaisa
  );
  const displayPaidTrxId = submittedTrxId || sessionData?.trxId || sessionData?.claimedTrxId || null;
  const activeVerifyAnchorMs = claimWaitAnchorMs ?? sessionData?.claimedAt ?? null;
  const verifyProgress = computeClaimWaitProgress(
    activeVerifyAnchorMs ? Math.max(0, nowMs - activeVerifyAnchorMs) : 0,
    effectiveClaimWaitSeconds
  );

  const isSelectionPhase = effectiveStep === 'choose' || effectiveStep === 'method';
  const showCategoryTabs = enabledCategories.length > 1;

  return (
    <div
      data-checkout-theme={effectiveTheme}
      className={
        embedded
          ? 'bg-[#F2F6F5] pv-dark:bg-[#071413] text-[#102422] pv-dark:text-[#EEF6F5] flex flex-col'
          : 'min-h-screen bg-[#F2F6F5] pv-dark:bg-[#071413] text-[#102422] pv-dark:text-[#EEF6F5] flex flex-col'
      }
      data-testid={embedded ? 'hosted-checkout-embedded' : 'hosted-checkout-standalone'}
    >
      <div className="flex-1 flex flex-col justify-between px-3.5 py-3 sm:py-6">
        <div className="w-full max-w-[540px] mx-auto space-y-3.5">
          {/* TEST / Preview Mode Banner */}
          {isTestSession && (
            <div
              className="rounded-2xl bg-amber-50 pv-dark:bg-amber-950/50 border border-amber-300 pv-dark:border-amber-700/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-amber-950 pv-dark:text-amber-100"
              data-testid="checkout-preview-banner"
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-600 text-white text-[11px] font-extrabold tracking-wide">
                  TEST
                </span>
                <FlaskConical className="w-4 h-4 text-amber-700 pv-dark:text-amber-300 shrink-0" />
                <span>
                  {isPreview
                    ? 'টেস্ট প্রিভিউ'
                    : 'টেস্ট সেশন'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {isPreview && (
                  <>
                    {(
                      [
                        { id: 'choose', label: 'মাধ্যম' },
                        { id: 'verifying', label: 'যাচাই' },
                        { id: 'paid', label: 'সফল' },
                        { id: 'failed', label: 'ব্যর্থ' },
                        { id: 'expired', label: 'সময় শেষ' },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        data-testid={`preview-state-${btn.id}`}
                        onClick={() => {
                          if (btn.id !== 'choose' && !selectedMethod && enabledOptions[0]) {
                            setSelectedMethod(enabledOptions[0].method);
                          }
                          if (btn.id === 'paid' && !submittedTrxId) {
                            setSubmittedTrxId('TEST88K92P');
                          }
                          if (btn.id === 'failed' && !failureReason) {
                            setFailureReason('trx_not_found');
                          }
                          setStep(btn.id);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          effectiveStep === btn.id
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white pv-dark:bg-[#132A27] text-slate-800 pv-dark:text-slate-200 border border-amber-300 pv-dark:border-amber-700/60 hover:bg-amber-100/60'
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </>
                )}
                {previewConfig?.onClosePreview && (
                  <button
                    type="button"
                    onClick={previewConfig.onClosePreview}
                    data-testid="close-preview-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                    বন্ধ করুন
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1. STICKY HEADER CARD — Store Logo + Name left; Big Amount + Timer right */}
          <header
            className="sticky top-2 z-30 bg-white/95 pv-dark:bg-[#0E211F]/95 backdrop-blur-md rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm overflow-hidden"
            data-testid="checkout-session-header-card"
          >
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3">
              {/* Left: Store Logo + Store Name */}
              <div className="flex items-center gap-2.5 min-w-0">
                <StoreBrandAvatar
                  name={storeName}
                  nameEn={storeNameEn}
                  logoUrl={logoUrl}
                  logoDataUrl={logoDataUrl}
                  size="sm"
                  testId="checkout-merchant-avatar"
                />
                <div className="min-w-0">
                  <h1
                    className="text-sm sm:text-base font-bold text-[#102422] pv-dark:text-[#EEF6F5] truncate leading-snug"
                    data-testid="checkout-merchant-name"
                  >
                    {storeName}
                  </h1>
                </div>
              </div>

              {/* Right: Big Amount + Countdown Timer */}
              <div className="text-right shrink-0">
                <div
                  className="text-[22px] sm:text-[26px] leading-none font-extrabold text-[#102422] pv-dark:text-white tabular-nums tracking-tight"
                  data-testid="checkout-locked-amount"
                >
                  {formattedAmount}
                </div>
                <div
                  className={`mt-1 inline-flex items-center justify-end gap-1 text-xs font-semibold tabular-nums ${
                    effectiveStep === 'expired' || effectiveStep === 'cancelled'
                      ? 'text-rose-600 pv-dark:text-rose-300'
                      : isTimerUrgent
                        ? 'text-amber-600 pv-dark:text-amber-300'
                        : 'text-[#556B68] pv-dark:text-[#C0D8D4]'
                  }`}
                  data-testid="checkout-countdown"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {effectiveStep === 'expired'
                      ? 'সময় শেষ'
                      : effectiveStep === 'cancelled'
                        ? 'বাতিল'
                        : formattedCountdown}
                  </span>
                </div>
              </div>
            </div>

            {/* Slim Marigold progress bar along bottom edge */}
            <div className="h-1 w-full bg-[#E8EFEE] pv-dark:bg-[#16302C]">
              <div
                className="h-full bg-[#F2A007] transition-all duration-500"
                style={{
                  width: `${
                    effectiveStep === 'expired' || effectiveStep === 'cancelled'
                      ? 0
                      : effectiveStep === 'paid'
                        ? 100
                        : timerProgressPct
                  }%`,
                }}
              />
            </div>
          </header>

          {/* 2. ORDER LINE — Small under header from the start, copyable (NEVER sessionId) */}
          {displayOrderId && (
            <div
              className="px-1.5 text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4] flex items-center justify-between gap-2"
              data-testid="checkout-order-id"
            >
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span>অর্ডার:</span>
                <span className="font-mono font-bold text-[#102422] pv-dark:text-[#F1F7F6] truncate">
                  {displayOrderId}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAutoRedirectCancelled(true);
                  setRedirectCountdown(null);
                  void triggerCopyWithToast('header-order-id', displayOrderId, 'Order ID কপি হয়েছে');
                }}
                data-testid="checkout-header-copy-order-btn"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#0F766E] pv-dark:text-[#2DD4BF] hover:bg-teal-50 pv-dark:hover:bg-[#132E2B] transition-colors shrink-0"
                aria-label="Order ID কপি করুন"
              >
                {copiedField === 'header-order-id' ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>কপি হয়েছে</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>কপি</span>
                  </>
                )}
              </button>
            </div>
          )}

          {pollWarning && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-50 pv-dark:bg-amber-950/50 border border-amber-200 pv-dark:border-amber-700/60 text-xs font-medium text-amber-900 pv-dark:text-amber-200">
              সংযোগ পুনরায় চেষ্টা করা হচ্ছে…
            </div>
          )}

          {/* ─── SELECTION PHASE: CATEGORY TABS + METHOD GRID + SELECTED PANEL ─── */}
          {isSelectionPhase && (
            <div className="space-y-3.5" data-testid="checkout-step-choose">
              {/* 3. CATEGORY TABS — ONLY when 2+ categories are enabled */}
              {showCategoryTabs && (
                <div
                  role="tablist"
                  aria-label="পেমেন্টের ধরন"
                  data-testid="checkout-category-tabs"
                  className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] p-1.5 shadow-2xs flex items-center gap-1 overflow-x-auto flex-nowrap"
                >
                  {enabledCategories.map((catKey) => {
                    const meta = PAYMENT_CATEGORY_TABS.find((t) => t.key === catKey)!;
                    const Icon = CATEGORY_TAB_ICONS[catKey];
                    const isActive = activeCategory === catKey;
                    return (
                      <button
                        key={catKey}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`checkout-category-tab-${catKey}`}
                        onClick={() => setActiveCategory(catKey)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all ${
                          isActive
                            ? 'bg-[#0F766E] text-white shadow-2xs'
                            : 'text-[#4B6360] pv-dark:text-[#C0D8D4] hover:bg-[#F2F6F5] pv-dark:hover:bg-[#142D2A] hover:text-[#102422] pv-dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{meta.labelBn}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 4. MOBILE BANKING CATEGORY */}
              {activeCategory === 'mobile_banking' && (
                <div className="space-y-3.5">
                  {enabledOptions.length === 0 ? (
                    <div
                      className="p-6 rounded-2xl bg-white pv-dark:bg-[#0E211F] border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-2xs text-center space-y-2"
                      data-testid="checkout-no-methods"
                    >
                      <div className="text-sm font-bold">কোনো সক্রিয় পেমেন্ট মাধ্যম পাওয়া যায়নি</div>
                      <p className="text-xs text-[#556B68] pv-dark:text-[#C0D8D4]">
                        এই স্টোরে এখনো কোনো মোবাইল ব্যাংকিং নম্বর চালু করা হয়নি।
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Method Logo Grid: 2-col on mobile, 4-col on desktop */}
                      <section
                        className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-2xs p-4 space-y-3"
                        data-testid="checkout-method-grid-card"
                      >
                        <h2 className="text-sm font-bold text-[#102422] pv-dark:text-[#EEF6F5]">
                          {isMethodLocked ? 'নির্ধারিত মাধ্যম' : 'পেমেন্টের মাধ্যম বেছে নিন'}
                        </h2>

                        <div
                          className={`grid gap-2.5 ${
                            enabledOptions.length === 1
                              ? 'grid-cols-1 max-w-[200px]'
                              : enabledOptions.length === 2
                                ? 'grid-cols-2'
                                : enabledOptions.length === 3
                                  ? 'grid-cols-2 sm:grid-cols-3'
                                  : 'grid-cols-2 sm:grid-cols-4'
                          }`}
                        >
                          {enabledOptions.map((option) => {
                            const brand = CHECKOUT_METHOD_BRANDS[option.method];
                            const isSelected = selectedMethod === option.method;
                            return (
                              <button
                                key={option.method}
                                type="button"
                                data-testid={`method-card-${option.method}`}
                                aria-pressed={isSelected}
                                onClick={() => handleSelectMethod(option.method)}
                                className={`group relative overflow-hidden rounded-2xl border-2 px-3 py-3.5 min-h-[92px] flex flex-col items-center justify-center gap-2 text-center transition-all focus:outline-none focus:ring-2 focus:ring-[#0F766E] ${
                                  isSelected
                                    ? 'border-[#0F766E] bg-[#F0FAF8] pv-dark:bg-[#122E2B] shadow-xs'
                                    : 'border-[#E2EAE8] pv-dark:border-[#1E3B37] bg-white pv-dark:bg-[#112624] hover:border-[#0F766E]/50 hover:bg-[#F7FBFA] pv-dark:hover:bg-[#15302D]'
                                }`}
                              >
                                {/* Brand colour top strip */}
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-x-0 top-0 h-1"
                                  style={{ backgroundColor: brand.primaryHex }}
                                />

                                {/* Selected check badge */}
                                {isSelected && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#0F766E] text-white flex items-center justify-center shadow-2xs"
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  </span>
                                )}

                                <PaymentLogo method={option.method} size="md" />
                                <span className="text-sm font-bold text-[#102422] pv-dark:text-[#EEF6F5] leading-tight">
                                  {brand.nameBn}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      {/* 5. SELECTED METHOD PANEL (below grid, animates in smoothly) */}
                      {activeOption && activeBrand && compactThreeSteps && (
                        <div
                          ref={methodPanelRef}
                          key={activeOption.method}
                          data-testid={`checkout-step-method-${activeOption.method}`}
                          className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-4 sm:p-5 space-y-4 animate-[fadeIn_180ms_ease-out]"
                        >
                          {/* 3 Numbered Circles */}
                          <ol
                            className="space-y-2.5"
                            data-testid="checkout-auto-steps"
                          >
                            {compactThreeSteps.map((stepText, idx) => (
                              <li key={idx} className="flex items-center gap-3">
                                <span className="w-6 h-6 rounded-full bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center shrink-0">
                                  {toBanglaDigits(idx + 1)}
                                </span>
                                <span className="text-sm font-semibold text-[#102422] pv-dark:text-[#EEF6F5] leading-snug">
                                  {stepText}
                                </span>
                              </li>
                            ))}
                          </ol>

                          {customInstructionLines.length > 0 && (
                            <div
                              className="rounded-xl bg-[#F4F8F7] pv-dark:bg-[#132B28] border border-[#DCE6E4] pv-dark:border-[#1F3E3A] px-3.5 py-2.5 text-xs text-[#39504D] pv-dark:text-[#D2E4E0] space-y-1 whitespace-pre-line"
                              data-testid="checkout-custom-instructions"
                            >
                              {customInstructionLines.map((line, i) => (
                                <div key={i}>{line}</div>
                              ))}
                            </div>
                          )}

                          {/* Receiving Number Box + Large Copy Button */}
                          <div className="rounded-2xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#556B68] pv-dark:text-[#C0D8D4]">
                              <span>
                                {activeBrand.nameBn} ({formatAccountTypeLabel(activeOption.type)}) নম্বর
                              </span>
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: activeBrand.primaryHex }}
                                aria-hidden="true"
                              />
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div
                                className="text-2xl font-bold font-mono tracking-wider text-[#102422] pv-dark:text-white select-all"
                                data-testid="checkout-receiver-number"
                              >
                                {activeOption.number}
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  void triggerCopyWithToast(
                                    'number',
                                    activeOption.number,
                                    'নম্বর কপি হয়েছে'
                                  )
                                }
                                data-testid="checkout-copy-number"
                                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5E58] text-white text-sm font-bold shadow-2xs transition-colors shrink-0"
                              >
                                {copiedField === 'number' ? (
                                  <>
                                    <Check className="w-4 h-4 shrink-0" />
                                    <span>কপি হয়েছে</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-4 h-4 shrink-0" />
                                    <span>নম্বর কপি করুন</span>
                                  </>
                                )}
                              </button>
                            </div>

                            {/* Payable Amount Row + Copy Button */}
                            <div className="pt-3 border-t border-[#E2ECEA] pv-dark:border-[#1D3B37] flex items-center justify-between gap-3">
                              <div>
                                <div className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                                  পাঠানোর পরিমাণ
                                </div>
                                <div className="text-lg font-extrabold text-[#102422] pv-dark:text-white tabular-nums">
                                  {formattedAmount}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  void triggerCopyWithToast(
                                    'amount',
                                    copyableAmount,
                                    'পরিমাণ কপি হয়েছে'
                                  )
                                }
                                data-testid="checkout-copy-amount"
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#C8DAD7] pv-dark:border-[#264D48] bg-white pv-dark:bg-[#0E211F] hover:bg-[#F0FAF8] pv-dark:hover:bg-[#173632] text-xs font-bold text-[#0F766E] pv-dark:text-[#2DD4BF] transition-colors shrink-0"
                              >
                                {copiedField === 'amount' ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                    <span>কপি হয়েছে</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 shrink-0" />
                                    <span>পরিমাণ কপি</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          {/* TrxID Input + Verify Primary Button */}
                          <form onSubmit={handleSubmitVerify} noValidate className="space-y-3.5">
                            <div className="space-y-1.5">
                              <label
                                htmlFor="checkout-trx-id"
                                className="block text-sm font-bold text-[#102422] pv-dark:text-[#EEF6F5]"
                              >
                                Transaction ID (TrxID) <span className="text-rose-600 pv-dark:text-rose-300">*</span>
                              </label>
                              <input
                                id="checkout-trx-id"
                                type="text"
                                value={trxIdInput}
                                onChange={(e) => {
                                  setTrxIdInput(e.target.value.toUpperCase());
                                  if (trxError) setTrxError(null);
                                }}
                                autoCapitalize="characters"
                                autoCorrect="off"
                                spellCheck={false}
                                placeholder="যেমন: 8N7A6B5C4D"
                                data-testid="input-trx-id"
                                className={`w-full h-[52px] min-h-[52px] px-4 rounded-xl border text-base font-mono font-bold uppercase tracking-wider text-[#102422] pv-dark:text-white placeholder:text-[#64748B] pv-dark:placeholder:text-[#9BBDB7] focus:outline-none focus:ring-2 ${
                                  trxError
                                    ? 'border-rose-400 bg-rose-50/40 pv-dark:bg-rose-950/30 focus:ring-rose-500'
                                    : 'border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#0A1918] focus:ring-[#0F766E] focus:border-[#0F766E]'
                                }`}
                              />
                              {trxError && (
                                <p className="text-xs font-semibold text-rose-600 pv-dark:text-rose-300">
                                  {trxError}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              <label
                                htmlFor="checkout-sender-phone"
                                className="block text-xs font-semibold text-[#4B6360] pv-dark:text-[#C0D8D4]"
                              >
                                যে নম্বর থেকে পাঠিয়েছেন (ঐচ্ছিক)
                              </label>
                              <input
                                id="checkout-sender-phone"
                                type="tel"
                                inputMode="tel"
                                value={senderInput}
                                onChange={(e) => {
                                  setSenderInput(e.target.value);
                                  if (senderError) setSenderError(null);
                                }}
                                placeholder="01XXXXXXXXX"
                                data-testid="input-sender-phone"
                                className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl border text-sm font-mono text-[#102422] pv-dark:text-white placeholder:text-[#64748B] pv-dark:placeholder:text-[#9BBDB7] focus:outline-none focus:ring-2 ${
                                  senderError
                                    ? 'border-rose-400 bg-rose-50/40 pv-dark:bg-rose-950/30 focus:ring-rose-500'
                                    : 'border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#0A1918] focus:ring-[#0F766E] focus:border-[#0F766E]'
                                }`}
                              />
                              {senderError && (
                                <p className="text-xs font-semibold text-rose-600 pv-dark:text-rose-300">
                                  {senderError}
                                </p>
                              )}
                            </div>

                            <button
                              type="submit"
                              disabled={submitting}
                              data-testid="checkout-verify-btn"
                              className="w-full h-[52px] min-h-[52px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0B5E58] text-white text-base font-bold shadow-xs transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                            >
                              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                              <span>ভেরিফাই করুন</span>
                            </button>
                          </form>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* BANK CATEGORY (rendered ONLY when store enabled Bank) */}
              {activeCategory === 'bank' && (
                <section
                  className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-2xs p-4 sm:p-5 space-y-4"
                  data-testid="checkout-category-panel-bank"
                >
                  <h2 className="text-base font-bold text-[#102422] pv-dark:text-[#F1F7F6]">ব্যাংক ট্রান্সফার</h2>

                  {!hasBankConfigured ? (
                    <p className="text-sm text-[#556B68] pv-dark:text-[#C0D8D4]">
                      এই স্টোরের ব্যাংক অ্যাকাউন্টের তথ্য এখনো যুক্ত করা হয়নি।
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {storeBankDetails.bankName && (
                          <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-3.5 py-2.5">
                            <dt className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              ব্যাংকের নাম
                            </dt>
                            <dd className="mt-0.5 text-sm font-bold break-words">
                              {storeBankDetails.bankName}
                            </dd>
                          </div>
                        )}
                        {storeBankDetails.accountName && (
                          <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-3.5 py-2.5">
                            <dt className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              অ্যাকাউন্টের নাম
                            </dt>
                            <dd className="mt-0.5 text-sm font-bold break-words">
                              {storeBankDetails.accountName}
                            </dd>
                          </div>
                        )}
                        {storeBankDetails.branch && (
                          <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-3.5 py-2.5">
                            <dt className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              শাখা
                            </dt>
                            <dd className="mt-0.5 text-sm font-bold break-words">
                              {storeBankDetails.branch}
                            </dd>
                          </div>
                        )}
                        {storeBankDetails.routingNumber && (
                          <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-3.5 py-2.5">
                            <dt className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              রাউটিং নম্বর
                            </dt>
                            <dd className="mt-0.5 text-sm font-bold font-mono select-all break-all">
                              {storeBankDetails.routingNumber}
                            </dd>
                          </div>
                        )}
                      </dl>

                      {storeBankDetails.accountNumber && (
                        <div className="rounded-2xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              অ্যাকাউন্ট নম্বর
                            </div>
                            <div className="mt-0.5 text-xl font-bold font-mono tracking-wide select-all">
                              {storeBankDetails.accountNumber}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void triggerCopyWithToast(
                                'bank-account',
                                storeBankDetails.accountNumber,
                                'অ্যাকাউন্ট নম্বর কপি হয়েছে'
                              )
                            }
                            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5E58] text-white text-sm font-bold shrink-0 transition-colors"
                          >
                            {copiedField === 'bank-account' ? (
                              <>
                                <Check className="w-4 h-4" />
                                <span>কপি হয়েছে</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-4 h-4" />
                                <span>নম্বর কপি করুন</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                            পাঠানোর পরিমাণ
                          </div>
                          <div className="text-lg font-extrabold tabular-nums">
                            {formattedAmount}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void triggerCopyWithToast(
                              'bank-amount',
                              copyableAmount,
                              'পরিমাণ কপি হয়েছে'
                            )
                          }
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#C8DAD7] pv-dark:border-[#264D48] bg-white pv-dark:bg-[#0E211F] text-xs font-bold text-[#0F766E] pv-dark:text-[#2DD4BF]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>পরিমাণ কপি</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* BANGLA QR CATEGORY (rendered ONLY when store enabled Bangla QR) */}
              {activeCategory === 'bangla_qr' && (
                <section
                  className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-2xs p-4 sm:p-5 space-y-4 text-center"
                  data-testid="checkout-category-panel-bangla-qr"
                >
                  <h2 className="text-base font-bold text-[#102422] pv-dark:text-[#F1F7F6]">বাংলা QR স্ক্যান করুন</h2>

                  {!hasQrConfigured ? (
                    <p className="text-sm text-[#556B68] pv-dark:text-[#C0D8D4]">
                      এই স্টোরের বাংলা QR কোড এখনো যুক্ত করা হয়নি।
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {storeBanglaQr.qrImageDataUrl && (
                        <div className="inline-flex p-3 rounded-2xl bg-white border border-[#DCE6E4] shadow-2xs">
                          <img
                            src={storeBanglaQr.qrImageDataUrl}
                            alt="বাংলা QR"
                            className="w-52 h-52 sm:w-56 sm:h-56 object-contain"
                          />
                        </div>
                      )}

                      {storeBanglaQr.merchantId && (
                        <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-4 py-3 flex items-center justify-between gap-3 text-left">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                              মার্চেন্ট আইডি
                            </div>
                            <div className="font-mono text-sm font-bold truncate select-all">
                              {storeBanglaQr.merchantId}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void triggerCopyWithToast(
                                'qr-merchant-id',
                                storeBanglaQr.merchantId,
                                'মার্চেন্ট আইডি কপি হয়েছে'
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>কপি</span>
                          </button>
                        </div>
                      )}

                      <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-4 py-3 flex items-center justify-between gap-3 text-left">
                        <div>
                          <div className="text-xs font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                            পরিশোধের পরিমাণ
                          </div>
                          <div className="text-lg font-extrabold tabular-nums">
                            {formattedAmount}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void triggerCopyWithToast(
                              'qr-amount',
                              copyableAmount,
                              'পরিমাণ কপি হয়েছে'
                            )
                          }
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#C8DAD7] pv-dark:border-[#264D48] bg-white pv-dark:bg-[#0E211F] text-xs font-bold text-[#0F766E] pv-dark:text-[#2DD4BF]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>পরিমাণ কপি</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* CARD CATEGORY (rendered ONLY when merchant explicitly enabled Card) */}
              {activeCategory === 'card' && (
                <section
                  className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-2xs p-6 text-center space-y-3"
                  data-testid="checkout-category-panel-card"
                >
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F0FAF8] pv-dark:bg-[#132E2B] text-[#0F766E] pv-dark:text-[#2DD4BF] flex items-center justify-center">
                    <CreditCard className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-bold text-[#102422] pv-dark:text-[#F1F7F6]">কার্ড পেমেন্ট</h2>
                  <p className="text-sm text-[#556B68] pv-dark:text-[#C0D8D4]">
                    এই স্টোরে কার্ড পেমেন্ট গেটওয়ে এখনো যুক্ত করা হয়নি।
                  </p>
                </section>
              )}

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => void handleCancelReturn()}
                  disabled={busyAction !== null}
                  data-testid="checkout-cancel-link"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#556B68] pv-dark:text-[#C0D8D4] hover:text-[#102422] pv-dark:hover:text-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {busyAction === 'cancel_return' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{BUTTON_WAITING_LABEL_BN}</span>
                    </>
                  ) : (
                    <span>বাতিল করে দোকানে ফিরুন</span>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ─── VERIFYING STATE (Prompt 19 countdown + progress bar) ─── */}
          {effectiveStep === 'verifying' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 sm:p-7 text-center space-y-5"
              data-testid="checkout-step-verifying"
            >
              <div className="w-16 h-16 mx-auto rounded-full bg-teal-50 pv-dark:bg-[#132F2C] border-2 border-[#0F766E] pv-dark:border-[#2DD4BF] text-[#0F766E] pv-dark:text-[#2DD4BF] flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]">যাচাই করা হচ্ছে…</h2>
                <p className="text-xs sm:text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed">
                  অনুগ্রহ করে এই পেজটি বন্ধ করবেন না। নিশ্চিত হলে সাথে সাথেই ফলাফল দেখানো হবে।
                </p>
              </div>

              <div className="space-y-1.5 text-left" data-testid="checkout-verifying-progress">
                <div className="flex items-center justify-between text-xs text-[#4F6360] pv-dark:text-[#C0D8D4]">
                  <span>পেমেন্ট মিলিয়ে দেখা হচ্ছে</span>
                  <span className="font-bold text-[#0F766E] pv-dark:text-[#2DD4BF] tabular-nums">
                    {verifyProgress.remainingSeconds > 0
                      ? `বাকি ${toBanglaDigits(verifyProgress.remainingSeconds)} সেকেন্ড`
                      : 'প্রায় শেষ…'}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#E5EEEC] pv-dark:bg-[#16312E] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F766E] pv-dark:bg-[#2DD4BF] transition-all duration-500"
                    style={{ width: `${Math.max(4, verifyProgress.progressPct)}%` }}
                  />
                </div>
              </div>

              {(activeBrand || submittedTrxId) && (
                <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-3.5 text-xs space-y-2">
                  {activeBrand && activeOption && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4]">মাধ্যম</span>
                      <span className="inline-flex items-center gap-2 font-bold">
                        <PaymentLogo method={activeOption.method} size="sm" />
                        <span>{activeBrand.nameBn}</span>
                      </span>
                    </div>
                  )}
                  {submittedTrxId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4]">Transaction ID</span>
                      <span className="font-mono font-bold">{submittedTrxId}</span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={handleEditTrxId}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-[#0F766E] pv-dark:text-[#2DD4BF] hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  TrxID বদলান
                </button>
              </div>
            </section>
          )}

          {/* ─── NOT FOUND AFTER claimWaitSeconds (10s background poll continues) ─── */}
          {effectiveStep === 'not_found' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 text-center space-y-5"
              data-testid="checkout-step-not-found"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-100 pv-dark:bg-amber-950/60 text-amber-700 pv-dark:text-amber-300 flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]">এখনো পেমেন্ট পাওয়া যায়নি</h2>
                <p className="text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed">
                  এখনো পেমেন্ট পাওয়া যায়নি। TrxID ঠিক আছে কিনা দেখুন, টাকা পাঠানো হয়ে থাকলে আরেকটু অপেক্ষা করে আবার যাচাই করুন।
                </p>
              </div>

              {(activeBrand || submittedTrxId) && (
                <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-3.5 text-xs space-y-2">
                  {activeBrand && activeOption && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4]">মাধ্যম</span>
                      <span className="inline-flex items-center gap-2 font-bold">
                        <PaymentLogo method={activeOption.method} size="sm" />
                        <span>{activeBrand.nameBn}</span>
                      </span>
                    </div>
                  )}
                  {submittedTrxId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4]">Transaction ID</span>
                      <span className="font-mono font-bold">{submittedTrxId}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleResumePolling()}
                  data-testid="checkout-reverify-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {busyAction === 'reverify' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{BUTTON_WAITING_LABEL_BN}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>আবার যাচাই করুন</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleEditTrxId}
                  data-testid="checkout-edit-trx-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl border border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#132A27] text-[#102422] pv-dark:text-[#EEF6F5] text-sm font-bold hover:bg-[#F5F9F8] pv-dark:hover:bg-[#193531] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>TrxID বদলান</span>
                </button>
              </div>
            </section>
          )}

          {/* ─── NETWORK / HTTP ERROR DURING CLAIM OR STATUS ─── */}
          {effectiveStep === 'network_error' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 text-center space-y-5"
              data-testid="checkout-step-network-error"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 pv-dark:bg-rose-950/60 text-rose-600 pv-dark:text-rose-300 flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]">যাচাই সম্পন্ন করা যায়নি</h2>
                <p className="text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed">
                  {sanitizeBuyerFacingErrorBn(
                    claimNetworkError,
                    'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
                  )}
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleRetryAfterNetworkError()}
                  data-testid="checkout-network-retry-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {busyAction === 'retry_network' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{BUTTON_WAITING_LABEL_BN}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>আবার চেষ্টা করুন</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleEditTrxId}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl border border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#132A27] text-[#102422] pv-dark:text-[#EEF6F5] text-sm font-bold hover:bg-[#F5F9F8] pv-dark:hover:bg-[#193531] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>TrxID বদলান</span>
                </button>
                {renderReturnExit({
                  status: 'failed',
                  target: failedReturnTarget,
                  label: 'দোকানে ফিরুন',
                  variant: 'secondary',
                  testId: 'checkout-network-return-btn',
                })}
              </div>
            </section>
          )}

          {/* ─── PAID SUCCESS STATE (5s progress countdown + downloadable PNG slip) ─── */}
          {effectiveStep === 'paid' && (() => {
            const paidMethodKey =
              sessionData?.method ?? activeOption?.method ?? selectedMethod ?? null;
            const paidBrand = paidMethodKey ? CHECKOUT_METHOD_BRANDS[paidMethodKey] : null;
            const paidTimestampMs = sessionData?.paidAt ?? paidObservedAtMs;
            const paidTimeLabelBn = paidTimestampMs ? formatBanglaDateTime(paidTimestampMs) : null;
            const rawPaidSender =
              sessionData?.sender ||
              senderInput.trim() ||
              (isPreview && previewConfig?.initialStep === 'paid' ? '01712345678' : '');
            const maskedPaidSender = maskSenderPhone(rawPaidSender);
            const countdownProgressPct =
              redirectCountdown !== null && successRedirectDelaySeconds > 0
                ? Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round((redirectCountdown / successRedirectDelaySeconds) * 100)
                    )
                  )
                : 0;

            const handleSlipAction = async (mode: 'download' | 'share') => {
              if (slipAction !== null) return;
              // Pause auto-redirect immediately so downloading/sharing the slip is never interrupted
              setAutoRedirectCancelled(true);
              setRedirectCountdown(null);
              setSlipError(null);
              setSlipAction(mode);
              try {
                const slipData = buildPaymentSlipData({
                  storeName,
                  displayOrderId: previewConfig
                    ? previewConfig.displayOrderId
                    : sessionData?.displayOrderId,
                  orderId: previewConfig ? previewConfig.orderId : sessionData?.orderId,
                  sessionId,
                  payablePaisa,
                  method: paidMethodKey,
                  trxId: displayPaidTrxId,
                  sender: rawPaidSender || null,
                  paidAtMs: paidTimestampMs,
                  isTest: isTestSession,
                });
                const res = await downloadOrSharePaymentSlip(slipData, mode);
                if (res.outcome === 'shared') {
                  setCopyToast('পেমেন্ট স্লিপ শেয়ার হয়েছে');
                } else if (res.outcome === 'downloaded') {
                  setCopyToast('পেমেন্ট স্লিপ ডাউনলোড হয়েছে');
                }
                if (res.outcome !== 'cancelled') {
                  if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                  toastTimerRef.current = window.setTimeout(() => setCopyToast(null), 2400);
                }
              } catch {
                setSlipError('পেমেন্ট স্লিপ তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
              } finally {
                setSlipAction(null);
              }
            };

            return (
              <section
                className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 sm:p-7 text-center space-y-5"
                data-testid="checkout-step-paid"
              >
                {/* Animated Check Icon */}
                <div className="relative w-18 h-18 mx-auto flex items-center justify-center">
                  <span
                    className="absolute inset-0 rounded-full bg-[#0F766E]/15 pv-dark:bg-[#2DD4BF]/15 animate-ping"
                    style={{ animationDuration: '2.2s', animationIterationCount: 2 }}
                    aria-hidden="true"
                  />
                  <div className="relative w-16 h-16 rounded-full bg-[#0F766E] text-white flex items-center justify-center shadow-sm">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  {isTestSession && (
                    <div className="flex justify-center pb-1">
                      <span
                        className="inline-flex items-center px-3 py-1 rounded-md bg-amber-100 pv-dark:bg-amber-950/60 text-amber-800 pv-dark:text-amber-200 border border-amber-300 pv-dark:border-amber-700/60 text-xs font-extrabold tracking-wide"
                        data-testid="checkout-paid-test-badge"
                      >
                        {sessionData?.testResult === 'verified_simulated' || sessionData?.simulated
                          ? 'TEST · সিমুলেশনে যাচাই হয়েছে'
                          : 'TEST · টেস্ট যাচাই'}
                      </span>
                    </div>
                  )}
                  <h2 className="text-xl font-bold text-[#102422] pv-dark:text-[#F1F7F6]" data-testid="checkout-paid-heading">
                    পেমেন্ট সফল হয়েছে
                  </h2>
                  <p className="text-sm font-semibold text-[#3C5450] pv-dark:text-[#CCE0DC]">
                    {storeName}
                  </p>
                </div>

                {/* Payment Details Card */}
                <div
                  className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-4 divide-y divide-[#E4EDEB] pv-dark:divide-[#1B3834] text-sm text-left"
                  data-testid="checkout-paid-details-card"
                >
                  {displayOrderId && (
                    <div className="pb-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[#556B68] pv-dark:text-[#C0D8D4]">
                          Order ID
                        </div>
                        <div
                          className="font-mono text-base font-extrabold text-[#102422] pv-dark:text-white tracking-tight truncate"
                          data-testid="checkout-paid-order-id"
                        >
                          {displayOrderId}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAutoRedirectCancelled(true);
                          setRedirectCountdown(null);
                          void triggerCopyWithToast('paid-order-id', displayOrderId, 'Order ID কপি হয়েছে');
                        }}
                        data-testid="checkout-copy-order-id-btn"
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-white pv-dark:bg-[#0E211F] border border-[#CBDAD7] pv-dark:border-[#244743] text-xs font-bold text-[#0F766E] pv-dark:text-[#2DD4BF] hover:bg-teal-50 pv-dark:hover:bg-[#16332F] transition-colors shrink-0"
                      >
                        {copiedField === 'paid-order-id' ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>কপি হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>কপি</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[#556B68] pv-dark:text-[#C0D8D4] text-xs">পরিশোধিত পরিমাণ</span>
                    <span className="font-extrabold text-[#0F766E] pv-dark:text-[#2DD4BF] tabular-nums">
                      {formattedAmount}
                    </span>
                  </div>

                  {paidBrand && paidMethodKey && (
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4] text-xs">মাধ্যম</span>
                      <span className="inline-flex items-center gap-2 font-bold">
                        <PaymentLogo method={paidMethodKey} size="sm" />
                        <span>{paidBrand.nameBn}</span>
                      </span>
                    </div>
                  )}

                  {displayPaidTrxId && (
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4] text-xs shrink-0">
                        Transaction ID
                      </span>
                      <div className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          className="font-mono font-bold text-[#102422] pv-dark:text-white truncate"
                          data-testid="checkout-paid-trx-id"
                        >
                          {displayPaidTrxId}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAutoRedirectCancelled(true);
                            setRedirectCountdown(null);
                            void triggerCopyWithToast(
                              'paid-trx-id',
                              displayPaidTrxId,
                              'Transaction ID কপি হয়েছে'
                            );
                          }}
                          data-testid="checkout-copy-trx-id-btn"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white pv-dark:bg-[#0E211F] border border-[#CBDAD7] pv-dark:border-[#244743] text-[11px] font-bold text-[#0F766E] pv-dark:text-[#2DD4BF] hover:bg-teal-50 pv-dark:hover:bg-[#16332F] transition-colors shrink-0"
                          aria-label="Transaction ID কপি করুন"
                        >
                          {copiedField === 'paid-trx-id' ? (
                            <>
                              <Check className="w-3 h-3 shrink-0" />
                              <span>কপি হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 shrink-0" />
                              <span>কপি</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {paidTimeLabelBn && (
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4] text-xs">পেমেন্টের সময়</span>
                      <span
                        className="text-xs font-semibold text-[#102422] pv-dark:text-[#EEF6F5] tabular-nums text-right"
                        data-testid="checkout-paid-time"
                      >
                        {paidTimeLabelBn}
                      </span>
                    </div>
                  )}

                  {maskedPaidSender && (
                    <div className="pt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#556B68] pv-dark:text-[#C0D8D4] text-xs">প্রেরক নম্বর</span>
                      <span
                        className="font-mono text-xs font-bold text-[#102422] pv-dark:text-[#EEF6F5]"
                        data-testid="checkout-paid-sender"
                      >
                        {maskedPaidSender}
                      </span>
                    </div>
                  )}
                </div>

                {/* Payment Slip Download & Share Actions */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={slipAction !== null}
                    onClick={() => void handleSlipAction('download')}
                    data-testid="checkout-download-slip-btn"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl border border-[#0F766E]/30 pv-dark:border-[#2DD4BF]/30 bg-teal-50/70 pv-dark:bg-[#122D2A] text-[#0F766E] pv-dark:text-[#2DD4BF] text-sm font-bold hover:bg-teal-100/70 pv-dark:hover:bg-[#173935] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    {slipAction === 'download' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>{BUTTON_WAITING_LABEL_BN}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" />
                        <span>পেমেন্ট স্লিপ ডাউনলোড করুন</span>
                      </>
                    )}
                  </button>

                  {canShareSlip && (
                    <button
                      type="button"
                      disabled={slipAction !== null}
                      onClick={() => void handleSlipAction('share')}
                      data-testid="checkout-share-slip-btn"
                      className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl border border-[#CBDAD7] pv-dark:border-[#244743] bg-white pv-dark:bg-[#132A27] text-[#102422] pv-dark:text-[#EEF6F5] text-sm font-bold hover:bg-[#F5F9F8] pv-dark:hover:bg-[#193531] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    >
                      {slipAction === 'share' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>{BUTTON_WAITING_LABEL_BN}</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-4 h-4 shrink-0" />
                          <span>স্লিপ শেয়ার করুন</span>
                        </>
                      )}
                    </button>
                  )}

                  {slipError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-rose-700 pv-dark:text-rose-300"
                    >
                      {slipError}
                    </p>
                  )}
                </div>

                {/* Configurable Auto-Redirect Countdown + Progress Bar + Immediate Return */}
                <div className="space-y-3 pt-1">
                  {redirectCountdown !== null && redirectCountdown > 0 && autoRedirectTarget && (
                    <div className="space-y-1.5" data-testid="checkout-paid-redirect-countdown">
                      <p className="text-xs font-semibold text-[#0F766E] pv-dark:text-[#2DD4BF]">
                        {toBanglaDigits(redirectCountdown)} সেকেন্ডের মধ্যে দোকানে ফিরে যাচ্ছেন…
                      </p>
                      <div className="w-full h-1.5 rounded-full bg-[#E5EEEC] pv-dark:bg-[#16312E] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F766E] pv-dark:bg-[#2DD4BF] transition-all duration-1000 ease-linear"
                          style={{ width: `${countdownProgressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {renderReturnExit({
                    status: 'paid',
                    target: paidReturnTarget,
                    label: 'এখনই দোকানে ফিরুন',
                    variant: 'primary',
                    testId: 'checkout-return-now-btn',
                    showTrailingArrow: true,
                    hideNoneGuidance: true,
                  })}
                </div>
              </section>
            );
          })()}

          {/* ─── FAILED STATE (amount_mismatch / trxid_used / generic) ─── */}
          {effectiveStep === 'failed' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 space-y-5"
              data-testid="checkout-step-failed"
            >
              <div className="text-center space-y-2.5">
                <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 pv-dark:bg-rose-950/60 text-rose-600 pv-dark:text-rose-300 flex items-center justify-center">
                  <XCircle className="w-8 h-8" />
                </div>
                <h2 className="text-lg font-bold text-[#102422] pv-dark:text-[#F1F7F6]" data-testid="checkout-failure-headline">
                  {failureHeadlineBn}
                </h2>
              </div>

              {submittedTrxId && (
                <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#556B68] pv-dark:text-[#C0D8D4]">Transaction ID</span>
                  <span className="font-mono font-bold">{submittedTrxId}</span>
                </div>
              )}

              <div className="rounded-xl bg-[#F5F9F8] pv-dark:bg-[#122926] border border-[#DCE6E4] pv-dark:border-[#1F3F3B] p-4 space-y-2">
                <div className="text-xs font-bold">সম্ভাব্য কারণসমূহ:</div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#39504D] pv-dark:text-[#D2E4E0] list-disc pl-4">
                  {failureInfo.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              {redirectCountdown !== null && redirectCountdown > 0 && autoRedirectTarget && (
                <div className="space-y-1.5 text-center" data-testid="checkout-failed-redirect-countdown">
                  <p className="text-xs font-semibold text-rose-700 pv-dark:text-rose-300">
                    {toBanglaDigits(redirectCountdown)} সেকেন্ডে দোকানে ফিরে যাবেন…
                  </p>
                  <div className="w-full h-1.5 rounded-full bg-rose-100 pv-dark:bg-rose-950/60 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-600 pv-dark:bg-rose-400 transition-all duration-1000 ease-linear"
                      style={{
                        width: `${
                          cancelRedirectDelaySeconds > 0
                            ? Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round((redirectCountdown / cancelRedirectDelaySeconds) * 100)
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleEditTrxId}
                  data-testid="checkout-retry-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>TrxID বদলান ও আবার চেষ্টা করুন</span>
                </button>

                {renderReturnExit({
                  status: 'failed',
                  target: failedReturnTarget,
                  label: 'দোকানে ফিরুন',
                  variant: 'secondary',
                  testId: 'checkout-failed-return-btn',
                })}
              </div>
            </section>
          )}

          {/* ─── EXPIRED STATE ─── */}
          {effectiveStep === 'expired' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 sm:p-7 text-center space-y-5"
              data-testid="checkout-step-expired"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-100 pv-dark:bg-amber-950/60 text-amber-700 pv-dark:text-amber-300 flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-[#102422] pv-dark:text-[#F1F7F6]">সময় শেষ হয়ে গেছে</h2>
                <p className="text-sm text-[#4F6360] pv-dark:text-[#C0D8D4] leading-relaxed">
                  এই পেমেন্ট সেশনের নির্ধারিত সময় শেষ হয়ে গেছে। নিরাপদ পেমেন্টের জন্য অনুগ্রহ করে দোকানে ফিরে নতুন করে অর্ডার করুন।
                </p>
              </div>
              {redirectCountdown !== null && redirectCountdown > 0 && autoRedirectTarget && (
                <div className="space-y-1.5" data-testid="checkout-expired-redirect-countdown">
                  <p className="text-xs font-semibold text-amber-700 pv-dark:text-amber-300">
                    {toBanglaDigits(redirectCountdown)} সেকেন্ডে দোকানে ফিরে যাবেন…
                  </p>
                  <div className="w-full h-1.5 rounded-full bg-amber-100 pv-dark:bg-amber-950/60 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-600 pv-dark:bg-amber-400 transition-all duration-1000 ease-linear"
                      style={{
                        width: `${
                          cancelRedirectDelaySeconds > 0
                            ? Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round((redirectCountdown / cancelRedirectDelaySeconds) * 100)
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
              <div>
                {renderReturnExit({
                  status: 'expired',
                  target: expiredReturnTarget,
                  label: 'দোকানে ফিরুন',
                  variant: 'primary',
                  testId: 'checkout-expired-return-btn',
                })}
              </div>
            </section>
          )}

          {/* ─── CANCELLED STATE ─── */}
          {effectiveStep === 'cancelled' && (
            <section
              className="bg-white pv-dark:bg-[#0E211F] rounded-2xl border border-[#DCE6E4] pv-dark:border-[#1D3A36] shadow-sm p-6 sm:p-7 text-center space-y-5"
              data-testid="checkout-step-cancelled"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 pv-dark:bg-rose-950/60 text-rose-600 pv-dark:text-rose-300 flex items-center justify-center">
                <XCircle className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-[#102422] pv-dark:text-[#F1F7F6]">পেমেন্ট বাতিল করা হয়েছে</h2>
                <p className="text-sm text-[#4F6360] pv-dark:text-[#C0D8D4]">
                  আপনার কোনো টাকা কাটা হয়নি। প্রয়োজনে দোকানে ফিরে আবার চেষ্টা করতে পারেন।
                </p>
              </div>
              {redirectCountdown !== null && redirectCountdown > 0 && autoRedirectTarget && (
                <div className="space-y-1.5" data-testid="checkout-cancelled-redirect-countdown">
                  <p className="text-xs font-semibold text-[#0F766E] pv-dark:text-[#2DD4BF]">
                    {toBanglaDigits(redirectCountdown)} সেকেন্ডে দোকানে ফিরে যাবেন…
                  </p>
                  <div className="w-full h-1.5 rounded-full bg-[#E5EEEC] pv-dark:bg-[#16312E] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E] pv-dark:bg-[#2DD4BF] transition-all duration-1000 ease-linear"
                      style={{
                        width: `${
                          cancelRedirectDelaySeconds > 0
                            ? Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round((redirectCountdown / cancelRedirectDelaySeconds) * 100)
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
              <div>
                {renderReturnExit({
                  status: 'cancelled',
                  target: cancelledReturnTarget,
                  label: 'দোকানে ফিরুন',
                  variant: 'primary',
                  testId: 'checkout-cancelled-return-btn',
                  showTrailingArrow: true,
                })}
              </div>
            </section>
          )}
        </div>

        {/* 7. FOOTER TRUST LINE — Lock icon + নিরাপদ পেমেন্ট • PayVerify + Store Name */}
        <footer className="mt-6 pb-2 text-center" data-testid="checkout-trust-footer">
          <span className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#5B706D] pv-dark:text-[#B4CEC9]">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              নিরাপদ পেমেন্ট • PayVerify{storeName ? ` • ${storeName}` : ''}
            </span>
          </span>
        </footer>
      </div>

      {/* Floating Copy Toast */}
      {copyToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="checkout-copy-toast"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#102422] pv-dark:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold shadow-lg"
        >
          <Check className="w-4 h-4 text-emerald-400 pv-dark:text-white shrink-0" />
          <span>{copyToast}</span>
        </div>
      )}
    </div>
  );
};
