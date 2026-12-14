import type { LastWebhookInfo, PayStoreDoc } from '../types/payment';
import { formatWebhookDestinationHostPath } from './credentialFormat';
import { parseTimestampMs } from './money';

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  'com.bd',
  'org.bd',
  'net.bd',
  'edu.bd',
  'gov.bd',
  'ac.bd',
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.in',
  'net.in',
  'org.in',
  'com.my',
  'co.jp',
  'co.kr',
  'com.sg',
  'com.pk',
]);

const HOSTING_PLATFORM_SUFFIXES = new Set([
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'workers.dev',
  'web.app',
  'firebaseapp.com',
  'github.io',
  'herokuapp.com',
  'onrender.com',
  'railway.app',
  'fly.dev',
]);

export interface DerivedWebhookWebsite {
  domain: string | null;
  websiteName: string | null;
}

export function deriveWebsiteNameFromWebhookUrl(
  rawUrl?: string | null
): DerivedWebhookWebsite {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return { domain: null, websiteName: null };
  }

  let hostname = '';
  let hostWithPort = '';
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    hostWithPort = parsed.host.toLowerCase().replace(/^www\./, '');
  } catch {
    const cleaned = trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^[^/@]+@/, '')
      .split(/[/?#]/)[0]
      ?.toLowerCase()
      .replace(/^www\./, '');
    if (!cleaned) {
      return { domain: null, websiteName: null };
    }
    hostWithPort = cleaned;
    hostname = cleaned.split(':')[0] || cleaned;
  }

  if (!hostname) {
    return { domain: null, websiteName: null };
  }

  if (hostname === 'localhost' || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) {
    return {
      domain: hostWithPort || hostname,
      websiteName: hostname,
    };
  }

  const parts = hostname.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return {
      domain: hostWithPort || hostname,
      websiteName: hostname,
    };
  }

  const lastTwo = parts.slice(-2).join('.');
  let primaryLabel = parts[0];

  if (HOSTING_PLATFORM_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    primaryLabel = parts[parts.length - 3];
  } else if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    primaryLabel = parts[parts.length - 3];
  } else {
    primaryLabel = parts[parts.length - 2];
  }

  return {
    domain: hostWithPort || hostname,
    websiteName: primaryLabel || hostname,
  };
}

export function maskWebhookUrl(rawUrl?: string | null): string | null {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return null;

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (!parsed.host) return null;
    const origin = `${parsed.protocol}//${parsed.host}`;
    const segments = parsed.pathname.split('/').filter(Boolean);
    const searchMask = parsed.search ? '?•••' : '';

    if (segments.length === 0) {
      return `${origin}/${searchMask}`;
    }
    if (segments.length === 1) {
      const seg = segments[0];
      const maskedSeg =
        seg.length > 6 ? `${seg.slice(0, 2)}•••${seg.slice(-3)}` : '•••';
      return `${origin}/${maskedSeg}${searchMask}`;
    }

    const lastSeg = segments[segments.length - 1];
    const maskedLast =
      lastSeg.length > 10 ? `${lastSeg.slice(0, 3)}•••${lastSeg.slice(-4)}` : lastSeg;
    return `${origin}/•••/${maskedLast}${searchMask}`;
  } catch {
    const hostPath = formatWebhookDestinationHostPath(trimmed);
    if (!hostPath) return null;
    const slashIdx = hostPath.indexOf('/');
    if (slashIdx < 0) return hostPath;
    const host = hostPath.slice(0, slashIdx);
    const tail = hostPath.slice(slashIdx + 1);
    return tail ? `${host}/•••` : `${host}/`;
  }
}

export type StoreConnectionTone = 'connected' | 'failed' | 'disconnected';

export interface StoreConnectionStatus {
  connected: boolean;
  tone: StoreConnectionTone;
  hasWebhookUrl: boolean;
  badgeLabelBn: string;
  websiteDisplayName: string | null;
  derivedWebsiteName: string | null;
  websiteDomain: string | null;
  maskedWebhookUrl: string | null;
  lastSuccessAtMs: number | null;
  lastAttemptAtMs: number | null;
  failureCount: number;
  lastError: string | null;
  statusDescriptionBn: string;
}

