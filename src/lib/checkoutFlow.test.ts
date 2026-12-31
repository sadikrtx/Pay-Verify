import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildWorkerSessionStatusResponse,
  buildWorkerStoreCheckoutPayload,
  default as paymentWorker,
  evaluateWorkerSessionCancel,
  evaluateWorkerSmsMatch,
  sanitizeWorkerRedirectUrl,
  validateWorkerStoreSettingsPayload,
  validateWorkerStoreWebhookPayload,
} from '../../worker/payment-worker.js';
import {
  buildActionHeadlineBn,
  buildActionStepsBn,
  buildCompactThreeStepsBn,
  buildEmptyEnabledMap,
  buildEmptyPaymentAccounts,
  buildFatalRetryFeedbackBn,
  buildMerchantReturnUrl,
  buildPaymentSlipFileName,
  buildTrxIdHintBn,
  BUTTON_WAITING_LABEL_BN,
  CLAIM_ACTIVE_POLL_INTERVAL_MS,
  CLAIM_BACKGROUND_POLL_INTERVAL_MS,
  CLAIM_WAIT_TIMEOUT_MS,
  computeClaimWaitProgress,
  computeSquareCropRect,
  DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS,
  DEFAULT_CLAIM_WAIT_SECONDS,
  DEFAULT_PAYMENT_PAGE_THEME,
  DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS,
  deleteMethodNumberRow,
  enforceEnabledRequiresSavedNumber,
  evaluateShopReturnUrl,
  formatBanglaTaka,
  formatClaimAmountMismatchBn,
  formatClaimFailureHeadlineBn,
  formatCopyableAmount,
  formatStoreWebsiteDisplay,
  getStoreInitials,
  hasConfiguredBanglaQr,
  hasConfiguredBankDetails,
  hasSavedNumberForMethod,
  isValidLogoDataUrl,
  mapFailureReasonBn,
  maskSenderPhone,
  matchesSessionOrderSearch,
  NO_RETURN_URL_GUIDANCE_BN,
  normalizeClaimWaitSeconds,
  normalizePaymentAccounts,
  normalizePaymentActionType,
  normalizePaymentPageTheme,
  normalizeRedirectDelaySeconds,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
  normalizeStoreThemeLookupName,
  PAID_REDIRECT_DELAY_SECONDS,
  parseCustomInstructionLines,
  PAYMENT_PAGE_THEME_LABELS_BN,
  PAYMENT_PAGE_THEMES,
  PRE_CLAIM_POLL_INTERVAL_MS,
  resolveClaimPollOutcome,
  resolveDisplayOrderId,
  resolveEffectiveCheckoutTheme,
  resolveEnabledPaymentCategories,
  resolveHostedCheckoutEffectiveStep,
  resolveMerchantReturnTarget,
  resolvePrimaryOrderId,
  resolveSecondaryMerchantOrderId,
  resolveSessionCheckoutOptions,
  resolveStoreCheckoutOptions,
  sanitizeBuyerFacingErrorBn,
  saveMethodNumberRow,
  syncLegacyNumbersFromAccounts,
  toggleStoreMethodEnabled,
  UNSAFE_RETURN_URL_MSG_BN,
  validateClaimWaitSecondsInput,
  validateRedirectDelaySecondsInput,
  validateSenderPhone,
  validateStoreBanglaQr,
  validateStoreBankDetails,
  validateStoreWalletNumber,
  validateStoreWebsiteUrl,
  validateTrxId,
} from './checkoutFlow.ts';
import { cancelSessionPublic, createWorkerSession, fetchSessionStatus } from './workerClient.ts';
import { buildPaymentSlipData } from './paymentSlip.ts';
import { mapPlatformConfig, mapSession, mapStore } from './storeMappers.ts';
import type { PayStoreDoc, WorkerSessionStatusResponse } from '../types/payment.ts';

