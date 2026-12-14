import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveWebsiteNameFromWebhookUrl,
  maskWebhookUrl,
  resolveStoreConnectionStatus,
} from './webhookConnection';
import { mapStore } from './storeMappers';
import { testStoreWebhookViaWorker } from './workerClient';
import workerDefault from '../../worker/payment-worker.js';

const NOW = Date.UTC(2026, 11, 1, 10, 30, 0);

test('deriveWebsiteNameFromWebhookUrl extracts readable website name and domain cleanly', () => {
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
  assert.deepEqual(deriveWebsiteNameFromWebhookUrl(''), {
    domain: null,
    websiteName: null,
  });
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

test('resolveStoreConnectionStatus handles connected, failed, untested, custom name, and removed webhook transitions', () => {
  // 1. No webhook URL -> disconnected (grey)
  const noHook = resolveStoreConnectionStatus({
    webhookUrl: '',
    lastWebhook: null,
  });
  assert.equal(noHook.connected, false);
  assert.equal(noHook.tone, 'disconnected');
  assert.equal(noHook.badgeLabelBn, 'সংযোগ বিচ্ছিন্ন');

  // 2. Webhook set but never tested / no delivery -> disconnected until verified
  const untested = resolveStoreConnectionStatus({
    webhookUrl: 'https://sendxbd.com/api/webhook',
    lastWebhook: null,
  });
  assert.equal(untested.connected, false);
  assert.equal(untested.tone, 'disconnected');
  assert.equal(untested.badgeLabelBn, 'সংযোগ বিচ্ছিন্ন');
  assert.equal(untested.websiteDisplayName, 'sendxbd');

  // 3. Webhook set and test/delivery succeeded -> connected green badge with derived name
  const connectedDerived = resolveStoreConnectionStatus({
    webhookUrl: 'https://sendxbd.com/api/webhook',
    lastWebhook: {
      ok: true,
      status: 200,
      orderId: 'TEST_PING',
      at: NOW,
      url: 'sendxbd.com/api/webhook',
    },
    lastWebhookSuccessAtMs: NOW,
    webhookFailureCount: 0,
  });
  assert.equal(connectedDerived.connected, true);
  assert.equal(connectedDerived.tone, 'connected');
  assert.equal(connectedDerived.badgeLabelBn, 'সংযুক্ত: sendxbd');
  assert.equal(connectedDerived.lastSuccessAtMs, NOW);
  assert.equal(connectedDerived.failureCount, 0);

  // 4. Editable custom display name overrides derived name in badge
  const connectedCustom = resolveStoreConnectionStatus({
    webhookUrl: 'https://sendxbd.com/api/webhook',
    connectedWebsiteName: 'SendX BD',
    lastWebhook: {
      ok: true,
      status: 200,
      at: NOW,
      url: 'sendxbd.com/api/webhook',
    },
  });
  assert.equal(connectedCustom.connected, true);
  assert.equal(connectedCustom.badgeLabelBn, 'সংযুক্ত: SendX BD');

  // 5. Last delivery failed -> red disconnected badge with failure count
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
  assert.equal(failed.badgeLabelBn, 'সংযোগ বিচ্ছিন্ন');
  assert.equal(failed.failureCount, 3);
  assert.equal(failed.lastSuccessAtMs, NOW - 60_000);

  // 6. Removing webhook URL immediately disconnects even with historical lastWebhook ok=true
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
  assert.equal(removed.badgeLabelBn, 'সংযোগ বিচ্ছিন্ন');

  // 7. Changing webhook URL to a new host invalidates old URL's success badge until tested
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
  assert.equal(changedUrl.badgeLabelBn, 'সংযোগ বিচ্ছিন্ন');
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
