import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RolePill } from "@/components/RolePill";
import type { User } from "@shared/schema";
import { useLogout } from "@/hooks/useCurrentUser";
import { PaymentMethodCard } from "@/components/PaymentMethodCard";
import {
  UserPen,
  CalendarDays,
  Receipt,
  ArrowLeftRight,
  Wallet,
  Coins,
  Building2,
  KeyRound,
  LogOut,
  Send,
  Video,
  Library,
  ListVideo,
  Heart,
  Users,
  BarChart3,
  UserPlus,
  Palette,
  HelpCircle,
} from "lucide-react";
import { useProgram, programInvitesPath, partnerSalesPath } from "@/hooks/useProgram";
import { MenuRow } from "@/components/MenuRow";

// ─── Role-based menu sections ─────────────────────────────────────────────────
function buildSections(role: string) {
  const isBrand   = role === "brand";
  const isCreator = role === "creator";
  const base      = isBrand ? "/brand" : isCreator ? "/creator" : "/affiliate";

  const profile = [
    { label: "Edit Profile", icon: UserPen, path: `${base}/profile` },
  ];

  const billing = isBrand
    ? [
        { label: "Subscription Information",   icon: CalendarDays,   path: "/brand/settings/subscription" },
        { label: "Billing History",            icon: Receipt,        path: "/brand/settings/billing-history" },
        { label: "Transaction History",        icon: ArrowLeftRight, path: "/brand/settings/transactions" },
        { label: "Payout Method",             icon: Wallet,         path: "/brand/settings/payout" },
        { label: "Billing Address & Business", icon: Building2,      path: "/brand/settings/billing-address" },
      ]
    : isCreator
    ? [
        { label: "Subscription & Billing", icon: CalendarDays, path: "/creator/settings/subscription" },
        // Mobile has no sidebar, so the wallet needs a home here too.
        { label: "Token Wallet", icon: Coins, path: "/creator/wallet" },
      ]
    : [];

  const developer = isBrand
    ? [{ label: "API Key", icon: KeyRound, path: "/brand/settings/api-key" }]
    : [];

  // A brand's phone dock has no room for its videos and the library, so they
  // live here, as the wallet does for creators.
  const content = isBrand
    ? [
        { label: "My Videos",     icon: Video,     path: "/brand/my-videos" },
        { label: "Video Library", icon: Library,   path: "/brand/library" },
        { label: "My Playlists",  icon: ListVideo, path: "/brand/playlists" },
        { label: "Wishlist",      icon: Heart,     path: "/brand/wishlist" },
      ]
    : [];

  /**
   * Phones have no sidebar, and the dock holds four pages. Everything else the
   * sidebar lists has to be reachable from here, or the only way in is the
   * search icon (UI review, 28 Dec 2026: a creator on a phone could not open
   * CRM Analytics, Manage Affiliates, My Brand Partners, Product Carousel
   * Styling or Help; a brand could not open Analytics, Connect Your Creators,
   * Brand Kit or Help). Same names and order as the sidebar. Hidden from md up,
   * where the sidebar already shows them.
   */
  const phoneOnly: { title: string; items: { label: string; icon: React.ElementType; path: string }[] }[] = isBrand
    ? [
        { title: "Creators", items: [{ label: "Connect Your Creators", icon: Users, path: "/brand/creators" }] },
        { title: "Analytics", items: [{ label: "Analytics", icon: BarChart3, path: "/brand/analytics" }] },
        { title: "Branding", items: [{ label: "Brand Kit", icon: Palette, path: "/brand/brand-kit" }] },
        { title: "Help", items: [{ label: "Help Center", icon: HelpCircle, path: "/brand/help" }] },
      ]
    : isCreator
    ? [
        { title: "Analytics", items: [{ label: "CRM Analytics", icon: Users, path: "/creator/crm" }] },
        {
          title: "Affiliates",
          items: [
            { label: "Manage Affiliates", icon: UserPlus, path: "/creator/affiliates" },
            { label: "My Brand Partners", icon: Send, path: "/creator/referrals" },
          ],
        },
        { title: "Branding", items: [{ label: "Product Carousel Styling", icon: Palette, path: "/creator/brand-kit" }] },
        { title: "Help", items: [{ label: "Help Center", icon: HelpCircle, path: "/creator/help" }] },
      ]
    : [];

  return { profile, billing, developer, content, phoneOnly };
}
// ─────────────────────────────────────────────────────────────────────────────

