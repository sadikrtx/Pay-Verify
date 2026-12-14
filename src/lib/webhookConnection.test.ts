import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deriveWebsiteNameFromWebhookUrl,
  isWorkerSubdomainHost,
  maskWebhookUrl,
  resolveConnectedWebsite,
  resolveStoreConnectionStatus,
  resolveWebhookUrlPreservingSaved,
  UNKNOWN_CONNECTED_WEBSITE_BN,
} from './webhookConnection';
import { mapSession, mapStore } from './storeMappers';
import { saveStoreViaWorker, testStoreWebhookViaWorker } from './workerClient';
import workerDefault from '../../worker/payment-worker.js';

const NOW = Date.UTC(2026, 11, 1, 10, 30, 0);

test('isWorkerSubdomainHost identifies Cloudflare Workers subdomains accurately', () => {
  assert.equal(
    isWorkerSubdomainHost('https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook'),
    true
  );
  assert.equal(isWorkerSubdomainHost('my-worker.workers.dev'), true);
  assert.equal(isWorkerSubdomainHost('workers.dev'), true);
  assert.equal(isWorkerSubdomainHost('https://sendxbd.web.app'), false);
  assert.equal(isWorkerSubdomainHost('https://shop.example.com/webhook'), false);
  assert.equal(isWorkerSubdomainHost(''), false);
});

test('deriveWebsiteNameFromWebhookUrl extracts readable non-worker website names and blocks workers.dev', () => {
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl('https://sendxbd.com/api/webhook'), {
    domain: 'sendxbd.com',
    websiteName: 'sendxbd',
  });
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl('https://www.sendxbd.com/hooks/pay'), {
    domain: 'sendxbd.com',
    websiteName: 'sendxbd',
  });
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl('https://api.sendxbd.com/v1/webhook'), {
    domain: 'api.sendxbd.com',
    websiteName: 'sendxbd',
  });
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl('https://sendxbd.com.bd/webhook'), {
    domain: 'sendxbd.com.bd',
    websiteName: 'sendxbd',
  });
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl('https://sendxbd.vercel.app/api/hook'), {
    domain: 'sendxbd.vercel.app',
    websiteName: 'sendxbd',
  });
  // Worker subdomain MUST NEVER return the Cloudflare account owner name or worker host
  assert.deepEqual(
    deriveWebsiteNameFromWebhookUrl(
      'https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook'
    ),
    {
      domain: null,
      websiteName: null,
    }
  );
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl(''), {
    domain: null,
    websiteName: null,
  });
});

