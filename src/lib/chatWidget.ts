import type { ChatWidgetConfig, ChatWidgetProvider } from '../types/payment';

/**
 * Pure logic for Site-Wide Public Chat Widget (Prompt 45 Part B + Prompt 46 unified widget).
 * Strictly independent of the XADIK AI Billing Connector (Part A).
 */

export const CHAT_WIDGET_MAX_CODE_LENGTH = 12_000;

export const CHAT_WIDGET_PROVIDER_LABELS_BN: Record<ChatWidgetProvider, string> = {
  none: 'কোনোটিই নয় (বন্ধ)',
  xadik: 'PayVerify সহায়ক (বিল্ট-ইন)',
  custom: 'অন্য সার্ভিস (নিজের embed code)',
};

export interface EmbedCodeInspection {
  trimmed: string;
  hadEdgeSpaces: boolean;
  isEmpty: boolean;
  tooLong: boolean;
  hasScriptTag: boolean;
  hasWidgetTag: boolean;
  looksLikeEmbedCode: boolean;
  scriptSrcs: string[];
  errorBn: string | null;
  noticeBn: string | null;
  warningBn: string | null;
}

/**
 * Inspects a pasted embed snippet before save:
 * - Trims leading/trailing whitespace with a Bangla note.
 * - Enforces max length matching Firestore security rules (12,000 chars).
 * - Checks for <script or widget/iframe/custom-element tags; if none found,
 *   warns "এটা embed code মনে হচ্ছে না" while still letting Super Admin decide.
 */
export function inspectChatWidgetEmbedCode(raw: string): EmbedCodeInspection {
  const value = String(raw ?? '');
  const trimmed = value.trim();
  const hadEdgeSpaces = value.length > 0 && value !== trimmed;
  const isEmpty = trimmed.length === 0;
  const tooLong = trimmed.length > CHAT_WIDGET_MAX_CODE_LENGTH;

  const hasScriptTag = /<script\b[^>]*>/i.test(trimmed);
  const hasIframeTag = /<iframe\b[^>]*>/i.test(trimmed);
  const hasCustomElementTag = /<[a-z][a-z0-9]*-[a-z0-9-]+\b[^>]*>/i.test(trimmed);
  const hasWidgetKeywordTag = /<[a-z][a-z0-9]*\b[^>]*(?:widget|chat|bot|embed)[^>]*>/i.test(trimmed);
  const hasWidgetTag = hasIframeTag || hasCustomElementTag || hasWidgetKeywordTag;
  const looksLikeEmbedCode = hasScriptTag || hasWidgetTag;

  const scriptSrcs: string[] = [];
  const srcRegex = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  let m: RegExpExecArray | null = null;
  while ((m = srcRegex.exec(trimmed)) !== null) {
    const found = (m[1] || m[2] || m[3] || '').trim();
    if (found) scriptSrcs.push(found);
  }

  let errorBn: string | null = null;
  let noticeBn: string | null = null;
  let warningBn: string | null = null;

  if (isEmpty) {
    errorBn = 'Embed code খালি রাখা যাবে না।';
  } else if (tooLong) {
    errorBn = `Embed code সর্বোচ্চ ${CHAT_WIDGET_MAX_CODE_LENGTH.toLocaleString('bn-BD')} অক্ষরের মধ্যে হতে হবে।`;
  } else {
    if (hadEdgeSpaces) {
      noticeBn = 'দুই পাশের বাড়তি ফাঁকা জায়গা স্বয়ংক্রিয়ভাবে বাদ দেওয়া হবে।';
    }
    if (!looksLikeEmbedCode) {
      warningBn = 'এটা embed code মনে হচ্ছে না — এতে কোনো <script> বা widget ট্যাগ পাওয়া যায়নি। তবুও সংরক্ষণ করতে চাইলে নিচে নিশ্চিত করুন।';
    }
  }

  return {
    trimmed,
    hadEdgeSpaces,
    isEmpty,
    tooLong,
    hasScriptTag,
    hasWidgetTag,
    looksLikeEmbedCode,
    scriptSrcs,
    errorBn,
    noticeBn,
    warningBn,
  };
}

export type PublicChatWidgetRenderState =
  | { mode: 'builtin_default' }
  | { mode: 'off' }
  | { mode: 'custom_embed'; provider: 'xadik' | 'custom'; embedCode: string };

/**
 * Resolves what chat widget should render on the current screen.
 * Strictly synchronized with what Super Admin selects in the Chat Widget editor:
 * 1. If chatWidget === null -> built-in PayVerify সহায়ক widget runs on public pages (matching editor's default 'xadik').
 * 2. If chatWidget.provider === 'none' -> completely OFF everywhere ('off').
 * 3. Never injects third-party custom script embeds inside /admin or merchant dashboards.
 * 4. If chatWidget.provider === 'xadik' with empty embedCode -> uses unified built-in PayVerify সহায়ক widget ('builtin_default').
 * 5. If chatWidget.provider is 'xadik' or 'custom' with non-empty embedCode -> injects ONLY that custom embed on public/payment pages (never 2 overlapping widgets).
 */
export function resolvePublicChatWidgetRenderState(params: {
  chatWidget: ChatWidgetConfig | null | undefined;
  isPublicPage: boolean;
  isPaymentPage: boolean;
  isDashboardOrAdmin: boolean;
}): PublicChatWidgetRenderState {
  const cfg = params.chatWidget;
  if (!cfg) {
    return { mode: 'builtin_default' };
  }

  if (cfg.provider === 'none') {
    return { mode: 'off' };
  }

  // Never inject custom script embeds into /admin or authenticated merchant dashboards
  if (params.isDashboardOrAdmin) {
    return { mode: 'off' };
  }

  const trimmed = cfg.embedCode.trim();
  if (!trimmed) {
    // Built-in PayVerify সহায়ক works cleanly out of the box when 'xadik' is chosen with no custom script
    return cfg.provider === 'xadik' ? { mode: 'builtin_default' } : { mode: 'off' };
  }

  if (params.isPublicPage || params.isPaymentPage) {
    return {
      mode: 'custom_embed',
      provider: cfg.provider,
      embedCode: trimmed,
    };
  }

  return { mode: 'off' };
}

/**
 * Checks whether a script src URL in a Super Admin embed snippet uses an allowed scheme.
 * Blocks javascript: and data: script URLs while allowing https:, http:, or protocol-relative/relative paths.
 */
export function isSafeEmbedScriptSrc(rawSrc: string): boolean {
  const trimmed = String(rawSrc || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return false;
  }
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('//') ||
    lower.startsWith('/')
  );
}
