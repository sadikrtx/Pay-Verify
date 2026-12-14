import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { formatBanglaDateTime } from '../lib/money';

export const AccountAuthSecurityCard: React.FC = () => {
  const {
    account,
    user,
    authMetadata,
    linkGoogleAccount,
    unlinkGoogleAccount,
    changeOrSetAccountPassword,
    requestAccountEmailChange,
    refreshAuthUserStatus,
  } = usePayVerify();

  // Google linking states
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleSuccess, setGoogleSuccess] = useState<string | null>(null);
  const [confirmUnlinkGoogle, setConfirmUnlinkGoogle] = useState(false);

  // Password set / change states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Email change states
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);
  const [refreshingEmail, setRefreshingEmail] = useState(false);

  if (!account) return null;

  const currentEmail = (user?.email || account.email || '').trim().toLowerCase();
  const pendingEmailChange = account.pendingEmailChange || null;
  const googleNeedsRebind =
    authMetadata.hasGoogleProvider && !authMetadata.googleEmailMatchesAccount;

  const handleLinkGoogle = async () => {
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleBusy(true);
    try {
      const res = await linkGoogleAccount();
      setGoogleSuccess(
        `Google অ্যাকাউন্ট (${res.linkedEmail}) সফলভাবে যুক্ত হয়েছে। এখন ইমেইল/পাসওয়ার্ড বা Google—যেকোনোটি দিয়ে একই অ্যাকাউন্টে লগইন করতে পারবেন।`
      );
      setConfirmUnlinkGoogle(false);
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Google যুক্ত করা যায়নি।');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleBusy(true);
    try {
      await unlinkGoogleAccount();
      setGoogleSuccess('Google সংযোগ বিচ্ছিন্ন করা হয়েছে। আপনার ইমেইল ও পাসওয়ার্ড লগইন সচল আছে।');
      setConfirmUnlinkGoogle(false);
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Google বিচ্ছিন্ন করা যায়নি।');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    setPasswordBusy(true);
    try {
      const res = await changeOrSetAccountPassword({
        currentPassword: authMetadata.hasPasswordProvider ? currentPassword : undefined,
        newPassword,
        confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(
        res.mode === 'set'
          ? 'নতুন পাসওয়ার্ড সেট হয়েছে। এখন ইমেইল/পাসওয়ার্ড এবং Google—উভয়ভাবেই একই অ্যাকাউন্টে লগইন করতে পারবেন।'
          : 'আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।'
      );
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'পাসওয়ার্ড আপডেট করা যায়নি।');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleEmailChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailSuccess(null);
    setEmailBusy(true);
    try {
      const res = await requestAccountEmailChange({
        newEmail,
        currentPassword: authMetadata.hasPasswordProvider ? emailCurrentPassword : undefined,
      });
      setNewEmail('');
      setEmailCurrentPassword('');
      const googleHint = res.hadGoogleLinked
        ? ' নতুন ইমেইল যাচাই হলে Google সংযোগ নতুন ইমেইলের সাথে আপডেট করে নিতে পারবেন।'
        : '';
      setEmailSuccess(
        `নতুন ইমেইল (${res.newEmail})-এ ভেরিফিকেশন লিংক পাঠানো হয়েছে এবং পুরনো ইমেইল (${res.previousEmail})-এ নিরাপত্তা নোটিশ দেওয়া হয়েছে। নতুন ইমেইলের লিংকে ক্লিক করার পরই ইমেইল পরিবর্তন হবে—আপনার সব স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ থাকবে।${googleHint}`
      );
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'ইমেইল পরিবর্তনের অনুরোধ ব্যর্থ হয়েছে।');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRefreshEmailStatus = async () => {
    setEmailError(null);
    setEmailSuccess(null);
    setRefreshingEmail(true);
    try {
      const res = await refreshAuthUserStatus();
      if (res.emailSynced) {
        setEmailSuccess(
          `ইমেইল পরিবর্তন সফলভাবে কার্যকর হয়েছে (${res.currentEmail})। আপনার সব স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ আছে।`
        );
      } else {
        setEmailSuccess(
          'এখনো নতুন ইমেইলের ভেরিফিকেশন সম্পন্ন হয়নি। নতুন ইমেইলের ইনবক্স থেকে লিংকে ক্লিক করে আবার রিফ্রেশ করুন।'
        );
      }
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'স্ট্যাটাস যাচাই করা যায়নি।');
    } finally {
      setRefreshingEmail(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-base font-bold text-slate-900">
              লগইন পদ্ধতি, Google সংযোগ ও ইমেইল নিরাপত্তা
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            একই ইমেইলে পাসওয়ার্ড ও Google—উভয় লগইন একটি অ্যাকাউন্টেই যুক্ত রাখুন। স্টোর, প্ল্যান ও API কী সবসময় অক্ষুণ্ণ থাকবে।
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
          <Mail className="w-3.5 h-3.5 text-slate-500" />
          <span className="font-mono text-[11px]">{currentEmail}</span>
        </span>
      </div>

      {/* Section 1: Linked Providers & Google Connect/Unlink */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">সংযুক্ত লগইন পদ্ধতি</h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Email & Password Provider Card */}
          <div className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/40">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-slate-700" />
                  <span className="text-sm font-semibold text-slate-900">ইমেইল ও পাসওয়ার্ড</span>
                </div>
                <p className="text-xs text-slate-500">
                  {authMetadata.hasPasswordProvider
                    ? 'ইমেইল ও পাসওয়ার্ড দিয়ে লগইন সচল আছে।'
                    : 'আপনি বর্তমানে শুধুমাত্র Google দিয়ে লগইন করছেন। নিচে থেকে পাসওয়ার্ড সেট করতে পারেন।'}
                </p>
              </div>
              <span
                className={`shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                  authMetadata.hasPasswordProvider
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {authMetadata.hasPasswordProvider ? 'সেট করা আছে' : 'সেট করা নেই'}
              </span>
            </div>
          </div>

          {/* Google Provider Card */}
          <div className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/40">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                  <span className="text-sm font-semibold text-slate-900">Google অ্যাকাউন্ট</span>
                </div>
                {authMetadata.hasGoogleProvider ? (
                  <p className="text-xs text-slate-600 break-all">
                    সংযুক্ত: <span className="font-mono">{authMetadata.googleEmail || currentEmail}</span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    শুধুমাত্র আপনার বর্তমান ইমেইল ({currentEmail}) দিয়েই Google যুক্ত করা যাবে।
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                  authMetadata.hasGoogleProvider && authMetadata.googleEmailMatchesAccount
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : googleNeedsRebind
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {authMetadata.hasGoogleProvider
                  ? authMetadata.googleEmailMatchesAccount
                    ? 'সংযুক্ত'
                    : 'আপডেট প্রয়োজন'
                  : 'যুক্ত নেই'}
              </span>
            </div>

            {googleNeedsRebind && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                ইমেইল পরিবর্তনের পর Google সংযোগটি পুরনো ইমেইলে আছে। নতুন ইমেইল ({currentEmail}) দিয়ে পুনরায় Google যুক্ত করুন।
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(!authMetadata.hasGoogleProvider || googleNeedsRebind) && (
                <button
                  type="button"
                  onClick={handleLinkGoogle}
                  disabled={googleBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 rounded-lg transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {googleBusy
                    ? 'যুক্ত হচ্ছে...'
                    : googleNeedsRebind
                      ? 'নতুন ইমেইলে Google যুক্ত করুন'
                      : 'Google যুক্ত করুন'}
                </button>
              )}

              {authMetadata.hasGoogleProvider && !confirmUnlinkGoogle && (
                <button
                  type="button"
                  onClick={() => {
                    setGoogleError(null);
                    setGoogleSuccess(null);
                    setConfirmUnlinkGoogle(true);
                  }}
                  disabled={googleBusy || !authMetadata.canUnlinkGoogle}
                  title={
                    !authMetadata.canUnlinkGoogle
                      ? 'Google বিচ্ছিন্ন করতে আগে পাসওয়ার্ড সেট করুন'
                      : 'Google সংযোগ বিচ্ছিন্ন করুন'
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-300 rounded-lg transition-colors"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Google বিচ্ছিন্ন করুন
                </button>
              )}

              {authMetadata.hasGoogleProvider && confirmUnlinkGoogle && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-700 font-medium">নিশ্চিত বিচ্ছিন্ন করবেন?</span>
                  <button
                    type="button"
                    onClick={handleUnlinkGoogle}
                    disabled={googleBusy}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-lg"
                  >
                    {googleBusy ? 'অপেক্ষা করুন...' : 'হ্যাঁ, বিচ্ছিন্ন করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmUnlinkGoogle(false)}
                    disabled={googleBusy}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg"
                  >
                    বাতিল
                  </button>
                </div>
              )}
            </div>

            {authMetadata.hasGoogleProvider && !authMetadata.canUnlinkGoogle && (
              <p className="text-[11px] text-slate-500">
                Google বিচ্ছিন্ন করার আগে নিচে একটি পাসওয়ার্ড সেট করুন।
              </p>
            )}
          </div>
        </div>

        {googleError && (
          <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{googleError}</span>
          </div>
        )}
        {googleSuccess && (
          <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{googleSuccess}</span>
          </div>
        )}
      </div>

      {/* Section 2 & Section 3: Balanced 2-Column Desktop Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
        {/* Password Change or Set Password */}
        <form
          onSubmit={handlePasswordSubmit}
          className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {authMetadata.hasPasswordProvider ? 'পাসওয়ার্ড পরিবর্তন' : 'পাসওয়ার্ড সেট করুন'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {authMetadata.hasPasswordProvider
                  ? 'পাসওয়ার্ড পরিবর্তন করতে বর্তমান পাসওয়ার্ড নিশ্চিত করুন।'
                  : 'Google অ্যাকাউন্টের জন্য পাসওয়ার্ড সেট করলে ইমেইল ও পাসওয়ার্ড দিয়েও লগইন করতে পারবেন।'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="text-xs text-slate-500 hover:text-slate-700 inline-flex items-center gap-1 shrink-0"
              aria-label={showPasswords ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? 'লুকান' : 'দেখুন'}</span>
            </button>
          </div>

          {authMetadata.hasPasswordProvider && (
            <div className="space-y-1.5">
              <label
                htmlFor="acct-current-password"
                className="block text-xs font-medium text-slate-700"
              >
                বর্তমান পাসওয়ার্ড <span className="text-rose-600">*</span>
              </label>
              <input
                id="acct-current-password"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="আপনার বর্তমান পাসওয়ার্ড"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                required
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="acct-new-password" className="block text-xs font-medium text-slate-700">
              নতুন পাসওয়ার্ড <span className="text-rose-600">*</span>
            </label>
            <input
              id="acct-new-password"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="acct-confirm-password"
              className="block text-xs font-medium text-slate-700"
            >
              নতুন পাসওয়ার্ড নিশ্চিত করুন <span className="text-rose-600">*</span>
            </label>
            <input
              id="acct-confirm-password"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="আবার নতুন পাসওয়ার্ড লিখুন"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              required
            />
          </div>

          {!authMetadata.hasPasswordProvider && (
            <p className="text-[11px] text-slate-500">
              পাসওয়ার্ড সেট করার সময় নিরাপত্তার জন্য Google অ্যাকাউন্ট একবার পুনরায় যাচাই করা হবে।
            </p>
          )}

          {passwordError && (
            <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}
          {passwordSuccess && (
            <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={passwordBusy}
            className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 rounded-lg transition-colors"
          >
            {passwordBusy
              ? 'সংরক্ষণ হচ্ছে...'
              : authMetadata.hasPasswordProvider
                ? 'পাসওয়ার্ড পরিবর্তন করুন'
                : 'পাসওয়ার্ড সেট করুন'}
          </button>
        </form>

        {/* Email / Gmail Transfer */}
        <form
          onSubmit={handleEmailChangeSubmit}
          className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">ইমেইল পরিবর্তন</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              নতুন ইমেইলে ভেরিফিকেশন লিংক এবং পুরনো ইমেইলে নোটিশ পাঠানো হবে। যাচাই সম্পন্ন হলেই ইমেইল পরিবর্তন হবে—সব স্টোর, প্ল্যান ও API কী অক্ষুণ্ণ থাকবে।
            </p>
          </div>

          {pendingEmailChange && pendingEmailChange.newEmail !== currentEmail && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs text-amber-900 space-y-0.5">
                  <p className="font-semibold">
                    যাচাই অপেক্ষমাণ: <span className="font-mono">{pendingEmailChange.newEmail}</span>
                  </p>
                  <p className="text-[11px] text-amber-800">
                    অনুরোধ: {formatBanglaDateTime(pendingEmailChange.requestedAtMs)} • যাচাই না হওয়া পর্যন্ত{' '}
                    <span className="font-mono">{currentEmail}</span> সক্রিয় থাকবে।
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRefreshEmailStatus}
                disabled={refreshingEmail}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingEmail ? 'animate-spin' : ''}`} />
                {refreshingEmail ? 'যাচাই হচ্ছে...' : 'ভেরিফিকেশন রিফ্রেশ করুন'}
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="acct-new-email" className="block text-xs font-medium text-slate-700">
              নতুন ইমেইল ঠিকানা <span className="text-rose-600">*</span>
            </label>
            <input
              id="acct-new-email"
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="new-email@gmail.com"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              required
            />
          </div>

          {authMetadata.hasPasswordProvider ? (
            <div className="space-y-1.5">
              <label
                htmlFor="acct-email-password"
                className="block text-xs font-medium text-slate-700"
              >
                বর্তমান পাসওয়ার্ড <span className="text-rose-600">*</span>
              </label>
              <input
                id="acct-email-password"
                type="password"
                autoComplete="current-password"
                value={emailCurrentPassword}
                onChange={(e) => setEmailCurrentPassword(e.target.value)}
                placeholder="নিশ্চিত করতে বর্তমান পাসওয়ার্ড দিন"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                required
              />
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              ইমেইল পরিবর্তনের অনুরোধ পাঠানোর আগে নিরাপত্তার জন্য Google অ্যাকাউন্ট একবার পুনরায় যাচাই করা হবে।
            </p>
          )}

          {emailError && (
            <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{emailError}</span>
            </div>
          )}
          {emailSuccess && (
            <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{emailSuccess}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={emailBusy}
            className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 rounded-lg transition-colors"
          >
            {emailBusy ? 'ভেরিফিকেশন লিংক পাঠানো হচ্ছে...' : 'ভেরিফিকেশন লিংক পাঠান'}
          </button>
        </form>
      </div>
    </div>
  );
};
