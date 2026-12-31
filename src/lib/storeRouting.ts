import type { PayStoreDoc } from '../types/payment';
import {
  isExplicitStoreSettingsTab,
  type StoreSettingsTab,
} from './storeSettingsTabs';

export const SELECTED_STORE_STORAGE_KEY = 'payverify.selectedStoreId';
export const ALL_STORES_SWITCHER_VALUE = '__all__';

export type MerchantSection =
  | 'overview'
  | 'sessions'
  | 'unmatched_sms'
  | 'sms'
  | 'payment_page'
  | 'store_settings'
  | 'my_stores'
  | 'device'
  | 'api_docs'
  | 'changelog'
  | 'account';

export const MERCHANT_SECTION_TO_SLUG: Record<MerchantSection, string> = {
  overview: 'overview',
  sessions: 'sessions',
  unmatched_sms: 'unmatched-sms',
  sms: 'sms-log',
  payment_page: 'payment-page',
  store_settings: 'store-settings',
  my_stores: 'my-stores',
  device: 'device',
  api_docs: 'api-docs',
  changelog: 'changelog',
  account: 'account',
};

const SLUG_OR_ALIAS_TO_SECTION: Record<string, MerchantSection> = {
  overview: 'overview',
  sessions: 'sessions',
  'unmatched-sms': 'unmatched_sms',
  unmatched_sms: 'unmatched_sms',
  'sms-log': 'sms',
  sms_log: 'sms',
  sms: 'sms',
  'payment-page': 'payment_page',
  payment_page: 'payment_page',
  'store-settings': 'store_settings',
  store_settings: 'store_settings',
  'my-stores': 'my_stores',
  my_stores: 'my_stores',
  device: 'device',
  'api-docs': 'api_docs',
  api_docs: 'api_docs',
  changelog: 'changelog',
  account: 'account',
};

export interface StoreSlugSource {
  id: string;
  name: string;
  nameEn?: string;
}

export interface ParsedMerchantRouteUrl {
  kind: 'store_route' | 'all_stores_overview' | 'legacy_query' | 'default';
  storeSlug: string | null;
  section: MerchantSection;
  settingsTab: StoreSettingsTab | null;
  isLegacyQuery: boolean;
}

export interface ResolvedStoreSelection {
  mode: 'store' | 'all_stores' | 'none';
  selectedStoreId: string | null;
  section: MerchantSection;
  settingsTab: StoreSettingsTab | null;
  shouldClearSavedStorage: boolean;
}

export function parseMerchantSectionSlug(raw: string | null | undefined): MerchantSection | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  return SLUG_OR_ALIAS_TO_SECTION[normalized] ?? null;
}

function sanitizeAsciiSlug(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function deriveShortStoreIdSuffix(storeId: string, length = 4): string {
  const cleaned = storeId
    .toLowerCase()
    .replace(/^store[_-]?/, '')
    .replace(/[^a-z0-9]/g, '');
  if (!cleaned) return 'st';
  return cleaned.slice(-length);
}

/**
 * Derives a deterministic, client-side slug map for all accessible stores.
 * - Derived from store name: lowercase, spaces -> "-", English letters/numbers only.
 * - Falls back to `nameEn` or `store-{shortId}` when the name has no ASCII alphanumerics.
 * - When two or more stores share the same base slug, appends a short suffix from the store id.
 * - Never writes anything to Firestore.
 */
export function buildStoreSlugMap(
  stores: ReadonlyArray<StoreSlugSource>
): Map<string, string> {
  const baseById = new Map<string, string>();
  const baseCounts = new Map<string, number>();

  for (const store of stores) {
    const fromName = sanitizeAsciiSlug(store.name);
    const fromNameEn = fromName ? '' : sanitizeAsciiSlug(store.nameEn);
    const base = fromName || fromNameEn || `store-${deriveShortStoreIdSuffix(store.id, 6)}`;
    baseById.set(store.id, base);
    baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
  }

  const slugMap = new Map<string, string>();
  const usedSlugs = new Set<string>();

  for (const store of stores) {
    const base = baseById.get(store.id) || `store-${deriveShortStoreIdSuffix(store.id, 6)}`;
    const hasCollision = (baseCounts.get(base) || 0) > 1;
    let candidate = hasCollision ? `${base}-${deriveShortStoreIdSuffix(store.id, 4)}` : base;

    if (usedSlugs.has(candidate)) {
      candidate = `${base}-${deriveShortStoreIdSuffix(store.id, 6)}`;
    }
    if (usedSlugs.has(candidate)) {
      const fullIdToken = store.id.toLowerCase().replace(/[^a-z0-9]/g, '') || 'id';
      candidate = `${base}-${fullIdToken}`;
    }

    usedSlugs.add(candidate);
    slugMap.set(store.id, candidate);
  }

  return slugMap;
}

export function getStoreSlug(
  storeId: string,
  stores: ReadonlyArray<StoreSlugSource>
): string {
  const map = buildStoreSlugMap(stores);
  const found = map.get(storeId);
  if (found) return found;
  return `store-${deriveShortStoreIdSuffix(storeId, 6)}`;
}

export function findStoreBySlug<T extends StoreSlugSource>(
  slug: string | null | undefined,
  stores: ReadonlyArray<T>
): T | null {
  const normalized = (slug || '').trim().toLowerCase();
  if (!normalized) return null;
  const map = buildStoreSlugMap(stores);
  for (const store of stores) {
    if (map.get(store.id) === normalized) {
      return store;
    }
  }
  return null;
}

export function isMerchantPrettyPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return (
    clean === '/store' ||
    clean.startsWith('/store/') ||
    clean === '/stores' ||
    clean.startsWith('/stores/')
  );
}

