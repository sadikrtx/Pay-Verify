import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeededPlans,
  computePlanEditorWarnings,
  getEffectiveCouponStatus,
  parseStoredOverrideToDraft,
  resolveEffectiveAccountPlan,
  resolveOverrideDraftToStored,
} from './planEngine';
import { SEEDED_PLAN_IDS, type PayAccountDoc, type PayCouponDoc } from '../types/payment';

const NOW = 1_764_430_000_000;

function makeCoupon(overrides: Partial<PayCouponDoc> = {}): PayCouponDoc {
  return {
    id: 'cpn_1',
    code: 'X100',
    percentOff: 25,
    expiresAtMs: NOW - 86_400_000,
    maxUses: 0,
    usedCount: 0,
    planId: null,
    active: true,
    createdAtMs: NOW - 7 * 86_400_000,
    ...overrides,
  };
}

function makeMerchantAccount(overrides: Partial<PayAccountDoc> = {}): PayAccountDoc {
  return {
    id: 'acc_merchant_1',
    email: 'merchant@example.com',
    displayName: 'Merchant One',
    isSuperAdmin: false,
    planStatus: 'trial',
    planTier: 'basic',
    planId: null,
    trialEndsAtMs: NOW + 7 * 86_400_000,
    paidUntilMs: null,
    dailySessionCap: 200,
    dailySessionCapOverride: null,
    storeLimitOverride: null,
    ownedAddons: [],
    lastChangelogReadAtMs: null,
    tokensRevokedAtMs: null,
    createdAtMs: NOW - 3_600_000,
    ...overrides,
  };
}

test('Prompt 55 #3: Expired coupon shows "মেয়াদ শেষ" even if stored active === true', () => {
  const x100 = makeCoupon({ code: 'X100', active: true, expiresAtMs: NOW - 60_000 });
  const status = getEffectiveCouponStatus(x100, NOW);
  assert.equal(status.code, 'expired');
  assert.equal(status.labelBn, 'মেয়াদ শেষ');
  assert.equal(status.tone, 'rose');

  const disabled = makeCoupon({ code: 'OFF', active: false, expiresAtMs: NOW + 86_400_000 });
  assert.equal(getEffectiveCouponStatus(disabled, NOW).code, 'inactive');
  assert.equal(getEffectiveCouponStatus(disabled, NOW).labelBn, 'বন্ধ');

  const exhausted = makeCoupon({
    code: 'FULL',
    active: true,
    expiresAtMs: null,
    maxUses: 5,
    usedCount: 5,
  });
  assert.equal(getEffectiveCouponStatus(exhausted, NOW).code, 'exhausted');
  assert.equal(getEffectiveCouponStatus(exhausted, NOW).labelBn, 'ব্যবহার শেষ');

  const active = makeCoupon({
    code: 'LIVE10',
    active: true,
    expiresAtMs: NOW + 86_400_000,
    maxUses: 10,
    usedCount: 2,
  });
  assert.equal(getEffectiveCouponStatus(active, NOW).code, 'active');
  assert.equal(getEffectiveCouponStatus(active, NOW).labelBn, 'সক্রিয়');
});

test('Prompt 55 #4: Plan editor detects inverted limits and yearly/monthly anomalies without blocking', () => {
  const plans = [
    {
      id: 'p_starter',
      name: 'স্টার্টার',
      priceMonthly: 10,
      priceYearly: 1000, // > 12x monthly (120)
      storeLimit: 0, // unlimited > pricier plan limits
      deviceLimit: 5, // > pricier deviceLimit
      dailySessionCap: 5000, // > pricier dailySessionCap
      archived: false,
    },
    {
      id: 'p_vip',
      name: 'ভিআইপি',
      priceMonthly: 500,
      priceYearly: 4500,
      storeLimit: 10,
      deviceLimit: 3,
      dailySessionCap: 2000,
      archived: false,
    },
  ];

  const starterWarnings = computePlanEditorWarnings(plans[0], plans);
  const codes = new Set(starterWarnings.map((w) => w.code));
  assert.ok(codes.has('yearly_gt_12x_monthly'));
  assert.ok(codes.has('cheaper_plan_more_stores'));
  assert.ok(codes.has('cheaper_plan_more_devices'));
  assert.ok(codes.has('cheaper_plan_more_sessions'));

  // Yearly < Monthly warning
  const badYearlyWarnings = computePlanEditorWarnings(
    {
      id: 'p_test',
      name: 'টেস্ট',
      priceMonthly: 500,
      priceYearly: 200,
      storeLimit: 1,
      deviceLimit: 1,
      dailySessionCap: 100,
      archived: false,
    },
    []
  );
  assert.ok(badYearlyWarnings.some((w) => w.code === 'yearly_lt_monthly'));

  // Sensible escalating tiers yield zero warnings
  const healthy = [
    {
      id: 'h1',
      name: 'স্টার্টার',
      priceMonthly: 299,
      priceYearly: 2990,
      storeLimit: 1,
      deviceLimit: 1,
      dailySessionCap: 100,
      archived: false,
    },
    {
      id: 'h2',
      name: 'স্ট্যান্ডার্ড',
      priceMonthly: 599,
      priceYearly: 5990,
      storeLimit: 3,
      deviceLimit: 2,
      dailySessionCap: 500,
      archived: false,
    },
    {
      id: 'h3',
      name: 'ভিআইপি',
      priceMonthly: 1299,
      priceYearly: 12990,
      storeLimit: 0,
      deviceLimit: 5,
      dailySessionCap: 0,
      archived: false,
    },
  ];
  assert.equal(computePlanEditorWarnings(healthy[0], healthy).length, 0);
  assert.equal(computePlanEditorWarnings(healthy[1], healthy).length, 0);
  assert.equal(computePlanEditorWarnings(healthy[2], healthy).length, 0);
});

