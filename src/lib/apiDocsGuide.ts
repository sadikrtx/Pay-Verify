export const CANONICAL_PAYVERIFY_WORKER_URL =
  'https://pay-verify.sadikulislam45974.workers.dev';

export const PLACEHOLDER_STORE_ID = '<তোমার Store ID>';
export const PLACEHOLDER_STORE_API_KEY = '<তোমার Store API Key>';
export const PLACEHOLDER_WEBHOOK_SECRET = '<তোমার Webhook Secret>';

export interface GuideInfoRow {
  id: 'store_id' | 'store_api_key' | 'webhook_secret' | 'base_url';
  labelBn: string;
  whereBn: string;
  valueText: string;
  copyable?: boolean;
}

export interface GuideStepSpec {
  stepNumberBn: '১' | '২' | '৩' | '৪';
  id: 'step_1' | 'step_2' | 'step_3' | 'step_4';
  titleBn: string;
  badgeBn?: string;
  summaryBn: string;
  extraRuleBn?: string;
  whereToPutBn: string;
  code: string;
}

export const SECURITY_RULES_BN: readonly string[] = [
  'Store API Key আর Webhook Secret কখনো ব্রাউজারের code-এ রাখবে না — শুধু server-এ।',
  'আসল key কাউকে বা কোনো public জায়গায় দেবে না।',
  'কোড ব্লকগুলোতে শুধু placeholder আছে — আসল মান বসাবে শুধু নিজের server-এ।',
] as const;

export function resolveGuideBaseUrl(configuredWorkerUrl?: string | null): string {
  const cleaned = String(configuredWorkerUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned || cleaned.includes('example-worker.workers.dev')) {
    return CANONICAL_PAYVERIFY_WORKER_URL;
  }
  return cleaned;
}

export function resolveGuideAppOrigin(origin?: string | null): string {
  const cleaned = String(origin || '').trim().replace(/\/+$/, '');
  return cleaned || 'https://payverify.bd';
}

export function buildGuideInfoRows(baseUrl: string): GuideInfoRow[] {
  return [
    {
      id: 'store_id',
      labelBn: 'Store ID',
      whereBn: 'স্টোর সেটিংস → একদম উপরে',
      valueText: PLACEHOLDER_STORE_ID,
    },
    {
      id: 'store_api_key',
      labelBn: 'Store API Key',
      whereBn: 'স্টোর সেটিংস → স্টোর API কী (স্টোরের নিজস্ব Key)',
      valueText: PLACEHOLDER_STORE_API_KEY,
    },
    {
      id: 'webhook_secret',
      labelBn: 'Webhook Secret',
      whereBn: 'স্টোর সেটিংস → Webhook সেকশন',
      valueText: PLACEHOLDER_WEBHOOK_SECRET,
    },
    {
      id: 'base_url',
      labelBn: 'API বেস ঠিকানা',
      whereBn: 'সরাসরি নিচ থেকে কপি করো',
      valueText: baseUrl,
      copyable: true,
    },
  ];
}

