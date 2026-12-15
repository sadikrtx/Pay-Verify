import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FlaskConical,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  cancelSessionPublic,
  fetchSessionStatus,
  resolvePublicRedirectFallbacks,
  resolvePublicWorkerBaseUrl,
  selectSessionMethod,
  submitSessionVerification,
} from '../lib/workerClient';
import { formatCountdown, parseTimestampMs } from '../lib/money';
import {
  buildActionHeadlineBn,
  buildActionStepsBn,
  buildMerchantReturnUrl,
  buildTrxIdHintBn,
  CHECKOUT_METHOD_BRANDS,
  CLAIM_ACTIVE_POLL_INTERVAL_MS,
  CLAIM_BACKGROUND_POLL_INTERVAL_MS,
  CLAIM_WAIT_TIMEOUT_MS,
  computeSessionTimerProgress,
  formatAccountTypeLabel,
  formatBanglaTaka,
  formatClaimFailureHeadlineBn,
  formatCopyableAmount,
  formatStoreWebsiteDisplay,
  mapFailureReasonBn,
  normalizePaymentActionType,
  PAID_REDIRECT_DELAY_SECONDS,
  parseCustomInstructionLines,
  PAYMENT_ACTION_LABELS_BN,
  resolveClaimPollOutcome,
  resolveSessionCheckoutOptions,
  toBanglaDigits,
  validateSenderPhone,
  validateStoreWebsiteUrl,
  validateTrxId,
  type CheckoutMethodOption,
  type MerchantReturnStatus,
} from '../lib/checkoutFlow';
import type { WalletMethod, WorkerSessionStatusResponse } from '../types/payment';
import { STORE_CLOSED_HOSTED_PAGE_MSG_BN } from '../lib/storeSuspension';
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
  payablePaisa?: number;
  sessionMinutes?: number;
  storeSuspended?: boolean;
  storeInactive?: boolean;
  methods: CheckoutMethodOption[];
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

type CheckoutStep =
  | 'choose'
  | 'method'
  | 'verifying'
  | 'not_found'
  | 'network_error'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled';

const METHOD_UI_ACCENTS: Record<
  WalletMethod,
  {
    cardHoverBorder: string;
    cardFocusRing: string;
    cardHoverBg: string;
    cardChevronHover: string;
    cardAccentBar: string;
    badgePill: string;
    copyBtn: string;
    copyCheck: string;
    textAccent: string;
    inputFocusRing: string;
    verifyBtn: string;
  }
