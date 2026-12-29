import { Switch, Route, Redirect, useLocation, Link } from "wouter";
import materializedLogo from "@assets/MTRLZD_Logo_white_transparent.png";
import { queryClient } from "./lib/queryClient";
import { usePageViews } from "./lib/activity";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AppSidebar, CREATOR_NAV_GROUPS } from "@/components/AppSidebar";
import { BrandAppSidebar, BRAND_NAV_GROUPS } from "@/components/BrandAppSidebar";
import { AffiliateAppSidebar, PUBLISHER_NAV_GROUPS } from "@/components/AffiliateAppSidebar";
import { MobileNav } from "@/components/MobileNav";
import { CommandPalette } from "@/components/CommandPalette";
import { FirstRunTour } from "@/components/FirstRunTour";
import { FeeTermsGate } from "@/components/FeeTerms";
import { BrandMobileNav } from "@/components/BrandMobileNav";
import { AffiliateMobileNav } from "@/components/AffiliateMobileNav";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import MyVideos from "@/pages/my-videos";
import Analytics from "@/pages/analytics";
import CRMAnalytics from "@/pages/crm";
import Referrals from "@/pages/referrals";
import Help from "@/pages/help";
import ProgramInvites from "@/pages/program-invites";
import PartnerSales from "@/pages/partner-sales";
import More from "@/pages/more";
import BrandDashboard from "@/pages/brand-dashboard";
import BrandInventory from "@/pages/brand-inventory";
import BrandCreators from "@/pages/brand-creators";
import BrandCampaigns from "@/pages/brand-campaigns";
import BrandCampaignDetail from "@/pages/brand-campaign-detail";
import BrandKit from "@/pages/brand-kit";
import AffiliateLibrary from "@/pages/affiliate-library";
import BrandLibrary from "@/pages/brand-library";
import PlaylistsPage from "@/pages/playlists";
import AffiliateCampaigns from "@/pages/affiliate-campaigns";
import AffiliateSettings from "@/pages/affiliate-settings";
import AffiliateDashboard from "@/pages/affiliate-dashboard";
import Affiliates from "@/pages/affiliates";
import Landing from "@/pages/landing";
// The token wallet lives at pages/rewards.tsx — it replaced the dead
// `creator_rewards` UI in place, so the old /creator/rewards route keeps working.
import WalletPage from "@/pages/rewards";
import Profile from "@/pages/profile";
import BrandAuthorize from "@/pages/brand-authorize";
import AdminPipeline from "@/pages/admin-pipeline";
import BrandSettingsSubscription from "@/pages/brand-settings-subscription";
import CreatorSettingsSubscription from "@/pages/creator-settings-subscription";
import BrandSettingsBillingHistory from "@/pages/brand-settings-billing-history";
import BrandSettingsTransactions from "@/pages/brand-settings-transactions";
import BrandSettingsPayout from "@/pages/brand-settings-payout";
import BrandSettingsBillingAddress from "@/pages/brand-settings-billing-address";
import BrandSettingsApiKey from "@/pages/brand-settings-api-key";
import Mailbox from "@/pages/mailbox";
import WishlistPage from "@/pages/wishlist";
import Login from "@/pages/login";
import Register from "@/pages/register";
import Unsubscribe from "@/pages/unsubscribe";
import CreatorFilmAwards from "@/pages/creator-film-awards";
import VerifyEmail from "@/pages/verify-email";
import ForgotPassword from "@/pages/forgot-password";
import ResetPassword from "@/pages/reset-password";
import AffiliateAccept from "@/pages/affiliate-accept";
import Privacy from "@/pages/privacy";
import Cookies from "@/pages/cookies";
import { useCurrentUser, useLogout } from "@/hooks/useCurrentUser";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown, LogOut, User, Layers, Settings, Shield, LifeBuoy } from "lucide-react";
import { SetupFeeBanner } from "@/components/SetupFeeBanner";
import { SubscriptionPrompt } from "@/components/SubscriptionPrompt";
import { CardOnFileBanner } from "@/components/CardOnFileBanner";
import { PayoutNudgeBanner } from "@/components/PayoutNudgeBanner";

