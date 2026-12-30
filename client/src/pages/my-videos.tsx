import { Asset3D } from "@/components/ui/asset-3d";
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { VideoCard } from "@/components/VideoCard";
import { VideoDetailSheet } from "@/components/VideoDetailSheet";
import { VideoUploadModal } from "@/components/VideoUploadModal";
import { EmbedCodeModal } from "@/components/EmbedCodeModal";
import { Upload, Search, Grid, List, Video } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, serverMessage } from "@/lib/queryClient";
import { walletPost } from "@/hooks/useWallet";
import { LICENSE_FEE } from "@shared/pricing";
import { CURRENCY_SYMBOL } from "@/lib/currency";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Video as VideoType, Brand } from "@shared/schema";
import { CATEGORY_CHIP, CATEGORY_CHIP_OFF } from "@/lib/categoryColors";

const CATEGORY_FILTERS = [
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

function parseCategories(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

/**
 * A creator's My Campaigns, and since 5 Nov 2026 a brand's My Videos: the
 * client wants brands to put their own shoppable videos in the Global Video
 * Library ($49 each) the way creators do, and their first listing is what
 * opens the library to them.
 */
export default function MyVideos({ audience = "creator" }: { audience?: "creator" | "brand" }) {
  const isBrand = audience === "brand";
  const noun = isBrand ? "videos" : "campaigns";
  const [uploadModalOpen, setUploadModalOpen]     = useState(false);
  const [embedModalOpen, setEmbedModalOpen]       = useState(false);
  const [selectedVideo, setSelectedVideo]         = useState<VideoType | null>(null);
  const [detailSheetVideo, setDetailSheetVideo]   = useState<VideoType | null>(null);
  const [detailSheetOpen, setDetailSheetOpen]     = useState(false);
  const [searchQuery, setSearchQuery]             = useState("");
  const [viewMode, setViewMode]                   = useState<"grid" | "list">("grid");
  const [statusFilter, setStatusFilter]           = useState("all");
  const [categoryFilter, setCategoryFilter]       = useState("all");
  const [sortMode, setSortMode]                   = useState("newest");
  const { toast } = useToast();

  const { data: videos = [], isLoading } = useQuery<VideoType[]>({
    queryKey: ["/api/videos"],
  });

  const { data: brands = [] } = useQuery<Brand[]>({
    queryKey: ["/api/brands"],
  });

  // ── Filtering & Sorting ────────────────────────────────────────────────────
  const filteredVideos = videos
    .filter((video) => {
      const matchesSearch   = video.title.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus   = statusFilter === "all" || video.status === statusFilter;
      const matchesCategory = categoryFilter === "all" ||
        parseCategories(video.categories).includes(categoryFilter);
      return matchesSearch && matchesStatus && matchesCategory;
    })
    .sort((a, b) => {
      if (sortMode === "most_viewed")       return (b.totalViews ?? 0) - (a.totalViews ?? 0);
      if (sortMode === "highest_grossing")  return Number(b.totalRevenue ?? 0) - Number(a.totalRevenue ?? 0);
      // newest
      const da = new Date(a.createdAt ?? 0).getTime();
      const db = new Date(b.createdAt ?? 0).getTime();
      return db - da;
    });

  // ── Mutations ──────────────────────────────────────────────────────────────
  const videoMutation = useMutation({
    mutationFn: async (data: {
      title: string; description?: string; videoUrl: string; brandIds: string[];
    }) => {
      const res = await apiRequest("POST", "/api/videos", data);
      return res.json();
    },
    onSuccess: (newVideo: VideoType) => {
      queryClient.invalidateQueries({ queryKey: ["/api/videos"] });
      toast({ title: "Video Uploaded!", description: "Your video is ready. Here's your embed code." });
      setSelectedVideo(newVideo);
      setEmbedModalOpen(true);
    },
    onError: () =>
      toast({ title: "Upload Failed", description: "There was an error uploading your video.", variant: "destructive" }),
  });

  const referralMutation = useMutation({
    mutationFn: async (data: {
      brandName: string; prContactName: string; prContactEmail: string;
      productCategory?: string; message?: string;
    }) => apiRequest("POST", "/api/referrals", data),
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: ["/api/referrals"] });
      toast({ title: "Referral Sent!", description: `We've sent an invitation to ${v.brandName}.` });
    },
    onError: () =>
      toast({ title: "Referral Failed", description: "There was an error sending the referral.", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (videoId: string) => apiRequest("DELETE", `/api/videos/${videoId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/videos"] });
      setDeleting(null);
      toast({ title: "Video Deleted", description: "The video has been removed." });
    },
    // The server says why (a video with sales on record is kept), so show it.
    onError: (err: unknown) => {
      setDeleting(null);
      toast({ title: "Couldn't delete the video", description: serverMessage(err) || "Please try again.", variant: "destructive" });
    },
  });
  /** The video waiting for "Delete" to be confirmed. It used to go on the first click. */
  const [deleting, setDeleting] = useState<VideoType | null>(null);

  // ── Back from paying the $49 listing fee on Stripe Checkout ────────────────
  // Stripe returns here with ?listing=…&session_id=… (or ?listing_cancelled=1).
  // The server checks the session with Stripe before publishing anything.
  const checkoutHandled = useRef(false);
  useEffect(() => {
    if (checkoutHandled.current) return;
    const q = new URLSearchParams(window.location.search);
    const listingId = q.get("listing");
    const sessionId = q.get("session_id");
    const cancelled = q.get("listing_cancelled");
    if (!listingId && !cancelled) return;
    checkoutHandled.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (cancelled || !listingId) {
      toast({ title: "Payment cancelled", description: "The video isn't listed yet. Open it to pay whenever you're ready." });
      return;
    }
    (async () => {
      const { ok } = await walletPost(`/api/library/${encodeURIComponent(listingId)}/confirm-checkout`, { sessionId });
      queryClient.invalidateQueries({ queryKey: ["/api/library"] });
      queryClient.invalidateQueries({ queryKey: ["/api/library/access"] });
      toast(ok
        ? {
            title: "Listed in the Global Video Library",
            description: isBrand
              ? "Payment received. The Global Video Library is open to you now."
              : "Payment received. Publishers can now license this video.",
          }
        : {
            title: "Payment not confirmed yet",
            description: "If you paid, the listing goes live as soon as Stripe confirms it. Refresh in a minute to check.",
          });
    })();
  }, [isBrand, toast]);

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleVideoUpload = async (data: {
    title: string; description?: string; videoUrl: string; selectedBrands: string[];
  }) => videoMutation.mutateAsync({ title: data.title, description: data.description, videoUrl: data.videoUrl, brandIds: data.selectedBrands });

  const handleReferBrand = async (data: {
    brandName: string; prContactName: string; prContactEmail: string;
    productCategory?: string; message?: string;
  }) => referralMutation.mutateAsync(data);

  const handleViewEmbed = (video: VideoType) => { setSelectedVideo(video); setEmbedModalOpen(true); };
  const handleDelete    = (video: VideoType) => setDeleting(video);
  const handleOpenDetail = (video: VideoType) => { setDetailSheetVideo(video); setDetailSheetOpen(true); };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5 pb-24 md:pb-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{isBrand ? "My Videos" : "My Campaigns"}</h1>
          {isBrand && (
            <p className="text-muted-foreground mt-1">Upload your shoppable videos and list them in the Global Video Library</p>
          )}
        </div>
        <Button
          onClick={() => setUploadModalOpen(true)}
          className="rounded-full gap-2 w-full sm:w-auto"
          data-testid="button-upload-video-page"
        >
          <Upload className="h-4 w-4" />
          Upload Video
        </Button>
      </div>

      {/* Search + status tabs + sort + view toggle. Left out until there is a
          first video: a search box and nine filters over nothing pushed the
          one useful thing, "Upload your first video", off a phone's screen. */}
      <div className={`flex flex-col gap-3${!isLoading && videos.length === 0 ? " hidden" : ""}`}>
        {/* One row from 1024 up: at 768 the tabs, sort and view toggle left the
            search box about 60px. */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search videos..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-videos"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            <Tabs value={statusFilter} onValueChange={setStatusFilter}>
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="published">Active</TabsTrigger>
                <TabsTrigger value="archived">Expired</TabsTrigger>
                <TabsTrigger value="draft">Drafts</TabsTrigger>
              </TabsList>
            </Tabs>

            <Select value={sortMode} onValueChange={setSortMode}>
              <SelectTrigger className="w-44 h-10 text-sm" data-testid="select-sort-mode">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest first</SelectItem>
                <SelectItem value="most_viewed">Most viewed</SelectItem>
                <SelectItem value="highest_grossing">Highest grossing</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex gap-0.5 rounded-full border p-0.5">
              <Button
                variant={viewMode === "grid" ? "secondary" : "ghost"}
                size="icon"
                onClick={() => setViewMode("grid")}
                className="rounded-full"
                data-testid="button-view-grid"
              >
                <Grid className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === "list" ? "secondary" : "ghost"}
                size="icon"
                onClick={() => setViewMode("list")}
                className="rounded-full"
                data-testid="button-view-list"
              >
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Category pills, in the Editing Suite's colours: the chosen one
            takes its category's tint and outline (client, 4 Dec 2026). */}
        <div className="flex flex-wrap gap-2" data-testid="category-filters">
          {CATEGORY_FILTERS.map((cat) => {
            const on = categoryFilter === cat.value;
            const tint = cat.value === "all" ? "bg-foreground/10 text-foreground border-foreground/30" : CATEGORY_CHIP[cat.value];
            return (
              <button
                key={cat.value}
                type="button"
                aria-pressed={on}
                data-testid={`filter-category-${cat.value}`}
                onClick={() => setCategoryFilter(cat.value)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                  on ? tint : `${CATEGORY_CHIP_OFF} hover:text-foreground hover:border-foreground/25`
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grid / List */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="aspect-video w-full rounded-lg" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="text-center py-16">
          {/* A first, empty page gets the camera object; a filter with no
              matches keeps the plain icon, so the object means "start here". */}
          {!searchQuery && statusFilter === "all" && categoryFilter === "all" ? (
            <div className="mz-object-stage mx-auto mb-5" data-asset-zone>
              <Asset3D icon="video-camera" size={104} />
            </div>
          ) : (
            <div className="h-20 w-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
              <Video className="h-10 w-10 text-muted-foreground" />
            </div>
          )}
          <h3 className="text-lg font-semibold mb-2">
            {statusFilter === "draft" ? "No drafts yet" :
             statusFilter === "archived" ? `No expired ${noun}` :
             statusFilter === "published" ? `No active ${noun}` :
             searchQuery || categoryFilter !== "all" ? `No ${noun} found` : `No ${noun} yet`}
          </h3>
          <p className="text-muted-foreground max-w-md mx-auto mb-6">
            {statusFilter === "draft" ? "Save a draft while uploading to see it here." :
             statusFilter === "archived" ? (isBrand ? "Videos that have ended will appear here." : "Campaigns that have ended will appear here.") :
             statusFilter === "published" ? (isBrand ? "Published videos will appear here once they're live." : "Published campaigns will appear here once your video is live.") :
             searchQuery || categoryFilter !== "all"
              ? "Try adjusting your search or filters"
              : isBrand
                ? `Upload a shoppable video, then list it in the Global Video Library for ${CURRENCY_SYMBOL}${LICENSE_FEE}. Your first listing opens the library to you.`
                : "Upload a video and tag its products to start earning."}
          </p>
          {!searchQuery && statusFilter === "all" && categoryFilter === "all" && (
            <Button onClick={() => setUploadModalOpen(true)} className="rounded-full gap-2">
              <Upload className="h-4 w-4" />
              Upload your first video
            </Button>
          )}
        </div>
      ) : (
        <div className={
          viewMode === "grid"
            ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
            : "space-y-4"
        }>
          {filteredVideos.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              onOpen={handleOpenDetail}
              // Same destination as clicking the card. The menu item existed but
              // no handler was ever passed, and VideoCard calls it with optional
              // chaining — so "Editing Suite" silently did nothing.
              onEdit={handleOpenDetail}
              onViewEmbed={handleViewEmbed}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Modals */}
      <VideoUploadModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        brands={brands}
        onUpload={handleVideoUpload}
        onReferBrand={handleReferBrand}
        offerChallenge={audience !== "brand"}
      />

      <EmbedCodeModal
        open={embedModalOpen}
        onOpenChange={setEmbedModalOpen}
        video={selectedVideo}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o && !deleteMutation.isPending) setDeleting(null); }}>
        <AlertDialogContent data-testid="dialog-delete-video">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleting?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              The video, its carousel and its AI placements are removed, and any embeds of it stop working. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={(e) => { e.preventDefault(); if (deleting) deleteMutation.mutate(deleting.id); }}
              data-testid="button-confirm-delete-video"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <VideoDetailSheet
        video={detailSheetVideo}
        open={detailSheetOpen}
        onOpenChange={setDetailSheetOpen}
        onPreview={handleViewEmbed}
      />
    </div>
  );
}
