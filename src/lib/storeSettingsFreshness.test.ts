import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { PayStoreDoc } from '../types/payment';
import { mapStore } from './storeMappers';
import {
  applyStoreSettingsFreshOverlay,
  applyStoreSettingsFreshOverlays,
  clearAllStoreSettingsFreshOverlays,
  clearStoreSettingsFreshOverlay,
  getPendingFreshStoreIds,
  pickNewerStoreDoc,
  recordStoreSettingsFreshOverlay,
  STORE_SETTINGS_FRESHNESS_STORAGE_KEY,
  STORE_SETTINGS_FRESHNESS_TTL_MS,
  type StorageLike,
} from './storeSettingsFreshness';

function createMemoryStorage(): StorageLike & { dump: () => Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    dump: () => Object.fromEntries(data.entries()),
  };
}

function makeStore(overrides: Partial<PayStoreDoc> = {}): PayStoreDoc {
  return {
    id: 'store_xadik',
    accountId: 'uid_owner_1',
    name: 'XADIK AI',
    nameEn: 'XADIK AI',
    type: 'customer',
    numbers: { bkash: '01700000000', nagad: '', rocket: '', upay: '' },
    numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
    uniquePaisa: false,
    sessionMinutes: 15,
    cancelRedirectDelaySeconds: 5,
    successRedirectDelaySeconds: 8,
    paymentPageTheme: 'system',
    storeKeyHash: 'hash',
    webhookUrl: '',
    webhookSecretSet: false,
    lastWebhook: null,
    logoUrl: '',
    accentColor: '#0F766E',
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    createdAtMs: 1_000,
    updatedAtMs: 10_000,
    ...overrides,
  };
}

