import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createStoreApiCredentialViaWorker,
  fetchStoreApiCredentialStatus,
  formatMaskedApiSecretFromTail,
} from './workerClient';
import { mapStore } from './storeMappers';
import { formatMaskedStoreKeyHash, formatMaskedWebhookSecret } from './credentialFormat';

const WORKER = 'https://payverify-worker.example.workers.dev';
const STORE_ID = 'store_platform_subscription';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Prompt 51 Rule 1: Zero hardcoded "XADIK" / "XADIK AI" strings in any UI component copy or index.html', () => {
  const rootDir = process.cwd();
  const componentsDir = path.join(rootDir, 'src', 'components');
  const files = fs
    .readdirSync(componentsDir)
    .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
    .map((f) => path.join(componentsDir, f));
  files.push(path.join(rootDir, 'index.html'));

  const violations: string[] = [];
  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    // Match uppercase "XADIK" anywhere in UI components (internal schema value 'xadik' in SuperAdminChatWidgetCard and legacy DOM cleanup selector in SupportWidgetHost are strictly lowercase)
    if (/\bXADIK\b/.test(content)) {
      violations.push(`${rel}: contains uppercase "XADIK"`);
    }
    // Check JSX text nodes / Bangla UI strings for case-insensitive "xadik"
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (!/xadik/i.test(line)) return;
      // Allow ONLY internal Firestore schema value 'xadik' in SuperAdminChatWidgetCard and DOM cleanup selector in SupportWidgetHost
      const allowedInternal =
        (rel === 'src/components/SuperAdminChatWidgetCard.tsx' &&
          !line.includes('XADIK') &&
          !line.includes('বিলিং')) ||
        (rel === 'src/components/SupportWidgetHost.tsx' &&
          line.includes('payverify-xadik-support-widget-script'));
      if (!allowedInternal) {
        violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden app-name references in UI:\n${violations.join('\n')}`
  );
});

test('Prompt 51 Rule 2: Dead connector files and Admin Connectors nav/tab are completely removed', () => {
  const rootDir = process.cwd();
  const removedFiles = [
    'src/components/SuperAdminConnectorsTab.tsx',
    'src/components/XadikConnectorStatusLine.tsx',
    'src/lib/connectors.ts',
  ];
  for (const rel of removedFiles) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), false, `${rel} should be deleted`);
  }

  const adminShell = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'AdminPortalShell.tsx'),
    'utf8'
  );
  const superAdminView = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'SuperAdminView.tsx'),
    'utf8'
  );
  const platformStoreTab = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'SuperAdminPlatformStoreTab.tsx'),
    'utf8'
  );

  assert.equal(adminShell.includes('সংযোগ (Connectors)'), false);
  assert.equal(superAdminView.includes('SuperAdminConnectorsTab'), false);
  assert.equal(platformStoreTab.includes('XadikConnectorStatusLine'), false);
});

test('Prompt 51 Rule 3: API Credential locked-form cycle (create -> reload -> locked with createdAt -> rotate -> old replaced)', async () => {
  let activeRecord: {
    exists: boolean;
    apiKey: string | null;
    secretTail: string | null;
    createdAtMs: number | null;
  } = {
    exists: false,
    apiKey: null,
    secretTail: null,
    createdAtMs: null,
  };
  let seq = 0;

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    assert.equal(url, `${WORKER}/store/${STORE_ID}/api-credential`);

    if (method === 'GET') {
      return jsonResponse(activeRecord, 200);
    }
    if (method === 'POST') {
      seq += 1;
      const apiKey = `pv_live_key_cycle_${seq}`;
      const secret = `pv_sec_full_secret_value_${seq}_tail${seq}9`;
      const createdAtMs = 1_764_400_000_000 + seq * 60_000;
      activeRecord = {
        exists: true,
        apiKey,
        secretTail: secret.slice(-4),
        createdAtMs,
      };
      return jsonResponse({ apiKey, secret, createdAtMs }, 200);
    }
    return jsonResponse({ error: 'method_not_allowed' }, 405);
  };

  // 1. Create initial credential
  const created1 = await createStoreApiCredentialViaWorker(
    WORKER,
    STORE_ID,
    'admin-token',
    fakeFetch
  );
  assert.equal(created1.apiKey, 'pv_live_key_cycle_1');
  assert.equal(created1.secret, 'pv_sec_full_secret_value_1_tail19');

  // 2. Reload -> locked summary with masked tail and real creation timestamp
  const reloaded1 = await fetchStoreApiCredentialStatus(WORKER, STORE_ID, 'admin-token', fakeFetch);
  assert.equal(reloaded1.exists, true);
  assert.equal(reloaded1.apiKey, 'pv_live_key_cycle_1');
  assert.equal(reloaded1.secretTail, 'il19');
  assert.equal(reloaded1.createdAtMs, 1_764_400_060_000);
  assert.equal(formatMaskedApiSecretFromTail(reloaded1.secretTail), '••••••••••••••••••••il19');

  // 3. Rotate (পরিবর্তন করুন -> save new) -> old key & secret immediately replaced
  const created2 = await createStoreApiCredentialViaWorker(
    WORKER,
    STORE_ID,
    'admin-token',
    fakeFetch
  );
  assert.equal(created2.apiKey, 'pv_live_key_cycle_2');
  assert.notEqual(created2.apiKey, created1.apiKey);
  assert.notEqual(created2.secret, created1.secret);

  // 4. Reload after replacement -> only new record persists with updated createdAt
  const reloaded2 = await fetchStoreApiCredentialStatus(WORKER, STORE_ID, 'admin-token', fakeFetch);
  assert.equal(reloaded2.exists, true);
  assert.equal(reloaded2.apiKey, 'pv_live_key_cycle_2');
  assert.equal(reloaded2.secretTail, 'il29');
  assert.equal(reloaded2.createdAtMs, 1_764_400_120_000);
});

test('Prompt 51 Rule 3: Store API Key & Webhook secret masking and honest createdAt (never fakes timestamps or fake tail 9042)', () => {
  // Pre-existing store with NO storeKeyCreatedAt or webhookSecretTail must return null, NEVER fake store.createdAtMs
  const legacyStore = mapStore('store_legacy_1', {
    name: 'Legacy Shop',
    ownerAccountId: 'uid_1',
    storeKeyHash: 'abcdef1234567890fedcba',
    webhookUrl: 'https://shop.example.com/webhook',
    webhookSecretSet: true,
    createdAt: 1_700_000_000_000,
  });
  assert.equal(legacyStore.storeKeyCreatedAtMs, null);
  assert.equal(legacyStore.webhookSecretTail, null);
  assert.equal(legacyStore.webhookSecretCreatedAtMs, null);
  assert.equal(legacyStore.webhookUpdatedAtMs, null);

  const maskedLegacyWebhook = formatMaskedWebhookSecret(legacyStore.webhookSecretTail);
  assert.equal(maskedLegacyWebhook.includes('9042'), false, 'Must NEVER display hardcoded fake tail 9042');
  assert.equal(maskedLegacyWebhook, 'whsec_••••••••••••••••••••••••');

  // Newly rotated store key and webhook secret preserve real tail & timestamps
  const freshStore = mapStore('store_fresh_1', {
    name: 'Fresh Shop',
    ownerAccountId: 'uid_1',
    storeKeyHash: '1234567890abcdef9988',
    storeKeyCreatedAt: 1_764_400_500_000,
    webhookUrl: 'https://shop.example.com/hook',
    webhookSecretSet: true,
    webhookSecretTail: 'a7b9',
    webhookSecretCreatedAt: 1_764_400_600_000,
    webhookUpdatedAt: 1_764_400_600_000,
  });
  assert.equal(freshStore.storeKeyCreatedAtMs, 1_764_400_500_000);
  assert.equal(freshStore.webhookSecretTail, 'a7b9');
  assert.equal(freshStore.webhookSecretCreatedAtMs, 1_764_400_600_000);
  assert.equal(formatMaskedWebhookSecret(freshStore.webhookSecretTail), 'whsec_••••••••••••••••••••a7b9');
  assert.equal(formatMaskedStoreKeyHash(freshStore), 'কী হ্যাশ: 12345678••••••••••••9988');
});
