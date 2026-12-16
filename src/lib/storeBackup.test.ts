import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStoreBackupFilePrefix,
  buildStoreFullBackupJson,
  buildStoreSessionsCsv,
  buildStoreSmsCsv,
  buildStoreTransactionsCsv,
} from './storeBackup';
import { buildEmptyEnabledMap, buildEmptyPaymentAccounts } from './checkoutFlow';
import type { PayDeviceDoc, PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import { DEFAULT_STORE_ACCENT } from '../types/payment';

function makeStore(overrides: Partial<PayStoreDoc> = {}): PayStoreDoc {
  const accounts = buildEmptyPaymentAccounts();
  accounts.bkash = [{ number: '01711112222', type: 'personal', active: true }];
  const enabled = buildEmptyEnabledMap();
  enabled.bkash = true;
  return {
    id: 'store_abc',
    accountId: 'acc_1',
    name: 'PayVerify Subscription',
    nameEn: 'PayVerify Subscription',
    type: 'customer',
    numbers: { bkash: '01711112222', nagad: '', rocket: '', upay: '' },
    numberEnabled: enabled,
    paymentAccounts: accounts,
    paymentCategories: { mobileBanking: true, card: false, bank: true, banglaQr: false },
    bankDetails: {
      bankName: 'City Bank',
      accountName: 'Owner',
      accountNumber: '1234567890',
      branch: 'Banani',
      routingNumber: '225260431',
    },
    banglaQr: { merchantId: 'BQR-01', qrImageDataUrl: '' },
    uniquePaisa: true,
    sessionMinutes: 15,
    storeKeyHash: 'hash_demo_store_key',
    storeKeyLegacy: false,
    webhookUrl: 'https://shop.example.com/hook',
    webhookSecretSet: true,
    webhookSecretTail: 'BuXn',
    lastWebhook: null,
    logoUrl: '',
    logoDataUrl: '',
    websiteUrl: 'https://shop.example.com',
    socialLinks: { facebook: '', whatsapp: '', telegram: '', youtube: '', instagram: '' },
    accentColor: DEFAULT_STORE_ACCENT,
    memberRoles: {},
    memberEmails: {},
    memberUids: [],
    status: 'active',
    suspended: false,
    apiCredential: {
      key: 'pv_live_demo123456789',
      secretMasked: 'pvs_••••9999',
      secretHash: 'hash_demo_api_secret',
      createdAtMs: 1700000000000,
    },
    createdAtMs: 1700000000000,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PaySessionDoc> = {}): PaySessionDoc {
  return {
    id: 'sess_1',
    accountId: 'acc_1',
    storeId: 'store_abc',
    orderId: 'ORD-101',
    displayOrderId: 'PA-1001',
    method: 'bkash',
    number: '01711112222',
    amountPaisa: 14900,
    payablePaisa: 14904,
    status: 'paid',
    trxId: 'TX123456',
    sender: '01800000000',
    createdAtMs: 1700000000000,
    expiresAtMs: 1700000900000,
    paidAtMs: 1700000120000,
    source: 'kenax',
    manual: false,
    ...overrides,
  };
}

test('storeBackup exports formula-safe CSVs and secret-safe JSON backup with routingNumber', () => {
  const store = makeStore();
  const paid = makeSession({ orderId: '=CMD()', manualNote: '+FORMULA' });
  const waiting = makeSession({ id: 'sess_2', status: 'waiting', trxId: null, paidAtMs: null });
  const sms: PaySmsDoc = {
    id: 'sms_1',
    accountId: 'acc_1',
    storeId: 'store_abc',
    method: 'bkash',
    amountPaisa: 14904,
    sender: '01800000000',
    receiverNumber: '01711112222',
    trxId: 'TX123456',
    smsTimeMs: 1700000100000,
    receivedAtMs: 1700000110000,
    raw: '@RAW_SMS_TEXT',
    matchResult: 'matched',
    matched: true,
    sessionId: 'sess_1',
  };
  const device: PayDeviceDoc = {
    id: 'dev_1',
    accountId: 'acc_1',
    storeId: 'store_abc',
    name: 'Pixel 8',
    keyHash: 'hash_demo_device_key',
    createdAtMs: 1700000000000,
    lastSeenAtMs: 1700000500000,
    active: true,
  };

  assert.ok(buildStoreBackupFilePrefix(store).startsWith('payverify_payverify_subscription_'));

  const txRes = buildStoreTransactionsCsv(store, [paid, waiting]);
  assert.equal(txRes.rowCount, 1);
  assert.ok(txRes.csv.includes("'=CMD()"));
  assert.ok(txRes.csv.includes('TX123456'));
  assert.ok(!txRes.csv.includes('sess_2'));

  const sessRes = buildStoreSessionsCsv(store, [paid, waiting]);
  assert.equal(sessRes.rowCount, 2);
  assert.ok(sessRes.csv.includes('PA-1001'));
  assert.ok(sessRes.csv.includes('waiting'));

  const smsRes = buildStoreSmsCsv(store, [sms]);
  assert.equal(smsRes.rowCount, 1);
  assert.ok(smsRes.csv.includes("'@RAW_SMS_TEXT"));
  assert.ok(smsRes.csv.includes('matched'));

  const { json } = buildStoreFullBackupJson({
    store,
    sessions: [paid, waiting],
    smsList: [sms],
    devices: [device],
    exportedAtMs: 1700001000000,
  });
  const parsed = JSON.parse(json);
  assert.equal(parsed.store.bankDetails.routingNumber, '225260431');
  assert.equal(parsed.counts.sessions, 2);
  assert.equal(parsed.counts.paidTransactions, 1);
  assert.equal(parsed.counts.smsLogs, 1);
  assert.equal(parsed.counts.devices, 1);
  // Raw API key is masked and no hashes/raw secrets leak
  assert.ok(!json.includes('pv_live_demo123456789'));
  assert.ok(parsed.store.apiKeyMasked.includes('••••'));
  assert.equal(parsed.store.webhookSecretTail, 'BuXn');
});
