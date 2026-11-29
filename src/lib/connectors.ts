/**
 * Pure helpers for Super Admin Connectors (Part A & Part C of Prompt 45).
 * Strictly handles billing connector validation, masked secret rendering,
 * and reliable in-UI copy/paste affordances. Never stores secrets locally.
 */

export const DEFAULT_PAYVERIFY_WORKER_BASE_URL =
  'https://pay-verify.sadikulislam45974.workers.dev' as const;

export interface CredentialFieldValidation {
  trimmed: string;
  hadEdgeSpaces: boolean;
  isEmpty: boolean;
  hasInnerWhitespace: boolean;
  errorBn: string | null;
  noticeBn: string | null;
  warningBn: string | null;
  isValidForSubmit: boolean;
}

/**
 * Instant format check for pasted XADIK-issued API Key before save.
 * Trims edge spaces with an explicit Bangla note; blocks only empty or whitespace-broken values.
 */
export function validateXadikApiKeyInput(raw: string): CredentialFieldValidation {
  const value = String(raw ?? '');
  const trimmed = value.trim();
  const hadEdgeSpaces = value.length > 0 && value !== trimmed;
  const isEmpty = trimmed.length === 0;
  const hasInnerWhitespace = /\s/.test(trimmed);

  let errorBn: string | null = null;
  let noticeBn: string | null = null;
  let warningBn: string | null = null;

  if (isEmpty) {
    errorBn = 'API Key ঘরটি খালি রাখা যাবে না।';
  } else if (hasInnerWhitespace) {
    errorBn = 'API Key-এর ভেতরে ফাঁকা জায়গা বা নতুন লাইন থাকতে পারবে না।';
  } else {
    if (hadEdgeSpaces) {
      noticeBn = 'দুই পাশের বাড়তি ফাঁকা জায়গা স্বয়ংক্রিয়ভাবে বাদ দেওয়া হবে।';
    }
    if (trimmed.length < 8) {
      warningBn = 'API Key-টি বেশ ছোট মনে হচ্ছে — পুরো Key কপি হয়েছে কিনা যাচাই করুন।';
    } else if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
      warningBn = 'API Key-তে অপ্রত্যাশিত চিহ্ন রয়েছে — কপি করার সময় কোনো বাড়তি লেখা এসেছে কিনা দেখুন।';
    }
  }

  return {
    trimmed,
    hadEdgeSpaces,
    isEmpty,
    hasInnerWhitespace,
    errorBn,
    noticeBn,
    warningBn,
    isValidForSubmit: !isEmpty && !hasInnerWhitespace,
  };
}

/**
 * Instant format check for pasted XADIK-issued Secret before save.
 * Never logs or persists the secret.
 */
export function validateXadikSecretInput(raw: string): CredentialFieldValidation {
  const value = String(raw ?? '');
  const trimmed = value.trim();
  const hadEdgeSpaces = value.length > 0 && value !== trimmed;
  const isEmpty = trimmed.length === 0;
  const hasInnerWhitespace = /\s/.test(trimmed);

  let errorBn: string | null = null;
  let noticeBn: string | null = null;
  let warningBn: string | null = null;

  if (isEmpty) {
    errorBn = 'Secret ঘরটি খালি রাখা যাবে না।';
  } else if (hasInnerWhitespace) {
    errorBn = 'Secret-এর ভেতরে ফাঁকা জায়গা বা নতুন লাইন থাকতে পারবে না।';
  } else {
    if (hadEdgeSpaces) {
      noticeBn = 'দুই পাশের বাড়তি ফাঁকা জায়গা স্বয়ংক্রিয়ভাবে বাদ দেওয়া হবে।';
    }
    if (trimmed.length < 12) {
      warningBn = 'Secret-টি অসম্পূর্ণ মনে হচ্ছে — XADIK AI-এর Copy বাটন দিয়ে পুরোটা কপি করুন।';
    }
  }

  return {
    trimmed,
    hadEdgeSpaces,
    isEmpty,
    hasInnerWhitespace,
    errorBn,
    noticeBn,
    warningBn,
    isValidForSubmit: !isEmpty && !hasInnerWhitespace,
  };
}

/**
 * Formats the LOCKED / MASKED XADIK Secret returned by GET /store/:id/xadik-connector.
 * Only shows first/last few characters as provided by the Worker — never a full secret.
 */
export function formatMaskedXadikSecret(info: {
  secretMasked?: string | null;
  secretHead?: string | null;
  secretTail?: string | null;
}): string {
  const masked = (info.secretMasked || '').trim();
  if (masked && (masked.includes('•') || masked.includes('*'))) {
    return masked;
  }
  const head = (info.secretHead || '').trim().slice(0, 6);
  const tail = (info.secretTail || '').trim().slice(-6);
  if (head && tail) {
    return `${head}••••••••••••${tail}`;
  }
  if (tail) {
    return `••••••••••••••••${tail}`;
  }
  if (head) {
    return `${head}••••••••••••••••`;
  }
  return '••••••••••••••••••••••••';
}

/**
 * Reliable copy helper with iframe-safe textarea fallback.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for sandboxed iframes
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Best-effort clipboard read helper for in-UI Paste buttons.
 * Returns { ok: true, text } when browser allows it, or { ok: false } so UI can focus the field cleanly.
 */
export async function readTextFromClipboard(): Promise<
  { ok: true; text: string } | { ok: false }
> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return { ok: false };
  }
  try {
    const text = await navigator.clipboard.readText();
    return { ok: true, text };
  } catch {
    return { ok: false };
  }
}