export function resolveStoreConnectionStatus(
  store: Pick<
    PayStoreDoc,
    | 'webhookUrl'
    | 'websiteUrl'
    | 'connectedWebsiteName'
    | 'lastWebhook'
    | 'lastWebhookSuccessAtMs'
    | 'webhookFailureCount'
  >
): StoreConnectionStatus {
  const trimmedWebhookUrl = (store.webhookUrl || '').trim();
  const hasWebhookUrl = trimmedWebhookUrl.length > 0;
  const fromWebhook = deriveWebsiteNameFromWebhookUrl(trimmedWebhookUrl);
  const fromStoreWebsite = deriveWebsiteNameFromWebhookUrl(store.websiteUrl);

  const derivedWebsiteName = fromWebhook.websiteName ?? fromStoreWebsite.websiteName;
  const websiteDomain = fromWebhook.domain ?? fromStoreWebsite.domain;
  const customName = (store.connectedWebsiteName || '').trim();
  const websiteDisplayName = customName || derivedWebsiteName || websiteDomain || null;

  const maskedWebhookUrl = hasWebhookUrl ? maskWebhookUrl(trimmedWebhookUrl) : null;
  const last = store.lastWebhook as LastWebhookInfo | null | undefined;
  const currentDest = hasWebhookUrl ? formatWebhookDestinationHostPath(trimmedWebhookUrl) : null;
  const lastDest = formatWebhookDestinationHostPath(
    last?.url ?? last?.targetUrl ?? last?.destination ?? null
  );
  const lastMatchesCurrent = !lastDest || !currentDest || lastDest === currentDest;

  const lastAttemptAtMs = last ? parseTimestampMs(last.at) : null;
  const explicitSuccessAt =
    typeof store.lastWebhookSuccessAtMs === 'number' &&
    Number.isFinite(store.lastWebhookSuccessAtMs) &&
    store.lastWebhookSuccessAtMs > 0
      ? store.lastWebhookSuccessAtMs
      : null;
  const derivedSuccessAt =
    last?.ok === true ? parseTimestampMs(last.at) : parseTimestampMs(last?.lastSuccessAt);
  const lastSuccessAtMs = explicitSuccessAt ?? derivedSuccessAt ?? null;

  const failureCount =
    typeof store.webhookFailureCount === 'number' && Number.isFinite(store.webhookFailureCount)
      ? Math.max(0, Math.trunc(store.webhookFailureCount))
      : last?.ok === false
        ? 1
        : 0;

  const lastDeliveredOk = Boolean(hasWebhookUrl && last?.ok === true && lastMatchesCurrent);
  const lastDeliveryFailed = Boolean(
    hasWebhookUrl && last && last.ok === false && lastMatchesCurrent
  );

  if (lastDeliveredOk) {
    const labelTarget = websiteDisplayName || websiteDomain || 'ওয়েবসাইট';
    return {
      connected: true,
      tone: 'connected',
      hasWebhookUrl: true,
      badgeLabelBn: `সংযুক্ত: ${labelTarget}`,
      websiteDisplayName: labelTarget,
      derivedWebsiteName,
      websiteDomain,
      maskedWebhookUrl,
      lastSuccessAtMs,
      lastAttemptAtMs,
      failureCount,
      lastError: null,
      statusDescriptionBn: 'Webhook URL সেট করা আছে এবং সর্বশেষ সংযোগ সফল হয়েছে।',
    };
  }

  if (lastDeliveryFailed) {
    const errText =
      typeof last?.error === 'string' && last.error.trim()
        ? last.error.trim()
        : last?.status !== undefined
          ? `HTTP ${String(last.status)}`
          : null;
    return {
      connected: false,
      tone: 'failed',
      hasWebhookUrl: true,
      badgeLabelBn: 'সংযোগ বিচ্ছিন্ন',
      websiteDisplayName,
      derivedWebsiteName,
      websiteDomain,
      maskedWebhookUrl,
      lastSuccessAtMs,
      lastAttemptAtMs,
      failureCount,
      lastError: errText,
      statusDescriptionBn: errText
        ? `সর্বশেষ Webhook পাঠানো ব্যর্থ হয়েছে (${errText})।`
        : 'সর্বশেষ Webhook পাঠানো ব্যর্থ হয়েছে।',
    };
  }

  return {
    connected: false,
    tone: 'disconnected',
    hasWebhookUrl,
    badgeLabelBn: 'সংযোগ বিচ্ছিন্ন',
    websiteDisplayName,
    derivedWebsiteName,
    websiteDomain,
    maskedWebhookUrl,
    lastSuccessAtMs,
    lastAttemptAtMs,
    failureCount,
    lastError: null,
    statusDescriptionBn: hasWebhookUrl
      ? 'Webhook URL সেট করা আছে — এখনো কোনো সফল Webhook বা টেস্ট পিং হয়নি।'
      : 'কোনো Webhook URL সেট করা নেই।',
  };
}
