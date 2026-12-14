/**
 * Activity & audit log sanitizer (Prompt 63 — Security & Hygiene).
 *
 * Guarantees that:
 * 1. NO full API key, API secret, webhook secret, store key, or bearer token is EVER
 *    written to or displayed from `payActivity` (always masked as `prefix••••last4`).
 * 2. Bare internal document IDs (e.g., `store_...`, `cred_...`, 20+ char Firestore auto-IDs)
 *    are replaced with readable Bangla labels in `note` text.
 * 3. Sanitization is strictly idempotent so already-masked values stay untouched.
 */

const KNOWN_PREFIX_SECRET_RE =
  /\b(pvk_|pvs_|whsec_|pv_live_|pv_sec_|pv_test_|sk_live_|sk_test_|pk_live_|pk_test_)([A-Za-z0-9_-]{8,})\b/g;

const LABELED_LONG_SECRET_RE =
  /\b((?:x-store-key|x-device-key|store[_ -]?key|device[_ -]?key|api[_ -]?key|api[_ -]?secret|webhook[_ -]?secret|secret|token)\s*[:=]\s*)([A-Za-z0-9._-]{16,})\b/gi;

const BEARER_TOKEN_RE = /\b(Bearer\s+)([A-Za-z0-9._-]{16,})\b/gi;

const BARE_INTERNAL_DOC_ID_RE =
  /^(?:store|cred|sess|act|plan|addon|coup|chg|dev|sms|staff|role|note|login|sub|order)_[A-Za-z0-9_-]{4,}$/i;

const BARE_FIRESTORE_UID_RE = /^(?=[A-Za-z0-9_-]{20,40}$)(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_-]+$/;

const EMBEDDED_INTERNAL_DOC_ID_RE =
  /\b(?:store|cred|sess|act|plan|addon|coup|chg|dev|sms|staff|role|note|login)_[A-Za-z0-9_-]{6,}\b/gi;

export function maskSecretToken(rawToken: string): string {
  const token = String(rawToken || '').trim();
  if (!token) return '';
  if (token.includes('••••')) return token;

  const prefixMatch = token.match(
    /^(pvk_|pvs_|whsec_|pv_live_|pv_sec_|pv_test_|sk_live_|sk_test_|pk_live_|pk_test_)/
  );
  if (prefixMatch) {
    const prefix = prefixMatch[1];
    const body = token.slice(prefix.length);
    const tail = body.length >= 4 ? body.slice(-4) : body;
    return `${prefix}••••${tail}`;
  }

  if (token.length <= 6) {
    return '••••';
  }
  return `••••${token.slice(-4)}`;
}

export function sanitizeActivityText(raw: string): string {
  const input = String(raw || '');
  if (!input) return '';

  let out = input.replace(KNOWN_PREFIX_SECRET_RE, (full, prefix: string, body: string) => {
    if (body.includes('••••')) return full;
    const tail = body.length >= 4 ? body.slice(-4) : body;
    return `${prefix}••••${tail}`;
  });

  out = out.replace(BEARER_TOKEN_RE, (_full, lead: string, token: string) => {
    return `${lead}${maskSecretToken(token)}`;
  });

  out = out.replace(LABELED_LONG_SECRET_RE, (full, lead: string, token: string) => {
    if (token.includes('••••')) return full;
    return `${lead}${maskSecretToken(token)}`;
  });

  return out;
}

function fallbackNoteForContext(context?: {
  action?: string;
  targetType?: string;
  detail?: string;
}): string {
  const action = String(context?.action || '').toLowerCase();
  const detail = String(context?.detail || '').toLowerCase();
  const targetType = String(context?.targetType || '').toLowerCase();

  if (
    action.includes('revoke') ||
    detail.includes('revok') ||
    detail.includes('বাতিল')
  ) {
    return 'API Credential বাতিল করা হয়েছে';
  }
  if (
    action.includes('issue') ||
    action.includes('credential') ||
    detail.includes('credential')
  ) {
    return 'API Credential আপডেট';
  }
  if (action.includes('rotate') || detail.includes('store key')) {
    return 'স্টোর API কী পরিবর্তন';
  }
  if (action.includes('webhook') || detail.includes('webhook')) {
    return 'Webhook সেটিংস আপডেট';
  }
  if (targetType === 'store') {
    return 'স্টোর অ্যাকশন';
  }
  if (targetType === 'plan') {
    return 'প্ল্যান আপডেট';
  }
  return 'সিস্টেম কার্যক্রম';
}

export function isBareInternalDocId(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return BARE_INTERNAL_DOC_ID_RE.test(trimmed) || BARE_FIRESTORE_UID_RE.test(trimmed);
}

export function sanitizeActivityNote(
  rawNote: string,
  context?: { action?: string; targetType?: string; detail?: string }
): string {
  const masked = sanitizeActivityText(rawNote).trim();
  if (!masked) {
    return fallbackNoteForContext(context);
  }
  if (isBareInternalDocId(masked)) {
    return fallbackNoteForContext(context);
  }

  // Strip embedded bare internal IDs like "(store_abc123...)" or "storeId: store_abc123..."
  const stripped = masked
    .replace(/\(\s*(?:store|cred|sess|act|plan|addon|coup|chg|dev|sms|staff|role|note|login)_[A-Za-z0-9_-]{6,}\s*\)/gi, '')
    .replace(EMBEDDED_INTERNAL_DOC_ID_RE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,:;—–-]+|[\s,:;—–-]+$/g, '')
    .trim();

  if (!stripped) {
    return fallbackNoteForContext(context);
  }
  return stripped.slice(0, 300);
}

export function sanitizeActivityRecord<
  T extends { detail: string; note: string; action?: string; targetType?: string },
>(entry: T): T {
  const cleanDetail = sanitizeActivityText(entry.detail).slice(0, 400);
  const cleanNote = sanitizeActivityNote(entry.note, {
    action: entry.action,
    targetType: entry.targetType,
    detail: cleanDetail,
  });
  if (cleanDetail === entry.detail && cleanNote === entry.note) {
    return entry;
  }
  return {
    ...entry,
    detail: cleanDetail,
    note: cleanNote,
  };
}

export function activityNeedsScrubbing(raw: {
  detail?: unknown;
  note?: unknown;
  action?: unknown;
  targetType?: unknown;
}): boolean {
  const rawDetail = typeof raw.detail === 'string' ? raw.detail : '';
  const rawNote = typeof raw.note === 'string' ? raw.note : '';
  const cleanDetail = sanitizeActivityText(rawDetail).slice(0, 400);
  const cleanNote = sanitizeActivityNote(rawNote, {
    action: typeof raw.action === 'string' ? raw.action : undefined,
    targetType: typeof raw.targetType === 'string' ? raw.targetType : undefined,
    detail: cleanDetail,
  });
  return cleanDetail !== rawDetail || cleanNote !== rawNote;
}
