import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GENERIC_ERROR_BN,
  DEFAULT_PERMISSION_DENIED_BN,
  formatFirestoreErrorMessageBn,
} from './firestoreErrorFormat';

test('formatFirestoreErrorMessageBn converts raw Firestore JSON permission errors to clean Bangla', () => {
  const rawJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    authInfo: {
      userId: 'va9k1argUiUN98qcOgrdInvR8cX2',
      email: 'sadikrtx3060@gmail.com',
      emailVerified: true,
    },
    operationType: 'update',
    path: 'payStores/store_768f145df283eddef695',
  });

  const formatted = formatFirestoreErrorMessageBn(new Error(rawJson));
  assert.equal(formatted, DEFAULT_PERMISSION_DENIED_BN);
  assert.ok(!formatted.includes('{'));
  assert.ok(!formatted.includes('authInfo'));
  assert.ok(!formatted.includes('Missing or insufficient permissions'));
});

test('formatFirestoreErrorMessageBn handles Firestore error codes, quota, network, and preserves Bangla validation errors', () => {
  assert.equal(
    formatFirestoreErrorMessageBn({ code: 'permission-denied', message: 'FirebaseError: Missing or insufficient permissions.' }),
    DEFAULT_PERMISSION_DENIED_BN
  );
  assert.match(
    formatFirestoreErrorMessageBn(new Error('Quota exceeded')),
    /কোটা/
  );
  assert.match(
    formatFirestoreErrorMessageBn(new Error('Failed to fetch')),
    /ইন্টারনেট/
  );
  assert.equal(
    formatFirestoreErrorMessageBn(new Error('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন।')),
    'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন।'
  );
  assert.equal(
    formatFirestoreErrorMessageBn(new Error('{"unexpected":true}'), 'নম্বর সংরক্ষণ করা যায়নি।'),
    'নম্বর সংরক্ষণ করা যায়নি।'
  );
  assert.equal(formatFirestoreErrorMessageBn(null), DEFAULT_GENERIC_ERROR_BN);
});
