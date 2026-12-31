import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

test('firestore.rules enforces default-deny first and covers every collection in firebase-blueprint.json', () => {
  const defaultDenyIdx = rules.indexOf('match /{document=**}');
  const firstCollectionIdx = rules.indexOf('match /payPlatform/{docId}');
  assert.ok(defaultDenyIdx > 0 && defaultDenyIdx < firstCollectionIdx, 'Default deny must come first');

  const collections = Object.keys(blueprint.firestore).map((p) => p.split('/')[1]);
  assert.ok(collections.length >= 15, 'All declared blueprint collections must be present');
  for (const col of collections) {
    assert.ok(
      rules.includes(`match /${col}/`),
      `firestore.rules is missing a match block for blueprint collection /${col}`
    );
  }
});

test('firestore.rules enforces multi-tenant isolation, plan authority, hard device binding, and Worker-only usedTrxIds', () => {
  // Super Admin email allowlist check
  assert.match(rules, /'ayshamukta00@gmail\.com'/);
  assert.match(rules, /'sadikrtx3060@gmail\.com'/);

  // Zero client access on usedTrxIds
  const usedBlock = rules.slice(rules.indexOf('match /usedTrxIds/{trxId}'));
  assert.match(usedBlock, /allow read, write: if false;/);

  // Plans & Add-ons: archive-only (no delete), Super Admin or permitted staff
  const plansBlock = rules.slice(
    rules.indexOf('match /payPlans/{planId}'),
    rules.indexOf('match /payAddons/{addonId}')
  );
  assert.match(plansBlock, /allow create:[\s\S]*isSuperAdmin\(\)/);
  assert.match(plansBlock, /allow update:[\s\S]*isSuperAdmin\(\)/);
  assert.match(plansBlock, /allow delete: if false;/);

  const couponsBlock = rules.slice(
    rules.indexOf('match /payCoupons/{couponId}'),
    rules.indexOf('match /pairingTokens/{tokenId}')
  );
  assert.match(couponsBlock, /allow list: if isSuperAdmin\(\);/, 'Non-admins must not scrape coupons');
  assert.match(couponsBlock, /allow delete: if isValidId\(couponId\) && isSuperAdmin\(\);/);

  // Pairing tokens: single-use owner-created with usedAt == null, immutable from client
  const tokensBlock = rules.slice(
    rules.indexOf('match /pairingTokens/{tokenId}'),
    rules.indexOf('match /payChangelog/{entryId}')
  );
  assert.match(tokensBlock, /incoming\(\)\.accountId == request\.auth\.uid/);
  assert.match(tokensBlock, /incoming\(\)\.usedAt == null/);
  assert.match(tokensBlock, /allow update, delete: if false;/);

  // Changelog: Super Admin or staff changelog CRUD, signed-in read
  const changelogBlock = rules.slice(
    rules.indexOf('match /payChangelog/{entryId}'),
    rules.indexOf('match /payAccounts/{accountId}')
  );
  assert.match(changelogBlock, /allow create:[\s\S]*hasStaffRule\('changelog', 'create'\)/);
  assert.match(changelogBlock, /allow delete:[\s\S]*hasStaffRule\('changelog', 'delete'\)/);

  // Accounts: non-admins cannot set planId on create or escalate plan fields on update
  const accountsBlock = rules.slice(
    rules.indexOf('match /payAccounts/{accountId}'),
    rules.indexOf('match /payStores/{storeId}')
  );
  assert.match(accountsBlock, /!incoming\(\)\.keys\(\)\.hasAny\(\['planId'\]\) \|\| incoming\(\)\.planId == null/);

  // Activity: non-admins can create ONLY login / account_security / account_merge / branding_change / store_lifecycle for themselves and read only their own accountId
  const activityBlock = rules.slice(
    rules.indexOf('match /payActivity/{entryId}'),
    rules.indexOf('match /paySettings/{docId}')
  );
  assert.match(activityBlock, /incoming\(\)\.type in \['login', 'account_security', 'account_merge'\]/);
  assert.match(activityBlock, /resource\.data\.accountId == request\.auth\.uid/);

  // No resource.data-dependent get() or exists() inside any allow list rule
  const listBlocks = rules.match(/allow list:[^;]+;/g) || [];
  assert.ok(listBlocks.length >= 10);
  for (const lb of listBlocks) {
    assert.ok(
      !lb.includes('get(/databases/$(database)/documents/payStores/$(resource.data') &&
        !lb.includes('get(/databases/$(database)/documents/payAccounts/$(resource.data'),
      `Found per-doc resource.data lookup inside allow list: ${lb}`
    );
  }
});

