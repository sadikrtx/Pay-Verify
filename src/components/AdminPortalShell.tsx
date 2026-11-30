import React, { useEffect, useMemo, useState } from 'react';
import { LogOut, Menu, Shield, X } from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import {
  buildAdminNavItems,
  isAdminTabPermitted,
  readInitialUrlArea,
  SuperAdminView,
  type AdminNavItemMeta,
  type AdminTab,
} from './SuperAdminView';

interface AdminPortalShellProps {
  onSignOut: () => void;
  renderSupportWidget?: (activeSectionLabel: string) => React.ReactNode;
}

export const AdminPortalShell: React.FC<AdminPortalShellProps> = ({
  onSignOut,
  renderSupportWidget,
}) => {
  const {
    user,
    account,
    currentStaff,
    canAdmin,
    plans,
    changelog,
    appReleases,
    allAccounts,
    allStores,
    platformStoreSessions,
    unreadAdminNotificationsCount,
    merchantSupportNotes,
    staffMembers,
    platformConfig,
  } = usePayVerify();

  const isSuperAdmin = Boolean(account?.isSuperAdmin);
  const mustChangeStaffPassword = Boolean(!isSuperAdmin && currentStaff?.mustChangePassword);

  const visibleNavItems = useMemo<AdminNavItemMeta[]>(
    () =>
      buildAdminNavItems({
        isSuperAdmin,
        canAdmin,
        counts: {
          accounts: allAccounts.length,
          plans: plans.length,
          platformSessions: platformStoreSessions.length,
          appReleases: appReleases.length,
          merchantNotes: merchantSupportNotes.length,
          staffMembers: staffMembers.length,
          unreadNotifications: unreadAdminNotificationsCount,
          stores: allStores.length,
          changelog: changelog.length,
        },
      }),
    [
      isSuperAdmin,
      canAdmin,
      allAccounts.length,
      plans.length,
      platformStoreSessions.length,
      appReleases.length,
      merchantSupportNotes.length,
      staffMembers.length,
      unreadAdminNotificationsCount,
      allStores.length,
      changelog.length,
    ]
  );

  const [adminTab, setAdminTab] = useState<AdminTab>(() => {
    const initial = readInitialUrlArea();
    if (initial === 'payments' && isSuperAdmin) return 'platform_store';
    return initial ?? 'summary';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Redirect Super Admin from legacy ?area=payments to the single platform_store view
  useEffect(() => {
    if (isSuperAdmin && adminTab === 'payments') {
      setAdminTab('platform_store');
    }
  }, [isSuperAdmin, adminTab]);

  // Auto-select first permitted section if no ?area= URL param was given and current default is not permitted
  useEffect(() => {
    const fromUrl = readInitialUrlArea();
    if (
      !fromUrl &&
      !isAdminTabPermitted(adminTab, isSuperAdmin, canAdmin) &&
      visibleNavItems.length > 0
    ) {
      setAdminTab(visibleNavItems[0].id);
    }
  }, [adminTab, isSuperAdmin, canAdmin, visibleNavItems]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [adminTab]);

  const handleSelectAdminTab = (nextTab: AdminTab) => {
    setAdminTab(nextTab);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (!url.pathname.startsWith('/admin')) {
        url.pathname = '/admin';
      }
      url.searchParams.set('area', nextTab);
      url.searchParams.delete('connector');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  const activeNavMeta = visibleNavItems.find((item) => item.id === adminTab);
  const activeSectionLabel = activeNavMeta?.label || 'অ্যাডমিন পোর্টাল';
  const adminDisplayName =
    account?.displayName || currentStaff?.name || user?.displayName || 'অ্যাডমিন';
  const adminRoleLabel = isSuperAdmin
    ? 'সুপার অ্যাডমিন'
    : currentStaff?.roleName || 'স্টাফ';
  const adminEmail = user?.email || account?.email || currentStaff?.email || '';

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col lg:flex-row"
      data-testid="admin-portal-shell"
    >
      {/* Desktop Sidebar — ONLY Admin sections, NEVER Merchant nav or store switcher */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/80 z-30">
        <div className="px-5 py-3.5 border-b border-slate-100 space-y-2">
          <div className="min-w-0">
            <PayVerifyBrandMark
              logoUrl={platformConfig.brandLogoUrl}
              logoDataUrl={platformConfig.brandLogoDataUrl}
              variant="dark"
              size="md"
            />
          </div>
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800"
            data-testid="admin-portal-badge"
          >
            <Shield className="w-3.5 h-3.5 text-indigo-700" />
            অ্যাডমিন পোর্টাল
          </div>
        </div>

        <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="অ্যাডমিন নেভিগেশন">
          {!mustChangeStaffPassword &&
            visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`admin-nav-${item.id}`}
                  onClick={() => handleSelectAdminTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors text-left ${
                    active
                      ? 'bg-indigo-50 text-indigo-800 border border-indigo-200/70'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-indigo-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
                        active
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {item.badge.toLocaleString('bn-BD')}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 truncate">{adminDisplayName}</span>
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800 shrink-0">
                {adminRoleLabel}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 truncate font-mono">{adminEmail}</div>
          </div>
          <button
            type="button"
            data-testid="admin-portal-signout-btn"
            onClick={onSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            সাইন আউট
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar (360px friendly) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white border-b border-slate-200/80 px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <PayVerifyBrandMark
            logoUrl={platformConfig.brandLogoUrl}
            logoDataUrl={platformConfig.brandLogoDataUrl}
            variant="dark"
            size="sm"
          />
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800 shrink-0">
            <Shield className="w-3 h-3 text-indigo-700" />
            অ্যাডমিন পোর্টাল
          </span>
        </div>

        <button
          type="button"
          data-testid="admin-mobile-menu-btn"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
          aria-label="অ্যাডমিন মেনু"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Slide-down Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-14 z-40 bg-white border-b border-slate-200 shadow-lg p-3 space-y-1 max-h-[82vh] overflow-y-auto">
          {!mustChangeStaffPassword &&
            visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectAdminTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                    active
                      ? 'bg-indigo-50 text-indigo-800'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 tabular-nums shrink-0">
                      {item.badge.toLocaleString('bn-BD')}
                    </span>
                  )}
                </button>
              );
            })}

          <div className="pt-2 mt-2 border-t border-slate-100 space-y-2 px-1">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-semibold text-slate-800 truncate">{adminEmail}</span>
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold shrink-0">
                {adminRoleLabel}
              </span>
            </div>
            <button
              type="button"
              data-testid="admin-portal-mobile-signout-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                onSignOut();
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="w-4 h-4" />
              সাইন আউট
            </button>
          </div>
        </div>
      )}

      {/* Main Admin Content */}
      <main className="flex-1 lg:pl-64 min-w-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-24 sm:pb-20">
          <SuperAdminView
            embeddedInAdminShell
            activeTabOverride={adminTab}
            onSelectAdminTab={handleSelectAdminTab}
            onSignedOut={onSignOut}
          />
        </div>
      </main>

      {renderSupportWidget?.(activeSectionLabel)}
    </div>
  );
};
