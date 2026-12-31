import type { PaymentPageTheme, PayStoreDoc } from '../types/payment';
import {
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
} from './checkoutFlow';

export const STORE_SETTINGS_FRESHNESS_STORAGE_KEY = 'payverify_store_settings_fresh_v1';
export const STORE_SETTINGS_FRESHNESS_TTL_MS = 5 * 60 * 1000;
const STORE_SETTINGS_SERVER_SUPERSEDE_SKEW_MS = 15 * 1000;

export interface StoreSettingsFreshFields {
  paymentPageTheme: PaymentPageTheme;
  cancelRedirectDelaySeconds: number;
  successRedirectDelaySeconds: number;
  sessionMinutes: number;
  uniquePaisa: boolean;
}

export interface StoreSettingsFreshEntry extends StoreSettingsFreshFields {
  savedAtMs: number;
  baselineUpdatedAtMs: number | null;
  ownerScope?: string | null;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

type FreshnessMap = Record<string, StoreSettingsFreshEntry>;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function clampSessionMinutes(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 15;
  return Math.min(120, Math.max(5, Math.trunc(num)));
}

function normalizeFreshFields(fields: StoreSettingsFreshFields): StoreSettingsFreshFields {
  return {
    paymentPageTheme: normalizePaymentPageTheme(fields.paymentPageTheme),
    cancelRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      fields.cancelRedirectDelaySeconds,
      DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
    ),
    successRedirectDelaySeconds: normalizeRedirectDelaySeconds(
      fields.successRedirectDelaySeconds,
      DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
    ),
    sessionMinutes: clampSessionMinutes(fields.sessionMinutes),
    uniquePaisa: Boolean(fields.uniquePaisa),
  };
}

function isValidEntry(raw: unknown): raw is StoreSettingsFreshEntry {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.savedAtMs !== 'number' || !Number.isFinite(obj.savedAtMs) || obj.savedAtMs <= 0) {
    return false;
  }
  if (
    obj.paymentPageTheme !== 'system' &&
    obj.paymentPageTheme !== 'dark' &&
    obj.paymentPageTheme !== 'light'
  ) {
    return false;
  }
  return true;
}

function readFreshnessMap(storage: StorageLike | null, nowMs: number): {
  map: FreshnessMap;
  dirty: boolean;
} {
  if (!storage) return { map: {}, dirty: false };
  try {
    const raw = storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY);
    if (!raw) return { map: {}, dirty: false };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { map: {}, dirty: true };
    }
    const next: FreshnessMap = {};
    let dirty = false;
    for (const [storeId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!storeId || !isValidEntry(value)) {
        dirty = true;
        continue;
      }
      if (nowMs - value.savedAtMs > STORE_SETTINGS_FRESHNESS_TTL_MS) {
        dirty = true;
        continue;
      }
      next[storeId] = {
        ...normalizeFreshFields(value),
        savedAtMs: value.savedAtMs,
        baselineUpdatedAtMs:
          typeof value.baselineUpdatedAtMs === 'number' && Number.isFinite(value.baselineUpdatedAtMs)
            ? value.baselineUpdatedAtMs
            : null,
        ownerScope: typeof value.ownerScope === 'string' && value.ownerScope ? value.ownerScope : null,
      };
    }
    return { map: next, dirty };
  } catch {
    return { map: {}, dirty: false };
  }
}

function writeFreshnessMap(storage: StorageLike | null, map: FreshnessMap): void {
  if (!storage) return;
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      storage.removeItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY);
    } else {
      storage.setItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Non-fatal in private browsing or restricted storage environments
  }
}

function storeMatchesFreshFields(store: PayStoreDoc, entry: StoreSettingsFreshFields): boolean {
  return (
    normalizePaymentPageTheme(store.paymentPageTheme) === entry.paymentPageTheme &&
    normalizeRedirectDelaySeconds(
      store.cancelRedirectDelaySeconds,
      DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS
    ) === entry.cancelRedirectDelaySeconds &&
    normalizeRedirectDelaySeconds(
      store.successRedirectDelaySeconds,
      DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS
    ) === entry.successRedirectDelaySeconds &&
    clampSessionMinutes(store.sessionMinutes) === entry.sessionMinutes &&
    Boolean(store.uniquePaisa) === entry.uniquePaisa
  );
}

/**
 * Records non-secret session settings fields right after a successful save so
 * stale listener snapshots or immediate post-save reloads cannot revert them.
 * Never store secrets, keys, tokens, or webhook credentials here.
 */
