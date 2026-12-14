import type { AppReleaseDoc, PayPlatformConfig } from '../types/payment';

export const PERMANENT_HTTPS_URL_ERROR_BN =
  'স্থায়ী https ডাউনলোড লিংক দিন। অস্থায়ী blob লিংক দিয়ে প্রকাশ করা যাবে না।';

export const INVALID_VERSION_NAME_ERROR_BN =
  'ভার্সন নাম সংখ্যায় হতে হবে (যেমন: 1.0 বা 1.1)। "Version Update"-এর মতো সাধারণ লেখা দেওয়া যাবে না।';

export const APP_UPDATE_NOT_CONFIGURED_BN = 'আপডেট তথ্য এখনো সেট করা হয়নি।';

export const APP_UP_TO_DATE_BN = 'আপনার অ্যাপ আপ টু ডেট আছে।';

export interface VersionCodeValidationResult {
  valid: boolean;
  errorBn: string | null;
  highestExistingCode: number;
}

export interface VersionNameValidationResult {
  valid: boolean;
  normalized: string;
  errorBn: string | null;
}

export interface PermanentApkUrlValidationResult {
  valid: boolean;
  normalized: string;
  errorBn: string | null;
}

export interface SharedAppUpdateConfigPayload {
  latestAppVersion: string;
  latestAppVersionCode: number;
  appApkUrl: string;
  appVersionNotes: string;
  appUpdateMandatory: boolean;
  appReleaseId: string | null;
}

export interface MerchantAppUpdateCheckResult {
  status: 'update_available' | 'up_to_date' | 'unconfigured';
  configured: boolean;
  updateAvailable: boolean;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  releaseNotes: string;
  mandatory: boolean;
  publishedAtMs: number | null;
  messageBn: string;
}

const NUMERIC_VERSION_REGEX = /^\d+\.\d+(?:\.\d+){0,2}$/;

/**
 * Validates that a versionName is a clean numeric version like "1.0", "1.1", or "1.2.0".
 * Rejects placeholder text like "Version Update".
 */
export function validateVersionName(raw: string): VersionNameValidationResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      errorBn: INVALID_VERSION_NAME_ERROR_BN,
    };
  }
  // Strip optional leading "v" ONLY if followed immediately by a numeric version (e.g. "v1.0" -> "1.0")
  const candidate = /^v\d/i.test(trimmed) ? trimmed.slice(1) : trimmed;
  if (!NUMERIC_VERSION_REGEX.test(candidate) || candidate.length > 40) {
    return {
      valid: false,
      normalized: '',
      errorBn: INVALID_VERSION_NAME_ERROR_BN,
    };
  }
  return {
    valid: true,
    normalized: candidate,
    errorBn: null,
  };
}

/**
 * Validates that an APK download link is a permanent https:// URL.
 * Strictly refuses empty strings, temporary blob: URLs, http://, javascript:, data:, or loopback hosts.
 */
export function validatePermanentApkUrl(raw: string): PermanentApkUrlValidationResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', errorBn: PERMANENT_HTTPS_URL_ERROR_BN };
  }
  if (/^blob:/i.test(trimmed)) {
    return { valid: false, normalized: '', errorBn: PERMANENT_HTTPS_URL_ERROR_BN };
  }
  if (!/^https:\/\//i.test(trimmed) || trimmed.length > 2000) {
    return { valid: false, normalized: '', errorBn: PERMANENT_HTTPS_URL_ERROR_BN };
  }
  try {
    const parsed = new URL(trimmed);
    const hostLower = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      !hostLower ||
      !hostLower.includes('.') ||
      hostLower === 'localhost' ||
      hostLower.endsWith('.local') ||
      /^127\./.test(hostLower) ||
      /^10\./.test(hostLower) ||
      /^192\.168\./.test(hostLower)
    ) {
      return { valid: false, normalized: '', errorBn: PERMANENT_HTTPS_URL_ERROR_BN };
    }
    return { valid: true, normalized: parsed.toString(), errorBn: null };
  } catch {
    return { valid: false, normalized: '', errorBn: PERMANENT_HTTPS_URL_ERROR_BN };
  }
}

export function isBlobUrl(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && /^blob:/i.test(raw.trim());
}

/**
 * Validates that a versionCode is an integer >= 1 and strictly greater than any previous
 * version's versionCode (when creating a new version) or does not conflict / regress when editing.
 */