export function parseMerchantRouteUrl(
  pathname: string,
  search: string
): ParsedMerchantRouteUrl {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const rawTab = params.get('tab');
  const explicitSettingsTab: StoreSettingsTab | null = isExplicitStoreSettingsTab(rawTab)
    ? (rawTab.trim().toLowerCase() as StoreSettingsTab)
    : null;

  if (cleanPath === '/stores' || cleanPath.startsWith('/stores/')) {
    const allStoresMatch = cleanPath.match(/^\/stores(?:\/([^/]+))?$/);
    const rawSectionSlug = allStoresMatch?.[1];
    const section = rawSectionSlug
      ? parseMerchantSectionSlug(rawSectionSlug) ?? 'overview'
      : 'overview';
    return {
      kind: 'all_stores_overview',
      storeSlug: null,
      section,
      settingsTab: section === 'store_settings' ? explicitSettingsTab : null,
      isLegacyQuery: false,
    };
  }

  const storeMatch = cleanPath.match(/^\/store\/([^/]+)(?:\/([^/]+))?$/);
  if (storeMatch) {
    let decodedSlug = storeMatch[1];
    try {
      decodedSlug = decodeURIComponent(storeMatch[1]);
    } catch {
      decodedSlug = storeMatch[1];
    }
    const section = storeMatch[2]
      ? parseMerchantSectionSlug(storeMatch[2]) ?? 'overview'
      : 'overview';
    return {
      kind: 'store_route',
      storeSlug: decodedSlug.trim().toLowerCase(),
      section,
      settingsTab: section === 'store_settings' ? explicitSettingsTab : null,
      isLegacyQuery: false,
    };
  }

  const rawSection = params.get('section');
  const legacySection = parseMerchantSectionSlug(rawSection);
  if (legacySection || explicitSettingsTab) {
    const resolvedSection: MerchantSection =
      legacySection ?? (explicitSettingsTab ? 'store_settings' : 'overview');
    return {
      kind: 'legacy_query',
      storeSlug: null,
      section: resolvedSection,
      settingsTab: resolvedSection === 'store_settings' ? explicitSettingsTab : null,
      isLegacyQuery: true,
    };
  }

  return {
    kind: 'default',
    storeSlug: null,
    section: 'overview',
    settingsTab: null,
    isLegacyQuery: false,
  };
}

export interface BuildPrettyMerchantUrlInput {
  mode: 'store' | 'all_stores';
  storeSlug?: string | null;
  section?: MerchantSection;
  settingsTab?: StoreSettingsTab | null;
  currentSearch?: string;
}

