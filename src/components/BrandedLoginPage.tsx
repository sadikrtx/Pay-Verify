import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  Receipt,
  Shield,
  X,
} from 'lucide-react';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import { buildLoginBookmarkUrl } from '../lib/funnelLogic';
import {
  recoverSubscriptionPurchase,
  resolvePublicWorkerBaseUrl,
} from '../lib/workerClient';
import { ADMIN_NO_PERMISSION_ERROR_BN } from '../lib/portalSession';
import type { PayPlatformConfig } from '../types/payment';
import type { PendingGoogleLinkChallenge } from '../lib/store';

interface BrandedLoginPageProps {
  portal: 'buyer' | 'admin';
  platformConfig: PayPlatformConfig;
  prefilledEmail?: string;
  justCreatedAccount?: boolean;
  sessionExpiredMessage?: string | null;
  blockedMessage?: string | null;
  onClearBlockedMessage?: () => void;
  pendingGoogleLink?: PendingGoogleLinkChallenge | null;
  onEmailSignIn: (email: string, password: string, portal: 'buyer' | 'admin') => Promise<void>;
  onGoogleSignIn: (portal: 'buyer' | 'admin') => Promise<void>;
  onCompletePendingGoogleLink?: (password: string) => Promise<void>;
  onCancelPendingGoogleLink?: () => void;
  onRecoveredPurchase?: (recovered: {
    purchaseId: string;
    claimToken: string;
    planName: string;
  }) => void;
}

const GENERIC_RECOVERY_ERROR_BN =
  'কোনো অসম্পূর্ণ কেনা পাওয়া যায়নি। নম্বর ও TrxID আবার দেখে চেষ্টা করুন।';

function mapLoginErrorBn(err: unknown): string {
  if (
    err instanceof Error &&
    (err.message === ADMIN_NO_PERMISSION_ERROR_BN ||
      err.message === 'এই পোর্টালটি শুধু অ্যাডমিনের জন্য')
  ) {
    return ADMIN_NO_PERMISSION_ERROR_BN;
  }
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'ইমেইল বা পাসওয়ার্ড সঠিক নয়। আবার চেষ্টা করুন।';
  }
  if (code === 'auth/too-many-requests') {
    return 'অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে বন্ধ আছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  if (err instanceof Error && (err.message.includes('INTERNAL ASSERTION FAILED') || err.message.includes('popup') || err.message.includes('cancelled'))) {
    return 'ব্রাউজার পপআপ ব্লক করা হয়েছে বা আইফ্রেম পরিবেশে পপআপ সম্ভব নয়। অনুগ্রহ করে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।';
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'লগইন করা যায়নি। আবার চেষ্টা করুন।';
}