test('firestore.rules isolates merchant branding to store owners/co-owners and limits staff store updates to reassignment', () => {
  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  assert.match(storesBlock, /'nameEn'/);
  assert.match(storesBlock, /'logoDataUrl'/);
  assert.match(storesBlock, /'websiteUrl'/);
  assert.match(storesBlock, /'paymentAccounts'/);
  assert.match(rules, /data\.websiteUrl\.matches\('\^https:\/\/\.\+'\)/);

  // Staff stores.edit / merchants.edit on merchant stores can ONLY touch type, accountId, updatedAt (never branding or paymentAccounts)
  const updateBlock = storesBlock.slice(
    storesBlock.indexOf('allow update:'),
    storesBlock.indexOf('allow delete:')
  );
  const staffStoreReassignMatch = updateBlock.match(
    /hasStaffRule\('stores', 'edit'\)[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(staffStoreReassignMatch, 'Expected staff store edit allowlist');
  const staffStoreKeys = staffStoreReassignMatch[1];
  assert.ok(!staffStoreKeys.includes("'nameEn'"));
  assert.ok(!staffStoreKeys.includes("'logoUrl'"));
  assert.ok(!staffStoreKeys.includes("'logoDataUrl'"));
  assert.ok(!staffStoreKeys.includes("'websiteUrl'"));
  assert.ok(!staffStoreKeys.includes("'paymentAccounts'"));

  // Activity allows owner branding_change audit entries
  const activityBlock = rules.slice(
    rules.indexOf('match /payActivity/{entryId}'),
    rules.indexOf('match /paySettings/{docId}')
  );
  assert.match(activityBlock, /incoming\(\)\.type == 'branding_change'/);
});

test('firestore.rules restricts simulated SMS and simulated verification strictly to isTest == true sessions', () => {
  assert.match(rules, /incoming\(\)\.simulated == true/);
  assert.match(rules, /incoming\(\)\.trxId\.matches\('\^SIM\[A-Z0-9_\\\\-\]\+\$'\)/);

  const sessionsBlock = rules.slice(
    rules.indexOf('match /paySessions/{sessionId}'),
    rules.indexOf('match /paySms/{smsId}')
  );
  assert.match(sessionsBlock, /isStorePrimaryOwner|accountId == request\.auth\.uid/);
  assert.match(sessionsBlock, /incoming\(\)\.webhookFired == false/);

  const smsBlock = rules.slice(
    rules.indexOf('match /paySms/{smsId}'),
    rules.indexOf('match /usedTrxIds/{trxId}')
  );
  assert.match(smsBlock, /data\.isTest == true/);
  assert.match(smsBlock, /incoming\(\)\.simulated == true/);
});

test('firestore.rules secures appReleases: Super Admin or authorized Staff CRUD, public read only for published == true, and atomic +1 downloadCount increment', () => {
  const releasesBlock = rules.slice(
    rules.indexOf('match /appReleases/{releaseId}'),
    rules.indexOf('match /roles/{roleId}')
  );
  assert.match(releasesBlock, /existing\(\)\.published == true/);
  assert.match(releasesBlock, /isSuperAdmin\(\)/);
  assert.match(releasesBlock, /hasStaffRule\('app_updates'/);
  assert.match(releasesBlock, /incoming\(\)\.downloadCount == existing\(\)\.downloadCount \+ 1/);
  assert.match(releasesBlock, /affectedKeys\(\)\.hasOnly\(\['downloadCount'\]\)/);
});

test('firestore.rules enforces 12-area Staff & Custom Roles RBAC and scopes staff edits safely', () => {
  // All 12 admin sections must be enforced inside isValidStaffRuleMatrix
  const expectedAreas = [
    'reports',
    'merchants',
    'plans',
    'platform_store',
    'payments',
    'staff',
    'landing',
    'notifications',
    'stores',
    'app_updates',
    'changelog',
    'merchant_notes',
  ];
  for (const area of expectedAreas) {
    assert.ok(
      rules.includes(`'${area}'`),
      `firestore.rules missing 12-area permission key '${area}'`
    );
  }

  const rolesBlock = rules.slice(
    rules.indexOf('match /roles/{roleId}'),
    rules.indexOf('match /staff/{staffUid}')
  );
  assert.match(rolesBlock, /allow list: if isSuperAdmin\(\);/);
  assert.match(rolesBlock, /allow create:[\s\S]*isValidStaffRole\(incoming\(\)\)[\s\S]*isSuperAdmin\(\)/);
  assert.match(rolesBlock, /allow update:[\s\S]*isValidStaffRole\(incoming\(\)\)[\s\S]*isSuperAdmin\(\)/);
  assert.match(rolesBlock, /allow delete: if isValidId\(roleId\) && isSuperAdmin\(\);/);

  const staffBlock = rules.slice(
    rules.indexOf('match /staff/{staffUid}'),
    rules.indexOf('match /merchantSupportNotes/{noteId}')
  );
  assert.match(staffBlock, /allow get: if isValidId\(staffUid\) && isSignedIn\(\) && \(\s*isSuperAdmin\(\) \|\| request\.auth\.uid == staffUid\s*\);/);
  assert.match(staffBlock, /allow list: if isSuperAdmin\(\);/);
  assert.match(staffBlock, /allow create:[\s\S]*isValidStaffMember\(incoming\(\)\)[\s\S]*isSuperAdmin\(\)/);
  assert.match(staffBlock, /allow delete: if isValidId\(staffUid\) && isSuperAdmin\(\);/);

  // Platform config: landing staff can ONLY edit landing/brand/support/chatWidget keys (never workerBaseUrl/trialPlanId/subscriptionStoreId)
  const platformBlock = rules.slice(
    rules.indexOf('match /payPlatform/{docId}'),
    rules.indexOf('match /paySubscriptionPurchases/{purchaseId}')
  );
  assert.match(platformBlock, /allow create:[\s\S]*isSuperAdmin\(\)/);
  assert.match(platformBlock, /hasStaffRule\('landing', 'edit'\)/);
  const landingKeysMatch = platformBlock.match(/hasStaffRule\('landing', 'edit'\)[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/);
  assert.ok(landingKeysMatch);
  assert.ok(!landingKeysMatch[1].includes('workerBaseUrl'));
  assert.ok(!landingKeysMatch[1].includes('trialPlanId'));
  assert.ok(!landingKeysMatch[1].includes('subscriptionStoreId'));
});

test('firestore.rules allows account owners to revoke Worker-paired payDevices without breaking on Worker-managed fields', () => {
  assert.match(rules, /function isValidPayDeviceUpdate\(data\)/);
  const devicesBlock = rules.slice(
    rules.indexOf('match /payDevices/{deviceId}'),
    rules.indexOf('match /payActivity/{entryId}')
  );
  assert.match(devicesBlock, /allow update:[\s\S]*isValidPayDeviceUpdate\(incoming\(\)\)/);
  assert.match(devicesBlock, /existing\(\)\.accountId == request\.auth\.uid/);
  assert.match(devicesBlock, /incoming\(\)\.active == false/);
  assert.match(devicesBlock, /!existing\(\)\.keys\(\)\.hasAny\(\['createdAt'\]\) \|\| incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(devicesBlock, /affectedKeys\(\)\.hasOnly\(\['active', 'keyHash'\]\)/);
});

test('firestore.rules isolates payUserSessions strictly to accountId == request.auth.uid with terminal revocation', () => {
  assert.match(rules, /function isValidPayUserSession\(data\)/);
  const sessionsBlock = rules.slice(rules.indexOf('match /payUserSessions/{sessionId}'));
  assert.match(sessionsBlock, /allow get:[\s\S]*existing\(\)\.accountId == request\.auth\.uid/);
  assert.match(sessionsBlock, /allow list:[\s\S]*resource\.data\.accountId == request\.auth\.uid/);
  assert.match(sessionsBlock, /incoming\(\)\.status == 'active'/);
  assert.match(sessionsBlock, /existing\(\)\.status == 'active'/);
  assert.match(sessionsBlock, /incoming\(\)\.status == 'revoked'/);
  assert.match(sessionsBlock, /affectedKeys\(\)\.hasOnly\(\['status', 'revokedAt', 'lastActiveAt'\]\)/);
});

test('firestore.rules uses update-safe affectedKeys validators so legacy and Worker-managed fields never break client updates', () => {
  assert.match(rules, /function isValidPayPlatformUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPayPlanUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPayAccountUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPayStoreUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPaySessionUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPaySmsUpdate\(data, oldData\)/);
  assert.match(rules, /function isValidPayActivityScrubUpdate\(data, oldData\)/);

  // Legacy store_b87236c9bb6d092a6b9c normalization & webhook metadata fields
  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  assert.match(storesBlock, /storeId == 'store_b87236c9bb6d092a6b9c'/);
  assert.match(storesBlock, /isValidPayStoreUpdate\(incoming\(\), existing\(\)\)/);
  assert.match(storesBlock, /'webhookSecretTail'/);

  // Method-agnostic checkout sessions & Worker-ingested SMS attribution
  assert.match(rules, /data\.method == null \|\| data\.method == '' \|\| isValidWalletMethod\(data\.method\)/);
  assert.match(rules, /'buyerEmail'/);
  assert.match(rules, /'attributionReason'/);
  assert.match(rules, /existing\(\)\.matchResult in \['unmatched', 'late'\]/);

  // payDevices backfill allows null/empty accountId/storeId & Super Admin revoke works even on unattributed devices
  const devicesBlock = rules.slice(
    rules.indexOf('match /payDevices/{deviceId}'),
    rules.indexOf('match /payActivity/{entryId}')
  );
  assert.match(devicesBlock, /existing\(\)\.accountId == null \|\| existing\(\)\.accountId == ''/);
  assert.match(devicesBlock, /existing\(\)\.storeId == null \|\| existing\(\)\.storeId == ''/);
  assert.match(devicesBlock, /isSuperAdmin\(\)[\s\S]*incoming\(\)\.active == false/);

  // payAccounts allows Super Admin / merchants.delete staff to delete non-SuperAdmin accounts
  const accountsBlock = rules.slice(
    rules.indexOf('match /payAccounts/{accountId}'),
    rules.indexOf('match /payStores/{storeId}')
  );
  assert.match(accountsBlock, /allow delete:[\s\S]*existing\(\)\.isSuperAdmin != true/);
  assert.match(rules, /'activationSource'/);

  // payActivity allows optional null accountId and Super Admin detail/note scrubbing only
  const activityBlock = rules.slice(
    rules.indexOf('match /payActivity/{entryId}'),
    rules.indexOf('match /paySettings/{docId}')
  );
  assert.match(activityBlock, /isValidPayActivityScrubUpdate\(incoming\(\), existing\(\)\)/);
  assert.match(activityBlock, /affectedKeys\(\)\.hasOnly\(\['detail', 'note'\]\)/);
});

test('firestore.rules validates connectedWebsiteName, lastWebhook map, lastWebhookSuccessAt, and webhookFailureCount on payStores', () => {
  assert.match(rules, /function isValidLastWebhookMap\(val\)/);
  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  assert.match(storesBlock, /'connectedWebsiteName'/);
  assert.match(storesBlock, /'lastWebhookSuccessAt'/);
  assert.match(storesBlock, /'webhookFailureCount'/);
  assert.match(storesBlock, /'lastWebhook'/);
});

test('firestore.rules enforces verified email transfer sync, payDirectory owner protection, and verified same-email duplicate merge', () => {
  assert.match(rules, /function hasVerifiedTokenEmail\(\)/);
  assert.match(rules, /function isSameVerifiedEmailAccount\(targetAccountId\)/);
  assert.match(rules, /function isMergedPlanFromDuplicate\(inc, ex, dupId\)/);

  const dirBlock = rules.slice(
    rules.indexOf('match /payDirectory/{emailHash}'),
    rules.indexOf('match /payPlans/{planId}')
  );
  assert.match(dirBlock, /allow update:[\s\S]*existing\(\)\.accountId == request\.auth\.uid \|\| isSameVerifiedEmailAccount\(existing\(\)\.accountId\)/);
  assert.match(dirBlock, /allow delete:[\s\S]*existing\(\)\.accountId == request\.auth\.uid/);

  const accountsBlock = rules.slice(
    rules.indexOf('match /payAccounts/{accountId}'),
    rules.indexOf('match /payStores/{storeId}')
  );
  assert.match(accountsBlock, /hasVerifiedTokenEmail\(\) && incoming\(\)\.email\.lower\(\) == request\.auth\.token\.email\.lower\(\)/);
  assert.match(accountsBlock, /isMergedPlanFromDuplicate\(/);
  assert.match(accountsBlock, /'pendingEmailChange'/);
  assert.match(accountsBlock, /'mergedFromUids'/);

  const activityBlock = rules.slice(
    rules.indexOf('match /payActivity/{entryId}'),
    rules.indexOf('match /paySettings/{docId}')
  );
  assert.match(activityBlock, /'account_security'/);
  assert.match(activityBlock, /'account_merge'/);
});

test('firestore.rules supports dual-role Super Admin merchant ownership, ownerUid/ownerEmail matching, split owner vs admin fields, and Super Admin owner repair', () => {
  // Same-verified-email owner helper must NOT block Super Admin accounts
  const sameOwnerBlock = rules.slice(
    rules.indexOf('function isSameVerifiedEmailOwner'),
    rules.indexOf('function isValidPendingEmailChange')
  );
  assert.ok(!sameOwnerBlock.includes('isSuperAdmin != true'), 'Dual-role Super Admin owners must not be blocked');

  // isStorePrimaryOwner recognizes accountId, ownerUid, verified ownerEmail, and verified same-email owner
  const primaryOwnerBlock = rules.slice(
    rules.indexOf('function isStorePrimaryOwner'),
    rules.indexOf('function isStoreMember')
  );
  assert.match(primaryOwnerBlock, /s\.accountId == request\.auth\.uid/);
  assert.match(primaryOwnerBlock, /s\.ownerUid == request\.auth\.uid/);
  assert.match(primaryOwnerBlock, /s\.ownerEmail\.lower\(\) == request\.auth\.token\.email\.lower\(\)/);
  assert.match(primaryOwnerBlock, /isSameVerifiedEmailOwner\(s\.accountId\)/);

  // Payment accounts allow multiple entries (up to 25) and personal/agent/merchant types
  const methodBlock = rules.slice(
    rules.indexOf('function isValidMethodAccountEntry'),
    rules.indexOf('function isValidPaymentAccountsMap')
  );
  assert.match(methodBlock, /arr\.size\(\) <= 25/);
  assert.match(methodBlock, /'merchant'/);

  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  const updateBlock = storesBlock.slice(
    storesBlock.indexOf('allow update:'),
    storesBlock.indexOf('allow delete:')
  );

  // Owner-editable branch strictly excludes admin-only fields (accountId, ownerUid, ownerEmail, type, suspended, status)
  const ownerEditableMatch = updateBlock.match(
    /\/\/ 6\) Primary store owner[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(ownerEditableMatch, 'Expected primary owner editable fields allowlist');
  const ownerEditableKeys = ownerEditableMatch[1];
  for (const allowedKey of [
    "'paymentAccounts'",
    "'numbers'",
    "'numberEnabled'",
    "'storeKeyHash'",
    "'webhookUrl'",
    "'webhookSecretHash'",
    "'logoDataUrl'",
    "'websiteUrl'",
    "'name'",
    "'updatedAt'",
  ]) {
    assert.ok(ownerEditableKeys.includes(allowedKey), `Owner allowlist must include ${allowedKey}`);
  }
  for (const forbiddenKey of ["'accountId'", "'ownerUid'", "'ownerEmail'", "'type'", "'suspended'", "'status'"]) {
    assert.ok(!ownerEditableKeys.includes(forbiddenKey), `Owner settings allowlist must exclude admin/lifecycle field ${forbiddenKey}`);
  }

  // Dedicated Super Admin owner-repair branch ONLY modifies owner metadata + type + updatedAt
  const adminRepairMatch = updateBlock.match(
    /\/\/ 5\) Super Admin owner-field repair[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(adminRepairMatch, 'Expected Super Admin owner-repair allowlist');
  const repairKeys = adminRepairMatch[1];
  assert.ok(repairKeys.includes("'accountId'"));
  assert.ok(repairKeys.includes("'ownerUid'"));
  assert.ok(repairKeys.includes("'ownerEmail'"));
  assert.ok(repairKeys.includes("'type'"));
  assert.ok(!repairKeys.includes("'paymentAccounts'"));
  assert.ok(!repairKeys.includes("'storeKeyHash'"));

  // Non-platform guard must safely allow partial updates on legacy docs without mutating accountId/type to platform
  assert.match(
    updateBlock,
    /\(!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['type'\]\) \|\| incoming\(\)\.type != 'platform'\)/
  );
  assert.match(
    updateBlock,
    /\(!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['accountId'\]\) \|\| incoming\(\)\.accountId != 'platform'\)/
  );

  // Branch 5b: Super Admin may update any merchant store's payment numbers, branding, logo, webhook, or store key
  const superAdminMerchantUpdateMatch = updateBlock.match(
    /\/\/ 5b\) Super Admin[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(superAdminMerchantUpdateMatch, 'Expected Branch 5b Super Admin store update allowlist');
  const superAdminKeys = superAdminMerchantUpdateMatch[1];
  for (const key of ["'paymentAccounts'", "'numbers'", "'numberEnabled'", "'name'", "'webhookUrl'", "'storeKeyHash'", "'updatedAt'"]) {
    assert.ok(superAdminKeys.includes(key), `Super Admin store update allowlist must include ${key}`);
  }

  // Branch 6b: Primary store owner may self-repair only their own accountId/ownerUid/ownerEmail metadata
  const ownerSelfRepairMatch = updateBlock.match(
    /\/\/ 6b\) Primary store owner self-repair[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(ownerSelfRepairMatch, 'Expected Branch 6b owner self-repair allowlist');
  const selfRepairKeys = ownerSelfRepairMatch[1];
  for (const key of ["'accountId'", "'ownerUid'", "'ownerEmail'", "'updatedAt'"]) {
    assert.ok(selfRepairKeys.includes(key), `Owner self-repair allowlist must include ${key}`);
  }
  assert.ok(!selfRepairKeys.includes("'suspended'"));
  assert.ok(!selfRepairKeys.includes("'status'"));
  assert.ok(!selfRepairKeys.includes("'type'"));

  // Token email checks must guard key existence in request.auth.token to prevent runtime rules errors
  assert.match(rules, /function hasVerifiedTokenEmail\(\)[\s\S]*?'email' in request\.auth\.token[\s\S]*?'email_verified' in request\.auth\.token/);
  assert.match(rules, /function isSuperAdmin\(\)[\s\S]*?hasVerifiedTokenEmail\(\)/);

  // Workflow & firebase.json auto-deploy firestore:rules to the named database on push
  const workflow = fs.readFileSync(path.resolve('.github/workflows/firebase-hosting.yml'), 'utf8');
  assert.match(workflow, /--only\s+firestore:rules,hosting/);
  assert.match(workflow, /Verify firebase\.json Firestore rules target/);
  const firebaseJson = JSON.parse(fs.readFileSync(path.resolve('firebase.json'), 'utf8'));
  assert.equal(firebaseJson.firestore.rules, 'firestore.rules');
  assert.equal(firebaseJson.firestore.database, 'ai-studio-payverify-bf7f992f-98e1-4e60-bc58-5f0f1fdb16d6');
});

test('firestore.rules validates shared app-update config fields on payPlatform/config and enforces permanent https URL + numeric version on published appReleases', () => {
  const platformBlock = rules.slice(
    rules.indexOf('match /payPlatform/{docId}'),
    rules.indexOf('match /paySubscriptionPurchases/{purchaseId}')
  );
  assert.match(platformBlock, /hasStaffRule\('app_updates', 'edit'\)/);
  const appUpdatesKeysMatch = platformBlock.match(
    /hasStaffRule\('app_updates', 'edit'\)[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(appUpdatesKeysMatch, 'Expected app_updates staff allowlist on payPlatform/config');
  const appUpdateKeys = appUpdatesKeysMatch[1];
  for (const field of [
    "'latestAppVersion'",
    "'latestAppVersionCode'",
    "'appApkUrl'",
    "'appVersionNotes'",
    "'appUpdateMandatory'",
    "'appUpdatePublishedAt'",
    "'appReleaseId'",
    "'updatedAt'",
  ]) {
    assert.ok(appUpdateKeys.includes(field), `payPlatform/config app_updates allowlist must include ${field}`);
  }
  assert.ok(!appUpdateKeys.includes("'workerBaseUrl'"));
  assert.ok(!appUpdateKeys.includes("'trialPlanId'"));
  assert.ok(!appUpdateKeys.includes("'subscriptionStoreId'"));

  // Platform config validator enforces https:// on appApkUrl and numeric version on latestAppVersion
  assert.match(rules, /data\.appApkUrl\.matches\('\^https:\/\/\.\+'\)/);
  assert.match(rules, /data\.latestAppVersion\.matches\('\^\[0-9\]\+\\\\\.\[0-9\]\+\(\\\\\.\[0-9\]\+\)\{0,2\}\$'\)/);

  // Published appReleases strictly enforce permanent https:// URL and numeric versionName
  const releaseFnBlock = rules.slice(
    rules.indexOf('function isValidAppRelease'),
    rules.indexOf('function isValidAppReleaseDownloadIncrement')
  );
  assert.match(releaseFnBlock, /data\.apkUrl\.matches\('\^https:\/\/\.\+'\)/);
  assert.match(releaseFnBlock, /data\.versionName\.matches\('\^\[0-9\]\+\\\\\.\[0-9\]\+\(\\\\\.\[0-9\]\+\)\{0,2\}\$'\)/);
});

test('firestore.rules validates socialLinks map and allows store owners, co-owners, and admins to persist branding + socialLinks', () => {
  assert.match(rules, /function isValidSocialLinksMap\(val\)/);
  assert.match(
    rules,
    /val\.keys\(\)\.hasOnly\(\['facebook', 'whatsapp', 'telegram', 'youtube', 'instagram'\]\)/
  );
  const storeCreateFn = rules.slice(
    rules.indexOf('function isValidPayStore(data)'),
    rules.indexOf('function isValidPayStoreUpdate')
  );
  assert.ok(storeCreateFn.includes("'socialLinks'"));
  assert.ok(storeCreateFn.includes('isValidSocialLinksMap(data.socialLinks)'));

  const storeUpdateFn = rules.slice(
    rules.indexOf('function isValidPayStoreUpdate'),
    rules.indexOf('function isValidPayActivity')
  );
  assert.ok(storeUpdateFn.includes('isValidSocialLinksMap(data.socialLinks)'));

  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  const ownerUpdateMatch = storesBlock.match(
    /\/\/ 6\) Primary store owner[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(ownerUpdateMatch && ownerUpdateMatch[1].includes("'socialLinks'"));
  const coOwnerUpdateMatch = storesBlock.match(
    /\/\/ 8\) Store co-owner[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
  );
  assert.ok(coOwnerUpdateMatch && coOwnerUpdateMatch[1].includes("'socialLinks'"));
});

test('firestore.rules locks Admin Portal allowlist strictly and closes all blanket allow list holes', () => {
  // 1. isSuperAdmin() must ONLY trust verified designated Super Admin emails — never payAccounts.isSuperAdmin
  const superAdminFn = rules.slice(
    rules.indexOf('function isSuperAdmin()'),
    rules.indexOf('function isActiveStaff()')
  );
  assert.match(superAdminFn, /hasVerifiedTokenEmail\(\)/);
  assert.match(superAdminFn, /'ayshamukta00@gmail\.com'/);
  assert.match(superAdminFn, /'sadikrtx3060@gmail\.com'/);
  assert.ok(
    !superAdminFn.includes('payAccounts'),
    'isSuperAdmin() must never trust mutable payAccounts.isSuperAdmin flags'
  );

  // 2. isActiveStaff() must verify active status AND matching email
  const activeStaffFn = rules.slice(
    rules.indexOf('function isActiveStaff()'),
    rules.indexOf('function hasStaffRule(')
  );
  assert.match(activeStaffFn, /status == 'active'/);
  assert.match(activeStaffFn, /email\.lower\(\) == request\.auth\.token\.email\.lower\(\)/);

  // 3. Zero blanket allow list bypasses for signed-in merchants
  const forbiddenBlanketPatterns = [
    "resource.data.email != ''",
    "resource.data.accountId != ''",
    "resource.data.orderId != ''",
    "resource.data.actorAccountId != ''",
    'resource.data.versionCode >= 1',
    "resource.data.merchantAccountId != ''",
  ];
  for (const forbidden of forbiddenBlanketPatterns) {
    assert.ok(
      !rules.includes(forbidden),
      `Blanket allow list bypass must be removed from firestore.rules: ${forbidden}`
    );
  }

  // 4. Signed-in merchant cannot list other payAccounts (only own verified email or authorized admin/staff)
  const accountsBlock = rules.slice(
    rules.indexOf('match /payAccounts/{accountId}'),
    rules.indexOf('match /payStores/{storeId}')
  );
  assert.match(
    accountsBlock,
    /allow list: if isSignedIn\(\) && \([\s\S]*hasVerifiedTokenEmail\(\) && resource\.data\.email == request\.auth\.token\.email\.lower\(\)/
  );
  assert.match(
    accountsBlock,
    /\(incoming\(\)\.isSuperAdmin == false \|\| isSuperAdmin\(\)\)/
  );

  // 5. Staff self-update cannot escalate role/status/rules or re-enable disabled staff
  const staffBlock = rules.slice(
    rules.indexOf('match /staff/{staffUid}'),
    rules.indexOf('match /merchantSupportNotes/{noteId}')
  );
  assert.match(staffBlock, /existing\(\)\.status == 'active'/);
  assert.match(staffBlock, /incoming\(\)\.status == 'active'/);
  assert.match(staffBlock, /incoming\(\)\.email == existing\(\)\.email/);
  assert.match(staffBlock, /incoming\(\)\.roleId == existing\(\)\.roleId/);
  assert.match(staffBlock, /incoming\(\)\.effectiveRules == existing\(\)\.effectiveRules/);
  assert.match(
    staffBlock,
    /incoming\(\)\.mustChangePassword == false \|\| incoming\(\)\.mustChangePassword == existing\(\)\.mustChangePassword/
  );
  assert.match(
    staffBlock,
    /affectedKeys\(\)\.hasOnly\(\[\s*'mustChangePassword', 'lastLoginAt', 'updatedAt'\s*\]\)/
  );
});

test('firestore.rules validates claimWaitSeconds (int 10..300) on payPlatform/config for Super Admin only', () => {
  const createValidator = rules.slice(
    rules.indexOf('function isValidPayPlatform(data)'),
    rules.indexOf('function isValidPayPlatformUpdate(data, oldData)')
  );
  const updateValidator = rules.slice(
    rules.indexOf('function isValidPayPlatformUpdate(data, oldData)'),
    rules.indexOf('function isValidPayDirectory(data)')
  );
  const platformBlock = rules.slice(
    rules.indexOf('match /payPlatform/{docId}'),
    rules.indexOf('match /paySubscriptionPurchases/{purchaseId}')
  );

  assert.match(
    createValidator,
    /data\.claimWaitSeconds is int && data\.claimWaitSeconds >= 10 && data\.claimWaitSeconds <= 300/
  );
  assert.match(
    updateValidator,
    /data\.claimWaitSeconds is int && data\.claimWaitSeconds >= 10 && data\.claimWaitSeconds <= 300/
  );
  assert.ok(
    !platformBlock.includes("'claimWaitSeconds'"),
    'Staff allowlists on payPlatform/config must NOT include claimWaitSeconds (Super Admin only)'
  );
});

test('firestore.rules validates paymentCategories, bankDetails (with routingNumber), and banglaQr on payStores for store owners', () => {
  assert.match(rules, /function isValidPaymentCategoriesMap\(val\)/);
  assert.match(rules, /val\.keys\(\)\.hasOnly\(\['mobileBanking', 'card', 'bank', 'banglaQr'\]\)/);
  assert.match(rules, /function isValidBankDetailsMap\(val\)/);
  assert.match(rules, /val\.keys\(\)\.hasOnly\(\['bankName', 'accountName', 'accountNumber', 'branch', 'routingNumber'\]\)/);
  assert.match(rules, /function isValidBanglaQrMap\(val\)/);
  assert.match(rules, /val\.keys\(\)\.hasOnly\(\['merchantId', 'qrImageDataUrl'\]\)/);
  assert.match(rules, /val\.qrImageDataUrl\.size\(\) <= 65000/);

  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  const categoryOccurrences = storesBlock.match(/'paymentCategories', 'bankDetails', 'banglaQr'/g) || [];
  assert.ok(
    categoryOccurrences.length >= 5,
    'Owner, co-owner, Super Admin, legacy, and platform store update allowlists must allow paymentCategories, bankDetails, and banglaQr'
  );
});

test('firestore.rules allows primary store owners to cascade-delete non-platform store sessions, SMS, and devices while blocking platform store deletes', () => {
  const sessionsBlock = rules.slice(
    rules.indexOf('match /paySessions/{sessionId}'),
    rules.indexOf('function isPlatformOwnedSmsData(d)')
  );
  assert.match(sessionsBlock, /existing\(\)\.storeId != 'store_platform_subscription'/);
  assert.match(sessionsBlock, /isStorePrimaryOwner\(get\(/);

  const smsBlock = rules.slice(
    rules.indexOf('match /paySms/{smsId}'),
    rules.indexOf('match /usedTrxIds/{trxId}')
  );
  assert.match(smsBlock, /allow delete: if isValidId\(smsId\) && isSignedIn\(\)/);
  assert.match(smsBlock, /!isPlatformOwnedSmsData\(existing\(\)\)/);

  const devicesBlock = rules.slice(
    rules.indexOf('match /payDevices/{deviceId}'),
    rules.indexOf('match /payActivity/{entryId}')
  );
  assert.match(devicesBlock, /allow delete: if isValidId\(deviceId\) && isSignedIn\(\)/);
  assert.match(devicesBlock, /existing\(\)\.storeId != 'store_platform_subscription'/);
});

test('firestore.rules isSuperAdmin() accepts verified token email or Google sign-in provider strictly for designated emails without widening other rules', () => {
  const googleHelper = rules.slice(
    rules.indexOf('function isGoogleSignedInTokenEmail()'),
    rules.indexOf('function isSuperAdmin()')
  );
  assert.match(googleHelper, /'firebase' in request\.auth\.token/);
  assert.match(googleHelper, /'sign_in_provider' in request\.auth\.token\.firebase/);
  assert.match(googleHelper, /request\.auth\.token\.firebase\.sign_in_provider == 'google\.com'/);

  const superAdminFn = rules.slice(
    rules.indexOf('function isSuperAdmin()'),
    rules.indexOf('function isActiveStaff()')
  );
  assert.match(
    superAdminFn,
    /\(hasVerifiedTokenEmail\(\) \|\| isGoogleSignedInTokenEmail\(\)\)/
  );
  assert.match(
    superAdminFn,
    /request\.auth\.token\.email\.lower\(\) in \['ayshamukta00@gmail\.com', 'sadikrtx3060@gmail\.com'\]/
  );

  // hasVerifiedTokenEmail() itself remains strictly email_verified == true for all other rules
  const verifiedEmailFn = rules.slice(
    rules.indexOf('function hasVerifiedTokenEmail()'),
    rules.indexOf('function isSameVerifiedEmailAccount(')
  );
  assert.match(verifiedEmailFn, /request\.auth\.token\.email_verified == true/);
  assert.ok(!verifiedEmailFn.includes('isGoogleSignedInTokenEmail'));
});

test('firestore.rules recognizes legacy ownerId/merchantId and Google-verified ownerEmail on payStores without weakening cross-merchant isolation', () => {
  const primaryOwnerFn = rules.slice(
    rules.indexOf('function isStorePrimaryOwner(s)'),
    rules.indexOf('function isStoreMember(s)')
  );
  assert.match(primaryOwnerFn, /s\.ownerId == request\.auth\.uid/);
  assert.match(primaryOwnerFn, /s\.merchantId == request\.auth\.uid/);
  assert.match(primaryOwnerFn, /hasVerifiedOrGoogleTokenEmail\(\)/);

  const storesBlock = rules.slice(
    rules.indexOf('match /payStores/{storeId}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  assert.match(storesBlock, /resource\.data\.ownerId == request\.auth\.uid/);
  assert.match(storesBlock, /resource\.data\.merchantId == request\.auth\.uid/);
  assert.match(storesBlock, /hasVerifiedOrGoogleTokenEmail\(\) && resource\.data\.keys\(\)\.hasAny\(\['ownerEmail'\]\)/);
  assert.match(storesBlock, /isStorePrimaryOwner\(existing\(\)\)/);
});

test('firestore.rules validates paymentPageTheme on payStores and guards public payStoreThemes lookup', () => {
  assert.match(rules, /'paymentPageTheme'/);
  assert.match(rules, /data\.paymentPageTheme in \['system', 'dark', 'light'\]/);

  const themeBlock = rules.slice(
    rules.indexOf('match /payStoreThemes/{themeKey}'),
    rules.indexOf('match /paySessions/{sessionId}')
  );
  assert.match(themeBlock, /allow get: if isValidId\(themeKey\);/);
  assert.match(themeBlock, /allow list: if false;/);
  assert.match(themeBlock, /isValidPayStoreTheme\(incoming\(\)\)/);
  assert.match(themeBlock, /existing\(\)\.storeId == incoming\(\)\.storeId/);
  assert.match(themeBlock, /canEditStoreTheme\(incoming\(\)\.storeId\)/);
  assert.match(themeBlock, /canEditStoreTheme\(existing\(\)\.storeId\)/);
});