export function validateVersionCode(
  versionCode: number,
  existingReleases: AppReleaseDoc[],
  editingReleaseId?: string | null,
  options?: { livePublishedCode?: number | null; publishing?: boolean }
): VersionCodeValidationResult {
  const otherReleases = editingReleaseId
    ? existingReleases.filter((r) => r.id !== editingReleaseId)
    : existingReleases;

  const highestOtherCode = otherReleases.reduce(
    (max, r) => (r.versionCode > max ? r.versionCode : max),
    0
  );
  const liveCode =
    typeof options?.livePublishedCode === 'number' && Number.isFinite(options.livePublishedCode)
      ? Math.max(0, Math.trunc(options.livePublishedCode))
      : 0;
  const highestExistingCode = Math.max(highestOtherCode, liveCode);

  if (!Number.isFinite(versionCode) || !Number.isInteger(versionCode) || versionCode < 1) {
    return {
      valid: false,
      errorBn: 'ভার্সন কোড কমপক্ষে ১ বা তার বেশি পূর্ণসংখ্যা হতে হবে।',
      highestExistingCode,
    };
  }

  if (!editingReleaseId) {
    if (highestExistingCode > 0 && versionCode <= highestExistingCode) {
      return {
        valid: false,
        errorBn: `ভার্সন কোড আগের ভার্সনের (${highestExistingCode.toLocaleString('bn-BD')}) চেয়ে বড় হতে হবে। কম বা সমান কোড দেওয়া যাবে না — অনুগ্রহ করে ${(highestExistingCode + 1).toLocaleString('bn-BD')} বা তার বেশি কোড দিন।`,
        highestExistingCode,
      };
    }
    return { valid: true, errorBn: null, highestExistingCode };
  }

  // When editing an existing version:
  const currentEditing = existingReleases.find((r) => r.id === editingReleaseId);
  if (otherReleases.some((r) => r.versionCode === versionCode)) {
    return {
      valid: false,
      errorBn: `ভার্সন কোড ${versionCode.toLocaleString('bn-BD')} ইতিমধ্যে অন্য একটি ভার্সনে ব্যবহৃত হয়েছে। অনুগ্রহ করে আরও বড় কোড দিন।`,
      highestExistingCode,
    };
  }
  // If publishing an existing draft while another live version exists, require strictly higher code than the live version
  if (
    options?.publishing &&
    currentEditing &&
    !currentEditing.published &&
    liveCode > 0 &&
    versionCode <= liveCode
  ) {
    return {
      valid: false,
      errorBn: `লাইভ ভার্সনের কোড (${liveCode.toLocaleString('bn-BD')}) থেকে বড় ভার্সন কোড দিন (যেমন: ${(liveCode + 1).toLocaleString('bn-BD')})।`,
      highestExistingCode,
    };
  }
  if (
    currentEditing &&
    versionCode !== currentEditing.versionCode &&
    highestExistingCode > 0 &&
    versionCode <= highestExistingCode
  ) {
    return {
      valid: false,
      errorBn: `নতুন ভার্সন কোড আগের সর্বোচ্চ কোডের (${highestExistingCode.toLocaleString('bn-BD')}) চেয়ে বড় হতে হবে।`,
      highestExistingCode,
    };
  }

  return { valid: true, errorBn: null, highestExistingCode };
}

/**
 * Checks whether a selected file has a valid .apk extension.
 */
export function validateApkFileName(fileName: string): boolean {
  const clean = (fileName || '').trim().toLowerCase();
  return clean.length > 4 && clean.endsWith('.apk');
}

/**
 * Formats byte size into human-readable Bangla string (e.g., ১৪.৫ MB, ৮৫০ KB).
 */