test('Prompt 55 #2: Explicit 3-mode override helpers prevent 0 in numeric input from silently meaning unlimited', () => {
  assert.deepEqual(parseStoredOverrideToDraft(null), { mode: 'default', customValue: '' });
  assert.deepEqual(parseStoredOverrideToDraft(undefined), { mode: 'default', customValue: '' });
  assert.deepEqual(parseStoredOverrideToDraft(0), { mode: 'unlimited', customValue: '' });
  assert.deepEqual(parseStoredOverrideToDraft(7), { mode: 'custom', customValue: '7' });

  assert.deepEqual(
    resolveOverrideDraftToStored({ mode: 'default', customValue: '99' }, 'স্টোর সীমা'),
    { ok: true, value: null }
  );
  assert.deepEqual(
    resolveOverrideDraftToStored({ mode: 'unlimited', customValue: '' }, 'স্টোর সীমা'),
    { ok: true, value: 0 }
  );
  assert.deepEqual(
    resolveOverrideDraftToStored({ mode: 'custom', customValue: '5' }, 'স্টোর সীমা'),
    { ok: true, value: 5 }
  );

  // Typing 0 or leaving empty in custom mode MUST fail rather than silently storing 0 = unlimited
  const zeroCustom = resolveOverrideDraftToStored({ mode: 'custom', customValue: '0' }, 'স্টোর সীমা');
  assert.equal(zeroCustom.ok, false);
  const emptyCustom = resolveOverrideDraftToStored({ mode: 'custom', customValue: '' }, 'দৈনিক সেশন');
  assert.equal(emptyCustom.ok, false);
});

test('Prompt 55 #5: Trial accounts strictly resolve to configured trialPlanId (স্ট্যান্ডার্ড) rather than ভিআইপি', () => {
  const plans = buildSeededPlans(NOW);
  // Even if account somehow had stale planId: null or another trial account, trial defaults to configured trialPlanId
  const freshTrial = makeMerchantAccount({ planStatus: 'trial', planId: null });
  const eff = resolveEffectiveAccountPlan(
    freshTrial,
    plans,
    { trialPlanId: SEEDED_PLAN_IDS.standard },
    NOW
  );
  assert.equal(eff.plan.id, SEEDED_PLAN_IDS.standard);
  assert.equal(eff.plan.name, 'স্ট্যান্ডার্ড');
  assert.equal(eff.storeLimit, 3);
  assert.equal(eff.dailySessionCap, 500);
  assert.equal(eff.deviceLimit, 1);

  // Active account with no planId falls back to স্টার্টার, NEVER ভিআইপি
  const activeNoPlan = makeMerchantAccount({ planStatus: 'active', planId: null });
  const activeEff = resolveEffectiveAccountPlan(
    activeNoPlan,
    plans,
    { trialPlanId: SEEDED_PLAN_IDS.standard },
    NOW
  );
  assert.equal(activeEff.plan.id, SEEDED_PLAN_IDS.starter);

  // Explicit 0 override is honored as unlimited, null uses plan default
  const overridden = makeMerchantAccount({
    planStatus: 'active',
    planId: SEEDED_PLAN_IDS.standard,
    storeLimitOverride: 0,
    dailySessionCapOverride: 750,
  });
  const overriddenEff = resolveEffectiveAccountPlan(
    overridden,
    plans,
    { trialPlanId: SEEDED_PLAN_IDS.standard },
    NOW
  );
  assert.equal(overriddenEff.storeLimit, 0);
  assert.equal(overriddenEff.dailySessionCap, 750);
});
