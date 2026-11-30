import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolvePublicChatWidgetRenderState } from './chatWidget';
import { mapPlatformConfig } from './storeMappers';

test('Prompt 58: Landing editor removes Chat Widget card and keeps the 9 landing sections + Live Preview in order', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'SuperAdminLandingTab.tsx'),
    'utf8'
  );

  assert.equal(src.includes('SuperAdminChatWidgetCard'), false);
  assert.equal(src.includes('চ্যাট উইজেট'), false);

  const expectedOrder = [
    'landing-section-announcement',
    'landing-section-hero',
    'landing-section-how-it-works',
    'landing-section-benefits',
    'landing-section-plans-link',
    'landing-section-faqs',
    'landing-section-payment-methods-link',
    'landing-section-support-brand',
    'landing-section-final-cta',
    'landing-live-preview-panel',
  ];

  let prevIdx = -1;
  for (const testId of expectedOrder) {
    const idx = src.indexOf(testId);
    assert.ok(idx > prevIdx, `Expected ${testId} in order after index ${prevIdx}, got ${idx}`);
    prevIdx = idx;
  }
});

test('Prompt 58: SuperAdminView places চ্যাট উইজেট immediately after ল্যান্ডিং পেজ ও ব্র্যান্ড and mounts SuperAdminChatWidgetCard', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'SuperAdminView.tsx'),
    'utf8'
  );

  assert.ok(src.includes("'chat_widget'"));
  assert.ok(src.includes("label: 'চ্যাট উইজেট'"));
  assert.ok(src.includes("if (sec.tabId === 'landing')"));
  assert.ok(src.includes("tab === 'chat_widget'"));
  assert.ok(src.includes('<SuperAdminChatWidgetCard />'));
});

test('Prompt 58: SuperAdminChatWidgetCard preserves locked summary, all 3 provider options, and existing platformConfig.chatWidget key', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'SuperAdminChatWidgetCard.tsx'),
    'utf8'
  );

  assert.ok(src.includes('platformConfig.chatWidget'));
  assert.ok(src.includes('adminSaveChatWidgetConfig'));
  assert.ok(src.includes("useState(false)"));
  assert.ok(src.includes('সাইটে দেখুন'));
  assert.ok(src.includes('সম্পাদনা'));
  assert.ok(src.includes('বর্তমান মাধ্যম:'));
  assert.ok(src.includes('আপডেট:'));
  assert.ok(src.includes("(['xadik', 'custom', 'none'] as ChatWidgetProvider[])"));
  assert.ok(src.includes('ঐচ্ছিক: আলাদা এম্বেড কোড বসাতে চাই'));
  assert.ok(src.includes('চ্যাট উইজেট বন্ধ হিসেবে সংরক্ষণ করুন'));
  assert.ok(src.includes('সংরক্ষণ করুন'));
  assert.ok(src.includes('বাতিল'));
});

test('Prompt 58: Saved chatWidget="none" stays off on public landing page across round-trip mapping', () => {
  const mapped = mapPlatformConfig({
    chatWidget: {
      provider: 'none',
      embedCode: '',
      updatedAtMs: 1_764_480_000_000,
    },
  });

  assert.equal(mapped.chatWidget?.provider, 'none');
  const renderState = resolvePublicChatWidgetRenderState({
    chatWidget: mapped.chatWidget,
    isPublicPage: true,
    isPaymentPage: false,
    isDashboardOrAdmin: false,
  });
  assert.deepEqual(renderState, { mode: 'off' });
});