describe('storeSettingsFreshness (Prompt 20c)', () => {
  it('keeps the just-saved theme and session fields across stale reads on immediate reload', () => {
    const storage = createMemoryStorage();
    recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 12,
        successRedirectDelaySeconds: 20,
        sessionMinutes: 30,
        uniquePaisa: true,
      },
      { nowMs: 20_000, baselineUpdatedAtMs: 10_000, ownerScope: 'uid_owner_1', storage }
    );

    // Simulated immediate reload #1 and #2 returning previous "light" doc with old updatedAtMs
    const staleDoc = makeStore({
      paymentPageTheme: 'light',
      cancelRedirectDelaySeconds: 5,
      successRedirectDelaySeconds: 8,
      sessionMinutes: 15,
      uniquePaisa: false,
      updatedAtMs: 10_000,
    });
    const afterReload1 = applyStoreSettingsFreshOverlay(staleDoc, {
      ownerScope: 'uid_owner_1',
      nowMs: 20_500,
      storage,
    });
    const afterReload2 = applyStoreSettingsFreshOverlay(staleDoc, {
      ownerScope: 'uid_owner_1',
      nowMs: 21_000,
      storage,
    });

    for (const view of [afterReload1, afterReload2]) {
      assert.equal(view.paymentPageTheme, 'dark');
      assert.equal(view.cancelRedirectDelaySeconds, 12);
      assert.equal(view.successRedirectDelaySeconds, 20);
      assert.equal(view.sessionMinutes, 30);
      assert.equal(view.uniquePaisa, true);
      assert.equal(view.updatedAtMs, 20_000);
    }

    // Even a doc with missing updatedAtMs cannot revert the saved values
    const missingTsDoc = makeStore({ paymentPageTheme: 'light', updatedAtMs: null });
    assert.equal(
      applyStoreSettingsFreshOverlay(missingTsDoc, {
        ownerScope: 'uid_owner_1',
        nowMs: 22_000,
        storage,
      }).paymentPageTheme,
      'dark'
    );
  });

  it('handles rapid light -> dark -> light switches monotonically within the same millisecond', () => {
    const storage = createMemoryStorage();
    const e1 = recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'light',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 50_000, ownerScope: 'uid_1', storage }
    );
    const e2 = recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 50_000, ownerScope: 'uid_1', storage }
    );
    const e3 = recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'light',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 50_000, ownerScope: 'uid_1', storage }
    );

    assert.ok(e2.savedAtMs > e1.savedAtMs);
    assert.ok(e3.savedAtMs > e2.savedAtMs);

    // Server echoing the intermediate "dark" write (e2.savedAtMs) must NOT revert "light" (e3)
    const staleDark = makeStore({ paymentPageTheme: 'dark', updatedAtMs: e2.savedAtMs });
    const resolved = applyStoreSettingsFreshOverlay(staleDark, {
      ownerScope: 'uid_1',
      nowMs: 50_500,
      storage,
    });
    assert.equal(resolved.paymentPageTheme, 'light');
    assert.equal(resolved.updatedAtMs, e3.savedAtMs);
  });

  it('retires the overlay once the server confirms saved timestamp/values or supersedes later', () => {
    const storage = createMemoryStorage();
    recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 7,
        successRedirectDelaySeconds: 9,
        sessionMinutes: 20,
        uniquePaisa: true,
      },
      { nowMs: 100_000, ownerScope: 'uid_1', storage }
    );
    assert.deepEqual(getPendingFreshStoreIds({ ownerScope: 'uid_1', nowMs: 101_000, storage }), [
      'store_xadik',
    ]);

    const confirmedServerDoc = makeStore({
      paymentPageTheme: 'dark',
      cancelRedirectDelaySeconds: 7,
      successRedirectDelaySeconds: 9,
      sessionMinutes: 20,
      uniquePaisa: true,
      updatedAtMs: 100_100,
    });
    const out = applyStoreSettingsFreshOverlay(confirmedServerDoc, {
      ownerScope: 'uid_1',
      nowMs: 101_000,
      storage,
    });
    assert.equal(out.paymentPageTheme, 'dark');
    assert.equal(storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY), null);

    // Another device saving a new theme well past skew window supersedes overlay
    recordStoreSettingsFreshOverlay(
      'store_xadik',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 200_000, ownerScope: 'uid_1', storage }
    );
    const otherDeviceDoc = makeStore({
      paymentPageTheme: 'system',
      updatedAtMs: 220_000,
    });
    assert.equal(
      applyStoreSettingsFreshOverlay(otherDeviceDoc, {
        ownerScope: 'uid_1',
        nowMs: 220_500,
        storage,
      }).paymentPageTheme,
      'system'
    );
    assert.equal(storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY), null);
  });

  it('retires expired overlays after TTL and isolates stores, accounts, and secrets', () => {
    const storage = createMemoryStorage();
    recordStoreSettingsFreshOverlay(
      'store_a',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 3,
        successRedirectDelaySeconds: 4,
        sessionMinutes: 10,
        uniquePaisa: true,
      },
      { nowMs: 10_000, ownerScope: 'uid_a', storage }
    );

    // Payload must contain zero secrets or webhook fields
    const rawJson = storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY) || '';
    assert.doesNotMatch(rawJson, /secret|token|storeKey|webhook|apiKey|password/i);

    // Store B is completely unaffected
    const storeB = makeStore({ id: 'store_b', paymentPageTheme: 'light', updatedAtMs: 1_000 });
    assert.equal(
      applyStoreSettingsFreshOverlay(storeB, { ownerScope: 'uid_a', nowMs: 11_000, storage })
        .paymentPageTheme,
      'light'
    );

    // Different user scope cannot read Store A's overlay
    const storeA = makeStore({ id: 'store_a', paymentPageTheme: 'light', updatedAtMs: 1_000 });
    assert.equal(
      applyStoreSettingsFreshOverlay(storeA, { ownerScope: 'uid_b', nowMs: 11_000, storage })
        .paymentPageTheme,
      'light'
    );

    // TTL expiry falls back to server doc and removes entry
    const afterTtl = applyStoreSettingsFreshOverlay(storeA, {
      ownerScope: 'uid_a',
      nowMs: 10_000 + STORE_SETTINGS_FRESHNESS_TTL_MS + 1,
      storage,
    });
    assert.equal(afterTtl.paymentPageTheme, 'light');
    assert.equal(storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY), null);

    // Array helper + clear helpers
    recordStoreSettingsFreshOverlay(
      'store_a',
      {
        paymentPageTheme: 'light',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 30_000, ownerScope: 'uid_a', storage }
    );
    const mapped = applyStoreSettingsFreshOverlays(
      [makeStore({ id: 'store_a', paymentPageTheme: 'dark', updatedAtMs: 1_000 }), storeB],
      { ownerScope: 'uid_a', nowMs: 30_500, storage }
    );
    assert.equal(mapped[0].paymentPageTheme, 'light');
    clearStoreSettingsFreshOverlay('store_a', storage);
    assert.equal(storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY), null);

    recordStoreSettingsFreshOverlay(
      'store_a',
      {
        paymentPageTheme: 'dark',
        cancelRedirectDelaySeconds: 5,
        successRedirectDelaySeconds: 8,
        sessionMinutes: 15,
        uniquePaisa: false,
      },
      { nowMs: 40_000, ownerScope: 'uid_a', storage }
    );
    clearAllStoreSettingsFreshOverlays(storage);
    assert.equal(storage.getItem(STORE_SETTINGS_FRESHNESS_STORAGE_KEY), null);
  });

  it('pickNewerStoreDoc never lets an older or timestamp-less listener bucket overwrite a newer one', () => {
    const older = makeStore({ paymentPageTheme: 'light', updatedAtMs: 100 });
    const newer = makeStore({ paymentPageTheme: 'dark', updatedAtMs: 200 });
    const noTs = makeStore({ paymentPageTheme: 'system', updatedAtMs: null });

    assert.equal(pickNewerStoreDoc(newer, older).paymentPageTheme, 'dark');
    assert.equal(pickNewerStoreDoc(older, newer).paymentPageTheme, 'dark');
    assert.equal(pickNewerStoreDoc(newer, noTs).paymentPageTheme, 'dark');
    assert.equal(pickNewerStoreDoc(noTs, newer).paymentPageTheme, 'dark');
  });

  it('mapStore maps Firestore updatedAt to updatedAtMs', () => {
    const mapped = mapStore('store_1', {
      accountId: 'uid_1',
      name: 'Test',
      paymentPageTheme: 'dark',
      updatedAt: 1_700_000_000_000,
    });
    assert.equal(mapped.updatedAtMs, 1_700_000_000_000);
    assert.equal(mapped.paymentPageTheme, 'dark');
  });

  it('store.tsx wires freshness overlay, bucket deduplication, server refresh, and cleanup cleanly', () => {
    const storeSrc = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');
    assert.match(storeSrc, /byId\.set\(s\.id,\s*existing\s*\?\s*pickNewerStoreDoc\(existing,\s*s\)\s*:\s*s\);/);
    assert.ok((storeSrc.match(/applyStoreSettingsFreshOverlays\(/g) || []).length >= 4);
    assert.match(storeSrc, /getDocFromServer\(doc\(getDb\(\),\s*'payStores',\s*targetStoreId\)\)/);
    assert.match(storeSrc, /clearAllStoreSettingsFreshOverlays\(\);/);
    assert.match(storeSrc, /clearStoreSettingsFreshOverlay\(storeId\);/);

    const startIdx = storeSrc.indexOf('const saveStoreSettings =');
    const endIdx = storeSrc.indexOf('const savePaymentPageSettings =');
    const section = storeSrc.slice(startIdx, endIdx);
    const commitCalls = (section.match(/commitFreshLocal\(\);/g) || []).length;
    assert.equal(commitCalls, 4, `Expected commitFreshLocal() on all 4 success paths, got ${commitCalls}`);
    assert.match(section, /recordStoreSettingsFreshOverlay\(/);
  });
});
