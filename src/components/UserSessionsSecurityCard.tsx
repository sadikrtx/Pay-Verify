import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  History,
  Laptop,
  LogOut,
  Monitor,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import { formatBanglaDateTime } from '../lib/money';
import type { BrowserSessionDoc, PayActivityDoc } from '../types/payment';

export interface UserSessionsSecurityCardProps {
  userSessions: BrowserSessionDoc[];
  currentBrowserSessionId: string | null;
  loginHistory: PayActivityDoc[];
  latestSignInMs: number | null;
  tokensRevokedAtMs?: number | null;
  newDeviceLoginAlert?: boolean;
  onDismissNewDeviceLoginAlert?: () => void;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onRevokeOtherSessions: () => Promise<number>;
  onSignOutAll: () => Promise<void>;
  onSignedOut?: () => void;
  storeLifecycleLogs?: PayActivityDoc[];
  testId?: string;
}

function isMobileOsLabel(os: string): boolean {
  return /android|ios|iphone|ipad/i.test(os);
}

export const UserSessionsSecurityCard: React.FC<UserSessionsSecurityCardProps> = ({
  userSessions,
  currentBrowserSessionId,
  loginHistory,
  latestSignInMs,
  tokensRevokedAtMs = null,
  newDeviceLoginAlert = false,
  onDismissNewDeviceLoginAlert,
  onRevokeSession,
  onRevokeOtherSessions,
  onSignOutAll,
  onSignedOut,
  storeLifecycleLogs,
  testId = 'login-security-section',
}) => {
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeSessions = useMemo(() => {
    const active = userSessions.filter((s) => s.status === 'active');
    return [...active].sort((a, b) => {
      if (a.id === currentBrowserSessionId) return -1;
      if (b.id === currentBrowserSessionId) return 1;
      return b.lastActiveAtMs - a.lastActiveAtMs;
    });
  }, [userSessions, currentBrowserSessionId]);

  const otherActiveCount = useMemo(
    () => activeSessions.filter((s) => s.id !== currentBrowserSessionId).length,
    [activeSessions, currentBrowserSessionId]
  );

  const anyBusy = Boolean(revokingSessionId) || revokingOthers || revokingAll;

  const handleRevokeOne = async (session: BrowserSessionDoc) => {
    setActionNotice(null);
    setActionError(null);
    setRevokingSessionId(session.id);
    try {
      await onRevokeSession(session.id);
      if (session.id === currentBrowserSessionId) {
        onSignedOut?.();
        return;
      }
      setActionNotice(`"${session.deviceLabel}" সেশনটি লগআউট করা হয়েছে।`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'সেশনটি লগআউট করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setActionNotice(null);
    setActionError(null);
    setRevokingOthers(true);
    try {
      const count = await onRevokeOtherSessions();
      if (count > 0) {
        setActionNotice(
          `অন্য ${count.toLocaleString('bn-BD')}টি ব্রাউজার/ডিভাইস সেশন থেকে লগআউট করা হয়েছে। বর্তমান ট্যাব সক্রিয় রয়েছে।`
        );
      } else {
        setActionNotice('বর্তমান ট্যাব ছাড়া অন্য কোনো সক্রিয় সেশন নেই।');
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'অন্যান্য সেশন লগআউট করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleSignOutAll = async () => {
    setActionNotice(null);
    setActionError(null);
    setRevokingAll(true);
    try {
      await onSignOutAll();
      setActionNotice('সব ব্রাউজার ও ডিভাইস থেকে সেশন বাতিল করা হয়েছে।');
      onSignedOut?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'সব জায়গা থেকে লগআউট করা যায়নি।'
      );
    } finally {
      setRevokingAll(false);
    }
  };

  return (
    <div
      className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-5"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-indigo-700" />
          <h2 className="text-base font-bold text-slate-900">লগইন ও সেশন নিরাপত্তা</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={anyBusy || otherActiveCount === 0}
            onClick={() => void handleRevokeOthers()}
            data-testid="logout-other-sessions-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <LogOut className="w-3.5 h-3.5 text-slate-500" />
            {revokingOthers
              ? 'বাতিল হচ্ছে...'
              : `অন্য সব সেশন লগআউট করুন${otherActiveCount > 0 ? ` (${otherActiveCount.toLocaleString('bn-BD')})` : ''}`}
          </button>
          <button
            type="button"
            disabled={anyBusy}
            onClick={() => void handleSignOutAll()}
            data-testid="signout-all-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            {revokingAll ? 'লগআউট হচ্ছে...' : 'সব জায়গা থেকে লগআউট করুন'}
          </button>
        </div>
      </div>

      {newDeviceLoginAlert && (
        <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              নতুন ডিভাইস বা ব্রাউজার থেকে সাইন ইন শনাক্ত হয়েছে। এটি আপনি না হলে এখনই সংশ্লিষ্ট সেশন বা “সব জায়গা থেকে লগআউট করুন” চাপুন এবং পাসওয়ার্ড বদলান।
            </span>
          </div>
          {onDismissNewDeviceLoginAlert && (
            <button
              type="button"
              onClick={onDismissNewDeviceLoginAlert}
              className="text-amber-800 hover:text-amber-950 shrink-0"
              aria-label="বিজ্ঞপ্তি সরান"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {actionError}
        </div>
      )}

      {actionNotice && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
          <div className="text-slate-500">সক্রিয় ব্রাউজার সেশন</div>
          <div
            className="font-semibold text-slate-900 mt-1 flex items-center gap-1.5"
            data-testid="active-sessions-count"
          >
            <Monitor className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              {activeSessions.length > 0
                ? `${activeSessions.length.toLocaleString('bn-BD')}টি সক্রিয়`
                : 'এই ব্রাউজার (সক্রিয়)'}
            </span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
          <div className="text-slate-500">সর্বশেষ সাইন ইন</div>
          <div
            className="font-semibold text-slate-900 mt-1"
            data-testid="account-latest-signin"
          >
            {latestSignInMs ? formatBanglaDateTime(latestSignInMs) : '—'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
          <div className="text-slate-500">সব ডিভাইস থেকে লগআউট</div>
          <div className="font-semibold text-slate-900 mt-1">
            {tokensRevokedAtMs ? formatBanglaDateTime(tokensRevokedAtMs) : 'এখনো করা হয়নি'}
          </div>
        </div>
      </div>

      {/* Active Sessions & Devices List */}
      <div className="space-y-2.5" data-testid="active-sessions-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-700">সক্রিয় ডিভাইস ও ব্রাউজার তালিকা</div>
          <span className="text-[11px] text-slate-500">
            প্রতিটি ট্যাব ও ব্রাউজার আলাদাভাবে নিরাপদ সেশনে চলে
          </span>
        </div>

        {activeSessions.length === 0 ? (
          <div className="text-xs text-slate-400 py-3 px-4 border border-slate-200 rounded-xl bg-slate-50/50">
            বর্তমান ব্রাউজার ট্যাব ছাড়া অন্য কোনো সক্রিয় সেশন পাওয়া যায়নি
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {activeSessions.map((session) => {
              const isCurrent = session.id === currentBrowserSessionId;
              const isMobile = isMobileOsLabel(session.os);
              const isRevokingThis = revokingSessionId === session.id;
              return (
                <div
                  key={session.id}
                  data-testid={`active-session-row-${session.id}`}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white text-xs"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                      {isMobile ? (
                        <Smartphone className="w-4 h-4" />
                      ) : (
                        <Laptop className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">
                          {session.deviceLabel || `${session.browser} · ${session.os}`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            session.portal === 'admin'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-teal-50 text-teal-800 border-teal-200'
                          }`}
                        >
                          {session.portal === 'admin' ? 'অ্যাডমিন পোর্টাল' : 'মার্চেন্ট পোর্টাল'}
                        </span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            বর্তমান ট্যাব
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>লগইন: {formatBanglaDateTime(session.createdAtMs)}</span>
                        <span>·</span>
                        <span>সর্বশেষ সক্রিয়: {formatBanglaDateTime(session.lastActiveAtMs)}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => void handleRevokeOne(session)}
                    data-testid={`revoke-session-btn-${session.id}`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 shrink-0 self-start sm:self-center"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{isRevokingThis ? 'লগআউট হচ্ছে...' : 'লগআউট করুন'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Login History Table */}
      <div className="space-y-2" data-testid="login-history-list">
        <div className="text-xs font-semibold text-slate-700">সাম্প্রতিক লগইন ইতিহাস</div>
        {loginHistory.length === 0 ? (
          <div className="text-xs text-slate-400 py-3">
            এখনো কোনো অতিরিক্ত লগইন ইতিহাস রেকর্ড হয়নি
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {loginHistory.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-800">
                    {entry.deviceInfo || entry.detail}
                  </div>
                  {entry.ip && (
                    <div className="text-[11px] text-slate-500 font-mono">IP: {entry.ip}</div>
                  )}
                </div>
                <span className="text-slate-500">{formatBanglaDateTime(entry.createdAtMs)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Optional Store Lifecycle Activity Log (Prompt 65) */}
      {storeLifecycleLogs && (
        <div
          className="space-y-2 pt-2 border-t border-slate-100"
          data-testid="merchant-store-lifecycle-log"
        >
          <div className="text-xs font-semibold text-slate-700">সাম্প্রতিক স্টোর কার্যক্রম</div>
          {storeLifecycleLogs.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">
              এখনো কোনো স্টোর কার্যক্রম রেকর্ড হয়নি
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {storeLifecycleLogs.map((entry) => (
                <div
                  key={entry.id}
                  data-testid={`merchant-lifecycle-log-item-${entry.id}`}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                >
                  <span className="font-semibold text-slate-800">{entry.detail}</span>
                  <span className="text-slate-500">{formatBanglaDateTime(entry.createdAtMs)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
