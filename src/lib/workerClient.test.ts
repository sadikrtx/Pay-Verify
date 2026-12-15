import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeviceQrPayload,
  createStoreApiCredentialViaWorker,
  createWorkerSession,
  DEFAULT_PUBLIC_WORKER_BASE_URL,
  fetchPublicSubscriptionStatus,
  fetchSessionStatus,
  fetchStoreApiCredentialStatus,
  formatMaskedApiSecretFromTail,
  normalizeWorkerBaseUrl,
  recoverSubscriptionPurchase,
  resolvePublicWorkerBaseUrl,
  revokeStoreApiCredentialViaWorker,
  submitSessionVerification,
} from './workerClient';
import { generateDeviceKey, generateRotatedRevokedHash, sha256Hex } from './crypto';

test('normalizeWorkerBaseUrl strips trailing slashes and blocks unsafe schemes', () => {
  assert.equal(
    normalizeWorkerBaseUrl('https://payverify.workers.dev///'),
    'https://payverify.workers.dev'
  );
  assert.throws(() => normalizeWorkerBaseUrl('javascript:alert(1)'));
});

test('fetchSessionStatus calls GET {workerBaseUrl}/session/{sessionId}/status cleanly', async () => {
  let calledUrl = '';
  const mockFetch = (async (url: string | URL | Request) => {
    calledUrl = String(url);
    return new Response(
      JSON.stringify({
        status: 'waiting',
        method: 'bkash',
        number: '01711223344',
        payablePaisa: 125_037,
        expiresAt: 1_760_000_900_000,
        trxId: null,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const status = await fetchSessionStatus('https://w.example.com/', 'ps_abc123', mockFetch);
  assert.equal(calledUrl, 'https://w.example.com/session/ps_abc123/status');
  assert.equal(status.status, 'waiting');
  assert.equal(status.method, 'bkash');
  assert.equal(status.payablePaisa, 125_037);
  assert.equal(status.trxId, null);
});

test('createWorkerSession sends x-store-key header and exact integer amountPaisa', async () => {
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedHeaders = (init?.headers as Record<string, string>) || {};
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        sessionId: 'ps_new99',
        payablePaisa: 50_003,
        number: '01819887766',
        expiresAt: 1_760_000_900_000,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await createWorkerSession(
    'https://w.example.com',
    'secret_store_key_123',
    { orderId: 'KB-77', amountPaisa: 50_000, method: 'nagad' },
    mockFetch
  );

  assert.equal(capturedHeaders['x-store-key'], 'secret_store_key_123');
  assert.equal(capturedBody.orderId, 'KB-77');
  assert.equal(capturedBody.amountPaisa, 50_000);
  assert.equal(capturedBody.method, 'nagad');
  assert.equal(res.sessionId, 'ps_new99');
  assert.equal(res.payablePaisa, 50_003);
});

test('device key generation, QR payload, and revocation rotation produce valid 64-char SHA-256 digests', async () => {
  const { rawKey, keyHash } = await generateDeviceKey();
  assert.equal(keyHash.length, 64);
  assert.equal(await sha256Hex(rawKey), keyHash);

  const rotated = await generateRotatedRevokedHash();
  assert.equal(rotated.length, 64);
  assert.notEqual(rotated, keyHash);

  const qr = JSON.parse(buildDeviceQrPayload('https://w.example.com/', rawKey));
  assert.deepEqual(qr, { workerBaseUrl: 'https://w.example.com', deviceKey: rawKey });
});

test('submitSessionVerification preserves failureReason on both 200 and non-2xx responses', async () => {
  const mockFetch200 = (async () =>
    new Response(JSON.stringify({ status: 'failed', failureReason: 'trxid_used' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  const res200 = await submitSessionVerification(
    'https://w.example.com',
    'ps_123',
    { method: 'bkash', trxId: 'USED123456', sender: '01711223344' },
    mockFetch200
  );
  assert.equal(res200.supported, true);
  assert.equal(res200.status, 'failed');
  assert.equal(res200.failureReason, 'trxid_used');

  const mockFetch409 = (async () =>
    new Response(JSON.stringify({ status: 'failed', failureReason: 'trxid_used' }), {
      status: 409,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  const res409 = await submitSessionVerification(
    'https://w.example.com',
    'ps_123',
    { method: 'bkash', trxId: 'USED123456', sender: '01711223344' },
    mockFetch409
  );
  assert.equal(res409.supported, true);
  assert.equal(res409.status, 'failed');
  assert.equal(res409.failureReason, 'trxid_used');
});

test('fetchPublicSubscriptionStatus preserves failureReason and optional expected/received amounts', async () => {
  const mockFetchUsed = (async () =>
    new Response(JSON.stringify({ status: 'failed', failureReason: 'trxid_used' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  const used = await fetchPublicSubscriptionStatus(
    'https://w.example.com',
    'pur_1',
    'ps_1',
    mockFetchUsed
  );
  assert.equal(used.status, 'failed');
  assert.equal(used.failureReason, 'trxid_used');

  const mockFetchMismatch = (async () =>
    new Response(
      JSON.stringify({
        status: 'failed',
        failureReason: 'amount_mismatch',
        expectedAmountPaisa: 99_900,
        receivedAmountPaisa: 50_000,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const mismatch = await fetchPublicSubscriptionStatus(
    'https://w.example.com',
    'pur_2',
    'ps_2',
    mockFetchMismatch
  );
  assert.equal(mismatch.status, 'failed');
  assert.equal(mismatch.failureReason, 'amount_mismatch');
  assert.equal(mismatch.expectedAmountPaisa, 99_900);
  assert.equal(mismatch.receivedAmountPaisa, 50_000);
});

test('recoverSubscriptionPurchase posts normalized { phone, trxId } to /subscription/recover and returns claim context', async () => {
  let calledUrl = '';
  let capturedBody: Record<string, unknown> = {};
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        ok: true,
        purchaseId: 'pur_rec_101',
        claimToken: 'tok_rotated_claim_9876543210',
        planName: 'স্ট্যান্ডার্ড',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await recoverSubscriptionPurchase(
    'https://w.example.com/',
    { phone: '+880 1712-345678', trxId: '  bka89m4k2p  ' },
    mockFetch
  );

  assert.equal(calledUrl, 'https://w.example.com/subscription/recover');
  assert.deepEqual(capturedBody, { phone: '01712345678', trxId: 'BKA89M4K2P' });
  assert.deepEqual(res, {
    ok: true,
    purchaseId: 'pur_rec_101',
    claimToken: 'tok_rotated_claim_9876543210',
    planName: 'স্ট্যান্ডার্ড',
  });
});

test('recoverSubscriptionPurchase converts Bangla digits and collapses any failure into not_found', async () => {
  let capturedBody: Record<string, unknown> = {};
  const mockNotFound = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({ ok: false, error: 'not_found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const resNotFound = await recoverSubscriptionPurchase(
    'https://w.example.com',
    { phone: '০১৭১২৩৪৫৬৭৮', trxId: 'OLDTRX123' },
    mockNotFound
  );
  assert.deepEqual(capturedBody, { phone: '01712345678', trxId: 'OLDTRX123' });
  assert.deepEqual(resNotFound, { ok: false, error: 'not_found' });

  const resEmpty = await recoverSubscriptionPurchase(
    'https://w.example.com',
    { phone: '', trxId: 'ABC123' },
    mockNotFound
  );
  assert.deepEqual(resEmpty, { ok: false, error: 'not_found' });
});

test('createStoreApiCredentialViaWorker returns complete apiKey and full untruncated secret verbatim', async () => {
  const fullKey = 'pvk_live_9f8e7d6c5b4a3210fedcba9876543210';
  const fullSecret = 'pvs_live_a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff';
  let capturedUrl = '';
  let capturedMethod = '';
  let capturedAuth = '';

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedMethod = init?.method || '';
    capturedAuth = (init?.headers as Record<string, string>)?.Authorization || '';
    return new Response(
      JSON.stringify({ ok: true, apiKey: fullKey, secret: fullSecret }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await createStoreApiCredentialViaWorker(
    'https://w.example.com/',
    'store_alpha_1',
    async () => 'firebase-id-token-1',
    mockFetch
  );

  assert.equal(capturedUrl, 'https://w.example.com/store/store_alpha_1/api-credential');
  assert.equal(capturedMethod, 'POST');
  assert.equal(capturedAuth, 'Bearer firebase-id-token-1');
  assert.equal(res.ok, true);
  assert.equal(res.apiKey, fullKey);
  assert.equal(res.secret, fullSecret);
  assert.equal(res.secret.length, fullSecret.length);
});

test('fetchStoreApiCredentialStatus parses exists=true, exists=false, and isolates stores', async () => {
  const createdIso = '2026-11-28T10:15:30.000Z';
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith('/store/store_one/api-credential')) {
      return new Response(
        JSON.stringify({
          exists: true,
          apiKey: 'pvk_store_one_key',
          secretTail: 'd4e5f6',
          createdAt: createdIso,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (u.endsWith('/store/store_two/api-credential')) {
      return new Response(JSON.stringify({ exists: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unexpected_url' }), { status: 404 });
  }) as typeof fetch;

  const st1 = await fetchStoreApiCredentialStatus('https://w.example.com', 'store_one', 'tok_a', mockFetch);
  assert.equal(st1.exists, true);
  assert.equal(st1.apiKey, 'pvk_store_one_key');
  assert.equal(st1.secretTail, 'd4e5f6');
  assert.equal(st1.createdAtMs, Date.parse(createdIso));

  const st2 = await fetchStoreApiCredentialStatus('https://w.example.com', 'store_two', 'tok_a', mockFetch);
  assert.deepEqual(st2, {
    exists: false,
    apiKey: null,
    secretTail: null,
    createdAtMs: null,
  });
});

test('fetchStoreApiCredentialStatus retries once on 401 and throws Bangla error on failure (never silent exists=false)', async () => {
  let attempts = 0;
  const mockRetryFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    attempts += 1;
    const auth = (init?.headers as Record<string, string>)?.Authorization || '';
    if (attempts === 1) {
      assert.equal(auth, 'Bearer stale_token');
      return new Response(JSON.stringify({ error: 'expired' }), { status: 401 });
    }
    assert.equal(auth, 'Bearer fresh_token');
    return new Response(
      JSON.stringify({ exists: true, apiKey: 'pvk_refreshed', secretTail: '9988', createdAt: 1764320000000 }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const refreshed = await fetchStoreApiCredentialStatus(
    'https://w.example.com',
    'store_retry',
    async (force) => (force ? 'fresh_token' : 'stale_token'),
    mockRetryFetch
  );
  assert.equal(attempts, 2);
  assert.equal(refreshed.exists, true);
  assert.equal(refreshed.apiKey, 'pvk_refreshed');

  const mock500 = (async () =>
    new Response(JSON.stringify({ error: 'internal_error' }), { status: 500 })) as typeof fetch;
  await assert.rejects(
    () => fetchStoreApiCredentialStatus('https://w.example.com', 'store_err', 'tok', mock500),
    /API credential স্ট্যাটাস লোড করা যায়নি/
  );

  const mockNetworkFail = (async () => {
    throw new Error('ECONNREFUSED');
  }) as unknown as typeof fetch;
  await assert.rejects(
    () => fetchStoreApiCredentialStatus('https://w.example.com', 'store_err', 'tok', mockNetworkFail),
    /সার্ভারের সাথে সংযোগ করা যায়নি/
  );
});

test('revokeStoreApiCredentialViaWorker posts to /store/:id/api-credential/revoke and formatMaskedApiSecretFromTail preserves tail', async () => {
  let calledUrl = '';
  let calledMethod = '';
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    calledMethod = init?.method || '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  await revokeStoreApiCredentialViaWorker('https://w.example.com', 'store_rev', 'tok_r', mockFetch);
  assert.equal(calledUrl, 'https://w.example.com/store/store_rev/api-credential/revoke');
  assert.equal(calledMethod, 'POST');

  assert.equal(formatMaskedApiSecretFromTail('a9b8c7'), '••••••••••••••••••••a9b8c7');
  assert.equal(formatMaskedApiSecretFromTail('••••a9b8'), '••••a9b8');
  assert.equal(formatMaskedApiSecretFromTail(null), '••••••••••••••••••••••••');
});

test('resolvePublicWorkerBaseUrl falls back to default platform Worker URL when ?worker= is absent', () => {
  assert.equal(DEFAULT_PUBLIC_WORKER_BASE_URL, 'https://pay-verify.sadikulislam45974.workers.dev');
  assert.equal(resolvePublicWorkerBaseUrl(), 'https://pay-verify.sadikulislam45974.workers.dev');
});

test('fetchSessionStatus parses Worker v5.8 methods array and methodLocked flag cleanly', async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        status: 'waiting',
        method: 'bkash',
        number: '01711000001',
        methods: [
          { method: 'bkash', number: '01711000001' },
          { method: 'nagad', number: '01811000002' },
          { method: 'rocket', number: '01911000003' },
          { method: 'upay', number: '01611000004' },
          { method: 'nagad', number: '01899999999' }, // duplicate ignored
          { method: 'unknown', number: '01500000000' }, // invalid ignored
        ],
        methodLocked: false,
        payablePaisa: 55000,
        amountPaisa: 55000,
        expiresAt: 1_900_000_000_000,
        storeName: 'সব মাধ্যম শপ',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const status = await fetchSessionStatus(DEFAULT_PUBLIC_WORKER_BASE_URL, 'ps_v58', mockFetch);
  assert.equal(status.methodLocked, false);
  assert.deepEqual(status.methods, [
    { method: 'bkash', number: '01711000001' },
    { method: 'nagad', number: '01811000002' },
    { method: 'rocket', number: '01911000003' },
    { method: 'upay', number: '01611000004' },
  ]);
});

test('submitSessionVerification POSTs { trxId, method } to /session/{sessionId}/claim and falls back to /verify on 404', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const mockClaimOk = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ ok: true, matched: true, trxId: 'NGD88AA99' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const claimed = await submitSessionVerification(
    'https://pay-verify.sadikulislam45974.workers.dev',
    'ps_claim_1',
    { method: 'nagad', trxId: 'NGD88AA99', sender: '' },
    mockClaimOk
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://pay-verify.sadikulislam45974.workers.dev/session/ps_claim_1/claim');
  assert.deepEqual(calls[0].body, { trxId: 'NGD88AA99', method: 'nagad' });
  assert.equal(claimed.supported, true);
  assert.equal(claimed.status, 'paid');
  assert.equal(claimed.trxId, 'NGD88AA99');

  // Legacy Worker without /claim (404) falls back to /verify
  const fallbackUrls: string[] = [];
  const mockFallback = (async (url: string | URL | Request) => {
    const u = String(url);
    fallbackUrls.push(u);
    if (u.endsWith('/claim')) {
      return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    }
    return new Response(JSON.stringify({ status: 'waiting', trxId: 'RKT77BB66' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const fallbackRes = await submitSessionVerification(
    'https://w.example.com',
    'ps_legacy_1',
    { method: 'rocket', trxId: 'RKT77BB66', sender: '01911223344' },
    mockFallback
  );
  assert.deepEqual(fallbackUrls, [
    'https://w.example.com/session/ps_legacy_1/claim',
    'https://w.example.com/session/ps_legacy_1/verify',
  ]);
  assert.equal(fallbackRes.supported, true);
  assert.equal(fallbackRes.status, 'waiting');
});

test('fetchSessionStatus parses claimedTrxId, claimedAt, failureReason, and expected/received amounts', async () => {
  const claimedAt = 1_760_000_000_000;
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        status: 'waiting',
        method: 'bkash',
        number: '01711000001',
        claimedTrxId: 'BKA99ZZ11',
        claimedAt,
        failureReason: 'amount_mismatch',
        expectedAmountPaisa: 50_000,
        receivedAmountPaisa: 45_000,
        payablePaisa: 50_000,
        expiresAt: claimedAt + 900_000,
        storeName: 'ক্লেইম শপ',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const status = await fetchSessionStatus(DEFAULT_PUBLIC_WORKER_BASE_URL, 'ps_claim_status', mockFetch);
  assert.equal(status.claimedTrxId, 'BKA99ZZ11');
  assert.equal(status.claimedAt, claimedAt);
  assert.equal(status.claimWaitSeconds, 30);
  assert.equal(status.failureReason, 'amount_mismatch');
  assert.equal(status.expectedAmountPaisa, 50_000);
  assert.equal(status.receivedAmountPaisa, 45_000);

  const mockCustomWait = (async () =>
    new Response(
      JSON.stringify({
        status: 'waiting',
        method: 'bkash',
        number: '01711000001',
        claimWaitSeconds: 15,
        payablePaisa: 50_000,
        expiresAt: claimedAt + 900_000,
        storeName: 'ক্লেইম শপ',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const customStatus = await fetchSessionStatus(DEFAULT_PUBLIC_WORKER_BASE_URL, 'ps_wait_15', mockCustomWait);
  assert.equal(customStatus.claimWaitSeconds, 15);
});

test('submitSessionVerification never confirms payment from TrxID alone and surfaces network/HTTP errors instead of spinning forever', async () => {
  // 1. Claim accepted with { ok: true, claimedTrxId } (no status: 'paid') stays 'waiting'
  const mockAccepted = (async () =>
    new Response(
      JSON.stringify({ ok: true, claimedTrxId: 'RND123456', claimedAt: 1_760_000_000_000 }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const accepted = await submitSessionVerification(
    DEFAULT_PUBLIC_WORKER_BASE_URL,
    'ps_wait_only',
    { method: 'bkash', trxId: 'RND123456', sender: '' },
    mockAccepted
  );
  assert.equal(accepted.supported, true);
  assert.equal(accepted.status, 'waiting');
  assert.equal(accepted.networkError, undefined);

  // 2. Network exception surfaces networkError (never swallowed as supported: false)
  const mockNetworkFail = (async () => {
    throw new Error('Failed to fetch');
  }) as unknown as typeof fetch;

  const netErr = await submitSessionVerification(
    DEFAULT_PUBLIC_WORKER_BASE_URL,
    'ps_net_fail',
    { method: 'nagad', trxId: 'NGD112233', sender: '' },
    mockNetworkFail
  );
  assert.equal(netErr.supported, true);
  assert.ok(netErr.networkError && netErr.networkError.includes('Failed to fetch'));

  // 3. HTTP 500 server error surfaces real networkError so spinner stops immediately
  const mock500 = (async () =>
    new Response(JSON.stringify({ error: 'database_unavailable' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  const err500 = await submitSessionVerification(
    DEFAULT_PUBLIC_WORKER_BASE_URL,
    'ps_err_500',
    { method: 'bkash', trxId: 'BKA555555', sender: '' },
    mock500
  );
  assert.equal(err500.supported, true);
  assert.equal(err500.httpStatus, 500);
  assert.ok(err500.networkError && err500.networkError.includes('500'));
});

test('fetchSessionStatus parses optional paymentCategories, bankDetails, and banglaQr safely', async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        status: 'waiting',
        method: 'bkash',
        number: '01711000001',
        methods: [{ method: 'bkash', number: '01711000001' }],
        payablePaisa: 14900,
        expiresAt: 1_900_000_000_000,
        storeName: 'Daraz Style Shop',
        orderId: 'SXB-2026-01',
        paymentCategories: { mobileBanking: true, card: false, bank: true, banglaQr: true },
        bankDetails: {
          bankName: 'City Bank',
          accountName: 'Daraz Style Shop',
          accountNumber: '2100099887766',
          branch: 'Banani',
        },
        banglaQr: {
          merchantId: 'BQR-8811',
          qrImageDataUrl: 'data:image/png;base64,AAAA',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as typeof fetch;

  const res = await fetchSessionStatus(DEFAULT_PUBLIC_WORKER_BASE_URL, 'ps_cat_20', mockFetch);
  assert.equal(res.orderId, 'SXB-2026-01');
  assert.deepEqual(res.paymentCategories, {
    mobileBanking: true,
    card: false,
    bank: true,
    banglaQr: true,
  });
  assert.equal(res.bankDetails?.bankName, 'City Bank');
  assert.equal(res.banglaQr?.merchantId, 'BQR-8811');
  assert.equal(res.banglaQr?.qrImageDataUrl, 'data:image/png;base64,AAAA');
});




