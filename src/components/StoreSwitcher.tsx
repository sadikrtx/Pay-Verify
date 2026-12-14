import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, LayoutGrid } from 'lucide-react';
import type { PayStoreDoc } from '../types/payment';
import { StoreBrandAvatar } from './PaymentMethodMarks';

interface StoreSwitcherProps {
  stores: ReadonlyArray<PayStoreDoc>;
  selectedStore: PayStoreDoc | null;
  isAllStoresOverview: boolean;
  onSelectAllStores: () => void;
  onSelectStore: (storeId: string) => void;
  variant: 'desktop' | 'mobile';
}

export const StoreSwitcher: React.FC<StoreSwitcherProps> = ({
  stores,
  selectedStore,
  isAllStoresOverview,
  onSelectAllStores,
  onSelectStore,
  variant,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const isDesktop = variant === 'desktop';
  const activeHasLogo = Boolean(
    selectedStore && ((selectedStore.logoDataUrl || '').trim() || (selectedStore.logoUrl || '').trim())
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id={isDesktop ? 'desktop-store-switcher' : 'mobile-store-switcher'}
        data-testid={isDesktop ? 'desktop-store-switcher' : 'mobile-store-switcher'}
        aria-label="স্টোর নির্বাচন করুন"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={
          isDesktop
            ? 'w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 focus:outline-none focus:ring-2 focus:ring-teal-500 flex items-center justify-between gap-2 transition-colors'
            : 'max-w-[165px] px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 focus:outline-none focus:ring-2 focus:ring-teal-500 flex items-center justify-between gap-1.5 transition-colors'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          {isAllStoresOverview || !selectedStore ? (
            <span className="w-5 h-5 rounded-md bg-teal-50 border border-teal-200/80 text-teal-700 flex items-center justify-center shrink-0">
              <LayoutGrid className="w-3 h-3" />
            </span>
          ) : activeHasLogo ? (
            <StoreBrandAvatar
              name={selectedStore.name}
              nameEn={selectedStore.nameEn}
              logoDataUrl={selectedStore.logoDataUrl}
              logoUrl={selectedStore.logoUrl}
              size="xs"
            />
          ) : (
            <StoreBrandAvatar
              name={selectedStore.name}
              nameEn={selectedStore.nameEn}
              size="xs"
            />
          )}
          <span className="truncate">
            {isAllStoresOverview || !selectedStore
              ? 'সব স্টোর'
              : `${selectedStore.name}${selectedStore.suspended ? ' (স্থগিত)' : ''}`}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="স্টোর তালিকা"
          data-testid={isDesktop ? 'desktop-store-switcher-menu' : 'mobile-store-switcher-menu'}
          className={`absolute z-50 mt-1.5 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 max-h-72 overflow-y-auto ${
            isDesktop ? 'left-0 right-0' : 'right-0 w-60 max-w-[calc(100vw-2rem)]'
          }`}
        >
          {/* Option 1: Always "সব স্টোর" first */}
          <button
            type="button"
            role="option"
            aria-selected={isAllStoresOverview}
            data-testid="store-switcher-option-all"
            onClick={() => {
              setOpen(false);
              onSelectAllStores();
            }}
            className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
              isAllStoresOverview
                ? 'bg-teal-50 text-teal-800'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="w-5 h-5 rounded-md bg-teal-50 border border-teal-200/80 text-teal-700 flex items-center justify-center shrink-0">
                <LayoutGrid className="w-3 h-3" />
              </span>
              <span className="truncate">সব স্টোর</span>
            </span>
            {isAllStoresOverview && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
          </button>

          <div className="my-1 border-t border-slate-100" />

          {stores.map((st) => {
            const isActive = !isAllStoresOverview && selectedStore?.id === st.id;
            return (
              <button
                key={st.id}
                type="button"
                role="option"
                aria-selected={isActive}
                data-testid={`store-switcher-option-${st.id}`}
                onClick={() => {
                  setOpen(false);
                  onSelectStore(st.id);
                }}
                className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <StoreBrandAvatar
                    name={st.name}
                    nameEn={st.nameEn}
                    logoDataUrl={st.logoDataUrl}
                    logoUrl={st.logoUrl}
                    size="xs"
                  />
                  <span className="truncate">
                    {st.name}
                    {st.suspended ? ' (স্থগিত)' : ''}
                  </span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
