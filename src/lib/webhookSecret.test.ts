import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateWebhookSecret, sha256Hex } from './crypto';
import { buildWorkerWebhookSecretFields } from './webhookConnection';
import { formatMaskedWebhookSecret } from './credentialFormat';
import { mapStore } from './storeMappers';
import { saveStoreViaWorker } from './workerClient';
import {
  validateWorkerStoreSettingsPayload,
  validateWorkerStoreWebhookPayload,
} from '../../worker/payment-worker.js';

test('generateWebhookSecret generates a 40-char mixed uppercase, lowercase, and digit secret using crypto.getRandomValues', () => {
  const sample = generateWebhookSecret(40);
  assert.equal(sample.length, 40);
  assert.match(sample, /^[A-Za-z0-9]{40}$/);
  assert.match(sample, /[A-Z]/, 'includes uppercase letters');
  assert.match(sample, /[a-z]/, 'includes lowercase letters');
  assert.match(sample, /[0-9]/, 'includes digits');

  const second = generateWebhookSecret(40);
  assert.equal(second.length, 40);
  assert.notEqual(sample, second);
});

test('buildWorkerWebhookSecretFields sends exact trimmed secret alongside hash and tail without altering prefix', async () => {
  const rawGenerated = `  ${generateWebhookSecret(40)}  `;
  const trimmedGenerated = rawGenerated.trim();
  const hash1 = await sha256Hex(trimmedGenerated);

  const generatedFields = buildWorkerWebhookSecretFields({
    webhookSecret: rawGenerated,
    webhookSecretHash: hash1,
    webhookSecretTail: trimmedGenerated.slice(-4),
  });
  assert.deepEqual(generatedFields, {
    webhookSecret: trimmedGenerated,
    webhookSecretHash: hash1,
    webhookSecretTail: trimmedGenerated.slice(-4),
  });

  // Preserves whsec_ prefix verbatim when user supplies or pastes one
  const prefixed = '  whsec_AbCdEfGhIjKlMnOpQrStUvWxYz123456BuXn  ';
  const trimmedPrefixed = prefixed.trim();
  const hash2 = await sha256Hex(trimmedPrefixed);
  const prefixedFields = buildWorkerWebhookSecretFields({
    webhookSecret: prefixed,
    webhookSecretHash: hash2,
  });
  assert.equal(prefixedFields.webhookSecret, trimmedPrefixed);
  assert.equal(prefixedFields.webhookSecretHash, hash2);
  assert.equal(prefixedFields.webhookSecretTail, 'BuXn');

  // Empty secret (URL-only / settings-only save) emits no secret fields
  assert.deepEqual(
    buildWorkerWebhookSecretFields({ webhookSecret: '   ', webhookSecretHash: undefined }),
    {}
  );
  assert.deepEqual(
    buildWorkerWebhookSecretFields({ webhookSecret: trimmedGenerated, webhookSecretHash: '' }),
    {}
  );
});

