import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildActionHeadlineBn,
  buildActionStepsBn,
  formatSocialLinkHref,
  normalizeStoreSocialLinks,
  validateStoreLogoUrl,
  validateStoreSocialLinks,
  validateStoreWebsiteUrl,
} from './checkoutFlow';
import { mapStore } from './storeMappers';
import { validateWorkerStoreSettingsPayload } from '../../worker/payment-worker.js';

test('Store Settings persistence: validates websiteUrl, logoUrl, and all socialLinks cleanly', () => {
  // Logo URL accepts https:// or http://, rejects javascript: or bad hosts
  assert.equal(validateStoreLogoUrl('  ').normalized, '');
  assert.equal(
    validateStoreLogoUrl(' https://cdn.example.com/logo.png ').normalized,
    'https://cdn.example.com/logo.png'
  );
  assert.equal(validateStoreLogoUrl('javascript:alert(1)').valid, false);
  assert.equal(validateStoreLogoUrl('not-a-url').valid, false);

  // Social links accept valid https URLs and WhatsApp numbers, reject non-https links with Bangla error
  const validSocial = validateStoreSocialLinks({
    facebook: 'https://facebook.com/sendxbd/',
    whatsapp: '01711223344',
    telegram: 'https://t.me/sendxbd',
    youtube: 'https://youtube.com/@sendxbd',
    instagram: 'https://instagram.com/sendxbd',
  });
  assert.equal(validSocial.valid, true);
  assert.equal(validSocial.normalized.facebook, 'https://facebook.com/sendxbd/');
  assert.equal(validSocial.normalized.whatsapp, '01711223344');
  assert.equal(formatSocialLinkHref('whatsapp', validSocial.normalized.whatsapp), 'https://wa.me/8801711223344');
  assert.equal(
    formatSocialLinkHref('facebook', validSocial.normalized.facebook),
    'https://facebook.com/sendxbd/'
  );

  // Invalid social link returns explicit Bangla error + invalidKey so UI preserves user draft
  const invalidSocial = validateStoreSocialLinks({
    facebook: 'http://facebook.com/insecure',
    telegram: 'https://t.me/sendxbd',
  });
  assert.equal(invalidSocial.valid, false);
  assert.equal(invalidSocial.invalidKey, 'facebook');
  assert.ok(invalidSocial.errorBn && invalidSocial.errorBn.includes('https://'));
});

test('Store Settings persistence: mapStore and Worker settings payload persist and isolate per-store values after reload', () => {
  const payloadA = validateWorkerStoreSettingsPayload({
    name: 'SendX BD',
    nameEn: 'SendX BD',
    websiteUrl: 'https://sendxbd.web.app',
    logoUrl: 'https://sendxbd.web.app/logo.png',
    socialLinks: {
      facebook: 'https://facebook.com/sendxbd',
      whatsapp: '01711223344',
      telegram: 'https://t.me/sendxbd',
      youtube: 'https://youtube.com/@sendxbd',
      instagram: 'https://instagram.com/sendxbd',
    },
    sessionMinutes: 20,
    uniquePaisa: true,
  });
  assert.equal(payloadA.ok, true);

  const payloadB = validateWorkerStoreSettingsPayload({
    name: 'Another Shop',
    websiteUrl: 'https://othershop.example.com',
    logoUrl: '',
    socialLinks: {
      facebook: '',
      whatsapp: 'https://wa.me/8801811223344',
      telegram: '',
      youtube: '',
      instagram: '',
    },
  });
  assert.equal(payloadB.ok, true);

  // Simulate reload hydration for Store A and Store B
  const hydratedA = mapStore('store_a', {
    accountId: 'uid_owner',
    name: 'SendX BD',
    type: 'customer',
    ...payloadA.patch,
  });
  const hydratedB = mapStore('store_b', {
    accountId: 'uid_owner',
    name: 'Another Shop',
    type: 'customer',
    ...payloadB.patch,
  });

  assert.equal(hydratedA.websiteUrl, 'https://sendxbd.web.app');
  assert.equal(hydratedA.logoUrl, 'https://sendxbd.web.app/logo.png');
  assert.deepEqual(hydratedA.socialLinks, {
    facebook: 'https://facebook.com/sendxbd',
    whatsapp: '01711223344',
    telegram: 'https://t.me/sendxbd',
    youtube: 'https://youtube.com/@sendxbd',
    instagram: 'https://instagram.com/sendxbd',
  });

  // Switching to Store B must show Store B's own saved values, never Store A's
  assert.equal(hydratedB.websiteUrl, 'https://othershop.example.com');
  assert.equal(hydratedB.logoUrl, '');
  assert.equal(hydratedB.socialLinks?.whatsapp, 'https://wa.me/8801811223344');
  assert.equal(hydratedB.socialLinks?.facebook, '');

  // Worker rejects bad social URL cleanly without partial mutation
  const badSocialPayload = validateWorkerStoreSettingsPayload({
    socialLinks: { telegram: 'ftp://t.me/bad' },
  });
  assert.equal(badSocialPayload.ok, false);
  assert.equal('httpStatus' in badSocialPayload ? badSocialPayload.httpStatus : undefined, 400);

  // normalizeStoreSocialLinks handles legacy missing field safely
  assert.deepEqual(normalizeStoreSocialLinks(undefined), {
    facebook: '',
    whatsapp: '',
    telegram: '',
    youtube: '',
    instagram: '',
  });
});

