import type { LastWebhookInfo, PaySessionDoc, PayStoreDoc } from '../types/payment';
import { formatWebhookDestinationHostPath } from './credentialFormat';
import { parseTimestampMs } from './money';

export const UNKNOWN_CONNECTED_WEBSITE_BN = 'ওয়েবসাইট এখনো শনাক্ত হয়নি';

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
  'web.app',
  'firebaseapp.com',
  'github.io',
  'herokuapp.com',
  'onrender.com',
  'railway.app',
  'fly.dev',
]);

export function isWorkerSubdomainHost(rawHostOrUrl?: string | null): boolean {
  const trimmed = typeof rawHostOrUrl === 'string' ? rawHostOrUrl.trim() : '';
  if (!trimmed) return false;

  let hostname = '';
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    hostname = new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    hostname = trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^[^/@]+@/, '')
      .split(/[/?#:]/)[0]
      .toLowerCase()
      .replace(/^www\./, '');
  }

  return hostname === 'workers.dev' || hostname.endsWith('.workers.dev');
}

export function extractWebsiteHost(
  rawUrl?: string | null
): { host: string | null; hostname: string | null } {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return { host: null, hostname: null };

  let hostname = '';
  let hostWithPort = '';
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { host: null, hostname: null };
    }
    hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    hostWithPort = parsed.host.toLowerCase().replace(/^www\./, '');
  } catch {
    const cleaned = trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^[^/@]+@/, '')
      .split(/[/?#]/)[0]
      ?.toLowerCase()
      .replace(/^www\./, '');
    if (!cleaned || !cleaned.includes('.')) {
      return { host: null, hostname: null };
    }
    hostWithPort = cleaned;
    hostname = cleaned.split(':')[0] || cleaned;
  }

  if (!hostname) return { host: null, hostname: null };
  return { host: hostWithPort || hostname, hostname };
}

export interface DerivedWebhookWebsite {
  domain: string | null;
  websiteName: string | null;
}

export function deriveWebsiteNameFromWebhookUrl(
  rawUrl?: string | null
): DerivedWebhookWebsite {
  const { host, hostname } = extractWebsiteHost(rawUrl);
  if (!host || !hostname) {
    return { domain: null, websiteName: null };
  }

  // Never expose a Cloudflare Workers subdomain or account owner name as the connected website
  if (isWorkerSubdomainHost(hostname)) {
    return { domain: null, websiteName: null };
  }

  if (hostname === 'localhost' || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) {
    return {
      domain: host,
      websiteName: hostname,
    };
  }

  const parts = hostname.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return {
      domain: host,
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
    domain: host,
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

export function resolveWebhookUrlPreservingSaved(
  submittedUrl: string | undefined | null,
  existingUrl: string | undefined | null,
  clearExplicitly = false
): string {
  if (clearExplicitly) return '';
  const candidate = typeof submittedUrl === 'string' ? submittedUrl.trim().slice(0, 512) : '';
  if (candidate.length > 0) return candidate;
  return typeof existingUrl === 'string' ? existingUrl.trim().slice(0, 512) : '';
}

export interface WorkerWebhookSecretFields {
  webhookSecret: string;
  webhookSecretHash: string;
  webhookSecretTail: string;
}

/**
 * Builds the Worker payload fields required when rotating/saving a Webhook Secret.
 * Includes plain `webhookSecret` (trimmed, no prefix added or stripped) alongside
 * `webhookSecretHash` and `webhookSecretTail`, strictly for authenticated Worker save calls.
 */
export function buildWorkerWebhookSecretFields(input: {
  webhookSecret?: string | null;
  webhookSecretHash?: unknown;
  webhookSecretTail?: unknown;
}): Partial<WorkerWebhookSecretFields> {
  const trimmedSecret =
    typeof input.webhookSecret === 'string' ? input.webhookSecret.trim() : '';
  if (
    !trimmedSecret ||
    typeof input.webhookSecretHash !== 'string' ||
    !input.webhookSecretHash
  ) {
    return {};
  }
  const tail =
    typeof input.webhookSecretTail === 'string' && input.webhookSecretTail.trim()
      ? input.webhookSecretTail.trim()
      : trimmedSecret.slice(-4);
  return {
    webhookSecret: trimmedSecret,
    webhookSecretHash: input.webhookSecretHash,
    webhookSecretTail: tail,
  };
}

export type ConnectedWebsiteSource =
  | 'owner_override'
  | 'store_website'
  | 'session_url'
  | 'webhook_host'
  | 'unknown';

export type SessionWebsiteHint = Pick<
  PaySessionDoc,
  'storeId' | 'isTest' | 'simulated' | 'successUrl' | 'returnUrl' | 'createdAtMs'
>;

export interface ResolvedConnectedWebsite {
  websiteDisplayName: string | null;
  derivedWebsiteName: string | null;
  websiteDomain: string | null;
  websiteUrl: string | null;
  websiteUnknown: boolean;
  websiteLabelBn: string;
  websiteSource: ConnectedWebsiteSource;
}

function findFirstRealSessionWebsiteHost(
  storeId: string | undefined,
  sessions?: ReadonlyArray<SessionWebsiteHint> | null
): { host: string; url: string } | null {
  if (!sessions || sessions.length === 0) return null;

  const realSessions = sessions
    .filter((s) => {
      if (storeId && s.storeId && s.storeId !== storeId) return false;
      if (s.isTest || s.simulated) return false;
      return Boolean((s.successUrl && s.successUrl.trim()) || (s.returnUrl && s.returnUrl.trim()));
    })
    .slice()
    .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));

  for (const session of realSessions) {
    for (const candidate of [session.successUrl, session.returnUrl]) {
      const { host, hostname } = extractWebsiteHost(candidate);
      if (host && hostname && !isWorkerSubdomainHost(hostname)) {
        const normalizedUrl = /^https?:\/\//i.test((candidate || '').trim())
          ? (candidate || '').trim()
          : `https://${host}`;
        return { host, url: normalizedUrl };
      }
    }
  }
  return null;
}

