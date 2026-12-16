import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Landmark,
  Pencil,
  QrCode,
  Save,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  compressQrFileToDataUrl,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  PAYMENT_CATEGORY_TABS,
  validateStoreBanglaQr,
  validateStoreBankDetails,
} from '../lib/checkoutFlow';
import { formatFirestoreErrorMessageBn } from '../lib/firestoreErrorFormat';
import type {
  PaymentAccountsMap,
  PaymentCategoryKey,
  PayStoreDoc,
  StoreBanglaQrConfig,
  StoreBankDetails,
  StorePaymentCategories,
  WalletEnabledMap,
} from '../types/payment';
import { PaymentMethodsManager } from './PaymentMethodsManager';

interface StorePaymentCategorySettingsProps {
  store: PayStoreDoc;
  canEdit: boolean;
  onSaveMethods: (
    nextAccounts: PaymentAccountsMap,
    nextEnabled: WalletEnabledMap
  ) => Promise<void>;
  onSavePaymentCategories: (input: {
    paymentCategories?: Partial<StorePaymentCategories>;
    bankDetails?: Partial<StoreBankDetails>;
    banglaQr?: Partial<StoreBanglaQrConfig>;
  }) => Promise<void>;
}

const CATEGORY_TO_FIELD: Record<PaymentCategoryKey, keyof StorePaymentCategories> = {
  mobile_banking: 'mobileBanking',
  card: 'card',
  bank: 'bank',
  bangla_qr: 'banglaQr',
};

const CATEGORY_ICONS: Record<PaymentCategoryKey, React.FC<{ className?: string }>> = {
  mobile_banking: Smartphone,
  card: CreditCard,
  bank: Landmark,
  bangla_qr: QrCode,
};

