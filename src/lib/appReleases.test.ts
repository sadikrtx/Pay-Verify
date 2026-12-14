import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_UPDATE_NOT_CONFIGURED_BN,
  APP_UP_TO_DATE_BN,
  buildReleaseFromPlatformConfig,
  buildSharedAppUpdateConfigPatch,
  evaluateMerchantAppUpdateStatus,
  formatFileSizeBn,
  isBlobUrl,
  parseReleaseNotesList,
  PERMANENT_HTTPS_URL_ERROR_BN,
  pickLatestPublishedRelease,
  validateApkFileName,
  validatePermanentApkUrl,
  validateVersionCode,
  validateVersionName,
} from './appReleases';
import type { AppReleaseDoc } from '../types/payment';

const sampleReleases: AppReleaseDoc[] = [
  {
    id: 'rel_10',
    versionName: '1.0.0',
    versionCode: 10,
    apkUrl: 'https://example.com/payverify-1.0.0.apk',
    storagePath: 'app-releases/payverify-1.0.0.apk',
    fileSize: 12 * 1024 * 1024,
    releaseNotes: 'প্রথম রিলিজ',
    mandatory: false,
    published: false,
    publishedAtMs: null,
    downloadCount: 5,
    createdAtMs: 1000,
    updatedAtMs: 1000,
  },
  {
    id: 'rel_12',
    versionName: '1.2.0',
    versionCode: 12,
    apkUrl: 'https://example.com/payverify-1.2.0.apk',
    storagePath: 'app-releases/payverify-1.2.0.apk',
    fileSize: 15 * 1024 * 1024,
    releaseNotes: '• দ্রুত SMS সিঙ্ক\n- বাগ ফিক্স',
    mandatory: true,
    published: true,
    publishedAtMs: 2000,
    downloadCount: 19,
    createdAtMs: 2000,
    updatedAtMs: 2000,
  },
];

test('validateVersionCode blocks versionCode less than or equal to previous max', () => {
  const resEqual = validateVersionCode(12, sampleReleases);
  assert.equal(resEqual.valid, false);
  assert.equal(resEqual.highestExistingCode, 12);
  assert.ok(resEqual.errorBn && resEqual.errorBn.includes('বড় হতে হবে'));

  const resSmaller = validateVersionCode(11, sampleReleases);
  assert.equal(resSmaller.valid, false);

  const resGreater = validateVersionCode(13, sampleReleases);
  assert.equal(resGreater.valid, true);
  assert.equal(resGreater.errorBn, null);
});

test('validateVersionCode allows keeping the same versionCode when editing that exact release', () => {
  const resSameEdit = validateVersionCode(12, sampleReleases, 'rel_12');
  assert.equal(resSameEdit.valid, true);
  assert.equal(resSameEdit.errorBn, null);

  const resCollisionEdit = validateVersionCode(10, sampleReleases, 'rel_12');
  assert.equal(resCollisionEdit.valid, false);
});

test('validateVersionName requires numeric version strings and rejects "Version Update"', () => {
  assert.deepEqual(validateVersionName('1.0'), { valid: true, normalized: '1.0', errorBn: null });
  assert.deepEqual(validateVersionName('v1.2.3'), { valid: true, normalized: '1.2.3', errorBn: null });

  const bad = validateVersionName('Version Update');
  assert.equal(bad.valid, false);
  assert.ok(bad.errorBn && bad.errorBn.includes('সংখ্যায়'));

  assert.equal(validateVersionName('').valid, false);
  assert.equal(validateVersionName('latest').valid, false);
});

