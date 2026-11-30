import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Info,
  Link2,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import {
  explainUnmatchedSmsReasonBn,
  isActivePendingSession,
  maskSmsWalletBalance,
} from '../lib/merchantTruth';
import type { PaySmsDoc } from '../types/payment';
import { TestModeBadge, WalletMethodChip } from './WalletBadge';

export const UnmatchedSmsView: React.FC = () => {
  const {
    selectedStore,
    storeSessions,
    storeSmsPartition,
    matchUnmatchedSmsToSession,
    dismissUnmatchedSms,
  } = usePayVerify();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [matchTarget, setMatchTarget] = useState<PaySmsDoc | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showSimulated, setShowSimulated] = useState(false);
  const [showUnattributed, setShowUnattributed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const unmatchedInbox = useMemo(
    () =>
      [...storeSmsPartition.storeUnmatchedRealSms].sort(
        (a, b) => b.receivedAtMs - a.receivedAtMs
      ),
    [storeSmsPartition.storeUnmatchedRealSms]
  );

  const simulatedUnmatched = useMemo(
    () =>
      [...storeSmsPartition.storeUnmatchedSimulatedSms].sort(
        (a, b) => b.receivedAtMs - a.receivedAtMs
      ),
    [storeSmsPartition.storeUnmatchedSimulatedSms]
  );

  const unattributedRealUnmatched = useMemo(
    () =>
      storeSmsPartition.unattributedRealSms
        .filter((m) => !m.dismissed && !m.matched && m.matchResult !== 'matched')
        .sort((a, b) => b.receivedAtMs - a.receivedAtMs),
    [storeSmsPartition.unattributedRealSms]
  );

  // Active (unexpired) waiting sessions of THIS store matching the exact amount of the selected SMS
  const sameAmountWaitingSessions = useMemo(() => {
    if (!matchTarget) return [];
    return storeSessions.filter(
      (s) => isActivePendingSession(s, nowMs) && s.payablePaisa === matchTarget.amountPaisa
    );
  }, [storeSessions, matchTarget, nowMs]);

  const handleAttach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchTarget || !selectedSessionId) return;
    setError(null);
    setBusy(true);
    try {
      await matchUnmatchedSmsToSession(matchTarget, selectedSessionId);
      setMatchTarget(null);
      setSelectedSessionId('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'মিলানো সম্ভব হয়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async (smsId: string) => {
    setError(null);
    setDismissingId(smsId);
    try {
      await dismissUnmatchedSms(smsId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'বাদ দেওয়া যায়নি।');
    } finally {
      setDismissingId(null);
    }
  };

  const renderSmsRow = (sms: PaySmsDoc, opts?: { isTest?: boolean }) => {
    const isExpanded = expandedId === sms.id;
    const reasonBn = opts?.isTest
      ? 'টেস্ট / সিমুলেশন SMS'
      : explainUnmatchedSmsReasonBn(sms, storeSessions, nowMs);

    return (
      <React.Fragment key={sms.id}>
        <tr className="hover:bg-slate-50/70">
          <td className="py-3.5 px-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              <WalletMethodChip method={sms.method} />
              {opts?.isTest && <TestModeBadge label="টেস্ট" />}
            </div>
          </td>
          <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums whitespace-nowrap">
            {formatBdt(sms.amountPaisa)}
          </td>
          <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
            {sms.sender || '—'}
          </td>
          <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
            {sms.trxId || '—'}
          </td>
          <td className="py-3.5 px-4 text-xs text-slate-600 max-w-[220px]">
            <span className="font-medium text-slate-700">{reasonBn}</span>
          </td>
          <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
            {formatBanglaDateTime(sms.receivedAtMs)}
          </td>
          <td className="py-3.5 px-4 text-right whitespace-nowrap">
            <div className="inline-flex items-center gap-2">
              {!opts?.isTest && (
                <button
                  type="button"
                  onClick={() => {
                    setMatchTarget(sms);
                    const exact = storeSessions.find(
                      (s) => isActivePendingSession(s, nowMs) && s.payablePaisa === sms.amountPaisa
                    );
                    setSelectedSessionId(exact?.id || '');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  সেশনে যুক্ত করুন
                </button>
              )}
              <button
                type="button"
                disabled={dismissingId === sms.id}
                onClick={() => void handleDismiss(sms.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                <EyeOff className="w-3.5 h-3.5" />
                বাদ দিন
              </button>
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : sms.id)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="মূল SMS দেখুন"
              >
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          </td>
        </tr>
        {isExpanded && (
          <tr className="bg-slate-50/70">
            <td colSpan={7} className="px-4 py-3">
              <div className="text-xs font-semibold text-slate-500 mb-1">মূল SMS বার্তা</div>
              <pre className="p-3 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-800 whitespace-pre-wrap break-words">
                {sms.raw ? maskSmsWalletBalance(sms.raw) : '(কোনো মূল টেক্সট নেই)'}
              </pre>
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">মেলেনি এমন SMS ইনবক্স</h1>
          {selectedStore && (
            <p className="text-xs text-slate-500 mt-0.5">
              শুধুমাত্র <strong>{selectedStore.name}</strong> স্টোরের অমীমাংসিত SMS
            </p>
          )}
        </div>
        <span
          className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 tabular-nums"
          data-testid="unmatched-sms-count-badge"
        >
          {unmatchedInbox.length.toLocaleString('bn-BD')}টি বাকি
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {unmatchedInbox.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              এই স্টোরে কোনো অমীমাংসিত SMS নেই
            </p>
            <p className="text-xs text-slate-400">
              সেশনের সাথে না মেলা কোনো আসল পেমেন্ট SMS এলে এখানে কারণসহ দেখা যাবে
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">ওয়ালেট</th>
                  <th className="py-3 px-4">পরিমাণ</th>
                  <th className="py-3 px-4">প্রেরক</th>
                  <th className="py-3 px-4">TrxID</th>
                  <th className="py-3 px-4">কেন মেলেনি</th>
                  <th className="py-3 px-4">আসার সময়</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {unmatchedInbox.map((sms) => renderSmsRow(sms))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Honest notice when account has unattributed SMS lacking storeId from Worker */}
      {unattributedRealUnmatched.length > 0 && (
        <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                এই অ্যাকাউন্টে আরও{' '}
                <strong>{unattributedRealUnmatched.length.toLocaleString('bn-BD')}টি</strong> SMS আছে
                যেগুলোতে সার্ভার থেকে স্টোর আইডি যুক্ত আসেনি — তাই সেগুলো কোনো নির্দিষ্ট স্টোরে যোগ করা
                হয়নি।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowUnattributed((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
            >
              {showUnattributed ? 'লুকান' : 'দেখুন'}
            </button>
          </div>
          {showUnattributed && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">ওয়ালেট</th>
                    <th className="py-2.5 px-4">পরিমাণ</th>
                    <th className="py-2.5 px-4">প্রেরক</th>
                    <th className="py-2.5 px-4">TrxID</th>
                    <th className="py-2.5 px-4">কেন মেলেনি</th>
                    <th className="py-2.5 px-4">আসার সময়</th>
                    <th className="py-2.5 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {unattributedRealUnmatched.map((sms) => renderSmsRow(sms))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Optional toggle for simulated/test SMS kept strictly outside real unmatched counts */}
      {simulatedUnmatched.length > 0 && (
        <div className="bg-orange-50/50 rounded-2xl border border-orange-200/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-orange-900">
            <div className="flex items-center gap-2 flex-wrap">
              <TestModeBadge label="টেস্ট" />
              <span>
                {simulatedUnmatched.length.toLocaleString('bn-BD')}টি টেস্ট/সিমুলেশন SMS আসল তালিকা
                থেকে আলাদা রাখা হয়েছে।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSimulated((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white text-xs font-semibold text-orange-800 hover:bg-orange-50 shrink-0"
            >
              {showSimulated ? 'লুকান' : 'টেস্ট SMS দেখুন'}
            </button>
          </div>
          {showSimulated && (
            <div className="overflow-x-auto rounded-xl border border-orange-200 bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">ওয়ালেট</th>
                    <th className="py-2.5 px-4">পরিমাণ</th>
                    <th className="py-2.5 px-4">প্রেরক</th>
                    <th className="py-2.5 px-4">TrxID</th>
                    <th className="py-2.5 px-4">ধরন</th>
                    <th className="py-2.5 px-4">আসার সময়</th>
                    <th className="py-2.5 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {simulatedUnmatched.map((sms) => renderSmsRow(sms, { isTest: true }))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Attach to same-amount active waiting session modal (selected store only) */}
      {matchTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-lg font-bold text-slate-900">সমপরিমাণ সেশনে যুক্ত করুন</h2>
              <button
                type="button"
                onClick={() => setMatchTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1 mb-4">
              <div className="flex justify-between">
                <span>পরিমাণ:</span>
                <strong className="tabular-nums">{formatBdt(matchTarget.amountPaisa)}</strong>
              </div>
              <div className="flex justify-between">
                <span>TrxID:</span>
                <strong className="font-mono">{matchTarget.trxId}</strong>
              </div>
              <div className="flex justify-between">
                <span>প্রেরক:</span>
                <strong className="font-mono">{matchTarget.sender}</strong>
              </div>
            </div>

            {sameAmountWaitingSessions.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 mb-4">
                এই স্টোরে ঠিক <strong>{formatBdt(matchTarget.amountPaisa)}</strong> পরিমাণের কোনো
                সক্রিয় অপেক্ষমাণ সেশন বর্তমানে নেই।
              </div>
            ) : (
              <form onSubmit={handleAttach} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    অপেক্ষমাণ সেশন বাছাই করুন
                  </label>
                  <select
                    required
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="">— সেশন বাছাই করুন —</option>
                    {sameAmountWaitingSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.orderId} · {s.method.toUpperCase()} · {formatBdt(s.payablePaisa)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMatchTarget(null)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !selectedSessionId}
                    className="px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
                  >
                    {busy ? 'মিলানো হচ্ছে...' : 'ম্যানুয়াল ম্যাচ নিশ্চিত করুন'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
