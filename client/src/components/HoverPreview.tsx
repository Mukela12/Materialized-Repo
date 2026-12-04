/**
 * Video thumbnails that play on hover, the way Netflix's do (client, 4 Dec
 * 2026: "Videos on-hover (similar to Netflix) auto play. No 'play' button
 * necessary. The user to hover on the thumbnail to watch for 10 seconds", and
 * on the dashboard's top videos "totally enlarge these thumbnails on hover, as
 * 20% is not nearly enough to visibly see the cover").
 *
 * Two shapes share one player:
 *  - <PreviewThumb>: a small list thumbnail. On hover a large copy grows out
 *    of it (from the thumbnail's own size, so it reads as the same picture
 *    getting bigger), floating above the page, and the video plays inside it.
 *  - <InlinePreview>: for a card that already has a big thumbnail. The video
 *    plays in place, over the still.
 *
 * Nothing loads until the pointer has rested for a moment, so sweeping across
 * a grid does not start a dozen downloads. The video is muted, plays for ten
 * seconds and settles back on the still, with a thin line counting the ten
 * seconds. Only for a real pointer: a touch screen has no hover and keeps the
 * tap. With reduced motion the enlarged still shows, with no glide and no
 * playback.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { videoDeliveryUrl, videoPosterUrl } from "@shared/videoDelivery";
import { cn } from "@/lib/utils";

/** How long a preview plays. */
export const PREVIEW_SECONDS = 10;
/** How long the pointer rests before anything opens or loads. */
const INTENT_MS = 260;

const media = (q: string) => typeof window !== "undefined" && !!window.matchMedia?.(q).matches;
const canHover = () => media("(hover: hover) and (pointer: fine)");
const reducedMotion = () => media("(prefers-reduced-motion: reduce)");

/** Open after the pointer has rested on the element; close as soon as it leaves. */
export function useHoverIntent() {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    open,
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse" || !canHover()) return;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setOpen(true), INTENT_MS);
    },
    onPointerLeave: () => {
      window.clearTimeout(timer.current);
      setOpen(false);
    },
  };
}

/**
 * The video for a preview: muted, from the start, for PREVIEW_SECONDS of
 * playing (a shorter clip loops to fill them), then it fades back to the still
 * underneath. Fades in only once frames are moving, so there is never a black
 * box while it buffers, and the ten seconds count from then.
 */
function PreviewVideo({ url, className }: { url: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    // Asked straight away: iPhone-style browsers do not buffer until asked.
    v.play().catch(() => { /* refused (data saver): the still stays */ });
  }, []);
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => { ref.current?.pause(); setDone(true); }, PREVIEW_SECONDS * 1000);
    return () => window.clearTimeout(t);
  }, [playing]);
  return (
    <>
      <video
        ref={ref}
        src={videoDeliveryUrl(url, "preview")}
        muted
        playsInline
        loop
        preload="auto"
        aria-hidden="true"
        className={cn(
          "absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ease-out",
          playing && !done ? "opacity-100" : "opacity-0",
          className,
        )}
        onPlaying={() => setPlaying(true)}
        data-testid="hover-preview-video"
      />
      {playing && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/15" aria-hidden="true">
          <span
            className={cn("block h-full origin-left bg-white/85 hover-preview-count", done && "opacity-0 transition-opacity duration-300")}
            style={{ animationDuration: `${PREVIEW_SECONDS}s` }}
          />
        </span>
      )}
    </>
  );
}

/** The still for a video: its stored thumbnail, otherwise a frame from the video. */
export function previewPoster(thumbnailUrl: string | null | undefined, videoUrl: string | null | undefined): string {
  return thumbnailUrl || videoPosterUrl(videoUrl) || "";
}

/** The enlarged copy's width, and the shapes it may take (tall phone video to wide). */
const POP_W = 300;
const MIN_RATIO = 9 / 16;
const MAX_RATIO = 16 / 9;

interface PopBox { left: number; top: number; width: number; height: number; originX: number; originY: number; from: number }

/**
 * Where the enlarged copy goes: centred on the thumbnail, kept inside the
 * window, growing from the thumbnail's size. Exported for tests.
 */
