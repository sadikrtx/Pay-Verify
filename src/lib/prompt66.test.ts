import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullIntegrationGuideText,
  buildGuideInfoRows,
  buildGuideSteps,
  CANONICAL_PAYVERIFY_WORKER_URL,
  PLACEHOLDER_STORE_API_KEY,
  PLACEHOLDER_STORE_ID,
  PLACEHOLDER_WEBHOOK_SECRET,
  resolveGuideAppOrigin,
  resolveGuideBaseUrl,
  SECURITY_RULES_BN,
} from './apiDocsGuide';

test('resolveGuideBaseUrl keeps configured live Worker URL and falls back to canonical production URL', () => {
  assert.equal(resolveGuideBaseUrl(undefined), CANONICAL_PAYVERIFY_WORKER_URL);
  assert.equal(resolveGuideBaseUrl(''), CANONICAL_PAYVERIFY_WORKER_URL);
  assert.equal(
    resolveGuideBaseUrl('https://example-worker.workers.dev'),
    CANONICAL_PAYVERIFY_WORKER_URL
  );
  assert.equal(
    resolveGuideBaseUrl('https://pay-verify.sadikulislam45974.workers.dev/'),
    CANONICAL_PAYVERIFY_WORKER_URL
  );
  assert.equal(
    resolveGuideBaseUrl('https://custom-worker.example.com/'),
    'https://custom-worker.example.com'
  );
});

test('resolveGuideAppOrigin trims trailing slashes and defaults cleanly', () => {
  assert.equal(resolveGuideAppOrigin(undefined), 'https://payverify.bd');
  assert.equal(resolveGuideAppOrigin('https://payverify.app/'), 'https://payverify.app');
});

test('buildGuideInfoRows lists the 4 required items with full base URL and zero real secrets', () => {
  const rows = buildGuideInfoRows(CANONICAL_PAYVERIFY_WORKER_URL);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => r.id),
    ['store_id', 'store_api_key', 'webhook_secret', 'base_url']
  );

  const baseRow = rows.find((r) => r.id === 'base_url');
  assert.ok(baseRow);
  assert.equal(baseRow.valueText, 'https://pay-verify.sadikulislam45974.workers.dev');
  assert.equal(baseRow.copyable, true);

  assert.equal(rows[0].valueText, PLACEHOLDER_STORE_ID);
  assert.equal(rows[1].valueText, PLACEHOLDER_STORE_API_KEY);
  assert.equal(rows[2].valueText, PLACEHOLDER_WEBHOOK_SECRET);
});

