import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PAYVERIFY_WORKER_BASE_URL,
  formatMaskedXadikSecret,
  validateXadikApiKeyInput,
  validateXadikSecretInput,
} from './connectors';
import {
  CHAT_WIDGET_MAX_CODE_LENGTH,
  inspectChatWidgetEmbedCode,
  isSafeEmbedScriptSrc,
  resolvePublicChatWidgetRenderState,
} from './chatWidget';
import {
  connectXadikConnectorViaWorker,
  disconnectXadikConnectorViaWorker,
  fetchXadikConnectorStatus,
  testXadikConnectorViaWorker,
} from './workerClient';
import { mapPlatformConfig } from './storeMappers';

const WORKER = DEFAULT_PAYVERIFY_WORKER_BASE_URL;
const STORE_ID = 'store_7309e1f070e238f24ff2';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Prompt 45 Part A: XADIK connector GET/connect/test/disconnect follow Worker contract and mask secret', async () => {
  let serverState: {
    connected: boolean;
    apiKey: string | null;
    secretHead: string | null;
    secretTail: string | null;
    connectedAtMs: number | null;
  } = {
    connected: false,
    apiKey: null,
    secretHead: null,
    secretTail: null,
    connectedAtMs: null,
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const authHeader = (init?.headers as Record<string, string>)?.Authorization || '';
    assert.equal(authHeader, 'Bearer test-super-admin-token');

    if (method === 'GET' && url === `${WORKER}/store/${STORE_ID}/xadik-connector`) {
      return jsonResponse(serverState, 200);
    }

    if (method === 'POST' && url === `${WORKER}/store/${STORE_ID}/xadik-connector/connect`) {
      const parsed = JSON.parse(String(init?.body || '{}')) as { apiKey?: string; secret?: string };
      // Verify ONLY apiKey and secret are sent (no XADIK URL from UI)
      assert.deepEqual(Object.keys(parsed).sort(), ['apiKey', 'secret']);
      if (parsed.secret === 'wrong_secret_value_12345') {
        // Must NOT overwrite existing serverState on failure
        return jsonResponse({ ok: false, error: 'secret_mismatch' }, 401);
      }
      serverState = {
        connected: true,
        apiKey: parsed.apiKey || null,
        secretHead: (parsed.secret || '').slice(0, 4),
        secretTail: (parsed.secret || '').slice(-4),
        connectedAtMs: 1_764_380_000_000,
      };
      return jsonResponse({ ok: true, ...serverState }, 200);
    }

    if (method === 'POST' && url === `${WORKER}/store/${STORE_ID}/xadik-connector/test`) {
      if (!serverState.connected) {
        return jsonResponse({ ok: false, error: 'not_connected' }, 400);
      }
      return jsonResponse({ ok: true, latencyMs: 142, testedAtMs: 1_764_380_100_000 }, 200);
    }

    if (method === 'POST' && url === `${WORKER}/store/${STORE_ID}/xadik-connector/disconnect`) {
      serverState = {
        connected: false,
        apiKey: null,
        secretHead: null,
        secretTail: null,
        connectedAtMs: null,
      };
      return jsonResponse({ ok: true }, 200);
    }

    return jsonResponse({ error: 'not_found' }, 404);
  };

  // 1. Initially not connected
  const initial = await fetchXadikConnectorStatus(WORKER, STORE_ID, 'test-super-admin-token', fakeFetch);
  assert.equal(initial.connected, false);
  assert.equal(initial.apiKey, null);

  // 2. Connect with valid XADIK-issued pair
  const connected = await connectXadikConnectorViaWorker(
    WORKER,
    STORE_ID,
    { apiKey: '  xdk_live_key_998877  ', secret: '  xdk_sec_super_long_secret_9876  ' },
    'test-super-admin-token',
    fakeFetch
  );
  assert.equal(connected.connected, true);
  assert.equal(connected.apiKey, 'xdk_live_key_998877');
  const masked = formatMaskedXadikSecret(connected);
  assert.equal(masked, 'xdk_••••••••••••9876');
  assert.ok(!masked.includes('super_long_secret'), 'Masked secret must NEVER reveal full secret');

  // 3. Reload readback confirms server persistence
  const reloaded = await fetchXadikConnectorStatus(WORKER, STORE_ID, 'test-super-admin-token', fakeFetch);
  assert.equal(reloaded.connected, true);
  assert.equal(reloaded.apiKey, 'xdk_live_key_998877');

  // 4. Failed replace with wrong secret returns Bangla error & keeps existing connection working!
  await assert.rejects(
    () =>
      connectXadikConnectorViaWorker(
        WORKER,
        STORE_ID,
        { apiKey: 'xdk_live_new_key', secret: 'wrong_secret_value_12345' },
        'test-super-admin-token',
        fakeFetch
      ),
    /Secret মেলেনি/
  );
  const stillConnected = await fetchXadikConnectorStatus(
    WORKER,
    STORE_ID,
    'test-super-admin-token',
    fakeFetch
  );
  assert.equal(stillConnected.connected, true);
  assert.equal(stillConnected.apiKey, 'xdk_live_key_998877');

  // 5. Test connection succeeds
  const tested = await testXadikConnectorViaWorker(WORKER, STORE_ID, 'test-super-admin-token', fakeFetch);
  assert.equal(tested.ok, true);
  assert.equal(tested.latencyMs, 142);

  // 6. Disconnect clears server state
  await disconnectXadikConnectorViaWorker(WORKER, STORE_ID, 'test-super-admin-token', fakeFetch);
  const afterDisconnect = await fetchXadikConnectorStatus(
    WORKER,
    STORE_ID,
    'test-super-admin-token',
    fakeFetch
  );
  assert.equal(afterDisconnect.connected, false);
});