function CreatorRouter() {
  return (
    <Switch>
      <Route path="/creator" component={Dashboard} />
      <Route path="/creator/my-videos">{() => <MyVideos />}</Route>
      {/* Creators import into the library from My Campaigns rather than browse it. */}
      <Route path="/creator/library"><Redirect to="/creator/my-videos" replace /></Route>
      <Route path="/creator/playlists"><Redirect to="/creator/my-videos" replace /></Route>
      <Route path="/creator/wishlist"><Redirect to="/creator/my-videos" replace /></Route>
      <Route path="/creator/analytics" component={Analytics} />
      <Route path="/creator/crm" component={CRMAnalytics} />
      <Route path="/creator/affiliates" component={Affiliates} />
      <Route path="/creator/referrals" component={Referrals} />
      <Route path="/creator/brand-kit" component={BrandKit} />
      <Route path="/creator/wallet" component={WalletPage} />
      {/* Legacy path — kept so existing links/bookmarks land on the wallet. */}
      <Route path="/creator/rewards" component={WalletPage} />
      <Route path="/creator/profile" component={Profile} />
      <Route path="/creator/help" component={Help} />
      <Route path="/creator/invites" component={ProgramInvites} />
      <Route path="/creator/partner-sales" component={PartnerSales} />
      <Route path="/creator/mailbox" component={Mailbox} />
      <Route path="/creator/more" component={More} />
      <Route path="/creator/settings/subscription" component={CreatorSettingsSubscription} />
      <Route component={NotFound} />
    </Switch>
  );
}