export function popBox(thumb: { left: number; top: number; width: number; height: number }, ratio: number, view: { width: number; height: number }): PopBox {
  const r = Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio || 16 / 9));
  let width = POP_W, height = POP_W / r;
  const maxH = Math.max(160, view.height * 0.7);
  if (height > maxH) { height = maxH; width = height * r; }
  const cx = thumb.left + thumb.width / 2, cy = thumb.top + thumb.height / 2;
  const m = 12;
  const left = Math.min(view.width - width - m, Math.max(m, cx - width / 2));
  const top = Math.min(view.height - height - m, Math.max(m, cy - height / 2));
  return {
    left, top, width, height,
    originX: cx - left, originY: cy - top,
    from: Math.min(0.9, Math.max(0.1, thumb.width / width)),
  };
}

/**
 * A small list thumbnail that grows into a large playing preview on hover.
 * `className` sizes the small thumbnail. The hover target is whatever spreads
 * the handlers of the `intent` passed in (a whole row, or the thumbnail).
 */
export function PreviewThumb({ thumbnailUrl, videoUrl, title, className, intent }: {
  thumbnailUrl: string | null | undefined;
  videoUrl: string | null | undefined;
  title: string;
  className?: string;
  /** From useHoverIntent on the row, when the row is the hover target. */
  intent: { open: boolean };
}) {
  const poster = previewPoster(thumbnailUrl, videoUrl);
  const thumbRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<PopBox | null>(null);
  const ratio = useRef(16 / 9);

  useLayoutEffect(() => {
    if (!intent.open || !thumbRef.current || !poster) { setBox(null); return; }
    const r = thumbRef.current.getBoundingClientRect();
    setBox(popBox(r, ratio.current, { width: window.innerWidth, height: window.innerHeight }));
  }, [intent.open, poster]);

  // Scrolling moves the thumbnail out from under a fixed preview, so close it.
  useEffect(() => {
    if (!box) return;
    const close = () => setBox(null);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [box]);

  const still = reducedMotion();
  return (
    <>
      <div ref={thumbRef} className={cn("relative shrink-0 overflow-hidden bg-muted", className)}>
        {poster && (
          <img
            src={poster}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
            onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) ratio.current = i.naturalWidth / i.naturalHeight; }}
          />
        )}
      </div>
      {box && createPortal(
        <div
          role="presentation"
          /* Grows from the thumbnail's own size (hover-pop in index.css). */
          className="hover-pop pointer-events-none fixed z-[60] overflow-hidden rounded-xl bg-black shadow-[0_24px_60px_-12px_rgba(15,23,42,0.55)] ring-1 ring-white/10"
          style={{
            left: box.left, top: box.top, width: box.width, height: box.height,
            transformOrigin: `${box.originX}px ${box.originY}px`,
            ["--pop-from" as string]: box.from,
          }}
          data-testid="hover-preview-pop"
        >
          <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" />
          {videoUrl && !still && <PreviewVideo url={videoUrl} />}
          <span className="absolute inset-x-0 bottom-0 bg-black/55 px-3 pb-2.5 pt-2 text-[13px] font-medium text-white backdrop-blur-sm">
            <span className="line-clamp-2">{title}</span>
          </span>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Plays the video in place over a card's big thumbnail while `open`. Put it
 * inside the thumbnail's positioned box, above the still.
 */
export function InlinePreview({ videoUrl, open }: { videoUrl: string | null | undefined; open: boolean }) {
  if (!open || !videoUrl || reducedMotion()) return null;
  return <PreviewVideo url={videoUrl} />;
}

/**
 * A list row's video cell: the thumbnail and whatever sits beside it (title,
 * creator). Resting the pointer anywhere on the cell opens the preview.
 */
export function PreviewVideoCell({ thumbnailUrl, videoUrl, title, thumbClassName, className, children }: {
  thumbnailUrl: string | null | undefined;
  videoUrl: string | null | undefined;
  title: string;
  /** Size and corners of the small thumbnail. */
  thumbClassName: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const intent = useHoverIntent();
  return (
    <div className={className} onPointerEnter={intent.onPointerEnter} onPointerLeave={intent.onPointerLeave} data-testid="preview-video-cell">
      <PreviewThumb thumbnailUrl={thumbnailUrl} videoUrl={videoUrl} title={title} className={thumbClassName} intent={intent} />
      {children}
    </div>
  );
}