test('StoreSettingsView and PaymentMethodsManager follow closed-by-default design, error preservation, and exact default instructions', () => {
  const settingsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'StoreSettingsView.tsx'),
    'utf8'
  );
  // Closed-by-default editing state & explicit edit/cancel controls for branding, social, session & team
  assert.ok(settingsSrc.includes("useState<EditingGeneralSection>(null)"));
  assert.ok(settingsSrc.includes("useState(false)") && settingsSrc.includes('showAddMemberForm'));
  assert.ok(settingsSrc.includes('data-testid="edit-store-branding-btn"'));
  assert.ok(settingsSrc.includes('data-testid="edit-store-social-btn"'));
  assert.ok(settingsSrc.includes('data-testid="edit-store-session-btn"'));
  assert.ok(settingsSrc.includes('data-testid="cancel-store-branding-btn"'));
  assert.ok(settingsSrc.includes('data-testid="cancel-store-social-btn"'));
  assert.ok(settingsSrc.includes('data-testid="open-add-member-btn"'));
  // Per-store sync only wipes edit state when selectedStore.id changes
  assert.ok(settingsSrc.includes('lastStoreIdRef.current !== selectedStore.id'));
  assert.ok(settingsSrc.includes("storeChanged || editingSection !== 'branding'"));
  assert.ok(settingsSrc.includes("storeChanged || editingSection !== 'social'"));

  const methodsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'PaymentMethodsManager.tsx'),
    'utf8'
  );
  assert.ok(methodsSrc.includes('buildActionHeadlineBn'));
  assert.ok(methodsSrc.includes('buildActionStepsBn'));
  assert.ok(methodsSrc.includes('whitespace-pre-line break-words'));
  assert.ok(methodsSrc.includes('saved-instruction-'));

  // Exact default Bangla Send Money headline & steps remain unchanged
  assert.equal(
    buildActionHeadlineBn('send_money', '৳১,২৫০'),
    'এই নম্বরে ৳১,২৫০ সেন্ড মানি করুন'
  );
  const steps = buildActionStepsBn('bkash', 'send_money', '৳১,২৫০', '01711223344');
  assert.equal(steps.length, 4);
  assert.ok(steps[1].includes('Send Money'));
  assert.ok(steps[2].includes('01711223344'));

  // BrandAvatar includes referrerPolicy="no-referrer" so external logoUrl loads cleanly
  const marksSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'PaymentMethodMarks.tsx'),
    'utf8'
  );
  assert.ok(marksSrc.includes('referrerPolicy="no-referrer"'));
  assert.equal(validateStoreWebsiteUrl('https://sendxbd.web.app').valid, true);
});
