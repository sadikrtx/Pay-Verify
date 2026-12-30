import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Link2,
  Search,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import {
  resolvePrimaryOrderId,
  resolveSecondaryMerchantOrderId,
} from '../lib/checkoutFlow';
import {
  buildEnabledStoreNumberIndex,
  explainUnmatchedSmsReasonBn,
  isActivePendingSession,
  isSimulatedOrTestSms,
  maskSmsWalletBalance,
  resolveSmsStoreId,
} from '../lib/merchantTruth';
import type { PaySessionDoc, PaySmsDoc, PayStoreDoc, SmsMatchResult } from '../types/payment';
import {
  SmsMatchChip,
  TestModeBadge,
  UnattributedStoreChip,
  WalletMethodChip,
} from './WalletBadge';

type SmsFilter = 'all' | SmsMatchResult;

export const TransactionsView: React.FC = () => {
  const {
    accessibleStores,
    selectedStore,
    isAllStoresOverview,
    accountSessions,
    storeSessions,
    storeSmsPartition,
    matchUnmatchedSmsToSession,
  } = usePayVerify();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [filter, setFilter] = useState<SmsFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [matchTarget, setMatchTarget] = useState<PaySmsDoc | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const storeById = useMemo(() => {
    const map = new Map<string, PayStoreDoc>();
    for (const st of accessibleStores) {
      map.set(st.id, st);
    }
    return map;
  }, [accessibleStores]);

  // Only active (unexpired, non-test) waiting sessions in the current scope
  const waitingSessions = useMemo(
    () => storeSessions.filter((s) => isActivePendingSession(s, nowMs)),
    [storeSessions, nowMs]
  );

  const sessionById = useMemo(() => {
    const map = new Map<string, PaySessionDoc>();
    for (const s of storeSessions) {
      map.set(s.id, s);
    }
    return map;
  }, [storeSessions]);

  const sessionsByIdForAttribution = useMemo(() => {
    const map = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
    for (const s of accountSessions) {
      map.set(s.id, s);
    }
    return map;
  }, [accountSessions]);

  const sessionsByTrxIdForAttribution = useMemo(() => {
    const map = new Map<string, Pick<PaySessionDoc, 'storeId'>>();
    for (const s of accountSessions) {
      const trx = (s.trxId || '').trim().toUpperCase();
      if (trx && !map.has(trx)) {
        map.set(trx, s);
      }
    }
    return map;
  }, [accountSessions]);

  const enabledNumberIndex = useMemo(
    () => buildEnabledStoreNumberIndex(accessibleStores),
    [accessibleStores]
  );

  const smsStoreNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (!isAllStoresOverview) return map;
    for (const sms of storeSmsPartition.storeSms) {
      const sid = resolveSmsStoreId(
        sms,
        sessionsByIdForAttribution,
        sessionsByTrxIdForAttribution,
        enabledNumberIndex
      );
      if (sid) {
        const stName = storeById.get(sid)?.name;
        if (stName) map.set(sms.id, stName);
      }
    }
    return map;
  }, [
    isAllStoresOverview,
    storeSmsPartition.storeSms,
    sessionsByIdForAttribution,
    sessionsByTrxIdForAttribution,
    enabledNumberIndex,
    storeById,
  ]);

  const matchesSearch = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (m: PaySmsDoc) => {
      if (!q) return true;
      const linked = m.sessionId ? sessionById.get(m.sessionId) : undefined;
      return (
        m.trxId.toLowerCase().includes(q) ||
        m.sender.toLowerCase().includes(q) ||
        m.raw.toLowerCase().includes(q) ||
        (linked?.displayOrderId || '').toLowerCase().includes(q) ||
        (linked?.orderId || '').toLowerCase().includes(q)
      );
    };
  }, [search, sessionById]);

  // Scoped entries for tab counts (single-store excludes unattributed SMS strictly)
  const scopedSmsForCounts = useMemo(() => {
    if (isAllStoresOverview) {
      return [...storeSmsPartition.storeSms, ...storeSmsPartition.unattributedRealSms];
    }
    return storeSmsPartition.storeSms;
  }, [isAllStoresOverview, storeSmsPartition.storeSms, storeSmsPartition.unattributedRealSms]);

  const filterCounts = useMemo(() => {
    const counts: Record<SmsFilter, number> = {
      all: 0,
      matched: 0,
      unmatched: 0,
      duplicate_trxid: 0,
      late: 0,
    };
    for (const m of scopedSmsForCounts) {
      counts.all += 1;
      if (m.matchResult in counts) {
        counts[m.matchResult] += 1;
      }
    }
    return counts;
  }, [scopedSmsForCounts]);

  const matchesFilterAndSearch = useMemo(() => {
    return (m: PaySmsDoc) => {
      if (filter !== 'all' && m.matchResult !== filter) return false;
      return matchesSearch(m);
    };
  }, [filter, matchesSearch]);

  // Store-attributed SMS (sorted newest first)
  const filteredSms = useMemo(
    () =>
      [...storeSmsPartition.storeSms]
        .filter(matchesFilterAndSearch)
        .sort((a, b) => b.receivedAtMs - a.receivedAtMs),
    [storeSmsPartition.storeSms, matchesFilterAndSearch]
  );

  // Unassigned SMS ("স্টোর নির্ধারণ হয়নি") appear ONLY in All-Stores view ("সব স্টোর"), NEVER inside a single store's SMS Log
  const filteredUnattributedSms = useMemo(
    () =>
      isAllStoresOverview
        ? [...storeSmsPartition.unattributedRealSms]
            .filter(matchesFilterAndSearch)
            .sort((a, b) => b.receivedAtMs - a.receivedAtMs)
        : [],
    [isAllStoresOverview, storeSmsPartition.unattributedRealSms, matchesFilterAndSearch]
  );

  const hasAnyVisibleSms = filteredSms.length > 0 || filteredUnattributedSms.length > 0;

  const handleConfirmMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchTarget || !selectedSessionId) return;
    setMatchError(null);
    setMatching(true);
    try {
      await matchUnmatchedSmsToSession(matchTarget, selectedSessionId);
      setMatchTarget(null);
      setSelectedSessionId('');
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'মিলানো সম্ভব হয়নি।');
    } finally {
      setMatching(false);
    }
  };

  const filterTabs: Array<{ id: SmsFilter; label: string; count: number }> = [
    { id: 'all', label: 'সব', count: filterCounts.all },
    { id: 'matched', label: 'মিলেছে', count: filterCounts.matched },
    { id: 'unmatched', label: 'মেলেনি', count: filterCounts.unmatched },
    { id: 'duplicate_trxid', label: 'ডুপ্লিকেট TrxID', count: filterCounts.duplicate_trxid },
    { id: 'late', label: 'দেরিতে এসেছে', count: filterCounts.late },
  ];

  const renderLogRow = (sms: PaySmsDoc, opts?: { isUnattributed?: boolean }) => {
    const isExpanded = expandedId === sms.id;
    const isTestSms = isSimulatedOrTestSms(sms);
    const isUnmatched = sms.matchResult !== 'matched' && !sms.matched;
    const mismatchReasonBn =
      isUnmatched && !isTestSms
        ? explainUnmatchedSmsReasonBn(sms, storeSessions, nowMs)
        : null;
    const rowStoreName = !opts?.isUnattributed ? smsStoreNameById.get(sms.id) : undefined;

    return (
      <React.Fragment key={sms.id}>
        <tr
          onClick={() => setExpandedId(isExpanded ? null : sms.id)}
          className="hover:bg-slate-50/80 transition-colors cursor-pointer"
          data-testid={opts?.isUnattributed ? 'sms-log-unattributed-row' : 'sms-log-store-row'}
          data-trx-id={sms.trxId || ''}
        >
          <td className="py-3.5 px-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              <WalletMethodChip method={sms.method} />
              {rowStoreName && (
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"
                  data-testid="sms-log-store-name"
                >
                  {rowStoreName}
                </span>
              )}
              {opts?.isUnattributed && <UnattributedStoreChip />}
            </div>
          </td>
          <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums">
            {formatBdt(sms.amountPaisa)}
          </td>
          <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
            {sms.sender || '—'}
          </td>
          <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-900">
            {sms.trxId || '—'}
          </td>
          <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
            {formatBanglaDateTime(sms.receivedAtMs)}
          </td>
          <td className="py-3.5 px-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <SmsMatchChip result={sms.matchResult} />
                {isTestSms && <TestModeBadge label="টেস্ট" />}
                {sms.dismissed && (
                  <span className="text-[11px] text-slate-400">(বাদ দেওয়া)</span>
                )}
              </div>
              {mismatchReasonBn && (
                <div className="text-[11px] text-slate-500">{mismatchReasonBn}</div>
              )}
            </div>
          </td>
          <td
            className="py-3.5 px-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inline-flex items-center gap-2">
              {isUnmatched && !isTestSms && (
                <button
                  type="button"
                  onClick={() => {
                    setMatchTarget(sms);
                    setSelectedSessionId(waitingSessions[0]?.id || '');
                    setMatchError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  সেশনের সাথে মিলিয়ে দাও
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : sms.id)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="মূল SMS দেখুন"
              >
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>
          </td>
        </tr>
        {isExpanded && (
          <tr className="bg-slate-50/70">
            <td colSpan={7} className="px-4 py-3.5">
              <div className="text-xs font-semibold text-slate-500 mb-1.5">
                মূল SMS বার্তা (ব্যালেন্স গোপন রাখা হয়েছে)
              </div>
              <pre className="p-3 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-800 whitespace-pre-wrap break-words">
                {sms.raw ? maskSmsWalletBalance(sms.raw) : '(কোনো মূল টেক্সট নেই)'}
              </pre>
              {sms.sessionId && (() => {
                const linked = sessionById.get(sms.sessionId);
                return (
                  <div className="mt-2 text-xs text-slate-500 font-mono">
                    {linked
                      ? `সংযুক্ত অর্ডার: ${resolvePrimaryOrderId(linked)}${
                          resolveSecondaryMerchantOrderId(linked)
                            ? ` (${resolveSecondaryMerchantOrderId(linked)})`
                            : ''
                        }`
                      : `সংযুক্ত সেশন: ${sms.sessionId}`}
                  </div>
                );
              })()}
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">SMS লগ</h1>
          {isAllStoresOverview ? (
            <p className="text-xs text-slate-500 mt-0.5" data-testid="sms-log-subtitle">
              সকল স্টোরের SMS ইতিহাস
            </p>
          ) : (
            selectedStore && (
              <p className="text-xs text-slate-500 mt-0.5" data-testid="sms-log-subtitle">
                শুধুমাত্র <strong>{selectedStore.name}</strong> স্টোরের SMS ইতিহাস
              </p>
            )
          )}
        </div>
      </div>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {filterTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              data-testid={`sms-filter-${t.id}`}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                filter === t.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded text-[11px] tabular-nums ${
                  filter === t.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {t.count.toLocaleString('bn-BD')}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="TrxID, প্রেরক বা SMS খুঁজুন..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      </div>

      {/* Scoped SMS Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {!hasAnyVisibleSms ? (
          <div className="py-16 px-6 text-center" data-testid="sms-log-empty-state">
            <p className="text-sm font-semibold text-slate-700">
              এখনো কোনো SMS লগ নেই
            </p>
            <p className="text-xs text-slate-400 mt-1">
              ফোন অ্যাপ থেকে পেমেন্ট SMS এলে এখানে লাইভ দেখা যাবে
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
                  <th className="py-3 px-4">প্রাপ্তির সময়</th>
                  <th className="py-3 px-4">ফলাফল</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredSms.map((sms) => renderLogRow(sms))}

                {filteredUnattributedSms.length > 0 && (
                  <>
                    <tr
                      className="bg-slate-50/80 border-y border-slate-200"
                      data-testid="sms-log-unattributed-group-heading"
                    >
                      <td colSpan={7} className="py-2.5 px-4">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0 bg-amber-600"
                              aria-hidden="true"
                            />
                            <span>স্টোর নির্ধারণ হয়নি</span>
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {filteredUnattributedSms.length.toLocaleString('bn-BD')}টি
                          </span>
                        </div>
                      </td>
                    </tr>
                    {filteredUnattributedSms.map((sms) =>
                      renderLogRow(sms, { isUnattributed: true })
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Match Unmatched SMS to Active Waiting Session Modal */}
      {matchTarget && (
        <div className="pv-modal-backdrop">
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6">
            <div className="sm:hidden flex justify-center pb-3">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">সেশনের সাথে মিলিয়ে দাও</h2>
              <button
                type="button"
                onClick={() => setMatchTarget(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1 mb-4">
              <div className="flex items-center justify-between">
                <span>পরিমাণ:</span>
                <strong className="tabular-nums">{formatBdt(matchTarget.amountPaisa)}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>TrxID:</span>
                <strong className="font-mono">{matchTarget.trxId}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>প্রেরক:</span>
                <strong className="font-mono">{matchTarget.sender}</strong>
              </div>
            </div>

            {waitingSessions.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 mb-4">
                {isAllStoresOverview
                  ? 'বর্তমানে কোনো সক্রিয় অপেক্ষমাণ সেশন নেই।'
                  : 'এই স্টোরে বর্তমানে কোনো সক্রিয় অপেক্ষমাণ সেশন নেই।'}
              </div>
            ) : (
              <form onSubmit={handleConfirmMatch} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    অপেক্ষমাণ সেশন নির্বাচন করুন
                  </label>
                  <select
                    required
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="">— সেশন বাছাই করুন —</option>
                    {waitingSessions.map((s) => {
                      const primary = resolvePrimaryOrderId(s);
                      const secondary = resolveSecondaryMerchantOrderId(s);
                      const sessionStoreName = isAllStoresOverview
                        ? storeById.get(s.storeId)?.name || ''
                        : '';
                      return (
                        <option key={s.id} value={s.id}>
                          {sessionStoreName ? `[${sessionStoreName}] ` : ''}
                          {primary}
                          {secondary ? ` (${secondary})` : ''} · {(s.method || 'নির্বাচিত হয়নি').toUpperCase()} · {formatBdt(s.payablePaisa)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {matchError && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{matchError}</span>
                  </div>
                )}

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
                    disabled={matching || !selectedSessionId}
                    className="px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
                  >
                    {matching ? 'মিলানো হচ্ছে...' : 'মিলিয়ে দিন'}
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
