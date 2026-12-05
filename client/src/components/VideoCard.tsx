import { Card, CardContent } from "@/components/ui/card";
import { CATEGORY_ON_SURFACE, CATEGORY_FALLBACK_ON_SURFACE } from "@/lib/categoryColors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Play, Eye, MousePointer, DollarSign, MoreVertical, Code, Pencil } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Video } from "@shared/schema";
import { videoPosterUrl } from "@shared/videoDelivery";
import { InlinePreview, useAutoPreview } from "@/components/HoverPreview";

const STATUS_COLORS: Record<string, string> = {
  draft:      "bg-muted text-muted-foreground border-border",
  processing: "bg-yellow-500/15 text-yellow-600 border-yellow-500/20",
  published:  "bg-green-500/15 text-green-600 border-green-500/20",
  archived:   "bg-gray-500/15 text-gray-500 border-gray-500/20",
};


const CATEGORY_LABELS: Record<string, string> = {
  fashion:     "Fashion",
  travel:      "Travel",
  skincare:    "Skincare",
  cuisine_bev: "Cuisine & Bev",
  health:      "Health",
  eco:         "Eco",
  interiors:   "Interiors",
  auto:        "Auto",
};

function parseCategories(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

interface VideoCardProps {
  video: Video;
  onOpen?: (video: Video) => void;
  onEdit?: (video: Video) => void;
  onViewEmbed?: (video: Video) => void;
  onDelete?: (video: Video) => void;
}

export function VideoCard({ video, onOpen, onEdit, onViewEmbed, onDelete }: VideoCardProps) {
  const categories = parseCategories(video.categories);
  // Netflix-style (client, 4 Dec 2026): rest the pointer on a card and it
  // grows and plays its video for ten seconds, with no play button. On a
  // phone the card in the middle of the screen plays instead (5 Dec), without
  // growing, so the grid does not jump under a scrolling thumb.
  const preview = useAutoPreview();

  return (
    <Card
      className={`relative overflow-hidden group cursor-pointer transition-[transform,box-shadow] duration-300 ease-out motion-reduce:transition-none ${
        preview.byHover ? "z-10 scale-[1.08] shadow-xl motion-reduce:scale-100" : "hover:shadow-md"
      }`}
      onClick={() => onOpen?.(video)}
      {...preview.handlers}
      data-testid={`card-video-${video.id}`}
      data-previewing={preview.open || undefined}
    >
      {/* ── Thumbnail ─────────────────────────────────────────── */}
      <div ref={preview.ref} className="relative aspect-video bg-muted">
        {video.thumbnailUrl || videoPosterUrl(video.videoUrl) ? (
          <img
            /* A stored thumbnail if there is one, otherwise a frame cut from the
               video itself. Uploads do not set thumbnailUrl, so every freshly
               published video fell through to the grey placeholder below and a
               creator's own campaign list showed a wall of identical grey cards
               with no way to tell one video from another. */
            src={video.thumbnailUrl || videoPosterUrl(video.videoUrl)}
            alt={video.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/20 to-chart-2/20">
            <Play className="h-12 w-12 text-primary/50" />
          </div>
        )}

        {/* Plays in place; the still stays underneath. */}
        <InlinePreview videoUrl={video.videoUrl} open={preview.open} />

        {/* ⋮ menu — stopPropagation so it doesn't open the detail sheet.
            ALWAYS VISIBLE. It used to be opacity-0 until the card was hovered,
            which meant it did not exist at all on a touch screen and was easy
            to miss on a trackpad — the client asked for it "fully visible". The
            opaque chip is what makes it readable over an unknown frame; a
            translucent one disappeared against pale thumbnails. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-2 right-2 z-20 h-8 w-8 rounded-full bg-black/70 hover:bg-black/85 ring-1 ring-white/20 text-white backdrop-blur-sm"
              data-testid={`button-video-menu-${video.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={() => onEdit?.(video)}>
              <Pencil className="h-4 w-4 mr-2" />
              Editing Suite
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onViewEmbed?.(video)}>
              <Code className="h-4 w-4 mr-2" />
              Preview &amp; Share
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => onDelete?.(video)}
              className="text-destructive"
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* ── Card body ─────────────────────────────────────────── */}
      <CardContent className="p-4 space-y-2.5">

        {/* Status badge + categories on the same row */}
        <div className="flex items-center flex-wrap gap-1.5">
          <Badge
            variant="outline"
            className={`text-[10px] px-2 py-0.5 rounded-full border font-medium capitalize ${STATUS_COLORS[video.status ?? "draft"]}`}
            data-testid={`badge-status-${video.id}`}
          >
            {video.status ?? "draft"}
          </Badge>

          {categories.slice(0, 2).map((cat) => (
            <Badge
              key={cat}
              variant="secondary"
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${CATEGORY_ON_SURFACE[cat] ?? CATEGORY_FALLBACK_ON_SURFACE}`}
              data-testid={`badge-category-${video.id}-${cat}`}
            >
              {CATEGORY_LABELS[cat] ?? cat}
            </Badge>
          ))}

          {categories.length > 2 && (
            <Badge
              variant="secondary"
              className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground"
            >
              +{categories.length - 2}
            </Badge>
          )}
        </div>

        {/* Title */}
        <h3
          className="font-semibold leading-snug truncate text-sm"
          data-testid={`text-video-title-${video.id}`}
        >
          {video.title}
        </h3>

        {/* Description */}
        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
          {video.description || "No description"}
        </p>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-1.5 text-center pt-0.5">
          <div className="p-1.5 rounded-lg bg-muted/50">
            <Eye className="h-3 w-3 mx-auto text-muted-foreground mb-0.5" />
            <p className="text-xs font-semibold leading-none">{(video.totalViews ?? 0).toLocaleString()}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">Views</p>
          </div>
          <div className="p-1.5 rounded-lg bg-muted/50">
            <MousePointer className="h-3 w-3 mx-auto text-muted-foreground mb-0.5" />
            <p className="text-xs font-semibold leading-none">{(video.totalClicks ?? 0).toLocaleString()}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">Clicks</p>
          </div>
          <div className="p-1.5 rounded-lg bg-muted/50">
            <DollarSign className="h-3 w-3 mx-auto text-muted-foreground mb-0.5" />
            <p className="text-xs font-semibold leading-none">${Number(video.totalRevenue ?? 0).toFixed(0)}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">Revenue</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
