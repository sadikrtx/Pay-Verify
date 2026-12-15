import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bell, BookOpen, CreditCard, Inbox, LayoutDashboard, MessageSquareText, Receipt, Settings, Smartphone, Sparkles, Store, Users } from 'lucide-react';
import {
  buildAdminMobileNavModel,
  buildMerchantMobileNavModel,
  MOBILE_MORE_SLOT_LABEL_BN,
  type MobileNavItem,
} from './mobileNav';
import { isDashboardAreaPermitted, type AdminTab, type CanAdminFn } from './adminDashboard';

const ALL_MERCHANT_NAV_FIXTURE: MobileNavItem[] = [
  { id: 'overview', label: 'ওভারভিউ', icon: LayoutDashboard },
  { id: 'sessions', label: 'লাইভ সেশন', icon: Receipt, badge: 3 },
  { id: 'unmatched_sms', label: 'মেলেনি এমন SMS', icon: Inbox, badge: 2 },
  { id: 'sms', label: 'SMS লগ', icon: MessageSquareText },
  { id: 'payment_page', label: 'পেমেন্ট পেজ সেটিংস', icon: CreditCard },
  { id: 'store_settings', label: 'স্টোর সেটিংস', icon: Settings },
  { id: 'my_stores', label: 'আমার স্টোরসমূহ', icon: Store },
  { id: 'device', label: 'ফোন সংযোগ', icon: Smartphone, unreadDot: true },
  { id: 'api_docs', label: 'API ডকুমেন্ট', icon: BookOpen },
  { id: 'changelog', label: 'নতুন কি এসেছে', icon: Sparkles, unreadDot: true },
  { id: 'account', label: 'অ্যাকাউন্ট', icon: Users },
];

const ALL_ADMIN_NAV_FIXTURE: MobileNavItem<AdminTab>[] = [
  { id: 'dashboard', label: 'ওভারভিউ', icon: LayoutDashboard },
  { id: 'summary', label: 'মার্চেন্ট সামারি', icon: Receipt },
  { id: 'accounts', label: 'মার্চেন্ট ও প্যাকেজ', icon: Users, badge: 12 },
  { id: 'plans', label: 'প্যাকেজ ম্যানেজমেন্ট', icon: CreditCard },
  { id: 'platform_store', label: 'প্ল্যাটফর্ম স্টোর', icon: Store, badge: 4 },
  { id: 'payments', label: 'প্যাকেজ পেমেন্ট', icon: CreditCard },
  { id: 'app_updates', label: 'অ্যাপ আপডেট', icon: Smartphone },
  { id: 'merchant_notes', label: 'মার্চেন্ট নোট', icon: MessageSquareText, badge: 1 },
  { id: 'staff', label: 'স্টাফ ও রোল', icon: Users },
  { id: 'landing', label: 'ল্যান্ডিং ও ব্র্যান্ডিং', icon: Store },
  { id: 'chat_widget', label: 'লাইভ চ্যাট উইজেট', icon: MessageSquareText },
  { id: 'notifications', label: 'বিজ্ঞপ্তি', icon: Bell, badge: 5 },
  { id: 'stores', label: 'সব স্টোর', icon: Store },
  { id: 'changelog', label: 'নতুন কি এসেছে', icon: Sparkles },
];

test('Merchant bottom nav has exact 4 primary slots + আরও (total 5 slots) and preserves remaining tabs in sheet', () => {
  const model = buildMerchantMobileNavModel(ALL_MERCHANT_NAV_FIXTURE, 'overview');

  assert.equal(MOBILE_MORE_SLOT_LABEL_BN, 'আরও');
  assert.deepEqual(
    model.primarySlots.map((s) => ({ id: s.id, label: s.label })),
    [
      { id: 'overview', label: 'ড্যাশবোর্ড' },
      { id: 'sessions', label: 'লেনদেন' },
      { id: 'my_stores', label: 'স্টোর' },
      { id: 'device', label: 'ফোন' },
    ]
  );
  assert.equal(model.primarySlots[1].badge, 3);
  assert.equal(model.primarySlots[3].unreadDot, true);

  assert.deepEqual(
    model.moreSheetItems.map((s) => s.id),
    ['unmatched_sms', 'sms', 'payment_page', 'store_settings', 'api_docs', 'changelog', 'account']
  );
  assert.equal(model.isMoreActive, false);
  assert.equal(model.moreBadgeCount, 2);
  assert.equal(model.moreHasUnreadDot, true);
});

test('Merchant bottom nav highlights আরও slot when activeTab lives inside the bottom sheet', () => {
  const model = buildMerchantMobileNavModel(ALL_MERCHANT_NAV_FIXTURE, 'api_docs');
  assert.equal(model.isMoreActive, true);
});

