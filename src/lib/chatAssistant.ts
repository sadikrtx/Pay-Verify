import { toBanglaDigits } from './checkoutFlow';
import { formatLimitBn, formatPlanPriceBn } from './planEngine';
import type { PublicKnowledgePayload, PublicKnowledgePlan } from './publicKnowledge';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAtMs: number;
}

export interface ChatAssistantInsideContext {
  activeSectionLabel?: string;
  planName?: string;
  merchantDisplayName?: string;
}

export const PUBLIC_CHAT_QUICK_QUESTIONS: readonly string[] = [
  'প্যাকেজের দাম কত?',
  'ফ্রি ট্রায়াল কীভাবে শুরু করবো?',
  'বিকাশ ও নগদ নম্বর কীভাবে যুক্ত করবো?',
  'ফোন অ্যাপ সংযোগ কীভাবে করবো?',
];

export const INSIDE_CHAT_QUICK_QUESTIONS: readonly string[] = [
  'প্যাকেজের দাম কত?',
  'ফোন সংযোগ কীভাবে করবো?',
  'বিকাশ/নগদ নম্বর ও Webhook কোথায় সেট করবো?',
  'টেস্ট পেমেন্ট কীভাবে যাচাই করবো?',
];

function normalizeQuery(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[?!.,।,:;()"'`]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function includesAny(text: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => text.includes(kw));
}

function formatPlanSummaryLine(plan: PublicKnowledgePlan, index: number): string {
  const numBn = toBanglaDigits(String(index + 1));
  const trialTag = plan.isTrialPlan ? ' (ফ্রি ট্রায়াল শুরু)' : '';
  const monthlyText = `${toBanglaDigits(formatPlanPriceBn(plan.priceMonthly))}/মাস`;
  const yearlyText =
    typeof plan.priceYearly === 'number' && plan.priceYearly > 0
      ? ` · বাৎসরিক ${toBanglaDigits(formatPlanPriceBn(plan.priceYearly))}/বছর`
      : '';

  const storeText = formatLimitBn(plan.storeLimit, 'টি স্টোর');
  const deviceText = formatLimitBn(plan.deviceLimit, 'টি ফোন');
  const sessionText =
    plan.dailySessionCap === 0
      ? 'আনলিমিটেড দৈনিক সেশন'
      : `দৈনিক ${toBanglaDigits(String(plan.dailySessionCap))}টি সেশন`;

  const perks: string[] = [];
  if (plan.features.apiAccess) perks.push('API ও Webhook');
  if (plan.features.woocommerce) perks.push('WooCommerce');
  if (plan.features.members > 0) {
    perks.push(`${toBanglaDigits(String(plan.features.members))} জন টিম মেম্বার`);
  }
  const perksLine = perks.length > 0 ? `\n   সুবিধা: ${perks.join(', ')}` : '';

  return `${numBn}. ${plan.name}${trialTag}\n   দাম: ${monthlyText}${yearlyText}\n   সীমা: ${storeText}, ${deviceText}, ${sessionText}${perksLine}`;
}

function buildPricingAnswer(knowledge: PublicKnowledgePayload): string {
  if (knowledge.plans.length === 0) {
    const supportBits: string[] = [];
    if (knowledge.support.whatsapp) supportBits.push(`WhatsApp: ${knowledge.support.whatsapp}`);
    if (knowledge.support.phone) supportBits.push(`ফোন: ${knowledge.support.phone}`);
    const contactSuffix =
      supportBits.length > 0 ? `\n\nযোগাযোগ করুন:\n${supportBits.join(' · ')}` : '';
    return `বর্তমানে পাবলিক পেজে কোনো প্যাকেজ তালিকাভুক্ত নেই। প্যাকেজের সর্বশেষ তথ্যের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।${contactSuffix}`;
  }

  const lines = knowledge.plans.map((p, idx) => formatPlanSummaryLine(p, idx));
  const trialPlan = knowledge.plans.find((p) => p.isTrialPlan);
  const trialNote = trialPlan
    ? `\n\nশুরুতে "${trialPlan.name}"-এ ফ্রি ট্রায়াল নিয়ে সবকিছু যাচাই করে তারপর পেইড প্যাকেজে যেতে পারবেন।`
    : '\n\nপছন্দের প্যাকেজটি বেছে নিলে সরাসরি বিকাশ/নগদ/রকেট/উপায় দিয়ে সাবস্ক্রাইব করা যায়।';

  return `PayVerify BD-এর বর্তমান প্যাকেজ ও মূল্য তালিকা:\n\n${lines.join('\n\n')}${trialNote}`;
}

function findBestFaqMatch(
  normalizedQuery: string,
  knowledge: PublicKnowledgePayload
): { question: string; answer: string } | null {
  if (!normalizedQuery || knowledge.landing.faqs.length === 0) return null;
  const tokens = normalizedQuery.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;

  let bestScore = 0;
  let bestFaq: { question: string; answer: string } | null = null;

  for (const faq of knowledge.landing.faqs) {
    const qNorm = normalizeQuery(faq.question);
    const aNorm = normalizeQuery(faq.answer);
    if (qNorm.includes(normalizedQuery) || normalizedQuery.includes(qNorm)) {
      return faq;
    }
    let score = 0;
    for (const token of tokens) {
      if (qNorm.includes(token)) score += 3;
      else if (aNorm.includes(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestFaq = faq;
    }
  }

  return bestScore >= 3 ? bestFaq : null;
}

function formatSupportSuffix(knowledge: PublicKnowledgePayload): string {
  const parts: string[] = [];
  if (knowledge.support.whatsapp) parts.push(`WhatsApp: ${knowledge.support.whatsapp}`);
  if (knowledge.support.phone) parts.push(`ফোন: ${knowledge.support.phone}`);
  return parts.length > 0 ? `\n\nসরাসরি সহায়তা: ${parts.join(' | ')}` : '';
}

/**
 * Deterministic Bangla support assistant backed 100% by PayVerify's live Firestore knowledge payload.
 * Never makes failing external network calls, never leaks merchant secrets, and always answers
 * live package pricing accurately.
 */
export function generateSupportChatReply(params: {
  question: string;
  knowledge: PublicKnowledgePayload;
  mode: 'public' | 'inside';
  insideContext?: ChatAssistantInsideContext;
}): string {
  const { question, knowledge, mode, insideContext } = params;
  const q = normalizeQuery(question);

  if (!q) {
    return 'আপনার প্রশ্নটি লিখুন বা নিচের যেকোনো দ্রুত প্রশ্নে ট্যাপ করুন।';
  }

  // 1. Pricing / plans intent (highest priority — always answers live Firestore prices)
  if (
    includesAny(q, [
      'দাম',
      'প্যাকেজ',
      'মূল্য',
      'টাকা',
      'খরচ',
      'চার্জ',
      'ফি',
      'মাসিক',
      'বাৎসরিক',
      'বছর',
      'সাবস্ক্রিপশন',
      'প্রাইস',
      'প্ল্যান',
      'price',
      'pricing',
      'plan',
      'plans',
      'package',
      'cost',
      'fee',
      'monthly',
      'yearly',
      'subscription',
      'dam',
      'koto',
    ])
  ) {
    return buildPricingAnswer(knowledge);
  }

  // 2. Free trial / signup / how it works
  if (
    includesAny(q, [
      'ট্রায়াল',
      'ট্রায়াল',
      'ফ্রি',
      'শুরু',
      'অ্যাকাউন্ট',
      'রেজিস্টার',
      'সাইনআপ',
      'কাজ করে',
      'trial',
      'free',
      'start',
      'signup',
      'how it works',
    ])
  ) {
    const trialPlan = knowledge.plans.find((p) => p.isTrialPlan);
    const steps =
      knowledge.landing.howItWorksSteps.length > 0
        ? knowledge.landing.howItWorksSteps
            .map((s, idx) => `${toBanglaDigits(String(idx + 1))}. ${s}`)
            .join('\n')
        : '১. অ্যাকাউন্ট খুলে স্টোর তৈরি করুন\n২. Android অ্যাপ ফোনে সংযোগ করুন\n৩. আপনার সাইট বা পেমেন্ট পেজে গ্রহণ শুরু করুন';
    const trialLine = trialPlan
      ? `বর্তমানে "${trialPlan.name}" প্ল্যানে ফ্রি ট্রায়াল চালু আছে।`
      : 'পছন্দের প্যাকেজ বেছে নিয়ে মুহূর্তেই ফ্রি ট্রায়াল শুরু করতে পারবেন।';
    return `${trialLine}\n\nশুরু করার ধাপ:\n${steps}`;
  }

  // 3. Payment methods & numbers
  if (
    includesAny(q, [
      'বিকাশ',
      'নগদ',
      'রকেট',
      'উপায়',
      'উপায়',
      'নম্বর',
      'নাম্বার',
      'পার্সোনাল',
      'এজেন্ট',
      'bkash',
      'nagad',
      'rocket',
      'upay',
      'number',
      'wallet',
      'send money',
    ])
  ) {
    if (mode === 'inside') {
      return `আপনার ড্যাশবোর্ডের «স্টোর সেটিংস» অথবা «পেমেন্ট পেজ সেটিংস» থেকে বিকাশ, নগদ, রকেট ও উপায় নম্বর (Personal বা Agent) যোগ ও চালু/বন্ধ করতে পারবেন।\n\nনম্বর সেভ করার পর «লাইভ সেশন»-এ টেস্ট পেমেন্ট চালিয়ে যাচাই করে নিন।`;
    }
    return `PayVerify BD-তে আপনি আপনার নিজের বিকাশ, নগদ, রকেট এবং উপায় নম্বর (Personal বা Agent) সরাসরি ব্যবহার করতে পারবেন। কোনো মধ্যস্বত্বভোগী চার্জ বা কমিশন নেই — গ্রাহকের পাঠানো টাকা সরাসরি আপনার নম্বরেই যাবে এবং ফোনের SMS পড়ে সেশন স্বয়ংক্রিয়ভাবে ভেরিফাই হবে।`;
  }

  // 4. Android App / Phone connection
  if (
    includesAny(q, [
      'অ্যাপ',
      'ফোন',
      'মোবাইল',
      'অ্যান্ড্রয়েড',
      'অ্যান্ড্রয়েড',
      'স্ক্যান',
      'কিউআর',
      'ডিভাইস',
      'এসএমএস',
      'app',
      'apk',
      'android',
      'phone',
      'qr',
      'device',
      'sms',
      'connect',
    ])
  ) {
    if (mode === 'inside') {
      return `ফোন সংযোগ করতে:\n১. আপনার Android ফোনে PayVerify অ্যাপ ইনস্টল করুন («অ্যাপ ডাউনলোড» থেকে)।\n২. ড্যাশবোর্ডের «ফোন সংযোগ» ট্যাবে গিয়ে একটি এককালীন QR কোড তৈরি করুন।\n৩. অ্যাপ দিয়ে QR কোড স্ক্যান করে SMS নোটিফিকেশন অনুমতি দিলেই পেমেন্ট স্বয়ংক্রিয়ভাবে ম্যাচ হতে শুরু করবে।`;
    }
    return `গ্রাহকের পেমেন্ট SMS স্বয়ংক্রিয়ভাবে পড়ার জন্য আপনার নিজের Android ফোনে ছোট PayVerify অ্যাপটি ইনস্টল করে ড্যাশবোর্ডের QR কোড দিয়ে সংযোগ করতে হয়। ডাউনলোড পেজ (/download) থেকে সর্বশেষ APK পাওয়া যাবে।`;
  }

  // 5. Test verification (especially helpful in inside mode)
  if (includesAny(q, ['টেস্ট', 'যাচাই', 'test', 'verify', 'verification'])) {
    if (mode === 'inside') {
      return `টেস্ট পেমেন্ট যাচাই করতে:\n১. প্রথমে «স্টোর সেটিংস»-এ অন্তত একটি পেমেন্ট নম্বর চালু রাখুন।\n২. «লাইভ সেশন» ট্যাবে যান এবং «টেস্ট পেমেন্ট» বাটনে ক্লিক করুন।\n৩. সিমুলেশন বা রিয়েল SMS পাঠিয়ে ভেরিফিকেশন ও Webhook সফল হচ্ছে কিনা দেখুন।`;
    }
  }

  // 6. API, Webhook & Store ID
  if (
    includesAny(q, [
      'api',
      'এপিআই',
      'webhook',
      'ওয়েববুক',
      'ওয়েববুক',
      'woocommerce',
      'wordpress',
      'ওয়ার্ডপ্রেস',
      'store id',
      'স্টোর আইডি',
      'সার্ভার',
      'ওয়েবসাইট',
      'ইন্টিগ্রেশন',
      'xadik',
    ])
  ) {
    if (mode === 'inside') {
      return `আপনার সাইট বা অ্যাপ সংযুক্ত করতে:\n১. «স্টোর সেটিংস»-এর একদম উপরে স্টোরের Store ID কপি করুন।\n২. API দিয়ে যুক্ত করতে «API ডকুমেন্ট» বা «স্টোর সেটিংস»-এর API Credential তৈরি করুন এবং Webhook URL ও Webhook Secret সংরক্ষণ করুন।\n\nনিরাপত্তার কারণে এখানে কোনো গোপন Key বা Secret প্রদর্শন করা হয় না।`;
    }
    return `PayVerify BD-তে REST API, সাইন করা Webhook, এবং WooCommerce/WordPress প্লাগইন সাপোর্ট রয়েছে। স্টোর তৈরি করার পর ড্যাশবোর্ডের «API ডকুমেন্ট» থেকে প্রয়োজনীয় এন্ডপয়েন্ট ও স্যাম্পল কোড পেয়ে যাবেন।`;
  }

  // 7. Match custom/admin-configured Landing FAQs
  const matchedFaq = findBestFaqMatch(q, knowledge);
  if (matchedFaq) {
    return `${matchedFaq.question}\n\n${matchedFaq.answer}`;
  }

  // 8. Support / Human contact
  if (
    includesAny(q, [
      'সাপোর্ট',
      'যোগাযোগ',
      'হোয়াটসঅ্যাপ',
      'হোয়াটসঅ্যাপ',
      'ফোন',
      'কল',
      'হেল্প',
      'সমস্যা',
      'অ্যাডমিন',
      'support',
      'contact',
      'whatsapp',
      'help',
      'call',
    ])
  ) {
    const suffix = formatSupportSuffix(knowledge);
    return `যেকোনো কারিগরি সহায়তা বা জরুরি সাহায্যের জন্য আমাদের টিমের সাথে যোগাযোগ করতে পারেন।${suffix || '\n\nআপনার প্রশ্নটি বিস্তারিত লিখুন, আমি এখান থেকেই গাইড করে দিচ্ছি।'}`;
  }

  // 9. Greeting
  if (
    includesAny(q, [
      'হ্যালো',
      'হাই',
      'সালাম',
      'আসসালামু',
      'কেমন',
      'hello',
      'hi',
      'hey',
      'salam',
      'assalamu',
    ])
  ) {
    const namePart =
      mode === 'inside' && insideContext?.merchantDisplayName
        ? `স্বাগতম ${insideContext.merchantDisplayName}! `
        : 'স্বাগতম! ';
    return `${namePart}আমি PayVerify সহায়ক। প্যাকেজের দাম, ফ্রি ট্রায়াল, বিকাশ/নগদ নম্বর সেটআপ, Android অ্যাপ বা API/Webhook নিয়ে যেকোনো প্রশ্ন করতে পারেন।`;
  }

  // 10. Clean Bangla fallback (NEVER says "চ্যাট সার্ভারের সাথে সংযোগ পাওয়া যায়নি")
  const contextLine =
    mode === 'inside' && insideContext?.activeSectionLabel
      ? `আপনি এখন «${insideContext.activeSectionLabel}» সেকশনে আছেন${
          insideContext.planName ? ` (প্ল্যান: ${insideContext.planName})` : ''
        }।\n\n`
      : '';

  return `${contextLine}এই বিষয়ে আমি আপনাকে যেসব তথ্যে সাহায্য করতে পারি:\n১. প্যাকেজের দাম ও সীমা ("প্যাকেজের দাম কত?")\n২. ফ্রি ট্রায়াল ও নতুন অ্যাকাউন্ট খোলা\n৩. বিকাশ, নগদ, রকেট ও উপায় নম্বর সেটআপ\n৪. Android অ্যাপ সংযোগ ও টেস্ট পেমেন্ট\n৫. Store ID, API ও Webhook সেটআপ${formatSupportSuffix(knowledge)}`;
}
