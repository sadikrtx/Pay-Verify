import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatStoreKeyCreatedAtLine, resolveStoreKeyCreatedAtMs } from './credentialFormat';
import { formatBanglaDateTime } from './money';
import { mapStore } from './storeMappers';
import {
  buildMerchantSectionUrl,
  buildStoreSettingsTabUrl,
  isExplicitStoreSettingsTab,
  parseStoreSettingsTab,
  readInitialMerchantSectionFromSearch,
  readStoreSettingsTabFromSearch,
  STORE_SETTINGS_TABS,
} from './storeSettingsTabs';

test('Prompt 57 Part A: Platform Store page removes Webhook, Store API Key, and API Credential cards cleanly', () => {
  const rootDir = process.cwd();
  const src = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'SuperAdminPlatformStoreTab.tsx'),
    'utf8'
  );

  // Must NOT import or render merchant integration cards
  assert.equal(src.includes('StoreWebhookCard'), false);
  assert.equal(src.includes('StoreApiKeyCard'), false);
  assert.equal(src.includes('StoreApiCredentialCard'), false);
  assert.equal(src.includes('API সংযোগ'), false);
  assert.equal(src.toLowerCase().includes('coming soon'), false);

  // Must keep ONLY the 4 sections in exact order:
  // 1) Overview / Store ID card, 2) PlatformStoreActivitySection, 3) StorePaymentCategorySettings, 4) সাধারণ সেটিংস
  const headerIdx = src.indexOf('platform-store-id-text');
  const activityIdx = src.indexOf('<PlatformStoreActivitySection');
  const numbersIdx = src.indexOf('রিসিভিং পেমেন্ট নম্বর ও মাধ্যম');
  const paymentMgrIdx = src.indexOf('<StorePaymentCategorySettings');
  const generalIdx = src.indexOf('২. সাধারণ সেটিংস');
  const saveGeneralIdx = src.indexOf('save-platform-store-general-btn');

  assert.ok(headerIdx > 0);
  assert.ok(activityIdx > headerIdx);
  assert.ok(numbersIdx > activityIdx);
  assert.ok(paymentMgrIdx > numbersIdx);
  assert.ok(generalIdx > paymentMgrIdx);
  assert.ok(saveGeneralIdx > generalIdx);
});

test('Prompt 57 Part B: Store Settings 4 pill tabs have exact order, labels, and URL sync helpers', () => {
  assert.deepEqual(
    STORE_SETTINGS_TABS.map((t) => [t.id, t.label]),
    [
      ['general', 'সাধারণ'],
      ['numbers', 'পেমেন্ট নম্বর'],
      ['connections', 'সংযোগ'],
      ['team', 'টিম'],
    ]
  );

  assert.equal(parseStoreSettingsTab(null), 'general');
  assert.equal(parseStoreSettingsTab('unknown'), 'general');
  assert.equal(parseStoreSettingsTab('numbers'), 'numbers');
  assert.equal(parseStoreSettingsTab('CONNECTIONS'), 'connections');
  assert.equal(parseStoreSettingsTab('team'), 'team');

  assert.equal(isExplicitStoreSettingsTab('numbers'), true);
  assert.equal(isExplicitStoreSettingsTab('connections'), true);
  assert.equal(isExplicitStoreSettingsTab('invalid'), false);
  assert.equal(isExplicitStoreSettingsTab(null), false);

  assert.equal(readStoreSettingsTabFromSearch('?tab=numbers'), 'numbers');
  assert.equal(readStoreSettingsTabFromSearch('?autostart=merchant&tab=team'), 'team');
  assert.equal(readStoreSettingsTabFromSearch('?autostart=merchant'), 'general');

  // Preserves existing params like autostart=merchant
  assert.equal(
    buildStoreSettingsTabUrl('http://localhost:3000/?autostart=merchant', 'connections'),
    '/?autostart=merchant&section=store_settings&tab=connections'
  );
  assert.equal(
    buildStoreSettingsTabUrl('http://localhost:3000/login?autostart=merchant&tab=general', 'numbers'),
    '/login?autostart=merchant&tab=numbers&section=store_settings'
  );

  // MerchantPortalShell URL restoration supports both ?section=store_settings&tab=... and standalone ?tab=...
  const validSections = ['overview', 'sessions', 'store_settings', 'account'] as const;
  assert.equal(
    readInitialMerchantSectionFromSearch('?tab=numbers', validSections, 'store_settings'),
    'store_settings'
  );
  assert.equal(
    readInitialMerchantSectionFromSearch(
      '?section=store_settings&tab=connections',
      validSections,
      'store_settings'
    ),
    'store_settings'
  );
  assert.equal(
    readInitialMerchantSectionFromSearch('?section=sessions', validSections, 'store_settings'),
    'sessions'
  );
  assert.equal(
    readInitialMerchantSectionFromSearch('?autostart=merchant', validSections, 'store_settings'),
    null
  );

  // Leaving store_settings cleans up ?tab= while preserving other query params
  assert.equal(
    buildMerchantSectionUrl(
      'http://localhost:3000/?autostart=merchant&section=store_settings&tab=numbers',
      'overview',
      'overview',
      'store_settings'
    ),
    '/?autostart=merchant'
  );
  assert.equal(
    buildMerchantSectionUrl(
      'http://localhost:3000/?autostart=merchant',
      'store_settings',
      'overview',
      'store_settings'
    ),
    '/?autostart=merchant&section=store_settings&tab=general'
  );
});