export function buildGuideSteps(params: {
  baseUrl: string;
  appOrigin: string;
}): GuideStepSpec[] {
  const baseUrl = resolveGuideBaseUrl(params.baseUrl);
  const appOrigin = resolveGuideAppOrigin(params.appOrigin);

  const step1Code = `// তোমার backend checkout handler-এ বসাও (কখনো browser-এ নয়)
const PAYVERIFY_BASE_URL = "${baseUrl}";

export async function createPayVerifySession({ orderId, amountTaka, customer, siteOrigin }) {
  // এখানে তোমার Store ID বসাও
  const storeId = "${PLACEHOLDER_STORE_ID}";
  // এখানে তোমার Store API Key বসাও (server environment variable-এ রাখো)
  const storeApiKey = process.env.PAYVERIFY_STORE_KEY || "${PLACEHOLDER_STORE_API_KEY}";

  const res = await fetch(\`\${PAYVERIFY_BASE_URL}/session/create\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-store-key": storeApiKey,
    },
    body: JSON.stringify({
      storeId,
      orderId,
      amountPaisa: Math.round(Number(amountTaka) * 100), // টাকা থেকে পয়সা
      buyerName: customer.name,
      buyerPhone: customer.phone,
      buyerEmail: customer.email,
      successUrl: \`\${siteOrigin}/payment/success?orderId=\${encodeURIComponent(orderId)}\`,
      failUrl: \`\${siteOrigin}/payment/failed?orderId=\${encodeURIComponent(orderId)}\`,
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.sessionId) {
    throw new Error(data.error || "পেমেন্ট সেশন তৈরি করা যায়নি");
  }

  const paymentUrl =
    data.paymentUrl ||
    \`${appOrigin}/pay/\${encodeURIComponent(data.sessionId)}?worker=\${encodeURIComponent(PAYVERIFY_BASE_URL)}\`;

  return {
    sessionId: data.sessionId,
    payablePaisa: data.payablePaisa,
    expiresAt: data.expiresAt,
    paymentUrl,
  };
}`;

  const step2Code = `// তোমার frontend checkout পেজের Pay বাটনে বসাও
async function handleCheckoutPay(orderPayload) {
  const res = await fetch("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(orderPayload),
  });

  const data = await res.json();
  if (!res.ok || !data.paymentUrl) {
    alert(data.error || "পেমেন্ট পেজ খোলা যায়নি");
    return;
  }

  // কাস্টমারকে ধাপ ১ থেকে পাওয়া paymentUrl-এ পাঠাও (পেমেন্ট শেষে successUrl-এ ফিরবে)
  window.location.href = data.paymentUrl;
}`;

  const step3Code = `// তোমার backend webhook route-এ বসাও (যেমন: POST /api/payverify-webhook)
import crypto from "node:crypto";

export async function handlePayVerifyWebhook(req, res) {
  // এখানে তোমার Webhook Secret বসাও (server environment variable-এ রাখো)
  const webhookSecret = process.env.PAYVERIFY_WEBHOOK_SECRET || "${PLACEHOLDER_WEBHOOK_SECRET}";

  const signature = String(req.headers["x-payverify-signature"] || "");
  const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(req.body);

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const valid =
    signature.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));

  if (!valid) {
    return res.status(401).json({ error: "Invalid webhook signature" });
  }

  const event = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  if (event.event !== "payment.confirmed") {
    return res.status(200).json({ ok: true });
  }

  // এখানে তোমার Store ID বসাও
  const expectedStoreId = "${PLACEHOLDER_STORE_ID}";
  if (event.storeId && event.storeId !== expectedStoreId) {
    return res.status(403).json({ error: "Store mismatch" });
  }

  // Idempotency: একই ইভেন্ট দুইবার এলে একবারই প্রসেস করবে
  const order = await db.orders.findByOrderId(event.orderId);
  if (!order || order.status === "paid") {
    return res.status(200).json({ ok: true });
  }

  // অর্ডারকে "paid" ধরবে শুধু এই webhook পেলেই
  await db.orders.markPaid(event.orderId, {
    sessionId: event.sessionId,
    trxId: event.trxId,
    method: event.method,
    payablePaisa: event.payablePaisa,
    paidAt: event.paidAt,
  });

  return res.status(200).json({ ok: true });
}`;

  const step4Code = `// ডেলিভারির আগে তোমার server-এ ব্যাকআপ স্ট্যাটাস যাচাই করতে বসাও
const PAYVERIFY_BASE_URL = "${baseUrl}";

export async function checkPayVerifySessionStatus(sessionId) {
  const res = await fetch(
    \`\${PAYVERIFY_BASE_URL}/session/\${encodeURIComponent(sessionId)}/status\`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    }
  );

  if (!res.ok) {
    throw new Error(\`স্ট্যাটাস পাওয়া যায়নি (HTTP \${res.status})\`);
  }

  const data = await res.json();
  // data.status হতে পারে: "waiting" | "paid" | "expired" | "cancelled"
  return {
    isPaid: data.status === "paid",
    status: data.status,
    trxId: data.trxId || null,
    method: data.method || null,
    payablePaisa: data.payablePaisa,
  };
}`;

  return [
    {
      stepNumberBn: '১',
      id: 'step_1',
      titleBn: 'ধাপ ১ — পেমেন্ট সেশন তৈরি করো',
      summaryBn:
        'তোমার সাইটের server থেকে অর্ডারের টাকা, অর্ডার আইডি ও কাস্টমার তথ্য পাঠিয়ে পেমেন্ট সেশন তৈরি করো।',
      whereToPutBn: 'কোথায় বসাবে: তোমার backend checkout route-এ (যেমন: POST /api/checkout)',
      code: step1Code,
    },
    {
      stepNumberBn: '২',
      id: 'step_2',
      titleBn: 'ধাপ ২ — কাস্টমারকে পেমেন্ট পেজে পাঠাও',
      summaryBn:
        'ধাপ ১ থেকে পাওয়া paymentUrl-এ কাস্টমারকে পাঠাও; পেমেন্ট শেষে কাস্টমার তোমার successUrl-এ ফিরে আসবে।',
      whereToPutBn: 'কোথায় বসাবে: তোমার frontend checkout বাটনের click handler-এ',
      code: step2Code,
    },
    {
      stepNumberBn: '৩',
      id: 'step_3',
      titleBn: 'ধাপ ৩ — Webhook বসাও',
      badgeBn: 'সবচেয়ে জরুরি',
      summaryBn:
        'অর্ডারকে "paid" ধরবে শুধু এই webhook পেলেই — ব্রাউজারের success পেজ দেখে নয়।',
      extraRuleBn:
        'Idempotency: একই ইভেন্ট দুইবার এলে একবারই প্রসেস করবে (অর্ডার আগেই paid থাকলে আবার আপডেট করবে না)।',
      whereToPutBn: 'কোথায় বসাবে: তোমার backend webhook endpoint-এ (যেমন: POST /api/payverify-webhook)',
      code: step3Code,
    },
    {
      stepNumberBn: '৪',
      id: 'step_4',
      titleBn: 'ধাপ ৪ — স্ট্যাটাস যাচাই (ব্যাকআপ)',
      summaryBn:
        'ডেলিভারি দেওয়ার আগে প্রয়োজনে sessionId দিয়ে পেমেন্টের বর্তমান অবস্থা সার্ভার থেকে মিলিয়ে নাও।',
      whereToPutBn: 'কোথায় বসাবে: তোমার server-এর order verification / delivery চেকের আগে',
      code: step4Code,
    },
  ];
}