function getInitials(name?: string): string {
  if (!name) return "B";
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

export default function More() {
  const [, navigate] = useLocation();
  const logoutMutation = useLogout();

  const { data: user } = useQuery<User>({
    queryKey: ["/api/users/me"],
  });

  const role        = user?.role ?? "brand";
  const { profile: profileSection, billing: billingSection, developer: developerSection, content: contentSection, phoneOnly } = buildSections(role);
  const displayName = user?.displayName || (role === "creator" ? "Demo Creator" : "Demo Brand");
  const initials    = getInitials(displayName);
  // Partners: phones have no sidebar, so their invite and sales pages live here.
  const { data: program } = useProgram();
  const partnerSection = program?.enabled
    ? [
        { label: "Invite your network", icon: Send, path: programInvitesPath(role) },
        ...(program.partner ? [{ label: "Partner sales", icon: Receipt, path: partnerSalesPath(role) }] : []),
      ]
    : [];

  return (
    <div className="space-y-6 pb-24 md:pb-6 max-w-2xl">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight" data-testid="text-settings-title">
          Profile &amp; Settings
        </h1>
        <p className="text-muted-foreground mt-1">Manage your account, billing, and developer access</p>
      </div>

      {/* Card on file — separate from subscribing, because a free account still
          needs something to bill if usage exceeds the allowance. */}
      <PaymentMethodCard />

      {/* ── Profile card ── */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-4">
            <Avatar className="h-16 w-16">
              <AvatarImage src={user?.avatarUrl || undefined} />
              <AvatarFallback className="bg-primary/20 text-primary text-xl" data-testid="text-avatar-initials">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-lg leading-tight truncate" data-testid="text-display-name">
                {displayName}
              </h3>
              {/* The badge says the account type; the username line under the
                  name repeated it ("brand", "creator") or showed a generated id. */}
              <RolePill role={role} className="mt-1.5" />
            </div>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full shrink-0"
              onClick={() => navigate(profileSection[0]?.path ?? `/${role}/profile`)}
              data-testid="button-edit-profile"
            >
              Edit Profile
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ── Profile section ── */}
      <Card>
        <CardHeader className="px-4 pt-4 pb-1">
          <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
            Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 pb-1">
          {profileSection.map((item, i) => (
            <MenuRow
              key={item.path}
              label={item.label}
              icon={item.icon}
              path={item.path}
              testId={`link-profile-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
              last={i === profileSection.length - 1}
            />
          ))}
        </CardContent>
      </Card>

      {contentSection.length > 0 && (
        <Card>
          <CardHeader className="px-4 pt-4 pb-1">
            <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              Videos
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {contentSection.map((item, i) => (
              <MenuRow
                key={item.path}
                label={item.label}
                icon={item.icon}
                path={item.path}
                testId={`link-content-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                last={i === contentSection.length - 1}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {partnerSection.length > 0 && (
        <Card>
          <CardHeader className="px-4 pt-4 pb-1">
            <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              Partner
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {partnerSection.map((item, i) => (
              <MenuRow
                key={item.path}
                label={item.label}
                icon={item.icon}
                path={item.path}
                testId={`link-partner-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                last={i === partnerSection.length - 1}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {phoneOnly.map((section) => (
        <Card key={section.title} className="md:hidden" data-testid={`card-more-${section.title.toLowerCase()}`}>
          <CardHeader className="px-4 pt-4 pb-1">
            <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              {section.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {section.items.map((item, i) => (
              <MenuRow
                key={item.path}
                label={item.label}
                icon={item.icon}
                path={item.path}
                testId={`link-more-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                last={i === section.items.length - 1}
              />
            ))}
          </CardContent>
        </Card>
      ))}

      {/* ── Billing & Subscription section ── */}
      <Card>
        <CardHeader className="px-4 pt-4 pb-1">
          <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
            Billing &amp; Subscription
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 pb-1">
          {billingSection.map((item, i) => (
            <MenuRow
              key={item.path}
              label={item.label}
              icon={item.icon}
              path={item.path}
              testId={`link-billing-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
              last={i === billingSection.length - 1}
            />
          ))}
        </CardContent>
      </Card>

      {/* ── Developer section (brand only) ── */}
      {developerSection.length > 0 && (
        <Card>
          <CardHeader className="px-4 pt-4 pb-1">
            <CardTitle className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              Developer
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {developerSection.map((item, i) => (
              <MenuRow
                key={item.path}
                label={item.label}
                icon={item.icon}
                path={item.path}
                testId={`link-dev-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                last={i === developerSection.length - 1}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* ── Sign out ── */}
      <Button
        variant="outline"
        className="w-full gap-2 text-destructive hover:text-destructive"
        data-testid="button-sign-out"
        onClick={() => logoutMutation.mutate()}
        disabled={logoutMutation.isPending}
      >
        <LogOut className="h-4 w-4" />
        Sign Out
      </Button>

      <p className="text-center text-xs text-muted-foreground" data-testid="text-footer-version">
        Materialized Video Commerce Platform v1.0.0
      </p>
    </div>
  );
}