describe('checkoutFlow pure logic', () => {
  it('formats exact Bangla Taka with and without paisa and copyable numeric string', () => {
    assert.equal(formatBanglaTaka(125000), '৳১,২৫০');
    assert.equal(formatBanglaTaka(125037), '৳১,২৫০.৩৭');
    assert.equal(formatBanglaTaka(50005), '৳৫০০.০৫');
    assert.equal(formatCopyableAmount(125000), '1250');
    assert.equal(formatCopyableAmount(125037), '1250.37');
  });

  it('validates Transaction ID cleanly and normalizes uppercase', () => {
    const ok = validateTrxId('  ab9k3m2p1q  ');
    assert.equal(ok.valid, true);
    assert.equal(ok.normalized, 'AB9K3M2P1Q');
    assert.equal(ok.errorBn, null);

    const tooShort = validateTrxId('AB12');
    assert.equal(tooShort.valid, false);
    assert.ok(tooShort.errorBn);

    const badChars = validateTrxId('TRX@12345!');
    assert.equal(badChars.valid, false);
  });

  it('validates BD sender phone numbers and rejects invalid ones', () => {
    assert.equal(validateSenderPhone('01712345678').valid, true);
    assert.equal(validateSenderPhone('+8801812345678').normalized, '01812345678');
    assert.equal(validateSenderPhone('01712-345678').normalized, '01712345678');
    assert.equal(validateSenderPhone('12345').valid, false);
    assert.equal(validateSenderPhone('').valid, false);
  });

  it('normalizes multi-number paymentAccounts with actionType migration defaults and customInstruction', () => {
    const accounts = normalizePaymentAccounts(
      {
        bkash: [
          { number: '+8801711000001', type: 'personal', active: true },
          { number: '01711000001', type: 'agent', active: true }, // duplicate ignored
          {
            number: '01711000002',
            type: 'agent',
            actionType: 'cash_in',
            customInstruction: '  দোকানে গিয়ে ক্যাশ ইন করুন\nতারপর TrxID দিন  ',
            active: true,
          },
        ],
        nagad: [],
        rocket: [{ number: '01811000003', type: 'agent', active: true }],
      },
      { bkash: '01799999999', nagad: '01911000004', rocket: '', upay: '' }
    );

    assert.equal(accounts.bkash.length, 2);
    assert.equal(accounts.bkash[0].number, '01711000001');
    assert.equal(accounts.bkash[0].actionType, 'send_money');
    assert.equal(accounts.bkash[1].type, 'agent');
    assert.equal(accounts.bkash[1].actionType, 'cash_in');
    assert.equal(
      accounts.bkash[1].customInstruction,
      'দোকানে গিয়ে ক্যাশ ইন করুন\nতারপর TrxID দিন'
    );
    assert.equal(accounts.nagad.length, 1);
    assert.equal(accounts.nagad[0].number, '01911000004');
    assert.equal(accounts.nagad[0].actionType, 'send_money');
    assert.equal(accounts.rocket[0].type, 'agent');
    assert.equal(accounts.rocket[0].actionType, 'cash_out');

    const legacy = syncLegacyNumbersFromAccounts(accounts, '01600000000');
    assert.equal(legacy.bkash, '01711000001');
    assert.equal(legacy.nagad, '01911000004');
    assert.equal(legacy.rocket, '01811000003');
    assert.equal(legacy.upay, '');
  });

  it('produces exact Bangla headlines, distinct steps with USSD dial codes, TrxID hints, and zero fee mentions', () => {
    assert.equal(buildActionHeadlineBn('send_money', '৳৫০০'), 'এই নম্বরে ৳৫০০ সেন্ড মানি করুন');
    assert.equal(buildActionHeadlineBn('cash_in', '৳৫০০'), 'এই নম্বরে ৳৫০০ ক্যাশ ইন করুন');
    assert.equal(buildActionHeadlineBn('cash_out', '৳৫০০'), 'এই নম্বরে ৳৫০০ ক্যাশ আউট করুন');
    assert.equal(buildActionHeadlineBn('payment', '৳৫০০'), 'এই নম্বরে ৳৫০০ পেমেন্ট করুন');

    const bkashSend = buildActionStepsBn('bkash', 'send_money', '৳৫০০', '01711000001');
    const nagadCashIn = buildActionStepsBn('nagad', 'cash_in', '৳৫০০', '01811000002');
    const rocketCashOut = buildActionStepsBn('rocket', 'cash_out', '৳৫০০', '01911000003');
    const upayPayment = buildActionStepsBn('upay', 'payment', '৳৫০০', '01611000004');

    assert.ok(bkashSend.join(' ').includes('*247#'));
    assert.ok(nagadCashIn.join(' ').includes('*167#'));
    assert.ok(rocketCashOut.join(' ').includes('*322#'));
    assert.ok(upayPayment.join(' ').includes('*268#'));

    const allTexts = [
      ...bkashSend,
      ...nagadCashIn,
      ...rocketCashOut,
      ...upayPayment,
      buildTrxIdHintBn('send_money'),
      buildTrxIdHintBn('cash_in'),
      buildTrxIdHintBn('cash_out'),
      buildTrxIdHintBn('payment'),
    ].join(' ');
    assert.equal(/চার্জ|ফি|charge|fee/i.test(allTexts), false);

    assert.notEqual(bkashSend.join('|'), nagadCashIn.join('|'));
    assert.notEqual(nagadCashIn.join('|'), rocketCashOut.join('|'));
    assert.notEqual(rocketCashOut.join('|'), upayPayment.join('|'));
    assert.match(buildTrxIdHintBn('cash_in'), /এজেন্ট/);
    assert.match(buildTrxIdHintBn('cash_out'), /ক্যাশ আউটের/);
  });

  it('parses custom instruction lines and defaults missing actionType cleanly', () => {
    assert.equal(normalizePaymentActionType(undefined, 'agent'), 'cash_out');
    assert.equal(normalizePaymentActionType(undefined, 'personal'), 'send_money');
    assert.equal(normalizePaymentActionType('payment', 'personal'), 'payment');
    assert.deepEqual(parseCustomInstructionLines('  প্রথম লাইন\n\nদ্বিতীয় লাইন  '), [
      'প্রথম লাইন',
      'দ্বিতীয় লাইন',
    ]);
    assert.deepEqual(parseCustomInstructionLines('   '), []);
  });

  it('filters out disabled methods in resolveStoreCheckoutOptions and preserves actionType + customInstruction', () => {
    const store = {
      numberEnabled: { bkash: true, nagad: false, rocket: true, upay: false },
      numbers: { bkash: '01711000001', nagad: '01811000002', rocket: '01911000003', upay: '' },
      paymentAccounts: {
        bkash: [
          {
            number: '01711000001',
            type: 'personal',
            actionType: 'payment',
            customInstruction: 'মার্চেন্ট পেমেন্ট অপশন থেকে পে করুন',
            active: true,
          },
        ],
        nagad: [{ number: '01811000002', type: 'agent', active: true }],
        rocket: [{ number: '01911000003', type: 'agent', active: true }],
      },
    } as Pick<PayStoreDoc, 'numberEnabled' | 'numbers' | 'paymentAccounts'>;

    const options = resolveStoreCheckoutOptions(store);
    assert.deepEqual(
      options.map((o) => o.method),
      ['bkash', 'rocket']
    );
    assert.equal(options[0].actionType, 'payment');
    assert.equal(options[0].customInstruction, 'মার্চেন্ট পেমেন্ট অপশন থেকে পে করুন');
    assert.equal(options[1].type, 'agent');
    assert.equal(options[1].actionType, 'cash_out');
  });

  it('resolves session checkout options strictly from session payload including actionType and customInstruction', () => {
    const multiSession: WorkerSessionStatusResponse = {
      status: 'waiting',
      method: 'bkash',
      number: '01711000001',
      payablePaisa: 120000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'কেনাএক্স',
      enabledMethods: ['bkash', 'rocket'],
      methodNumbers: {
        bkash: { number: '01711000001', type: 'personal', actionType: 'cash_in' },
        nagad: { number: '01811000002', type: 'agent' },
        rocket: { number: '01911000003', type: 'agent' },
      },
    };
    const resolved = resolveSessionCheckoutOptions(multiSession);
    assert.deepEqual(
      resolved.map((o) => o.method),
      ['bkash', 'rocket']
    );
    assert.equal(resolved[0].actionType, 'cash_in');
    assert.equal(resolved[1].actionType, 'cash_out');
  });

  it('builds safe merchant return URLs with status parameters and blocks javascript: URLs', () => {
    const paidUrl = buildMerchantReturnUrl('https://shop.example.com/checkout/callback?ref=1', {
      status: 'paid',
      sessionId: 'sess_100',
      orderId: 'ORD-55',
      trxId: 'TRX998877',
      method: 'bkash',
    });
    assert.ok(paidUrl);
    const parsed = new URL(paidUrl!);
    assert.equal(parsed.searchParams.get('ref'), '1');
    assert.equal(parsed.searchParams.get('status'), 'paid');
    assert.equal(parsed.searchParams.get('orderId'), 'ORD-55');
    assert.equal(parsed.searchParams.get('trxId'), 'TRX998877');

    assert.equal(
      buildMerchantReturnUrl('javascript:alert(1)', { status: 'failed', sessionId: 's1' }),
      null
    );
  });

  it('maps failure reasons to clear Bangla explanations and validates logo data URLs', () => {
    assert.match(mapFailureReasonBn('duplicate_trxid').headline, /আগেই ব্যবহার/);
    assert.match(mapFailureReasonBn('amount_mismatch').headline, /টাকার পরিমাণ/);
    assert.equal(getStoreInitials('কেনাএক্স', 'KenaX BD'), 'KB');
    assert.equal(isValidLogoDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(isValidLogoDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  });

  it('resolves Upay when explicitly included in a Worker session payload', () => {
    const upaySession: WorkerSessionStatusResponse = {
      status: 'waiting',
      method: 'upay',
      number: '01611000004',
      payablePaisa: 50000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'ডেমো শপ',
      enabledMethods: ['bkash', 'nagad', 'rocket', 'upay'],
      methodNumbers: {
        bkash: { number: '01711000001', type: 'personal' },
        nagad: { number: '01811000002', type: 'agent' },
        rocket: { number: '01911000003', type: 'agent' },
        upay: { number: '01611000004', type: 'personal', actionType: 'payment' },
      },
    };
    const resolved = resolveSessionCheckoutOptions(upaySession);
    assert.deepEqual(
      resolved.map((o) => o.method),
      ['bkash', 'nagad', 'rocket', 'upay']
    );
    assert.equal(resolved[3].number, '01611000004');
    assert.equal(resolved[3].actionType, 'payment');
  });

  // ─── A7 SCENARIOS (a)–(h) ─────────────────────────────────────────────────

  it('(a) unconfigured methods initialize empty & OFF and cannot be ON with 0 saved numbers', () => {
    const emptyAccounts = buildEmptyPaymentAccounts();
    const emptyEnabled = buildEmptyEnabledMap();
    assert.deepEqual(emptyAccounts, { bkash: [], nagad: [], rocket: [], upay: [] });
    assert.deepEqual(emptyEnabled, { bkash: false, nagad: false, rocket: false, upay: false });
    assert.equal(hasSavedNumberForMethod(emptyAccounts, 'bkash'), false);

    // Even if someone passes enabled: true for a method with 0 saved numbers, invariant forces OFF
    const enforced = enforceEnabledRequiresSavedNumber(
      { bkash: true, nagad: true, rocket: true, upay: true },
      emptyAccounts
    );
    assert.deepEqual(enforced, { bkash: false, nagad: false, rocket: false, upay: false });
  });

  it('(b) saving a valid number stores normalized entry and preserves OFF toggle (no silent enable)', () => {
    const emptyAccounts = buildEmptyPaymentAccounts();
    const emptyEnabled = buildEmptyEnabledMap();

    const saved = saveMethodNumberRow({
      accounts: emptyAccounts,
      enabled: emptyEnabled,
      method: 'bkash',
      rowIndex: null,
      draft: {
        number: '+8801711-223344',
        type: 'personal',
        actionType: 'send_money',
        customInstruction: '',
        active: true,
      },
    });

    assert.equal(saved.ok, true);
    assert.equal(saved.errorBn, null);
    assert.equal(saved.savedIndex, 0);
    assert.equal(saved.accounts.bkash.length, 1);
    assert.equal(saved.accounts.bkash[0].number, '01711223344');
    // Must stay OFF until merchant explicitly turns ON
    assert.equal(saved.enabled.bkash, false);
    assert.deepEqual(syncLegacyNumbersFromAccounts(saved.accounts), {
      bkash: '01711223344',
      nagad: '',
      rocket: '',
      upay: '',
    });
  });

  it('(c) invalid or duplicate numbers return Bangla error and leave saved accounts unchanged', () => {
    const existingAccounts = {
      ...buildEmptyPaymentAccounts(),
      bkash: [{ number: '01711223344', type: 'personal' as const, actionType: 'send_money' as const, active: true }],
    };

    const invalidCheck = validateStoreWalletNumber('12345', existingAccounts.bkash, null);
    assert.equal(invalidCheck.valid, false);
    assert.match(invalidCheck.errorBn || '', /১১ ডিজিটের/);

    const failedSave = saveMethodNumberRow({
      accounts: existingAccounts,
      enabled: { bkash: true, nagad: false, rocket: false, upay: false },
      method: 'bkash',
      rowIndex: null,
      draft: { number: 'abc', type: 'personal', actionType: 'send_money', active: true },
    });
    assert.equal(failedSave.ok, false);
    assert.match(failedSave.errorBn || '', /১১ ডিজিটের/);
    assert.equal(failedSave.accounts.bkash.length, 1);
    assert.equal(failedSave.accounts.bkash[0].number, '01711223344');

    const dupSave = saveMethodNumberRow({
      accounts: existingAccounts,
      enabled: { bkash: true, nagad: false, rocket: false, upay: false },
      method: 'bkash',
      rowIndex: null,
      draft: { number: '01711223344', type: 'agent', actionType: 'cash_out', active: true },
    });
    assert.equal(dupSave.ok, false);
    assert.match(dupSave.errorBn || '', /ইতিমধ্যেই সংরক্ষিত/);
  });

  it('(d) editing an existing saved row updates only that row and preserves custom metadata', () => {
    const startAccounts = {
      ...buildEmptyPaymentAccounts(),
      bkash: [
        { number: '01711223344', type: 'personal' as const, actionType: 'send_money' as const, active: true },
        { number: '01755667788', type: 'agent' as const, actionType: 'cash_out' as const, active: true },
      ],
    };

    const edited = saveMethodNumberRow({
      accounts: startAccounts,
      enabled: { bkash: true, nagad: false, rocket: false, upay: false },
      method: 'bkash',
      rowIndex: 0,
      draft: {
        number: '01799887766',
        type: 'agent',
        actionType: 'payment',
        customInstruction: 'মার্চেন্ট পেমেন্ট ব্যবহার করুন',
        active: true,
      },
    });

    assert.equal(edited.ok, true);
    assert.equal(edited.savedIndex, 0);
    assert.equal(edited.accounts.bkash[0].number, '01799887766');
    assert.equal(edited.accounts.bkash[0].actionType, 'payment');
    assert.equal(edited.accounts.bkash[0].customInstruction, 'মার্চেন্ট পেমেন্ট ব্যবহার করুন');
    assert.equal(edited.accounts.bkash[1].number, '01755667788');
  });

  it('(e) deleting the last saved number returns method to empty state and forces OFF', () => {
    const startAccounts = {
      ...buildEmptyPaymentAccounts(),
      bkash: [{ number: '01711223344', type: 'personal' as const, actionType: 'send_money' as const, active: true }],
      nagad: [{ number: '01811223344', type: 'personal' as const, actionType: 'send_money' as const, active: true }],
    };
    const startEnabled = { bkash: true, nagad: true, rocket: false, upay: false };

    const afterDelete = deleteMethodNumberRow({
      accounts: startAccounts,
      enabled: startEnabled,
      method: 'bkash',
      rowIndex: 0,
    });

    assert.equal(afterDelete.becameEmpty, true);
    assert.equal(afterDelete.accounts.bkash.length, 0);
    assert.equal(afterDelete.enabled.bkash, false);
    assert.equal(afterDelete.enabled.nagad, true);
    assert.equal(syncLegacyNumbersFromAccounts(afterDelete.accounts).bkash, '');
  });

  it('(f)+(g)+(h) Smart toggle blocks 0-number ON, preserves numbers on OFF with inline note, and strictly excludes OFF methods from storefront & Worker payload', () => {
    // 1) Toggle blocked with 0 saved numbers
    const blocked = toggleStoreMethodEnabled({
      accounts: buildEmptyPaymentAccounts(),
      enabled: buildEmptyEnabledMap(),
      method: 'bkash',
    });
    assert.equal(blocked.changed, false);
    assert.equal(blocked.blockedReasonBn, 'আগে নম্বর সংরক্ষণ করুন');
    assert.equal(blocked.enabled.bkash, false);

    // 2) Store has both bKash and Nagad saved; bKash toggled OFF, Nagad stays ON
    const storeAccounts = {
      ...buildEmptyPaymentAccounts(),
      bkash: [{ number: '01711223344', type: 'personal' as const, actionType: 'send_money' as const, active: true }],
      nagad: [{ number: '01811223344', type: 'agent' as const, actionType: 'cash_in' as const, active: true }],
    };

    const turnedOff = toggleStoreMethodEnabled({
      accounts: storeAccounts,
      enabled: { bkash: true, nagad: true, rocket: false, upay: false },
      method: 'bkash',
    });
    assert.equal(turnedOff.changed, true);
    assert.equal(turnedOff.turnedOffWithNumbers, true);
    assert.equal(turnedOff.inlineNoteBn, 'কাস্টমাররা এই মাধ্যমটি আর দেখতে পাবেন না');
    assert.equal(turnedOff.enabled.bkash, false);
    assert.equal(turnedOff.enabled.nagad, true);
    // Saved bKash number stays preserved intact in storeAccounts
    assert.equal(storeAccounts.bkash[0].number, '01711223344');

    // 3) Storefront & Worker payload strictly show ONLY Nagad (bKash completely absent)
    const storeSnapshot = {
      numberEnabled: turnedOff.enabled,
      numbers: syncLegacyNumbersFromAccounts(storeAccounts),
      paymentAccounts: storeAccounts,
    };
    const storefrontOptions = resolveStoreCheckoutOptions(storeSnapshot);
    assert.deepEqual(
      storefrontOptions.map((o) => o.method),
      ['nagad']
    );

    const workerPayload = buildWorkerStoreCheckoutPayload(storeSnapshot) as {
      enabledMethods: string[];
      methodNumbers: Record<string, { number: string; type: string; actionType?: string } | undefined>;
    };
    assert.deepEqual(workerPayload.enabledMethods, ['nagad']);
    assert.equal(workerPayload.methodNumbers.bkash, undefined);
    assert.equal(workerPayload.methodNumbers.nagad?.number, '01811223344');
    assert.equal(workerPayload.methodNumbers.nagad?.actionType, 'cash_in');

    // 4) Session resolver NEVER falls back to legacy session.method when enabledMethods excludes it or is empty
    const strictEmptySession = resolveSessionCheckoutOptions({
      status: 'waiting',
      method: 'bkash',
      number: '01711223344',
      payablePaisa: 50000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'ডেমো শপ',
      enabledMethods: [],
      methodNumbers: {
        bkash: { number: '01711223344', type: 'personal' },
      },
    });
    assert.deepEqual(strictEmptySession, []);

    // 5) Turning bKash back ON restores it immediately with saved number intact
    const turnedBackOn = toggleStoreMethodEnabled({
      accounts: storeAccounts,
      enabled: turnedOff.enabled,
      method: 'bkash',
    });
    assert.equal(turnedBackOn.changed, true);
    assert.equal(turnedBackOn.enabled.bkash, true);

    const restoredOptions = resolveStoreCheckoutOptions({
      numberEnabled: turnedBackOn.enabled,
      numbers: syncLegacyNumbersFromAccounts(storeAccounts),
      paymentAccounts: storeAccounts,
    });
    assert.deepEqual(
      restoredOptions.map((o) => o.method),
      ['bkash', 'nagad']
    );
    assert.equal(restoredOptions[0].number, '01711223344');
  });

  it('validates optional https website URLs, computes square crop rects, and maps store branding', () => {
    // Blank website is valid and optional
    const blank = validateStoreWebsiteUrl('   ');
    assert.equal(blank.valid, true);
    assert.equal(blank.normalized, '');

    // Root URL normalized without trailing slash
    const rootOk = validateStoreWebsiteUrl(' https://www.myshop.com.bd/ ');
    assert.equal(rootOk.valid, true);
    assert.equal(rootOk.normalized, 'https://www.myshop.com.bd');
    assert.equal(formatStoreWebsiteDisplay(rootOk.normalized), 'myshop.com.bd');

    // Deep path preserved
    const pathOk = validateStoreWebsiteUrl('https://shop.example.com/deals?ref=1');
    assert.equal(pathOk.valid, true);
    assert.equal(pathOk.normalized, 'https://shop.example.com/deals?ref=1');

    // Non-https, spaces, and invalid host rejected
    assert.equal(validateStoreWebsiteUrl('http://myshop.com').valid, false);
    assert.equal(validateStoreWebsiteUrl('javascript:alert(1)').valid, false);
    assert.equal(validateStoreWebsiteUrl('https://localhost').valid, false);
    assert.equal(validateStoreWebsiteUrl('https://bad domain.com').valid, false);

    // Square crop centers landscape and portrait dimensions
    assert.deepEqual(computeSquareCropRect(400, 200), { sx: 100, sy: 0, side: 200 });
    assert.deepEqual(computeSquareCropRect(180, 300), { sx: 0, sy: 60, side: 180 });
    assert.deepEqual(computeSquareCropRect(160, 160), { sx: 0, sy: 0, side: 160 });

    // Store mapper preserves logoDataUrl & validated https websiteUrl, drops invalid websiteUrl
    const mappedValid = mapStore('st_logo_1', {
      accountId: 'acc_1',
      name: 'টেস্ট শপ',
      logoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      websiteUrl: 'https://testshop.example.com/',
    });
    assert.equal(mappedValid.logoDataUrl, 'data:image/png;base64,iVBORw0KGgo=');
    assert.equal(mappedValid.websiteUrl, 'https://testshop.example.com');

    const mappedInvalidWeb = mapStore('st_logo_2', {
      accountId: 'acc_1',
      name: 'টেস্ট শপ ২',
      websiteUrl: 'http://insecure.example.com',
    });
    assert.equal(mappedInvalidWeb.websiteUrl, '');
  });

  it('resolves Worker v5.8 methods array, respects methodLocked, and falls back for legacy sessions', () => {
    // 1. All four methods present in methods array -> all 4 returned in order with per-method numbers
    const allFour = resolveSessionCheckoutOptions({
      status: 'waiting',
      method: 'bkash',
      number: '01711000001',
      methods: [
        { method: 'bkash', number: '01711000001' },
        { method: 'nagad', number: '01811000002' },
        { method: 'rocket', number: '01911000003' },
        { method: 'upay', number: '01611000004' },
      ],
      methodLocked: false,
      payablePaisa: 95000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'মাল্টি মেথড শপ',
    });
    assert.deepEqual(
      allFour.map((o) => ({ method: o.method, number: o.number })),
      [
        { method: 'bkash', number: '01711000001' },
        { method: 'nagad', number: '01811000002' },
        { method: 'rocket', number: '01911000003' },
        { method: 'upay', number: '01611000004' },
      ]
    );

    // 2. Subset in methods array -> methods not in the list are not shown
    const twoMethods = resolveSessionCheckoutOptions({
      status: 'waiting',
      method: 'nagad',
      number: '01811000002',
      methods: [
        { method: 'nagad', number: '01811000002' },
        { method: 'upay', number: '01611000004' },
      ],
      methodLocked: false,
      payablePaisa: 40000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'নগদ উপায় শপ',
    });
    assert.deepEqual(
      twoMethods.map((o) => o.method),
      ['nagad', 'upay']
    );

    // 3. methodLocked: true -> returns ONLY the session's locked method even when methods has multiple entries
    const lockedOnly = resolveSessionCheckoutOptions({
      status: 'waiting',
      method: 'rocket',
      number: '01911000003',
      methods: [
        { method: 'bkash', number: '01711000001' },
        { method: 'rocket', number: '01911000003' },
      ],
      methodLocked: true,
      payablePaisa: 40000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'লকড শপ',
    });
    assert.deepEqual(
      lockedOnly.map((o) => ({ method: o.method, number: o.number })),
      [{ method: 'rocket', number: '01911000003' }]
    );

    // 4. Old session with missing or empty methods falls back to single method/number
    const legacyFallback = resolveSessionCheckoutOptions({
      status: 'waiting',
      method: 'bkash',
      number: '01711000001',
      methods: [],
      payablePaisa: 40000,
      expiresAt: Date.now() + 600_000,
      trxId: null,
      storeName: 'পুরনো সেশন শপ',
    });
    assert.deepEqual(
      legacyFallback.map((o) => ({ method: o.method, number: o.number })),
      [{ method: 'bkash', number: '01711000001' }]
    );
  });

  it('resolves claim result states with configurable claimWaitSeconds (default 30s, custom 15s), progress, validation, and late SMS paid flip', () => {
    assert.equal(DEFAULT_CLAIM_WAIT_SECONDS, 30);
    assert.equal(CLAIM_WAIT_TIMEOUT_MS, 30_000);
    assert.equal(CLAIM_ACTIVE_POLL_INTERVAL_MS, 3_000);
    assert.equal(CLAIM_BACKGROUND_POLL_INTERVAL_MS, 10_000);
    assert.equal(PAID_REDIRECT_DELAY_SECONDS, 5);

    const t0 = 1_750_000_000_000;
    const expiresAt = t0 + 15 * 60_000;

    // 1. Default 30s: random TrxID stays waiting at 29s and flips to not_found at 30s
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        nowMs: t0 + 29_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'waiting'
    );
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        nowMs: t0 + 30_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'not_found'
    );

    // 2. Owner-configured 15s: waits until 14s, flips to not_found at 15s
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        claimWaitSeconds: 15,
        nowMs: t0 + 14_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'waiting'
    );
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        claimWaitSeconds: 15,
        nowMs: t0 + 15_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'not_found'
    );

    // 3. Clicking "আবার যাচাই করুন" resets waitAnchorMs so polling resumes cleanly
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0 + 35_000,
        claimWaitSeconds: 30,
        nowMs: t0 + 50_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'waiting'
    );

    // 4. failureReason while status is still 'waiting' immediately stops spinner -> 'failed'
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        failureReason: 'amount_mismatch',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        nowMs: t0 + 5_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'failed'
    );
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        failureReason: 'trxid_used',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        nowMs: t0 + 5_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: true,
      }),
      'failed'
    );

    // 5. Late SMS during background polling on not_found flips directly to 'paid'
    assert.equal(
      resolveClaimPollOutcome({
        status: 'paid',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        claimWaitSeconds: 15,
        nowMs: t0 + 140_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: false,
      }),
      'paid'
    );

    // 6. Expired status or clock past expiry flips to 'expired'
    assert.equal(
      resolveClaimPollOutcome({
        status: 'waiting',
        claimedAtMs: t0,
        waitAnchorMs: t0,
        nowMs: expiresAt + 1_000,
        expiresAtMs: expiresAt,
        hasActiveClaim: true,
        isVerifying: false,
      }),
      'expired'
    );

    // 7. Normalization, Super Admin validation (10..300), progress helper, and mapPlatformConfig persistence
    assert.equal(normalizeClaimWaitSeconds(undefined), 30);
    assert.equal(normalizeClaimWaitSeconds(5), 10);
    assert.equal(normalizeClaimWaitSeconds(500), 300);
    assert.equal(normalizeClaimWaitSeconds(15), 15);
    assert.equal(validateClaimWaitSecondsInput('15').valid, true);
    assert.equal(validateClaimWaitSecondsInput('১৫').value, 15);
    assert.equal(validateClaimWaitSecondsInput('9').valid, false);
    assert.equal(validateClaimWaitSecondsInput('301').valid, false);
    assert.equal(validateClaimWaitSecondsInput('').valid, false);
    assert.deepEqual(computeClaimWaitProgress(15_000, 30), {
      totalSeconds: 30,
      remainingSeconds: 15,
      progressPct: 50,
    });
    assert.equal(mapPlatformConfig({ workerBaseUrl: 'https://w.example.com' }).claimWaitSeconds, 30);
    assert.equal(
      mapPlatformConfig({ workerBaseUrl: 'https://w.example.com', claimWaitSeconds: 15 }).claimWaitSeconds,
      15
    );

    // 8. Exact Bangla copy for amount_mismatch and trxid_used
    assert.equal(
      formatClaimAmountMismatchBn(45_000, 50_000),
      'পরিমাণ মেলেনি — পাঠানো হয়েছে ৳৪৫০, দরকার ৳৫০০'
    );
    assert.equal(
      formatClaimFailureHeadlineBn('amount_mismatch', 50_000, 45_000),
      'পরিমাণ মেলেনি — পাঠানো হয়েছে ৳৪৫০, দরকার ৳৫০০'
    );
    assert.equal(
      formatClaimFailureHeadlineBn('trxid_used'),
      'এই TrxID আগেই ব্যবহার হয়েছে'
    );
  });
});

