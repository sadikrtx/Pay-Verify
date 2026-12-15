import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Link2,
  MessageSquare,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import {
  resolvePrimaryOrderId,
  resolveSecondaryMerchantOrderId,
  toBanglaDigits,
} from '../lib/checkoutFlow';
import { maskSmsWalletBalance } from '../lib/merchantTruth';
import {
  buildPlatformActivitySummary,
  buildPlatformSessionActivityRows,
  buildPlatformSmsLogRows,
  getPlatformUnmatchedSms,
  type PlatformVerificationState,
} from '../lib/platformActivity';
import {
  WALLET_META,
  type PaySessionDoc,
  type PaySmsDoc,
  type SmsMatchResult,
} from '../types/payment';
import { PaymentLogo } from './PaymentLogo';
import { SmsMatchChip, WalletMethodChip } from './WalletBadge';

type ActivitySubTab = 'sessions' | 'unmatched_sms' | 'sms_log';
type SessionFilter = 'all' | PlatformVerificationState;
type SmsLogFilter = 'all' | SmsMatchResult;

function verificationPillClasses(state: PlatformVerificationState): string {
  switch (state) {
    case 'matched':
      return 'bg-emerald-50 border-emerald-200 text-emerald-800';
    case 'unmatched':
      return 'bg-rose-50 border-rose-200 text-rose-800';
    case 'waiting':
      return 'bg-amber-50 border-amber-200 text-amber-900';
  }
}

