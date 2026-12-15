import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, LogOut, Menu, Shield, X } from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { PayVerifyBrandMark } from './PayVerifyBrandMark';
import {
  buildAdminNavItems,
  isAdminTabPermitted,
  readInitialUrlArea,
  resolveDefaultAdminTab,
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
    mustChangeStaffPassword,
    authMetadata,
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
    completeStaffFirstLoginPasswordChange,
    changeOrSetAccountPassword,
  } = usePayVerify();

  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  // Forced first-login password change state (blocks ALL admin screens)
  const [firstLoginCurrentPass, setFirstLoginCurrentPass] = useState('');
  const [firstLoginNewPass, setFirstLoginNewPass] = useState('');
  const [firstLoginConfirmPass, setFirstLoginConfirmPass] = useState('');
  const [firstLoginBusy, setFirstLoginBusy] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState<string | null>(null);

  // Account area self-service password change modal state (anytime after login)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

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

  const [adminTab, setAdminTab] = useState<AdminTab>(() =>
    resolveDefaultAdminTab(readInitialUrlArea(), isSuperAdmin)
  );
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

  // ─── MANDATORY FIRST-LOGIN / RESET PASSWORD CHANGE GATE ───
  // Blocks ALL admin shell, sidebar, nav items, counts, and data until staff sets a new password.
  if (mustChangeStaffPassword) {
    const handleFirstLoginSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFirstLoginError(null);
      if (!firstLoginCurrentPass.trim()) {
        setFirstLoginError('বর্তমান অস্থায়ী পাসওয়ার্ড লিখুন।');
        return;
      }
      if (firstLoginNewPass.trim().length < 6) {
        setFirstLoginError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        return;
      }
      if (firstLoginNewPass !== firstLoginConfirmPass) {
        setFirstLoginError('নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মেলেনি।');
        return;
      }
      if (firstLoginNewPass.trim() === firstLoginCurrentPass.trim()) {
        setFirstLoginError('নতুন পাসওয়ার্ডটি অস্থায়ী পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।');
        return;
      }
      setFirstLoginBusy(true);
      try {
        await completeStaffFirstLoginPasswordChange(firstLoginNewPass, firstLoginCurrentPass);
        setFirstLoginCurrentPass('');
        setFirstLoginNewPass('');
        setFirstLoginConfirmPass('');
      } catch (err) {
        setFirstLoginError(
          err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন ব্যর্থ হয়েছে।'
        );
      } finally {
        setFirstLoginBusy(false);
      }
    };

    return (
      <div
        className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col items-center justify-center px-4 py-10"
        data-testid="staff-forced-password-change-screen"
      >
        <div className="w-full max-w-md space-y-5">
          <div className="flex flex-col items-center text-center gap-2">
            <PayVerifyBrandMark
              logoUrl={platformConfig.brandLogoUrl}
              logoDataUrl={platformConfig.brandLogoDataUrl}
              variant="dark"
              size="lg"
            />
          </div>

          <div
            className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5"
            data-testid="staff-forced-password-change-card"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-slate-900">নতুন পাসওয়ার্ড সেট করুন</h1>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  অ্যাডমিন পোর্টালে প্রবেশের আগে অস্থায়ী পাসওয়ার্ড বদলে আপনার নিজস্ব পাসওয়ার্ড সেট করা বাধ্যতামূলক।
                </p>
                {adminEmail && (
                  <div className="text-[11px] font-mono text-slate-500 mt-1.5 truncate">
                    {adminEmail}
                  </div>
                )}
              </div>
            </div>

            {firstLoginError && (
              <div
                className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800"
                data-testid="first-login-error-banner"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{firstLoginError}</span>
              </div>
            )}

            <form onSubmit={handleFirstLoginSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  বর্তমান (অস্থায়ী) পাসওয়ার্ড <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  data-testid="first-login-current-password"
                  value={firstLoginCurrentPass}
                  onChange={(e) => setFirstLoginCurrentPass(e.target.value)}
                  placeholder="সুপার অ্যাডমিনের দেওয়া অস্থায়ী পাসওয়ার্ড"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  data-testid="first-login-new-password"
                  value={firstLoginNewPass}
                  onChange={(e) => setFirstLoginNewPass(e.target.value)}
                  placeholder="আপনার নতুন শক্তিশালী পাসওয়ার্ড"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নতুন পাসওয়ার্ড নিশ্চিত করুন <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  data-testid="first-login-confirm-password"
                  value={firstLoginConfirmPass}
                  onChange={(e) => setFirstLoginConfirmPass(e.target.value)}
                  placeholder="নতুন পাসওয়ার্ড আবার লিখুন"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  সাইন আউট
                </button>
                <button
                  type="submit"
                  data-testid="first-login-submit-btn"
                  disabled={firstLoginBusy}
                  className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
                >
                  {firstLoginBusy ? 'সংরক্ষণ হচ্ছে...' : 'পাসওয়ার্ড সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const openPasswordModal = () => {
    setPwCurrent('');
    setPwNew('');
    setPwConfirm('');
    setPwError(null);
    setPwSuccess(null);
    setMobileMenuOpen(false);
    setPasswordModalOpen(true);
  };

  const handleOwnPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    setPwBusy(true);
    try {
      const res = await changeOrSetAccountPassword({
        currentPassword: authMetadata.hasPasswordProvider ? pwCurrent : undefined,
        newPassword: pwNew,
        confirmPassword: pwConfirm,
      });
      setPwCurrent('');
      setPwNew('');
      setPwConfirm('');
      setPwSuccess(
        res.mode === 'set'
          ? 'নতুন পাসওয়ার্ড সফলভাবে সেট করা হয়েছে।'
          : 'পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।'
      );
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
    } finally {
      setPwBusy(false);
    }
  };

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
          {visibleNavItems.map((item) => {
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
            data-testid="admin-change-password-btn"
            onClick={openPasswordModal}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />
            {authMetadata.hasPasswordProvider ? 'পাসওয়ার্ড পরিবর্তন' : 'পাসওয়ার্ড সেট করুন'}
          </button>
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
          {visibleNavItems.map((item) => {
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
              data-testid="admin-mobile-change-password-btn"
              onClick={openPasswordModal}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <KeyRound className="w-4 h-4 text-slate-500" />
              {authMetadata.hasPasswordProvider ? 'পাসওয়ার্ড পরিবর্তন' : 'পাসওয়ার্ড সেট করুন'}
            </button>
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

      {/* Self-service Password Change Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
            data-testid="admin-change-password-modal"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {authMetadata.hasPasswordProvider ? 'পাসওয়ার্ড পরিবর্তন করুন' : 'পাসওয়ার্ড সেট করুন'}
                  </h2>
                  <p className="text-[11px] font-mono text-slate-500">{adminEmail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pwError}</span>
              </div>
            )}

            {pwSuccess && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pwSuccess}</span>
              </div>
            )}

            <form onSubmit={handleOwnPasswordSubmit} className="space-y-3.5">
              {authMetadata.hasPasswordProvider && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    বর্তমান পাসওয়ার্ড <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    data-testid="admin-own-current-password"
                    value={pwCurrent}
                    onChange={(e) => setPwCurrent(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  data-testid="admin-own-new-password"
                  value={pwNew}
                  onChange={(e) => setPwNew(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নতুন পাসওয়ার্ড নিশ্চিত করুন <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  data-testid="admin-own-confirm-password"
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  data-testid="admin-own-password-submit"
                  disabled={pwBusy}
                  className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
                >
                  {pwBusy ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {renderSupportWidget?.(activeSectionLabel)}
    </div>
  );
};