describe('Prompt 20: Big-site checkout categories, 3-step flow, orderId safety, and Bank/Bangla QR config', () => {
  it('defaults store payment categories to Mobile Banking ON and Card/Bank/Bangla QR OFF', () => {
    assert.deepEqual(normalizeStorePaymentCategories(undefined), {
      mobileBanking: true,
      card: false,
      bank: false,
      banglaQr: false,
    });
    assert.deepEqual(resolveEnabledPaymentCategories(undefined), ['mobile_banking']);
  });

  it('shows ONLY enabled categories and never adds disabled placeholder tabs', () => {
    assert.deepEqual(
      resolveEnabledPaymentCategories({
        mobileBanking: true,
        card: true,
        bank: false,
        banglaQr: false,
      }),
      ['mobile_banking', 'card']
    );
    assert.deepEqual(
      resolveEnabledPaymentCategories({
        mobileBanking: true,
        card: false,
        bank: false,
        banglaQr: true,
      }),
      ['mobile_banking', 'bangla_qr']
    );
    assert.deepEqual(
      resolveEnabledPaymentCategories({
        mobileBanking: false,
        card: false,
        bank: true,
        banglaQr: false,
      }),
      ['bank']
    );
  });

  it('hides unconfigured card, bank, and Bangla QR on buyer checkout even if toggled ON in settings', () => {
    const allEnabled = {
      mobileBanking: true,
      card: true,
      bank: true,
      banglaQr: true,
    };
    assert.equal(hasConfiguredBankDetails(undefined), false);
    assert.equal(hasConfiguredBankDetails({ bankName: 'DBBL' }), false);
    assert.equal(
      hasConfiguredBankDetails({
        bankName: 'DBBL',
        accountName: 'SendX BD',
        accountNumber: '1011100012345',
      }),
      true
    );
    assert.equal(hasConfiguredBanglaQr(undefined), false);
    assert.equal(hasConfiguredBanglaQr({ merchantId: 'BQR-1' }), true);

    assert.deepEqual(
      resolveEnabledPaymentCategories(allEnabled, {
        hasMobileMethods: true,
        hasCardGateway: false,
        hasBankDetails: false,
        hasBanglaQr: false,
      }),
      ['mobile_banking']
    );

    assert.deepEqual(
      resolveEnabledPaymentCategories(allEnabled, {
        hasMobileMethods: true,
        hasCardGateway: false,
        hasBankDetails: true,
        hasBanglaQr: true,
      }),
      ['mobile_banking', 'bank', 'bangla_qr']
    );
  });

  it('never leaks internal sessionId into displayOrderId', () => {
    assert.equal(resolveDisplayOrderId('SXB-9941', 'ps_abc123'), 'SXB-9941');
    assert.equal(resolveDisplayOrderId('ps_abc123', 'ps_abc123'), '');
    assert.equal(resolveDisplayOrderId('', 'ps_abc123'), '');
    assert.equal(resolveDisplayOrderId(undefined, 'ps_abc123'), '');
  });

  it('builds compact 3 numbered steps matching method and actionType', () => {
    const steps = buildCompactThreeStepsBn('bkash', 'send_money', '৳১৪৯');
    assert.deepEqual(steps, [
      'bKash অ্যাপে Send Money খুলুন',
      'নিচের নম্বরে ৳১৪৯ পাঠান',
      'TrxID বসিয়ে যাচাই করুন',
    ]);
    const cashOutSteps = buildCompactThreeStepsBn('nagad', 'cash_out', '৳৫০০');
    assert.equal(cashOutSteps[0], 'Nagad অ্যাপে Cash Out খুলুন');
  });

  it('uses 5-second background auto-detect polling before claim submission', () => {
    assert.equal(PRE_CLAIM_POLL_INTERVAL_MS, 5_000);
  });

  it('validates and normalizes store bank details (with routingNumber) and Bangla QR cleanly', () => {
    assert.equal(validateStoreBankDetails({}).valid, true);
    assert.equal(validateStoreBankDetails({ bankName: 'DBBL' }).valid, false);
    const validBank = validateStoreBankDetails({
      bankName: '  Dutch-Bangla Bank  ',
      accountName: ' KenaX BD ',
      accountNumber: ' 1011100012345 ',
      branch: ' Gulshan ',
      routingNumber: ' 090261726 ',
    });
    assert.equal(validBank.valid, true);
    assert.deepEqual(validBank.normalized, {
      bankName: 'Dutch-Bangla Bank',
      accountName: 'KenaX BD',
      accountNumber: '1011100012345',
      branch: 'Gulshan',
      routingNumber: '090261726',
    });

    const validQr = validateStoreBanglaQr({
      merchantId: ' BQR-5521 ',
      qrImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    assert.equal(validQr.valid, true);
    assert.equal(validQr.normalized.merchantId, 'BQR-5521');

    const badQr = validateStoreBanglaQr({
      merchantId: 'BQR-1',
      qrImageDataUrl: 'javascript:alert(1)',
    });
    assert.equal(badQr.valid, false);
    assert.equal(normalizeStoreBanglaQr({ qrImageDataUrl: 'javascript:alert(1)' }).qrImageDataUrl, '');

    const mapped = mapStore('st_cat_1', {
      accountId: 'acc_1',
      name: 'ক্যাটাগরি স্টোর',
      paymentCategories: { mobileBanking: true, card: false, bank: true, banglaQr: true },
      bankDetails: validBank.normalized,
      banglaQr: validQr.normalized,
    });
    assert.deepEqual(mapped.paymentCategories, {
      mobileBanking: true,
      card: false,
      bank: true,
      banglaQr: true,
    });
    assert.equal(mapped.bankDetails?.accountNumber, '1011100012345');
    assert.equal(mapped.bankDetails?.routingNumber, '090261726');
    assert.equal(mapped.banglaQr?.merchantId, 'BQR-5521');
    assert.deepEqual(normalizeStoreBankDetails(null), {
      bankName: '',
      accountName: '',
      accountNumber: '',
      branch: '',
      routingNumber: '',
    });
  });
});

describe('Hosted payment page terminal buttons, return URL safety, and clock expiry', () => {
  it('Case 1: unknown/random session errors sanitize technical leaks and retry feedback is always visible and timestamp-free', () => {
    const rawWorkerLeak =
      'Failed to fetch https://pay-verify.sadikulislam45974.workers.dev/session/ses_abc123/status (404) {"error":"not_found"}';
    const sanitized404 = sanitizeBuyerFacingErrorBn(rawWorkerLeak);
    assert.ok(sanitized404.includes('পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি'));
    assert.ok(!sanitized404.includes('workers.dev'));
    assert.ok(!sanitized404.includes('/session/'));
    assert.ok(!sanitized404.includes('{'));
    assert.ok(!sanitized404.includes('ses_abc123'));

    const raw500Json = 'HTTP 500 {"code":"INTERNAL","worker":"pay-verify"}';
    const sanitized500 = sanitizeBuyerFacingErrorBn(raw500Json);
    assert.ok(!sanitized500.includes('500'));
    assert.ok(!sanitized500.includes('{'));
    assert.ok(!sanitized500.includes('worker'));
    assert.ok(/[\u0980-\u09FF]/.test(sanitized500));

    const feedback1 = buildFatalRetryFeedbackBn(sanitized404, 1);
    const feedback2 = buildFatalRetryFeedbackBn(sanitized404, 2);
    assert.notEqual(feedback1, feedback2);
    assert.ok(feedback1.includes('সেশনটি এখনো পাওয়া যায়নি'));
    assert.ok(!/\d{1,2}:\d{2}/.test(feedback1));
    assert.ok(!/\d{1,2}:\d{2}/.test(feedback2));
    assert.ok(!feedback1.includes('workers.dev'));
    assert.ok(!feedback2.includes('workers.dev'));
  });

  it('Case 2: expired session resolves safe shop return URL or clean guidance when absent', () => {
    const safeExpired = resolveMerchantReturnTarget({
      status: 'expired',
      failUrl: 'https://sendxbd.com/payment/failed',
      successUrl: 'https://sendxbd.com/payment/success',
      workerBaseUrl: 'https://pay-verify.sadikulislam45974.workers.dev',
      sessionId: 'ps_exp_1',
      orderId: 'SXB-101',
    });
    assert.equal(safeExpired.kind, 'safe');
    if (safeExpired.kind === 'safe') {
      assert.ok(safeExpired.href.startsWith('https://sendxbd.com/payment/failed?'));
      assert.ok(safeExpired.href.includes('status=expired'));
      assert.ok(safeExpired.href.includes('orderId=SXB-101'));
    }

    const noUrlExpired = resolveMerchantReturnTarget({
      status: 'expired',
      failUrl: null,
      successUrl: null,
      fallbackFailUrl: null,
      fallbackSuccessUrl: null,
      workerBaseUrl: 'https://pay-verify.sadikulislam45974.workers.dev',
      sessionId: 'ps_exp_2',
    });
    assert.equal(noUrlExpired.kind, 'none');
    assert.ok(NO_RETURN_URL_GUIDANCE_BN.includes('নতুন করে পেমেন্ট শুরু করুন'));
  });

  it('Case 3: blocks workers.dev, custom worker host, API/webhook paths, JSON endpoints, and non-http schemes', () => {
    const blockedCandidates = [
      'https://pay-verify.sadikulislam45974.workers.dev/session/ps_123/status',
      'https://custom-pay.example.workers.dev/return',
      'https://worker-proxy.mycustomdomain.com/anything',
      'https://shop.example.com/api/payment/fail',
      'https://shop.example.com/v1/orders/callback',
      'https://shop.example.com/webhook/payverify',
      'https://shop.example.com/session/abc/status',
      'https://shop.example.com/checkout/result.json',
      'https://shop.example.com/checkout/result?format=json',
      'https://api.shop.example.com/return',
      'javascript:alert(1)',
      'data:text/html,<h1>x</h1>',
    ];

    for (const candidate of blockedCandidates) {
      const evaluated = evaluateShopReturnUrl(candidate, {
        workerBaseUrl: 'https://worker-proxy.mycustomdomain.com',
      });
      assert.equal(
        evaluated.kind,
        'unsafe',
        `Expected unsafe classification for candidate: ${candidate}`
      );

      // Even if a safe successUrl exists, an explicit unsafe failUrl MUST NOT silently redirect anywhere
      const target = resolveMerchantReturnTarget({
        status: 'expired',
        failUrl: candidate,
        successUrl: 'https://shop.example.com/thank-you',
        workerBaseUrl: 'https://worker-proxy.mycustomdomain.com',
        sessionId: 'ps_unsafe_1',
      });
      assert.equal(target.kind, 'unsafe', `Expected unsafe target for candidate: ${candidate}`);
      if (target.kind === 'unsafe') {
        assert.equal(target.messageBn, UNSAFE_RETURN_URL_MSG_BN);
      }

      // Direct buildMerchantReturnUrl also refuses unsafe URLs
      assert.equal(
        buildMerchantReturnUrl(candidate, {
          status: 'expired',
          sessionId: 'ps_unsafe_1',
          workerBaseUrl: 'https://worker-proxy.mycustomdomain.com',
        }),
        null
      );
    }

    // Legitimate shop web pages remain allowed
    const allowedShopPages = [
      'https://shop.example.com/',
      'https://shop.example.com/checkout/callback?ref=1',
      'https://sendxbd.com/order-received/9912',
      'https://myshop.com.bd/payment/success',
      'https://myshop.com.bd/payment/failed',
    ];
    for (const page of allowedShopPages) {
      const evaluated = evaluateShopReturnUrl(page, {
        workerBaseUrl: 'https://pay-verify.sadikulislam45974.workers.dev',
      });
      assert.equal(evaluated.kind, 'safe', `Expected safe shop page: ${page}`);
    }
  });

  it('Case 4: failed + clock expiry and verifying + clock expiry cleanly transition to expired', () => {
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'failed', isExpiredByClock: true }),
      'expired'
    );
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'verifying', isExpiredByClock: true }),
      'expired'
    );
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'not_found', isExpiredByClock: true }),
      'expired'
    );
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'network_error', isExpiredByClock: true }),
      'expired'
    );
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'method', isExpiredByClock: true }),
      'expired'
    );
    // Paid and cancelled remain terminal and are never overwritten by clock expiry
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'paid', isExpiredByClock: true }),
      'paid'
    );
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'cancelled', isExpiredByClock: true }),
      'cancelled'
    );
    // Active failed session before expiry remains failed
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'failed', isExpiredByClock: false }),
      'failed'
    );
  });

  it('Case 5: paid session resolves safe successUrl with status/trxId/orderId and blocks unsafe successUrl', () => {
    const safePaid = resolveMerchantReturnTarget({
      status: 'paid',
      successUrl: 'https://sendxbd.com/checkout/thank-you?cart=1',
      failUrl: 'https://sendxbd.com/checkout/failed',
      workerBaseUrl: 'https://pay-verify.sadikulislam45974.workers.dev',
      sessionId: 'ps_paid_1',
      orderId: 'SXB-555',
      trxId: 'BKA9X7Y2Z1',
      method: 'bkash',
    });
    assert.equal(safePaid.kind, 'safe');
    if (safePaid.kind === 'safe') {
      const parsed = new URL(safePaid.href);
      assert.equal(parsed.origin, 'https://sendxbd.com');
      assert.equal(parsed.pathname, '/checkout/thank-you');
      assert.equal(parsed.searchParams.get('cart'), '1');
      assert.equal(parsed.searchParams.get('status'), 'paid');
      assert.equal(parsed.searchParams.get('orderId'), 'SXB-555');
      assert.equal(parsed.searchParams.get('trxId'), 'BKA9X7Y2Z1');
      assert.equal(parsed.searchParams.get('method'), 'bkash');
    }

    const unsafePaid = resolveMerchantReturnTarget({
      status: 'paid',
      successUrl: 'https://pay-verify.sadikulislam45974.workers.dev/session/ps_paid_1/status',
      workerBaseUrl: 'https://pay-verify.sadikulislam45974.workers.dev',
      sessionId: 'ps_paid_1',
    });
    assert.equal(unsafePaid.kind, 'unsafe');
    if (unsafePaid.kind === 'unsafe') {
      assert.equal(unsafePaid.messageBn, UNSAFE_RETURN_URL_MSG_BN);
    }
  });

  it('HostedPaymentPage wires button loading labels, single-flight locks, cancellable auto-redirect, and safe return blocks', () => {
    const src = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    assert.equal(BUTTON_WAITING_LABEL_BN, 'অপেক্ষা করুন…');
    assert.ok(src.includes('resolveMerchantReturnTarget'));
    assert.ok(src.includes('resolveHostedCheckoutEffectiveStep'));
    assert.ok(src.includes('sanitizeBuyerFacingErrorBn'));
    assert.ok(src.includes('buildFatalRetryFeedbackBn'));
    assert.ok(src.includes('BUTTON_WAITING_LABEL_BN'));
    assert.ok(src.includes('handleRetryFatalLoad'));
    assert.ok(src.includes('handleSafeReturn'));
    assert.ok(src.includes('cancelOnInteraction'));
    assert.ok(src.includes('checkout-unsafe-return-notice'));
    assert.ok(src.includes('checkout-no-return-guidance'));
    assert.ok(src.includes('checkout-fatal-retry-feedback'));
    // Ensure old unsafe direct <a href={getReturnHref...}> links and failed-expiry bypass are gone
    assert.ok(!src.includes("isExpiredByClock && step !== 'failed'"));
    assert.ok(!src.includes('href={getReturnHref('));
  });
});

