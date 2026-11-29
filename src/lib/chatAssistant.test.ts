import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSupportChatReply } from './chatAssistant';
import { buildPublicKnowledgePayload } from './publicKnowledge';
import { DEFAULT_PLATFORM_CONFIG } from './storeMappers';
import type { PayPlanDoc, PayPlatformConfig } from '../types/payment';

function makePlan(overrides: Partial<PayPlanDoc> = {}): PayPlanDoc {
  return {
    id: 'plan_1',
    name: 'স্ট্যান্ডার্ড',
    priceMonthly: 490,
    priceYearly: 4900,
    storeLimit: 2,
    dailySessionCap: 250,
    deviceLimit: 1,
    features: {
      rotation: true,
      branding: true,
      embedded: false,
      apiAccess: true,
      woocommerce: true,
      analytics: true,
      csvExport: true,
      manualMatch: true,
      members: 1,
    },
    customPerks: [],
    visibleOnMarketing: true,
    highlight: false,
    archived: false,
    sortOrder: 1,
    createdAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

const samplePlans: PayPlanDoc[] = [
  makePlan({
    id: 'plan_starter',
    name: 'স্টার্টার প্যাকেজ',
    priceMonthly: 350,
    priceYearly: 3500,
    storeLimit: 1,
    dailySessionCap: 150,
    deviceLimit: 1,
    sortOrder: 1,
  }),
  makePlan({
    id: 'plan_pro',
    name: 'প্রো প্যাকেজ',
    priceMonthly: 990,
    priceYearly: 9900,
    storeLimit: 5,
    dailySessionCap: 0,
    deviceLimit: 3,
    sortOrder: 2,
  }),
  makePlan({
    id: 'plan_secret_hidden',
    name: 'গোপন প্যাকেজ',
    priceMonthly: 12345,
    visibleOnMarketing: false,
    archived: false,
    sortOrder: 3,
  }),
];

const sampleConfig: PayPlatformConfig = {
  ...DEFAULT_PLATFORM_CONFIG,
  trialPlanId: 'plan_starter',
  supportWhatsApp: '01711223344',
  supportPhone: '01711223344',
};

test('Prompt 46 Chat Assistant: "প্যাকেজের দাম কত?" answers with live plan prices and never fails', () => {
  const knowledge = buildPublicKnowledgePayload(samplePlans, sampleConfig);
  const reply = generateSupportChatReply({
    question: 'প্যাকেজের দাম কত?',
    knowledge,
    mode: 'public',
  });

  assert.ok(!reply.includes('চ্যাট সার্ভারের সাথে সংযোগ পাওয়া যায়নি'));
  assert.ok(reply.includes('স্টার্টার প্যাকেজ'));
  assert.ok(reply.includes('৳৩৫০/মাস'));
  assert.ok(reply.includes('প্রো প্যাকেজ'));
  assert.ok(reply.includes('৳৯৯০/মাস'));
  assert.ok(reply.includes('ফ্রি ট্রায়াল'));
  assert.ok(!reply.includes('গোপন প্যাকেজ'));
});

test('Prompt 46 Chat Assistant: answers trial, wallet numbers, phone app, and inside mode without secrets', () => {
  const knowledge = buildPublicKnowledgePayload(samplePlans, sampleConfig);

  const trialReply = generateSupportChatReply({
    question: 'ফ্রি ট্রায়াল কীভাবে শুরু করবো?',
    knowledge,
    mode: 'public',
  });
  assert.ok(trialReply.includes('স্টার্টার প্যাকেজ'));

  const bkashReply = generateSupportChatReply({
    question: 'বিকাশ ও নগদ নম্বর কীভাবে যুক্ত করবো?',
    knowledge,
    mode: 'inside',
    insideContext: { activeSectionLabel: 'স্টোর সেটিংস', planName: 'প্রো প্যাকেজ' },
  });
  assert.ok(bkashReply.includes('স্টোর সেটিংস'));
  assert.ok(!bkashReply.includes('storeKey'));

  const apiReply = generateSupportChatReply({
    question: 'Store ID ও Webhook কোথায় পাবো?',
    knowledge,
    mode: 'inside',
  });
  assert.ok(apiReply.includes('Store ID'));
});
