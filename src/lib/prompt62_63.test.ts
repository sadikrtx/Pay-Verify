import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatWebhookDestinationHostPath,
  resolveEffectiveStoreKeyCreatedAtMs,
  resolveWebhookCardSummaryState,
} from './credentialFormat';
import {
  activityNeedsScrubbing,
  isBareInternalDocId,
  maskSecretToken,
  sanitizeActivityNote,
  sanitizeActivityRecord,
  sanitizeActivityText,
} from './activitySanitizer';
import {
  buildSeededPlans,
  canCreateStoreUnderPlan,
  computePausedStoreIds,
  formatEffectiveLimitLineBn,
  normalizeLimitOverride,
  parseStoredOverrideToDraft,
  resolveEffectiveAccountPlan,
  resolveOverrideDraftToStored,
} from './planEngine';
import { mapActivity, mapStore } from './storeMappers';
import { SEEDED_PLAN_IDS, type PayAccountDoc } from '../types/payment';

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

// ═══════════════════════════════════════════════════════════════════════
// PROMPT 62 — Merchant "সংযোগ" tab truth fixes
// ═══════════════════════════════════════════════════════════════════════

test('Prompt 62 #1: Webhook destination formatter strictly returns host + path with zero query/secrets', () => {
  assert.equal(
    formatWebhookDestinationHostPath('https://shop.example.com/api/payverify-webhook?secret=whsec_12345#frag'),
    'shop.example.com/api/payverify-webhook'
  );
  assert.equal(
    formatWebhookDestinationHostPath('https://user:pass@merchant.bd/hooks/pv?token=abc'),
    'merchant.bd/hooks/pv'
  );
  assert.equal(formatWebhookDestinationHostPath('https://merchant.bd'), 'merchant.bd/');
  assert.equal(formatWebhookDestinationHostPath(''), null);
  assert.equal(formatWebhookDestinationHostPath(null), null);
});

test('Prompt 62 #1: Webhook card reconciles unset URL with prior failed/succeeded delivery attempts', () => {
  // Unset URL + failed attempt -> honest copy, NOT "এখনো কোনো Webhook সেট করা হয়নি"
  const unsetFailed = resolveWebhookCardSummaryState({
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: {
      ok: false,
      status: 500,
      orderId: 'ORD-9001',
      at: NOW,
      url: 'https://old.shop.bd/api/webhook?token=secret123',
      error: 'HTTP 500',
    },
  });
  assert.equal(unsetFailed.status, 'unset_with_history');
  assert.equal(unsetFailed.attemptedDestination, 'old.shop.bd/api/webhook');
  assert.ok(unsetFailed.unsetStatusLineBn.includes('বর্তমানে Webhook সেট নেই'));
  assert.ok(unsetFailed.unsetStatusLineBn.includes('ব্যর্থ'));
  assert.ok(!unsetFailed.unsetStatusLineBn.includes('এখনো কোনো Webhook সেট করা হয়নি'));

  // Unset URL + succeeded attempt
  const unsetOk = resolveWebhookCardSummaryState({
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: {
      ok: true,
      status: 200,
      orderId: 'ORD-9002',
      at: NOW,
      url: 'https://old.shop.bd/hook',
    },
  });
  assert.equal(unsetOk.status, 'unset_with_history');
  assert.ok(unsetOk.unsetStatusLineBn.includes('সফল'));

  // Configured URL + last delivery -> configured state with attempted destination
  const configured = resolveWebhookCardSummaryState({
    webhookUrl: 'https://live.shop.bd/webhooks/pay?key=dontleak',
    webhookSecretSet: true,
    lastWebhook: {
      ok: true,
      status: 200,
      orderId: 'ORD-9003',
      at: NOW,
    },
  });
  assert.equal(configured.status, 'configured');
  assert.equal(configured.attemptedDestination, 'live.shop.bd/webhooks/pay');

  // Never configured + no attempts
  const neverSet = resolveWebhookCardSummaryState({
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
  });
  assert.equal(neverSet.status, 'never_configured');
  assert.equal(neverSet.attemptedDestination, null);
  assert.equal(neverSet.unsetStatusLineBn, 'এই স্টোরে এখনো কোনো Webhook সেট করা হয়নি।');
});

test('Prompt 62 #1: mapStore strips query secrets from lastWebhook.url', () => {
  const mapped = mapStore('store_w1', {
    accountId: 'acc_1',
    name: 'Test Shop',
    type: 'customer',
    numbers: {},
    numberEnabled: {},
    uniquePaisa: true,
    sessionMinutes: 15,
    storeKeyHash: 'abcdef1234567890',
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: {
      ok: false,
      status: 502,
      orderId: 'ORD-11',
      url: 'https://api.store.bd/cb/pay?secret=topsecret',
    },
    createdAt: NOW,
  });
  assert.equal(mapped.lastWebhook?.url, 'api.store.bd/cb/pay');
  assert.ok(!JSON.stringify(mapped.lastWebhook).includes('topsecret'));
});

