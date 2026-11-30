import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHAT_WIDGET_MAX_CODE_LENGTH,
  inspectChatWidgetEmbedCode,
  isSafeEmbedScriptSrc,
  resolvePublicChatWidgetRenderState,
} from './chatWidget';
import { mapPlatformConfig } from './storeMappers';

const STORE_ID = 'store_7309e1f070e238f24ff2';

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

test('Prompt 45 Independence Matrix: Chat Widget works strictly independently and NEVER loads in /admin or dashboard', () => {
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

  // 1b. Explicitly saved built-in PayVerify সহায়ক (with empty embedCode) -> runs unified built-in widget
  assert.deepEqual(
    resolvePublicChatWidgetRenderState({
      chatWidget: { provider: 'xadik', embedCode: '', updatedAtMs: 1_764_380_000_000 },
      isPublicPage: true,
      isPaymentPage: false,
      isDashboardOrAdmin: false,
    }),
    { mode: 'builtin_default' }
  );

  // 2. Widget OFF ('none') -> OFF everywhere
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

  // 4. Platform config mapper preserves chatWidget round-trip and enforces permanent platform subscriptionStoreId
  const mapped = mapPlatformConfig({
    subscriptionStoreId: STORE_ID,
    chatWidget: customConfig,
  });
  assert.equal(mapped.subscriptionStoreId, 'store_platform_subscription');
  assert.equal(mapped.chatWidget?.provider, 'custom');
  assert.equal(mapped.chatWidget?.embedCode, customConfig.embedCode);
});