test('Prompt 45 Part A: Missing Worker endpoint (HTTP 404/501) surfaces honest Bangla error, never fakes connected', async () => {
  const fetch404: typeof fetch = async () => jsonResponse({ error: 'not_found' }, 404);
  await assert.rejects(
    () => fetchXadikConnectorStatus(WORKER, STORE_ID, 'token', fetch404),
    /এন্ডপয়েন্ট এখনো সক্রিয় নেই/
  );
});

test('Prompt 45 Part C: Format validation trims edge spaces with notice and rejects inner whitespace', () => {
  const keyWithSpaces = validateXadikApiKeyInput('  xdk_live_12345678  ');
  assert.equal(keyWithSpaces.isValidForSubmit, true);
  assert.equal(keyWithSpaces.trimmed, 'xdk_live_12345678');
  assert.equal(keyWithSpaces.hadEdgeSpaces, true);
  assert.ok(keyWithSpaces.noticeBn?.includes('ফাঁকা জায়গা'));

  const keyWithNewline = validateXadikApiKeyInput('xdk_live\n1234');
  assert.equal(keyWithNewline.isValidForSubmit, false);
  assert.ok(keyWithNewline.errorBn?.includes('ফাঁকা জায়গা'));

  const secretOk = validateXadikSecretInput('  xdk_sec_0123456789abcdef  ');
  assert.equal(secretOk.isValidForSubmit, true);
  assert.equal(secretOk.trimmed, 'xdk_sec_0123456789abcdef');
  assert.ok(secretOk.noticeBn?.includes('ফাঁকা জায়গা'));

  const emptySecret = validateXadikSecretInput('   ');
  assert.equal(emptySecret.isValidForSubmit, false);
  assert.ok(emptySecret.errorBn);
});

