import { useState } from "react";
import { categoryBadgeOnThumbnail } from "@/lib/categoryColors";
import { SelectionTick } from "@/components/SelectionTick";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { ShoppingBag, Play, Search, ListVideo, X, Users } from "lucide-react";
import { CURRENCY_SYMBOL } from "@/lib/currency";
import { AddToPlaylistModal } from "@/components/AddToPlaylistModal";
import { WishlistHeart } from "@/components/WishlistHeart";
import { PreviewCover, previewPoster } from "@/components/HoverPreview";

type GlobalListing = {
  id: string;
  videoId: string;
  creatorId: string;
  licenseFee: string;
  publishStatus: string;
  listingTitle: string | null;
  listingDescription: string | null;
  category: string | null;
  totalLicenses: number;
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


export default function AffiliateLibrary() {
  const [searchQuery, setSearchQuery]             = useState("");
  const [categoryFilter, setCategoryFilter]       = useState("all");
  const [selectedIds, setSelectedIds]             = useState<Set<string>>(new Set());
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);

  const { data: listings = [], isLoading } = useQuery<GlobalListing[]>({
    queryKey: ["/api/library"],
  });

  const { data: wishlistItems = [] } = useQuery<WishlistEntry[]>({
    queryKey: ["/api/wishlist"],
  });

  const wishlistedIds = new Set(wishlistItems.map((w) => w.globalListingId));

  const filteredListings = listings.filter((listing) => {
    const matchesSearch =
      searchQuery === "" ||
      listing.listingTitle?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      listing.video?.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory =
      categoryFilter === "all" ||
      (listing.category ?? "").toLowerCase() === categoryFilter.toLowerCase();
    return matchesSearch && matchesCategory;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-28 md:pb-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-page-title">
          Global Video Library
        </h1>
        <p className="text-muted-foreground">
          Browse and license videos from top creators. Click to select, then add to a playlist.
        </p>
      </div>

      {/* Search bar */}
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
      <div className="flex flex-wrap gap-2" data-testid="affiliate-library-category-filters">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.value}
            data-testid={`lib-filter-${cat.value}`}
            onClick={() => setCategoryFilter(cat.value)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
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
              <CardFooter>
                <Skeleton className="h-9 w-full" />
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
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
            title="The library is empty"
            description="New creator videos land here as they are listed. Check back soon for content to repost."
            action={undefined}
            data-testid="empty-library"
          />
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-8">
          {filteredListings.map((listing) => {
            const isSelected = selectedIds.has(listing.id);
            const cat = (listing.category ?? "").toLowerCase();
            const badgeClass = categoryBadgeOnThumbnail(cat);
            const title = listing.listingTitle || listing.video?.title || "Untitled Video";
            return (
              <div key={listing.id} className="relative">
                <Card
                  className={`overflow-hidden cursor-pointer transition-all ${
                    isSelected ? "ring-2 ring-primary shadow-md" : "hover:shadow-md"
                  }`}
                  data-testid={`card-listing-${listing.id}`}
                  onClick={() => toggleSelect(listing.id)}
                >
                  <PreviewCover videoUrl={listing.video?.videoUrl} className="relative aspect-video bg-muted">
                    {previewPoster(listing.video?.thumbnailUrl, listing.video?.videoUrl) ? (
                      <img src={previewPoster(listing.video?.thumbnailUrl, listing.video?.videoUrl)} alt={title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Play className="w-12 h-12 text-muted-foreground" />
                      </div>
                    )}
                    <SelectionTick selected={isSelected} />
                    {listing.category && (
                      <span className={`absolute top-2 right-11 px-2 py-0.5 rounded-full text-xs font-medium ${badgeClass}`}>
                        {CATEGORIES.find((c) => c.value === cat)?.label ?? listing.category}
                      </span>
                    )}
                  </PreviewCover>
                  <CardHeader>
                    <CardTitle className="text-lg line-clamp-1">{title}</CardTitle>
                    <CardDescription>by {listing.creator?.displayName || "Unknown Creator"}</CardDescription>
                  </CardHeader>
                  <div className="px-6 pb-4">
                    <div className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-1 text-muted-foreground">
                        <Users className="w-4 h-4" />
                        <span>{listing.totalLicenses} licenses sold</span>
                      </div>
                      <div className="flex items-center gap-1 font-semibold text-primary">
                        <span>{CURRENCY_SYMBOL}{listing.licenseFee}</span>
                      </div>
                    </div>
                  </div>
                  {/*
                    Removed a full-width "License Video" button that had no
                    onClick and no destination — nothing in the client calls the
                    purchase endpoint, so licensing is not wired up here at all.
                    It was worse than inert: its CardFooter stopped propagation,
                    so it also blocked selecting the card underneath it.

                    Selecting cards and acting on the selection (the bar at the
                    bottom) is the flow that actually works, and is the shape the
                    client asked for — pick videos, then license the selection.
                  */}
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