export const BrandedLoginPage: React.FC<BrandedLoginPageProps> = ({
  portal,
  platformConfig,
  prefilledEmail = '',
  justCreatedAccount = false,
  sessionExpiredMessage = null,
  blockedMessage = null,
  onClearBlockedMessage,
  pendingGoogleLink = null,
  onEmailSignIn,
  onGoogleSignIn,
  onCompletePendingGoogleLink,
  onCancelPendingGoogleLink,
  onRecoveredPurchase,
}) => {
  const isAdminPortal = portal === 'admin';
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const displayError = error || blockedMessage || null;
  const activeGoogleLink =
    pendingGoogleLink && pendingGoogleLink.portal === portal ? pendingGoogleLink : null;

  // Abandoned paid-purchase recovery state (buyer /login ONLY)
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryTrxId, setRecoveryTrxId] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    if (prefilledEmail) {
      setEmail(prefilledEmail);
    }
  }, [prefilledEmail]);

  useEffect(() => {
    if (!recoveryOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !recoveryBusy) {
        setRecoveryOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recoveryOpen, recoveryBusy]);

  const loginBookmarkUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://payverify.app';
    return buildLoginBookmarkUrl(origin);
  }, []);

  const handleCopyLoginUrl = async () => {
    try {
      await navigator.clipboard.writeText(loginBookmarkUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2400);
    } catch {
      // Fallback copy
      const input = document.createElement('input');
      input.value = loginBookmarkUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2400);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    onClearBlockedMessage?.();
    setBusy(true);
    try {
      await onEmailSignIn(email.trim(), password, portal);
    } catch (err) {
      setError(mapLoginErrorBn(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    setError(null);
    onClearBlockedMessage?.();
    setBusy(true);
    try {
      await onGoogleSignIn(portal);
    } catch (err) {
      setError(mapLoginErrorBn(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteGoogleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCompletePendingGoogleLink) return;
    setError(null);
    onClearBlockedMessage?.();
    setBusy(true);
    try {
      await onCompletePendingGoogleLink(linkPassword);
      setLinkPassword('');
    } catch (err) {
      setError(mapLoginErrorBn(err));
    } finally {
      setBusy(false);
    }
  };

  const openRecovery = () => {
    setRecoveryError(null);
    setRecoveryOpen(true);
  };

  const closeRecovery = () => {
    if (recoveryBusy) return;
    setRecoveryOpen(false);
    setRecoveryError(null);
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);

    const phone = recoveryPhone.trim();
    const trxId = recoveryTrxId.trim();
    if (!phone || !trxId) {
      setRecoveryError(GENERIC_RECOVERY_ERROR_BN);
      return;
    }

    const workerBase = (platformConfig.workerBaseUrl || '').trim() || resolvePublicWorkerBaseUrl();
    if (!workerBase || !onRecoveredPurchase) {
      setRecoveryError(GENERIC_RECOVERY_ERROR_BN);
      return;
    }

    setRecoveryBusy(true);
    try {
      const res = await recoverSubscriptionPurchase(workerBase, { phone, trxId });
      if (!res.ok) {
        setRecoveryError(GENERIC_RECOVERY_ERROR_BN);
        return;
      }
      setRecoveryOpen(false);
      onRecoveredPurchase({
        purchaseId: res.purchaseId,
        claimToken: res.claimToken,
        planName: res.planName,
      });
    } catch {
      setRecoveryError(GENERIC_RECOVERY_ERROR_BN);
    } finally {
      setRecoveryBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#FFF9EC] text-[#142523] flex flex-col items-center justify-center px-4 py-10"
      data-testid={isAdminPortal ? 'admin-login-page' : 'buyer-login-page'}
    >
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center gap-2">
          <PayVerifyBrandMark
            logoUrl={platformConfig.brandLogoUrl}
            logoDataUrl={platformConfig.brandLogoDataUrl}
            variant="dark"
            size="lg"
          />
        </div>

        {/* Post-Signup Bookmark Card ("তোমার লগইন ঠিকানা") shown immediately after Step 4 */}
        {!isAdminPortal && justCreatedAccount && (
          <div
            className="bg-white rounded-3xl border-2 border-[#0F766E]/35 p-5 space-y-3 shadow-xs"
            data-testid="login-bookmark-card"
          >
            <div className="flex items-center gap-2 text-[#0B3B36] font-bold text-base">
              <Bookmark className="w-4.5 h-4.5 text-[#0F766E] shrink-0" />
              <span>তোমার লগইন ঠিকানা</span>
            </div>
            <div className="flex items-center gap-2 bg-[#FFF9EC] border border-[#E8DEC8] rounded-xl px-3 py-2.5">
              <span className="text-xs sm:text-sm font-mono font-semibold text-[#0B3B36] truncate flex-1 select-all">
                {loginBookmarkUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyLoginUrl()}
                data-testid="copy-login-url-btn"
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B3B36] hover:bg-[#0F766E] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'কপি হয়েছে' : 'লিংক কপি করুন'}
              </button>
            </div>
            <p className="text-xs sm:text-sm text-[#39504D] font-medium leading-relaxed">
              পরের বার এই ঠিকানায় এসে লগইন করবেন — বুকমার্ক করে রাখুন।
            </p>
          </div>
        )}

        {/* Clean White Login Card */}
        <div className="bg-white rounded-3xl border border-[#E8DEC8] shadow-sm p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            {isAdminPortal && (
              <span className="w-9 h-9 rounded-xl bg-[#0B3B36] text-[#F2A007] flex items-center justify-center shrink-0">
                <Shield className="w-4.5 h-4.5" />
              </span>
            )}
            <h1 className="text-xl font-bold text-[#0B3B36]">
              {isAdminPortal ? 'অ্যাডমিন পোর্টাল' : 'আপনার অ্যাকাউন্টে লগইন করুন'}
            </h1>
          </div>

          {!isAdminPortal && justCreatedAccount && (
            <div
              className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-bold flex items-center gap-2.5"
              data-testid="account-created-notice"
            >
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
              <span>অ্যাকাউন্ট তৈরি হয়েছে — এখন লগইন করুন</span>
            </div>
          )}

          {sessionExpiredMessage && !displayError && (
            <div
              className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-semibold flex items-start gap-2.5"
              data-testid="session-expired-banner"
            >
              <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5 text-amber-600" />
              <span>{sessionExpiredMessage}</span>
            </div>
          )}

          {displayError && (
            <div
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold flex items-start gap-2.5"
              data-testid="login-error-banner"
            >
              <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
              <span>{displayError}</span>
            </div>
          )}

          {activeGoogleLink && onCompletePendingGoogleLink ? (
            <form
              onSubmit={handleCompleteGoogleLink}
              className="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/50 p-4"
              data-testid="google-link-password-form"
            >
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-[#0B3B36]">
                  একই অ্যাকাউন্টে Google যুক্ত করুন
                </h2>
                <p className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-mono font-semibold">{activeGoogleLink.email}</span> ইমেইলে আগে থেকে পাসওয়ার্ড অ্যাকাউন্ট রয়েছে। আপনার সব স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ রেখে Google যুক্ত করতে একবার পাসওয়ার্ড নিশ্চিত করুন।
                </p>
              </div>

              <div>
                <label
                  htmlFor="google-link-password"
                  className="block text-xs font-bold text-[#0B3B36] mb-1.5"
                >
                  বর্তমান পাসওয়ার্ড
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#556B68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="google-link-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={linkPassword}
                    onChange={(e) => setLinkPassword(e.target.value)}
                    placeholder="আপনার বর্তমান পাসওয়ার্ড দিন"
                    className="w-full min-h-[46px] pl-10 pr-11 py-2.5 rounded-xl border border-[#DDD2BC] bg-white text-sm text-[#142523] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-[#4F6360] hover:bg-slate-100"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white font-bold text-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      লিংক হচ্ছে...
                    </>
                  ) : (
                    'পাসওয়ার্ড দিয়ে Google যুক্ত করুন'
                  )}
                </button>
                {onCancelPendingGoogleLink && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setLinkPassword('');
                      setError(null);
                      onCancelPendingGoogleLink();
                    }}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm transition-colors"
                  >
                    বাতিল
                  </button>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="portal-login-email"
                className="block text-sm font-bold text-[#0B3B36] mb-1.5"
              >
                ইমেইল
              </label>
              <div className="relative">
                <Mail className="w-4.5 h-4.5 text-[#556B68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="portal-login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[48px] pl-11 pr-4 py-3 rounded-xl border border-[#DDD2BC] bg-white text-base text-[#142523] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="portal-login-password"
                className="block text-sm font-bold text-[#0B3B36] mb-1.5"
              >
                পাসওয়ার্ড
              </label>
              <div className="relative">
                <Lock className="w-4.5 h-4.5 text-[#556B68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="portal-login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] pl-11 pr-12 py-3 rounded-xl border border-[#DDD2BC] bg-white text-base text-[#142523] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-[#4F6360] hover:bg-slate-100"
                >
                  {showPassword ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              data-testid="portal-login-submit-btn"
              className="w-full min-h-[50px] px-6 py-3.5 rounded-2xl bg-[#0F766E] hover:bg-[#0B3B36] text-white font-bold text-base shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  যাচাই হচ্ছে...
                </>
              ) : isAdminPortal ? (
                'অ্যাডমিন লগইন'
              ) : (
                'লগইন করুন'
              )}
            </button>
          </form>
          )}

          {!activeGoogleLink && (
            <>
              <div className="relative flex items-center justify-center py-1">
                <span className="h-px bg-[#EFE7D6] flex-1" />
                <span className="px-3 text-xs font-semibold text-[#647875]">অথবা</span>
                <span className="h-px bg-[#EFE7D6] flex-1" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleClick()}
                className="w-full min-h-[48px] px-4 py-3 rounded-2xl border border-[#DDD2BC] bg-white hover:bg-[#FFF9EC] text-[#142523] font-bold text-sm inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
              >
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                Google দিয়ে লগইন করুন
              </button>
            </>
          )}
        </div>

        {/* Abandoned Paid Purchase Recovery Entry Point — /login (buyer portal) ONLY */}
        {!isAdminPortal && onRecoveredPurchase && (
          <div
            className="bg-white/90 rounded-2xl border border-[#E8DEC8] px-5 py-4 text-center shadow-xs"
            data-testid="purchase-recovery-entry"
          >
            <button
              type="button"
              onClick={openRecovery}
              data-testid="open-purchase-recovery-btn"
              className="text-sm font-bold text-[#0F766E] hover:text-[#0B3B36] underline underline-offset-4 transition-colors"
            >
              পেমেন্ট করেছেন কিন্তু পাসওয়ার্ড সেট করেননি?
            </button>
          </div>
        )}
      </div>

      {/* Recovery Form: clean dedicated page on mobile (<sm), clean centered popup modal on desktop (sm+) */}
      {!isAdminPortal && onRecoveredPurchase && recoveryOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#FFF9EC] sm:bg-slate-900/45 sm:backdrop-blur-[1px] overflow-y-auto flex flex-col sm:items-center sm:justify-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="purchase-recovery-heading"
          data-testid="purchase-recovery-dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeRecovery();
          }}
        >
          {/* Mobile top header bar */}
          <div className="sm:hidden bg-[#FFF9EC] border-b border-[#E8DEC8] px-4 h-16 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={closeRecovery}
              disabled={recoveryBusy}
              className="min-h-[44px] px-2 -ml-2 rounded-xl text-sm font-bold text-[#0B3B36] inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              লগইনে ফিরুন
            </button>
            <PayVerifyBrandMark
              logoUrl={platformConfig.brandLogoUrl}
              logoDataUrl={platformConfig.brandLogoDataUrl}
              variant="dark"
              size="sm"
            />
          </div>

          <div className="w-full max-w-md mx-auto px-4 py-8 sm:p-0">
            <div className="bg-white rounded-3xl border border-[#E8DEC8] shadow-sm sm:shadow-xl p-6 sm:p-7 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="purchase-recovery-heading"
                  className="text-lg sm:text-xl font-bold text-[#0B3B36] leading-snug"
                >
                  পেমেন্ট করেছেন কিন্তু পাসওয়ার্ড সেট করেননি?
                </h2>
                <button
                  type="button"
                  onClick={closeRecovery}
                  disabled={recoveryBusy}
                  aria-label="বন্ধ করুন"
                  data-testid="close-purchase-recovery-btn"
                  className="hidden sm:inline-flex p-2 -mr-2 -mt-1 rounded-xl text-[#4F6360] hover:bg-slate-100 transition-colors shrink-0"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {recoveryError && (
                <div
                  className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold flex items-start gap-2.5"
                  data-testid="purchase-recovery-error"
                >
                  <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
                  <span>{recoveryError}</span>
                </div>
              )}

              <form onSubmit={handleRecoverySubmit} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="recovery-phone"
                    className="block text-sm font-bold text-[#0B3B36] mb-1.5"
                  >
                    মোবাইল নম্বর
                  </label>
                  <div className="relative">
                    <Phone className="w-4.5 h-4.5 text-[#556B68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="recovery-phone"
                      type="tel"
                      required
                      autoComplete="tel"
                      maxLength={20}
                      value={recoveryPhone}
                      onChange={(e) => setRecoveryPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      data-testid="recovery-phone-input"
                      className="w-full min-h-[48px] pl-11 pr-4 py-3 rounded-xl border border-[#DDD2BC] bg-white text-base font-mono text-[#142523] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="recovery-trxid"
                    className="block text-sm font-bold text-[#0B3B36] mb-1.5"
                  >
                    TrxID
                  </label>
                  <div className="relative">
                    <Receipt className="w-4.5 h-4.5 text-[#556B68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="recovery-trxid"
                      type="text"
                      required
                      autoCapitalize="characters"
                      autoComplete="off"
                      maxLength={40}
                      value={recoveryTrxId}
                      onChange={(e) => setRecoveryTrxId(e.target.value)}
                      placeholder="যেমন: BKA89M4K2P"
                      data-testid="recovery-trxid-input"
                      className="w-full min-h-[48px] pl-11 pr-4 py-3 rounded-xl border border-[#DDD2BC] bg-white text-base font-mono uppercase text-[#142523] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={recoveryBusy}
                  data-testid="recovery-submit-btn"
                  className="w-full min-h-[50px] px-6 py-3.5 rounded-2xl bg-[#0F766E] hover:bg-[#0B3B36] text-white font-bold text-base shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {recoveryBusy ? (
                    <>
                      <Loader2 className="w-4.5 h-4.5 animate-spin" />
                      খোঁজা হচ্ছে...
                    </>
                  ) : (
                    'কেনা খুঁজুন'
                  )}
                </button>
              </form>

              <p
                className="text-xs text-[#556B68] text-center font-medium"
                data-testid="purchase-recovery-hint"
              >
                পেমেন্টের ৭ দিনের মধ্যে এই সুবিধা পাওয়া যাবে।
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
