export type PortalContext = 'admin' | 'merchant';

export type PublicRoute =
  | 'landing'
  | 'pricing'
  | 'checkout'
  | 'setup_account'
  | 'login'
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

const PORTAL_CONTEXT_STORAGE_KEY = 'payverify_bd_portal_context_v1';

export function resolveRouteFromPath(pathname: string): PublicRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean.startsWith('/admin/')) return 'admin';
  if (clean === '/login') return 'login';
  if (clean === '/setup-account') return 'setup_account';
  if (clean === '/pricing' || clean === '/plans') return 'pricing';
  if (clean === '/app' || clean === '/download') return 'app_download';
  return 'landing';
}

export function readStoredPortalContext(uid: string | null): PortalContext | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PORTAL_CONTEXT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: unknown; portal?: unknown };
    if (parsed.uid !== uid) return null;
    if (parsed.portal === 'admin' || parsed.portal === 'merchant') {
      return parsed.portal;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredPortalContext(uid: string, portal: PortalContext): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PORTAL_CONTEXT_STORAGE_KEY,
      JSON.stringify({ uid, portal })
    );
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearStoredPortalContext(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PORTAL_CONTEXT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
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

  if (input.publicRoute === 'login') {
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
