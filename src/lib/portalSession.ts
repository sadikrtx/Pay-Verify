export type PortalContext = 'admin' | 'merchant';

export type PublicRoute =
  | 'landing'
  | 'pricing'
  | 'checkout'
  | 'setup_account'
  | 'login'
  | 'merchant_store'
  | 'admin'
  | 'app_download';

export type AppScreenMode =
  | 'app_download'
  | 'public_logged_out'
  | 'admin_login'
  | 'admin_portal'
  | 'merchant_login'
  | 'merchant_portal';

export const ADMIN_NO_PERMISSION_ERROR_BN = 'এই অ্যাকাউন্টের অ্যাডমিন অনুমতি নেই';
export const STAFF_USE_ADMIN_PORTAL_ERROR_BN =
  'স্টাফ অ্যাকাউন্টের জন্য অ্যাডমিন পোর্টাল (/admin) ব্যবহার করুন।';

// Strictly per-tab sessionStorage keys namespaced by portal so tabs & portals NEVER overwrite each other.
const PORTAL_CONTEXT_SESSION_PREFIX = 'payverify_bd_portal_context_v2:';
const TAB_BROWSER_SESSION_PREFIX = 'payverify_bd_browser_session_v1:';
const TAB_SELECTED_STORE_PREFIX = 'payverify_bd_selected_store_v2:';
const LEGACY_LOCAL_PORTAL_KEY = 'payverify_bd_portal_context_v1';

export function resolveRouteFromPath(pathname: string): PublicRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean.startsWith('/admin/')) return 'admin';
  if (clean === '/login') return 'login';
  if (
    clean === '/store' ||
    clean.startsWith('/store/') ||
    clean === '/stores' ||
    clean.startsWith('/stores/')
  ) {
    return 'merchant_store';
  }
  if (clean === '/setup-account') return 'setup_account';
  if (clean === '/pricing' || clean === '/plans') return 'pricing';
  if (clean === '/app' || clean === '/download') return 'app_download';
  return 'landing';
}

export function resolvePortalFromPath(pathname: string): PortalContext {
  return resolveRouteFromPath(pathname) === 'admin' ? 'admin' : 'merchant';
}

function getSafeSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function portalStorageKey(portal: PortalContext): string {
  return `${PORTAL_CONTEXT_SESSION_PREFIX}${portal}`;
}

export function clearLegacySharedPortalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_LOCAL_PORTAL_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function readStoredPortalContext(
  uid: string | null,
  expectedPortal?: PortalContext
): PortalContext | null {
  if (!uid) return null;
  const storage = getSafeSessionStorage();
  if (!storage) return null;

  const targetPortal: PortalContext =
    expectedPortal ??
    (typeof window !== 'undefined' ? resolvePortalFromPath(window.location.pathname) : 'merchant');

  try {
    const raw = storage.getItem(portalStorageKey(targetPortal));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: unknown; portal?: unknown };
    if (parsed.uid !== uid) return null;
    if (parsed.portal === targetPortal) {
      return targetPortal;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredPortalContext(uid: string, portal: PortalContext): void {
  if (!uid) return;
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(portalStorageKey(portal), JSON.stringify({ uid, portal }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearStoredPortalContext(portal?: PortalContext): void {
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    if (portal) {
      storage.removeItem(portalStorageKey(portal));
    } else if (typeof window !== 'undefined') {
      const currentPortal = resolvePortalFromPath(window.location.pathname);
      storage.removeItem(portalStorageKey(currentPortal));
    } else {
      storage.removeItem(portalStorageKey('merchant'));
      storage.removeItem(portalStorageKey('admin'));
    }
  } catch {
    // Ignore storage errors
  }
}

export function readTabBrowserSessionId(portal: PortalContext, uid: string): string | null {
  if (!uid) return null;
  const storage = getSafeSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${TAB_BROWSER_SESSION_PREFIX}${portal}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: unknown; sessionId?: unknown };
    if (parsed.uid === uid && typeof parsed.sessionId === 'string' && parsed.sessionId.trim()) {
      return parsed.sessionId.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function writeTabBrowserSessionId(
  portal: PortalContext,
  uid: string,
  sessionId: string
): void {
  if (!uid || !sessionId) return;
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(
      `${TAB_BROWSER_SESSION_PREFIX}${portal}`,
      JSON.stringify({ uid, sessionId })
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearTabBrowserSessionId(portal: PortalContext): void {
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${TAB_BROWSER_SESSION_PREFIX}${portal}`);
  } catch {
    // Ignore storage errors
  }
}

export function readTabSelectedStoreId(uid: string | null): string | null {
  if (!uid) return null;
  const storage = getSafeSessionStorage();
  if (!storage) return null;
  try {
    return storage.getItem(`${TAB_SELECTED_STORE_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

export function writeTabSelectedStoreId(uid: string | null, storeId: string): void {
  if (!uid || !storeId) return;
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(`${TAB_SELECTED_STORE_PREFIX}${uid}`, storeId);
  } catch {
    // Ignore storage errors
  }
}

export function parseBrowserDeviceDetails(
  userAgentInput?: string,
  platformInput?: string
): { browser: string; os: string; deviceLabel: string; fingerprintSeed: string } {
  const ua =
    userAgentInput ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const plat =
    platformInput ??
    (typeof navigator !== 'undefined' ? navigator.platform || '' : '');

  let browser = 'ব্রাউজার';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'ডিভাইস';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  const deviceLabel = `${browser} · ${os}`;
  const fingerprintSeed = `${browser}|${os}|${plat}|${lang}`;

  return { browser, os, deviceLabel, fingerprintSeed };
}

export interface ResolveAppScreenModeInput {
  isAuthenticated: boolean;
  publicRoute: PublicRoute;
  portalContext: PortalContext | null;
  isAdminPortalUser: boolean;
  hasMerchantAccount: boolean;
}

/**
 * Pure entry-route & session-context resolver ensuring /admin and /login stay
 * completely separate portals even for dual-role (Super Admin + merchant) users:
 * - /admin only enters `admin_portal` when portalContext === 'admin' and user has admin/staff role.
 *   A live merchant session visiting /admin sees `admin_login` (never merchant shell, never admin sections).
 * - Merchant routes (/, /login, etc.) only enter `merchant_portal` when portalContext === 'merchant'
 *   and user has a merchant account. An admin session opening merchant app area sees `merchant_login`.
 */
export function resolveAppScreenMode(input: ResolveAppScreenModeInput): AppScreenMode {
  if (input.publicRoute === 'app_download') {
    return 'app_download';
  }

  if (!input.isAuthenticated) {
    return 'public_logged_out';
  }

  if (input.publicRoute === 'admin') {
    if (input.portalContext === 'admin' && input.isAdminPortalUser) {
      return 'admin_portal';
    }
    return 'admin_login';
  }

  if (input.publicRoute === 'login' || input.publicRoute === 'merchant_store') {
    if (input.portalContext === 'merchant' && input.hasMerchantAccount) {
      return 'merchant_portal';
    }
    return 'merchant_login';
  }

  // Public landing / pricing / checkout / setup-account:
  // If actively signed into Merchant Portal, resume merchant dashboard;
  // otherwise (stale pre-portal session OR admin-only session) keep the public landing/funnel intact!
  if (input.portalContext === 'merchant' && input.hasMerchantAccount) {
    return 'merchant_portal';
  }

  return 'public_logged_out';
}