test('resolveConnectedWebsite follows exact dynamic priority order and never shows worker subdomain or owner name', () => {
  const workerWebhook =
    'https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook';

  // Priority 1: Store websiteUrl set by owner -> wins over worker webhook and session URL
  const fromStoreWebsite = resolveConnectedWebsite(
    {
      id: 'store_1',
      websiteUrl: 'https://sendxbd.web.app',
      webhookUrl: workerWebhook,
      connectedWebsiteName: '',
    },
    [
      {
        storeId: 'store_1',
        isTest: false,
        simulated: false,
        successUrl: 'https://other-session-site.com/thanks',
        createdAtMs: NOW - 5000,
      },
    ]
  );
  assert.equal(fromStoreWebsite.websiteDomain, 'sendxbd.web.app');
  assert.equal(fromStoreWebsite.websiteDisplayName, 'sendxbd.web.app');
  assert.equal(fromStoreWebsite.websiteSource, 'store_website');
  assert.equal(fromStoreWebsite.websiteUnknown, false);

  // Priority 2: First real (non-test, non-simulated) session successUrl / returnUrl
  const fromFirstRealSession = resolveConnectedWebsite(
    {
      id: 'store_1',
      websiteUrl: '',
      webhookUrl: workerWebhook,
      connectedWebsiteName: '',
    },
    [
      // Test session earlier -> MUST BE IGNORED
      {
        storeId: 'store_1',
        isTest: true,
        simulated: false,
        successUrl: 'https://test-only.example.com/ok',
        createdAtMs: NOW - 30_000,
      },
      // Different store session -> MUST BE IGNORED
      {
        storeId: 'store_other',
        isTest: false,
        simulated: false,
        successUrl: 'https://other-store.example.com/ok',
        createdAtMs: NOW - 25_000,
      },
      // Newer real session
      {
        storeId: 'store_1',
        isTest: false,
        simulated: false,
        successUrl: 'https://newer.example.com/ok',
        createdAtMs: NOW - 1_000,
      },
      // First (oldest) real session with returnUrl -> WINS
      {
        storeId: 'store_1',
        isTest: false,
        simulated: false,
        returnUrl: 'https://sendxbd.web.app/orders/123',
        createdAtMs: NOW - 10_000,
      },
    ]
  );
  assert.equal(fromFirstRealSession.websiteDomain, 'sendxbd.web.app');
  assert.equal(fromFirstRealSession.websiteDisplayName, 'sendxbd.web.app');
  assert.equal(fromFirstRealSession.websiteSource, 'session_url');
  assert.equal(fromFirstRealSession.websiteUnknown, false);

  // Priority 3: Non-worker webhook host when no websiteUrl and no real session
  const fromNonWorkerWebhook = resolveConnectedWebsite(
    {
      id: 'store_2',
      websiteUrl: '',
      webhookUrl: 'https://merchant-shop.com/api/payverify/webhook',
      connectedWebsiteName: '',
    },
    []
  );
  assert.equal(fromNonWorkerWebhook.websiteDomain, 'merchant-shop.com');
  assert.equal(fromNonWorkerWebhook.websiteDisplayName, 'merchant-shop.com');
  assert.equal(fromNonWorkerWebhook.websiteSource, 'webhook_host');
  assert.equal(fromNonWorkerWebhook.websiteUnknown, false);

  // Priority 4: Only workers.dev webhook, no websiteUrl, no real session -> honest unknown
  const unknownWorkerOnly = resolveConnectedWebsite(
    {
      id: 'store_3',
      websiteUrl: '',
      webhookUrl: workerWebhook,
      connectedWebsiteName: '',
    },
    []
  );
  assert.equal(unknownWorkerOnly.websiteDomain, null);
  assert.equal(unknownWorkerOnly.websiteDisplayName, null);
  assert.equal(unknownWorkerOnly.websiteUnknown, true);
  assert.equal(unknownWorkerOnly.websiteLabelBn, UNKNOWN_CONNECTED_WEBSITE_BN);
  assert.equal(unknownWorkerOnly.websiteSource, 'unknown');
  assert.equal(unknownWorkerOnly.websiteLabelBn.includes('workers.dev'), false);
  assert.equal(unknownWorkerOnly.websiteLabelBn.includes('sadikulislam'), false);

  // Owner override: custom display name + websiteUrl overrides auto-detection
  const ownerOverride = resolveConnectedWebsite({
    id: 'store_1',
    websiteUrl: 'https://sendxbd.web.app',
    webhookUrl: workerWebhook,
    connectedWebsiteName: 'SendX BD',
  });
  assert.equal(ownerOverride.websiteDisplayName, 'SendX BD');
  assert.equal(ownerOverride.websiteDomain, 'sendxbd.web.app');
  assert.equal(ownerOverride.websiteSource, 'owner_override');
});

test('resolveWebhookUrlPreservingSaved safeguards saved URL on empty submit and clears only when explicit', () => {
  const saved = 'https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook';
  assert.equal(resolveWebhookUrlPreservingSaved('', saved, false), saved);
  assert.equal(resolveWebhookUrlPreservingSaved('   ', saved, false), saved);
  assert.equal(resolveWebhookUrlPreservingSaved(undefined, saved, false), saved);
  assert.equal(
    resolveWebhookUrlPreservingSaved('https://new.example.com/hook', saved, false),
    'https://new.example.com/hook'
  );
  assert.equal(resolveWebhookUrlPreservingSaved('', saved, true), '');
});

