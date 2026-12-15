import React, { useState } from 'react';
import { CheckCircle2, Loader2, LogOut, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import { SUPER_ADMIN_EMAIL_VERIFICATION_REQUIRED_BN } from '../lib/adminAccess';

interface SuperAdminVerificationScreenProps {
  email: string | null;
  onResend: () => Promise<void>;
  onSignOut: () => void;
}

export const SuperAdminVerificationScreen: React.FC<SuperAdminVerificationScreenProps> = ({
  email,
  onResend,
  onSignOut,
}) => {
  const [resending, setResending] = useState(false);
  const [resentMessage, setResentMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleResend = async () => {
    setResending(true);
    setResentMessage(null);
    setErrorMessage(null);
    try {
      await onResend();
      setResentMessage('যাচাই লিংক আবার পাঠানো হয়েছে। অনুগ্রহ করে ইনবক্স ও স্প্যাম ফোল্ডার দেখুন।');
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message
          : 'যাচাই লিংক পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।';
      setErrorMessage(msg);
    } finally {
      setResending(false);
    }
  };

  return (
    <div
      data-testid="super-admin-email-verification-screen"
      className="min-h-screen bg-[#F6F8F7] text-[#334155] flex flex-col items-center justify-center px-4 py-10"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-4">
          <PayVerifyBrandMark mode="full" size="md" />
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[#B45309]">
            <Mail className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-[#0F172A]">
              ইমেইল যাচাই প্রয়োজন
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              {SUPER_ADMIN_EMAIL_VERIFICATION_REQUIRED_BN}
            </p>
          </div>
        </div>

        {email && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-center">
            <p className="text-xs text-slate-500">অ্যাকাউন্ট ইমেইল</p>
            <p className="text-sm font-medium text-[#0F172A] break-all mt-0.5">{email}</p>
          </div>
        )}

        {resentMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs text-emerald-800"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{resentMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-xs text-rose-800"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            data-testid="super-admin-resend-verification-btn"
            onClick={handleResend}
            disabled={resending}
            className="w-full h-11 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {resending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>আবার যাচাই লিংক পাঠান</span>
          </button>

          <button
            type="button"
            data-testid="super-admin-verification-signout-btn"
            onClick={onSignOut}
            disabled={resending}
            className="w-full h-11 rounded-xl bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-200 text-sm font-medium transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>সাইন আউট</span>
          </button>
        </div>
      </div>
    </div>
  );
};
