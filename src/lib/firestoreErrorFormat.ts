export const DEFAULT_PERMISSION_DENIED_BN =
  'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন — এই স্টোরটি পরিবর্তন করার অনুমতি যাচাই করা যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।';

export const DEFAULT_CREATE_PERMISSION_DENIED_BN =
  'নতুন স্টোর তৈরি করা যায়নি, আবার চেষ্টা করুন — স্টোর তৈরির অনুমতি যাচাই করা যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।';

export const DEFAULT_DELETE_PERMISSION_DENIED_BN =
  'স্টোরটি মুছে ফেলা যায়নি, আবার চেষ্টা করুন — এটি মুছে ফেলার অনুমতি যাচাই করা যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।';

export type FirestoreErrorOperation = 'create' | 'update' | 'delete' | 'write' | 'get' | 'list';

export const DEFAULT_GENERIC_ERROR_BN =
  'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।';

function looksLikeRawJson(text: string): boolean {
  const trimmed = text.trim();
  return (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  );
}

function hasBanglaScript(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

function extractInnerErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (looksLikeRawJson(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; message?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Malformed JSON — fall through to keyword/fallback matching
    }
  }
  return trimmed;
}

/**
 * Converts any Firestore/Firebase/network/JSON error into a clean, user-facing Bangla message.
 * Guarantees raw JSON payloads (e.g. `{"error":"Missing or insufficient permissions.","authInfo":...}`)
 * or English technical traces are NEVER rendered directly to the user.
 */
export function formatFirestoreErrorMessageBn(
  error: unknown,
  fallbackBn: string = DEFAULT_GENERIC_ERROR_BN,
  operationType?: FirestoreErrorOperation
): string {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
          ? String((error as { message: string }).message)
          : '';

  const errorCode =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? String((error as { code: string }).code).toLowerCase()
      : '';

  const unwrapped = extractInnerErrorMessage(rawMessage);
  const lower = `${errorCode} ${unwrapped}`.toLowerCase();

  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('insufficient permissions')
  ) {
    if (operationType === 'create') {
      return DEFAULT_CREATE_PERMISSION_DENIED_BN;
    }
    if (operationType === 'delete') {
      return DEFAULT_DELETE_PERMISSION_DENIED_BN;
    }
    return DEFAULT_PERMISSION_DENIED_BN;
  }

  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'আজকের ডেটাবেস কোটা শেষ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }

  if (
    lower.includes('unauthenticated') ||
    lower.includes('auth/user-token-expired') ||
    lower.includes('auth/invalid-user-token')
  ) {
    return 'আপনার সেশন শেষ হয়ে গেছে। অনুগ্রহ করে পুনরায় সাইন ইন করুন।';
  }

  if (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('network-request-failed') ||
    lower.includes('failed to fetch')
  ) {
    return 'ইন্টারনেট সংযোগে সমস্যা হয়েছে। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
  }

  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return 'সংশ্লিষ্ট স্টোর বা তথ্যটি খুঁজে পাওয়া যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।';
  }

  // Already a clean Bangla message written by our own validation/app logic
  if (unwrapped && !looksLikeRawJson(unwrapped) && hasBanglaScript(unwrapped)) {
    return unwrapped;
  }

  return fallbackBn;
}