export function recordStoreSettingsFreshOverlay(
  storeId: string,
  fields: StoreSettingsFreshFields,
  options?: {
    nowMs?: number;
    baselineUpdatedAtMs?: number | null;
    ownerScope?: string | null;
    storage?: StorageLike | null;
  }
): StoreSettingsFreshEntry {
  const nowMs = options?.nowMs ?? Date.now();
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  const { map } = readFreshnessMap(storage, nowMs);
  const prev = map[storeId];
  const savedAtMs = Math.max(nowMs, (prev?.savedAtMs ?? 0) + 1);
  const normalized = normalizeFreshFields(fields);
  const entry: StoreSettingsFreshEntry = {
    ...normalized,
    savedAtMs,
    baselineUpdatedAtMs:
      typeof options?.baselineUpdatedAtMs === 'number' && Number.isFinite(options.baselineUpdatedAtMs)
        ? options.baselineUpdatedAtMs
        : null,
    ownerScope:
      typeof options?.ownerScope === 'string' && options.ownerScope ? options.ownerScope : null,
  };
  if (storeId) {
    map[storeId] = entry;
    writeFreshnessMap(storage, map);
  }
  return entry;
}

export function clearStoreSettingsFreshOverlay(
  storeId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !storeId) return;
  const { map, dirty } = readFreshnessMap(storage, Date.now());
  if (storeId in map) {
    delete map[storeId];
    writeFreshnessMap(storage, map);
  } else if (dirty) {
    writeFreshnessMap(storage, map);
  }
}

export function clearAllStoreSettingsFreshOverlays(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}

export function getPendingFreshStoreIds(options?: {
  ownerScope?: string | null;
  nowMs?: number;
  storage?: StorageLike | null;
}): string[] {
  const nowMs = options?.nowMs ?? Date.now();
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  const { map, dirty } = readFreshnessMap(storage, nowMs);
  if (dirty) writeFreshnessMap(storage, map);
  const scope = options?.ownerScope || null;
  return Object.entries(map)
    .filter(([, entry]) => !entry.ownerScope || !scope || entry.ownerScope === scope)
    .map(([storeId]) => storeId);
}

/**
 * Applies a pending fresh-save overlay to an incoming store doc if the incoming
 * doc is older than (or hasn't confirmed) the last successful save.
 * Retires the overlay cleanly once the server confirms the saved timestamp/values
 * or moves strictly past the save window.
 */
export function applyStoreSettingsFreshOverlay<T extends PayStoreDoc>(
  store: T,
  options?: {
    ownerScope?: string | null;
    nowMs?: number;
    storage?: StorageLike | null;
  }
): T {
  const nowMs = options?.nowMs ?? Date.now();
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  const { map, dirty } = readFreshnessMap(storage, nowMs);
  const entry = map[store.id];
  if (!entry) {
    if (dirty) writeFreshnessMap(storage, map);
    return store;
  }

  const scope = options?.ownerScope || null;
  if (entry.ownerScope && scope && entry.ownerScope !== scope) {
    if (dirty) writeFreshnessMap(storage, map);
    return store;
  }

  const incomingUpdatedAtMs =
    typeof store.updatedAtMs === 'number' && Number.isFinite(store.updatedAtMs)
      ? store.updatedAtMs
      : null;
  const valuesMatch = storeMatchesFreshFields(store, entry);

  // Server confirmed our save (timestamp caught up and values match) OR
  // another update happened well after our save window — retire overlay.
  if (
    incomingUpdatedAtMs !== null &&
    ((incomingUpdatedAtMs >= entry.savedAtMs && valuesMatch) ||
      incomingUpdatedAtMs >= entry.savedAtMs + STORE_SETTINGS_SERVER_SUPERSEDE_SKEW_MS)
  ) {
    delete map[store.id];
    writeFreshnessMap(storage, map);
    return store;
  }

  if (dirty) writeFreshnessMap(storage, map);

  return {
    ...store,
    paymentPageTheme: entry.paymentPageTheme,
    cancelRedirectDelaySeconds: entry.cancelRedirectDelaySeconds,
    successRedirectDelaySeconds: entry.successRedirectDelaySeconds,
    sessionMinutes: entry.sessionMinutes,
    uniquePaisa: entry.uniquePaisa,
    updatedAtMs:
      incomingUpdatedAtMs !== null
        ? Math.max(incomingUpdatedAtMs, entry.savedAtMs)
        : entry.savedAtMs,
  };
}

export function applyStoreSettingsFreshOverlays<T extends PayStoreDoc>(
  stores: T[],
  options?: {
    ownerScope?: string | null;
    nowMs?: number;
    storage?: StorageLike | null;
  }
): T[] {
  return stores.map((store) => applyStoreSettingsFreshOverlay(store, options));
}

/**
 * Picks the fresher of two PayStoreDoc instances for the same store ID when
 * merging overlapping snapshot listeners so an older bucket never overwrites
 * a newer snapshot.
 */
export function pickNewerStoreDoc<T extends PayStoreDoc>(existing: T, candidate: T): T {
  const existingMs =
    typeof existing.updatedAtMs === 'number' && Number.isFinite(existing.updatedAtMs)
      ? existing.updatedAtMs
      : null;
  const candidateMs =
    typeof candidate.updatedAtMs === 'number' && Number.isFinite(candidate.updatedAtMs)
      ? candidate.updatedAtMs
      : null;

  if (existingMs !== null && candidateMs !== null) {
    return candidateMs >= existingMs ? candidate : existing;
  }
  if (existingMs !== null && candidateMs === null) {
    return existing;
  }
  return candidate;
}
