import { CURRENCY_SYMBOL } from "@/lib/currency";
import { categoryBadgeOnThumbnail } from "@/lib/categoryColors";
import { SelectionTick } from "@/components/SelectionTick";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { ShoppingBag, Play, Search, ListVideo, X, Lock, Video } from "lucide-react";
import { LICENSE_FEE } from "@shared/pricing";
import { AddToPlaylistModal } from "@/components/AddToPlaylistModal";
import { WishlistHeart } from "@/components/WishlistHeart";
import { PreviewCover, previewPoster } from "@/components/HoverPreview";

type GlobalListing = {
  id: string;
  licenseFee: string;
  listingTitle: string | null;
  category: string | null;
  totalLicenses: number;
  publishStatus?: string | null;
  video: { id: string; title: string; thumbnailUrl: string | null; videoUrl?: string | null } | null;
  creator: { displayName: string; avatarUrl: string | null } | null;
};

type WishlistEntry = { globalListingId: string };

const CATEGORIES = [
  { value: "all",         label: "All" },
  { value: "fashion",     label: "Fashion" },
  { value: "travel",      label: "Travel" },
  { value: "skincare",    label: "Skincare" },
  { value: "cuisine_bev", label: "Cuisine & Bev" },
  { value: "health",      label: "Health" },
  { value: "eco",         label: "Eco" },
  { value: "interiors",   label: "Interiors" },
  { value: "auto",        label: "Auto" },
];