test('Prompt 62 #2: Store API Key created date always resolves (explicit -> earliest key audit -> store createdAtMs)', () => {
  const explicit = resolveEffectiveStoreKeyCreatedAtMs(
    { id: 'store_1', storeKeyCreatedAtMs: NOW - 1000, createdAtMs: NOW - 999999 },
    []
  );
  assert.equal(explicit, NOW - 1000);

  // Legacy key with null storeKeyCreatedAtMs derives from earliest key audit event for that store
  const fromAudit = resolveEffectiveStoreKeyCreatedAtMs(
    { id: 'store_1', storeKeyCreatedAtMs: null, createdAtMs: NOW - 900000 },
    [
      {
        targetId: 'store_1',
        targetType: 'store',
        action: 'rotate_store_key',
        detail: 'স্টোর API কী পরিবর্তন',
        note: 'rotated',
        createdAtMs: NOW - 200000,
      },
      {
        targetId: 'store_1',
        targetType: 'store',
        action: 'rotate_store_key',
        detail: 'স্টোর API কী পরিবর্তন',
        note: 'earlier rotation',
        createdAtMs: NOW - 500000,
      },
      {
        targetId: 'store_other',
        targetType: 'store',
        action: 'rotate_store_key',
        detail: 'other store',
        note: 'ignore',
        createdAtMs: NOW - 800000,
      },
    ]
  );
  assert.equal(fromAudit, NOW - 500000);

  // Legacy key with no audit entry derives from store.createdAtMs (never null/omitted)
  const fromStoreCreation = resolveEffectiveStoreKeyCreatedAtMs(
    { id: 'store_legacy', storeKeyCreatedAtMs: null, createdAtMs: NOW - 86400000 },
    []
  );
  assert.equal(fromStoreCreation, NOW - 86400000);
});

// ═══════════════════════════════════════════════════════════════════════
// PROMPT 63 — Super Admin hygiene: secrets, double log, override 0
// ═══════════════════════════════════════════════════════════════════════

test('Prompt 63 #1: Activity sanitizer masks all raw secrets (pvk_, pvs_, whsec_, store keys) and strips bare doc IDs in notes', () => {
  const fullKey = 'pvk_9f8a7b6c5d4e3f2a1b0c9d8e7f6a41ec';
  const fullSecret = 'pvs_11223344556677889900aabbccddeeff9988';
  const fullWhsec = 'whsec_abcdef1234567890abcdef1234567890abcd';

  assert.equal(maskSecretToken(fullKey), 'pvk_••••41ec');
  assert.equal(maskSecretToken(fullSecret), 'pvs_••••9988');
  assert.equal(maskSecretToken(fullWhsec), 'whsec_••••abcd');

  const rawDetail = `Store API credential issued (key ${fullKey})`;
  const maskedDetail = sanitizeActivityText(rawDetail);
  assert.equal(maskedDetail, 'Store API credential issued (key pvk_••••41ec)');
  assert.ok(!maskedDetail.includes(fullKey));

  // Strictly idempotent
  assert.equal(sanitizeActivityText(maskedDetail), maskedDetail);

  // Bare internal document IDs in note are replaced with clean Bangla label
  assert.equal(isBareInternalDocId('store_1764500123_abc9'), true);
  assert.equal(isBareInternalDocId('cred_99887766aabb'), true);
  assert.equal(isBareInternalDocId('aB3dE5fG7hI9jK1lM3nO5pQ7'), true);
  assert.equal(isBareInternalDocId('মার্কেটিং প্রদর্শন পরিবর্তন'), false);

  const cleanRevokeNote = sanitizeActivityNote('store_1764500123_abc9', {
    action: 'revoke_api_credential',
    targetType: 'store',
    detail: 'Store API credential revoked',
  });
  assert.ok(!cleanRevokeNote.includes('store_1764500123_abc9'));
  assert.equal(cleanRevokeNote, 'API Credential বাতিল করা হয়েছে');

  // mapActivity masks raw secrets and detects dirty records needing Firestore scrub
  const dirtyRaw = {
    actorAccountId: 'admin_1',
    action: 'issue_api_credential',
    targetType: 'store',
    targetId: 'store_1',
    detail: `Store API credential issued (key ${fullKey}, secret ${fullSecret})`,
    note: 'cred_99887766aabb',
    createdAt: NOW,
  };
  assert.equal(activityNeedsScrubbing(dirtyRaw), true);

  const mapped = mapActivity('act_dirty', dirtyRaw);
  assert.ok(!mapped.detail.includes(fullKey));
  assert.ok(!mapped.detail.includes(fullSecret));
  assert.ok(mapped.detail.includes('pvk_••••41ec'));
  assert.ok(mapped.detail.includes('pvs_••••9988'));
  assert.ok(!mapped.note.includes('cred_99887766aabb'));
  assert.equal(
    activityNeedsScrubbing({ detail: mapped.detail, note: mapped.note, action: mapped.action }),
    false
  );

  // Also test sanitizeActivityRecord directly
  const rec = sanitizeActivityRecord({
    detail: `Webhook updated with ${fullWhsec}`,
    note: 'আপডেট সম্পন্ন (store_1764500123_abc9)',
    action: 'update_webhook',
    targetType: 'store',
  });
  assert.ok(rec.detail.includes('whsec_••••abcd'));
  assert.ok(!rec.detail.includes(fullWhsec));
  assert.ok(!rec.note.includes('store_1764500123_abc9'));
});