test('Prompt 45 Part B: Embed code inspection detects <script> tags, warns on plain text, and blocks unsafe script src', () => {
  const validScript = inspectChatWidgetEmbedCode(
    '  <script src="https://cdn.example.com/chat.js" async></script>  '
  );
  assert.equal(validScript.errorBn, null);
  assert.equal(validScript.warningBn, null);
  assert.equal(validScript.looksLikeEmbedCode, true);
  assert.equal(validScript.hadEdgeSpaces, true);
  assert.deepEqual(validScript.scriptSrcs, ['https://cdn.example.com/chat.js']);

  const plainText = inspectChatWidgetEmbedCode('Hello world this is not a widget tag');
  assert.equal(plainText.errorBn, null);
  assert.equal(plainText.looksLikeEmbedCode, false);
  assert.ok(plainText.warningBn?.includes('এটা embed code মনে হচ্ছে না'));

  const tooLong = inspectChatWidgetEmbedCode(`<script>${'a'.repeat(CHAT_WIDGET_MAX_CODE_LENGTH)}</script>`);
  assert.ok(tooLong.errorBn);

  assert.equal(isSafeEmbedScriptSrc('https://cdn.example.com/widget.js'), true);
  assert.equal(isSafeEmbedScriptSrc('javascript:alert(1)'), false);
  assert.equal(isSafeEmbedScriptSrc('data:text/javascript,alert(1)'), false);
  assert.equal(isSafeEmbedScriptSrc('vbscript:msgbox(1)'), false);
});

test('Prompt 45 Independence Matrix: Chat Widget works strictly independently of XADIK billing connector and NEVER loads in /admin or dashboard', () => {
  // 1. Never saved yet (chatWidget: null) -> runs unified built-in PayVerify সহায়ক widget (synced with editor default)
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: null,
      isPublicPage: true,
      isPaymentPage: false,
      isDashboardOrAdmin: false,
    }),
    { mode: 'builtin_default' }
  );

  // 1b. Explicitly saved built-in PayVerify সহায়ক (xadik with empty embedCode) -> runs unified built-in widget
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: { provider: 'xadik', embedCode: '', updatedAtMs: 1_764_380_000_000 },
      isPublicPage: true,
      isPaymentPage: false,
      isDashboardOrAdmin: false,
    }),
    { mode: 'builtin_default' }
  );

  // 2. Widget OFF ('none') -> OFF everywhere, completely unaffected even if XADIK billing is connected
  const offConfig = { provider: 'none' as const, embedCode: '', updatedAtMs: 1_764_380_000_000 };
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: offConfig,
      isPublicPage: true,
      isPaymentPage: false,
      isDashboardOrAdmin: false,
    }),
    { mode: 'off' }
  );
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: offConfig,
      isPublicPage: false,
      isPaymentPage: true,
      isDashboardOrAdmin: false,
    }),
    { mode: 'off' }
  );

  // 3. Another provider ('custom') -> loads on public landing AND payment pages, NEVER inside /admin or merchant dashboard
  const customConfig = {
    provider: 'custom' as const,
    embedCode: '<script src="https://embed.tawk.to/demo/default" async></script>',
    updatedAtMs: 1_764_380_000_000,
  };
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: customConfig,
      isPublicPage: true,
      isPaymentPage: false,
      isDashboardOrAdmin: false,
    }),
    {
      mode: 'custom_embed',
      provider: 'custom',
      embedCode: '<script src="https://embed.tawk.to/demo/default" async></script>',
    }
  );
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: customConfig,
      isPublicPage: false,
      isPaymentPage: true,
      isDashboardOrAdmin: false,
    }),
    {
      mode: 'custom_embed',
      provider: 'custom',
      embedCode: '<script src="https://embed.tawk.to/demo/default" async></script>',
    }
  );
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: customConfig,
      isPublicPage: false,
      isPaymentPage: false,
      isDashboardOrAdmin: true,
    }),
    { mode: 'off' }
  );

  // 4. Platform config mapper preserves chatWidget round-trip without touching subscriptionStoreId
  const mapped = mapPlatformConfig({
    subscriptionStoreId: STORE_ID,
    chatWidget: customConfig,
  });
  assert.equal(mapped.subscriptionStoreId, STORE_ID);
  assert.equal(mapped.chatWidget?.provider, 'custom');
  assert.equal(mapped.chatWidget?.embedCode, customConfig.embedCode);
});