export default function BrandLibrary() {
  const [searchQuery, setSearchQuery]             = useState("");
  const [categoryFilter, setCategoryFilter]       = useState("all");
  const [selectedIds, setSelectedIds]             = useState<Set<string>>(new Set());
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);

  // A brand browses the library once it has paid one $49 listing of its own
  // (client, 5 Nov 2026). Until then this page says how to open it.
  const { data: access, isLoading: accessLoading } = useQuery<{ canBrowse: boolean }>({
    queryKey: ["/api/library/access"],
  });

  const { data: listings = [], isLoading: listingsLoading } = useQuery<GlobalListing[]>({
    queryKey: ["/api/library"],
    enabled: access?.canBrowse === true,
  });
  const isLoading = accessLoading || listingsLoading;

  const { data: wishlistItems = [] } = useQuery<WishlistEntry[]>({
    queryKey: ["/api/wishlist"],
  });

  const wishlistedIds = new Set(wishlistItems.map((w) => w.globalListingId));

  const filtered = listings.filter((l) => {
    // The brand's own unpaid listing comes back too (its import sheet needs it),
    // but it isn't in the library until it's paid.
    if (l.publishStatus && l.publishStatus !== "published") return false;
    const title = (l.listingTitle || l.video?.title || "").toLowerCase();
    const matchSearch = !searchQuery || title.includes(searchQuery.toLowerCase());
    const matchCat = categoryFilter === "all" || (l.category ?? "").toLowerCase() === categoryFilter;
    return matchSearch && matchCat;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  if (access && !access.canBrowse) {
    return (
      <div className="space-y-6 pb-28 md:pb-8 max-w-6xl mx-auto">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-page-title">Global Video Library</h1>
          <p className="text-muted-foreground mt-1">
            Creator videos you can add to your own branded playlists.
          </p>
        </div>
        <EmptyState
          icon={Lock}
          object="lock"
          title="List your first video to open the library"
          description={`List one of your own shoppable videos for ${CURRENCY_SYMBOL}${LICENSE_FEE} and the library opens, so you can add creator videos to your playlists. Publishers can share your listed video too.`}
          action={{ label: "Go to My Videos", href: "/brand/my-videos", icon: Video }}
          data-testid="library-locked"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-28 md:pb-8 max-w-6xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-page-title">Global Video Library</h1>
        <p className="text-muted-foreground mt-1">
          Browse creator videos. Click to select several, then add them to a branded playlist.
        </p>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search videos..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9"
          data-testid="input-search-library"
        />
      </div>

      {/* Category pills */}
      <div className="flex flex-wrap gap-2" data-testid="brand-library-category-filters">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.value}
            data-testid={`lib-filter-${cat.value}`}
            onClick={() => setCategoryFilter(cat.value)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              categoryFilter === cat.value
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-muted/50 text-muted-foreground border-border hover:border-primary/50"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-8">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i}>
              <Skeleton className="h-40 w-full rounded-t-lg" />
              <CardHeader>
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </CardHeader>
            </Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        searchQuery || categoryFilter !== "all" ? (
          <EmptyState
            icon={ShoppingBag}
            title="No videos match"
            description="Try a different search or category."
            action={{ label: "Clear filters", onClick: () => { setSearchQuery(""); setCategoryFilter("all"); } }}
            data-testid="empty-library-filtered"
          />
        ) : (
          <EmptyState
            icon={ShoppingBag}
            object="video-camera"
            title="The library is empty"
            description="Creator videos appear here once creators list them. Invite creators who feature your products."
            action={{ label: "Invite creators", href: "/brand/creators" }}
            data-testid="empty-library"
          />
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-8">
          {filtered.map((listing) => {
            const isSelected = selectedIds.has(listing.id);
            const cat = (listing.category ?? "").toLowerCase();
            const badgeClass = categoryBadgeOnThumbnail(cat);
            const title = listing.listingTitle || listing.video?.title || "Untitled Video";
            return (
              <div key={listing.id} className="relative">
                <Card
                  data-testid={`card-listing-${listing.id}`}
                  onClick={() => toggleSelect(listing.id)}
                  className={`overflow-hidden cursor-pointer transition ${
                    isSelected ? "ring-2 ring-primary shadow-md" : "hover:shadow-md"
                  }`}
                >
                  <PreviewCover videoUrl={listing.video?.videoUrl} className="relative aspect-video bg-muted">
                    {previewPoster(listing.video?.thumbnailUrl, listing.video?.videoUrl) ? (
                      <img src={previewPoster(listing.video?.thumbnailUrl, listing.video?.videoUrl)} alt={title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Play className="w-10 h-10 text-muted-foreground" />
                      </div>
                    )}
                    <SelectionTick selected={isSelected} />
                    {listing.category && (
                      <span className={`absolute top-2 right-11 px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeClass}`}>
                        {CATEGORIES.find((c) => c.value === cat)?.label ?? listing.category}
                      </span>
                    )}
                  </PreviewCover>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm line-clamp-1">{title}</CardTitle>
                    <CardDescription>by {listing.creator?.displayName ?? "Unknown Creator"}</CardDescription>
                  </CardHeader>
                  <CardFooter className="pt-0 text-xs text-muted-foreground">
                    {listing.totalLicenses} licenses · {CURRENCY_SYMBOL}{listing.licenseFee}
                  </CardFooter>
                </Card>
                <WishlistHeart listingId={listing.id} wishlisted={wishlistedIds.has(listing.id)} />
              </div>
            );
          })}
        </div>
      )}

      {/* Floating action bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-popover border border-border shadow-xl rounded-full px-5 py-3">
          <span className="text-sm font-medium whitespace-nowrap">
            {selectedIds.size} video{selectedIds.size !== 1 ? "s" : ""} selected
          </span>
          <Button
            size="sm"
            className="rounded-full gap-1.5 h-8"
            data-testid="button-add-to-playlist"
            onClick={(e) => { e.stopPropagation(); setShowPlaylistModal(true); }}
          >
            <ListVideo className="h-3.5 w-3.5" />
            Add to Playlist
          </Button>
          <button
            onClick={clearSelection}
            className="p-1 rounded-full hover:bg-muted text-muted-foreground"
            data-testid="button-clear-selection"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <AddToPlaylistModal
        open={showPlaylistModal}
        onClose={() => { setShowPlaylistModal(false); clearSelection(); }}
        selectedListingIds={Array.from(selectedIds)}
      />
    </div>
  );
}