> = {
  bkash: {
    cardHoverBorder: 'hover:border-[#E2136E]',
    cardFocusRing: 'focus:ring-[#E2136E]',
    cardHoverBg: 'hover:bg-[#FFF1F7]/60',
    cardChevronHover: 'group-hover:text-[#E2136E]',
    cardAccentBar: 'bg-[#E2136E]',
    badgePill: 'bg-[#FFF1F7] border-[#F8BBD6] text-[#B80D58]',
    copyBtn: 'border-[#E2136E] text-[#E2136E] hover:bg-[#FFF1F7]',
    copyCheck: 'text-[#E2136E]',
    textAccent: 'text-[#E2136E]',
    inputFocusRing: 'focus:ring-[#E2136E]',
    verifyBtn: 'bg-[#E2136E] hover:bg-[#B80D58]',
  },
  nagad: {
    cardHoverBorder: 'hover:border-[#E04F16]',
    cardFocusRing: 'focus:ring-[#E04F16]',
    cardHoverBg: 'hover:bg-[#FFF5F0]/60',
    cardChevronHover: 'group-hover:text-[#E04F16]',
    cardAccentBar: 'bg-[#E04F16]',
    badgePill: 'bg-[#FFF5F0] border-[#F7C6B0] text-[#B83E0F]',
    copyBtn: 'border-[#E04F16] text-[#E04F16] hover:bg-[#FFF5F0]',
    copyCheck: 'text-[#E04F16]',
    textAccent: 'text-[#E04F16]',
    inputFocusRing: 'focus:ring-[#E04F16]',
    verifyBtn: 'bg-[#E04F16] hover:bg-[#B83E0F]',
  },
  rocket: {
    cardHoverBorder: 'hover:border-[#892B91]',
    cardFocusRing: 'focus:ring-[#892B91]',
    cardHoverBg: 'hover:bg-[#FAF0FB]/60',
    cardChevronHover: 'group-hover:text-[#892B91]',
    cardAccentBar: 'bg-[#892B91]',
    badgePill: 'bg-[#FAF0FB] border-[#DFBBE3] text-[#6D1F74]',
    copyBtn: 'border-[#892B91] text-[#892B91] hover:bg-[#FAF0FB]',
    copyCheck: 'text-[#892B91]',
    textAccent: 'text-[#892B91]',
    inputFocusRing: 'focus:ring-[#892B91]',
    verifyBtn: 'bg-[#892B91] hover:bg-[#6D1F74]',
  },
  upay: {
    cardHoverBorder: 'hover:border-[#005BAC]',
    cardFocusRing: 'focus:ring-[#005BAC]',
    cardHoverBg: 'hover:bg-[#EEF6FF]/60',
    cardChevronHover: 'group-hover:text-[#005BAC]',
    cardAccentBar: 'bg-[#005BAC]',
    badgePill: 'bg-[#EEF6FF] border-[#B8D7F7] text-[#004687]',
    copyBtn: 'border-[#005BAC] text-[#005BAC] hover:bg-[#EEF6FF]',
    copyCheck: 'text-[#005BAC]',
    textAccent: 'text-[#005BAC]',
    inputFocusRing: 'focus:ring-[#005BAC]',
    verifyBtn: 'bg-[#005BAC] hover:bg-[#004687]',
  },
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

  const totalWindowMs = (previewConfig?.sessionMinutes ?? 15) * 60_000;

  // Preview-only expiry timestamp (stable for preview session)
  const [previewExpiresAt] = useState<number>(() => Date.now() + totalWindowMs);

  // Step & method selection — begins strictly on the method list ('choose') with no method pre-selected
  const [step, setStep] = useState<CheckoutStep>(() => {
    if (previewConfig?.initialStep) return previewConfig.initialStep;
    return 'choose';
  });
  const [selectedMethod, setSelectedMethod] = useState<WalletMethod | null>(() => {
    if (previewConfig?.initialMethod) return previewConfig.initialMethod;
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

  // Customer inputs in Step 2 (Method View)
  const [trxIdInput, setTrxIdInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [trxError, setTrxError] = useState<string | null>(null);
  const [senderError, setSenderError] = useState<string | null>(null);
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);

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

  // Live clock & redirect countdown
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const hasAutoRedirectedRef = useRef(false);

  // Tick every second for session timer & 90s claim wait watchdog
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Stop spinner immediately once 90s elapses from claim anchor (never spin forever)
  useEffect(() => {
    if (isPreview) return;
    if (step !== 'verifying') return;
    const anchor = claimWaitAnchorMs ?? sessionData?.claimedAt ?? null;
    if (anchor && nowMs - anchor >= CLAIM_WAIT_TIMEOUT_MS) {
      setStep('not_found');
    }
  }, [isPreview, step, claimWaitAnchorMs, sessionData?.claimedAt, nowMs]);

  // Notify optional parent funnel listener once on terminal status
  useEffect(() => {
    if (isPreview || !onTerminalStatus) return;
    if (step === 'paid' || step === 'failed' || step === 'expired' || step === 'cancelled') {
      if (notifiedTerminalRef.current !== step) {
        notifiedTerminalRef.current = step;
        onTerminalStatus(step, {
          trxId: submittedTrxId,
          failureReason,
        });
      }
    }
  }, [isPreview, onTerminalStatus, step, submittedTrxId, failureReason]);

  // Poll Worker for real sessions ONLY (never reads Firestore)
  const pollStatus = useCallback(async () => {
    if (isPreview) return;
    const seqAtStart = claimSeqRef.current;
    try {
      const res = await fetchSessionStatus(workerBaseUrl, sessionId);
      if (seqAtStart !== claimSeqRef.current) return;

      // Hard Rule: NEVER fall back to another merchant's name/logo/numbers or demo data.
      if (!res.storeName || !res.storeName.trim()) {
        setSessionData(null);
        setLoading(false);
        setFatalError(
          'এই পেমেন্ট সেশনের মার্চেন্ট তথ্য পাওয়া যায়নি। নিরাপত্তার স্বার্থে পেমেন্ট প্রক্রিয়া বন্ধ রাখা হয়েছে।'
        );
        return;
      }
      setSessionData(res);
      setFatalError(null);
      setPollWarning(null);
      setLoading(false);

      let currentStep = stepRef.current;
      let currentAnchor = claimWaitAnchorRef.current;

      // Resume an existing claim cleanly if the buyer reloaded the page mid-verification
      if (!hasHydratedExistingClaimRef.current) {
        hasHydratedExistingClaimRef.current = true;
        if (res.status === 'waiting' && res.claimedTrxId && currentStep === 'choose') {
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
        nowMs: Date.now(),
        expiresAtMs: parseTimestampMs(res.expiresAt),
        hasActiveClaim,
        isVerifying: currentStep === 'verifying',
      });

      if (outcome === 'paid') {
        const resolvedTrx = res.trxId || res.claimedTrxId;
        if (resolvedTrx) setSubmittedTrxId(resolvedTrx);
        setClaimNetworkError(null);
        setStep('paid');
      } else if (outcome === 'expired') {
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
    } catch (err) {
      if (seqAtStart !== claimSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।';
      if (!hasSessionDataRef.current) {
        setFatalError(msg);
      } else if (stepRef.current === 'verifying') {
        // Never spin forever on a status HTTP/network error
        setClaimErrorSource('status');
        setClaimNetworkError(msg);
        setStep('network_error');
      } else {
        setPollWarning(msg);
      }
      setLoading(false);
    }
  }, [isPreview, workerBaseUrl, sessionId]);

  useEffect(() => {
    if (isPreview) return;
    void pollStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreview, sessionId, workerBaseUrl]);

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
      step === 'not_found' ? CLAIM_BACKGROUND_POLL_INTERVAL_MS : CLAIM_ACTIVE_POLL_INTERVAL_MS;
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
  const storeWebsiteCheck = validateStoreWebsiteUrl(
    previewConfig ? previewConfig.websiteUrl : sessionData?.websiteUrl
  );
  const storeWebsiteUrl = storeWebsiteCheck.valid ? storeWebsiteCheck.normalized : '';
  const storeWebsiteDisplay = storeWebsiteUrl
    ? formatStoreWebsiteDisplay(storeWebsiteUrl) || storeWebsiteUrl
    : '';
  const orderId = previewConfig
    ? previewConfig.orderId || 'TEST-ORD-1024'
    : sessionData?.orderId || sessionId;
  const payablePaisa = previewConfig
    ? previewConfig.payablePaisa ?? 125000
    : sessionData?.payablePaisa ?? 0;
  const expiresAtMs = previewConfig
    ? previewExpiresAt
    : sessionData
      ? parseTimestampMs(sessionData.expiresAt) ?? 0
      : 0;
  const isTestSession = isPreview || Boolean(sessionData?.isTest);

  // Method list is driven strictly by the session's enabled methods data — never hard-coded
  const enabledOptions: CheckoutMethodOption[] = useMemo(() => {
    if (previewConfig) return previewConfig.methods;
    if (!sessionData) return [];
    return resolveSessionCheckoutOptions(sessionData);
  }, [previewConfig, sessionData]);

  const isMethodLocked = Boolean(!isPreview && sessionData?.methodLocked && enabledOptions.length > 0);

  // When a session is method-locked by the store, open directly into that locked method
  useEffect(() => {
    if (!isMethodLocked) return;
    const lockedMethod = enabledOptions[0].method;
    setSelectedMethod((prev) => (prev === lockedMethod ? prev : lockedMethod));
    setStep((prev) => (prev === 'choose' ? 'method' : prev));
  }, [isMethodLocked, enabledOptions]);

  // Active option is resolved ONLY when the buyer has picked a method (or session is methodLocked / preview forced)
  const activeOption: CheckoutMethodOption | null = useMemo(() => {
    if (!selectedMethod) return null;
    return enabledOptions.find((o) => o.method === selectedMethod) ?? null;
  }, [selectedMethod, enabledOptions]);

  const remainingMs = expiresAtMs > 0 ? Math.max(0, expiresAtMs - nowMs) : 0;
  const isExpiredByClock =
    expiresAtMs > 0 && remainingMs <= 0 && step !== 'paid' && step !== 'cancelled';

  const effectiveStep: CheckoutStep =
    step === 'paid'
      ? 'paid'
      : step === 'cancelled'
        ? 'cancelled'
        : isExpiredByClock && step !== 'failed'
          ? 'expired'
          : step;

  // Build return URLs safely
  const successBaseUrl = isPreview ? null : sessionData?.successUrl || urlFallbacks.successUrl;
  const failBaseUrl = isPreview ? null : sessionData?.failUrl || urlFallbacks.failUrl;

  const getReturnHref = useCallback(
    (status: MerchantReturnStatus) => {
      const base = status === 'paid' ? successBaseUrl : failBaseUrl || successBaseUrl;
      return buildMerchantReturnUrl(base, {
        status,
        sessionId,
        orderId,
        trxId: status === 'paid' ? submittedTrxId || sessionData?.trxId : null,
        method: activeOption?.method ?? selectedMethod ?? undefined,
        reason: status === 'failed' ? failureReason : null,
      });
    },
    [
      successBaseUrl,
      failBaseUrl,
      sessionId,
      orderId,
      submittedTrxId,
      sessionData?.trxId,
      activeOption?.method,
      selectedMethod,
      failureReason,
    ]
  );

  // Automatic redirect countdown when paid, OR when expired while in failed state
  const autoRedirectTarget = useMemo(() => {
    if (isPreview) return null;
    if (effectiveStep === 'paid') return getReturnHref('paid');
    if (effectiveStep === 'failed' && isExpiredByClock) return getReturnHref('failed');
    return null;
  }, [isPreview, effectiveStep, isExpiredByClock, getReturnHref]);

  useEffect(() => {
    if (!autoRedirectTarget) {
      setRedirectCountdown(null);
      return;
    }
    if (hasAutoRedirectedRef.current) return;
    const initialSeconds = effectiveStep === 'paid' ? PAID_REDIRECT_DELAY_SECONDS : 5;
    setRedirectCountdown(initialSeconds);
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
    return () => window.clearInterval(interval);
  }, [autoRedirectTarget, effectiveStep]);

  const handleSelectMethod = (method: WalletMethod) => {
    setSelectedMethod(method);
    setTrxError(null);
    setSenderError(null);
    setCopiedNumber(false);
    setCopiedAmount(false);
    setStep('method');

    if (!isPreview && workerBaseUrl) {
      void selectSessionMethod(workerBaseUrl, sessionId, method);
    }
  };

  const handleBackToChoose = () => {
    if (isMethodLocked) return;
    setTrxError(null);
    setSenderError(null);
    setCopiedNumber(false);
    setCopiedAmount(false);
    setStep('choose');
  };

  const handleCopyNumber = async (num: string) => {
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 2200);
    } catch {
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 2200);
    }
  };

  const handleCopyAmount = async (amt: string) => {
    if (!amt) return;
    try {
      await navigator.clipboard.writeText(amt);
      setCopiedAmount(true);
      window.setTimeout(() => setCopiedAmount(false), 2200);
    } catch {
      setCopiedAmount(true);
      window.setTimeout(() => setCopiedAmount(false), 2200);
    }
  };

  const handleCancelReturn = async () => {
    if (isPreview) {
      if (previewConfig?.onClosePreview) {
        previewConfig.onClosePreview();
      } else {
        setStep('cancelled');
      }
      return;
    }
    if (workerBaseUrl) {
      await cancelSessionPublic(workerBaseUrl, sessionId);
    }
    const href = getReturnHref('cancelled');
    if (href) {
      window.location.assign(href);
    } else {
      setStep('cancelled');
    }
  };

  const runClaimSubmission = async (
    method: WalletMethod,
    normalizedTrxId: string,
    normalizedSender: string
  ) => {
    claimSeqRef.current += 1;
    const startedAt = Date.now();
    setSubmittedTrxId(normalizedTrxId);
    setFailureReason(null);
    setClaimNetworkError(null);
    setClaimExpectedPaisa(null);
    setClaimReceivedPaisa(null);
    setClaimWaitAnchorMs(startedAt);

    if (isPreview) {
      // Safe preview mode: enters verifying screen, never fakes live payment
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
        setClaimNetworkError(result.networkError);
        setStep('network_error');
        return;
      }

      if (result.supported) {
        if (result.status === 'paid') {
          if (result.trxId) setSubmittedTrxId(result.trxId);
          setStep('paid');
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

      // Status is still 'waiting' (or legacy fallback) — stay on verifying and poll GET /status every 3s
      void pollStatus();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOption) return;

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
    claimSeqRef.current += 1;
    setFailureReason(null);
    setClaimNetworkError(null);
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

  const handleResumePolling = () => {
    claimSeqRef.current += 1;
    setFailureReason(null);
    setClaimNetworkError(null);
    setClaimWaitAnchorMs(Date.now());
    setStep('verifying');
    void pollStatus();
  };

  const handleRetryAfterNetworkError = () => {
    if (claimErrorSource === 'claim' && activeOption && submittedTrxId) {
      const senderCheck = senderInput.trim()
        ? validateSenderPhone(senderInput)
        : { valid: true, normalized: '' };
      void runClaimSubmission(
        activeOption.method,
        submittedTrxId,
        senderCheck.valid ? senderCheck.normalized : ''
      );
      return;
    }
    handleResumePolling();
  };

  const handleRetryFromFailure = handleEditTrxId;

  // ─── Loading State ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFF9EC] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-[480px] bg-white rounded-2xl border border-[#E8DEC8] shadow-sm p-10 text-center space-y-4">
          <div className="flex justify-center">
            <PayVerifyBrandMark mode="icon" size="lg" />
          </div>
          <div className="flex items-center justify-center gap-2 text-base font-bold text-[#142523]">
            <Loader2 className="w-4 h-4 text-[#0F766E] animate-spin" />
            <span>পেমেন্ট পেজ লোড হচ্ছে…</span>
          </div>
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68]">
          <PayVerifyBrandMark mode="icon" size="xs" />
          <span>Secured by PayVerify</span>
        </footer>
      </div>
    );
  }

  // ─── Inactive or Suspended Store Hosted Page Notice ─────────────────────
  // Sessions that are already open keep their remaining window and can finish or expire normally.
  const hasOpenActiveSession =
    !isPreview &&
    Boolean(sessionData) &&
    sessionData?.status === 'waiting' &&
    expiresAtMs > nowMs;
  const isHostedStoreClosed =
    Boolean(previewConfig?.storeSuspended || previewConfig?.storeInactive) ||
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
        )));

  if (isHostedStoreClosed) {
    return (
      <div
        className="min-h-screen bg-[#FFF9EC] flex flex-col items-center justify-center p-4"
        data-testid="hosted-store-closed-state"
      >
        <div className="mb-5">
          <PayVerifyBrandMark size="sm" />
        </div>
        <div className="w-full max-w-[460px] bg-white rounded-2xl border border-[#E6DEC8] shadow-xs p-7 sm:p-8 text-center space-y-4">
          {storeName && (
            <div className="flex items-center justify-center gap-2.5">
              <StoreBrandAvatar
                name={storeName}
                nameEn={storeNameEn}
                logoUrl={logoUrl}
                logoDataUrl={logoDataUrl}
                size="sm"
              />
              <p className="text-sm font-semibold text-[#556B68]">{storeName}</p>
            </div>
          )}
          <h1
            className="text-lg font-bold text-[#142523]"
            data-testid="hosted-store-closed-message"
          >
            {STORE_CLOSED_HOSTED_PAGE_MSG_BN}
          </h1>
          {(previewConfig?.onClosePreview || urlFallbacks.failUrl) && (
            <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
              {previewConfig?.onClosePreview && (
                <button
                  type="button"
                  onClick={previewConfig.onClosePreview}
                  data-testid="hosted-store-closed-close-preview-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-semibold hover:bg-[#FFF9EC] transition-colors"
                >
                  <X className="w-4 h-4" />
                  প্রিভিউ বন্ধ করুন
                </button>
              )}
              {urlFallbacks.failUrl && (
                <a
                  href={getReturnHref('failed') || urlFallbacks.failUrl}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-semibold hover:bg-[#FFF9EC] transition-colors"
                >
                  দোকানে ফিরুন
                </a>
              )}
            </div>
          )}
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68]">
          <PayVerifyBrandMark mode="icon" size="xs" />
          <span>Secured by PayVerify</span>
        </footer>
      </div>
    );
  }

  // ─── Neutral Error Page (Missing Merchant Data or Invalid Session) ──────
  if (fatalError || (!isPreview && (!sessionData || !storeName))) {
    return (
      <div
        className="min-h-screen bg-[#FFF9EC] flex flex-col items-center justify-center p-4"
        data-testid="checkout-neutral-error"
      >
        <div className="mb-5">
          <PayVerifyBrandMark size="sm" />
        </div>
        <div className="w-full max-w-[480px] bg-white rounded-2xl border border-[#E8DEC8] shadow-sm p-7 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FFF9EC] text-[#0F766E] border border-[#E8DEC8] flex items-center justify-center">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-[#142523]">পেমেন্ট সেশন খোলা যায়নি</h1>
            <p className="text-sm text-[#4F6360] leading-relaxed">
              {fatalError ||
                'এই পেমেন্ট লিঙ্কটির মার্চেন্ট তথ্য পাওয়া যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইট থেকে নতুন করে পেমেন্ট শুরু করুন।'}
            </p>
          </div>
          <div className="pt-1 flex flex-col sm:flex-row gap-2.5 justify-center">
            <button
              type="button"
              onClick={() => void pollStatus()}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0B5E58] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              আবার চেষ্টা করুন
            </button>
            {urlFallbacks.failUrl && (
              <a
                href={getReturnHref('failed') || urlFallbacks.failUrl}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-semibold hover:bg-[#FFF9EC] transition-colors"
              >
                দোকানে ফিরুন
              </a>
            )}
          </div>
        </div>
        <footer className="mt-6 flex items-center gap-1.5 text-xs text-[#556B68]">
          <PayVerifyBrandMark mode="icon" size="xs" />
          <span>Secured by PayVerify</span>
        </footer>
      </div>
    );
  }

  const formattedAmount = formatBanglaTaka(payablePaisa);
  const copyableAmount = formatCopyableAmount(payablePaisa);
  const formattedCountdown =
    expiresAtMs > 0 ? toBanglaDigits(formatCountdown(remainingMs)) : '--:--';
  const timerProgressPct = computeSessionTimerProgress(remainingMs, totalWindowMs);
  const activeBrand = activeOption ? CHECKOUT_METHOD_BRANDS[activeOption.method] : null;
  const activeAccent = activeOption ? METHOD_UI_ACCENTS[activeOption.method] : null;
  const activeActionType = activeOption
    ? normalizePaymentActionType(activeOption.actionType, activeOption.type)
    : 'send_money';
  const customInstructionLines = activeOption
    ? parseCustomInstructionLines(activeOption.customInstruction)
    : [];
  const autoActionSteps =
    activeOption && customInstructionLines.length === 0
      ? buildActionStepsBn(
          activeOption.method,
          activeActionType,
          formattedAmount,
          activeOption.number
        )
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

  return (
    <div
      className={
        embedded
          ? 'bg-[#FFF9EC] text-[#142523] flex flex-col'
          : 'min-h-screen bg-[#FFF9EC] text-[#142523] flex flex-col'
      }
      data-testid={embedded ? 'hosted-checkout-embedded' : 'hosted-checkout-standalone'}
    >
      <div className="flex-1 flex flex-col justify-between p-4 sm:py-8">
        <div className="w-full max-w-[480px] mx-auto space-y-3.5">
          {/* TEST / Preview Mode Banner */}
          {isTestSession && (
            <div
              className="rounded-2xl bg-orange-50 border border-orange-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-orange-950"
              data-testid="checkout-preview-banner"
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-orange-600 text-white text-[11px] font-extrabold tracking-wide">
                  TEST
                </span>
                <FlaskConical className="w-4 h-4 text-orange-700 shrink-0" />
                <span>
                  {isPreview
                    ? 'টেস্ট মোড — প্রিভিউ (কোনো আসল লেনদেন তৈরি হচ্ছে না)'
                    : 'টেস্ট মোড — এটি একটি টেস্ট সেশন; আসল পেমেন্ট বা প্রোডাকশন ওয়েববুক চলবে না'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {isPreview && (
                  <>
                    {(
                      [
                        { id: 'choose', label: 'মাধ্যম' },
                        { id: 'verifying', label: 'যাচাই হচ্ছে' },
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
                            ? 'bg-amber-800 text-white'
                            : 'bg-white text-amber-900 border border-amber-300 hover:bg-amber-100'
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

          {/* SESSION HEADER CARD — Merchant avatar + name + optional website, amount + locked chip, slim Marigold progress bar + time right, 12px muted monospace orderId */}
          <header
            className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-5 space-y-3"
            data-testid="checkout-session-header-card"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <StoreBrandAvatar
                name={storeName}
                nameEn={storeNameEn}
                logoUrl={logoUrl}
                logoDataUrl={logoDataUrl}
                size="sm"
                testId="checkout-merchant-avatar"
              />
              <div className="min-w-0 flex-1">
                <div
                  className="text-sm font-semibold text-[#142523] truncate"
                  data-testid="checkout-merchant-name"
                >
                  {storeName}
                </div>
                {storeWebsiteUrl && (
                  <a
                    href={storeWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="checkout-merchant-website"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline max-w-full"
                    title={storeWebsiteUrl}
                  >
                    <Globe className="w-3 h-3 shrink-0" />
                    <span className="truncate">{storeWebsiteDisplay}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                  </a>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="text-[28px] leading-none font-semibold text-[#142523] tabular-nums tracking-tight"
                data-testid="checkout-locked-amount"
              >
                {formattedAmount}
              </div>
              <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#0F766E]/10 text-[#0F766E] text-xs font-medium"
                data-testid="checkout-locked-chip"
              >
                <Lock className="w-3 h-3 shrink-0" />
                লক করা হয়েছে
              </span>
            </div>

            <div className="flex items-center gap-3" data-testid="checkout-countdown">
              <div className="flex-1 h-1.5 rounded-full bg-[#EFE3C8] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#F2A007] transition-all duration-500"
                  style={{
                    width: `${
                      effectiveStep === 'expired'
                        ? 0
                        : effectiveStep === 'paid'
                          ? 100
                          : timerProgressPct
                    }%`,
                  }}
                />
              </div>
              <span className="text-xs font-semibold text-[#39504D] tabular-nums shrink-0">
                {effectiveStep === 'expired' ? 'সময় শেষ' : formattedCountdown}
              </span>
            </div>

            <div
              className="text-[12px] font-mono text-[#6B7E7B] truncate"
              data-testid="checkout-order-id"
            >
              {orderId}
            </div>
          </header>

          {pollWarning && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              সংযোগ পুনরায় চেষ্টা করা হচ্ছে…
            </div>
          )}

          {/* ─── STEP 1: CHOOSE METHOD (Name + Official Logo 36px + Chevron ONLY) ─── */}
          {effectiveStep === 'choose' && (
            <section className="space-y-3" data-testid="checkout-step-choose">
              <h2 className="text-sm font-semibold text-[#39504D] px-1">
                পেমেন্টের মাধ্যম বেছে নিন
              </h2>

              {enabledOptions.length === 0 ? (
                <div
                  className="p-6 rounded-2xl bg-white border border-[#E8DEC8] shadow-xs text-center space-y-2"
                  data-testid="checkout-no-methods"
                >
                  <div className="text-sm font-bold text-[#142523]">
                    কোনো সক্রিয় পেমেন্ট মাধ্যম পাওয়া যায়নি
                  </div>
                  <p className="text-xs text-[#556B68]">
                    এই স্টোরে এখনো কোনো সক্রিয় পেমেন্ট মাধ্যম চালু করা হয়নি।
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {enabledOptions.map((option) => {
                    const brand = CHECKOUT_METHOD_BRANDS[option.method];
                    const accent = METHOD_UI_ACCENTS[option.method];
                    return (
                      <button
                        key={option.method}
                        type="button"
                        data-testid={`method-card-${option.method}`}
                        onClick={() => handleSelectMethod(option.method)}
                        className={`group relative overflow-hidden w-full h-16 min-h-[64px] pl-5 pr-4 rounded-2xl bg-white border border-[#E8DEC8] ${accent.cardHoverBorder} ${accent.cardHoverBg} focus:outline-none focus:ring-2 ${accent.cardFocusRing} shadow-xs hover:shadow-sm transition-all flex items-center justify-between gap-3 text-left`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute left-0 top-0 bottom-0 w-1.5 ${accent.cardAccentBar}`}
                        />
                        <div className="flex items-center gap-3.5 min-w-0">
                          <PaymentLogo method={option.method} size="md" />
                          <span className="text-[16px] font-semibold text-[#142523] truncate">
                            {brand.nameBn}
                          </span>
                        </div>
                        <ChevronRight
                          className={`w-5 h-5 text-[#6B7E7B] ${accent.cardChevronHover} shrink-0 transition-colors`}
                        />
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => void handleCancelReturn()}
                  data-testid="checkout-cancel-link"
                  className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#556B68] hover:text-[#142523] transition-colors"
                >
                  বাতিল করে দোকানে ফিরুন
                </button>
              </div>
            </section>
          )}

          {/* Fallback if method step entered while activeOption is unavailable */}
          {effectiveStep === 'method' && (!activeOption || !activeBrand || !activeAccent) && (
            <div
              className="p-6 rounded-2xl bg-white border border-[#E8DEC8] shadow-xs text-center space-y-2"
              data-testid="checkout-no-methods"
            >
              <div className="text-sm font-bold text-[#142523]">
                কোনো সক্রিয় পেমেন্ট মাধ্যম পাওয়া যায়নি
              </div>
              <p className="text-xs text-[#556B68]">
                এই স্টোরে এখনো কোনো সক্রিয় পেমেন্ট মাধ্যম চালু করা হয়নি।
              </p>
            </div>
          )}

          {/* ─── STEP 2: METHOD VIEW (Strict Order: ← মাধ্যম বদলান -> Number + Copy -> Warm Ivory Instruction Box -> TrxID + Brand Verify) ─── */}
          {effectiveStep === 'method' && activeOption && activeBrand && activeAccent && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-5 space-y-4"
              data-testid={`checkout-step-method-${activeOption.method}`}
            >
              {/* 1. Top Text Action: ← মাধ্যম বদলান (hidden when methodLocked) + Active Method Badge */}
              <div className="flex items-center justify-between gap-2">
                {!isMethodLocked ? (
                  <button
                    type="button"
                    onClick={handleBackToChoose}
                    data-testid="checkout-change-method"
                    className={`inline-flex items-center gap-1.5 min-h-[36px] text-sm font-semibold ${activeAccent.textAccent} hover:opacity-80 transition-opacity`}
                  >
                    <span>← মাধ্যম বদলান</span>
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-[#556B68]">নির্ধারিত মাধ্যম</span>
                )}
                <div
                  className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border ${activeAccent.badgePill}`}
                >
                  <PaymentLogo method={activeOption.method} size="sm" />
                  <span className="text-sm font-semibold">
                    {activeBrand.nameBn}
                  </span>
                </div>
              </div>

              {/* 2. Receiving Number Block (13px muted label, 22px semibold letter-spaced number, outline brand Copy button right) */}
              <div className="pt-1 border-t border-[#F1E8D6] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#556B68]">
                      {activeBrand.nameBn} {formatAccountTypeLabel(activeOption.type)} নম্বর
                    </div>
                    <div
                      className="text-[22px] font-semibold font-mono tracking-wider text-[#142523] mt-0.5 select-all"
                      data-testid="checkout-receiver-number"
                    >
                      {activeOption.number}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyNumber(activeOption.number)}
                    data-testid="checkout-copy-number"
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border bg-white text-xs font-semibold shrink-0 transition-colors ${activeAccent.copyBtn}`}
                  >
                    {copiedNumber ? (
                      <>
                        <Check className={`w-3.5 h-3.5 ${activeAccent.copyCheck}`} />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>কপি করুন</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#39504D]">
                  <span className="font-medium" data-testid="checkout-action-headline">
                    {PAYMENT_ACTION_LABELS_BN[activeActionType]} ·{' '}
                    {buildActionHeadlineBn(activeActionType, formattedAmount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyAmount(copyableAmount)}
                    data-testid="checkout-copy-amount"
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${activeAccent.textAccent} hover:underline`}
                  >
                    {copiedAmount ? 'টাকা কপি হয়েছে' : `পরিমাণ কপি (${formattedAmount})`}
                  </button>
                </div>
              </div>

              {/* 3. Warm Ivory Inset Box (14px text) with Store's Configured Instruction Text */}
              <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] p-3.5 text-[14px] text-[#142523] leading-relaxed">
                {customInstructionLines.length > 0 ? (
                  <div
                    className="space-y-1.5 whitespace-pre-line"
                    data-testid="checkout-custom-instructions"
                  >
                    {customInstructionLines.map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                ) : (
                  <ol className="space-y-1.5" data-testid="checkout-auto-steps">
                    {autoActionSteps.map((line, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className={`font-semibold ${activeAccent.textAccent} shrink-0`}>
                          {toBanglaDigits(idx + 1)}.
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* 4. TrxID Input (52px tall, 16px radius, label above) & Full-width Brand Verify Button */}
              <form onSubmit={handleSubmitVerify} noValidate className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-trx-id"
                    className="block text-sm font-semibold text-[#142523]"
                  >
                    Transaction ID (TrxID) <span className="text-rose-600">*</span>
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
                    className={`w-full h-[52px] min-h-[52px] px-4 rounded-2xl border text-base font-mono font-semibold uppercase tracking-wide focus:outline-none focus:ring-2 ${
                      trxError
                        ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500'
                        : `border-[#DDD2BC] bg-white text-[#142523] ${activeAccent.inputFocusRing}`
                    }`}
                  />
                  {trxError ? (
                    <p className="text-xs font-semibold text-rose-600">{trxError}</p>
                  ) : (
                    <p className="text-xs text-[#556B68]" data-testid="checkout-trx-hint">
                      {buildTrxIdHintBn(activeActionType)}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-sender-phone"
                    className="block text-xs font-semibold text-[#39504D]"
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
                    className={`w-full min-h-[46px] px-4 py-2.5 rounded-2xl border text-sm font-mono text-[#142523] focus:outline-none focus:ring-2 ${
                      senderError
                        ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500'
                        : `border-[#DDD2BC] bg-white ${activeAccent.inputFocusRing}`
                    }`}
                  />
                  {senderError && (
                    <p className="text-xs font-semibold text-rose-600">{senderError}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="checkout-verify-btn"
                  className={`w-full h-[52px] min-h-[52px] px-5 rounded-2xl ${activeAccent.verifyBtn} text-white text-base font-bold shadow-xs transition-colors disabled:opacity-60 flex items-center justify-center gap-2`}
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>পেমেন্ট যাচাই করুন</span>
                </button>
              </form>
            </section>
          )}

          {/* ─── STEP 3A: VERIFYING / WAITING ────────────────────────── */}
          {effectiveStep === 'verifying' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-7 text-center space-y-5"
              data-testid="checkout-step-verifying"
            >
              <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-teal-100 animate-ping opacity-45" />
                <div className="relative w-14 h-14 rounded-full bg-teal-50 border-2 border-[#0F766E] text-[#0F766E] flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-[#142523]">যাচাই করা হচ্ছে…</h2>
                <p className="text-xs sm:text-sm text-[#4F6360] leading-relaxed">
                  অনুগ্রহ করে এই পেজটি বন্ধ করবেন না। সার্ভার থেকে নিশ্চিত হলে সাথে সাথেই ফলাফল দেখানো হবে।
                </p>
              </div>

              {(activeBrand || submittedTrxId) && (
                <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] p-3.5 text-xs space-y-1.5">
                  {activeBrand && activeOption && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68]">মাধ্যম</span>
                      <span className="inline-flex items-center gap-2 font-bold text-[#142523]">
                        <PaymentLogo method={activeOption.method} size="sm" />
                        <span>{activeBrand.nameBn}</span>
                      </span>
                    </div>
                  )}
                  {submittedTrxId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68]">Transaction ID</span>
                      <span className="font-mono font-bold text-[#142523]">{submittedTrxId}</span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={handleEditTrxId}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  TrxID বদলান
                </button>
              </div>
            </section>
          )}

          {/* ─── STEP 3A-2: NOT FOUND AFTER 90s (BACKGROUND POLL CONTINUES EVERY 10s) ─ */}
          {effectiveStep === 'not_found' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-6 text-center space-y-5"
              data-testid="checkout-step-not-found"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[#142523]">এখনো পেমেন্ট পাওয়া যায়নি</h2>
                <p className="text-sm text-[#4F6360] leading-relaxed">
                  এখনো পেমেন্ট পাওয়া যায়নি। TrxID ঠিক আছে কিনা দেখুন, টাকা পাঠানো হয়ে থাকলে আরেকটু অপেক্ষা করে আবার যাচাই করুন।
                </p>
              </div>

              {(activeBrand || submittedTrxId) && (
                <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] p-3.5 text-xs space-y-1.5">
                  {activeBrand && activeOption && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68]">মাধ্যম</span>
                      <span className="inline-flex items-center gap-2 font-bold text-[#142523]">
                        <PaymentLogo method={activeOption.method} size="sm" />
                        <span>{activeBrand.nameBn}</span>
                      </span>
                    </div>
                  )}
                  {submittedTrxId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#556B68]">Transaction ID</span>
                      <span className="font-mono font-bold text-[#142523]">{submittedTrxId}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleResumePolling}
                  data-testid="checkout-reverify-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  আবার যাচাই করুন
                </button>
                <button
                  type="button"
                  onClick={handleEditTrxId}
                  data-testid="checkout-edit-trx-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-bold hover:bg-[#FFF9EC] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  TrxID বদলান
                </button>
              </div>
            </section>
          )}

          {/* ─── STEP 3A-3: NETWORK / HTTP ERROR DURING CLAIM OR STATUS ─ */}
          {effectiveStep === 'network_error' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-6 text-center space-y-5"
              data-testid="checkout-step-network-error"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[#142523]">যাচাই সম্পন্ন করা যায়নি</h2>
                <p className="text-sm text-[#4F6360] leading-relaxed">
                  {claimNetworkError || 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'}
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleRetryAfterNetworkError}
                  data-testid="checkout-network-retry-btn"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  আবার চেষ্টা করুন
                </button>
                <button
                  type="button"
                  onClick={handleEditTrxId}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-bold hover:bg-[#FFF9EC] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  TrxID বদলান
                </button>
              </div>
            </section>
          )}

          {/* ─── STEP 3B: SUCCESS ────────────────────────────────────── */}
          {effectiveStep === 'paid' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-7 text-center space-y-5"
              data-testid="checkout-step-paid"
            >
              <div className="w-16 h-16 mx-auto rounded-full bg-[#0F766E] text-white flex items-center justify-center shadow-sm">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div className="space-y-1.5">
                {isTestSession && (
                  <div className="flex justify-center pb-1">
                    <span
                      className="inline-flex items-center px-3 py-1 rounded-md bg-orange-100 text-orange-800 border border-orange-300 text-xs font-extrabold tracking-wide"
                      data-testid="checkout-paid-test-badge"
                    >
                      {sessionData?.testResult === 'verified_simulated' || sessionData?.simulated
                        ? 'TEST · সিমুলেশনে যাচাই হয়েছে'
                        : 'TEST · টেস্ট যাচাই'}
                    </span>
                  </div>
                )}
                <h2 className="text-xl font-bold text-[#142523]">পেমেন্ট সফল</h2>
                <p className="text-sm text-[#4F6360]">
                  {isTestSession
                    ? `${storeName}-এর টেস্ট যাচাই সম্পন্ন হয়েছে (প্রোডাকশন ওয়েববুক চালানো হয়নি)।`
                    : `${storeName}-এ আপনার পেমেন্ট স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে।`}
                </p>
              </div>

              <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] p-4 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#556B68] text-xs">পরিশোধিত পরিমাণ</span>
                  <span className="font-bold text-[#142523] tabular-nums">{formattedAmount}</span>
                </div>
                {activeBrand && activeOption && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#556B68] text-xs">মাধ্যম</span>
                    <span className="inline-flex items-center gap-2 font-bold text-[#142523]">
                      <PaymentLogo method={activeOption.method} size="sm" />
                      <span>{activeBrand.nameBn}</span>
                    </span>
                  </div>
                )}
                {displayPaidTrxId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#556B68] text-xs">Transaction ID</span>
                    <span className="font-mono font-bold text-[#0F766E]">
                      {displayPaidTrxId}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-1">
                {redirectCountdown !== null && autoRedirectTarget && (
                  <p className="text-xs font-semibold text-[#0F766E]">
                    {toBanglaDigits(redirectCountdown)} সেকেন্ডের মধ্যে দোকানে ফিরে যাচ্ছেন…
                  </p>
                )}

                {getReturnHref('paid') ? (
                  <a
                    href={getReturnHref('paid')!}
                    data-testid="checkout-return-now-btn"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] transition-colors"
                  >
                    <span>এখনই ফিরে যান</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                ) : isPreview && previewConfig?.onClosePreview ? (
                  <button
                    type="button"
                    onClick={previewConfig.onClosePreview}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58]"
                  >
                    এখনই ফিরে যান
                  </button>
                ) : null}
              </div>
            </section>
          )}

          {/* ─── STEP 3C: FAILED / UNMATCHED ─────────────────────────── */}
          {effectiveStep === 'failed' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-6 space-y-5"
              data-testid="checkout-step-failed"
            >
              <div className="text-center space-y-2.5">
                <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
                  <XCircle className="w-8 h-8" />
                </div>
                <h2 className="text-lg font-bold text-[#142523]" data-testid="checkout-failure-headline">
                  {failureHeadlineBn}
                </h2>
              </div>

              {submittedTrxId && (
                <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#556B68]">Transaction ID</span>
                  <span className="font-mono font-bold text-[#142523]">{submittedTrxId}</span>
                </div>
              )}

              <div className="rounded-xl bg-[#FFF9EC] border border-[#E8DEC8] p-4 space-y-2">
                <div className="text-xs font-bold text-[#142523]">সম্ভাব্য কারণসমূহ:</div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#39504D] list-disc pl-4">
                  {failureInfo.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              {redirectCountdown !== null && autoRedirectTarget && (
                <p className="text-center text-xs font-semibold text-rose-700">
                  সময় শেষ হওয়ায় {toBanglaDigits(redirectCountdown)} সেকেন্ডের মধ্যে দোকানে ফিরে যাচ্ছেন…
                </p>
              )}

              <div className="flex flex-col gap-2.5">
                {!isExpiredByClock && (
                  <button
                    type="button"
                    onClick={handleRetryFromFailure}
                    data-testid="checkout-retry-btn"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58] transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    TrxID বদলান ও আবার চেষ্টা করুন
                  </button>
                )}

                {getReturnHref('failed') ? (
                  <a
                    href={getReturnHref('failed')!}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-bold hover:bg-[#FFF9EC] transition-colors"
                  >
                    দোকানে ফিরুন
                  </a>
                ) : isPreview && previewConfig?.onClosePreview ? (
                  <button
                    type="button"
                    onClick={previewConfig.onClosePreview}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl border border-[#DDD2BC] bg-white text-[#142523] text-sm font-bold hover:bg-[#FFF9EC]"
                  >
                    দোকানে ফিরুন
                  </button>
                ) : null}
              </div>
            </section>
          )}

          {/* ─── STEP 3D: EXPIRED ────────────────────────────────────── */}
          {effectiveStep === 'expired' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-7 text-center space-y-5"
              data-testid="checkout-step-expired"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-[#142523]">সময় শেষ হয়ে গেছে</h2>
                <p className="text-sm text-[#4F6360] leading-relaxed">
                  এই পেমেন্ট সেশনের নির্ধারিত সময় শেষ হয়ে গেছে। নিরাপদ পেমেন্টের জন্য অনুগ্রহ করে দোকানে ফিরে নতুন করে অর্ডার করুন।
                </p>
              </div>
              <div>
                {getReturnHref('expired') ? (
                  <a
                    href={getReturnHref('expired')!}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58]"
                  >
                    দোকানে ফিরুন
                  </a>
                ) : isPreview && previewConfig?.onClosePreview ? (
                  <button
                    type="button"
                    onClick={previewConfig.onClosePreview}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58]"
                  >
                    দোকানে ফিরুন
                  </button>
                ) : null}
              </div>
            </section>
          )}

          {/* ─── STEP 3E: CANCELLED ──────────────────────────────────── */}
          {effectiveStep === 'cancelled' && (
            <section
              className="bg-white rounded-2xl border border-[#E8DEC8] shadow-xs p-7 text-center space-y-5"
              data-testid="checkout-step-cancelled"
            >
              <div className="w-14 h-14 mx-auto rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                <XCircle className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-[#142523]">পেমেন্ট বাতিল করা হয়েছে</h2>
                <p className="text-sm text-[#4F6360]">
                  আপনার কোনো টাকা কাটা হয়নি। প্রয়োজনে দোকানে ফিরে আবার চেষ্টা করতে পারেন।
                </p>
              </div>
              {getReturnHref('cancelled') && (
                <a
                  href={getReturnHref('cancelled')!}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-2xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B5E58]"
                >
                  দোকানে ফিরুন
                </a>
              )}
            </section>
          )}
        </div>

        {/* Quiet Footer */}
        <footer className="mt-6 text-center">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#556B68]">
            <PayVerifyBrandMark mode="icon" size="xs" />
            Secured by PayVerify
          </span>
        </footer>
      </div>
    </div>
  );
};
