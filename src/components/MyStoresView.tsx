import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  MoreHorizontal,
  Plus,
  Store,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import { getStorePermissions } from '../lib/platformLogic';
import {
  computeStoreCardMetrics,
  getMerchantStoreRoleLabel,
} from '../lib/merchantTruth';
import { canCreateStoreUnderPlan, formatLimitBn } from '../lib/planEngine';
import {
  resolveMerchantStoreMenuControl,
  type StoreDeleteEligibilityResult,
} from '../lib/storeSuspension';
import type { PayStoreDoc } from '../types/payment';
import { StoreStatusPill } from './WalletBadge';

interface MyStoresViewProps {
  onOpenStoreSettings: (storeId: string) => void;
}

export const MyStoresView: React.FC<MyStoresViewProps> = ({ onOpenStoreSettings }) => {
  const {
    account,
    effectivePlan,
    accessibleStores,
    ownedStores,
    pausedStoreIds,
    selectedStoreId,
    setSelectedStoreId,
    accountSessions,
    createStore,
    setStoreActiveStatus,
    checkStoreDeleteEligibility,
    deleteStore,
  } = usePayVerify();

  const [showCreate, setShowCreate] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdKeyModal, setCreatedKeyModal] = useState<{
    storeName: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedStoreId, setCopiedStoreId] = useState<string | null>(null);

  // Prompt 65: Three-dot store lifecycle menu & modals
  const [openMenuStoreId, setOpenMenuStoreId] = useState<string | null>(null);
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);
  const [lifecycleNotice, setLifecycleNotice] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);

  const [deleteRefusalModal, setDeleteRefusalModal] = useState<{
    store: PayStoreDoc;
    eligibility: StoreDeleteEligibilityResult;
  } | null>(null);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<PayStoreDoc | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deletingStore, setDeletingStore] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!openMenuStoreId) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuStoreId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuStoreId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuStoreId]);

  const createCheck = useMemo(() => {
    if (!account || !effectivePlan) {
      return { allowed: false, limit: 1, planName: '', reasonBn: null };
    }
    return canCreateStoreUnderPlan(account, effectivePlan, ownedStores.length, nowMs);
  }, [account, effectivePlan, ownedStores.length, nowMs]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const { store, rawStoreKey } = await createStore(storeName);
      setStoreName('');
      setShowCreate(false);
      setCreatedKeyModal({ storeName: store.name, rawKey: rawStoreKey });
      setCopiedKey(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'নতুন স্টোর তৈরি করা যায়নি।');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!createdKeyModal) return;
    try {
      await navigator.clipboard.writeText(createdKeyModal.rawKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleToggleStoreActive = async (store: PayStoreDoc, nextActive: boolean) => {
    setOpenMenuStoreId(null);
    setLifecycleError(null);
    setLifecycleNotice(null);
    setLifecycleBusyId(store.id);
    try {
      await setStoreActiveStatus(store.id, nextActive);
      setLifecycleNotice(
        nextActive
          ? `"${store.name}" সক্রিয় করা হয়েছে।`
          : `"${store.name}" নিষ্ক্রিয় করা হয়েছে।`
      );
      if (deleteRefusalModal?.store.id === store.id) {
        setDeleteRefusalModal(null);
      }
    } catch (err) {
      setLifecycleError(
        err instanceof Error ? err.message : 'স্টোরের স্ট্যাটাস পরিবর্তন করা যায়নি।'
      );
    } finally {
      setLifecycleBusyId(null);
    }
  };

  const handleRequestDeleteStore = async (store: PayStoreDoc) => {
    setOpenMenuStoreId(null);
    setLifecycleError(null);
    setLifecycleNotice(null);
    setLifecycleBusyId(store.id);
    try {
      const eligibility = await checkStoreDeleteEligibility(store.id);
      if (!eligibility.allowed) {
        setDeleteRefusalModal({ store, eligibility });
        return;
      }
      setDeleteConfirmInput('');
      setDeleteConfirmTarget(store);
    } catch (err) {
      setLifecycleError(
        err instanceof Error ? err.message : 'স্টোর যাচাই করা যায়নি।'
      );
    } finally {
      setLifecycleBusyId(null);
    }
  };

  const handleConfirmDeleteStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteConfirmTarget) return;
    if (deleteConfirmInput.trim() !== deleteConfirmTarget.name.trim()) return;
    setLifecycleError(null);
    setLifecycleNotice(null);
    setDeletingStore(true);
    try {
      const deletedName = deleteConfirmTarget.name;
      await deleteStore(deleteConfirmTarget.id);
      setDeleteConfirmTarget(null);
      setDeleteConfirmInput('');
      setLifecycleNotice(`"${deletedName}" মুছে ফেলা হয়েছে।`);
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'স্টোর মুছে ফেলা যায়নি।');
    } finally {
      setDeletingStore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">আমার স্টোরসমূহ</h1>
          {effectivePlan && (
            <span
              data-testid="my-stores-limit-badge"
              className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 tabular-nums"
            >
              {`${ownedStores.length.toLocaleString('bn-BD')} / ${formatLimitBn(effectivePlan.storeLimit)} · ${effectivePlan.plan.name}`}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setShowCreate(true);
          }}
          data-testid="new-store-btn"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D665F] transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" />
          নতুন স্টোর
        </button>
      </div>

      {lifecycleError && (
        <div
          data-testid="my-stores-lifecycle-error"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{lifecycleError}</span>
        </div>
      )}

      {lifecycleNotice && (
        <div
          data-testid="my-stores-lifecycle-notice"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-xs font-medium text-[#0F766E]"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{lifecycleNotice}</span>
        </div>
      )}

      {!createCheck.allowed && createCheck.reasonBn && (
        <div
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-xs text-slate-800"
          data-testid="store-limit-warning"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-[#F2A007]" />
          <span>{createCheck.reasonBn}</span>
        </div>
      )}

      {accessibleStores.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 py-16 px-6 text-center space-y-3">
          <Store className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">এখনো কোনো স্টোর তৈরি করা হয়নি</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {accessibleStores.map((store) => {
            const sessionsForStore = accountSessions.filter((s) => s.storeId === store.id);
            const cardMetrics = computeStoreCardMetrics(sessionsForStore, nowMs);
            const perms = getStorePermissions(store, account);
            const merchantRoleLabel = getMerchantStoreRoleLabel(perms.roleLabelBn);
            const isPrimaryOwner = Boolean(account && store.accountId === account.id);
            const menuCtrl = resolveMerchantStoreMenuControl(store, isPrimaryOwner);
            const isSelected = store.id === selectedStoreId;
            const isPaused = pausedStoreIds.has(store.id);
            const isCopied = copiedStoreId === store.id;
            const isMenuOpen = openMenuStoreId === store.id;
            const isBusy = lifecycleBusyId === store.id;

            return (
              <div
                key={store.id}
                data-testid={`my-store-card-${store.id}`}
                className={`bg-white rounded-2xl border p-5 shadow-xs flex flex-col justify-between gap-4 transition-colors ${
                  menuCtrl.isAdminSuspended
                    ? 'border-[#F2A007]/60 bg-[#FFF9EC]/30'
                    : isPaused
                      ? 'border-[#F2A007]/50 bg-[#FFF9EC]/20'
                      : isSelected
                        ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
                        : 'border-slate-200/80'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-bold text-slate-900 truncate">
                          {store.name}
                        </h2>
                        <StoreStatusPill
                          status={menuCtrl.status}
                          testId={`my-store-status-pill-${store.id}`}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            store.type === 'own'
                              ? 'bg-slate-100 text-slate-800 border-slate-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {store.type === 'own' ? 'নিজের' : 'কাস্টমার'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20">
                          {merchantRoleLabel}
                        </span>
                        {isSelected && (
                          <span className="px-2 py-0.5 rounded-md bg-[#0F766E] text-white text-[11px] font-semibold">
                            নির্বাচিত
                          </span>
                        )}
                        {isPaused && (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#FFF9EC] text-slate-800 border border-[#F2A007]/50">
                            প্ল্যান লিমিটের বাইরে — পজ
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Prompt 65: Three-dot menu (omitted on platform store & admin-suspended store) */}
                    {menuCtrl.showMenu && (
                      <div
                        className="relative shrink-0"
                        ref={isMenuOpen ? menuContainerRef : undefined}
                      >
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label="স্টোর মেনু"
                          aria-expanded={isMenuOpen}
                          aria-haspopup="menu"
                          data-testid={`my-store-menu-btn-${store.id}`}
                          onClick={() =>
                            setOpenMenuStoreId((curr) => (curr === store.id ? null : store.id))
                          }
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            data-testid={`my-store-menu-${store.id}`}
                            className="absolute right-0 mt-1.5 w-44 rounded-xl bg-white border border-slate-200 shadow-lg py-1 z-30"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              data-testid={`my-store-menu-settings-${store.id}`}
                              onClick={() => {
                                setOpenMenuStoreId(null);
                                onOpenStoreSettings(store.id);
                              }}
                              className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              সেটিংস
                            </button>

                            {menuCtrl.canToggleInactive && menuCtrl.toggleLabelBn && (
                              <button
                                type="button"
                                role="menuitem"
                                data-testid={`my-store-menu-toggle-${store.id}`}
                                onClick={() =>
                                  void handleToggleStoreActive(
                                    store,
                                    menuCtrl.toggleTargetStatus === 'active'
                                  )
                                }
                                className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {menuCtrl.toggleLabelBn}
                              </button>
                            )}

                            {menuCtrl.canDelete && (
                              <button
                                type="button"
                                role="menuitem"
                                data-testid={`my-store-menu-delete-${store.id}`}
                                onClick={() => void handleRequestDeleteStore(store)}
                                className="w-full text-left px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 border-t border-slate-100 mt-1 pt-2"
                              >
                                মুছে ফেলুন
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Prompt 65: Admin-suspended store locked note (one calm line, replaces menu) */}
                  {menuCtrl.isAdminSuspended && menuCtrl.lockedNoteBn && (
                    <div
                      data-testid={`my-store-suspended-note-${store.id}`}
                      className="px-3 py-2 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/50 text-xs font-medium text-slate-800"
                    >
                      {menuCtrl.lockedNoteBn}
                    </div>
                  )}

                  {/* Store ID + Copy */}
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80">
                    <div className="min-w-0 flex items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500 shrink-0 font-semibold">ID:</span>
                      <code
                        data-testid={`store-card-id-${store.id}`}
                        className="font-mono text-slate-700 truncate select-all"
                        title={store.id}
                      >
                        {store.id}
                      </code>
                    </div>
                    <button
                      type="button"
                      data-testid={`copy-store-card-id-${store.id}`}
                      onClick={() => {
                        void copyTextToClipboard(store.id).then((ok) => {
                          if (ok) {
                            setCopiedStoreId(store.id);
                            window.setTimeout(() => {
                              setCopiedStoreId((curr) => (curr === store.id ? null : curr));
                            }, 2000);
                          }
                        });
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors shrink-0 ${
                        isCopied
                          ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isCopied ? (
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

                  <div className="grid grid-cols-3 gap-2 pt-0.5">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                      <div className="text-[11px] text-slate-500">অপেক্ষমাণ</div>
                      <div
                        className="text-base font-bold text-[#B45309] tabular-nums mt-0.5"
                        data-testid={`store-pending-count-${store.id}`}
                      >
                        {cardMetrics.activePendingCount.toLocaleString('bn-BD')}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                      <div className="text-[11px] text-slate-500">মোট সেশন</div>
                      <div
                        className="text-base font-bold text-slate-900 tabular-nums mt-0.5"
                        data-testid={`store-total-sessions-${store.id}`}
                      >
                        {cardMetrics.totalSessionsCount.toLocaleString('bn-BD')}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                      <div className="text-[11px] text-slate-500">মোট পেমেন্ট</div>
                      <div
                        className="text-base font-bold text-[#0F766E] tabular-nums mt-0.5 truncate"
                        data-testid={`store-total-payments-${store.id}`}
                      >
                        {formatBdt(cardMetrics.totalPaidPaisa)}
                      </div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        {`${cardMetrics.totalPaidCount.toLocaleString('bn-BD')}টি পরিশোধিত`}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 text-[11px] text-slate-600 pt-0.5"
                    data-testid={`store-last-activity-${store.id}`}
                  >
                    <span className="text-slate-500">সর্বশেষ কার্যক্রম</span>
                    <span className="font-medium text-slate-700 text-right">
                      {cardMetrics.lastActivityMs
                        ? formatBanglaDateTime(cardMetrics.lastActivityMs)
                        : 'এখনো কোনো কার্যক্রম নেই'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  {!isSelected && (
                    <button
                      type="button"
                      onClick={() => setSelectedStoreId(store.id)}
                      className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      নির্বাচন করুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenStoreSettings(store.id)}
                    className="flex-1 py-2 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    স্টোর সেটিংস
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Prompt 65: Safe-Delete Refusal Dialog (centred desktop, bottom sheet mobile) */}
      {deleteRefusalModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          data-testid="store-delete-refusal-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">স্টোর মুছে ফেলা যাবে না</h2>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setDeleteRefusalModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-testid="store-delete-refusal-reason"
              className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-sm text-slate-800"
            >
              {deleteRefusalModal.eligibility.reasonBn}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="store-delete-refusal-close-btn"
                onClick={() => setDeleteRefusalModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                বন্ধ করুন
              </button>
              {deleteRefusalModal.eligibility.offerInactivate && (
                <button
                  type="button"
                  disabled={lifecycleBusyId === deleteRefusalModal.store.id}
                  data-testid="store-delete-refusal-inactivate-btn"
                  onClick={() => void handleToggleStoreActive(deleteRefusalModal.store, false)}
                  className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D665F] disabled:opacity-50"
                >
                  নিষ্ক্রিয় করুন
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Prompt 65: Two-Step Type-the-Name Delete Confirmation Dialog */}
      {deleteConfirmTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          data-testid="store-delete-confirm-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">স্টোর মুছে ফেলুন</h2>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => {
                  setDeleteConfirmTarget(null);
                  setDeleteConfirmInput('');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-testid="store-delete-confirm-target-name"
              className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-sm font-bold text-slate-900"
            >
              {deleteConfirmTarget.name}
            </div>

            <form onSubmit={handleConfirmDeleteStore} className="space-y-4">
              <div>
                <label
                  htmlFor="store-delete-confirm-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  স্টোরের নাম লিখুন
                </label>
                <input
                  id="store-delete-confirm-input"
                  type="text"
                  autoComplete="off"
                  data-testid="store-delete-confirm-input"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder={deleteConfirmTarget.name}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="store-delete-confirm-cancel-btn"
                  onClick={() => {
                    setDeleteConfirmTarget(null);
                    setDeleteConfirmInput('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  data-testid="store-delete-confirm-submit-btn"
                  disabled={
                    deletingStore ||
                    deleteConfirmInput.trim() !== deleteConfirmTarget.name.trim()
                  }
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-40"
                >
                  {deletingStore ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* + New Store Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">নতুন স্টোর তৈরি করুন</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!createCheck.allowed && createCheck.reasonBn ? (
              <div className="space-y-4">
                <div
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700"
                  data-testid="store-limit-blocked-msg"
                >
                  {createCheck.reasonBn}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold"
                  >
                    ঠিক আছে
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreate} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    স্টোরের নাম
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="যেমন: আমার অনলাইন শপ"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D665F] disabled:opacity-50"
                  >
                    {creating ? 'তৈরি হচ্ছে...' : 'স্টোর তৈরি করুন'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Newly Created Store One-Time Key Modal */}
      {createdKeyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              {createdKeyModal.storeName} তৈরি হয়েছে
            </h2>
            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-xs text-slate-800">
              নিচের Store Key-টি শুধুমাত্র <strong>একবারই</strong> দেখানো হচ্ছে। সংরক্ষণ করে রাখুন (পরে স্টোর সেটিংস থেকে রোটেট করা যাবে)।
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={createdKeyModal.rawKey}
                className="flex-1 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey ? 'কপি হয়েছে' : 'কপি'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCreatedKeyModal(null)}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold"
            >
              সংরক্ষণ করেছি, এগিয়ে যান
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