export function buildFullIntegrationGuideText(params: {
  baseUrl: string;
  appOrigin: string;
}): string {
  const baseUrl = resolveGuideBaseUrl(params.baseUrl);
  const steps = buildGuideSteps({ baseUrl, appOrigin: params.appOrigin });
  const infoRows = buildGuideInfoRows(baseUrl);

  const lines: string[] = [
    '# PayVerify BD — ধাপে ধাপে পেমেন্ট ইন্টিগ্রেশন গাইড',
    '',
    'নির্দেশনা (AI বা ডেভেলপারের জন্য):',
    'এই প্রজেক্টে PayVerify BD পেমেন্ট গেটওয়ে ধাপে ধাপে ইন্টিগ্রেট করো। নিচের প্রতিটি কোড ব্লক তার নির্দেশিত ফাইল/হ্যান্ডলারে বসাও এবং সব placeholder মান শুধু server-side environment variable-এ বসাবে।',
    '',
    '## তোমার তথ্য কোথায় পাবে',
    ...infoRows.map((row) => `- ${row.labelBn}: ${row.whereBn} (মান: ${row.valueText})`),
    '',
    '## ধাপে ধাপে কোড বসাও',
  ];

  for (const step of steps) {
    const titleSuffix = step.badgeBn ? ` (${step.badgeBn})` : '';
    lines.push('');
    lines.push(`### ${step.titleBn}${titleSuffix}`);
    lines.push(step.summaryBn);
    if (step.extraRuleBn) {
      lines.push(step.extraRuleBn);
    }
    lines.push(step.whereToPutBn);
    lines.push('```js');
    lines.push(step.code);
    lines.push('```');
  }

  lines.push('');
  lines.push('## নিরাপত্তা নিয়ম');
  for (const rule of SECURITY_RULES_BN) {
    lines.push(`- ${rule}`);
  }

  return lines.join('\n');
}