function BrandRouter() {
  return (
    <Switch>
      <Route path="/brand" component={BrandDashboard} />
      <Route path="/brand/inventory" component={BrandInventory} />
      <Route path="/brand/creators" component={BrandCreators} />
      <Route path="/brand/analytics" component={Analytics} />
      <Route path="/brand/campaigns/:id" component={BrandCampaignDetail} />
      <Route path="/brand/campaigns" component={BrandCampaigns} />
      <Route path="/brand/profile" component={Profile} />
      <Route path="/brand/settings" component={More} />
      <Route path="/brand/settings/subscription" component={BrandSettingsSubscription} />
      <Route path="/brand/settings/billing-history" component={BrandSettingsBillingHistory} />
      <Route path="/brand/settings/transactions" component={BrandSettingsTransactions} />
      <Route path="/brand/settings/payout" component={BrandSettingsPayout} />
      <Route path="/brand/settings/billing-address" component={BrandSettingsBillingAddress} />
      <Route path="/brand/settings/api-key" component={BrandSettingsApiKey} />
      <Route path="/brand/my-videos">{() => <MyVideos audience="brand" />}</Route>
      <Route path="/brand/library" component={BrandLibrary} />
      <Route path="/brand/playlists" component={PlaylistsPage} />
      <Route path="/brand/wishlist" component={WishlistPage} />
      <Route path="/brand/brand-kit" component={BrandKit} />
      <Route path="/brand/mailbox" component={Mailbox} />
      <Route path="/brand/help" component={Help} />
      <Route path="/brand/invites" component={ProgramInvites} />
      <Route path="/brand/partner-sales" component={PartnerSales} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AffiliateRouter() {
  return (
    <Switch>
      <Route path="/affiliate" component={AffiliateDashboard} />
      <Route path="/affiliate/library" component={AffiliateLibrary} />
      <Route path="/affiliate/campaigns" component={AffiliateCampaigns} />
      <Route path="/affiliate/analytics" component={Analytics} />
      <Route path="/affiliate/settings" component={AffiliateSettings} />
      <Route path="/affiliate/playlists" component={PlaylistsPage} />
      <Route path="/affiliate/wishlist" component={WishlistPage} />
      <Route path="/affiliate/brand-kit" component={BrandKit} />
      <Route path="/affiliate/mailbox" component={Mailbox} />
      <Route path="/affiliate/help" component={Help} />
      <Route path="/affiliate/invites" component={ProgramInvites} />
      <Route path="/affiliate/partner-sales" component={PartnerSales} />
      <Route component={NotFound} />
    </Switch>
  );
}

function Router() {
  const [location] = useLocation();
  const isBrandRoute = location.startsWith("/brand") && !location.startsWith("/brand-authorize");
  const isAffiliateRoute = location.startsWith("/affiliate");
  const isCreatorRoute = location.startsWith("/creator");
  const isLandingRoute = location === "/";
  const isAuthorizeRoute = location.startsWith("/brand-authorize");

  if (isLandingRoute) return <Landing />;
  if (isAuthorizeRoute) {
    return (
      <Switch>
        <Route path="/brand-authorize/:token" component={BrandAuthorize} />
      </Switch>
    );
  }
  if (isBrandRoute) return <BrandRouter />;
  if (isAffiliateRoute) return <AffiliateRouter />;
  if (isCreatorRoute) return <CreatorRouter />;
  return <CreatorRouter />;
}

function AdminPortalSwitcher() {
  const [, navigate] = useLocation();
  const { data: user } = useCurrentUser();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1 h-8 text-xs" data-testid="button-admin-portal-switcher">
          <Layers className="h-3.5 w-3.5" />
          Switch Portal
          <ChevronDown className="h-3 w-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={() => navigate("/creator")} data-testid="menu-portal-creator">
          Creator Portal
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate("/brand")} data-testid="menu-portal-brand">
          Brand Portal
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate("/affiliate")} data-testid="menu-portal-publisher">
          Publisher Portal
        </DropdownMenuItem>
        {/* The admin area had no entry point anywhere in the UI — the only way
            in was to type /admin by hand, which is how the client ended up on a
            404 having mistyped it. Admins only; nobody else sees it. */}
        {user?.isAdmin && (
          <DropdownMenuItem onClick={() => navigate("/admin")} data-testid="menu-portal-admin">
            Admin
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Requires a signed-in user.
 *
 * ── Why it carries the path and a reason ─────────────────────────────────────
 * It used to navigate to /login with nothing else. Someone whose session
 * expired mid-task was moved to a bare login screen with no explanation and no
 * way back: the client was part-way through replacing a video cover, dropped
 * her PNG, and found herself on the login page. The upload was gone, the page
 * she was on was gone, and nothing said why. She reported it as an error in the
 * uploader, which is exactly what it looked like.
 *
 * The session still expires — that part is not fixed here — but expiring now
 * says so and returns her to the page she was on.
 */
function AuthGuard({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading } = useCurrentUser();
  const [location, navigate] = useLocation();

  useEffect(() => {
    if (!isLoading && user === null) {
      const next = encodeURIComponent(location);
      navigate(`/login?reason=expired&next=${next}`);
    }
  }, [isLoading, user, navigate, location]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return null;

  return <>{children}</>;
}

// Like AuthGuard, but additionally requires the user to be an admin. Unauthenticated
// visitors go to /login; signed-in non-admins are sent to their own dashboard. The
// admin UI is never rendered for either, so /admin can't be viewed without admin rights.
/**
 * Admin-only routes.
 *
 * ── Why this SAYS something instead of redirecting ───────────────────────────
 * It used to bounce a non-admin straight to their own dashboard, silently. The
 * client hit /admin while signed in to a demo Creator account, landed on the
 * creator dashboard, and reported that "the URL doesn't exist" — because from
 * where she sat that is exactly what it looked like. She then offered to share
 * admin credentials to work around a problem that was only ever "signed in as
 * the wrong account".
 *
 * A guard that redirects without explaining teaches people the page is broken.
 * This one names the account they are actually using and offers the way out.
 */
function AdminGuard({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading } = useCurrentUser();
  const [, navigate] = useLocation();
  const logoutMutation = useLogout();

  useEffect(() => {
    // Not signed in at all is genuinely a login problem, so send them there.
    if (!isLoading && user === null) navigate("/login");
  }, [isLoading, user, navigate]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return null;

  if (!user.isAdmin) {
    const home =
      user.role === "brand" ? "/brand" : user.role === "affiliate" ? "/affiliate" : "/creator";
    return (
      <div className="flex items-center justify-center min-h-screen bg-background p-6">
        <div className="max-w-md w-full rounded-xl border border-border p-6 space-y-4">
          <h1 className="text-lg font-semibold">This page needs an admin account</h1>
          <p className="text-sm text-muted-foreground">
            You are signed in as <strong>{user.email}</strong>, which is a{" "}
            {user.role === "affiliate" ? "publisher" : user.role} account. The admin
            area (vouchers, payouts, the pipeline) is only visible to an admin
            account. Sign out and sign back in with yours.
          </p>
          <div className="flex gap-2 flex-wrap">
            <Button
              onClick={() => logoutMutation.mutate(undefined, { onSuccess: () => navigate("/login") })}
              data-testid="button-admin-switch-account"
            >
              Sign out and switch account
            </Button>
            <Button variant="outline" onClick={() => navigate(home)} data-testid="button-admin-go-home">
              Back to my dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * A dropped file that misses a drop zone must do nothing.
 *
 * The browser's default for a file dropped on a page is to NAVIGATE TO IT, so
 * an image aimed at a cover-image target and landing an inch wide replaced the
 * whole app with the raw picture. Every drop zone already prevents this for
 * itself; nothing covered the rest of the window. The client hit it live in a
 * demo, which is exactly where it looks worst.
 *
 * Zone handlers run first as the event bubbles, so this only ever catches the
 * misses.
 */
function useDropGuard() {
  useEffect(() => {
    const swallow = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", swallow);
    window.addEventListener("drop", swallow);
    return () => {
      window.removeEventListener("dragover", swallow);
      window.removeEventListener("drop", swallow);
    };
  }, []);
}

function AppContent() {
  useDropGuard();
  const [location, navigate] = useLocation();
  const { data: user } = useCurrentUser();
  const logoutMutation = useLogout();

  /**
   * Send a mixed-case address to its canonical lower-case form.
   *
   * The prefix checks below are case-insensitive, but the routes inside each
   * portal are not — so without this, `/Admin` would select the admin shell and
   * then match no route within it, rendering a blank page. Worse than the 404
   * it replaced. Redirecting first means everything downstream only ever sees
   * canonical paths, and the address bar ends up correct too.
   */
  useEffect(() => {
    const lower = location.toLowerCase();
    if (lower !== location) navigate(lower + window.location.search, { replace: true });
  }, [location, navigate]);

  /**
   * Portal prefixes are matched case-insensitively.
   *
   * `startsWith("/admin")` is exact, so `/Admin` — which is what a phone or a
   * Mac with autocapitalisation produces when someone types an address — fell
   * through every portal check and rendered the not-found page inside the
   * Creator shell. Indistinguishable, to the person looking at it, from the
   * admin area having been deleted.
   *
   * The routes themselves stay lower-case and canonical; only the decision
   * about WHICH portal a path belongs to is forgiving.
   */
  const path = location.toLowerCase();
  const isBrandRoute = path.startsWith("/brand") && !path.startsWith("/brand-authorize");
  const isAffiliateRoute = path.startsWith("/affiliate");
  const isLandingRoute = location === "/";
  const isAuthorizeRoute = path.startsWith("/brand-authorize");
  const isAdminRoute = path.startsWith("/admin");
  const isAuthRoute =
    location === "/login" ||
    location === "/register" ||
    location === "/forgot-password" ||
    location.startsWith("/verify-email") ||
    location.startsWith("/reset-password") ||
    location.startsWith("/affiliate/accept");
  // Public legal pages — must render without AuthGuard so logged-out visitors
  // (and payment-provider reviewers) aren't bounced to /login.
  const isPolicyRoute = location === "/privacy" || location === "/cookies";

  if (isAuthRoute || isPolicyRoute) {
    return (
      <Switch>
        <Route path="/login" component={Login} />
        <Route path="/register" component={Register} />
        <Route path="/verify-email/:token" component={VerifyEmail} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password/:token" component={ResetPassword} />
        <Route path="/affiliate/accept/:token" component={AffiliateAccept} />
        <Route path="/privacy" component={Privacy} />
        <Route path="/cookies" component={Cookies} />
      </Switch>
    );
  }

  if (isAuthorizeRoute) {
    return (
      <Switch>
        <Route path="/brand-authorize/:token" component={BrandAuthorize} />
      </Switch>
    );
  }

  if (isAdminRoute) {
    return (
      <AdminGuard>
        <Switch>
          <Route path="/admin" component={AdminPipeline} />
        </Switch>
      </AdminGuard>
    );
  }

  if (isLandingRoute) return <Landing />;

  const getSidebar = () => {
    if (isBrandRoute) return <BrandAppSidebar user={user ?? undefined} />;
    if (isAffiliateRoute) return <AffiliateAppSidebar user={user ?? undefined} />;
    return <AppSidebar user={user ?? undefined} />;
  };

  const getMobileNav = () => {
    if (isBrandRoute) return <BrandMobileNav />;
    if (isAffiliateRoute) return <AffiliateMobileNav />;
    return <MobileNav />;
  };

  return (
    <AuthGuard>
      {/*
        h-dvh, not h-screen: on iOS Safari 100vh is the height with the URL bar
        HIDDEN, so the last rows of every page and the bottom nav's clearance
        sat under the browser chrome. dvh tracks the visible area.
      */}
      <div className="flex h-dvh w-full">
        <div className="hidden md:block">
          {getSidebar()}
        </div>
        <div className="flex flex-col flex-1 min-w-0">
          {/* Frosted top bar (Levy's recipe): translucent material belongs to the
              navigation layer only; content surfaces stay solid. */}
          <header className="mz-topbar sticky top-0 z-50 flex h-[calc(58px+env(safe-area-inset-top))] items-center justify-between gap-3 px-3 pt-[env(safe-area-inset-top)] sm:px-5 md:h-16 md:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <SidebarTrigger className="hidden md:flex rounded-full" data-testid="button-sidebar-toggle" />
              <img
                src={materializedLogo}
                alt="Materialized"
                className="md:hidden invert dark:invert-0"
                style={{ height: 28, width: "auto" }}
              />
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <CommandPalette groups={isBrandRoute ? BRAND_NAV_GROUPS : isAffiliateRoute ? PUBLISHER_NAV_GROUPS : CREATOR_NAV_GROUPS} />
              {user?.isAdmin && <AdminPortalSwitcher />}
              <ThemeToggle />
              {user && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-9 gap-2 pl-1 pr-2.5" data-testid="button-user-menu">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary dark:text-[hsl(215_80%_72%)]" aria-hidden="true">
                        {(user.displayName || user.email || "?").trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="hidden sm:inline text-xs font-medium max-w-28 truncate">{user.displayName}</span>
                      <ChevronDown className="h-3 w-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <div className="px-2 py-1.5">
                      <p className="text-xs font-medium truncate">{user.displayName}</p>
                      <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                    </div>
                    <DropdownMenuSeparator />
                    {/*
                      Settings / Privacy / Support, per the client's review — the
                      menu previously held Sign out alone. Destinations are
                      role-aware because each portal has its own settings and
                      help routes; every path below is defined in the routers.
                    */}
                    <DropdownMenuItem asChild data-testid="menu-settings">
                      <Link href={
                        user.role === "brand" ? "/brand/settings"
                        : user.role === "affiliate" ? "/affiliate/settings"
                        : "/creator/more"
                      }>
                        <Settings className="h-4 w-4 mr-2" />
                        Settings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild data-testid="menu-privacy">
                      <Link href="/privacy">
                        <Shield className="h-4 w-4 mr-2" />
                        Privacy
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild data-testid="menu-support">
                      <Link href={
                        user.role === "brand" ? "/brand/help"
                        : user.role === "affiliate" ? "/affiliate/help"
                        : "/creator/help"
                      }>
                        <LifeBuoy className="h-4 w-4 mr-2" />
                        Support
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => logoutMutation.mutate()}
                      className="text-destructive focus:text-destructive"
                      data-testid="button-logout"
                    >
                      <LogOut className="h-4 w-4 mr-2" />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </header>
          {/* overflow-x-hidden: one wide child (a long URL, an unwrapped table)
              must scroll inside itself, never drag the whole page sideways. */}
          {/* relative: Radix Select keeps a hidden native <select> that is
              position:absolute. With no positioned ancestor inside this scroller
              it was laid out against the page, so Personal Details (Country)
              grew the document to 1,569px in an 812px window and the whole app
              could be dragged into blank space (UI review, 28 Dec 2026). */}
          <main className="relative flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-6 pb-[calc(100px+env(safe-area-inset-bottom))] md:pb-6 bg-background">
            {/* Renders itself only when a Brand or Publisher still owes the
                one-time fee. Above the router so it is the first thing on the
                page — a blocked account with no explanation reads as broken. */}
            <SetupFeeBanner />
            {/* Stands down server-side while the fee is owed — one ask at a time. */}
            <CardOnFileBanner />
            <PayoutNudgeBanner />
            {/* Only one of these ever renders: the server reports the plan as
                "needed" solely once the setup fee is settled, so a new account
                is asked for one thing at a time. */}
            <SubscriptionPrompt />
            {/* One shared width for every page: 13 pages stretched edge to edge
                on wide monitors while the rest used seven different caps. */}
            <div className="mx-auto w-full max-w-7xl">
              <Router />
            </div>
          </main>
        </div>
      </div>
      {getMobileNav()}
      <FirstRunTour portal={isBrandRoute ? "brand" : isAffiliateRoute ? "affiliate" : "creator"} user={user} />
      {/* Brands who haven't agreed to the current marketplace fee, once. */}
      <FeeTermsGate />
    </AuthGuard>
  );
}

/**
 * Sidebar open state follows the screen: full sidebar from 1280px, icon rail
 * below it (tablets and small laptops), drawer on phones (the primitive's own
 * mobile mode). A 16rem sidebar on an 820px tablet left 564px for content.
 * The toggle still works at any width; crossing the 1280px line resets to the
 * width's default rather than remembering a choice made at another size.
 */
const WIDE_SIDEBAR_QUERY = "(min-width: 1280px)";
function useSidebarOpenForWidth(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() =>
    typeof window === "undefined" ? true : window.matchMedia(WIDE_SIDEBAR_QUERY).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(WIDE_SIDEBAR_QUERY);
    const onChange = (e: MediaQueryListEvent) => setOpen(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return [open, setOpen];
}

function AppWithSidebar() {
  const sidebarStyle = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3.5rem",
  };
  const [sidebarOpen, setSidebarOpen] = useSidebarOpenForWidth();

  return (
    <SidebarProvider style={sidebarStyle as React.CSSProperties} open={sidebarOpen} onOpenChange={setSidebarOpen}>
      <AppContent />
    </SidebarProvider>
  );
}

function App() {
  const [location] = useLocation();
  usePageViews(location);
  const isLandingRoute = location === "/";
  const isAuthRoute =
    location === "/login" ||
    location === "/register" ||
    location === "/forgot-password" ||
    location.startsWith("/verify-email") ||
    location.startsWith("/reset-password") ||
    location.startsWith("/unsubscribe/") ||
    location === "/creator-film-awards" || location === "/paris-creator-week";
  // Public legal pages — kept out of the authenticated shell entirely.
  const isPolicyRoute = location === "/privacy" || location === "/cookies";

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          {(isLandingRoute || isAuthRoute || isPolicyRoute) ? (
            <Switch>
              <Route path="/" component={Landing} />
              <Route path="/login" component={Login} />
              <Route path="/register" component={Register} />
              <Route path="/verify-email/:token" component={VerifyEmail} />
              <Route path="/forgot-password" component={ForgotPassword} />
              <Route path="/reset-password/:token" component={ResetPassword} />
              <Route path="/unsubscribe/:token" component={Unsubscribe} />
              <Route path="/creator-film-awards" component={CreatorFilmAwards} />
              {/* Paris Creator Week became the Creator Film Awards (client, 5 Dec 2026); old links land there. */}
              <Route path="/paris-creator-week"><Redirect to="/creator-film-awards" replace /></Route>
              <Route path="/privacy" component={Privacy} />
              <Route path="/cookies" component={Cookies} />
            </Switch>
          ) : (
            <AppWithSidebar />
          )}
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
