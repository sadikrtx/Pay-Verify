import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HostedPaymentPage } from './components/HostedPaymentPage';
import { PublicLandingPage } from './components/PublicLandingPage';
import { FunnelCheckoutStep } from './components/FunnelCheckoutStep';
import { FunnelAccountSetupStep } from './components/FunnelAccountSetupStep';
import { BrandedLoginPage } from './components/BrandedLoginPage';
import { PayVerifyBrandMark } from './components/PayVerifyBrandMark';
import { AppDownloadPage } from './components/AppDownloadPage';
import { AdminPortalShell } from './components/AdminPortalShell';
import { MerchantPortalShell } from './components/MerchantPortalShell';
import { SupportWidgetHost } from './components/SupportWidgetHost';
import { CustomChatWidgetInjector } from './components/CustomChatWidgetInjector';
import { PublicPaymentPageWidgetMount } from './components/PublicPaymentPageWidgetMount';
import { getAutomatedTestRole, PayVerifyProvider, usePayVerify } from './lib/store';
import {
  resolveAppScreenMode,
  resolveRouteFromPath,
  type PublicRoute,
} from './lib/portalSession';
import type { FirebasePortalScope } from './lib/firebase';
import { resolveSupportWidgetMode } from './lib/supportWidget';
import { resolvePublicChatWidgetRenderState } from './lib/chatWidget';
import type { PayPlanDoc } from './types/payment';

function extractPublicSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/pay\/([^/]+)\/?$/);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  const fromQuery = new URLSearchParams(window.location.search).get('pay');
  if (fromQuery && fromQuery.trim()) {
    return fromQuery.trim();
  }
  return null;
}

