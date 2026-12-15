import React, { useEffect } from 'react';
import { Menu, X } from 'lucide-react';
import {
  MOBILE_MORE_SLOT_LABEL_BN,
  type MobileBottomNavModel,
} from '../lib/mobileNav';

export interface MobileBottomNavProps<T extends string> {
  portal: 'merchant' | 'admin';
  model: MobileBottomNavModel<T>;
  activeTab: T;
  onSelectTab: (tab: T) => void;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  sheetTitle?: string;
  sheetHeaderContent?: React.ReactNode;
  sheetFooterContent?: React.ReactNode;
}

export function MobileBottomNav<T extends string>({
  portal,
  model,
  activeTab,
  onSelectTab,
  moreOpen,
  onMoreOpenChange,
  sheetTitle = 'আরও মেনু',
  sheetHeaderContent,
  sheetFooterContent,
}: MobileBottomNavProps<T>) {
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onMoreOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen, onMoreOpenChange]);

  const totalSlots = model.primarySlots.length + 1;
  const gridColsClass =
    totalSlots === 5
      ? 'grid-cols-5'
      : totalSlots === 4
        ? 'grid-cols-4'
        : totalSlots === 3
          ? 'grid-cols-3'
          : 'grid-cols-2';

  return (
    <>
      {/* Fixed Bottom Navigation Bar (< lg only) */}
      <nav
        aria-label={portal === 'admin' ? 'অ্যাডমিন মোবাইল নেভিগেশন' : 'মার্চেন্ট মোবাইল নেভিগেশন'}
        data-testid={`${portal}-mobile-bottom-nav`}
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 pb-safe print:hidden"
      >
        <div className={`grid ${gridColsClass} h-[62px] max-w-lg mx-auto px-1`}>
          {model.primarySlots.map((slot) => {
            const Icon = slot.icon;
            const active = !moreOpen && activeTab === slot.id;
            const showBadge = typeof slot.badge === 'number' && slot.badge > 0;
            const isNotif = slot.id === 'notifications';
            return (
              <button
                key={slot.id}
                type="button"
                data-testid={`${portal}-bottom-nav-${slot.id}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  onMoreOpenChange(false);
                  onSelectTab(slot.id);
                }}
                className={`relative flex flex-col items-center justify-center min-h-[48px] px-1 pt-1.5 pb-1 transition-colors select-none ${
                  active ? 'text-[#0F766E]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {active && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full bg-[#0F766E]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                  {showBadge && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center tabular-nums leading-none ${
                        isNotif ? 'bg-[#E11D48]' : 'bg-[#0F766E]'
                      }`}
                    >
                      {slot.badge! > 99 ? '৯৯+' : slot.badge!.toLocaleString('bn-BD')}
                    </span>
                  )}
                  {!showBadge && slot.unreadDot && (
                    <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#0F766E]" />
                  )}
                </span>
                <span className="text-[11px] font-semibold leading-tight mt-1 truncate max-w-full">
                  {slot.label}
                </span>
              </button>
            );
          })}

          {/* 5th Slot: আরও (opens bottom sheet) */}
          <button
            type="button"
            data-testid={`${portal}-bottom-nav-more`}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            onClick={() => onMoreOpenChange(!moreOpen)}
            className={`relative flex flex-col items-center justify-center min-h-[48px] px-1 pt-1.5 pb-1 transition-colors select-none ${
              moreOpen || model.isMoreActive
                ? 'text-[#0F766E]'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {(moreOpen || model.isMoreActive) && (
              <span
                className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full bg-[#0F766E]"
                aria-hidden="true"
              />
            )}
            <span className="relative inline-flex items-center justify-center">
              <Menu className="w-5 h-5" />
              {model.moreBadgeCount > 0 ? (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold text-white bg-[#0F766E] flex items-center justify-center tabular-nums leading-none">
                  {model.moreBadgeCount > 99
                    ? '৯৯+'
                    : model.moreBadgeCount.toLocaleString('bn-BD')}
                </span>
              ) : model.moreHasUnreadDot ? (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#0F766E]" />
              ) : null}
            </span>
            <span className="text-[11px] font-semibold leading-tight mt-1 truncate max-w-full">
              {MOBILE_MORE_SLOT_LABEL_BN}
            </span>
          </button>
        </div>
      </nav>

      {/* "আরও" Slide-Up Bottom Sheet (< lg only) */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-end justify-center print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={sheetTitle}
          data-testid={`${portal}-mobile-more-sheet`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onMoreOpenChange(false);
          }}
        >
          <div className="w-full bg-white rounded-t-3xl border-t border-slate-200 max-h-[85dvh] flex flex-col shadow-xl animate-[pvSheetUp_180ms_cubic-bezier(0.16,1,0.3,1)] pb-safe">
            {/* Drag Handle */}
            <div className="pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1.5 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            {/* Header */}
            <div className="px-5 pb-3 pt-1 flex items-center justify-between gap-3 border-b border-slate-200 shrink-0">
              <h2 className="text-base font-bold text-[#0F172A]">{sheetTitle}</h2>
              <button
                type="button"
                onClick={() => onMoreOpenChange(false)}
                aria-label="বন্ধ করুন"
                className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
              {sheetHeaderContent && <div className="pb-2">{sheetHeaderContent}</div>}

              <div className="space-y-1.5">
                {model.moreSheetItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  const showBadge = typeof item.badge === 'number' && item.badge > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`${portal}-more-sheet-item-${item.id}`}
                      onClick={() => {
                        onMoreOpenChange(false);
                        onSelectTab(item.id);
                      }}
                      className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-sm font-semibold transition-colors ${
                        active
                          ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                          : 'bg-white text-[#334155] border border-transparent hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-5 h-5 shrink-0 ${
                            active ? 'text-[#0F766E]' : 'text-slate-500'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {item.unreadDot && (
                          <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
                        )}
                        {showBadge && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 border border-amber-200 text-[#B45309] tabular-nums">
                            {item.badge!.toLocaleString('bn-BD')}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {sheetFooterContent && (
                <div className="pt-3 mt-2 border-t border-slate-200 space-y-2">
                  {sheetFooterContent}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