export function buildPrettyMerchantUrl(input: BuildPrettyMerchantUrlInput): string {
  const preservedParams = new URLSearchParams(input.currentSearch || '');
  preservedParams.delete('section');
  preservedParams.delete('tab');

  let basePath: string;
  if (input.mode === 'all_stores') {
    const section = input.section ?? 'overview';
    const sectionSlug = MERCHANT_SECTION_TO_SLUG[section] || 'overview';
    basePath = `/stores/${sectionSlug}`;
    if (section === 'store_settings' && input.settingsTab && input.settingsTab !== 'general') {
      preservedParams.set('tab', input.settingsTab);
    }
  } else {
    const slug = (input.storeSlug || '').trim().toLowerCase() || 'store';
    const section = input.section ?? 'overview';
    const sectionSlug = MERCHANT_SECTION_TO_SLUG[section] || 'overview';
    basePath = `/store/${encodeURIComponent(slug)}/${sectionSlug}`;
    if (section === 'store_settings' && input.settingsTab && input.settingsTab !== 'general') {
      preservedParams.set('tab', input.settingsTab);
    }
  }

  const qs = preservedParams.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Pure store selection resolver that runs ONLY AFTER all store discovery queries finish loading.
 *
 * Exact restore priority:
 *  (a) Store slug in URL path (`/store/{slug}/{section}`) or `/stores/{section}`
 *  (b) `localStorage` saved selection (specific store id or ALL_STORES_SWITCHER_VALUE)
 *  (c) Only if neither exists (or saved store was deleted):
 *      - All-stores overview when 2+ stores exist (except unknown `/store/...` slugs or legacy store-specific deep-links)
 *      - Single store when 1 store exists
 *
 * NEVER writes localStorage. Sets `shouldClearSavedStorage: true` ONLY when a saved store id
 * no longer exists in the loaded stores list.
 */
export function resolveInitialStoreSelection(input: {
  stores: ReadonlyArray<Pick<PayStoreDoc, 'id' | 'name' | 'nameEn'>>;
  parsedUrl: ParsedMerchantRouteUrl;
  savedStoreId: string | null;
}): ResolvedStoreSelection {
  const { stores, parsedUrl, savedStoreId } = input;
  const trimmedSaved = savedStoreId?.trim() || null;

  // (a) Explicit URL path: /stores/{section} ALWAYS stays in all-stores mode,
  // even if the store list is transiently empty or has only 1 store during fresh-tab load.
  // Never let localStorage or a partial snapshot collapse an explicit /stores/... URL to a single store.
  if (parsedUrl.kind === 'all_stores_overview') {
    return {
      mode: 'all_stores',
      selectedStoreId: null,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage: false,
    };
  }

  if (stores.length === 0) {
    return {
      mode: 'none',
      selectedStoreId: null,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage: Boolean(trimmedSaved),
    };
  }

  // (a) Explicit URL path: /store/{slug}/{section}
  if (parsedUrl.kind === 'store_route' && parsedUrl.storeSlug) {
    const matched = findStoreBySlug(parsedUrl.storeSlug, stores);
    if (matched) {
      return {
        mode: 'store',
        selectedStoreId: matched.id,
        section: parsedUrl.section,
        settingsTab: parsedUrl.settingsTab,
        shouldClearSavedStorage: false,
      };
    }
  }

  // (b) Saved localStorage selection (either ALL_STORES_SWITCHER_VALUE or a valid store id)
  if (trimmedSaved === ALL_STORES_SWITCHER_VALUE) {
    if (stores.length >= 2) {
      return {
        mode: 'all_stores',
        selectedStoreId: null,
        section: parsedUrl.section,
        settingsTab: parsedUrl.settingsTab,
        shouldClearSavedStorage: false,
      };
    }
    return {
      mode: 'store',
      selectedStoreId: stores[0].id,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage: false,
    };
  }

  if (trimmedSaved && stores.some((s) => s.id === trimmedSaved)) {
    return {
      mode: 'store',
      selectedStoreId: trimmedSaved,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage: false,
    };
  }

  // (c) Neither valid URL slug nor valid saved store exists.
  // Clear saved storage ONLY if it pointed to a deleted/inaccessible store.
  const shouldClearSavedStorage = Boolean(trimmedSaved);

  if (stores.length === 1) {
    return {
      mode: 'store',
      selectedStoreId: stores[0].id,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage,
    };
  }

  // Unknown or stale `/store/{missing}/{section}` route falls back cleanly to the first accessible store.
  if (parsedUrl.kind === 'store_route') {
    return {
      mode: 'store',
      selectedStoreId: stores[0].id,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage,
    };
  }

  // 2+ stores: if coming from a legacy store-specific link like ?section=store_settings&tab=connections
  // with no saved store, preserve the requested section on the first store (without writing localStorage).
  if (parsedUrl.kind === 'legacy_query' && parsedUrl.section !== 'overview') {
    return {
      mode: 'store',
      selectedStoreId: stores[0].id,
      section: parsedUrl.section,
      settingsTab: parsedUrl.settingsTab,
      shouldClearSavedStorage,
    };
  }

  return {
    mode: 'all_stores',
    selectedStoreId: null,
    section: 'overview',
    settingsTab: null,
    shouldClearSavedStorage,
  };
}

export function getSelectedStoreStorageKey(accountUid?: string | null): string {
  const uid = (accountUid || '').trim();
  return uid ? `${SELECTED_STORE_STORAGE_KEY}.${uid}` : SELECTED_STORE_STORAGE_KEY;
}

function getSafeLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPersistedSelectedStoreId(accountUid?: string | null): string | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(getSelectedStoreStorageKey(accountUid));
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writePersistedSelectedStoreId(
  storeId: string,
  accountUid?: string | null
): void {
  const trimmed = storeId.trim();
  if (!trimmed) return;
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(getSelectedStoreStorageKey(accountUid), trimmed);
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function clearPersistedSelectedStoreId(accountUid?: string | null): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(getSelectedStoreStorageKey(accountUid));
  } catch {
    // Ignore storage errors
  }
}