export function resolveConnectedWebsite(
  store: Pick<PayStoreDoc, 'webhookUrl' | 'websiteUrl' | 'connectedWebsiteName'> & {
    id?: string;
  },
  sessions?: ReadonlyArray<SessionWebsiteHint> | null
): ResolvedConnectedWebsite {
  const customName = (store.connectedWebsiteName || '').trim();

  // Priority 1: Store website field if owner explicitly set it (never workers.dev)
  const storeSite = extractWebsiteHost(store.websiteUrl);
  let detectedDomain: string | null = null;
  let detectedUrl: string | null = null;
  let detectedSource: ConnectedWebsiteSource = 'unknown';

  if (storeSite.host && storeSite.hostname && !isWorkerSubdomainHost(storeSite.hostname)) {
    detectedDomain = storeSite.host;
    detectedUrl = (store.websiteUrl || '').trim() || `https://${storeSite.host}`;
    detectedSource = 'store_website';
  }

  // Priority 2: Host of successUrl / returnUrl from the first real (non-test) session
  if (!detectedDomain) {
    const fromSession = findFirstRealSessionWebsiteHost(store.id, sessions);
    if (fromSession) {
      detectedDomain = fromSession.host;
      detectedUrl = `https://${fromSession.host}`;
      detectedSource = 'session_url';
    }
  }

  // Priority 3: Webhook URL host ONLY if it is NOT a workers.dev subdomain
  if (!detectedDomain) {
    const webhookHost = extractWebsiteHost(store.webhookUrl);
    if (webhookHost.host && webhookHost.hostname && !isWorkerSubdomainHost(webhookHost.hostname)) {
      detectedDomain = webhookHost.host;
      detectedUrl = `https://${webhookHost.host}`;
      detectedSource = 'webhook_host';
    }
  }

  // Owner custom display name overrides auto-detected label while preserving detected domain
  const websiteDisplayName = customName || detectedDomain || null;
  const websiteUnknown = !websiteDisplayName;
  const websiteSource: ConnectedWebsiteSource = customName ? 'owner_override' : detectedSource;

  return {
    websiteDisplayName,
    derivedWebsiteName: detectedDomain,
    websiteDomain: detectedDomain,
    websiteUrl: detectedUrl,
    websiteUnknown,
    websiteLabelBn: websiteDisplayName || UNKNOWN_CONNECTED_WEBSITE_BN,
    websiteSource,
  };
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
  websiteUrl: string | null;
  websiteUnknown: boolean;
  websiteLabelBn: string;
  websiteSource: ConnectedWebsiteSource;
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
  > & { id?: string },
  sessions?: ReadonlyArray<SessionWebsiteHint> | null
): StoreConnectionStatus {
  const trimmedWebhookUrl = (store.webhookUrl || '').trim();
  const hasWebhookUrl = trimmedWebhookUrl.length > 0;
  const resolvedWebsite = resolveConnectedWebsite(store, sessions);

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
    const badgeLabelBn = resolvedWebsite.websiteDisplayName
      ? `সংযুক্ত: ${resolvedWebsite.websiteDisplayName}`
      : 'সংযুক্ত';
    return {
      connected: true,
      tone: 'connected',
      hasWebhookUrl: true,
      badgeLabelBn,
      ...resolvedWebsite,
      maskedWebhookUrl,
      lastSuccessAtMs,
      lastAttemptAtMs,
      failureCount,
      lastError: null,
      statusDescriptionBn: 'Webhook URL সেট করা আছে এবং সর্বশেষ সংযোগ পরীক্ষা সফল হয়েছে।',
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
      badgeLabelBn: 'বিচ্ছিন্ন',
      ...resolvedWebsite,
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
    badgeLabelBn: 'বিচ্ছিন্ন',
    ...resolvedWebsite,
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