test('buildGuideSteps returns 4 steps matching live Worker API contract with placeholders only', () => {
  const steps = buildGuideSteps({
    baseUrl: CANONICAL_PAYVERIFY_WORKER_URL,
    appOrigin: 'https://payverify.bd',
  });

  assert.equal(steps.length, 4);
  assert.deepEqual(
    steps.map((s) => s.stepNumberBn),
    ['১', '২', '৩', '৪']
  );

  const [step1, step2, step3, step4] = steps;

  // Step 1: POST /session/create, x-store-key, method-agnostic, customer fields, paymentUrl, placeholders + comments
  assert.equal(step1.titleBn, 'ধাপ ১ — পেমেন্ট সেশন তৈরি করো');
  assert.equal(step1.badgeBn, undefined);
  assert.match(step1.code, /\/session\/create/);
  assert.match(step1.code, /"x-store-key": storeApiKey/);
  assert.match(step1.code, /amountPaisa/);
  assert.match(step1.code, /orderId/);
  assert.match(step1.code, /buyerName/);
  assert.match(step1.code, /buyerPhone/);
  assert.match(step1.code, /buyerEmail/);
  assert.match(step1.code, /paymentUrl/);
  assert.doesNotMatch(step1.code, /method:\s*["']bkash["']/);
  assert.ok(step1.code.includes('// এখানে তোমার Store ID বসাও'));
  assert.ok(step1.code.includes('// এখানে তোমার Store API Key বসাও'));
  assert.ok(step1.code.includes(PLACEHOLDER_STORE_ID));
  assert.ok(step1.code.includes(PLACEHOLDER_STORE_API_KEY));

  // Step 2: frontend redirect to paymentUrl
  assert.equal(step2.titleBn, 'ধাপ ২ — কাস্টমারকে পেমেন্ট পেজে পাঠাও');
  assert.equal(step2.badgeBn, undefined);
  assert.match(step2.code, /window\.location\.href\s*=\s*data\.paymentUrl/);

  // Step 3: Webhook receiver marked "সবচেয়ে জরুরি" with HMAC check, paid-only rule, idempotency, placeholders
  assert.equal(step3.titleBn, 'ধাপ ৩ — Webhook বসাও');
  assert.equal(step3.badgeBn, 'সবচেয়ে জরুরি');
  assert.ok(
    step3.summaryBn.includes('অর্ডারকে "paid" ধরবে শুধু এই webhook পেলেই — ব্রাউজারের success পেজ দেখে নয়।')
  );
  assert.ok(step3.extraRuleBn && step3.extraRuleBn.toLowerCase().includes('idempotency'));
  assert.match(step3.code, /x-payverify-signature/);
  assert.match(step3.code, /timingSafeEqual/);
  assert.match(step3.code, /event\.event !== "payment\.confirmed"/);
  assert.match(step3.code, /order\.status === "paid"/);
  assert.match(step3.code, /markPaid/);
  assert.ok(step3.code.includes('// এখানে তোমার Webhook Secret বসাও'));
  assert.ok(step3.code.includes('// এখানে তোমার Store ID বসাও'));
  assert.ok(step3.code.includes(PLACEHOLDER_WEBHOOK_SECRET));
  assert.ok(step3.code.includes(PLACEHOLDER_STORE_ID));

  // Step 4: Backup GET /session/{sessionId}/status
  assert.equal(step4.titleBn, 'ধাপ ৪ — স্ট্যাটাস যাচাই (ব্যাকআপ)');
  assert.equal(step4.badgeBn, undefined);
  assert.match(step4.code, /\/session\/\$\{encodeURIComponent\(sessionId\)\}\/status/);
});

test('buildFullIntegrationGuideText contains complete AI-pasteable guide with placeholders and zero real keys/IDs', () => {
  const text = buildFullIntegrationGuideText({
    baseUrl: CANONICAL_PAYVERIFY_WORKER_URL,
    appOrigin: 'https://payverify.bd',
  });

  // Full base URL must never be truncated
  assert.ok(text.includes('https://pay-verify.sadikulislam45974.workers.dev'));
  assert.ok(!text.includes('workers.dev…') && !text.includes('workers.dev...'));

  // Placeholders & instructions present
  assert.ok(text.includes(PLACEHOLDER_STORE_ID));
  assert.ok(text.includes(PLACEHOLDER_STORE_API_KEY));
  assert.ok(text.includes(PLACEHOLDER_WEBHOOK_SECRET));
  assert.ok(text.includes('কোথায় বসাবে:'));
  assert.ok(text.includes('ধাপ ১ — পেমেন্ট সেশন তৈরি করো'));
  assert.ok(text.includes('ধাপ ২ — কাস্টমারকে পেমেন্ট পেজে পাঠাও'));
  assert.ok(text.includes('ধাপ ৩ — Webhook বসাও (সবচেয়ে জরুরি)'));
  assert.ok(text.includes('ধাপ ৪ — স্ট্যাটাস যাচাই (ব্যাকআপ)'));

  // 3 short security rules
  assert.equal(SECURITY_RULES_BN.length, 3);
  for (const rule of SECURITY_RULES_BN) {
    assert.ok(text.includes(rule));
  }

  // Must NEVER leak real store IDs or real secrets/keys
  assert.doesNotMatch(text, /store_autotest_1/);
  assert.doesNotMatch(text, /pvk_[a-zA-Z0-9]+/);
  assert.doesNotMatch(text, /pvs_[a-zA-Z0-9]+/);
  assert.doesNotMatch(text, /whsec_[a-zA-Z0-9]+/);
  assert.doesNotMatch(text, /example-worker\.workers\.dev/);
});