test('saveStoreViaWorker transmits webhookSecret + webhookSecretHash + webhookSecretTail to /webhook and /settings and Worker validators accept them', async () => {
  const secret = generateWebhookSecret(40);
  const hash = await sha256Hex(secret);
  const tail = secret.slice(-4);
  const fields = buildWorkerWebhookSecretFields({
    webhookSecret: secret,
    webhookSecretHash: hash,
    webhookSecretTail: tail,
  });

  const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    captured.push({ url: String(input), body: parsed });
    return new Response(JSON.stringify({ ok: true, updatedAtMs: 1_750_000_000_000 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const webhookPayload = {
    webhookUrl: 'https://xadik.example.com/api/payverify/webhook',
    ...fields,
  };
  const webhookRes = await saveStoreViaWorker(
    'https://pay-verify.sadikulislam45974.workers.dev',
    'store_xadik',
    'webhook',
    'firebase_id_token',
    webhookPayload,
    mockFetch
  );
  assert.equal(webhookRes.supported, true);
  assert.equal(webhookRes.ok, true);
  assert.equal(captured[0].url.endsWith('/store/store_xadik/webhook'), true);
  assert.equal(captured[0].body.webhookSecret, secret);
  assert.equal(captured[0].body.webhookSecretHash, hash);
  assert.equal(captured[0].body.webhookSecretTail, tail);
  assert.equal(validateWorkerStoreWebhookPayload(captured[0].body).ok, true);

  const settingsPayload = {
    name: 'XADIK AI',
    webhookUrl: 'https://xadik.example.com/api/payverify/webhook',
    ...fields,
  };
  const settingsRes = await saveStoreViaWorker(
    'https://pay-verify.sadikulislam45974.workers.dev',
    'store_xadik',
    'settings',
    'firebase_id_token',
    settingsPayload,
    mockFetch
  );
  assert.equal(settingsRes.supported, true);
  assert.equal(settingsRes.ok, true);
  assert.equal(captured[1].url.endsWith('/store/store_xadik/settings'), true);
  assert.equal(captured[1].body.webhookSecret, secret);
  assert.equal(captured[1].body.webhookSecretHash, hash);
  assert.equal(captured[1].body.webhookSecretTail, tail);
  assert.equal(validateWorkerStoreSettingsPayload(captured[1].body).ok, true);
});

test('mapStore never exposes plain webhookSecret on PayStoreDoc and keeps masked whsec_••••<tail> display', () => {
  const mapped = mapStore('store_xadik', {
    accountId: 'uid_owner',
    name: 'XADIK AI',
    webhookUrl: 'https://xadik.example.com/webhook',
    webhookSecret: 'should_never_be_mapped_to_client_state',
    webhookSecretHash: 'a'.repeat(64),
    webhookSecretSet: true,
    webhookSecretTail: 'BuXn',
  });

  assert.equal('webhookSecret' in mapped, false);
  assert.equal(mapped.webhookSecretSet, true);
  assert.equal(mapped.webhookSecretTail, 'BuXn');
  assert.equal(formatMaskedWebhookSecret(mapped.webhookSecretTail), 'whsec_••••••••••••••••••••BuXn');
});

test('store.tsx routes webhookSecret saves directly via Worker first and never writes plain webhookSecret to Firestore patch', () => {
  const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');

  // Must build Worker payload with buildWorkerWebhookSecretFields in both save paths
  const helperMatches = storeSource.match(/buildWorkerWebhookSecretFields\(/g) || [];
  assert.equal(helperMatches.length, 2, 'Expected buildWorkerWebhookSecretFields in both saveStoreSettings and saveStoreWebhook');

  // Must never assign patch.webhookSecret or write plain webhookSecret into Firestore
  assert.equal(/patch\.webhookSecret\s*=/.test(storeSource), false);

  // When newSecretTrimmed is non-empty, both save functions must call saveStoreViaWorker before updateDoc
  for (const fnName of ['saveStoreSettings', 'saveStoreWebhook']) {
    const startIdx = storeSource.indexOf(`const ${fnName} =`);
    assert.ok(startIdx > -1, `Missing ${fnName}`);
    const section = storeSource.slice(startIdx, startIdx + 10000);
    const workerBranchIdx = section.indexOf('if (newSecretTrimmed) {');
    const updateDocIdx = section.indexOf("await updateDoc(doc(getDb(), 'payStores', storeId)");
    assert.ok(workerBranchIdx > -1, `${fnName} must check if (newSecretTrimmed)`);
    assert.ok(updateDocIdx > -1, `${fnName} must keep updateDoc for non-secret saves`);
    assert.ok(workerBranchIdx < updateDocIdx, `${fnName} must route secret saves to Worker BEFORE updateDoc`);
    assert.ok(section.includes('throw new Error('), `${fnName} must throw on Worker failure so UI keeps draft`);
  }
});