test('maskWebhookUrl hides path internals and strips query secrets', () => {
  const masked = maskWebhookUrl('https://sendxbd.com/api/v2/payverify-webhook?token=supersecret123');
  assert.ok(masked !== null);
  assert.ok(masked!.startsWith('https://sendxbd.com/'));
  assert.ok(masked!.includes('•••'));
  assert.equal(masked!.includes('supersecret123'), false);
  assert.equal(masked!.includes('/api/v2/'), false);

  assert.equal(maskWebhookUrl('https://sendxbd.com/hook'), 'https://sendxbd.com/•••');
  assert.equal(maskWebhookUrl(''), null);
});

test('resolveStoreConnectionStatus handles connected, failed, untested, unknown website, custom name, and removed webhook transitions', () => {
  // 1. No webhook URL -> disconnected (grey)
  const noHook = resolveStoreConnectionStatus({
    webhookUrl: '',
    lastWebhook: null,
  });
  assert.equal(noHook.connected, false);
  assert.equal(noHook.tone, 'disconnected');
  assert.equal(noHook.badgeLabelBn, 'বিচ্ছিন্ন');
  assert.equal(noHook.websiteUnknown, true);
  assert.equal(noHook.websiteLabelBn, UNKNOWN_CONNECTED_WEBSITE_BN);

  // 2. Webhook set but never tested / no delivery -> disconnected until verified
  const untested = resolveStoreConnectionStatus({
    webhookUrl: 'https://sendxbd.com/api/webhook',
    lastWebhook: null,
  });
  assert.equal(untested.connected, false);
  assert.equal(untested.tone, 'disconnected');
  assert.equal(untested.badgeLabelBn, 'বিচ্ছিন্ন');
  assert.equal(untested.websiteDisplayName, 'sendxbd.com');

  // 3. SendX BD store with workers.dev webhook + sendxbd.web.app websiteUrl and successful ping
  const sendxConnected = resolveStoreConnectionStatus({
    id: 'store_sendx',
    websiteUrl: 'https://sendxbd.web.app',
    webhookUrl: 'https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook',
    lastWebhook: {
      ok: true,
      status: 200,
      orderId: 'TEST_PING',
      at: NOW,
      url: 'sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook',
    },
    lastWebhookSuccessAtMs: NOW,
    webhookFailureCount: 0,
  });
  assert.equal(sendxConnected.connected, true);
  assert.equal(sendxConnected.tone, 'connected');
  assert.equal(sendxConnected.badgeLabelBn, 'সংযুক্ত: sendxbd.web.app');
  assert.equal(sendxConnected.websiteDomain, 'sendxbd.web.app');
  assert.equal(sendxConnected.badgeLabelBn.includes('workers.dev'), false);
  assert.equal(sendxConnected.badgeLabelBn.includes('sadikulislam'), false);
  assert.equal(sendxConnected.lastSuccessAtMs, NOW);
  assert.equal(sendxConnected.failureCount, 0);

  // 4. Connected store with workers.dev webhook and unknown website shows clean "সংযুক্ত" (never worker host)
  const connectedUnknownSite = resolveStoreConnectionStatus({
    id: 'store_worker_only',
    websiteUrl: '',
    webhookUrl: 'https://shop.ownername123.workers.dev/webhook',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'shop.ownername123.workers.dev/webhook',
    },
  });
  assert.equal(connectedUnknownSite.connected, true);
  assert.equal(connectedUnknownSite.badgeLabelBn, 'সংযুক্ত');
  assert.equal(connectedUnknownSite.websiteUnknown, true);
  assert.equal(connectedUnknownSite.websiteLabelBn, UNKNOWN_CONNECTED_WEBSITE_BN);

  // 5. Editable custom display name overrides auto-detected domain in badge
  const connectedCustom = resolveStoreConnectionStatus({
    websiteUrl: 'https://sendxbd.web.app',
    webhookUrl: 'https://sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook',
    connectedWebsiteName: 'SendX BD',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'sendxbd.sadikulislam45974.workers.dev/api/payments/payverify/webhook',
    },
  });
  assert.equal(connectedCustom.connected, true);
  assert.equal(connectedCustom.badgeLabelBn, 'সংযুক্ত: SendX BD');
  assert.equal(connectedCustom.websiteDomain, 'sendxbd.web.app');

  // 6. Last delivery failed -> red disconnected badge with failure count
  const failed = resolveStoreConnectionStatus({
    webhookUrl: 'https://sendxbd.com/api/webhook',
    lastWebhook: {
      ok: false,
      status: 500,
      error: 'HTTP 500',
      at: NOW,
      url: 'sendxbd.com/api/webhook',
    },
    lastWebhookSuccessAtMs: NOW - 60_000,
    webhookFailureCount: 3,
  });
  assert.equal(failed.connected, false);
  assert.equal(failed.tone, 'failed');
  assert.equal(failed.badgeLabelBn, 'বিচ্ছিন্ন');
  assert.equal(failed.failureCount, 3);
  assert.equal(failed.lastSuccessAtMs, NOW - 60_000);

  // 7. Removing webhook URL immediately disconnects even with historical lastWebhook ok=true
  const removed = resolveStoreConnectionStatus({
    webhookUrl: '',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'sendxbd.com/api/webhook',
    },
  });
  assert.equal(removed.connected, false);
  assert.equal(removed.tone, 'disconnected');
  assert.equal(removed.badgeLabelBn, 'বিচ্ছিন্ন');

  // 8. Changing webhook URL to a new host invalidates old URL's success badge until tested
  const changedUrl = resolveStoreConnectionStatus({
    webhookUrl: 'https://newshop.bd/webhook',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'sendxbd.com/api/webhook',
    },
  });
  assert.equal(changedUrl.connected, false);
  assert.equal(changedUrl.badgeLabelBn, 'বিচ্ছিন্ন');
});