test('Prompt 57 Part B: StoreSettingsView enforces Deep Teal pill bar classes and single-row horizontal scroll', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'StoreSettingsView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('bg-[#0F766E] text-white border-[#0F766E]'));
  assert.ok(src.includes('bg-white text-[#0F766E] border-[#0F766E]/35'));
  assert.ok(src.includes('overflow-x-auto flex-nowrap'));
  assert.ok(src.includes('rounded-full'));
  assert.ok(src.includes('whitespace-nowrap'));
  assert.ok(src.includes('text-[15px] font-medium'));
});

test('Prompt 57 Part C: Store API Key created-at omits missing timestamp completely and formats real timestamp', () => {
  // Null / undefined / NaN -> null (NEVER "তারিখ পাওয়া যায়নি")
  assert.equal(resolveStoreKeyCreatedAtMs(null), null);
  assert.equal(resolveStoreKeyCreatedAtMs(undefined), null);
  assert.equal(resolveStoreKeyCreatedAtMs(Number.NaN), null);
  assert.equal(formatStoreKeyCreatedAtLine(null, formatBanglaDateTime), null);
  assert.equal(formatStoreKeyCreatedAtLine(undefined, formatBanglaDateTime), null);

  // Real timestamp -> formatted Bangla created-at line
  const sampleMs = 1_764_400_500_000;
  const formatted = formatStoreKeyCreatedAtLine(sampleMs, formatBanglaDateTime);
  assert.ok(formatted !== null);
  assert.ok(formatted!.startsWith('তৈরি হয়েছে: '));
  assert.equal(formatted!.includes('তারিখ পাওয়া যায়নি'), false);

  // StoreApiKeyCard, StoreWebhookCard, and StoreApiCredentialCard must never contain "তারিখ পাওয়া যায়নি"
  for (const rel of ['StoreApiKeyCard.tsx', 'StoreWebhookCard.tsx', 'StoreApiCredentialCard.tsx']) {
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'components', rel), 'utf8');
    assert.equal(src.includes('তারিখ পাওয়া যায়নি'), false, `${rel} must not contain fallback string`);
  }

  // Mapper + store write checks for createStore and rotateStoreKey
  const mappedLegacy = mapStore('store_old', {
    accountId: 'acc_1',
    name: 'Old Store',
    type: 'customer',
    storeKeyHash: 'a'.repeat(64),
  });
  assert.equal(mappedLegacy.storeKeyCreatedAtMs, null);

  const mappedFresh = mapStore('store_new', {
    accountId: 'acc_1',
    name: 'New Store',
    type: 'customer',
    storeKeyHash: 'b'.repeat(64),
    storeKeyCreatedAt: sampleMs,
  });
  assert.equal(mappedFresh.storeKeyCreatedAtMs, sampleMs);

  const storeTsx = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  // Both createStore and rotateStoreKey write storeKeyCreatedAt: serverTimestamp()
  const matches = storeTsx.match(/storeKeyCreatedAt:\s*serverTimestamp\(\)/g) || [];
  assert.ok(matches.length >= 2, 'Both createStore and rotateStoreKey must write storeKeyCreatedAt');
});
