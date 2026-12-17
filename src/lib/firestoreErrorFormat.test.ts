import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CREATE_PERMISSION_DENIED_BN,
  DEFAULT_DELETE_PERMISSION_DENIED_BN,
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

test('formatFirestoreErrorMessageBn distinguishes create and delete permission errors from update errors', () => {
  const createMsg = formatFirestoreErrorMessageBn(
    { code: 'permission-denied', message: 'Missing or insufficient permissions.' },
    'নতুন স্টোর তৈরি করা যায়নি।',
    'create'
  );
  assert.equal(createMsg, DEFAULT_CREATE_PERMISSION_DENIED_BN);
  assert.ok(!createMsg.includes('পরিবর্তন করার অনুমতি'));

  const deleteMsg = formatFirestoreErrorMessageBn(
    { code: 'permission-denied', message: 'Missing or insufficient permissions.' },
    'স্টোর মুছে ফেলা যায়নি।',
    'delete'
  );
  assert.equal(deleteMsg, DEFAULT_DELETE_PERMISSION_DENIED_BN);
});