test('mapStore hydrates connectedWebsiteName, lastWebhookSuccessAtMs, and webhookFailureCount', () => {
  const mapped = mapStore('store_sendx', {
    accountId: 'acc_1',
    name: 'SendX BD',
    type: 'customer',
    numbers: {},
    numberEnabled: {},
    uniquePaisa: true,
    sessionMinutes: 15,
    storeKeyHash: 'a'.repeat(64),
    webhookUrl: 'https://sendxbd.com/api/webhook',
    webhookSecretSet: true,
    connectedWebsiteName: 'SendX BD Store',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'https://sendxbd.com/api/webhook?secret=abc',
    },
    lastWebhookSuccessAt: NOW,
    webhookFailureCount: 0,
    createdAt: NOW - 10_000,
  });
  assert.equal(mapped.connectedWebsiteName, 'SendX BD Store');
  assert.equal(mapped.lastWebhookSuccessAtMs, NOW);
  assert.equal(mapped.webhookFailureCount, 0);
  assert.equal(mapped.lastWebhook?.url, 'sendxbd.com/api/webhook');
});

test('mapSession hydrates returnUrl alongside successUrl', () => {
  const mapped = mapSession('sess_1', {
    accountId: 'acc_1',
    storeId: 'store_1',
    orderId: 'ORD-1',
    method: 'bkash',
    number: '01700000000',
    amountPaisa: 10000,
    payablePaisa: 10000,
    status: 'paid',
    successUrl: 'https://sendxbd.web.app/success',
    returnUrl: 'https://sendxbd.web.app/return',
    createdAt: NOW,
    expiresAt: NOW + 900_000,
  });
  assert.equal(mapped.successUrl, 'https://sendxbd.web.app/success');
  assert.equal(mapped.returnUrl, 'https://sendxbd.web.app/return');
});

