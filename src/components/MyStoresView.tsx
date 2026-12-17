import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  MoreHorizontal,
  Plus,
  Share2,
  Store,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatStoreWebsiteDisplay, validateStoreWebsiteUrl } from '../lib/checkoutFlow';
import { formatBanglaDateTime, formatBdt } from '../lib/money';
import { getStorePermissions } from '../lib/platformLogic';
import {
  computeStoreCardMetrics,
  getMerchantStoreRoleLabel,
} from '../lib/merchantTruth';
import { canCreateStoreUnderPlan, formatLimitBn } from '../lib/planEngine';
import {
  buildStoreFullBackupJson,
  buildStoreSessionsCsv,
  buildStoreSmsCsv,
  buildStoreTransactionsCsv,
  triggerTextFileDownload,
} from '../lib/storeBackup';
import {
  resolveMerchantStoreMenuControl,
  type StoreDeleteEligibilityResult,
} from '../lib/storeSuspension';
import { resolveStoreConnectionStatus } from '../lib/webhookConnection';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';
import type { PayStoreDoc } from '../types/payment';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { StoreLogoUploader } from './StoreLogoUploader';
import { StoreConnectionBadge, StoreStatusPill } from './WalletBadge';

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
    smsList,
    devices,
    createStore,
    setStoreActiveStatus,
    checkStoreDeleteEligibility,
    deleteStore,
  } = usePayVerify();

  const [showCreate, setShowCreate] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [newLogoDataUrl, setNewLogoDataUrl] = useState('');
  const [newWebsiteUrl, setNewWebsiteUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdKeyModal, setCreatedKeyModal] = useState<{
    storeName: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedStoreId, setCopiedStoreId] = useState<string | null>(null);
  const [websiteActionFeedback, setWebsiteActionFeedback] = useState<{
    storeId: string;
    kind: 'copy' | 'share';
  } | null>(null);

  // Store lifecycle menu & modals
  const [openMenuStoreId, setOpenMenuStoreId] = useState<string | null>(null);
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);
  const [lifecycleNotice, setLifecycleNotice] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);

  const [deleteRefusalModal, setDeleteRefusalModal] = useState<{
    store: PayStoreDoc;
    eligibility: StoreDeleteEligibilityResult;
  } | null>(null);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    store: PayStoreDoc;
    eligibility: StoreDeleteEligibilityResult;
  } | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteUnderstandChecked, setDeleteUnderstandChecked] = useState(false);
  const [downloadedBackupKinds, setDownloadedBackupKinds] = useState<Record<string, boolean>>({});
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

  const resetCreateForm = () => {
    setStoreName('');
    setNewLogoDataUrl('');
    setNewWebsiteUrl('');
    setError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const websiteCheck = validateStoreWebsiteUrl(newWebsiteUrl);
    if (!websiteCheck.valid) {
      setError(websiteCheck.errorBn || 'সঠিক ওয়েবসাইট ঠিকানা লিখুন।');
      return;
    }
    setCreating(true);
    try {
      const { store, rawStoreKey } = await createStore({
        name: storeName,
        logoDataUrl: newLogoDataUrl,
        websiteUrl: websiteCheck.normalized,
      });
      resetCreateForm();
      setShowCreate(false);
      setCreatedKeyModal({ storeName: store.name, rawKey: rawStoreKey });
      setCopiedKey(false);
    } catch (err) {
      setError(formatFirestoreErrorMessageBn(err, 'নতুন স্টোর তৈরি করা যায়নি।', 'create'));
    } finally {
      setCreating(false);
    }
  };

  const handleCopyWebsite = async (storeId: string, url: string) => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setWebsiteActionFeedback({ storeId, kind: 'copy' });
      window.setTimeout(() => {
        setWebsiteActionFeedback((curr) => (curr?.storeId === storeId ? null : curr));
      }, 2000);
    }
  };

  const handleShareWebsite = async (store: PayStoreDoc, url: string) => {
    let shared = false;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: store.name, url });
        shared = true;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    if (!shared) {
      shared = await copyTextToClipboard(url);
    }
    if (shared) {
      setWebsiteActionFeedback({ storeId: store.id, kind: 'share' });
      window.setTimeout(() => {
        setWebsiteActionFeedback((curr) => (curr?.storeId === store.id ? null : curr));
      }, 2000);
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
        formatFirestoreErrorMessageBn(err, 'স্টোরের স্ট্যাটাস পরিবর্তন করা যায়নি।')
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
      setDeleteUnderstandChecked(false);
      setDownloadedBackupKinds({});
      setDeleteConfirmState({ store, eligibility });
    } catch (err) {
      setLifecycleError(
        formatFirestoreErrorMessageBn(err, 'স্টোর যাচাই করা যায়নি।')
      );
    } finally {
      setLifecycleBusyId(null);
    }
  };

  const handleDownloadStoreBackup = (
    kind: 'transactions' | 'sessions' | 'full_json' | 'sms',
    store: PayStoreDoc
  ) => {
    const storeSessions = accountSessions.filter((s) => s.storeId === store.id);
    const storeSms = smsList.filter((m) => m.storeId === store.id);
    const storeDevices = devices.filter((d) => d.storeId === store.id);

    if (kind === 'transactions') {
      const { csv, filename } = buildStoreTransactionsCsv(store, storeSessions);
      triggerTextFileDownload(filename, csv, 'text/csv;charset=utf-8;');
    } else if (kind === 'sessions') {
      const { csv, filename } = buildStoreSessionsCsv(store, storeSessions);
      triggerTextFileDownload(filename, csv, 'text/csv;charset=utf-8;');
    } else if (kind === 'full_json') {
      const { json, filename } = buildStoreFullBackupJson({
        store,
        sessions: storeSessions,
        smsList: storeSms,
        devices: storeDevices,
      });
      triggerTextFileDownload(filename, json, 'application/json;charset=utf-8;');
    } else if (kind === 'sms') {
      const { csv, filename } = buildStoreSmsCsv(store, storeSms);
      triggerTextFileDownload(filename, csv, 'text/csv;charset=utf-8;');
    }
    setDownloadedBackupKinds((prev) => ({ ...prev, [kind]: true }));
  };

  const handleConfirmDeleteStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteConfirmState) return;
    const target = deleteConfirmState.store;
    const isNameMatched = deleteConfirmInput.trim() === target.name.trim();
    if (!isNameMatched && !deleteUnderstandChecked) return;
    setLifecycleError(null);
    setLifecycleNotice(null);
    setDeletingStore(true);
    try {
      const deletedName = target.name;
      await deleteStore(target.id);
      setDeleteConfirmState(null);
      setDeleteConfirmInput('');
      setDeleteUnderstandChecked(false);
      setDownloadedBackupKinds({});
      setLifecycleNotice(`"${deletedName}" ও সংশ্লিষ্ট সব রেকর্ড স্থায়ীভাবে মুছে ফেলা হয়েছে।`);
    } catch (err) {
      setLifecycleError(formatFirestoreErrorMessageBn(err, 'স্টোর মুছে ফেলা যায়নি।', 'delete'));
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
            resetCreateForm();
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
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900"
          data-testid="store-limit-warning"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-[#B45309]" />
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
            const isPrimaryOwner = perms.canDeleteStore;
            const menuCtrl = resolveMerchantStoreMenuControl(store, isPrimaryOwner);
            const isSelected = store.id === selectedStoreId;
            const isPaused = pausedStoreIds.has(store.id);
            const isCopied = copiedStoreId === store.id;
            const isMenuOpen = openMenuStoreId === store.id;
            const isBusy = lifecycleBusyId === store.id;
            const connectionStatus = resolveStoreConnectionStatus(store, sessionsForStore);

            return (
              <div
                key={store.id}
                data-testid={`my-store-card-${store.id}`}
                className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  menuCtrl.isAdminSuspended
                    ? 'border-amber-300 bg-amber-50/30'
                    : isPaused
                      ? 'border-amber-200 bg-amber-50/20'
                      : isSelected
                        ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
                        : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 flex items-start gap-3">
                      <StoreBrandAvatar
                        name={store.name}
                        nameEn={store.nameEn}
                        logoUrl={store.logoUrl}
                        logoDataUrl={store.logoDataUrl}
                        size="md"
                        testId={`store-card-avatar-${store.id}`}
                      />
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
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-[#B45309] border border-amber-200">
                              প্ল্যান লিমিটের বাইরে — পজ
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                          <StoreConnectionBadge
                            status={connectionStatus}
                            testId={`my-store-connection-badge-${store.id}`}
                            compact
                          />
                        </div>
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
                      className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900"
                    >
                      {menuCtrl.lockedNoteBn}
                    </div>
                  )}

                  {/* Website Link + Copy / Share (if configured) */}
                  {(() => {
                    const websiteCheck = validateStoreWebsiteUrl(store.websiteUrl);
                    if (!websiteCheck.valid || !websiteCheck.normalized) return null;
                    const displayWebsite =
                      formatStoreWebsiteDisplay(websiteCheck.normalized) || websiteCheck.normalized;
                    const isWebsiteCopied =
                      websiteActionFeedback?.storeId === store.id &&
                      websiteActionFeedback.kind === 'copy';
                    const isWebsiteShared =
                      websiteActionFeedback?.storeId === store.id &&
                      websiteActionFeedback.kind === 'share';

                    return (
                      <div
                        data-testid={`store-card-website-row-${store.id}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80"
                      >
                        <a
                          href={websiteCheck.normalized}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`store-card-website-link-${store.id}`}
                          className="min-w-0 flex items-center gap-1.5 text-[11px] font-medium text-[#0F766E] hover:text-[#0B3B36] hover:underline"
                          title={websiteCheck.normalized}
                        >
                          <Globe className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{displayWebsite}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                        </a>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-testid={`copy-store-website-${store.id}`}
                            aria-label="ওয়েবসাইট লিংক কপি করুন"
                            onClick={() => void handleCopyWebsite(store.id, websiteCheck.normalized)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              isWebsiteCopied
                                ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {isWebsiteCopied ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : (
                              <Copy className="w-3 h-3 shrink-0" />
                            )}
                            <span>{isWebsiteCopied ? 'কপি হয়েছে' : 'কপি'}</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`share-store-website-${store.id}`}
                            aria-label="ওয়েবসাইট লিংক শেয়ার করুন"
                            onClick={() => void handleShareWebsite(store, websiteCheck.normalized)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              isWebsiteShared
                                ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {isWebsiteShared ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : (
                              <Share2 className="w-3 h-3 shrink-0" />
                            )}
                            <span>{isWebsiteShared ? 'শেয়ার হয়েছে' : 'শেয়ার'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}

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

                  <div className="space-y-1 pt-0.5">
                    <div
                      className="flex items-center justify-between gap-2 text-[11px] text-slate-600"
                      data-testid={`store-last-activity-${store.id}`}
                    >
                      <span className="text-slate-500">সর্বশেষ কার্যক্রম</span>
                      <span className="font-medium text-slate-700 text-right">
                        {cardMetrics.lastActivityMs
                          ? formatBanglaDateTime(cardMetrics.lastActivityMs)
                          : 'এখনো কোনো কার্যক্রম নেই'}
                      </span>
                    </div>
                    {(connectionStatus.lastSuccessAtMs !== null || connectionStatus.failureCount > 0) && (
                      <div
                        className="flex items-center justify-between gap-2 text-[11px] text-slate-600"
                        data-testid={`store-last-webhook-row-${store.id}`}
                      >
                        <span className="text-slate-500">সর্বশেষ সফল Webhook</span>
                        <span className="font-medium text-slate-700 text-right">
                          {connectionStatus.lastSuccessAtMs
                            ? formatBanglaDateTime(connectionStatus.lastSuccessAtMs)
                            : `ব্যর্থ: ${connectionStatus.failureCount.toLocaleString('bn-BD')} বার`}
                        </span>
                      </div>
                    )}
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
          className="pv-modal-backdrop"
          data-testid="store-delete-refusal-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-sm p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F172A]">স্টোর মুছে ফেলা যাবে না</h2>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setDeleteRefusalModal(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-testid="store-delete-refusal-reason"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900"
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

      {/* Force-Delete Confirmation Dialog with Data Warning + Optional Backups */}
      {deleteConfirmState && (() => {
        const { store: targetStore, eligibility } = deleteConfirmState;
        const { counts } = eligibility;
        const isNameMatched = deleteConfirmInput.trim() === targetStore.name.trim();
        const canConfirmDelete = !deletingStore && (isNameMatched || deleteUnderstandChecked);
        const closeDeleteModal = () => {
          if (deletingStore) return;
          setDeleteConfirmState(null);
          setDeleteConfirmInput('');
          setDeleteUnderstandChecked(false);
          setDownloadedBackupKinds({});
        };
        return (
          <div
            className="pv-modal-backdrop"
            data-testid="store-delete-confirm-modal"
            role="dialog"
            aria-modal="true"
          >
            <div className="pv-modal-sheet sm:max-w-lg p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="sm:hidden flex justify-center -mt-1">
                <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F172A]">স্টোর স্থায়ীভাবে মুছে ফেলুন</h2>
                <button
                  type="button"
                  aria-label="বন্ধ করুন"
                  disabled={deletingStore}
                  onClick={closeDeleteModal}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-testid="store-delete-confirm-target-name"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-[#0F172A] flex items-center justify-between gap-2"
              >
                <span className="truncate">{targetStore.name}</span>
                <span className="font-mono text-[11px] font-medium text-slate-500 shrink-0">
                  {targetStore.id}
                </span>
              </div>

              {eligibility.hasExistingData && eligibility.warningBn && (
                <div
                  data-testid="store-delete-warning-box"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5"
                >
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{eligibility.warningBn}</span>
                  </div>
                  <div className="pl-6 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-rose-800">
                    <span>পেমেন্ট সেশন: {counts.sessionCount.toLocaleString('bn-BD')}টি</span>
                    <span>পরিশোধিত: {counts.paidCount.toLocaleString('bn-BD')}টি</span>
                    {counts.smsCount > 0 && (
                      <span>SMS রেকর্ড: {counts.smsCount.toLocaleString('bn-BD')}টি</span>
                    )}
                    {counts.connectedAppCount > 0 && (
                      <span>সংযুক্ত ডিভাইস: {counts.connectedAppCount.toLocaleString('bn-BD')}টি</span>
                    )}
                  </div>
                </div>
              )}

              {/* Optional Backup Downloads (NEVER required to delete) */}
              <div
                data-testid="store-delete-backup-box"
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5"
              >
                <div className="text-xs font-bold text-slate-800">
                  ঐচ্ছিক ব্যাকআপ ডাউনলোড
                </div>
                <p className="text-[11px] text-slate-600">
                  মুছে ফেলার আগে চাইলে এই স্টোরের তথ্য ডাউনলোড করে রাখতে পারেন। ব্যাকআপ না নিয়েও স্টোর মুছে ফেলা যাবে।
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="backup-transactions-csv-btn"
                    onClick={() => handleDownloadStoreBackup('transactions', targetStore)}
                    className="inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    <span className="truncate">
                      ট্রানজ্যাকশন CSV ({counts.paidCount.toLocaleString('bn-BD')})
                    </span>
                    {downloadedBackupKinds.transactions ? (
                      <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="backup-sessions-csv-btn"
                    onClick={() => handleDownloadStoreBackup('sessions', targetStore)}
                    className="inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    <span className="truncate">
                      পেমেন্ট সেশন CSV ({counts.sessionCount.toLocaleString('bn-BD')})
                    </span>
                    {downloadedBackupKinds.sessions ? (
                      <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="backup-full-json-btn"
                    onClick={() => handleDownloadStoreBackup('full_json', targetStore)}
                    className="inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    <span className="truncate">সম্পূর্ণ ব্যাকআপ JSON</span>
                    {downloadedBackupKinds.full_json ? (
                      <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {counts.smsCount > 0 && (
                    <button
                      type="button"
                      data-testid="backup-sms-csv-btn"
                      onClick={() => handleDownloadStoreBackup('sms', targetStore)}
                      className="inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
                    >
                      <span className="truncate">
                        SMS লগ CSV ({counts.smsCount.toLocaleString('bn-BD')})
                      </span>
                      {downloadedBackupKinds.sms ? (
                        <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={handleConfirmDeleteStore} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="store-delete-confirm-input"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    নিশ্চিত করতে স্টোরের নাম লিখুন (অথবা নিচের চেকবক্সে টিক দিন)
                  </label>
                  <input
                    id="store-delete-confirm-input"
                    type="text"
                    autoComplete="off"
                    disabled={deletingStore}
                    data-testid="store-delete-confirm-input"
                    value={deleteConfirmInput}
                    onChange={(e) => setDeleteConfirmInput(e.target.value)}
                    placeholder={targetStore.name}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="store-delete-understand-checkbox"
                    disabled={deletingStore}
                    checked={deleteUnderstandChecked}
                    onChange={(e) => setDeleteUnderstandChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <span className="text-xs font-semibold text-slate-800">
                    আমি বুঝেছি, সব data মুছে যাবে
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deletingStore}
                    data-testid="store-delete-confirm-cancel-btn"
                    onClick={closeDeleteModal}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    data-testid="store-delete-confirm-submit-btn"
                    disabled={!canConfirmDelete}
                    className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-40"
                  >
                    {deletingStore ? 'মুছে ফেলা হচ্ছে...' : 'স্থায়ীভাবে মুছে ফেলুন'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* + New Store Modal */}
      {showCreate && (
        <div
          className="pv-modal-backdrop"
          data-testid="create-store-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">নতুন স্টোর তৈরি করুন</h2>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => {
                  resetCreateForm();
                  setShowCreate(false);
                }}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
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
              <form onSubmit={handleCreate} noValidate className="space-y-4">
                <div>
                  <label
                    htmlFor="create-store-name-input"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    স্টোরের নাম
                  </label>
                  <input
                    id="create-store-name-input"
                    data-testid="create-store-name-input"
                    type="text"
                    required
                    maxLength={80}
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="যেমন: আমার অনলাইন শপ"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    স্টোর লোগো (ঐচ্ছিক)
                  </label>
                  <StoreLogoUploader
                    name={storeName}
                    logoDataUrl={newLogoDataUrl}
                    onChangeLogoDataUrl={setNewLogoDataUrl}
                    testIdPrefix="create-store-logo"
                  />
                </div>

                <div>
                  <label
                    htmlFor="create-store-website-input"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    ওয়েবসাইট URL (ঐচ্ছিক)
                  </label>
                  <input
                    id="create-store-website-input"
                    data-testid="create-store-website-input"
                    type="url"
                    maxLength={512}
                    value={newWebsiteUrl}
                    onChange={(e) => setNewWebsiteUrl(e.target.value)}
                    placeholder="https://your-shop.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    ক্রেতা যাতে স্টোরটি চিনতে পারেন — অবশ্যই https:// দিয়ে শুরু হবে।
                  </p>
                </div>

                {error && (
                  <div
                    data-testid="create-store-error"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
                  >
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetCreateForm();
                      setShowCreate(false);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    data-testid="create-store-submit-btn"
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
        <div className="pv-modal-backdrop">
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">
              {createdKeyModal.storeName} তৈরি হয়েছে
            </h2>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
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
