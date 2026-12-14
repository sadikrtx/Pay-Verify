import type { PayActivityDoc, PayStoreDoc } from '../types/payment';

export function formatMaskedWebhookSecret(tail?: string | null): string {
  const cleanTail = (tail || '').trim();
  if (cleanTail.length > 0) {
    return `whsec_••••••••••••••••••••${cleanTail.slice(-4)}`;
  }
  return 'whsec_••••••••••••••••••••••••';
}

export function formatMaskedStoreKeyHash(
  store: Pick<PayStoreDoc, 'storeKeyLegacy' | 'storeKeyHash'>
): string {
  if (store.storeKeyLegacy) {
    return 'পূর্ববর্তী স্টোর কী সক্রিয় রয়েছে (কোনো পরিবর্তন ছাড়াই চলবে)';
  }
  const hash = (store.storeKeyHash || '').trim();
  if (hash.length >= 12) {
    return `কী হ্যাশ: ${hash.slice(0, 8)}••••••••••••${hash.slice(-4)}`;
  }
  if (hash.length > 0) {
    return `কী হ্যাশ: ${hash.slice(0, 4)}••••••••••••`;
  }
  return 'স্টোর API কী সংরক্ষিত আছে';
}

export function resolveStoreKeyCreatedAtMs(
  storeKeyCreatedAtMs?: number | null
): number | null {
  return typeof storeKeyCreatedAtMs === 'number' && Number.isFinite(storeKeyCreatedAtMs)
    ? storeKeyCreatedAtMs
    : null;
}

export function formatStoreKeyCreatedAtLine(
  storeKeyCreatedAtMs: number | null | undefined,
  formatFn: (ms: number) => string
): string | null {
  const resolved = resolveStoreKeyCreatedAtMs(storeKeyCreatedAtMs);
  if (resolved === null) return null;
  return `তৈরি হয়েছে: ${formatFn(resolved)}`;
}

/**
 * Formats a webhook destination URL strictly as `host + path` (stripping query params,
 * fragments, and userinfo so no secrets can ever leak into UI or logs).
 */
export function formatWebhookDestinationHostPath(rawUrl?: string | null): string | null {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return null;

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (!parsed.host) return null;
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/';
    return `${parsed.host}${path}`;
  } catch {
    // Strip any query string / hash / credentials if fallback parsing is needed
    const noCreds = trimmed.replace(/^https?:\/\//i, '').replace(/^[^/@]+@/, '');
    const stripped = noCreds.split(/[?#]/)[0]?.trim() || '';
    return stripped || null;
  }
}

export interface WebhookCardSummaryState {
  status: 'configured' | 'unset_with_history' | 'never_configured';
  hasSavedUrl: boolean;
  hasSavedSecret: boolean;
  hasSavedWebhook: boolean;
  attemptedDestination: string | null;
  unsetStatusLineBn: string;
}

/**
 * Prompt 62 Defect 1: Single source of truth for Webhook card state and its last-delivery log.
 * Never claims "এখনো কোনো Webhook সেট করা হয়নি" when delivery attempts exist on the same store record.
 */
export function resolveWebhookCardSummaryState(
  store: Pick<PayStoreDoc, 'webhookUrl' | 'webhookSecretSet' | 'lastWebhook'>
): WebhookCardSummaryState {
  const hasSavedUrl = Boolean(store.webhookUrl && store.webhookUrl.trim().length > 0);
  const hasSavedSecret = Boolean(store.webhookSecretSet);
  const hasSavedWebhook = hasSavedUrl || hasSavedSecret;
  const last = store.lastWebhook;

  const rawAttemptedUrl =
    last?.url ?? last?.targetUrl ?? last?.destination ?? (hasSavedUrl ? store.webhookUrl : null);
  const attemptedDestination = formatWebhookDestinationHostPath(rawAttemptedUrl);

  if (hasSavedWebhook) {
    return {
      status: 'configured',
      hasSavedUrl,
      hasSavedSecret,
      hasSavedWebhook: true,
      attemptedDestination,
      unsetStatusLineBn: '',
    };
  }

  if (last) {
    return {
      status: 'unset_with_history',
      hasSavedUrl: false,
      hasSavedSecret: false,
      hasSavedWebhook: false,
      attemptedDestination,
      unsetStatusLineBn: last.ok
        ? 'বর্তমানে Webhook সেট নেই — আগের ঠিকানায় শেষ চেষ্টা সফল হয়েছিল।'
        : 'বর্তমানে Webhook সেট নেই — আগের ঠিকানায় শেষ চেষ্টা ব্যর্থ হয়েছিল।',
    };
  }

  return {
    status: 'never_configured',
    hasSavedUrl: false,
    hasSavedSecret: false,
    hasSavedWebhook: false,
    attemptedDestination: null,
    unsetStatusLineBn: 'এই স্টোরে এখনো কোনো Webhook সেট করা হয়নি।',
  };
}

/**
 * Prompt 62 Defect 2: Always resolves a real creation timestamp for a store's API key:
 * 1. Explicit `store.storeKeyCreatedAtMs` when recorded.
 * 2. Earliest matching store-key rotation/creation audit entry for `store.id`.
 * 3. Store's own `createdAtMs` (when the store and its initial API key were created).
 */
export function resolveEffectiveStoreKeyCreatedAtMs(
  store: Pick<PayStoreDoc, 'id' | 'storeKeyCreatedAtMs' | 'createdAtMs'>,
  activities?: ReadonlyArray<
    Pick<PayActivityDoc, 'targetId' | 'targetType' | 'action' | 'detail' | 'note' | 'createdAtMs'>
  >
): number | null {
  const explicit = resolveStoreKeyCreatedAtMs(store.storeKeyCreatedAtMs);
  if (explicit !== null && explicit > 0) {
    return explicit;
  }

  if (activities && activities.length > 0) {
    let earliestMatch: number | null = null;
    for (const act of activities) {
      if (act.targetId !== store.id) continue;
      const haystack = `${act.action || ''} ${act.detail || ''} ${act.note || ''}`.toLowerCase();
      const isStoreKeyEvent =
        haystack.includes('store_key') ||
        haystack.includes('rotate_store_key') ||
        haystack.includes('x-store-key') ||
        haystack.includes('স্টোর কী') ||
        haystack.includes('স্টোর api কী');
      if (!isStoreKeyEvent) continue;
      if (typeof act.createdAtMs === 'number' && Number.isFinite(act.createdAtMs) && act.createdAtMs > 0) {
        if (earliestMatch === null || act.createdAtMs < earliestMatch) {
          earliestMatch = act.createdAtMs;
        }
      }
    }
    if (earliestMatch !== null) {
      return earliestMatch;
    }
  }

  if (typeof store.createdAtMs === 'number' && Number.isFinite(store.createdAtMs) && store.createdAtMs > 0) {
    return store.createdAtMs;
  }

  return null;
}