export const PlatformStoreActivitySection: React.FC = () => {
  const {
    platformStoreSessions,
    platformStoreSms,
    subscriptionPurchases,
    allAccounts,
    canAdmin,
    adminVerifyOrNotePaymentSession,
    adminDeletePaymentSession,
    adminMatchPlatformSmsToSession,
    adminDismissPlatformSms,
  } = usePayVerify();

  const [subTab, setSubTab] = useState<ActivitySubTab>('sessions');
  const [sessionFilter, setSessionFilter] = useState<SessionFilter>('all');
  const [sessionSearch, setSessionSearch] = useState('');
  const [smsLogFilter, setSmsLogFilter] = useState<SmsLogFilter>('all');
  const [smsLogSearch, setSmsLogSearch] = useState('');
  const [expandedSmsId, setExpandedSmsId] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Manual Verify / Note modal state
  const [verifyTarget, setVerifyTarget] = useState<PaySessionDoc | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<'paid' | 'waiting' | 'cancelled' | 'failed'>(
    'paid'
  );
  const [verifyTrxId, setVerifyTrxId] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Delete session confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<PaySessionDoc | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Unmatched SMS manual match modal state
  const [matchSmsTarget, setMatchSmsTarget] = useState<PaySmsDoc | null>(null);
  const [matchSessionId, setMatchSessionId] = useState('');
  const [matchBusy, setMatchBusy] = useState(false);
  const [dismissBusyId, setDismissBusyId] = useState<string | null>(null);

  const canEditPay = canAdmin('payments', 'edit');
  const canDeletePay = canAdmin('payments', 'delete');

  const nowMs = Date.now();

  const sessionRows = useMemo(
    () =>
      buildPlatformSessionActivityRows({
        sessions: platformStoreSessions,
        purchases: subscriptionPurchases,
        smsList: platformStoreSms,
        accounts: allAccounts,
        nowMs,
      }),
    [platformStoreSessions, subscriptionPurchases, platformStoreSms, allAccounts, nowMs]
  );

  const platformSessionIds = useMemo(
    () => new Set(sessionRows.map((r) => r.session.id)),
    [sessionRows]
  );

  const unmatchedSms = useMemo(
    () => getPlatformUnmatchedSms(platformStoreSms, platformSessionIds),
    [platformStoreSms, platformSessionIds]
  );

  const smsLogRows = useMemo(
    () =>
      buildPlatformSmsLogRows(
        platformStoreSms,
        sessionRows.map((r) => r.session)
      ),
    [platformStoreSms, sessionRows]
  );

  const summary = useMemo(
    () =>
      buildPlatformActivitySummary({
        rows: sessionRows,
        unmatchedSms,
        nowMs,
      }),
    [sessionRows, unmatchedSms, nowMs]
  );

  const matchableSessions = useMemo(
    () => sessionRows.filter((r) => r.session.status !== 'paid').map((r) => r.session),
    [sessionRows]
  );

  const filteredSessionRows = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    return sessionRows.filter((row) => {
      if (sessionFilter !== 'all' && row.verification.state !== sessionFilter) return false;
      if (!q) return true;
      return (
        (row.payerName || '').toLowerCase().includes(q) ||
        (row.payerPhone || '').toLowerCase().includes(q) ||
        (row.payerEmail || '').toLowerCase().includes(q) ||
        (row.session.displayOrderId || '').toLowerCase().includes(q) ||
        row.session.orderId.toLowerCase().includes(q) ||
        row.session.id.toLowerCase().includes(q) ||
        (row.session.trxId || '').toLowerCase().includes(q) ||
        (row.planSummary || '').toLowerCase().includes(q)
      );
    });
  }, [sessionRows, sessionFilter, sessionSearch]);

  const filteredSmsLogRows = useMemo(() => {
    const q = smsLogSearch.trim().toLowerCase();
    return smsLogRows.filter((row) => {
      if (smsLogFilter !== 'all' && row.sms.matchResult !== smsLogFilter) return false;
      if (!q) return true;
      return (
        row.sms.trxId.toLowerCase().includes(q) ||
        row.sms.sender.toLowerCase().includes(q) ||
        row.sms.raw.toLowerCase().includes(q) ||
        (row.matchedSession?.displayOrderId || '').toLowerCase().includes(q) ||
        (row.matchedSession?.orderId || '').toLowerCase().includes(q)
      );
    });
  }, [smsLogRows, smsLogFilter, smsLogSearch]);

  const openVerifyModal = (session: PaySessionDoc) => {
    setActionError(null);
    setActionSuccess(null);
    setVerifyTarget(session);
    setVerifyStatus(session.status === 'expired' ? 'failed' : session.status);
    setVerifyTrxId(session.trxId || '');
    setVerifyNote(session.manualNote || '');
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setActionError(null);
    setActionSuccess(null);
    setVerifyBusy(true);
    try {
      await adminVerifyOrNotePaymentSession(verifyTarget.id, {
        status: verifyStatus,
        trxId: verifyTrxId.trim() || null,
        manualNote: verifyNote,
      });
      setVerifyTarget(null);
      setActionSuccess('সেশন আপডেট করা হয়েছে।');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'সেশন আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionError(null);
    setActionSuccess(null);
    setDeleteBusy(true);
    try {
      const primaryOrderLabel = resolvePrimaryOrderId(deleteTarget);
      await adminDeletePaymentSession(
        deleteTarget.id,
        `অর্ডার ${primaryOrderLabel} মুছে ফেলা হয়েছে`
      );
      setActionSuccess(`সেশন (${primaryOrderLabel}) মুছে ফেলা হয়েছে।`);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'সেশন মুছে ফেলা যায়নি।');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleConfirmMatchSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchSmsTarget || !matchSessionId) return;
    setActionError(null);
    setActionSuccess(null);
    setMatchBusy(true);
    try {
      await adminMatchPlatformSmsToSession(matchSmsTarget, matchSessionId);
      setMatchSmsTarget(null);
      setMatchSessionId('');
      setActionSuccess('SMS সেশনের সাথে মিলিয়ে দেওয়া হয়েছে।');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'SMS মেলানো যায়নি।');
    } finally {
      setMatchBusy(false);
    }
  };

  const handleDismissSms = async (smsId: string) => {
    setActionError(null);
    setActionSuccess(null);
    setDismissBusyId(smsId);
    try {
      await adminDismissPlatformSms(smsId);
      setActionSuccess('SMS বাদ দেওয়া হয়েছে।');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'SMS বাদ দেওয়া যায়নি।');
    } finally {
      setDismissBusyId(null);
    }
  };

  return (
    <section
      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5"
      data-testid="platform-store-activity-section"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="w-5 h-5 text-teal-700 shrink-0" />
          <h2 className="text-lg font-bold text-slate-900">লেনদেন ও SMS</h2>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 tabular-nums">
          মোট {toBanglaDigits(String(summary.totalSessionsCount))}টি সেশন
        </span>
      </div>

      {/* Top 3 Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div
          className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200/80"
          data-testid="platform-activity-today-count"
        >
          <div className="text-[11px] sm:text-xs font-semibold text-slate-500">আজকের সেশন</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {toBanglaDigits(String(summary.todaySessionsCount))}
          </div>
        </div>
        <div
          className="p-3.5 sm:p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80"
          data-testid="platform-activity-matched-count"
        >
          <div className="text-[11px] sm:text-xs font-semibold text-emerald-800">SMS মিলেছে</div>
          <div className="text-xl sm:text-2xl font-bold text-emerald-900 tabular-nums mt-1">
            {toBanglaDigits(String(summary.smsMatchedCount))}
          </div>
        </div>
        <div
          className="p-3.5 sm:p-4 rounded-xl bg-rose-50/70 border border-rose-200/80"
          data-testid="platform-activity-unmatched-count"
        >
          <div className="text-[11px] sm:text-xs font-semibold text-rose-800">SMS মেলেনি</div>
          <div className="text-xl sm:text-2xl font-bold text-rose-900 tabular-nums mt-1">
            {toBanglaDigits(String(summary.smsUnmatchedCount))}
          </div>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Segmented Sub-Tabs: লাইভ সেশন | মেলেনি এমন SMS | SMS লগ */}
      <div className="flex items-center gap-2 flex-wrap border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('sessions')}
          data-testid="platform-activity-tab-sessions"
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${
            subTab === 'sessions'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          লাইভ সেশন ({toBanglaDigits(String(sessionRows.length))})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('unmatched_sms')}
          data-testid="platform-activity-tab-unmatched"
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${
            subTab === 'unmatched_sms'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          মেলেনি এমন SMS ({toBanglaDigits(String(unmatchedSms.length))})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('sms_log')}
          data-testid="platform-activity-tab-sms-log"
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${
            subTab === 'sms_log'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          SMS লগ ({toBanglaDigits(String(smsLogRows.length))})
        </button>
      </div>

      {/* ─── SUB-TAB 1: লাইভ সেশন (Single Platform Store Session List) ─── */}
      {subTab === 'sessions' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'সব' },
                  { id: 'matched', label: 'মিলেছে' },
                  { id: 'unmatched', label: 'মেলেনি' },
                  { id: 'waiting', label: 'অপেক্ষমাণ' },
                ] as Array<{ id: SessionFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSessionFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    sessionFilter === f.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="নাম, মোবাইল, অর্ডার বা TrxID..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {filteredSessionRows.length === 0 ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-sm text-slate-500">
              কোনো প্ল্যাটফর্ম সেশন পাওয়া যায়নি।
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {filteredSessionRows.map((row) => {
                  const s = row.session;
                  const v = row.verification;
                  const primaryOrderId = resolvePrimaryOrderId(s);
                  const secondaryOrderId = resolveSecondaryMerchantOrderId(s);
                  return (
                    <div
                      key={s.id}
                      data-testid={`platform-session-card-${s.id}`}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-sm truncate">
                            {row.payerName || primaryOrderId}
                          </div>
                          {row.payerPhone && (
                            <div className="font-mono text-slate-600 mt-0.5">{row.payerPhone}</div>
                          )}
                          {row.payerEmail && (
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">{row.payerEmail}</div>
                          )}
                          <div className="text-[11px] text-slate-700 font-semibold mt-0.5 font-mono">
                            {primaryOrderId}
                            {row.planSummary ? ` · ${row.planSummary}` : ''}
                          </div>
                          {secondaryOrderId && (
                            <div className="text-[10px] text-slate-400 font-mono">
                              মার্চেন্ট অর্ডার: {secondaryOrderId}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-teal-800 text-sm tabular-nums">
                            {formatBdt(s.payablePaisa)}
                          </div>
                          <div className="mt-1">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${verificationPillClasses(
                                v.state
                              )}`}
                            >
                              {v.statusLabelBn}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-500">যাচাই অবস্থা: </span>
                        <span className="font-semibold text-slate-800">{v.reasonBn}</span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                        <div className="flex items-center gap-1.5">
                          {s.method ? (
                            <>
                              <PaymentLogo method={s.method} size="sm" />
                              <span className="font-semibold">
                                {WALLET_META[s.method]?.name || s.method}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs font-medium text-slate-500">নির্বাচিত হয়নি</span>
                          )}
                        </div>
                        <span className="font-mono text-slate-800">
                          {s.trxId ? `TrxID: ${s.trxId}` : '—'}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500">
                        {formatBanglaDateTime(s.createdAtMs)}
                      </div>

                      {(canEditPay || canDeletePay) && (
                        <div className="flex items-center gap-2 pt-1">
                          {canEditPay && (
                            <button
                              type="button"
                              onClick={() => openVerifyModal(s)}
                              className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800"
                            >
                              ম্যানুয়াল যাচাই / নোট
                            </button>
                          )}
                          {canDeletePay && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              className="min-h-[38px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold hover:bg-rose-100"
                            >
                              মুছুন
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (No Store Column — Strictly Platform Store Only) */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                      <th className="py-3 px-4">ক্রেতা ও অর্ডার</th>
                      <th className="py-3 px-4">পরিমাণ</th>
                      <th className="py-3 px-4">মাধ্যম</th>
                      <th className="py-3 px-4">TrxID</th>
                      <th className="py-3 px-4">সময়</th>
                      <th className="py-3 px-4">যাচাই অবস্থা</th>
                      {(canEditPay || canDeletePay) && (
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredSessionRows.map((row) => {
                      const s = row.session;
                      const v = row.verification;
                      const primaryOrderId = resolvePrimaryOrderId(s);
                      const secondaryOrderId = resolveSecondaryMerchantOrderId(s);
                      return (
                        <tr
                          key={s.id}
                          data-testid={`platform-session-row-${s.id}`}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">
                              {row.payerName || '—'}
                            </div>
                            <div className="font-mono text-slate-600 mt-0.5">
                              {row.payerPhone || '—'}
                            </div>
                            {row.payerEmail && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                                {row.payerEmail}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-700 font-semibold mt-0.5 font-mono">
                              {primaryOrderId}
                              {row.planSummary ? ` · ${row.planSummary}` : ''}
                            </div>
                            {secondaryOrderId && (
                              <div className="text-[10px] text-slate-400 font-mono">
                                মার্চেন্ট অর্ডার: {secondaryOrderId}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-teal-800 tabular-nums whitespace-nowrap">
                            {formatBdt(s.payablePaisa)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {s.method ? (
                              <div className="inline-flex items-center gap-1.5">
                                <PaymentLogo method={s.method} size="sm" />
                                <span className="font-semibold text-slate-700">
                                  {WALLET_META[s.method]?.name || s.method}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-slate-500">নির্বাচিত হয়নি</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-800 whitespace-nowrap">
                            {s.trxId || '—'}
                          </td>
                          <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                            {formatBanglaDateTime(s.createdAtMs)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="space-y-1">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${verificationPillClasses(
                                  v.state
                                )}`}
                              >
                                {v.statusLabelBn}
                              </span>
                              <div className="text-[11px] text-slate-600 max-w-[220px] leading-snug">
                                {v.reasonBn}
                              </div>
                            </div>
                          </td>
                          {(canEditPay || canDeletePay) && (
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canEditPay && (
                                  <button
                                    type="button"
                                    onClick={() => openVerifyModal(s)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800"
                                  >
                                    ম্যানুয়াল যাচাই / নোট
                                  </button>
                                )}
                                {canDeletePay && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(s)}
                                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100"
                                  >
                                    মুছুন
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 2: মেলেনি এমন SMS ─── */}
      {subTab === 'unmatched_sms' && (
        <div className="space-y-3" data-testid="platform-unmatched-sms-list">
          {unmatchedSms.length === 0 ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-1.5">
              <MessageSquare className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">
                মেলেনি এমন কোনো SMS নেই
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {unmatchedSms.map((sms) => {
                const isExpanded = expandedSmsId === sms.id;
                return (
                  <div
                    key={sms.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <WalletMethodChip method={sms.method} />
                          <span className="text-base font-bold text-slate-900 tabular-nums">
                            {formatBdt(sms.amountPaisa)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">
                            মেলেনি
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          <span>
                            প্রেরক: <strong className="font-mono">{sms.sender || '—'}</strong>
                          </span>
                          <span>
                            TrxID: <strong className="font-mono">{sms.trxId || '—'}</strong>
                          </span>
                          <span>{formatBanglaDateTime(sms.receivedAtMs)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {canEditPay && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setMatchSmsTarget(sms);
                                setMatchSessionId(matchableSessions[0]?.id || '');
                                setActionError(null);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              সেশনের সাথে মিলিয়ে দাও
                            </button>
                            <button
                              type="button"
                              disabled={dismissBusyId === sms.id}
                              onClick={() => void handleDismissSms(sms.id)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {dismissBusyId === sms.id ? '...' : 'বাদ দাও'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedSmsId(isExpanded ? null : sms.id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
                          aria-label="মূল SMS দেখুন"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <pre className="p-3 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap break-words">
                        {sms.raw ? maskSmsWalletBalance(sms.raw) : '—'}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 3: SMS লগ ─── */}
      {subTab === 'sms_log' && (
        <div className="space-y-4" data-testid="platform-sms-log-list">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'সব' },
                  { id: 'matched', label: 'মিলেছে' },
                  { id: 'unmatched', label: 'মেলেনি' },
                  { id: 'duplicate_trxid', label: 'ডুপ্লিকেট TrxID' },
                  { id: 'late', label: 'দেরিতে এসেছে' },
                ] as Array<{ id: SmsLogFilter; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSmsLogFilter(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    smsLogFilter === t.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={smsLogSearch}
                onChange={(e) => setSmsLogSearch(e.target.value)}
                placeholder="TrxID, প্রেরক বা SMS..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {filteredSmsLogRows.length === 0 ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-sm text-slate-500">
              প্ল্যাটফর্ম স্টোরে এখনো কোনো SMS লগ পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                    <th className="py-3 px-4">মাধ্যম</th>
                    <th className="py-3 px-4">পরিমাণ</th>
                    <th className="py-3 px-4">প্রেরক</th>
                    <th className="py-3 px-4">TrxID</th>
                    <th className="py-3 px-4">সময়</th>
                    <th className="py-3 px-4">সংযুক্ত সেশন</th>
                    <th className="py-3 px-4 text-right">বিস্তারিত</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSmsLogRows.map((row) => {
                    const sms = row.sms;
                    const isExpanded = expandedSmsId === sms.id;
                    return (
                      <React.Fragment key={sms.id}>
                        <tr
                          onClick={() => setExpandedSmsId(isExpanded ? null : sms.id)}
                          className="hover:bg-slate-50/70 cursor-pointer"
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <WalletMethodChip method={sms.method} />
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBdt(sms.amountPaisa)}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                            {sms.sender || '—'}
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {sms.trxId || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                            {formatBanglaDateTime(sms.receivedAtMs)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <SmsMatchChip result={sms.matchResult} />
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                  row.isMatched
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-mono'
                                    : 'bg-slate-100 border-slate-200 text-slate-600'
                                }`}
                              >
                                {row.matchBadgeLabelBn}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSmsId(isExpanded ? null : sms.id);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                              aria-label="মূল SMS দেখুন"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={7} className="px-4 py-3">
                              <pre className="p-3 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-800 whitespace-pre-wrap break-words">
                                {sms.raw ? maskSmsWalletBalance(sms.raw) : '—'}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Manual Verify / Note Session */}
      {verifyTarget && (
        <div
          className="pv-modal-backdrop"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">ম্যানুয়াল যাচাই / নোট</h3>
              <button
                type="button"
                onClick={() => setVerifyTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
              <div>
                Order ID: <strong className="font-mono">{resolvePrimaryOrderId(verifyTarget)}</strong>
              </div>
              {resolveSecondaryMerchantOrderId(verifyTarget) && (
                <div>
                  মার্চেন্ট অর্ডার:{' '}
                  <strong className="font-mono">{resolveSecondaryMerchantOrderId(verifyTarget)}</strong>
                </div>
              )}
              <div>
                পরিমাণ: <strong>{formatBdt(verifyTarget.payablePaisa)}</strong>
              </div>
            </div>

            <form onSubmit={handleVerifySubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">অবস্থা</label>
                <select
                  value={verifyStatus}
                  onChange={(e) =>
                    setVerifyStatus(
                      e.target.value as 'paid' | 'waiting' | 'cancelled' | 'failed'
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="paid">পেইড (মিলেছে)</option>
                  <option value="waiting">অপেক্ষমাণ</option>
                  <option value="cancelled">বাতিল</option>
                  <option value="failed">ব্যর্থ (মেলেনি)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  TrxID (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={verifyTrxId}
                  onChange={(e) => setVerifyTrxId(e.target.value)}
                  placeholder="যেমন: DKS53RC5CB"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  যাচাই নোট (বাধ্যতামূলক)
                </label>
                <textarea
                  required
                  rows={2}
                  maxLength={200}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="যাচাইয়ের কারণ বা মন্তব্য লিখুন"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={verifyBusy}
                  className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
                >
                  {verifyBusy ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete Session */}
      {deleteTarget && (
        <div
          className="pv-modal-backdrop"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-sm p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">সেশন মুছবেন?</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
              <div>
                Order ID: <strong className="font-mono">{resolvePrimaryOrderId(deleteTarget)}</strong>
              </div>
              {resolveSecondaryMerchantOrderId(deleteTarget) && (
                <div>
                  মার্চেন্ট অর্ডার:{' '}
                  <strong className="font-mono">{resolveSecondaryMerchantOrderId(deleteTarget)}</strong>
                </div>
              )}
              <div>
                পরিমাণ: <strong>{formatBdt(deleteTarget.payablePaisa)}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleteBusy ? 'মুছে ফেলা হচ্ছে...' : 'মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Match Unmatched SMS to Platform Session */}
      {matchSmsTarget && (
        <div
          className="pv-modal-backdrop"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">সেশনের সাথে মিলিয়ে দাও</h3>
              <button
                type="button"
                onClick={() => setMatchSmsTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
              <div className="flex justify-between">
                <span>পরিমাণ:</span>
                <strong className="tabular-nums">{formatBdt(matchSmsTarget.amountPaisa)}</strong>
              </div>
              <div className="flex justify-between">
                <span>TrxID:</span>
                <strong className="font-mono">{matchSmsTarget.trxId}</strong>
              </div>
              <div className="flex justify-between">
                <span>প্রেরক:</span>
                <strong className="font-mono">{matchSmsTarget.sender || '—'}</strong>
              </div>
            </div>

            {matchableSessions.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                বর্তমানে মেলানোর মতো কোনো অপেইড প্ল্যাটফর্ম সেশন নেই।
              </div>
            ) : (
              <form onSubmit={handleConfirmMatchSms} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    প্ল্যাটফর্ম সেশন বাছাই করুন
                  </label>
                  <select
                    required
                    value={matchSessionId}
                    onChange={(e) => setMatchSessionId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="">— সেশন বাছাই করুন —</option>
                    {matchableSessions.map((s) => {
                      const primary = resolvePrimaryOrderId(s);
                      const secondary = resolveSecondaryMerchantOrderId(s);
                      return (
                        <option key={s.id} value={s.id}>
                          {primary}
                          {secondary ? ` (${secondary})` : ''} · {(s.method || 'নির্বাচিত হয়নি').toUpperCase()} · {formatBdt(s.payablePaisa)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMatchSmsTarget(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={matchBusy || !matchSessionId}
                    className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
                  >
                    {matchBusy ? 'মিলানো হচ্ছে...' : 'মিলিয়ে দিন'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