test('Super Admin bottom nav includes ড্যাশবোর্ড, মার্চেন্ট, লেনদেন, বিজ্ঞপ্তি + আরও', () => {
  const superAdminVisible = ALL_ADMIN_NAV_FIXTURE.filter((item) => item.id !== 'payments');
  const model = buildAdminMobileNavModel(superAdminVisible, 'dashboard');

  assert.deepEqual(
    model.primarySlots.map((s) => ({ id: s.id, label: s.label, badge: s.badge })),
    [
      { id: 'dashboard', label: 'ড্যাশবোর্ড', badge: undefined },
      { id: 'accounts', label: 'মার্চেন্ট', badge: 12 },
      { id: 'platform_store', label: 'লেনদেন', badge: 4 },
      { id: 'notifications', label: 'বিজ্ঞপ্তি', badge: 5 },
    ]
  );
  assert.ok(model.moreSheetItems.every((item) => !['dashboard', 'accounts', 'platform_store', 'notifications'].includes(item.id)));
  assert.equal(model.isMoreActive, false);
});

test('Restricted staff role never sees unpermitted tabs in mobile bottom nav or আরও sheet', () => {
  const canAdminRestricted: CanAdminFn = (area, action) => {
    if (action !== 'view') return false;
    return area === 'merchants' || area === 'notifications';
  };

  const permittedItems = ALL_ADMIN_NAV_FIXTURE.filter((item) =>
    isDashboardAreaPermitted(item.id, false, canAdminRestricted)
  );
  const model = buildAdminMobileNavModel(permittedItems, 'accounts');

  assert.deepEqual(
    model.primarySlots.map((s) => ({ id: s.id, label: s.label })),
    [
      { id: 'accounts', label: 'মার্চেন্ট' },
      { id: 'notifications', label: 'বিজ্ঞপ্তি' },
    ]
  );
  assert.deepEqual(model.moreSheetItems, []);
});

test('Staff with secondary permitted tabs places permitted secondary tabs in আরও sheet only', () => {
  const canAdminSupport: CanAdminFn = (area, action) => {
    if (action !== 'view') return false;
    return area === 'notifications' || area === 'merchant_notes';
  };

  const permittedItems = ALL_ADMIN_NAV_FIXTURE.filter((item) =>
    isDashboardAreaPermitted(item.id, false, canAdminSupport)
  );
  const model = buildAdminMobileNavModel(permittedItems, 'merchant_notes');

  assert.deepEqual(
    model.primarySlots.map((s) => s.id),
    ['notifications']
  );
  assert.deepEqual(
    model.moreSheetItems.map((s) => s.id),
    ['merchant_notes']
  );
  assert.equal(model.isMoreActive, true);
  assert.equal(model.moreBadgeCount, 1);
});

test('Portal shells replace hamburger drawers with MobileBottomNav while preserving desktop sidebars', () => {
  const root = process.cwd();
  const merchantShell = fs.readFileSync(path.join(root, 'src/components/MerchantPortalShell.tsx'), 'utf8');
  const adminShell = fs.readFileSync(path.join(root, 'src/components/AdminPortalShell.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');

  assert.equal(merchantShell.includes('merchant-mobile-menu-btn'), false);
  assert.equal(adminShell.includes('admin-mobile-menu-btn'), false);
  assert.ok(merchantShell.includes('<MobileBottomNav'));
  assert.ok(adminShell.includes('<MobileBottomNav'));
  assert.ok(merchantShell.includes('hidden lg:flex'));
  assert.ok(adminShell.includes('hidden lg:flex'));
  assert.ok(css.includes('.pv-modal-backdrop'));
  assert.ok(css.includes('.pv-modal-sheet'));
  assert.ok(css.includes('#F6F8F7'));
  assert.ok(css.includes('#0F766E'));
});

test('Portal and shared UI files contain zero legacy cream or off-palette indigo/purple classes', () => {
  const root = process.cwd();
  const componentsDir = path.join(root, 'src/components');
  const files = fs.readdirSync(componentsDir).filter((f) => f.endsWith('.tsx') && f !== 'HostedPaymentPage.tsx');

  for (const file of files) {
    const content = fs.readFileSync(path.join(componentsDir, file), 'utf8');
    assert.equal(/\b(indigo|violet|purple|fuchsia)-/.test(content), false, `Found forbidden color class in ${file}`);
    assert.equal(/#(FFF9EC|E8DEC8|EFE3C8|DDD2BC|EFE7D6|F7F0DF|F4ECD9|F6F8FB|F2A007)/i.test(content), false, `Found legacy cream/marigold hex in ${file}`);
    if (file !== 'PublicLandingPage.tsx') {
      assert.equal(/\bbg-gradient-to-/.test(content), false, `Found gradient in ${file}`);
    }
  }
});