export const StorePaymentCategorySettings: React.FC<StorePaymentCategorySettingsProps> = ({
  store,
  canEdit,
  onSaveMethods,
  onSavePaymentCategories,
}) => {
  const [activeCategory, setActiveCategory] = useState<PaymentCategoryKey>('mobile_banking');
  const [togglingKey, setTogglingKey] = useState<PaymentCategoryKey | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Bank edit state (closed/locked by default)
  const [editingBank, setEditingBank] = useState(false);
  const [bankDraft, setBankDraft] = useState<StoreBankDetails>(() =>
    normalizeStoreBankDetails(store.bankDetails)
  );
  const [bankSaving, setBankSaving] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);

  // Bangla QR edit state (closed/locked by default)
  const [editingQr, setEditingQr] = useState(false);
  const [qrDraft, setQrDraft] = useState<StoreBanglaQrConfig>(() =>
    normalizeStoreBanglaQr(store.banglaQr)
  );
  const [qrUploading, setQrUploading] = useState(false);
  const [qrSaving, setQrSaving] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  const lastStoreIdRef = useRef<string | null>(store.id);

  const savedCategories = normalizeStorePaymentCategories(store.paymentCategories);
  const savedBank = normalizeStoreBankDetails(store.bankDetails);
  const savedQr = normalizeStoreBanglaQr(store.banglaQr);

  // Reset edit state ONLY when switching stores; keep locked view synced with saved values
  useEffect(() => {
    const storeChanged = lastStoreIdRef.current !== store.id;
    lastStoreIdRef.current = store.id;
    if (storeChanged) {
      setEditingBank(false);
      setEditingQr(false);
      setBankError(null);
      setQrError(null);
      setToggleError(null);
      setStatusBanner(null);
      setBankDraft(normalizeStoreBankDetails(store.bankDetails));
      setQrDraft(normalizeStoreBanglaQr(store.banglaQr));
      return;
    }
    if (!editingBank) {
      setBankDraft(normalizeStoreBankDetails(store.bankDetails));
    }
    if (!editingQr) {
      setQrDraft(normalizeStoreBanglaQr(store.banglaQr));
    }
  }, [store.id, store.bankDetails, store.banglaQr, editingBank, editingQr]);

  const showBanner = (msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const handleToggleCategory = async (categoryKey: PaymentCategoryKey) => {
    if (!canEdit || togglingKey) return;
    const field = CATEGORY_TO_FIELD[categoryKey];
    const nextValue = !savedCategories[field];
    setToggleError(null);
    setTogglingKey(categoryKey);
    try {
      await onSavePaymentCategories({
        paymentCategories: {
          ...savedCategories,
          [field]: nextValue,
        },
      });
      const label = PAYMENT_CATEGORY_TABS.find((t) => t.key === categoryKey)?.labelBn || '';
      showBanner(`${label} ${nextValue ? 'চালু করা হয়েছে' : 'বন্ধ করা হয়েছে'}।`);
    } catch (err) {
      setToggleError(
        formatFirestoreErrorMessageBn(err, 'ক্যাটাগরি আপডেট করা যায়নি। আবার চেষ্টা করুন।')
      );
    } finally {
      setTogglingKey(null);
    }
  };

  const openBankEdit = () => {
    setBankDraft(normalizeStoreBankDetails(store.bankDetails));
    setBankError(null);
    setEditingBank(true);
  };

  const cancelBankEdit = () => {
    setBankDraft(normalizeStoreBankDetails(store.bankDetails));
    setBankError(null);
    setEditingBank(false);
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || bankSaving) return;
    const check = validateStoreBankDetails(bankDraft);
    if (!check.valid) {
      setBankError(check.errorBn || 'ব্যাংকের তথ্য সঠিকভাবে লিখুন।');
      return;
    }
    setBankError(null);
    setBankSaving(true);
    try {
      await onSavePaymentCategories({ bankDetails: check.normalized });
      setBankDraft(check.normalized);
      setEditingBank(false);
      showBanner('ব্যাংক অ্যাকাউন্টের তথ্য সংরক্ষিত হয়েছে।');
    } catch (err) {
      setBankError(
        formatFirestoreErrorMessageBn(err, 'ব্যাংকের তথ্য সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।')
      );
    } finally {
      setBankSaving(false);
    }
  };

  const openQrEdit = () => {
    setQrDraft(normalizeStoreBanglaQr(store.banglaQr));
    setQrError(null);
    setEditingQr(true);
  };

  const cancelQrEdit = () => {
    setQrDraft(normalizeStoreBanglaQr(store.banglaQr));
    setQrError(null);
    setEditingQr(false);
  };

  const handleQrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setQrError(null);
    setQrUploading(true);
    try {
      const dataUrl = await compressQrFileToDataUrl(file);
      setQrDraft((prev) => ({ ...prev, qrImageDataUrl: dataUrl }));
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'QR ইমেজ আপলোড করা যায়নি।');
    } finally {
      setQrUploading(false);
    }
  };

  const handleSaveQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || qrSaving || qrUploading) return;
    const check = validateStoreBanglaQr(qrDraft);
    if (!check.valid) {
      setQrError(check.errorBn || 'বাংলা QR তথ্য সঠিক নয়।');
      return;
    }
    setQrError(null);
    setQrSaving(true);
    try {
      await onSavePaymentCategories({ banglaQr: check.normalized });
      setQrDraft(check.normalized);
      setEditingQr(false);
      showBanner('বাংলা QR সেটিংস সংরক্ষিত হয়েছে।');
    } catch (err) {
      setQrError(
        formatFirestoreErrorMessageBn(err, 'বাংলা QR সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।')
      );
    } finally {
      setQrSaving(false);
    }
  };

  const activeField = CATEGORY_TO_FIELD[activeCategory];
  const activeEnabled = savedCategories[activeField];
  const activeTabMeta = PAYMENT_CATEGORY_TABS.find((t) => t.key === activeCategory)!;
  const ActiveIcon = CATEGORY_ICONS[activeCategory];

  const hasSavedBank = Boolean(
    savedBank.bankName ||
      savedBank.accountName ||
      savedBank.accountNumber ||
      savedBank.branch ||
      savedBank.routingNumber
  );
  const hasSavedQr = Boolean(savedQr.qrImageDataUrl || savedQr.merchantId);

  return (
    <div className="space-y-4 min-w-0" data-testid="store-payment-category-settings">
      {/* Category Tab Bar — mirrors checkout page categories */}
      <div
        role="tablist"
        aria-label="পেমেন্ট ক্যাটাগরি"
        className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-1"
        data-testid="store-payment-category-tabs"
      >
        {PAYMENT_CATEGORY_TABS.map((tab) => {
          const Icon = CATEGORY_ICONS[tab.key];
          const isSelected = activeCategory === tab.key;
          const isOn = savedCategories[CATEGORY_TO_FIELD[tab.key]];
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`payment-category-tab-${tab.key}`}
              onClick={() => {
                setActiveCategory(tab.key);
                setToggleError(null);
              }}
              className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isSelected
                  ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-2xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]/40 hover:text-[#0F766E]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.labelBn}</span>
              <span
                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
                  isSelected
                    ? isOn
                      ? 'bg-white/20 text-white'
                      : 'bg-black/15 text-white/80'
                    : isOn
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {isOn ? 'চালু' : 'বন্ধ'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Transient feedback banner */}
      {statusBanner && (
        <div
          role="status"
          data-testid="payment-category-saved-banner"
          className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-800"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}

      {toggleError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{toggleError}</span>
        </div>
      )}

      {/* Category ON/OFF Toggle Header Card */}
      <div
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-wrap items-center justify-between gap-3"
        data-testid={`payment-category-toggle-card-${activeCategory}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
            <ActiveIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">{activeTabMeta.labelBn}</h2>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              {activeEnabled
                ? 'চালু আছে — পেমেন্ট পেজে দেখাবে'
                : 'বন্ধ আছে — পেমেন্ট পেজে দেখাবে না'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={activeEnabled}
          aria-label={`${activeTabMeta.labelBn} চালু বা বন্ধ করুন`}
          data-testid={`toggle-category-${activeCategory}`}
          disabled={!canEdit || togglingKey !== null}
          onClick={() => void handleToggleCategory(activeCategory)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
            activeEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition-transform ${
              activeEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Tab 1: মোবাইল ব্যাংকিং — existing PaymentMethodsManager unchanged */}
      {activeCategory === 'mobile_banking' && (
        <PaymentMethodsManager
          store={store}
          canEdit={canEdit}
          onSaveMethods={onSaveMethods}
          showBulkRuleBar={false}
          showHonestCustomerPreview
          layout="grid"
        />
      )}

      {/* Tab 2: কার্ড — merchant-side disabled card settings with শীঘ্রই আসছে */}
      {activeCategory === 'card' && (
        <section
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4"
          data-testid="store-card-settings-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">কার্ড গেটওয়ে সেটিংস</h3>
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
              শীঘ্রই আসছে
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 opacity-60 pointer-events-none select-none">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                কার্ড নেটওয়ার্ক
              </label>
              <input
                type="text"
                disabled
                value="Visa, Mastercard, Amex"
                readOnly
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                মার্চেন্ট গেটওয়ে আইডি
              </label>
              <input
                type="text"
                disabled
                value=""
                placeholder="শীঘ্রই আসছে"
                readOnly
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500"
              />
            </div>
          </div>
        </section>
      )}

      {/* Tab 3: ব্যাংক — locked saved view + Edit form */}
      {activeCategory === 'bank' && (
        <section
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4"
          data-testid="store-bank-settings-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">ব্যাংক অ্যাকাউন্ট তথ্য</h3>
            {canEdit && !editingBank && (
              <button
                type="button"
                onClick={openBankEdit}
                data-testid="edit-store-bank-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors shrink-0"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>{hasSavedBank ? 'সম্পাদনা' : 'তথ্য যোগ করুন'}</span>
              </button>
            )}
          </div>

          {editingBank ? (
            <form onSubmit={handleSaveBank} className="space-y-4" data-testid="bank-edit-form">
              {bankError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{bankError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="store-bank-name"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    ব্যাংকের নাম
                  </label>
                  <input
                    id="store-bank-name"
                    data-testid="input-bank-name"
                    type="text"
                    maxLength={120}
                    disabled={bankSaving}
                    value={bankDraft.bankName}
                    onChange={(e) =>
                      setBankDraft((prev) => ({ ...prev, bankName: e.target.value }))
                    }
                    placeholder="যেমন: Dutch-Bangla Bank"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-bank-account-name"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    অ্যাকাউন্টের নাম
                  </label>
                  <input
                    id="store-bank-account-name"
                    data-testid="input-bank-account-name"
                    type="text"
                    maxLength={120}
                    disabled={bankSaving}
                    value={bankDraft.accountName}
                    onChange={(e) =>
                      setBankDraft((prev) => ({ ...prev, accountName: e.target.value }))
                    }
                    placeholder="যেমন: KenaX Enterprise"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-bank-account-number"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    অ্যাকাউন্ট নম্বর
                  </label>
                  <input
                    id="store-bank-account-number"
                    data-testid="input-bank-account-number"
                    type="text"
                    maxLength={64}
                    disabled={bankSaving}
                    value={bankDraft.accountNumber}
                    onChange={(e) =>
                      setBankDraft((prev) => ({ ...prev, accountNumber: e.target.value }))
                    }
                    placeholder="যেমন: 1011100012345"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-bank-branch"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    শাখা (Branch)
                  </label>
                  <input
                    id="store-bank-branch"
                    data-testid="input-bank-branch"
                    type="text"
                    maxLength={120}
                    disabled={bankSaving}
                    value={bankDraft.branch}
                    onChange={(e) =>
                      setBankDraft((prev) => ({ ...prev, branch: e.target.value }))
                    }
                    placeholder="যেমন: গুলশান শাখা, ঢাকা"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="store-bank-routing-number"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    রাউটিং নম্বর (ঐচ্ছিক)
                  </label>
                  <input
                    id="store-bank-routing-number"
                    data-testid="input-bank-routing-number"
                    type="text"
                    maxLength={40}
                    disabled={bankSaving}
                    value={bankDraft.routingNumber}
                    onChange={(e) =>
                      setBankDraft((prev) => ({ ...prev, routingNumber: e.target.value }))
                    }
                    placeholder="যেমন: 090261726"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={bankSaving}
                  onClick={cancelBankEdit}
                  data-testid="cancel-store-bank-btn"
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={bankSaving}
                  data-testid="save-store-bank-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm font-semibold disabled:opacity-60 shadow-2xs transition-colors"
                >
                  <Save className="w-4 h-4" />
                  <span>{bankSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          ) : (
            <dl
              data-testid="bank-locked-view"
              className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
            >
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">ব্যাংকের নাম</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 break-words">
                  {savedBank.bankName || <span className="text-slate-400 font-normal">সেট করা হয়নি</span>}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">অ্যাকাউন্টের নাম</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 break-words">
                  {savedBank.accountName || <span className="text-slate-400 font-normal">সেট করা হয়নি</span>}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">অ্যাকাউন্ট নম্বর</dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 break-all">
                  {savedBank.accountNumber || <span className="text-slate-400 font-sans font-normal">সেট করা হয়নি</span>}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">শাখা</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 break-words">
                  {savedBank.branch || <span className="text-slate-400 font-normal">সেট করা হয়নি</span>}
                </dd>
              </div>
              <div className="sm:col-span-2 rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <dt className="text-xs font-semibold text-slate-600">রাউটিং নম্বর</dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 break-all">
                  {savedBank.routingNumber || <span className="text-slate-400 font-sans font-normal">সেট করা হয়নি</span>}
                </dd>
              </div>
            </dl>
          )}
        </section>
      )}

      {/* Tab 4: বাংলা QR — locked saved view + Edit form */}
      {activeCategory === 'bangla_qr' && (
        <section
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4"
          data-testid="store-bangla-qr-settings-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">বাংলা QR সেটিংস</h3>
            {canEdit && !editingQr && (
              <button
                type="button"
                onClick={openQrEdit}
                data-testid="edit-store-bangla-qr-btn"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors shrink-0"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>{hasSavedQr ? 'সম্পাদনা' : 'QR যোগ করুন'}</span>
              </button>
            )}
          </div>

          {editingQr ? (
            <form onSubmit={handleSaveQr} className="space-y-4" data-testid="bangla-qr-edit-form">
              {qrError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{qrError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div className="space-y-2.5">
                  <label className="block text-sm font-semibold text-slate-800">
                    বাংলা QR ইমেজ
                  </label>
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleQrFileSelected}
                    className="hidden"
                  />
                  <div className="flex items-center gap-3">
                    {qrDraft.qrImageDataUrl ? (
                      <img
                        src={qrDraft.qrImageDataUrl}
                        alt="বাংলা QR প্রিভিউ"
                        className="w-28 h-28 rounded-xl border border-slate-200 object-contain bg-white p-1.5 shrink-0"
                      />
                    ) : (
                      <div className="w-28 h-28 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                        <QrCode className="w-8 h-8" />
                      </div>
                    )}
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={qrSaving || qrUploading}
                        onClick={() => qrInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 disabled:opacity-50 transition-colors"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>
                          {qrUploading
                            ? 'আপলোড হচ্ছে...'
                            : qrDraft.qrImageDataUrl
                              ? 'ইমেজ বদলান'
                              : 'QR আপলোড করুন'}
                        </span>
                      </button>
                      {qrDraft.qrImageDataUrl && (
                        <button
                          type="button"
                          disabled={qrSaving || qrUploading}
                          onClick={() => setQrDraft((prev) => ({ ...prev, qrImageDataUrl: '' }))}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>ইমেজ মুছুন</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="store-bangla-qr-merchant-id"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    মার্চেন্ট আইডি
                  </label>
                  <input
                    id="store-bangla-qr-merchant-id"
                    data-testid="input-bangla-qr-merchant-id"
                    type="text"
                    maxLength={80}
                    disabled={qrSaving}
                    value={qrDraft.merchantId}
                    onChange={(e) =>
                      setQrDraft((prev) => ({ ...prev, merchantId: e.target.value }))
                    }
                    placeholder="যেমন: BQR-102938"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={qrSaving || qrUploading}
                  onClick={cancelQrEdit}
                  data-testid="cancel-store-bangla-qr-btn"
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={qrSaving || qrUploading}
                  data-testid="save-store-bangla-qr-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm font-semibold disabled:opacity-60 shadow-2xs transition-colors"
                >
                  <Save className="w-4 h-4" />
                  <span>{qrSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div
              data-testid="bangla-qr-locked-view"
              className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center"
            >
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-3.5 flex items-center gap-3.5">
                {savedQr.qrImageDataUrl ? (
                  <img
                    src={savedQr.qrImageDataUrl}
                    alt="সংরক্ষিত বাংলা QR"
                    className="w-20 h-20 rounded-xl border border-slate-200 object-contain bg-white p-1 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                    <QrCode className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-600">QR ইমেজ</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {savedQr.qrImageDataUrl ? 'আপলোডকৃত QR সংরক্ষিত' : (
                      <span className="text-slate-400 font-normal">সেট করা হয়নি</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-3 min-w-0">
                <div className="text-xs font-semibold text-slate-600">মার্চেন্ট আইডি</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 break-all">
                  {savedQr.merchantId || (
                    <span className="text-slate-400 font-sans font-normal">সেট করা হয়নি</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
