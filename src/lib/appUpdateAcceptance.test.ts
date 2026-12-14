import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { buildPublicAppVersionResponse } from '../../worker/payment-worker.js';
import {
  APP_UPDATE_NOT_CONFIGURED_BN,
  APP_UP_TO_DATE_BN,
  buildReleaseFromPlatformConfig,
  buildSharedAppUpdateConfigPatch,
  evaluateMerchantAppUpdateStatus,
  PERMANENT_HTTPS_URL_ERROR_BN,
  pickLatestPublishedRelease,
  validatePermanentApkUrl,
  validateVersionCode,
  validateVersionName,
} from './appReleases';
import { mapPlatformConfig } from './storeMappers';
import { fetchPublicAppVersionViaWorker } from './workerClient';
import type { AppReleaseDoc } from '../types/payment';

const ACCEPTANCE_VERSION_NAME = '1.0';
const ACCEPTANCE_VERSION_CODE = 3;
const ACCEPTANCE_APK_URL =
  'https://github.com/sadikrtx/Payverify-Androaid-App/releases/download/apk-v1.0/PayVerify-1.0.apk';
const ACCEPTANCE_NOTES = 'নতুন স্থায়ী রিলিজ — দ্রুত SMS সিঙ্ক ও বাগ সমাধান';

function makeFirestoreRestDoc(fields: Record<string, unknown>, publishedAtIso: string) {
  const encoded: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    if (val === null || val === undefined) {
      encoded[key] = { nullValue: null };
    } else if (typeof val === 'boolean') {
      encoded[key] = { booleanValue: val };
    } else if (typeof val === 'number') {
      encoded[key] = { integerValue: String(Math.trunc(val)) };
    } else if (typeof val === 'string') {
      encoded[key] = { stringValue: val };
    }
  }
  encoded.appUpdatePublishedAt = { timestampValue: publishedAtIso };
  return {
    name: 'projects/pay-verify-bd/databases/ai-studio-payverify-bf7f992f-98e1-4e60-bc58-5f0f1fdb16d6/documents/payPlatform/config',
    fields: encoded,
  };
}