test('validatePermanentApkUrl enforces permanent https:// links and refuses blob: URLs with exact Bangla message', () => {
  const githubUrl =
    'https://github.com/sadikrtx/Payverify-Androaid-App/releases/download/apk-v1.0/PayVerify-1.0.apk';
  const ok = validatePermanentApkUrl(githubUrl);
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, githubUrl);

  const blobRes = validatePermanentApkUrl('blob:https://pay-verify-bd.web.app/1234-5678');
  assert.equal(blobRes.valid, false);
  assert.equal(blobRes.errorBn, PERMANENT_HTTPS_URL_ERROR_BN);
  assert.equal(isBlobUrl('blob:https://pay-verify-bd.web.app/1234-5678'), true);

  assert.equal(validatePermanentApkUrl('').errorBn, PERMANENT_HTTPS_URL_ERROR_BN);
  assert.equal(validatePermanentApkUrl('http://example.com/app.apk').errorBn, PERMANENT_HTTPS_URL_ERROR_BN);
  assert.equal(validatePermanentApkUrl('https://localhost/app.apk').valid, false);
});

test('validateApkFileName accepts only .apk files', () => {
  assert.equal(validateApkFileName('PayVerify-v1.2.0.apk'), true);
  assert.equal(validateApkFileName('PAYVERIFY.APK'), true);
  assert.equal(validateApkFileName('payverify.zip'), false);
  assert.equal(validateApkFileName('payverify.exe'), false);
  assert.equal(validateApkFileName('.apk'), false);
});

test('formatFileSizeBn, parseReleaseNotesList, and pickLatestPublishedRelease skip broken legacy blob records', () => {
  assert.equal(formatFileSizeBn(0), '—');
  assert.ok(formatFileSizeBn(15 * 1024 * 1024).includes('MB'));

  const notes = parseReleaseNotesList('• নতুন ড্যাশবোর্ড\n- দ্রুত ভেরিফিকেশন\n\n* বাগ সমাধান');
  assert.deepEqual(notes, ['নতুন ড্যাশবোর্ড', 'দ্রুত ভেরিফিকেশন', 'বাগ সমাধান']);

  const withBrokenLegacy: AppReleaseDoc[] = [
    ...sampleReleases,
    {
      id: 'rel_broken_blob',
      versionName: 'Version Update',
      versionCode: 99,
      apkUrl: 'blob:https://pay-verify-bd.web.app/dead-link',
      storagePath: null,
      fileSize: 1000,
      releaseNotes: '',
      mandatory: false,
      published: true,
      publishedAtMs: 9999,
      downloadCount: 0,
      createdAtMs: 9999,
      updatedAtMs: 9999,
    },
  ];
  const picked = pickLatestPublishedRelease(withBrokenLegacy);
  assert.equal(picked?.id, 'rel_12');
});

test('buildSharedAppUpdateConfigPatch, buildReleaseFromPlatformConfig, and evaluateMerchantAppUpdateStatus work end-to-end', () => {
  const patch = buildSharedAppUpdateConfigPatch(sampleReleases[1]);
  assert.equal(patch.latestAppVersion, '1.2.0');
  assert.equal(patch.latestAppVersionCode, 12);
  assert.equal(patch.appApkUrl, 'https://example.com/payverify-1.2.0.apk');
  assert.equal(patch.appReleaseId, 'rel_12');

  const reconstructed = buildReleaseFromPlatformConfig({
    ...patch,
    appUpdatePublishedAtMs: 5000,
    updatedAtMs: 5000,
  });
  assert.ok(reconstructed);
  assert.equal(reconstructed.versionName, '1.2.0');
  assert.equal(reconstructed.versionCode, 12);

  const newer = evaluateMerchantAppUpdateStatus(reconstructed, 11);
  assert.equal(newer.status, 'update_available');
  assert.equal(newer.updateAvailable, true);

  const current = evaluateMerchantAppUpdateStatus(reconstructed, 12);
  assert.equal(current.status, 'up_to_date');
  assert.equal(current.updateAvailable, false);
  assert.equal(current.messageBn, APP_UP_TO_DATE_BN);

  const empty = evaluateMerchantAppUpdateStatus(null, 1);
  assert.equal(empty.status, 'unconfigured');
  assert.equal(empty.configured, false);
  assert.equal(empty.messageBn, APP_UPDATE_NOT_CONFIGURED_BN);
});

