import React, { useMemo, useState } from 'react';
import { ArrowUpRight, ExternalLink, Eye, Globe, Lock, Settings } from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  CHECKOUT_METHOD_BRANDS,
  CHECKOUT_METHODS,
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  enforceEnabledRequiresSavedNumber,
  formatStoreWebsiteDisplay,
  normalizePaymentAccounts,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  PAYMENT_ACTION_LABELS_BN,
  PAYMENT_PAGE_THEME_LABELS_BN,
  resolveStoreCheckoutOptions,
  toBanglaDigits,
  validateStoreWebsiteUrl,
} from '../lib/checkoutFlow';
import { DEFAULT_STORE_ACCENT } from '../types/payment';
import { isStoreOff, isStoreSuspended } from '../lib/storeSuspension';
import { HostedPaymentPage } from './HostedPaymentPage';
import { StoreBrandAvatar } from './PaymentMethodMarks';
import { PaymentLogo } from './PaymentLogo';

interface PaymentPageSettingsViewProps {
  onOpenStoreSettings?: () => void;
}

export const PaymentPageSettingsView: React.FC<PaymentPageSettingsViewProps> = ({
  onOpenStoreSettings,
}) => {
  const { selectedStore } = usePayVerify();
  const [previewOpen, setPreviewOpen] = useState(false);

  const previewOptions = useMemo(() => {
    if (!selectedStore) return [];
    return resolveStoreCheckoutOptions(selectedStore);
  }, [selectedStore]);

  const offMethods = useMemo(() => {
    if (!selectedStore) return [];
    const accounts = normalizePaymentAccounts(selectedStore.paymentAccounts, selectedStore.numbers);
    const enabled = enforceEnabledRequiresSavedNumber(selectedStore.numberEnabled, accounts);
    return CHECKOUT_METHODS.filter((m) => !enabled[m] || accounts[m].every((e) => !e.active));
  }, [selectedStore]);

  if (!selectedStore) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">পেমেন্ট পেজ সেটিংস</h1>
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-600">
          প্রথমে একটি স্টোর নির্বাচন করুন অথবা নতুন স্টোর তৈরি করুন।
        </div>
      </div>
    );
  }

  const accentColor = selectedStore.accentColor || DEFAULT_STORE_ACCENT;

  return (
    <div className="space-y-6 max-w-4xl" data-testid="payment-page-settings-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">পেমেন্ট পেজ সেটিংস</h1>
        <div className="flex items-center gap-2.5 flex-wrap">
          {onOpenStoreSettings && (
            <button
              type="button"
              onClick={onOpenStoreSettings}
              data-testid="goto-store-settings-btn"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 shadow-2xs transition-colors"
            >
              <Settings className="w-4 h-4 text-slate-600 shrink-0" />
              <span>স্টোর সেটিংস</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            data-testid="open-checkout-preview-btn"
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-bold hover:bg-teal-700 shadow-xs transition-colors"
          >
            <Eye className="w-4 h-4 shrink-0" />
            <span>পূর্ণ পেজ প্রিভিউ</span>
          </button>
        </div>
      </div>

      {/* Live Customer Checkout Header Preview (Read-Only) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">কাস্টমার পেমেন্ট পেজ প্রিভিউ</h2>
          {onOpenStoreSettings && (
            <button
              type="button"
              onClick={onOpenStoreSettings}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
            >
              <span>নাম, লোগো ও রঙ বদলাতে স্টোর সেটিংসে যান</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        <div
          className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
          data-testid="branding-header-preview"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <StoreBrandAvatar
              name={selectedStore.name}
              nameEn={selectedStore.nameEn}
              logoUrl={selectedStore.logoUrl}
              logoDataUrl={selectedStore.logoDataUrl}
              size="md"
            />
            <div className="min-w-0">
              <div className="text-base font-bold text-slate-900 truncate">
                {selectedStore.name}
              </div>
              <div className="flex items-center gap-2 text-xs mt-0.5 flex-wrap">
                {selectedStore.nameEn?.trim() && (
                  <span className="text-slate-600 truncate">{selectedStore.nameEn.trim()}</span>
                )}
                {(() => {
                  const w = validateStoreWebsiteUrl(selectedStore.websiteUrl);
                  if (!w.valid || !w.normalized) return null;
                  return (
                    <a
                      href={w.normalized}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline"
                    >
                      <Globe className="w-3 h-3 shrink-0" />
                      <span>{formatStoreWebsiteDisplay(w.normalized) || w.normalized}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  );
                })()}
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>নিরাপদ পেমেন্ট</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span>অ্যাকসেন্ট রঙ:</span>
              <span
                className="w-4 h-4 rounded-md border border-slate-300 inline-block"
                style={{ backgroundColor: accentColor }}
                title={accentColor}
              />
              <span className="font-mono text-slate-800">{accentColor}</span>
            </div>
            <div className="tabular-nums">
              সেশন মেয়াদ:{' '}
              <strong className="text-slate-900">
                {toBanglaDigits(selectedStore.sessionMinutes || 15)} মিনিট
              </strong>
            </div>
            <div className="tabular-nums" data-testid="payment-page-cancel-delay-summary">
              বাতিল হলে ফিরবে:{' '}
              <strong className="text-slate-900">
                {toBanglaDigits(
                  normalizeRedirectDelaySeconds(
                    selectedStore.cancelRedirectDelaySeconds,
                    DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
                  )
                )}{' '}
                সেকেন্ড
              </strong>
            </div>
            <div className="tabular-nums" data-testid="payment-page-success-delay-summary">
              সফল হলে ফিরবে:{' '}
              <strong className="text-slate-900">
                {toBanglaDigits(
                  normalizeRedirectDelaySeconds(
                    selectedStore.successRedirectDelaySeconds,
                    DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
                  )
                )}{' '}
                সেকেন্ড
              </strong>
            </div>
            <div data-testid="payment-page-theme-summary">
              পেমেন্ট পেজের থিম:{' '}
              <strong className="text-slate-900">
                {PAYMENT_PAGE_THEME_LABELS_BN[normalizePaymentPageTheme(selectedStore.paymentPageTheme)]}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Read-Only Active Payment Methods Shown on Customer Page */}
      <div
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 space-y-4"
        data-testid="payment-page-active-methods"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-bold text-slate-900">পেমেন্ট পেজে সক্রিয় মাধ্যমসমূহ</h2>
            <span className="text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-md tabular-nums">
              {toBanglaDigits(previewOptions.length)}টি সক্রিয়
            </span>
          </div>
          {onOpenStoreSettings && (
            <button
              type="button"
              onClick={onOpenStoreSettings}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
            >
              <span>রিসিভিং নম্বর পরিবর্তন করতে স্টোর সেটিংসে যান</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        {previewOptions.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700">
            কাস্টমারের পেমেন্ট পেজে এখনো কোনো মাধ্যম চালু নেই। স্টোর সেটিংস থেকে রিসিভিং নম্বর যোগ ও চালু করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {previewOptions.map((opt) => {
              const b = CHECKOUT_METHOD_BRANDS[opt.method];
              return (
                <div
                  key={opt.method}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PaymentLogo method={opt.method} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold" style={{ color: b.primaryHex }}>
                        {b.name}
                      </div>
                      <div className="text-sm font-mono font-semibold text-slate-900 truncate">
                        {opt.number}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#0F766E] bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full shrink-0">
                    {PAYMENT_ACTION_LABELS_BN[opt.actionType]}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {offMethods.length > 0 && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {offMethods.map((m) => (
              <span
                key={m}
                className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 font-medium text-slate-700"
              >
                বন্ধ আছে: {CHECKOUT_METHOD_BRANDS[m].name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Safe Full-Screen Preview Modal (TEST Mode — creates zero real sessions) */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="পেমেন্ট পেজ প্রিভিউ"
          data-testid="checkout-preview-modal"
        >
          <HostedPaymentPage
            sessionId="preview-test-session"
            previewConfig={{
              storeName: selectedStore.name,
              storeNameEn: selectedStore.nameEn || '',
              logoUrl: selectedStore.logoUrl || '',
              logoDataUrl: selectedStore.logoDataUrl || '',
              websiteUrl: selectedStore.websiteUrl || '',
              orderId: 'TEST-INV-2026',
              payablePaisa: 125000,
              sessionMinutes: selectedStore.sessionMinutes || 15,
              methods: previewOptions,
              paymentCategories: selectedStore.paymentCategories,
              bankDetails: selectedStore.bankDetails,
              banglaQr: selectedStore.banglaQr,
              storeSuspended: isStoreSuspended(selectedStore),
              storeInactive: isStoreOff(selectedStore),
              paymentPageTheme: normalizePaymentPageTheme(selectedStore.paymentPageTheme),
              onClosePreview: () => setPreviewOpen(false),
            }}
          />
        </div>
      )}
    </div>
  );
};
