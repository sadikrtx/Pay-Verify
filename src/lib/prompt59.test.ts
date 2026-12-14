import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFunnelBuyerContact } from './funnelLogic';
import {
  computeSessionTimerProgress,
  resolveSessionCheckoutOptions,
} from './checkoutFlow';
import {
  createPublicSubscriptionCheckout,
  createWorkerSession,
  fetchPublicSubscriptionStatus,
  fetchSessionStatus,
  selectSessionMethod,
  validateSubscriptionClaimToken,
} from './workerClient';
import { mapSession, mapSubscriptionPurchase } from './storeMappers';
import type { WorkerSessionStatusResponse } from '../types/payment';

test('Prompt 59 (1): validateFunnelBuyerContact requires and format-validates buyerEmail', () => {
  assert.equal(validateFunnelBuyerContact('তানভীর আহমেদ', '01712345678').valid, false);
  assert.equal(validateFunnelBuyerContact('তানভীর আহমেদ', '01712345678', '   ').valid, false);
  assert.equal(validateFunnelBuyerContact('তানভীর আহমেদ', '01712345678', 'invalid@').valid, false);
  assert.equal(validateFunnelBuyerContact('তানভীর আহমেদ', '01712345678', 'user@bad').valid, false);

  const valid = validateFunnelBuyerContact(
    ' তানভীর আহমেদ ',
    '01712345678',
    '  MuseBuyer@PayVerify.com '
  );
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.cleanName, 'তানভীর আহমেদ');
    assert.equal(valid.cleanPhone, '01712345678');
    assert.equal(valid.cleanEmail, 'musebuyer@payverify.com');
  }
});

test('Prompt 59 (2): createPublicSubscriptionCheckout sends buyerEmail and OMITS method (method-agnostic creation)', async () => {
  let capturedBody: Record<string, unknown> | null = null;
  const mockFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        purchaseId: 'pur_59',
        reference: 'SUB-59',
        sessionId: 'sess_59',
        payablePaisa: 70000,
        expiresAt: 1800000000000,
      }),
      { status: 200 }
    );
  };

  const res = await createPublicSubscriptionCheckout(
    'https://worker.example.com',
    {
      subscriptionStoreId: 'store_platform_subscription',
      planId: 'plan_standard',
      billingCycle: 'monthly',
      buyerName: 'তানভীর আহমেদ',
      buyerPhone: '01712345678',
      buyerEmail: 'tanvir@example.com',
      returnOrigin: 'https://payverify.bd',
    },
    mockFetch as unknown as typeof fetch
  );

  assert.equal(res.sessionId, 'sess_59');
  assert.equal(res.payablePaisa, 70000);
  assert.ok(capturedBody);
  const body = capturedBody as Record<string, unknown>;
  assert.equal(body.buyerEmail, 'tanvir@example.com');
  assert.equal(body.buyerName, 'তানভীর আহমেদ');
  assert.equal(body.buyerPhone, '01712345678');
  assert.equal('method' in body, false, 'method must not be pre-selected at checkout creation');
});

test('Prompt 59 (2b): createWorkerSession allows omitting method for method-agnostic session creation', async () => {
  let capturedBody: Record<string, unknown> | null = null;
  const mockFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        sessionId: 'sess_agnostic',
        payablePaisa: 50000,
        number: '',
        expiresAt: 1800000000000,
      }),
      { status: 200 }
    );
  };

  await createWorkerSession(
    'https://worker.example.com',
    'sk_live_test',
    {
      orderId: 'ORD-59',
      amountPaisa: 50000,
    },
    mockFetch as unknown as typeof fetch
  );

  assert.ok(capturedBody);
  assert.equal('method' in (capturedBody as Record<string, unknown>), false);
});

test('Prompt 59 (3): fetchSessionStatus keeps method as null when session has no method chosen yet', async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        status: 'waiting',
        method: null,
        number: '',
        payablePaisa: 70000,
        expiresAt: 1800000000000,
        storeName: 'PayVerify সাবস্ক্রিপশন স্টোর',
        orderId: 'SUB-2026-0059',
        buyerEmail: 'tanvir@example.com',
        enabledMethods: ['bkash'],
        methodNumbers: {
          bkash: {
            number: '01309052759',
            type: 'personal',
            actionType: 'send_money',
          },
        },
      }),
      { status: 200 }
    );

  const status = await fetchSessionStatus(
    'https://worker.example.com',
    'sess_59',
    mockFetch as unknown as typeof fetch
  );

  assert.equal(status.method, null);
  assert.equal(status.buyerEmail, 'tanvir@example.com');
  assert.deepEqual(status.enabledMethods, ['bkash']);
});