test('Acceptance Test: publish 1.0 (code 3) with permanent GitHub release link -> Worker GET /app/version and GET /api/public/app-version return configured: true with exact link, reload persists values, blob: link refused', async () => {
  // Legacy broken live state before repair (two records named "Version Update": code 2 blob Published, code 1 GitHub Draft)
  const legacyReleases: AppReleaseDoc[] = [
    {
      id: 'rel_legacy_blob',
      versionName: 'Version Update',
      versionCode: 2,
      apkUrl: 'blob:https://pay-verify-bd.web.app/a1b2c3d4-e5f6',
      storagePath: null,
      fileSize: 8_400_000,
      releaseNotes: '',
      mandatory: false,
      published: true,
      publishedAtMs: 1_765_000_000_000,
      downloadCount: 0,
      createdAtMs: 1_765_000_000_000,
      updatedAtMs: 1_765_000_000_000,
    },
    {
      id: 'rel_legacy_draft',
      versionName: 'Version Update',
      versionCode: 1,
      apkUrl: ACCEPTANCE_APK_URL,
      storagePath: null,
      fileSize: 0,
      releaseNotes: '',
      mandatory: false,
      published: false,
      publishedAtMs: null,
      downloadCount: 0,
      createdAtMs: 1_764_900_000_000,
      updatedAtMs: 1_764_900_000_000,
    },
  ];

  // 1) Confirm legacy blob: record is NEVER served as live published release
  assert.equal(pickLatestPublishedRelease(legacyReleases), null);

  // 2) Confirm temporary blob: link is refused with the exact required Bangla message
  const blobCheck = validatePermanentApkUrl('blob:https://pay-verify-bd.web.app/temporary-file');
  assert.equal(blobCheck.valid, false);
  assert.equal(
    blobCheck.errorBn,
    'স্থায়ী https ডাউনলোড লিংক দিন। অস্থায়ী blob লিংক দিয়ে প্রকাশ করা যাবে না।'
  );
  assert.equal(blobCheck.errorBn, PERMANENT_HTTPS_URL_ERROR_BN);

  // 3) Confirm "Version Update" is refused as a version name and code <= 2 is refused
  assert.equal(validateVersionName('Version Update').valid, false);
  assert.equal(validateVersionCode(2, legacyReleases).valid, false);
  assert.equal(validateVersionCode(1, legacyReleases).valid, false);

  // 4) Validate & publish version 1.0, code 3, permanent GitHub release link
  const nameCheck = validateVersionName(ACCEPTANCE_VERSION_NAME);
  assert.equal(nameCheck.valid, true);
  assert.equal(nameCheck.normalized, '1.0');

  const codeCheck = validateVersionCode(ACCEPTANCE_VERSION_CODE, legacyReleases);
  assert.equal(codeCheck.valid, true);

  const urlCheck = validatePermanentApkUrl(ACCEPTANCE_APK_URL);
  assert.equal(urlCheck.valid, true);
  assert.equal(urlCheck.normalized, ACCEPTANCE_APK_URL);

  const publishedAtIso = '2026-12-14T12:00:00.000Z';
  const publishedAtMs = Date.parse(publishedAtIso);
  const newRelease: AppReleaseDoc = {
    id: 'rel_v1_0_code_3',
    versionName: nameCheck.normalized,
    versionCode: ACCEPTANCE_VERSION_CODE,
    apkUrl: urlCheck.normalized,
    storagePath: null,
    fileSize: 0,
    releaseNotes: ACCEPTANCE_NOTES,
    mandatory: false,
    published: true,
    publishedAtMs,
    downloadCount: 0,
    createdAtMs: publishedAtMs,
    updatedAtMs: publishedAtMs,
  };

  // Shared single config patch written to payPlatform/config on publish
  const sharedConfigPatch = buildSharedAppUpdateConfigPatch(newRelease);
  assert.deepEqual(sharedConfigPatch, {
    latestAppVersion: '1.0',
    latestAppVersionCode: 3,
    appApkUrl: ACCEPTANCE_APK_URL,
    appVersionNotes: ACCEPTANCE_NOTES,
    appUpdateMandatory: false,
    appReleaseId: 'rel_v1_0_code_3',
  });

  // 5) Worker GET /app/version and GET /api/public/app-version read the exact same payPlatform/config doc
  const firestoreDoc = makeFirestoreRestDoc(sharedConfigPatch as unknown as Record<string, unknown>, publishedAtIso);
  let requestedFirestoreUrl = '';
  const stubFetch: typeof fetch = async (input) => {
    requestedFirestoreUrl = String(input);
    return new Response(JSON.stringify(firestoreDoc), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const workerEnv = {
    FIREBASE_PROJECT_ID: 'pay-verify-bd',
    FIRESTORE_DATABASE_ID: 'ai-studio-payverify-bf7f992f-98e1-4e60-bc58-5f0f1fdb16d6',
    __fetchImpl: stubFetch,
  };

  const resAppVersion = await worker.fetch(
    new Request('https://pay-verify.sadikulislam45974.workers.dev/app/version', { method: 'GET' }),
    workerEnv
  );
  assert.equal(resAppVersion.status, 200);
  const appVersionJson = await resAppVersion.json();
  assert.ok(
    requestedFirestoreUrl.includes(
      '/databases/ai-studio-payverify-bf7f992f-98e1-4e60-bc58-5f0f1fdb16d6/documents/payPlatform/config'
    ),
    `Worker must read shared payPlatform/config doc, got ${requestedFirestoreUrl}`
  );
  assert.equal(appVersionJson.configured, true);
  assert.equal(appVersionJson.latestAppVersion, '1.0');
  assert.equal(appVersionJson.latestVersion, '1.0');
  assert.equal(appVersionJson.versionName, '1.0');
  assert.equal(appVersionJson.latestAppVersionCode, 3);
  assert.equal(appVersionJson.versionCode, 3);
  assert.equal(appVersionJson.apkUrl, ACCEPTANCE_APK_URL);
  assert.equal(appVersionJson.appApkUrl, ACCEPTANCE_APK_URL);
  assert.equal(appVersionJson.appVersionNotes, ACCEPTANCE_NOTES);
  assert.equal(appVersionJson.releaseNotes, ACCEPTANCE_NOTES);
  assert.equal(appVersionJson.updateAvailable, true);

  const resPublicAlias = await worker.fetch(
    new Request('https://pay-verify.sadikulislam45974.workers.dev/api/public/app-version', {
      method: 'GET',
    }),
    workerEnv
  );
  assert.equal(resPublicAlias.status, 200);
  const aliasJson = await resPublicAlias.json();
  assert.deepEqual(aliasJson, appVersionJson);

  // 6) Client worker fetcher + merchant update status (code 2 sees update; code 3 sees up-to-date message)
  const workerResForCode2 = await fetchPublicAppVersionViaWorker(
    'https://pay-verify.sadikulislam45974.workers.dev',
    2,
    async (reqUrl) =>
      worker.fetch(new Request(String(reqUrl), { method: 'GET' }), workerEnv)
  );
  assert.ok(workerResForCode2);
  assert.equal(workerResForCode2.configured, true);
  assert.equal(workerResForCode2.updateAvailable, true);
  assert.equal(workerResForCode2.apkUrl, ACCEPTANCE_APK_URL);

  const workerResForCode3 = await fetchPublicAppVersionViaWorker(
    'https://pay-verify.sadikulislam45974.workers.dev',
    3,
    async (reqUrl) =>
      worker.fetch(new Request(String(reqUrl), { method: 'GET' }), workerEnv)
  );
  assert.ok(workerResForCode3);
  assert.equal(workerResForCode3.configured, true);
  assert.equal(workerResForCode3.updateAvailable, false);
  assert.equal(workerResForCode3.message, APP_UP_TO_DATE_BN);

  // 7) Reload admin page hydration from persisted payPlatform/config + appReleases keeps saved values visible
  const reloadedPlatformConfig = mapPlatformConfig({
    ...sharedConfigPatch,
    appUpdatePublishedAt: { toMillis: () => publishedAtMs },
  });
  const reloadedLiveRelease =
    pickLatestPublishedRelease([...legacyReleases.map((r) => ({ ...r, published: false })), newRelease]) ??
    buildReleaseFromPlatformConfig(reloadedPlatformConfig);
  assert.ok(reloadedLiveRelease);
  assert.equal(reloadedLiveRelease.versionName, '1.0');
  assert.equal(reloadedLiveRelease.versionCode, 3);
  assert.equal(reloadedLiveRelease.apkUrl, ACCEPTANCE_APK_URL);
  assert.equal(reloadedLiveRelease.releaseNotes, ACCEPTANCE_NOTES);

  const merchantCheckOld = evaluateMerchantAppUpdateStatus(reloadedLiveRelease, 2);
  assert.equal(merchantCheckOld.status, 'update_available');
  assert.equal(merchantCheckOld.apkUrl, ACCEPTANCE_APK_URL);
  const merchantCheckCurrent = evaluateMerchantAppUpdateStatus(reloadedLiveRelease, 3);
  assert.equal(merchantCheckCurrent.status, 'up_to_date');
  assert.equal(merchantCheckCurrent.messageBn, APP_UP_TO_DATE_BN);

  // 8) Unconfigured or blob: config in Firestore returns configured: false with Bangla message
  const unconfiguredResp = buildPublicAppVersionResponse({
    latestAppVersion: 'Version Update',
    latestAppVersionCode: 2,
    appApkUrl: 'blob:https://pay-verify-bd.web.app/broken',
  });
  assert.equal(unconfiguredResp.configured, false);
  assert.equal(unconfiguredResp.apkUrl, '');
  assert.equal(unconfiguredResp.message, APP_UPDATE_NOT_CONFIGURED_BN);
});