export function formatFileSizeBn(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toLocaleString('bn-BD', {
      minimumFractionDigits: mb >= 100 ? 0 : 1,
      maximumFractionDigits: 2,
    })} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb.toLocaleString('bn-BD')} KB`;
}

/**
 * Parses multiline release notes into clean bullet lines.
 */
export function parseReleaseNotesList(releaseNotes: string): string[] {
  if (!releaseNotes || !releaseNotes.trim()) return [];
  return releaseNotes
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*–—]+/, '').trim())
    .filter(Boolean);
}

/**
 * Picks the single latest valid published release from a list of releases.
 * Ignores broken legacy records that have temporary blob: URLs or invalid version names so
 * merchants never receive an un-downloadable link.
 */
export function pickLatestPublishedRelease(releases: AppReleaseDoc[]): AppReleaseDoc | null {
  const published = releases.filter(
    (r) =>
      r.published &&
      validatePermanentApkUrl(r.apkUrl).valid &&
      validateVersionName(r.versionName).valid
  );
  if (published.length === 0) return null;
  return [...published].sort(
    (a, b) =>
      b.versionCode - a.versionCode ||
      (b.publishedAtMs ?? b.createdAtMs) - (a.publishedAtMs ?? a.createdAtMs)
  )[0];
}

/**
 * Builds the shared app-update fields written into `payPlatform/config` so the Admin UI,
 * merchant pages, and Cloudflare Worker (`/app/version` & `/api/public/app-version`) all
 * read the exact same config document and field names.
 */
export function buildSharedAppUpdateConfigPatch(
  release: Pick<
    AppReleaseDoc,
    'id' | 'versionName' | 'versionCode' | 'apkUrl' | 'releaseNotes' | 'mandatory'
  > | null
): SharedAppUpdateConfigPayload {
  if (!release) {
    return {
      latestAppVersion: '',
      latestAppVersionCode: 0,
      appApkUrl: '',
      appVersionNotes: '',
      appUpdateMandatory: false,
      appReleaseId: null,
    };
  }
  const nameCheck = validateVersionName(release.versionName);
  const urlCheck = validatePermanentApkUrl(release.apkUrl);
  return {
    latestAppVersion: nameCheck.valid ? nameCheck.normalized : release.versionName.trim(),
    latestAppVersionCode: Math.max(1, Math.trunc(Number(release.versionCode) || 1)),
    appApkUrl: urlCheck.valid ? urlCheck.normalized : release.apkUrl.trim(),
    appVersionNotes: (release.releaseNotes || '').trim().slice(0, 4000),
    appUpdateMandatory: Boolean(release.mandatory),
    appReleaseId: release.id,
  };
}

/**
 * Reconstructs a live AppReleaseDoc from the shared `payPlatform/config` document when
 * `appReleases` hasn't hydrated or only the shared config is present.
 */
export function buildReleaseFromPlatformConfig(
  platformConfig: Pick<
    PayPlatformConfig,
    | 'latestAppVersion'
    | 'latestAppVersionCode'
    | 'appApkUrl'
    | 'appVersionNotes'
    | 'appUpdateMandatory'
    | 'appUpdatePublishedAtMs'
    | 'appReleaseId'
    | 'updatedAtMs'
  > | null
): AppReleaseDoc | null {
  if (!platformConfig) return null;
  const nameCheck = validateVersionName(platformConfig.latestAppVersion || '');
  const urlCheck = validatePermanentApkUrl(platformConfig.appApkUrl || '');
  const versionCode = Math.trunc(Number(platformConfig.latestAppVersionCode || 0));
  if (!nameCheck.valid || !urlCheck.valid || versionCode < 1) {
    return null;
  }
  const ts = platformConfig.appUpdatePublishedAtMs ?? platformConfig.updatedAtMs ?? Date.now();
  return {
    id: platformConfig.appReleaseId || 'platform_live_release',
    versionName: nameCheck.normalized,
    versionCode,
    apkUrl: urlCheck.normalized,
    storagePath: null,
    fileSize: 0,
    releaseNotes: (platformConfig.appVersionNotes || '').trim(),
    mandatory: Boolean(platformConfig.appUpdateMandatory),
    published: true,
    publishedAtMs: ts,
    downloadCount: 0,
    createdAtMs: ts,
    updatedAtMs: ts,
  };
}

/**
 * Evaluates merchant/Android app update status honestly from the live published release.
 */
export function evaluateMerchantAppUpdateStatus(
  liveRelease: Pick<
    AppReleaseDoc,
    'versionName' | 'versionCode' | 'apkUrl' | 'releaseNotes' | 'mandatory' | 'publishedAtMs'
  > | null,
  installedVersionCode?: number | null
): MerchantAppUpdateCheckResult {
  if (
    !liveRelease ||
    !validateVersionName(liveRelease.versionName).valid ||
    !validatePermanentApkUrl(liveRelease.apkUrl).valid ||
    !Number.isFinite(liveRelease.versionCode) ||
    liveRelease.versionCode < 1
  ) {
    return {
      status: 'unconfigured',
      configured: false,
      updateAvailable: false,
      versionName: '',
      versionCode: 0,
      apkUrl: '',
      releaseNotes: '',
      mandatory: false,
      publishedAtMs: null,
      messageBn: APP_UPDATE_NOT_CONFIGURED_BN,
    };
  }

  const cleanInstalled =
    typeof installedVersionCode === 'number' &&
    Number.isFinite(installedVersionCode) &&
    installedVersionCode > 0
      ? Math.trunc(installedVersionCode)
      : null;

  if (cleanInstalled !== null && cleanInstalled >= liveRelease.versionCode) {
    return {
      status: 'up_to_date',
      configured: true,
      updateAvailable: false,
      versionName: liveRelease.versionName,
      versionCode: liveRelease.versionCode,
      apkUrl: liveRelease.apkUrl,
      releaseNotes: liveRelease.releaseNotes,
      mandatory: liveRelease.mandatory,
      publishedAtMs: liveRelease.publishedAtMs ?? null,
      messageBn: APP_UP_TO_DATE_BN,
    };
  }

  return {
    status: 'update_available',
    configured: true,
    updateAvailable: true,
    versionName: liveRelease.versionName,
    versionCode: liveRelease.versionCode,
    apkUrl: liveRelease.apkUrl,
    releaseNotes: liveRelease.releaseNotes,
    mandatory: liveRelease.mandatory,
    publishedAtMs: liveRelease.publishedAtMs ?? null,
    messageBn: `নতুন ভার্সন v${liveRelease.versionName} পাওয়া গেছে।`,
  };
}