describe('Prompt 18: Payment Success Experience, Slip Generation & Human displayOrderId', () => {
  it('Case 1: resolves human displayOrderId (SE-1001 / KE-1001), preserves merchant orderId secondarily, and supports search across merchant & admin views', () => {
    const mapped = mapSession('ps_sendx_1001', {
      accountId: 'acc_1',
      storeId: 'store_sendx',
      orderId: 'SXB-99421',
      displayOrderId: 'SE-1001',
      amountPaisa: 14900,
      payablePaisa: 14900,
      method: 'bkash',
      number: '01711223344',
      status: 'paid',
      trxId: 'BKA8X9Y1Z2',
      sender: '01712345678',
      paidAt: 1_750_000_000_000,
    });
    assert.equal(mapped.displayOrderId, 'SE-1001');
    assert.equal(mapped.orderId, 'SXB-99421');
    assert.equal(resolvePrimaryOrderId(mapped), 'SE-1001');
    assert.equal(resolveSecondaryMerchantOrderId(mapped), 'SXB-99421');

    // Same displayOrderId as orderId -> secondary is null (no redundant duplication)
    assert.equal(
      resolveSecondaryMerchantOrderId({ displayOrderId: 'KE-1001', orderId: 'KE-1001' }),
      null
    );

    // Search matches displayOrderId (case-insensitive), merchant orderId, TrxID, and number
    assert.equal(matchesSessionOrderSearch(mapped, 'SE-1001'), true);
    assert.equal(matchesSessionOrderSearch(mapped, 'se-100'), true);
    assert.equal(matchesSessionOrderSearch(mapped, 'SXB-99421'), true);
    assert.equal(matchesSessionOrderSearch(mapped, 'BKA8X9Y1Z2'), true);
    assert.equal(matchesSessionOrderSearch(mapped, 'KE-1001'), false);

    // Wiring across hosted payment page, merchant dashboard, and admin panel
    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    const sessionsSrc = readFileSync(
      new URL('../components/SessionsView.tsx', import.meta.url),
      'utf8'
    );
    const adminActivitySrc = readFileSync(
      new URL('../components/PlatformStoreActivitySection.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(hostedSrc.includes('resolvePrimaryOrderId'));
    assert.ok(hostedSrc.includes('sessionData?.displayOrderId'));
    assert.ok(sessionsSrc.includes('matchesSessionOrderSearch'));
    assert.ok(sessionsSrc.includes('resolvePrimaryOrderId'));
    assert.ok(sessionsSrc.includes('resolveSecondaryMerchantOrderId'));
    assert.ok(adminActivitySrc.includes('row.session.displayOrderId'));
    assert.ok(adminActivitySrc.includes('resolvePrimaryOrderId'));
  });

  it('Case 2: success page enforces configurable countdown (default 8s) with progress bar, immediate return button, and pause on slip/copy interaction', () => {
    assert.equal(DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS, 8);
    assert.equal(DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS, 5);
    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(hostedSrc.includes('পেমেন্ট সফল হয়েছে'));
    assert.ok(hostedSrc.includes('সেকেন্ডের মধ্যে দোকানে ফিরে যাচ্ছেন…'));
    assert.ok(hostedSrc.includes('এখনই দোকানে ফিরুন'));
    assert.ok(hostedSrc.includes('countdownProgressPct'));
    assert.ok(hostedSrc.includes('checkout-paid-redirect-countdown'));
    assert.ok(hostedSrc.includes('setAutoRedirectCancelled(true)'));
    assert.ok(hostedSrc.includes('DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS'));
    assert.ok(hostedSrc.includes('DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS'));
  });

  it('Case 3: slip data & filename include all required fields, mask sender digits, support TEST badge, and never expose secrets or worker URL', () => {
    assert.equal(maskSenderPhone('01712345678'), '017****5678');
    assert.equal(maskSenderPhone('+8801712345678'), '017****5678');
    assert.equal(maskSenderPhone('01899887766'), '018****7766');
    assert.equal(maskSenderPhone(''), '');

    assert.equal(buildPaymentSlipFileName('SE-1001'), 'payment-slip-SE-1001.png');
    assert.equal(buildPaymentSlipFileName('KE-2045'), 'payment-slip-KE-2045.png');

    const slip = buildPaymentSlipData({
      storeName: 'SendX BD',
      displayOrderId: 'SE-1001',
      orderId: 'SXB-99421',
      sessionId: 'ps_secret_sess_99',
      payablePaisa: 14900,
      method: 'bkash',
      trxId: 'BKA8X9Y1Z2',
      sender: '01712345678',
      paidAtMs: 1_750_000_000_000,
      isTest: true,
    });

    assert.equal(slip.titleBn, 'পেমেন্ট স্লিপ');
    assert.equal(slip.statusLabel, 'সফল');
    assert.equal(slip.footerText, 'PayVerify দ্বারা যাচাইকৃত');
    assert.equal(slip.storeName, 'SendX BD');
    assert.equal(slip.orderId, 'SE-1001');
    assert.equal(slip.fileName, 'payment-slip-SE-1001.png');
    assert.equal(slip.methodLabel, 'বিকাশ');
    assert.equal(slip.trxId, 'BKA8X9Y1Z2');
    assert.equal(slip.maskedSender, '017****5678');
    assert.equal(slip.isTest, true);

    const serialized = JSON.stringify(slip);
    assert.ok(!serialized.includes('01712345678'), 'Full sender phone must never appear in slip');
    assert.ok(!serialized.includes('ps_secret_sess_99'), 'Raw sessionId must never appear in slip');
    assert.ok(!serialized.includes('workers.dev'), 'Worker URL must never appear in slip');

    const slipSrc = readFileSync(new URL('./paymentSlip.ts', import.meta.url), 'utf8');
    const sessionsSrc = readFileSync(
      new URL('../components/SessionsView.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(slipSrc.includes('navigator.canShare'));
    assert.ok(slipSrc.includes('navigator.share'));
    assert.ok(slipSrc.includes('URL.createObjectURL'));
    assert.ok(sessionsSrc.includes('পেমেন্ট স্লিপ ডাউনলোড করুন'));
    assert.ok(sessionsSrc.includes('স্লিপ শেয়ার করুন'));
    assert.ok(sessionsSrc.includes('buildPaymentSlipData'));
  });

  it('Case 4: refreshing an already-paid session link stays on success screen with slip (never expired/closed/error)', () => {
    const pastExpiry = 1_750_000_000_000 - 3_600_000;
    const outcome = resolveClaimPollOutcome({
      status: 'paid',
      claimedAtMs: pastExpiry - 60_000,
      waitAnchorMs: pastExpiry - 60_000,
      nowMs: 1_750_000_000_000,
      expiresAtMs: pastExpiry,
      hasActiveClaim: false,
      isVerifying: false,
    });
    assert.equal(outcome, 'paid');
    assert.equal(
      resolveHostedCheckoutEffectiveStep({ step: 'paid', isExpiredByClock: true }),
      'paid'
    );

    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    const workerClientSrc = readFileSync(new URL('./workerClient.ts', import.meta.url), 'utf8');
    assert.ok(hostedSrc.includes('isAlreadyPaidSession'));
    assert.ok(hostedSrc.includes('paidObservedAtMs'));
    assert.ok(hostedSrc.includes('পেমেন্ট স্লিপ ডাউনলোড করুন'));
    assert.ok(workerClientSrc.includes('displayOrderId'));
    assert.ok(workerClientSrc.includes('paidAt'));
    assert.ok(workerClientSrc.includes('sender'));
  });

  it('Case 5: legacy sessions without displayOrderId fall back cleanly to orderId without blank or crash', () => {
    const legacy = mapSession('ps_legacy_001', {
      accountId: 'acc_1',
      storeId: 'store_old',
      orderId: 'OLD-ORD-55',
      amountPaisa: 50000,
      payablePaisa: 50000,
      method: 'nagad',
      number: '01811223344',
      status: 'paid',
      trxId: 'NGD1122334',
    });
    assert.equal(legacy.displayOrderId, null);
    assert.equal(resolvePrimaryOrderId(legacy), 'OLD-ORD-55');
    assert.equal(resolveSecondaryMerchantOrderId(legacy), null);
    assert.equal(matchesSessionOrderSearch(legacy, 'OLD-ORD-55'), true);

    const legacySlip = buildPaymentSlipData({
      storeName: 'Legacy Shop',
      displayOrderId: undefined,
      orderId: legacy.orderId,
      sessionId: legacy.id,
      payablePaisa: legacy.payablePaisa,
      method: legacy.method,
      trxId: legacy.trxId,
      sender: null,
      paidAtMs: null,
    });
    assert.equal(legacySlip.orderId, 'OLD-ORD-55');
    assert.equal(legacySlip.fileName, 'payment-slip-OLD-ORD-55.png');
    assert.equal(legacySlip.maskedSender, '');
  });

  it('Worker buildWorkerStoreCheckoutPayload & validateWorkerStoreSettingsPayload preserve paymentCategories, bankDetails (with routingNumber), and banglaQr', () => {
    const validated = validateWorkerStoreSettingsPayload({
      paymentCategories: { mobileBanking: true, card: false, bank: true, banglaQr: true },
      bankDetails: {
        bankName: ' BRAC Bank ',
        accountName: ' PayVerify Platform ',
        accountNumber: ' 200100200300 ',
        branch: ' Gulshan ',
        routingNumber: ' 060261729 ',
      },
      banglaQr: {
        merchantId: ' BQR-ADMIN-1 ',
        qrImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
    });
    assert.equal(validated.ok, true);
    if (!validated.ok || !validated.patch || !('bankDetails' in validated.patch)) {
      assert.fail('Expected validated store settings patch with bankDetails');
    }
    assert.equal(validated.patch.bankDetails?.routingNumber, '060261729');

    const payload = buildWorkerStoreCheckoutPayload({
      numberEnabled: { bkash: true, nagad: false, rocket: false, upay: false },
      paymentAccounts: {
        bkash: [{ number: '01887713212', type: 'personal', active: true }],
      },
      ...validated.patch,
    });
    assert.deepEqual(payload.enabledMethods, ['bkash']);
    assert.deepEqual(payload.paymentCategories, {
      mobileBanking: true,
      card: false,
      bank: true,
      banglaQr: true,
    });
    assert.equal(payload.bankDetails.routingNumber, '060261729');
    assert.equal(payload.banglaQr.merchantId, 'BQR-ADMIN-1');
  });
});

describe('Cancel status, successUrl/failUrl persistence, and method QR acceptance', () => {
  it('Worker POST /session/create persists successUrl & failUrl, POST /session/:id/cancel sets cancelled idempotently, and GET /session/:id/status returns both', async () => {
    const rawKey = 'pv_live_xadikaikey_999';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawKey));
    const storeKeyHash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const storeDocFields = {
      name: { stringValue: 'XADIK AI' },
      nameEn: { stringValue: 'XADIK AI' },
      accountId: { stringValue: 'acc_xadik' },
      ownerUid: { stringValue: 'acc_xadik' },
      status: { stringValue: 'active' },
      suspended: { booleanValue: false },
      storeKeyHash: { stringValue: storeKeyHash },
      sessionMinutes: { integerValue: '15' },
      nextOrderSeq: { integerValue: '1042' },
      numberEnabled: {
        mapValue: {
          fields: {
            bkash: { booleanValue: true },
            nagad: { booleanValue: true },
            rocket: { booleanValue: false },
            upay: { booleanValue: false },
          },
        },
      },
      paymentAccounts: {
        mapValue: {
          fields: {
            bkash: {
              arrayValue: {
                values: [
                  {
                    mapValue: {
                      fields: {
                        number: { stringValue: '01711223344' },
                        type: { stringValue: 'personal' },
                        actionType: { stringValue: 'send_money' },
                        active: { booleanValue: true },
                      },
                    },
                  },
                ],
              },
            },
            nagad: {
              arrayValue: {
                values: [
                  {
                    mapValue: {
                      fields: {
                        number: { stringValue: '01811223344' },
                        type: { stringValue: 'agent' },
                        actionType: { stringValue: 'cash_out' },
                        active: { booleanValue: true },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      },
    };

    const sessionStore = new Map<string, { name: string; fields: Record<string, unknown> }>();

    const mockFetch: typeof fetch = async (input, init) => {
      const targetUrl = String(input);
      if (targetUrl.endsWith('/documents:runQuery')) {
        return new Response(
          JSON.stringify([
            {
              document: {
                name: 'projects/pay-verify-bd/databases/db/documents/payStores/store_xadik',
                fields: storeDocFields,
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (targetUrl.endsWith('/documents:commit')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        const writes = Array.isArray(parsed.writes) ? parsed.writes : [];
        for (const write of writes) {
          const docName = String(write?.update?.name || '');
          const parts = docName.split('/');
          const docId = parts.pop() || '';
          const collection = parts.pop() || '';
          const incomingFields = write?.update?.fields || {};
          if (collection === 'paySessions') {
            const existing = sessionStore.get(docId);
            const mergedFields = {
              ...(existing?.fields || {}),
              ...incomingFields,
            };
            sessionStore.set(docId, { name: docName, fields: mergedFields });
          } else if (collection === 'payStores' && incomingFields.nextOrderSeq) {
            storeDocFields.nextOrderSeq = incomingFields.nextOrderSeq;
          }
        }
        return new Response(JSON.stringify({ writeResults: [{}] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (targetUrl.includes('/documents/payStores/store_xadik')) {
        return new Response(
          JSON.stringify({
            name: 'projects/pay-verify-bd/databases/db/documents/payStores/store_xadik',
            fields: storeDocFields,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const sessionGetMatch = targetUrl.match(/\/documents\/paySessions\/([^/?]+)/);
      if (sessionGetMatch) {
        const doc = sessionStore.get(decodeURIComponent(sessionGetMatch[1]));
        if (!doc) {
          return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
        }
        return new Response(JSON.stringify(doc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not mocked', { status: 500 });
    };

    const workerEnv = {
      __serviceAccountToken: 'test-service-token',
      __fetchImpl: mockFetch,
    };

    // 1. Reject unsafe javascript: URLs cleanly with HTTP 400
    const badCreateRes = await paymentWorker.fetch(
      new Request('https://worker.example/session/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-store-key': rawKey,
        },
        body: JSON.stringify({
          orderId: 'ORD-XSS',
          amountPaisa: 50000,
          successUrl: 'javascript:alert(1)',
        }),
      }),
      workerEnv
    );
    assert.equal(badCreateRes.status, 400);

    // 2. Create session with valid successUrl and failUrl
    const createRes = await paymentWorker.fetch(
      new Request('https://worker.example/session/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-store-key': rawKey,
        },
        body: JSON.stringify({
          orderId: 'XDK-7001',
          amountPaisa: 50000,
          successUrl: 'https://xadik.example/checkout/success?plan=pro',
          failUrl: 'https://xadik.example/checkout/cancel?plan=pro',
        }),
      }),
      workerEnv
    );
    assert.equal(createRes.status, 200);
    const created = (await createRes.json()) as Record<string, unknown>;
    const sessionId = String(created.sessionId || '');
    assert.ok(sessionId.startsWith('ps_'));
    assert.equal(created.displayOrderId, 'XA-1042');
    assert.equal(created.successUrl, 'https://xadik.example/checkout/success?plan=pro');
    assert.equal(created.failUrl, 'https://xadik.example/checkout/cancel?plan=pro');

    // 3. GET /session/:id/status returns waiting + persisted successUrl & failUrl with no-store
    const statusBeforeCancelRes = await paymentWorker.fetch(
      new Request(`https://worker.example/session/${sessionId}/status`),
      workerEnv
    );
    assert.equal(statusBeforeCancelRes.status, 200);
    assert.equal(statusBeforeCancelRes.headers.get('Cache-Control'), 'no-store, max-age=0');
    const statusBefore = (await statusBeforeCancelRes.json()) as Record<string, unknown>;
    assert.equal(statusBefore.status, 'waiting');
    assert.equal(statusBefore.successUrl, 'https://xadik.example/checkout/success?plan=pro');
    assert.equal(statusBefore.failUrl, 'https://xadik.example/checkout/cancel?plan=pro');

    // 4. POST /session/:id/cancel transitions waiting -> cancelled and persists it
    const cancelRes = await paymentWorker.fetch(
      new Request(`https://worker.example/session/${sessionId}/cancel`, { method: 'POST' }),
      workerEnv
    );
    assert.equal(cancelRes.status, 200);
    const cancelBody = (await cancelRes.json()) as Record<string, unknown>;
    assert.equal(cancelBody.ok, true);
    assert.equal(cancelBody.status, 'cancelled');
    assert.equal(cancelBody.changed, true);
    assert.equal(cancelBody.failUrl, 'https://xadik.example/checkout/cancel?plan=pro');

    // 5. Repeat POST /session/:id/cancel is idempotent (200, changed: false)
    const repeatCancelRes = await paymentWorker.fetch(
      new Request(`https://worker.example/session/${sessionId}/cancel`, { method: 'POST' }),
      workerEnv
    );
    assert.equal(repeatCancelRes.status, 200);
    const repeatBody = (await repeatCancelRes.json()) as Record<string, unknown>;
    assert.equal(repeatBody.ok, true);
    assert.equal(repeatBody.status, 'cancelled');
    assert.equal(repeatBody.changed, false);

    // 6. GET /session/:id/status now returns cancelled + still includes successUrl & failUrl
    const statusAfterCancelRes = await paymentWorker.fetch(
      new Request(`https://worker.example/session/${sessionId}/status`),
      workerEnv
    );
    assert.equal(statusAfterCancelRes.status, 200);
    const statusAfter = (await statusAfterCancelRes.json()) as Record<string, unknown>;
    assert.equal(statusAfter.status, 'cancelled');
    assert.equal(statusAfter.successUrl, 'https://xadik.example/checkout/success?plan=pro');
    assert.equal(statusAfter.failUrl, 'https://xadik.example/checkout/cancel?plan=pro');
  });

  it('Worker evaluateWorkerSessionCancel & sanitizeWorkerRedirectUrl enforce state machine and URL hygiene', () => {
    assert.equal(sanitizeWorkerRedirectUrl('https://shop.example/done'), 'https://shop.example/done');
    assert.equal(sanitizeWorkerRedirectUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeWorkerRedirectUrl('https://user:pass@shop.example/done'), null);

    const paidCheck = evaluateWorkerSessionCancel({ status: 'paid', failUrl: 'https://shop.example/fail' });
    assert.equal(paidCheck.ok, false);
    assert.equal(paidCheck.httpStatus, 409);

    const expiredStatus = buildWorkerSessionStatusResponse({
      sessionId: 'ps_cancelled_past',
      session: {
        status: 'cancelled',
        expiresAt: 1_000,
        successUrl: 'https://shop.example/ok',
        failUrl: 'https://shop.example/cancel',
      },
      store: { name: 'Demo Store' },
      nowMs: 9_999_999,
    });
    assert.equal(expiredStatus.status, 'cancelled', 'Cancelled status must not flip to expired');
    assert.equal(expiredStatus.successUrl, 'https://shop.example/ok');
    assert.equal(expiredStatus.failUrl, 'https://shop.example/cancel');
  });

  it('workerClient cancelSessionPublic, createWorkerSession & fetchSessionStatus preserve cancelled status and return URLs', async () => {
    const cancelMockFetch: typeof fetch = async (input, init) => {
      assert.equal(init?.method, 'POST');
      assert.equal(init?.keepalive, true);
      assert.ok(String(input).endsWith('/session/ps_cancel_1/cancel'));
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'cancelled',
          failUrl: 'https://xadik.example/cancelled',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const cancelRes = await cancelSessionPublic(
      'https://pay-verify.example',
      'ps_cancel_1',
      cancelMockFetch
    );
    assert.equal(cancelRes.supported, true);
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.status, 'cancelled');
    assert.equal(cancelRes.failUrl, 'https://xadik.example/cancelled');

    const createMockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          sessionId: 'ps_create_1',
          displayOrderId: 'XA-1001',
          payablePaisa: 25000,
          number: '01711223344',
          expiresAt: Date.now() + 900_000,
          successUrl: 'https://xadik.example/ok',
          failUrl: 'https://xadik.example/fail',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const created = await createWorkerSession(
      'https://pay-verify.example',
      'pv_live_key',
      {
        orderId: 'ORD-1',
        amountPaisa: 25000,
        successUrl: 'https://xadik.example/ok',
        failUrl: 'https://xadik.example/fail',
      },
      createMockFetch
    );
    assert.equal(created.successUrl, 'https://xadik.example/ok');
    assert.equal(created.failUrl, 'https://xadik.example/fail');

    const statusMockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          sessionId: 'ps_create_1',
          status: 'cancelled',
          payablePaisa: 25000,
          expiresAt: Date.now() + 900_000,
          storeName: 'XADIK AI',
          returnUrl: 'https://xadik.example/ok-legacy',
          failUrl: 'https://xadik.example/fail',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const fetched = await fetchSessionStatus(
      'https://pay-verify.example',
      'ps_create_1',
      statusMockFetch
    );
    assert.equal(fetched.status, 'cancelled');
    assert.equal(fetched.successUrl, 'https://xadik.example/ok-legacy');
    assert.equal(fetched.failUrl, 'https://xadik.example/fail');
  });

  it('removes auto-generated mobile QR while keeping Bangla QR, clickable cancel return link, and per-store cancel countdown', () => {
    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    const flowSrc = readFileSync(
      new URL('./checkoutFlow.ts', import.meta.url),
      'utf8'
    );
    assert.equal(hostedSrc.includes("import QRCode from 'qrcode'"), false);
    assert.equal(hostedSrc.includes('methodQrDataUrl'), false);
    assert.equal(hostedSrc.includes('checkout-method-qr-box'), false);
    assert.equal(hostedSrc.includes('checkout-method-qr-image'), false);
    assert.equal(flowSrc.includes('buildWalletPaymentQrPayload'), false);

    // Merchant-configured Bangla QR, clickable return link, and configurable per-store cancel countdown remain intact
    assert.ok(hostedSrc.includes("activeCategory === 'bangla_qr'"));
    assert.ok(hostedSrc.includes('storeBanglaQr'));
    assert.ok(hostedSrc.includes('<a\n            href={safeHref}'));
    assert.ok(hostedSrc.includes('checkout-cancelled-return-btn'));
    assert.ok(hostedSrc.includes('checkout-cancelled-redirect-countdown'));
    assert.ok(flowSrc.includes('DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS'));
  });

  it('Worker blocks claim/SMS matching on cancelled or expired sessions and refuses cancelling expired sessions', async () => {
    const nowMs = Date.now();

    const expiredCancel = evaluateWorkerSessionCancel(
      { status: 'waiting', expiresAt: nowMs - 5_000, failUrl: 'https://shop.example/fail' },
      nowMs
    );
    assert.equal(expiredCancel.ok, false);
    assert.equal(expiredCancel.httpStatus, 409);
    assert.equal(expiredCancel.status, 'expired');

    const cancelledSmsCheck = evaluateWorkerSmsMatch({
      session: {
        status: 'cancelled',
        accountId: 'acc_1',
        storeId: 'store_1',
        payablePaisa: 50000,
        expiresAtMs: nowMs + 60_000,
      },
      sms: {
        accountId: 'acc_1',
        method: 'bkash',
        trxId: 'TRX987654',
        amountPaisa: 50000,
      },
      store: { status: 'active' },
      nowMs,
    });
    assert.equal(cancelledSmsCheck.ok, false);
    assert.equal(cancelledSmsCheck.httpStatus, 409);
    assert.equal(cancelledSmsCheck.failureCode, 'cancelled');

    const sessionDocs = new Map<string, Record<string, unknown>>([
      [
        'ps_cancelled_1',
        {
          fields: {
            status: { stringValue: 'cancelled' },
            storeId: { stringValue: 'store_1' },
            accountId: { stringValue: 'acc_1' },
            expiresAt: { integerValue: String(nowMs + 60_000) },
            payablePaisa: { integerValue: '50000' },
          },
        },
      ],
      [
        'ps_expired_1',
        {
          fields: {
            status: { stringValue: 'waiting' },
            storeId: { stringValue: 'store_1' },
            accountId: { stringValue: 'acc_1' },
            expiresAt: { integerValue: String(nowMs - 10_000) },
            payablePaisa: { integerValue: '50000' },
          },
        },
      ],
    ]);

    const mockFetch: typeof fetch = async (input) => {
      const targetUrl = String(input);
      const match = targetUrl.match(/\/documents\/paySessions\/([^/?]+)/);
      if (match) {
        const doc = sessionDocs.get(decodeURIComponent(match[1]));
        if (doc) {
          return new Response(JSON.stringify(doc), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
    };

    const workerEnv = {
      __serviceAccountToken: 'test-service-token',
      __fetchImpl: mockFetch,
    };

    const claimCancelledRes = await paymentWorker.fetch(
      new Request('https://worker.example/session/ps_cancelled_1/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trxId: 'TRX11223344', method: 'bkash' }),
      }),
      workerEnv
    );
    assert.equal(claimCancelledRes.status, 409);
    const claimCancelledBody = (await claimCancelledRes.json()) as Record<string, unknown>;
    assert.equal(claimCancelledBody.status, 'cancelled');

    const claimExpiredRes = await paymentWorker.fetch(
      new Request('https://worker.example/session/ps_expired_1/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trxId: 'TRX11223344', method: 'bkash' }),
      }),
      workerEnv
    );
    assert.equal(claimExpiredRes.status, 410);
    const claimExpiredBody = (await claimExpiredRes.json()) as Record<string, unknown>;
    assert.equal(claimExpiredBody.status, 'expired');
  });

  it('Worker signs webhook test pings with stored webhookSecret via HMAC-SHA256', async () => {
    const secret = 'whsec_AbCdEfGhIjKlMnOpQrStUvWxYz123456BuXn';
    const hashBytes = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
    );
    const hashHex = Array.from(hashBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const validated = validateWorkerStoreWebhookPayload({
      webhookUrl: 'https://receiver.example/webhook',
      webhookSecret: secret,
      webhookSecretHash: hashHex,
      webhookSecretTail: 'BuXn',
    });
    assert.equal(validated.ok, true);
    assert.equal(validated.patch?.webhookSecret, secret);

    let capturedSigHeader = '';
    let capturedBody = '';
    const mockFetch: typeof fetch = async (input, init) => {
      const targetUrl = String(input);
      if (targetUrl.includes('/documents/payStores/store_sig_test')) {
        return new Response(
          JSON.stringify({
            name: 'projects/pay-verify-bd/databases/db/documents/payStores/store_sig_test',
            fields: {
              name: { stringValue: 'Demo Merchant' },
              webhookUrl: { stringValue: 'https://receiver.example/webhook' },
              webhookSecret: { stringValue: secret },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (targetUrl === 'https://receiver.example/webhook') {
        const hdrs = new Headers(init?.headers);
        capturedSigHeader = hdrs.get('X-PayVerify-Signature') || '';
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ received: true }), { status: 200 });
      }
      return new Response('Not mocked', { status: 500 });
    };

    const res = await paymentWorker.fetch(
      new Request('https://worker.example/store/store_sig_test/webhook/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock_firebase_id_token',
        },
        body: JSON.stringify({
          webhookUrl: 'https://receiver.example/webhook',
          storeName: 'Demo Merchant',
        }),
      }),
      { __serviceAccountToken: 'test-service-token', __fetchImpl: mockFetch }
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.match(capturedSigHeader, /^t=\d+,v1=[a-f0-9]{64}$/);
    const tsPart = capturedSigHeader.split(',')[0].slice(2);
    const sigHex = capturedSigHeader.split(',')[1].slice(3);
    const hmacKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = new Uint8Array(sigHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
    const verified = await crypto.subtle.verify(
      'HMAC',
      hmacKey,
      sigBytes,
      new TextEncoder().encode(`${tsPart}.${capturedBody}`)
    );
    assert.equal(verified, true);
  });

  it('Prompt 67: validates and normalizes per-store auto-redirect delays (defaults 5/8, 0..60, rejects invalid)', () => {
    assert.equal(DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS, 5);
    assert.equal(DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS, 8);

    assert.equal(normalizeRedirectDelaySeconds(undefined, 5), 5);
    assert.equal(normalizeRedirectDelaySeconds(null, 8), 8);
    assert.equal(normalizeRedirectDelaySeconds('', 8), 8);
    assert.equal(normalizeRedirectDelaySeconds(0, 5), 0);
    assert.equal(normalizeRedirectDelaySeconds('0', 8), 0);
    assert.equal(normalizeRedirectDelaySeconds('১২', 5), 12);
    assert.equal(normalizeRedirectDelaySeconds(60, 5), 60);
    assert.equal(normalizeRedirectDelaySeconds(-3, 5), 0);
    assert.equal(normalizeRedirectDelaySeconds(99, 8), 60);
    assert.equal(normalizeRedirectDelaySeconds('invalid', 8), 8);
    assert.equal(normalizeRedirectDelaySeconds(true, 5), 5);

    assert.equal(validateRedirectDelaySecondsInput('0', 5).valid, true);
    assert.equal(validateRedirectDelaySecondsInput('0', 5).value, 0);
    assert.equal(validateRedirectDelaySecondsInput('60', 8).valid, true);
    assert.equal(validateRedirectDelaySecondsInput('১৫', 8).value, 15);
    assert.equal(validateRedirectDelaySecondsInput('', 5).valid, false);
    assert.equal(validateRedirectDelaySecondsInput('-1', 5).valid, false);
    assert.equal(validateRedirectDelaySecondsInput('61', 8).valid, false);
    assert.equal(validateRedirectDelaySecondsInput('3.5', 5).valid, false);
    assert.equal(validateRedirectDelaySecondsInput('abc', 8).valid, false);
  });

  it('Prompt 67: mapStore, Worker contract, and fetchSessionStatus isolate and expose per-store delays with defaults', async () => {
    const storeDefault = mapStore('store_a', {
      accountId: 'uid_1',
      name: 'Store A',
      type: 'customer',
      numbers: {},
      numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
      uniquePaisa: false,
      sessionMinutes: 15,
      storeKeyHash: 'a'.repeat(64),
      webhookUrl: '',
      webhookSecretSet: false,
    });
    const storeCustom = mapStore('store_b', {
      accountId: 'uid_1',
      name: 'Store B',
      type: 'customer',
      numbers: {},
      numberEnabled: { bkash: false, nagad: false, rocket: false, upay: false },
      uniquePaisa: false,
      sessionMinutes: 15,
      cancelRedirectDelaySeconds: 0,
      successRedirectDelaySeconds: 12,
      storeKeyHash: 'b'.repeat(64),
      webhookUrl: '',
      webhookSecretSet: false,
    });
    assert.equal(storeDefault.cancelRedirectDelaySeconds, 5);
    assert.equal(storeDefault.successRedirectDelaySeconds, 8);
    assert.equal(storeCustom.cancelRedirectDelaySeconds, 0);
    assert.equal(storeCustom.successRedirectDelaySeconds, 12);

    const validPatch = validateWorkerStoreSettingsPayload({
      cancelRedirectDelaySeconds: 0,
      successRedirectDelaySeconds: 12,
    });
    assert.equal(validPatch.ok, true);
    const validatedPatchObj = validPatch.patch as Record<string, unknown>;
    assert.equal(validatedPatchObj.cancelRedirectDelaySeconds, 0);
    assert.equal(validatedPatchObj.successRedirectDelaySeconds, 12);

    assert.equal(validateWorkerStoreSettingsPayload({ cancelRedirectDelaySeconds: -1 }).ok, false);
    assert.equal(validateWorkerStoreSettingsPayload({ successRedirectDelaySeconds: 61 }).ok, false);
    assert.equal(validateWorkerStoreSettingsPayload({ cancelRedirectDelaySeconds: 2.5 }).ok, false);
    assert.equal(validateWorkerStoreSettingsPayload({ successRedirectDelaySeconds: '' }).ok, false);

    const statusDefault = buildWorkerSessionStatusResponse({
      sessionId: 'sess_default',
      session: { status: 'cancelled', failUrl: 'https://shop.example/cancel' },
      store: { name: 'Store A', webhookSecret: 'whsec_hidden' },
    });
    assert.equal(statusDefault.cancelRedirectDelaySeconds, 5);
    assert.equal(statusDefault.successRedirectDelaySeconds, 8);
    assert.equal('webhookSecret' in statusDefault, false);

    const statusCustom = buildWorkerSessionStatusResponse({
      sessionId: 'sess_custom',
      session: { status: 'paid', successUrl: 'https://shop.example/done' },
      store: {
        name: 'Store B',
        cancelRedirectDelaySeconds: 0,
        successRedirectDelaySeconds: 12,
      },
    });
    assert.equal(statusCustom.cancelRedirectDelaySeconds, 0);
    assert.equal(statusCustom.successRedirectDelaySeconds, 12);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          status: 'cancelled',
          method: null,
          number: '',
          payablePaisa: 10000,
          expiresAt: Date.now() + 60_000,
          failUrl: 'https://shop.example/cancel',
          cancelRedirectDelaySeconds: 0,
          successRedirectDelaySeconds: 12,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    try {
      const parsed = await fetchSessionStatus('https://worker.example', 'sess_custom');
      assert.equal(parsed.cancelRedirectDelaySeconds, 0);
      assert.equal(parsed.successRedirectDelaySeconds, 12);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('Prompt 67: StoreSettingsView and HostedPaymentPage implement clean delay UI, server-only auto-redirect, and no auto-QR regression', () => {
    const settingsSrc = readFileSync(
      new URL('../components/StoreSettingsView.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(settingsSrc.includes('বাতিল হলে ফিরবে (সেকেন্ড)'));
    assert.ok(settingsSrc.includes('সফল হলে ফিরবে (সেকেন্ড)'));
    assert.ok(settingsSrc.includes('store-settings-cancel-redirect-delay'));
    assert.ok(settingsSrc.includes('store-settings-success-redirect-delay'));
    assert.ok(settingsSrc.includes('cancelRedirectDelaySeconds: cancelDelayCheck.value'));
    assert.ok(settingsSrc.includes('successRedirectDelaySeconds: successDelayCheck.value'));

    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(hostedSrc.includes('getServerAutoReturnTarget'));
    assert.ok(hostedSrc.includes('fallbackSuccessUrl: null'));
    assert.ok(hostedSrc.includes('fallbackFailUrl: null'));
    assert.ok(hostedSrc.includes('autoRedirectDelaySeconds <= 0'));
    assert.ok(hostedSrc.includes('checkout-cancelled-redirect-countdown'));
    assert.ok(hostedSrc.includes('checkout-paid-redirect-countdown'));
    assert.ok(hostedSrc.includes('checkout-expired-redirect-countdown'));
    assert.ok(hostedSrc.includes('checkout-failed-redirect-countdown'));
    assert.ok(hostedSrc.includes('সেকেন্ডে দোকানে ফিরে যাবেন…'));
    assert.ok(!hostedSrc.includes('methodQrDataUrl'));
    assert.ok(!hostedSrc.includes('buildWalletPaymentQrPayload'));
  });

  it('Prompt 68: PaymentPageSettingsView, StoreSettingsView, createStore, and HostedPaymentPage preserve and render redirect delay settings cleanly', () => {
    const paymentPageSettingsSrc = readFileSync(
      new URL('../components/PaymentPageSettingsView.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(paymentPageSettingsSrc.includes('payment-page-cancel-delay-summary'));
    assert.ok(paymentPageSettingsSrc.includes('payment-page-success-delay-summary'));
    assert.ok(paymentPageSettingsSrc.includes('বাতিল হলে ফিরবে:'));
    assert.ok(paymentPageSettingsSrc.includes('সফল হলে ফিরবে:'));

    const settingsSrc = readFileSync(
      new URL('../components/StoreSettingsView.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(
      settingsSrc.includes('sessionMinutes < 5 ||') &&
        settingsSrc.includes('sessionMinutes > 120')
    );
    // Branding and social saves preserve existing delay values rather than dropping them
    const cancelNormalizeCount = (
      settingsSrc.match(/cancelRedirectDelaySeconds:\s*normalizeRedirectDelaySeconds\(/g) || []
    ).length;
    const successNormalizeCount = (
      settingsSrc.match(/successRedirectDelaySeconds:\s*normalizeRedirectDelaySeconds\(/g) || []
    ).length;
    assert.ok(cancelNormalizeCount >= 2);
    assert.ok(successNormalizeCount >= 2);

    const storeSrc = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');
    assert.ok(storeSrc.includes('cancelRedirectDelaySeconds: DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS'));
    assert.ok(storeSrc.includes('successRedirectDelaySeconds: DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS'));

    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    assert.ok(hostedSrc.includes('redirectCountdown !== null && redirectCountdown > 0 && autoRedirectTarget'));
  });

  it('Prompt 20: normalizes and resolves per-store payment page theme across all OS combinations', () => {
    assert.deepEqual([...PAYMENT_PAGE_THEMES], ['system', 'dark', 'light']);
    assert.equal(DEFAULT_PAYMENT_PAGE_THEME, 'system');
    assert.equal(PAYMENT_PAGE_THEME_LABELS_BN.system, 'ডিফল্ট (সিস্টেম অনুযায়ী)');
    assert.equal(PAYMENT_PAGE_THEME_LABELS_BN.dark, 'নাইট');
    assert.equal(PAYMENT_PAGE_THEME_LABELS_BN.light, 'লাইট');

    assert.equal(normalizePaymentPageTheme(undefined), 'system');
    assert.equal(normalizePaymentPageTheme(null), 'system');
    assert.equal(normalizePaymentPageTheme('invalid'), 'system');
    assert.equal(normalizePaymentPageTheme('dark'), 'dark');
    assert.equal(normalizePaymentPageTheme('light'), 'light');
    assert.equal(normalizePaymentPageTheme('system'), 'system');

    // System follows device live
    assert.equal(resolveEffectiveCheckoutTheme('system', true), 'dark');
    assert.equal(resolveEffectiveCheckoutTheme('system', false), 'light');
    assert.equal(resolveEffectiveCheckoutTheme(undefined, true), 'dark');
    assert.equal(resolveEffectiveCheckoutTheme(undefined, false), 'light');
    // Merchant overrides ignore device theme
    assert.equal(resolveEffectiveCheckoutTheme('dark', false), 'dark');
    assert.equal(resolveEffectiveCheckoutTheme('dark', true), 'dark');
    assert.equal(resolveEffectiveCheckoutTheme('light', true), 'light');
    assert.equal(resolveEffectiveCheckoutTheme('light', false), 'light');

    assert.equal(normalizeStoreThemeLookupName('  SendX   BD  '), 'sendx bd');
    assert.equal(normalizeStoreThemeLookupName(''), '');

    const defaultMapped = mapStore('s1', { name: 'Demo Store' });
    assert.equal(defaultMapped.paymentPageTheme, 'system');
    const darkMapped = mapStore('s2', { name: 'Demo Store', paymentPageTheme: 'dark' });
    assert.equal(darkMapped.paymentPageTheme, 'dark');
    const lightMapped = mapStore('s3', { name: 'Demo Store', paymentPageTheme: 'light' });
    assert.equal(lightMapped.paymentPageTheme, 'light');
  });

  it('Prompt 20: enforces merchant-only theme UI, scoped pv-dark, no buyer toggle, and high contrast on all hosted screens', () => {
    const storeSettingsSrc = readFileSync(
      new URL('../components/StoreSettingsView.tsx', import.meta.url),
      'utf8'
    );
    const previewSrc = readFileSync(
      new URL('../components/PaymentPageSettingsView.tsx', import.meta.url),
      'utf8'
    );
    const hostedSrc = readFileSync(
      new URL('../components/HostedPaymentPage.tsx', import.meta.url),
      'utf8'
    );
    const cssSrc = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const htmlSrc = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

    // Merchant UI
    assert.match(storeSettingsSrc, /পেমেন্ট পেজের থিম/);
    assert.match(storeSettingsSrc, /PAYMENT_PAGE_THEME_LABELS_BN/);
    assert.match(previewSrc, /paymentPageTheme:\s*normalizePaymentPageTheme\(selectedStore\.paymentPageTheme\)/);

    // Scoped custom variant & no global merchant dark leak
    assert.match(cssSrc, /@custom-variant pv-dark/);
    assert.match(cssSrc, /\[data-checkout-theme="dark"\]/);
    assert.match(cssSrc, /\[data-checkout-theme="light"\]/);
    assert.match(htmlSrc, /data-pv-pay-initial-theme/);

    // Hosted page uses pv-dark exclusively (zero raw dark: classes)
    assert.equal((hostedSrc.match(/(?<![a-zA-Z0-9_-])dark:/g) || []).length, 0);
    assert.ok((hostedSrc.match(/data-checkout-theme=\{effectiveTheme\}/g) || []).length >= 4);
    assert.match(hostedSrc, /addEventListener\('change'/);

    // No buyer theme toggle anywhere on HostedPaymentPage
    assert.doesNotMatch(hostedSrc, /ThemeToggle|toggleTheme|থিম বদল|aria-label=".*থিম/);

    // Every heading has explicit light+dark color class (fixes cancelled screen dark-on-dark defect)
    assert.match(hostedSrc, /<h2 className="text-xl font-bold text-\[#102422\] pv-dark:text-\[#F1F7F6\]">পেমেন্ট বাতিল করা হয়েছে<\/h2>/);
    assert.match(hostedSrc, /pv-dark:placeholder:text-\[#9BBDB7\]/);
    assert.doesNotMatch(hostedSrc, /pv-dark:placeholder:text-\[#5B7A75\]/);
    assert.doesNotMatch(hostedSrc, /pv-dark:text-\[#84A19D\]/);
    assert.doesNotMatch(hostedSrc, /pv-dark:text-\[#8CA8A4\]/);
  });

  it('Prompt 20b: sends paymentPageTheme in workerPayload and mirrors public theme doc on every saveStoreSettings success path', () => {
    const storeSrc = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');
    const storeSettingsSrc = readFileSync(
      new URL('../components/StoreSettingsView.tsx', import.meta.url),
      'utf8'
    );
    const platformTabSrc = readFileSync(
      new URL('../components/SuperAdminPlatformStoreTab.tsx', import.meta.url),
      'utf8'
    );

    const startIdx = storeSrc.indexOf('const saveStoreSettings =');
    const endIdx = storeSrc.indexOf('const saveStoreWebhook =');
    assert.ok(startIdx > -1 && endIdx > startIdx);
    const section = storeSrc.slice(startIdx, endIdx);

    // workerPayload sent to saveStoreViaWorker(..., 'settings', ...) must include paymentPageTheme
    const wpMatch = section.match(/const workerPayload: Record<string, unknown> = \{[\s\S]*?\};/);
    assert.ok(wpMatch, 'Expected workerPayload in saveStoreSettings');
    assert.match(wpMatch[0], /\bpaymentPageTheme\b/);

    // syncPublicStoreThemeMirror must run on all 4 success branches:
    // 1) webhook-secret Worker save, 2) direct Firestore save, 3) retry Firestore save, 4) normal Worker fallback save
    const mirrorCalls = (section.match(/syncPublicStoreThemeMirror\(/g) || []).length;
    assert.equal(mirrorCalls, 4, `Expected 4 syncPublicStoreThemeMirror calls in saveStoreSettings, got ${mirrorCalls}`);

    // All saveStoreSettings call sites explicitly pass paymentPageTheme
    const settingsSaveBlocks = storeSettingsSrc.match(/await saveStoreSettings\([\s\S]*?\n\s*\}\);/g) || [];
    assert.equal(settingsSaveBlocks.length, 3);
    for (const block of settingsSaveBlocks) {
      assert.match(block, /\bpaymentPageTheme\b/);
    }
    assert.match(platformTabSrc, /paymentPageTheme:\s*normalizePaymentPageTheme\(subStore\.paymentPageTheme\)/);

    // Failed saves throw and never call applyLocal inside catch/error branches
    assert.match(section, /throw new Error\(workerRes\.error \|\| 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।'\);/);
    assert.match(section, /reportFirestoreError\(finalErr, OperationType\.UPDATE, `payStores\/\$\{storeId\}`\);/);

    // syncPublicStoreThemeMirror must be listed in useCallback dependencies
    assert.match(section, /attemptStoreOwnerSelfRepair,\s*syncPublicStoreThemeMirror,\s*reportFirestoreError/);
  });
});