const PortalRouterShell: React.FC = () => {
  const {
    user,
    authReady,
    dataLoading,
    storesLoaded,
    portalContext,
    platformConfig,
    plans,
    plansLoading,
    plansError,
    retryLoadPlans,
    account,
    currentStaff,
    routePortal,
    setRoutePortalScope,
    sessionExpiredMessage,
    isAdminPortalUser,
    staffBlockedReason,
    clearStaffBlockedReason,
    effectivePlan,
    pendingGoogleLink,
    signInWithGoogle,
    completePendingGoogleLink,
    cancelPendingGoogleLink,
    signInWithEmail,
    signUpFunnelAccount,
    signOutUser,
  } = usePayVerify();

  const isAutoTestMode = useMemo(() => getAutomatedTestRole() !== null, []);

  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    typeof window !== 'undefined' ? resolveRouteFromPath(window.location.pathname) : 'landing'
  );
  const expectedPortal: FirebasePortalScope = publicRoute === 'admin' ? 'admin' : 'merchant';

  useEffect(() => {
    setRoutePortalScope(expectedPortal);
  }, [expectedPortal, setRoutePortalScope]);
  const [selectedCheckoutPlan, setSelectedCheckoutPlan] = useState<{
    plan: PayPlanDoc;
    billingCycle: 'monthly' | 'yearly';
  } | null>(null);
  const [verifiedSetupContext, setVerifiedSetupContext] = useState<{
    purchaseId: string;
    claimToken: string;
    planName: string;
    buyerName: string;
    buyerEmail?: string;
  } | null>(null);
  const [postSignupLoginState, setPostSignupLoginState] = useState<{
    email: string;
    justCreated: boolean;
  }>({ email: '', justCreated: false });
  const [funnelBanner, setFunnelBanner] = useState<{
    tone: 'error' | 'info';
    headline?: string;
    message: string;
  } | null>(null);

  const navigatePublic = useCallback((path: string, nextRoute: PublicRoute) => {
    if (typeof window !== 'undefined') {
      const current = window.location.pathname + window.location.search;
      if (current !== path) {
        window.history.pushState({}, '', path);
      }
    }
    setPublicRoute(nextRoute);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveRouteFromPath(window.location.pathname);
      setPublicRoute(resolved);
      if (resolved !== 'checkout') {
        setSelectedCheckoutPlan(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const isLoadingMatchingPortalSession = Boolean(
    user &&
      publicRoute !== 'app_download' &&
      ((publicRoute === 'admin' && portalContext === 'admin' && dataLoading) ||
        (publicRoute !== 'admin' &&
          portalContext === 'merchant' &&
          (dataLoading || (!isAutoTestMode && !storesLoaded))))
  );

  const screenMode = resolveAppScreenMode({
    isAuthenticated: Boolean(user),
    publicRoute,
    portalContext,
    isAdminPortalUser,
    hasMerchantAccount: Boolean(account),
  });

  const isPortalLoginScreen =
    screenMode === 'admin_login' || screenMode === 'merchant_login';

  const isDashboardOrAdminScreen =
    screenMode === 'admin_portal' || screenMode === 'merchant_portal';

  const widgetMode = resolveSupportWidgetMode({
    isHostedPaymentPage: false,
    authReady,
    isAuthenticated: isDashboardOrAdminScreen,
    publicRoute,
    isPortalLoginScreen,
  });

  const handleWidgetReLogin = useCallback(() => {
    const targetRoute: PublicRoute = screenMode === 'admin_portal' ? 'admin' : 'login';
    const targetPath = targetRoute === 'admin' ? '/admin' : '/login';
    void signOutUser().finally(() => {
      navigatePublic(targetPath, targetRoute);
    });
  }, [screenMode, signOutUser, navigatePublic]);

  const isPublicMarketingOrCheckoutScreen =
    screenMode === 'public_logged_out' || screenMode === 'app_download';

  const chatWidgetRenderState = resolvePublicChatWidgetRenderState({
    chatWidget: platformConfig.chatWidget,
    isPublicPage: isPublicMarketingOrCheckoutScreen,
    isPaymentPage: false,
    isDashboardOrAdmin: isDashboardOrAdminScreen,
  });

  const renderSupportWidget = (
    activeSectionLabel = 'ড্যাশবোর্ড',
    hasMobileStickyBar = false
  ) => {
    const isOffEverywhere = platformConfig.chatWidget?.provider === 'none';
    if (isOffEverywhere) {
      return null;
    }
    if (chatWidgetRenderState.mode === 'off' && !isDashboardOrAdminScreen) {
      return null;
    }
    if (chatWidgetRenderState.mode === 'custom_embed') {
      return <CustomChatWidgetInjector embedCode={chatWidgetRenderState.embedCode} />;
    }
    if (widgetMode === 'none') return null;
    return (
      <SupportWidgetHost
        mode={widgetMode}
        portalScope={screenMode === 'admin_portal' ? 'admin' : 'merchant'}
        plans={plans}
        platformConfig={platformConfig}
        hasMobileStickyBar={hasMobileStickyBar}
        insideContext={
          widgetMode === 'inside'
            ? {
                activeSectionLabel:
                  publicRoute === 'app_download'
                    ? 'অ্যাপ ডাউনলোড'
                    : activeSectionLabel,
                planName:
                  screenMode === 'merchant_portal'
                    ? effectivePlan?.plan.name || undefined
                    : undefined,
                merchantDisplayName:
                  screenMode === 'admin_portal'
                    ? account?.displayName || currentStaff?.name || undefined
                    : account?.displayName || undefined,
                onReLogin: handleWidgetReLogin,
              }
            : undefined
        }
      />
    );
  };

  if (
    (!isAutoTestMode && routePortal !== expectedPortal && publicRoute !== 'app_download') ||
    (!authReady && publicRoute !== 'app_download') ||
    isLoadingMatchingPortalSession
  ) {
    return (
      <div className="min-h-screen bg-[#FFF9EC] flex flex-col items-center justify-center gap-4 p-6">
        <PayVerifyBrandMark mode="icon" size="lg" />
        <div className="w-7 h-7 rounded-full border-3 border-[#0F766E] border-t-transparent animate-spin" />
      </div>
    );
  }

  // Public Android App Download Page (/app or /download) — accessible with or without login
  if (screenMode === 'app_download') {
    const backTarget =
      user && portalContext === 'admin' && isAdminPortalUser
        ? () => navigatePublic('/admin', 'admin')
        : user && portalContext === 'merchant' && account
          ? () => navigatePublic('/', 'landing')
          : undefined;
    return (
      <>
        <AppDownloadPage onBackToDashboard={backTarget} />
        {renderSupportWidget('অ্যাপ ডাউনলোড', false)}
      </>
    );
  }

  // ─── LOGGED-OUT PUBLIC SELLING FUNNEL & PORTAL LOGIN GATES ───
  if (screenMode === 'public_logged_out') {
    if (publicRoute === 'admin') {
      return (
        <div>
          {staffBlockedReason && (
            <div className="bg-rose-600 text-white px-4 py-3 text-xs font-bold flex items-center justify-between gap-3">
              <span>{staffBlockedReason}</span>
              <button
                type="button"
                onClick={clearStaffBlockedReason}
                className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25"
              >
                বন্ধ করুন
              </button>
            </div>
          )}
          <BrandedLoginPage
            portal="admin"
            platformConfig={platformConfig}
            sessionExpiredMessage={sessionExpiredMessage}
            pendingGoogleLink={pendingGoogleLink}
            onEmailSignIn={(email, password, portal) => signInWithEmail(email, password, portal)}
            onGoogleSignIn={(portal) => signInWithGoogle(portal)}
            onCompletePendingGoogleLink={completePendingGoogleLink}
            onCancelPendingGoogleLink={cancelPendingGoogleLink}
          />
        </div>
      );
    }

    if (publicRoute === 'login' || publicRoute === 'merchant_store') {
      return (
        <BrandedLoginPage
          portal="buyer"
          platformConfig={platformConfig}
          prefilledEmail={postSignupLoginState.email}
          justCreatedAccount={postSignupLoginState.justCreated}
          sessionExpiredMessage={sessionExpiredMessage}
          pendingGoogleLink={pendingGoogleLink}
          onEmailSignIn={(email, password, portal) => signInWithEmail(email, password, portal)}
          onGoogleSignIn={(portal) => signInWithGoogle(portal)}
          onCompletePendingGoogleLink={completePendingGoogleLink}
          onCancelPendingGoogleLink={cancelPendingGoogleLink}
          onRecoveredPurchase={(recovered) => {
            setPostSignupLoginState({ email: '', justCreated: false });
            setVerifiedSetupContext({
              purchaseId: recovered.purchaseId,
              claimToken: recovered.claimToken,
              planName: recovered.planName,
              buyerName: '',
            });
            navigatePublic(
              `/setup-account?purchase=${encodeURIComponent(recovered.purchaseId)}&token=${encodeURIComponent(recovered.claimToken)}`,
              'setup_account'
            );
          }}
        />
      );
    }

    if (publicRoute === 'setup_account') {
      return (
        <>
          <FunnelAccountSetupStep
            platformConfig={platformConfig}
            plans={plans}
            verifiedContext={verifiedSetupContext}
            onCreateFunnelAccount={signUpFunnelAccount}
            onAccountCreated={({ email }) => {
              setVerifiedSetupContext(null);
              setPostSignupLoginState({ email, justCreated: true });
              navigatePublic('/login', 'login');
            }}
            onBackToLanding={() => {
              setVerifiedSetupContext(null);
              navigatePublic('/', 'landing');
            }}
          />
          {renderSupportWidget('অ্যাকাউন্ট সেটআপ', false)}
        </>
      );
    }

    if (publicRoute === 'checkout' && selectedCheckoutPlan) {
      return (
        <>
          <FunnelCheckoutStep
            plan={selectedCheckoutPlan.plan}
            initialBillingCycle={selectedCheckoutPlan.billingCycle}
            platformConfig={platformConfig}
            onBackToPlans={(banner) => {
              setSelectedCheckoutPlan(null);
              if (banner) setFunnelBanner(banner);
              navigatePublic('/pricing', 'pricing');
            }}
            onPaymentVerified={(verified) => {
              setSelectedCheckoutPlan(null);
              setVerifiedSetupContext(verified);
              navigatePublic(
                `/setup-account?purchase=${encodeURIComponent(verified.purchaseId)}&token=${encodeURIComponent(verified.claimToken)}`,
                'setup_account'
              );
            }}
          />
          {chatWidgetRenderState.mode === 'custom_embed' && (
            <CustomChatWidgetInjector embedCode={chatWidgetRenderState.embedCode} />
          )}
        </>
      );
    }

    // STEP 1 (/) & STEP 2 (/pricing or /plans)
    return (
      <>
        <PublicLandingPage
          platformConfig={platformConfig}
          plans={plans}
          plansLoading={plansLoading}
          plansError={plansError}
          onRetryLoadPlans={retryLoadPlans}
          initialScrollToPricing={publicRoute === 'pricing'}
          statusBanner={funnelBanner}
          onDismissBanner={() => setFunnelBanner(null)}
          onSelectPaidPlan={(plan, billingCycle) => {
            setFunnelBanner(null);
            setSelectedCheckoutPlan({ plan, billingCycle });
            setPublicRoute('checkout');
            window.scrollTo({ top: 0 });
          }}
          onStartTrial={() => {
            setFunnelBanner(null);
            setVerifiedSetupContext(null);
            navigatePublic('/setup-account?trial=1', 'setup_account');
          }}
        />
        {renderSupportWidget('হোম', true)}
      </>
    );
  }

  // ─── CROSS-PORTAL / UNVERIFIED PORTAL GATES (NEVER mix admin & merchant shells) ───
  if (screenMode === 'admin_login') {
    return (
      <div>
        {staffBlockedReason && (
          <div className="bg-rose-600 text-white px-4 py-3 text-xs font-bold flex items-center justify-between gap-3">
            <span>{staffBlockedReason}</span>
            <button
              type="button"
              onClick={clearStaffBlockedReason}
              className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25"
            >
              বন্ধ করুন
            </button>
          </div>
        )}
        <BrandedLoginPage
          portal="admin"
          platformConfig={platformConfig}
          sessionExpiredMessage={sessionExpiredMessage}
          pendingGoogleLink={pendingGoogleLink}
          onEmailSignIn={(email, password, portal) => signInWithEmail(email, password, portal)}
          onGoogleSignIn={(portal) => signInWithGoogle(portal)}
          onCompletePendingGoogleLink={completePendingGoogleLink}
          onCancelPendingGoogleLink={cancelPendingGoogleLink}
        />
      </div>
    );
  }

  if (screenMode === 'merchant_login') {
    return (
      <BrandedLoginPage
        portal="buyer"
        platformConfig={platformConfig}
        prefilledEmail={postSignupLoginState.email}
        justCreatedAccount={postSignupLoginState.justCreated}
        sessionExpiredMessage={sessionExpiredMessage}
        pendingGoogleLink={pendingGoogleLink}
        onEmailSignIn={(email, password, portal) => signInWithEmail(email, password, portal)}
        onGoogleSignIn={(portal) => signInWithGoogle(portal)}
        onCompletePendingGoogleLink={completePendingGoogleLink}
        onCancelPendingGoogleLink={cancelPendingGoogleLink}
        onRecoveredPurchase={(recovered) => {
          setPostSignupLoginState({ email: '', justCreated: false });
          setVerifiedSetupContext({
            purchaseId: recovered.purchaseId,
            claimToken: recovered.claimToken,
            planName: recovered.planName,
            buyerName: '',
          });
          navigatePublic(
            `/setup-account?purchase=${encodeURIComponent(recovered.purchaseId)}&token=${encodeURIComponent(recovered.claimToken)}`,
            'setup_account'
          );
        }}
      />
    );
  }

  // ─── PORTAL 1: STANDALONE ADMIN PORTAL (/admin) ───
  if (screenMode === 'admin_portal') {
    return (
      <AdminPortalShell
        onSignOut={() => {
          void signOutUser().finally(() => {
            navigatePublic('/admin', 'admin');
          });
        }}
        renderSupportWidget={(activeLabel) => renderSupportWidget(activeLabel, false)}
      />
    );
  }

  // ─── PORTAL 2: STANDALONE MERCHANT PORTAL (/login / merchant routes) ───
  return (
    <MerchantPortalShell
      onNavigateDownload={() => navigatePublic('/download', 'app_download')}
      onSignOut={() => {
        void signOutUser().finally(() => {
          navigatePublic('/login', 'login');
        });
      }}
      renderSupportWidget={(activeLabel) => renderSupportWidget(activeLabel, false)}
    />
  );
};

export default function App() {
  const publicSessionId = useMemo(() => extractPublicSessionId(), []);

  // Public customer payment page (/pay/:sessionId): payment polling uses Worker only;
  // optional PublicPaymentPageWidgetMount reads only public chatWidget config (fail-silent).
  if (publicSessionId) {
    return (
      <ErrorBoundary>
        <HostedPaymentPage sessionId={publicSessionId} />
        <PublicPaymentPageWidgetMount />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <PayVerifyProvider>
        <PortalRouterShell />
      </PayVerifyProvider>
    </ErrorBoundary>
  );
}