test('Prompt 63 #3: Override enforcement NEVER treats stored 0 as unlimited (falls back to plan limit)', () => {
  const plans = buildSeededPlans(NOW);

  assert.equal(normalizeLimitOverride(null), null);
  assert.equal(normalizeLimitOverride(undefined), null);
  assert.equal(normalizeLimitOverride(0), null);
  assert.equal(normalizeLimitOverride(-5), null);
  assert.equal(normalizeLimitOverride(8), 8);

  const merchantWithLegacyZero: PayAccountDoc = {
    id: 'acc_legacy_zero',
    email: 'merchant@example.com',
    displayName: 'Test Merchant',
    isSuperAdmin: false,
    planStatus: 'active',
    planTier: 'basic',
    planId: SEEDED_PLAN_IDS.standard, // 3 stores, 500 daily sessions
    trialEndsAtMs: NOW - 1000,
    paidUntilMs: NOW + 30 * 86400_000,
    dailySessionCap: 500,
    dailySessionCapOverride: 0,
    storeLimitOverride: 0,
    ownedAddons: [],
    lastChangelogReadAtMs: null,
    tokensRevokedAtMs: null,
    createdAtMs: NOW - 10 * 86400_000,
  };

  const eff = resolveEffectiveAccountPlan(
    merchantWithLegacyZero,
    plans,
    { trialPlanId: SEEDED_PLAN_IDS.standard },
    NOW
  );
  // Enforcement MUST enforce Standard plan limits (3 stores, 500 sessions), NOT unlimited (0)!
  assert.equal(eff.storeLimit, 3);
  assert.equal(eff.dailySessionCap, 500);

  // canCreateStoreUnderPlan MUST block creating a 4th store when legacy 0 override is present
  const createCheck = canCreateStoreUnderPlan(merchantWithLegacyZero, eff, 3, NOW);
  assert.equal(createCheck.allowed, false);

  // computePausedStoreIds MUST pause the 4th store rather than allowing unlimited stores
  const paused = computePausedStoreIds(
    [
      { id: 's1', createdAtMs: 1 },
      { id: 's2', createdAtMs: 2 },
      { id: 's3', createdAtMs: 3 },
      { id: 's4', createdAtMs: 4 },
    ],
    eff.storeLimit,
    false
  );
  assert.equal(paused.has('s4'), true);
  assert.equal(paused.size, 1);

  // Plain effective limit line wording
  assert.equal(
    formatEffectiveLimitLineBn('কার্যকর স্টোর সীমা', eff.storeLimit, merchantWithLegacyZero.storeLimitOverride),
    'কার্যকর স্টোর সীমা: ৩ (প্ল্যান)'
  );
  assert.equal(
    formatEffectiveLimitLineBn('কার্যকর স্টোর সীমা', 8, 8),
    'কার্যকর স্টোর সীমা: ৮ (ওভাররাইড)'
  );

  // Draft roundtrip rejects 0 and maps legacy 0 to 'default' ("প্ল্যান অনুযায়ী")
  assert.deepEqual(parseStoredOverrideToDraft(0), { mode: 'default', customValue: '' });
  assert.equal(resolveOverrideDraftToStored({ mode: 'custom', customValue: '0' }, 'স্টোর সীমা').ok, false);
  assert.deepEqual(resolveOverrideDraftToStored({ mode: 'custom', customValue: '8' }, 'স্টোর সীমা'), {
    ok: true,
    value: 8,
  });
});
