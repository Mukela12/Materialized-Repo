import { CURRENCY_SYMBOL } from "@/lib/currency";
import { ProgramInviteBanner } from "@/components/ProgramInviteBanner";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { HomeHighlights } from "@/components/HomeHighlights";
import { PartnerPayouts } from "@/components/PartnerPayouts";
import { PartnerPromotions } from "@/components/PartnerPromotions";
import { greeting, todayLabel } from "@/lib/greeting";
import { 
  DollarSign, 
  Video, 
  ShoppingBag,
  Eye,
  ArrowRight
} from "lucide-react";
import { Link } from "wouter";
import type { User } from "@shared/schema";
import { PreviewVideoCell } from "@/components/HoverPreview";

type CampaignAffiliate = {
  id: string;
  videoId: string;
  affiliateUserId: string;
  utmCode: string;
  totalClicks: number;
  totalConversions: number;
  totalRevenue: string;
  totalEarnings: string;
  status: string;
  createdAt: string;
};

type VideoLibraryItem = {
  id: string;
  videoId: string;
  creatorId: string;
  listingTitle: string | null;
  video?: { title: string; thumbnailUrl: string | null; videoUrl: string | null } | null;
  listingFee: string;
  publishStatus: string;
  totalLicenses: number;
};

export default function AffiliateDashboard() {
  const { data: currentUser, isLoading: userLoading } = useQuery<User>({
    queryKey: ["/api/users/me"],
  });

  const { data: campaigns = [], isLoading: campaignsLoading } = useQuery<CampaignAffiliate[]>({
    queryKey: ["/api/affiliates/campaigns"],
  });

  const { data: libraryItems = [] } = useQuery<VideoLibraryItem[]>({
    queryKey: ["/api/library"],
  });

  if (userLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{todayLabel()}</p>
        <h1 className="mt-1 text-2xl md:text-3xl font-bold tracking-tight" data-testid="text-welcome">
          {greeting(currentUser?.displayName)}
        </h1>
      </div>

      <ProgramInviteBanner />

      {/* This month's views, click-through rate and earnings from their own
          pages only, then their three best videos (client, 18 Nov 2026). */}
      <HomeHighlights audience="publisher" />
      <PartnerPayouts role="affiliate" />
      <PartnerPromotions />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold">My Campaigns</CardTitle>
            <Link href="/affiliate/campaigns">
              <Button variant="ghost" size="sm" className="gap-1" data-testid="link-view-campaigns">
                View All
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {campaignsLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-16" />
                ))}
              </div>
            ) : campaigns.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={Video}
                title="No active campaigns yet"
                description="License a creator video from the library and repost it on your site to start earning."
                action={{ label: "Browse the Video Library", href: "/affiliate/library", icon: ShoppingBag }}
                data-testid="button-browse-library"
              />
            ) : (
              <div className="space-y-3">
                {campaigns.slice(0, 3).map((campaign) => (
                  <div
                    key={campaign.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                    data-testid={`campaign-item-${campaign.id}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                        <Video className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium text-sm">Campaign #{campaign.id.slice(0, 8)}</p>
                        <p className="text-xs text-muted-foreground">
                          {campaign.totalClicks} clicks · {campaign.totalConversions} conversions
                        </p>
                      </div>
                    </div>
                    <Badge variant={campaign.status === "active" ? "default" : "secondary"}>
                      {campaign.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold">Available Videos</CardTitle>
            <Link href="/affiliate/library">
              <Button variant="ghost" size="sm" className="gap-1" data-testid="link-browse-library">
                Browse All
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {libraryItems.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={ShoppingBag}
                title="The library is still filling up"
                description="New creator videos appear here as they are listed. Check back soon."
              />
            ) : (
              <div className="space-y-3">
                {libraryItems.slice(0, 3).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                    data-testid={`library-item-${item.id}`}
                  >
                    {/* /api/library sends the video nested, so the old top-level
                        title and thumbnail were always empty. */}
                    <PreviewVideoCell
                      thumbnailUrl={item.video?.thumbnailUrl}
                      videoUrl={item.video?.videoUrl}
                      title={item.listingTitle || item.video?.title || ""}
                      thumbClassName="h-10 w-16 rounded-lg"
                      className="flex items-center gap-3"
                    >
                      <div>
                        <p className="font-medium text-sm line-clamp-1">{item.listingTitle || item.video?.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {CURRENCY_SYMBOL}{item.listingFee} · {item.totalLicenses} licensed
                        </p>
                      </div>
                    </PreviewVideoCell>
                    <Badge variant="secondary">
                      <Eye className="h-3 w-3 mr-1" />
                      View
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-semibold">Quick Actions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <Link href="/affiliate/library">
              <Button variant="outline" className="w-full h-auto py-3 sm:py-4 flex-col gap-1.5 sm:gap-2 whitespace-normal text-xs sm:text-sm leading-tight rounded-xl" data-testid="action-browse-videos">
                <ShoppingBag className="h-5 w-5" />
                <span>Browse Videos</span>
              </Button>
            </Link>
            <Link href="/affiliate/campaigns">
              <Button variant="outline" className="w-full h-auto py-3 sm:py-4 flex-col gap-1.5 sm:gap-2 whitespace-normal text-xs sm:text-sm leading-tight rounded-xl" data-testid="action-manage-campaigns">
                <Video className="h-5 w-5" />
                <span>Manage Campaigns</span>
              </Button>
            </Link>
            <Link href="/affiliate/settings">
              <Button variant="outline" className="w-full h-auto py-3 sm:py-4 flex-col gap-1.5 sm:gap-2 whitespace-normal text-xs sm:text-sm leading-tight rounded-xl" data-testid="action-payout-settings">
                <DollarSign className="h-5 w-5" />
                <span>Payout Settings</span>
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