test('testStoreWebhookViaWorker handles success, failure, and unsupported 404 cleanly', async () => {
  const okRes = await testStoreWebhookViaWorker(
    'https://worker.example.com',
    'store_1',
    'token_123',
    { webhookUrl: 'https://sendxbd.com/webhook', storeName: 'SendX BD' },
    (async () =>
      new Response(JSON.stringify({ ok: true, status: 200, at: NOW }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch
  );
  assert.equal(okRes.supported, true);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, 200);

  const failRes = await testStoreWebhookViaWorker(
    'https://worker.example.com',
    'store_1',
    'token_123',
    { webhookUrl: 'https://sendxbd.com/webhook' },
    (async () =>
      new Response(JSON.stringify({ ok: false, status: 502, error: 'HTTP 502' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch
  );
  assert.equal(failRes.supported, true);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.status, 502);

  const unsupportedRes = await testStoreWebhookViaWorker(
    'https://worker.example.com',
    'store_1',
    'token_123',
    { webhookUrl: 'https://sendxbd.com/webhook' },
    (async () => new Response('Not found', { status: 404 })) as typeof fetch
  );
  assert.equal(unsupportedRes.supported, false);
});

test('Worker /store/:id/webhook/test requires Bearer auth and blocks private/loopback SSRF targets', async () => {
  const unauthRes = await workerDefault.fetch(
    new Request('https://worker.example.com/store/store_1/webhook/test', {
      method: 'POST',
      body: JSON.stringify({ webhookUrl: 'https://sendxbd.com/webhook' }),
    }),
    {}
  );
  assert.equal(unauthRes.status, 401);

  const ssrfRes = await workerDefault.fetch(
    new Request('https://worker.example.com/store/store_1/webhook/test', {
      method: 'POST',
      headers: { Authorization: 'Bearer fake_token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl: 'http://127.0.0.1:8080/hook' }),
    }),
    {}
  );
  assert.equal(ssrfRes.status, 400);
});

test('saveStoreViaWorker supports live-confirm action cleanly (success, denial, and unsupported 404)', async () => {
  let seenUrl = '';
  let seenMethod = '';
  const okRes = await saveStoreViaWorker(
    'https://worker.example.com/',
    'store_768f145df283eddef695',
    'live-confirm',
    'token_merchant',
    {},
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenMethod = String(init?.method || '');
      return new Response(JSON.stringify({ ok: true, updatedAtMs: NOW }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch
  );
  assert.equal(seenUrl, 'https://worker.example.com/store/store_768f145df283eddef695/live-confirm');
  assert.equal(seenMethod, 'POST');
  assert.equal(okRes.supported, true);
  assert.equal(okRes.ok, true);

  const deniedRes = await saveStoreViaWorker(
    'https://worker.example.com',
    'store_768f145df283eddef695',
    'live-confirm',
    'token_other',
    {},
    (async () =>
      new Response(JSON.stringify({ ok: false, error: 'অনুমতি নেই' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch
  );
  assert.equal(deniedRes.supported, true);
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.status, 403);

  const unsupportedRes = await saveStoreViaWorker(
    'https://worker.example.com',
    'store_768f145df283eddef695',
    'live-confirm',
    'token_merchant',
    {},
    (async () => new Response('Not found', { status: 404 })) as typeof fetch
  );
  assert.equal(unsupportedRes.supported, false);
  assert.equal(unsupportedRes.ok, false);
});

test('store.tsx skips Firestore updateDoc when Worker handles webhook test and falls back to live-confirm on permission error', () => {
  const storeSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');

  const testWebhookBlock = storeSrc.slice(
    storeSrc.indexOf('const testStoreWebhookConnection = useCallback'),
    storeSrc.indexOf('const applyTestWebhookFailure =') >= 0
      ? storeSrc.indexOf('const applyTestWebhookFailure =')
      : storeSrc.indexOf('const createCheckoutSessionForStore =')
  );
  assert.ok(testWebhookBlock.includes('if (isAutoTest || handledByWorker)'));
  const earlyReturnIdx = testWebhookBlock.indexOf('if (isAutoTest || handledByWorker)');
  const updateDocIdx = testWebhookBlock.indexOf("await updateDoc(doc(getDb(), 'payStores', storeId)");
  assert.ok(earlyReturnIdx > 0 && updateDocIdx > earlyReturnIdx);

  const liveConfirmBlock = storeSrc.slice(
    storeSrc.indexOf('const markStoreLiveManually = useCallback'),
    storeSrc.indexOf('const addStoreMember = useCallback')
  );
  assert.ok(liveConfirmBlock.includes('isFirestorePermissionError(err)'));
  assert.ok(liveConfirmBlock.includes("'live-confirm'"));
  assert.ok(liveConfirmBlock.includes('saveStoreViaWorker('));
});

