import type { ComponentType } from 'react';
import {
  Bell,
  LayoutDashboard,
  Menu,
  Receipt,
  Smartphone,
  Store,
  Users,
} from 'lucide-react';
import type { AdminTab } from './adminDashboard';

export interface MobileNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number;
  unreadDot?: boolean;
}

export interface MobileBottomNavModel<T extends string = string> {
  /** Direct navigation slots (max 4; the 5th slot is always "আরও"). */
  primarySlots: MobileNavItem<T>[];
  /** Remaining tabs displayed inside the "আরও" slide-up bottom sheet. */
  moreSheetItems: MobileNavItem<T>[];
  /** True when the currently active tab lives inside the "আরও" sheet. */
  isMoreActive: boolean;
  /** Aggregate badge count / dot indicator for the "আরও" slot. */
  moreBadgeCount: number;
  moreHasUnreadDot: boolean;
}

export const MOBILE_MORE_SLOT_LABEL_BN = 'আরও';
export const MOBILE_MORE_ICON = Menu;

/**
 * Merchant bottom navigation:
 * Exact 5 slots: ড্যাশবোর্ড | লেনদেন | স্টোর | ফোন | আরও
 * All remaining merchant tabs appear inside the "আরও" bottom sheet.
 */
export function buildMerchantMobileNavModel<T extends string>(
  allMerchantItems: ReadonlyArray<MobileNavItem<T>>,
  activeTab: T
): MobileBottomNavModel<T> {
  const byId = new Map<T, MobileNavItem<T>>();
  for (const item of allMerchantItems) {
    byId.set(item.id, item);
  }

  const primaryConfig: Array<{
    id: T;
    shortLabel: string;
    icon: ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview' as T, shortLabel: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    { id: 'sessions' as T, shortLabel: 'লেনদেন', icon: Receipt },
    { id: 'my_stores' as T, shortLabel: 'স্টোর', icon: Store },
    { id: 'device' as T, shortLabel: 'ফোন', icon: Smartphone },
  ];

  const primaryIds = new Set<T>();
  const primarySlots: MobileNavItem<T>[] = [];
  for (const cfg of primaryConfig) {
    const found = byId.get(cfg.id);
    if (!found) continue;
    primaryIds.add(cfg.id);
    primarySlots.push({
      id: found.id,
      label: cfg.shortLabel,
      icon: cfg.icon,
      badge: found.badge,
      unreadDot: found.unreadDot,
    });
  }

  const moreSheetItems = allMerchantItems.filter((item) => !primaryIds.has(item.id));
  const isMoreActive = moreSheetItems.some((item) => item.id === activeTab);
  const moreBadgeCount = moreSheetItems.reduce(
    (sum, item) => sum + (typeof item.badge === 'number' && item.badge > 0 ? item.badge : 0),
    0
  );
  const moreHasUnreadDot = moreSheetItems.some((item) => Boolean(item.unreadDot));

  return {
    primarySlots,
    moreSheetItems,
    isMoreActive,
    moreBadgeCount,
    moreHasUnreadDot,
  };
}

/**
 * Admin bottom navigation:
 * Up to 5 slots: ড্যাশবোর্ড | মার্চেন্ট | লেনদেন | বিজ্ঞপ্তি | আরও
 * Strictly filters against `visiblePermittedItems` (same permission filter as desktop sidebar).
 * Staff NEVER see any unpermitted tab in either the bottom nav or the "আরও" sheet.
 */
export function buildAdminMobileNavModel(
  visiblePermittedItems: ReadonlyArray<MobileNavItem<AdminTab>>,
  activeTab: AdminTab
): MobileBottomNavModel<AdminTab> {
  const byId = new Map<AdminTab, MobileNavItem<AdminTab>>();
  for (const item of visiblePermittedItems) {
    byId.set(item.id, item);
  }

  const primaryIds = new Set<AdminTab>();
  const primarySlots: MobileNavItem<AdminTab>[] = [];

  // 1. ড্যাশবোর্ড
  const dash = byId.get('dashboard');
  if (dash) {
    primaryIds.add(dash.id);
    primarySlots.push({
      ...dash,
      label: 'ড্যাশবোর্ড',
      icon: LayoutDashboard,
    });
  }

  // 2. মার্চেন্ট
  const accounts = byId.get('accounts');
  if (accounts) {
    primaryIds.add(accounts.id);
    primarySlots.push({
      ...accounts,
      label: 'মার্চেন্ট',
      icon: Users,
    });
  }

  // 3. লেনদেন (uses 'payments' for staff when permitted, or 'platform_store' for Super Admin)
  const txTab = byId.get('payments') ?? byId.get('platform_store');
  if (txTab) {
    primaryIds.add(txTab.id);
    primarySlots.push({
      ...txTab,
      label: 'লেনদেন',
      icon: Receipt,
    });
  }

  // 4. বিজ্ঞপ্তি (with unread badge)
  const notif = byId.get('notifications');
  if (notif) {
    primaryIds.add(notif.id);
    primarySlots.push({
      ...notif,
      label: 'বিজ্ঞপ্তি',
      icon: Bell,
    });
  }

  // Remaining permitted tabs fill the "আরও" sheet (and never exceed 4 direct slots + 1 আরও = 5)
  const moreSheetItems = visiblePermittedItems.filter((item) => !primaryIds.has(item.id));
  const isMoreActive = moreSheetItems.some((item) => item.id === activeTab);
  const moreBadgeCount = moreSheetItems.reduce(
    (sum, item) => sum + (typeof item.badge === 'number' && item.badge > 0 ? item.badge : 0),
    0
  );
  const moreHasUnreadDot = moreSheetItems.some((item) => Boolean(item.unreadDot));

  return {
    primarySlots,
    moreSheetItems,
    isMoreActive,
    moreBadgeCount,
    moreHasUnreadDot,
  };
}