test('Prompt 59 (3b): resolveSessionCheckoutOptions is strictly driven by enabledMethods (1 method vs 2 methods without code change)', () => {
  const baseSession: WorkerSessionStatusResponse = {
    status: 'waiting',
    method: null,
    number: '',
    payablePaisa: 70000,
    expiresAt: 1800000000000,
    trxId: null,
    storeName: 'PayVerify সাবস্ক্রিপশন স্টোর',
    orderId: 'SUB-2026-0059',
    enabledMethods: ['bkash'],
    methodNumbers: {
      bkash: {
        number: '01309052759',
        type: 'personal',
        actionType: 'send_money',
      },
      nagad: {
        number: '01812345678',
        type: 'personal',
        actionType: 'send_money',
      },
      rocket: {
        number: '01912345678',
        type: 'personal',
        actionType: 'send_money',
      },
    },
  };

  // Platform store today: only bKash enabled -> only bKash returned
  const singleMethodOptions = resolveSessionCheckoutOptions(baseSession);
  assert.equal(singleMethodOptions.length, 1);
  assert.equal(singleMethodOptions[0].method, 'bkash');
  assert.equal(singleMethodOptions[0].number, '01309052759');

  // Store enables Nagad as a 2nd method -> both bKash and Nagad returned automatically
  const twoMethodOptions = resolveSessionCheckoutOptions({
    ...baseSession,
    enabledMethods: ['bkash', 'nagad'],
  });
  assert.equal(twoMethodOptions.length, 2);
  assert.deepEqual(
    twoMethodOptions.map((o) => o.method),
    ['bkash', 'nagad']
  );
  assert.equal(twoMethodOptions[1].number, '01812345678');
});

test('Prompt 59 (3c): selectSessionMethod posts selected method and degrades gracefully on 404/501', async () => {
  let postedMethod: string | null = null;
  const okFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as { method?: string };
    postedMethod = body.method || null;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const res1 = await selectSessionMethod(
    'https://worker.example.com',
    'sess_59',
    'bkash',
    okFetch as unknown as typeof fetch
  );
  assert.equal(res1.supported, true);
  assert.equal(res1.ok, true);
  assert.equal(postedMethod, 'bkash');

  const fallbackFetch = async () => new Response('Not found', { status: 404 });
  const res2 = await selectSessionMethod(
    'https://worker.example.com',
    'sess_59',
    'nagad',
    fallbackFetch as unknown as typeof fetch
  );
  assert.equal(res2.supported, false);
});

test('Prompt 59 (1b): buyerEmail flows through fetchPublicSubscriptionStatus, validateSubscriptionClaimToken, and storeMappers', async () => {
  const statusFetch = async () =>
    new Response(
      JSON.stringify({
        status: 'paid',
        trxId: 'BKA998877',
        claimToken: 'claim_token_123456',
        planId: 'plan_standard',
        planName: 'স্ট্যান্ডার্ড',
        buyerEmail: '  Buyer@Example.com ',
      }),
      { status: 200 }
    );

  const subStatus = await fetchPublicSubscriptionStatus(
    'https://worker.example.com',
    'pur_59',
    'sess_59',
    statusFetch as unknown as typeof fetch
  );
  assert.equal(subStatus.buyerEmail, 'buyer@example.com');

  const claimFetch = async () =>
    new Response(
      JSON.stringify({
        valid: true,
        planId: 'plan_standard',
        planName: 'স্ট্যান্ডার্ড',
        buyerName: 'তানভীর',
        buyerEmail: 'Buyer@Example.com',
        billingCycle: 'monthly',
      }),
      { status: 200 }
    );

  const claimValid = await validateSubscriptionClaimToken(
    'https://worker.example.com',
    'pur_59',
    'claim_token_123456',
    claimFetch as unknown as typeof fetch
  );
  assert.equal(claimValid.valid, true);
  assert.equal(claimValid.buyerEmail, 'buyer@example.com');

  const mappedPurchase = mapSubscriptionPurchase('pur_59', {
    reference: 'SUB-59',
    planId: 'plan_standard',
    planName: 'স্ট্যান্ডার্ড',
    billingCycle: 'monthly',
    amountPaisa: 70000,
    method: null,
    buyerName: 'তানভীর',
    buyerPhone: '01712345678',
    buyerEmail: 'Buyer@Example.com',
    status: 'pending',
  });
  assert.equal(mappedPurchase.method, null);
  assert.equal(mappedPurchase.buyerEmail, 'buyer@example.com');

  const mappedSession = mapSession('sess_59', {
    accountId: 'platform',
    storeId: 'store_platform_subscription',
    orderId: 'SUB-59',
    method: null,
    number: '',
    amountPaisa: 70000,
    payablePaisa: 70000,
    status: 'waiting',
    buyerEmail: 'Buyer@Example.com',
  });
  assert.equal(mappedSession.method, null);
  assert.equal(mappedSession.buyerEmail, 'buyer@example.com');
});

test('Prompt 59 (header): computeSessionTimerProgress computes bounded 0..100 ratio', () => {
  assert.equal(computeSessionTimerProgress(15 * 60_000, 15 * 60_000), 100);
  assert.equal(computeSessionTimerProgress(7.5 * 60_000, 15 * 60_000), 50);
  assert.equal(computeSessionTimerProgress(0, 15 * 60_000), 0);
  assert.equal(computeSessionTimerProgress(-5000, 15 * 60_000), 0);
});
